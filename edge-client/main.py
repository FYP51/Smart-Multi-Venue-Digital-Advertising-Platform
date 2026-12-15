"""Edge client main loop (M4 + integration of M1 and M3).

One cycle (SRDS UC-14 -> UC-11 -> UC-13, logging UC-15):
    1. play the playlist for about cycle_seconds (30-60 s)      UC-14, FR-6.1
       every ad's start and end time goes to SQLite              FR-6.3, FR-7.1
       a missing or broken file is skipped and logged            UC-14 2a
    2. take the 5-frame snapshot and count the audience (M1)     UC-11
       the counts go to SQLite                                   FR-7.1
    3. the decision engine builds the next playlist (M3)         UC-13
       no playlist -> last valid one, re-checked, else default   UC-14 1a
    4. the engine's memory is saved, so a restart continues      (cooldowns, round-robin)

Run from edge-client/ with the venv active:
    python main.py                         camera + VLC full screen (the real node)
    python main.py --windowed              VLC in a window instead of full screen
    python main.py --no-camera             fake audience counts instead of the webcam
    python main.py --dry-run --no-camera --speed 0.1 --cycles 4    no VLC, no camera, 10x faster
Stop with Ctrl + C. See what was logged:  python -m storage.logger

Age groups and families (M2): when models/age_model.pt and models/blaze_face_short_range.tflite
are there, every person gets CHILD / TEEN / ADULT from their face and families are found.
Without them every person is counted as ADULT and families as 0 (docs/contracts.md).
"""
from __future__ import annotations

import argparse
import json
import logging
import sys
import time
from pathlib import Path

from engine.decision_engine import DecisionEngine
from storage.logger import EdgeLog, utc_iso

EDGE_DIR = Path(__file__).resolve().parent
log = logging.getLogger("edge")

DEFAULTS = {
    "node_id": "N-01",
    "camera_index": 0,
    "cycle_seconds": 60,
    "snapshot_frames": 5,
    "snapshot_interval_s": 1,
    "base_cooldown_s": 300,
    "camera_fallback_cycles": 2,
    "person_confidence": 0.4,
    "age_model": "models/age_model.pt",
    "face_model": "models/blaze_face_short_range.tflite",
    "teen_threshold": None,  # from ml/age_model/results/teen_threshold.json; None = plain argmax
    "no_face_group": "ADULT",  # group for a person whose face is not visible
    "family_closeness_factor": 1.5,  # used only when policy.json has no camera_zone
    "family_max_size": 6,
    "ads_file": "engine/sample_data/ads.json",
    "policy_file": "engine/sample_data/policy_mall.json",
    "db_file": "edge.db",
}


# ------------------------------------------------------------------ setup
def load_config() -> dict:
    for name in ("config.json", "config.example.json"):
        path = EDGE_DIR / name
        if path.exists():
            return {**DEFAULTS, **json.loads(path.read_text())}
    return dict(DEFAULTS)


def load_json(relative: str):
    return json.loads((EDGE_DIR / relative).read_text())


class FakeAudience:
    """Stands in for the camera (--no-camera): a fixed series of audiences, repeated."""

    SCENES = [
        {"child": 3, "teen": 0, "adult": 1, "family_groups": 0},
        {"child": 3, "teen": 0, "adult": 1, "family_groups": 0},  # same audience -> cooldown
        {"child": 2, "teen": 0, "adult": 3, "family_groups": 1},  # a family
        {"child": 2, "teen": 0, "adult": 2, "family_groups": 0},  # tie -> round-robin
        {"child": 0, "teen": 4, "adult": 1, "family_groups": 0},  # teenagers
        {"child": 0, "teen": 0, "adult": 0, "family_groups": 0},  # nobody
    ]

    def __init__(self):
        self.i = 0

    def snapshot(self) -> dict:
        s = self.SCENES[self.i % len(self.SCENES)]
        self.i += 1
        total = s["child"] + s["teen"] + s["adult"]
        return {"captured_at": utc_iso(), "total": total, **s,
                "people_in_families": min(total, 3) if s["family_groups"] else 0, "camera_ok": True}


class ShowingAudience:
    """Wraps the camera so every snapshot frame is shown with its boxes (--show-camera)."""

    def __init__(self, capture, viewer):
        self.capture, self.viewer = capture, viewer

    def snapshot(self) -> dict:
        return self.capture.snapshot(on_frame=self.viewer)


def family_settings(config: dict, policy: dict) -> tuple[float, int]:
    """FR-4.4/4.5: the node's camera zone from the portal wins over config.json."""
    cz = policy.get("camera_zone") or {}
    return (float(cz.get("closeness_threshold", config["family_closeness_factor"])),
            int(cz.get("max_family_size", config["family_max_size"])))


def m2_hooks(config: dict, policy: dict) -> tuple:
    """(classify, find_families, description) for AudienceCapture.

    Uses the real M2 models when both files exist, else the placeholders, so the node
    always runs (a missing model is written to the log, not a crash).
    """
    from capture.capture import classify_all_adult, no_families
    age_path, face_path = EDGE_DIR / config["age_model"], EDGE_DIR / config["face_model"]
    missing = [str(p.relative_to(EDGE_DIR)) for p in (age_path, face_path) if not p.exists()]
    if missing:
        return classify_all_adult, no_families, f"M2 off (missing {', '.join(missing)}): everyone ADULT, no families"

    from classify.age_classifier import AgeClassifier, make_classify_hook
    from classify.face_detector import FaceFinder
    from classify.family import make_family_hook
    ages = AgeClassifier(age_path, teen_threshold=config.get("teen_threshold"))
    classify = make_classify_hook(FaceFinder(face_path), ages, no_face_group=config["no_face_group"])
    closeness, max_size = family_settings(config, policy)
    threshold = config.get("teen_threshold")
    return (classify, make_family_hook(closeness, max_size),
            f"M2 on: age model{f' (TEEN threshold {threshold})' if threshold else ''}, "
            f"families closeness {closeness} max {max_size}")


def camera_audience(config: dict, policy: dict, show: bool = False):
    """The real M1 + M2 pipeline: webcam + YOLOv8 + faces/age + families, zone from the venue policy."""
    from capture.capture import AudienceCapture, OpenCVCamera
    from capture.detector import PersonDetector

    classify, families, about = m2_hooks(config, policy)
    print(about)
    log.info(about)
    zone = (policy.get("camera_zone") or {}).get("zone_area")
    detector = PersonDetector(model_path=str(EDGE_DIR / "yolov8n.pt"),
                              confidence=config["person_confidence"], zone=zone)
    capture = AudienceCapture(
        OpenCVCamera(config["camera_index"]),
        detector,
        frames=config["snapshot_frames"],
        interval_s=config["snapshot_interval_s"],
        fallback_cycles=config["camera_fallback_cycles"],
        classify=classify,
        find_families=families,
    )
    if not show:
        return capture
    from capture.demo_capture import make_viewer  # test/demo window only; nothing is saved
    from capture.detector import FULL_FRAME_ZONE
    return ShowingAudience(capture, make_viewer(zone or FULL_FRAME_ZONE))


# ------------------------------------------------------------- playlists
def allowed(ads: list[dict], policy: dict) -> list[dict]:
    banned = set(policy.get("banned_categories", []))
    return [a for a in ads if a["category"] not in banned]


def default_playlist(ads: list[dict], policy: dict) -> list[dict]:
    by_id = {a["ad_id"]: a for a in ads}
    return [by_id[i] for i in policy.get("default_playlist", []) if i in by_id]


def first_playlist(ads: list[dict], policy: dict) -> list[dict]:
    """Before the first snapshot: the venue's default playlist, else every allowed ad by weight."""
    return default_playlist(ads, policy) or sorted(allowed(ads, policy), key=lambda a: -a["importance_weight"])


def fallback_playlist(last: list[dict], ads: list[dict], policy: dict) -> list[dict]:
    """UC-14 1a: repeat the last valid playlist re-checked against the policy, else the default."""
    banned = set(policy.get("banned_categories", []))
    return [a for a in last if a["category"] not in banned] or default_playlist(ads, policy)


def label(ad: dict) -> str:
    return f"{ad['title']} [{ad['target_tag']}]"


# ------------------------------------------------------------------ node
class EdgeNode:
    def __init__(self, config, ads, policy, player, audience, edge_log: EdgeLog, engine: DecisionEngine,
                 clock=time.time, idle_sleep=time.sleep):
        self.config, self.ads, self.policy = config, ads, policy
        self.player, self.audience, self.log, self.engine = player, audience, edge_log, engine
        self.clock, self.idle_sleep = clock, idle_sleep
        self.playlist = first_playlist(ads, policy)
        self.cycle = 0  # cycles started
        self.completed = 0  # cycles finished (snapshot taken, next playlist built)

    def play_cycle(self) -> list[dict]:
        """Play ads in order until about cycle_seconds have been filled (at least one ad)."""
        played, filled = [], 0.0
        for ad in self.playlist:
            if played and filled >= self.config["cycle_seconds"]:
                break  # the rest of this playlist is replaced by the next one
            row = {}

            def on_start(t, ad=ad, row=row):
                row["id"] = self.log.start_playback(ad["ad_id"], t)  # written the moment it starts

            result = self.player.play(EDGE_DIR / ad["file"], ad["duration_sec"], label(ad), on_start=on_start)
            if not result.ok:  # UC-14 alternative 2a
                self.log.log_event("ERROR", "AD_SKIPPED", f"ad {ad['ad_id']}: {result.error}")
                log.error("skipped ad %s: %s", ad["ad_id"], result.error)
                if "id" in row:
                    self.log.end_playback(row["id"], result.ended_at or self.clock(), completed=False)
                continue
            self.log.end_playback(row["id"], result.ended_at, result.completed)
            self.engine.record_played(ad["ad_id"], result.started_at)  # for the cooldown (Level 2)
            played.append(ad)
            filled += ad["duration_sec"] if result.completed else result.ended_at - result.started_at

        if not played:
            self.log.log_event("ERROR", "NO_PLAYABLE_AD", "no ad in the playlist could be played")
            log.error("no ad could be played in this cycle")
            self.idle_sleep(5)  # do not spin when every file is missing
        return played

    def step(self) -> dict:
        """One full cycle. Returns a summary (used by the console line and the tests)."""
        self.cycle += 1
        played = self.play_cycle()

        counts = self.audience.snapshot()  # UC-11
        self.log.log_counts(counts)
        if not counts.get("camera_ok", True):
            self.log.log_event("WARNING", "CAMERA_UNAVAILABLE", "counts reused or zero (FR-4.9)")

        new = self.engine.generate_playlist(counts, self.ads, self.policy, self.clock())  # UC-13
        if not new:
            new = fallback_playlist(self.playlist, self.ads, self.policy)
            self.log.log_event("WARNING", "NO_NEW_PLAYLIST", "repeating the last valid or default playlist")
        self.playlist = new
        self.log.save_engine_state(self.engine.to_dict())
        self.completed += 1

        return {"cycle": self.cycle, "played": played, "counts": counts, "next": new}

    def run(self, cycles: int | None = None) -> None:
        self.log.log_event("INFO", "STARTUP", f"cycle {self.config['cycle_seconds']} s, {len(self.ads)} ads, "
                                              f"venue {self.policy.get('venue_id')}")
        try:
            while cycles is None or self.cycle < cycles:
                s = self.step()
                c = s["counts"]
                print(f"\nCycle {s['cycle']}: played {len(s['played'])} ad(s): "
                      + ", ".join(a["title"] for a in s["played"]))
                print(f"  audience: child {c['child']}  teen {c['teen']}  adult {c['adult']}  "
                      f"families {c['family_groups']}  camera {'ok' if c.get('camera_ok', True) else 'FAILED'}")
                print("  next playlist: " + ", ".join(label(a) for a in s["next"]), flush=True)
        except KeyboardInterrupt:
            print("\nStopping ...")
        finally:
            self.log.save_engine_state(self.engine.to_dict())
            self.log.log_event("INFO", "SHUTDOWN", f"after {self.completed} complete cycle(s)")
            self.player.close()


# ------------------------------------------------------------------ main
def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Smart Ads edge client")
    ap.add_argument("--cycles", type=int, help="stop after this many cycles (default: run until Ctrl+C)")
    ap.add_argument("--no-camera", action="store_true", help="use fake audience counts instead of the webcam")
    ap.add_argument("--dry-run", action="store_true", help="no VLC: print the ads instead of showing them")
    ap.add_argument("--speed", type=float, default=1.0, help="dry run only: 0.1 = ten times faster")
    ap.add_argument("--windowed", action="store_true", help="VLC in a window, not full screen")
    ap.add_argument("--cycle-seconds", type=int, help="override cycle_seconds from the config")
    ap.add_argument("--show-camera", action="store_true",
                    help="show the 5 snapshot frames with person boxes and the zone (test/demo)")
    args = ap.parse_args(argv)

    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    config = load_config()
    if args.cycle_seconds:
        config["cycle_seconds"] = args.cycle_seconds
    ads, policy = load_json(config["ads_file"]), load_json(config["policy_file"])

    edge_log = EdgeLog(EDGE_DIR / config["db_file"], node_id=config["node_id"])
    engine = DecisionEngine(base_cooldown_s=config["base_cooldown_s"])
    state = edge_log.load_engine_state()
    if state:
        engine.load_dict(state)  # continue cooldowns and round-robin after a restart

    if args.dry_run:
        from player.player import DryRunPlayer
        player = DryRunPlayer(speed=args.speed)
    else:
        from player.player import VLCPlayer
        player = VLCPlayer(fullscreen=not args.windowed)

    print(f"Edge node {config['node_id']} | venue {policy.get('venue_id')} | banned: "
          f"{', '.join(policy.get('banned_categories', [])) or 'none'} | {len(ads)} ads | "
          f"cycle {config['cycle_seconds']} s | {'fake audience' if args.no_camera else 'camera'} | "
          f"{'dry run' if args.dry_run else 'VLC'}")
    if not args.no_camera:
        print("Loading YOLOv8 and the M2 models ...")
    audience = FakeAudience() if args.no_camera else camera_audience(config, policy, show=args.show_camera)

    EdgeNode(config, ads, policy, player, audience, edge_log, engine).run(args.cycles)
    edge_log.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
