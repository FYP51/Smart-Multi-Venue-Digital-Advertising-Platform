"""Tests for M4: SQLite log, player and the main loop. Run from edge-client/:  pytest -v tests/test_m4.py

Everything runs without a camera, a screen or VLC (fake parts, ':memory:' database).
The VLC test at the end runs only where VLC is installed.
"""
import json
import os
import time
import uuid
from pathlib import Path

import pytest

from engine.decision_engine import DecisionEngine
from main import EdgeNode, FakeAudience, fallback_playlist, first_playlist
from player.player import DryRunPlayer, PlayResult, check_file
from storage.logger import EdgeLog

EDGE = Path(__file__).resolve().parents[1]
ADS = json.loads((EDGE / "engine/sample_data/ads.json").read_text())
MALL = json.loads((EDGE / "engine/sample_data/policy_mall.json").read_text())
HOSPITAL = json.loads((EDGE / "engine/sample_data/policy_hospital.json").read_text())
CONFIG = {"cycle_seconds": 30, "node_id": "N-01"}


def counts(child=0, teen=0, adult=0, family_groups=0, camera_ok=True):
    return {"captured_at": "2026-12-12T10:00:00Z", "total": child + teen + adult, "child": child, "teen": teen,
            "adult": adult, "family_groups": family_groups, "people_in_families": 0, "camera_ok": camera_ok}


# ---------------------------------------------------------------- fakes
class FakePlayer:
    """Plays instantly; `missing` ad files fail like UC-14 2a."""

    def __init__(self, missing=()):
        self.missing = {str(m) for m in missing}
        self.played, self.closed = [], False
        self.t = 1000.0

    def play(self, path, duration_s, title="", on_start=None):
        if Path(path).name in self.missing:
            return PlayResult(ok=False, error=f"file not found: {path}")
        start = self.t
        if on_start:
            on_start(start)
        self.t += duration_s
        self.played.append(Path(path).name)
        return PlayResult(ok=True, started_at=start, ended_at=self.t, completed=True)

    def close(self):
        self.closed = True


class ScriptedAudience:
    def __init__(self, *snapshots):
        self.snapshots = list(snapshots)

    def snapshot(self):
        return self.snapshots.pop(0)


def node(policy=MALL, player=None, audience=None, config=CONFIG):
    log = EdgeLog(":memory:", node_id="N-01")
    return EdgeNode(config, ADS, policy, player or FakePlayer(), audience or ScriptedAudience(counts(adult=2)),
                    log, DecisionEngine(base_cooldown_s=300), clock=lambda: 2000.0, idle_sleep=lambda s: None)


# ====================================================== SQLite (FR-7.1)
class TestLog:
    def test_counts_are_saved_pending_with_a_unique_id(self):
        log = EdgeLog(":memory:")
        log.log_counts(counts(child=2, adult=1))
        row = log.pending("audience_count")[0]
        assert (row["child"], row["adult"], row["total"], row["synced"]) == (2, 1, 3, 0)
        assert uuid.UUID(row["record_id"])  # FR-7.3: unique record id
        assert row["node_id"] == "N-01"

    def test_playback_start_is_written_before_the_end(self):
        log = EdgeLog(":memory:")
        rid = log.start_playback(7, time.time())
        row = log.latest("playback_event")[0]
        assert row["ad_id"] == 7 and row["end_time"] is None and row["completed"] == 0
        log.end_playback(rid, time.time(), completed=True)
        row = log.latest("playback_event")[0]
        assert row["end_time"] and row["completed"] == 1

    def test_times_are_utc_iso(self):
        log = EdgeLog(":memory:")
        log.start_playback(1, 0.0)
        assert log.latest("playback_event")[0]["start_time"] == "1970-01-01T00:00:00.000Z"

    def test_node_log_keeps_level_event_details(self):
        log = EdgeLog(":memory:")
        log.log_event("ERROR", "AD_SKIPPED", "ad 3: file not found")
        row = log.latest("node_log")[0]
        assert (row["level"], row["event"], row["details"]) == ("ERROR", "AD_SKIPPED", "ad 3: file not found")

    def test_mark_synced_only_touches_the_given_records(self):
        log = EdgeLog(":memory:")
        log.log_counts(counts(adult=1))
        log.log_counts(counts(adult=2))
        first = log.pending("audience_count")[0]["record_id"]
        assert log.mark_synced("audience_count", [first]) == 1
        assert log.count("audience_count") == (2, 1)  # 2 rows, 1 still pending

    def test_unknown_table_is_refused(self):
        with pytest.raises(ValueError):
            EdgeLog(":memory:").pending("users; DROP TABLE x")

    def test_engine_state_round_trip(self):
        log = EdgeLog(":memory:")
        assert log.load_engine_state() is None
        log.save_engine_state({"last_served_group": "TEEN"})
        log.save_engine_state({"last_served_group": "ADULT"})  # overwrite, not a second row
        assert log.load_engine_state() == {"last_served_group": "ADULT"}

    def test_data_survives_reopening_the_file(self, tmp_path):
        db = tmp_path / "edge.db"
        log = EdgeLog(db)
        log.log_counts(counts(teen=4))
        log.close()
        assert EdgeLog(db).latest("audience_count")[0]["teen"] == 4


# ====================================================== player
class TestPlayer:
    def test_missing_and_empty_files_are_reported(self, tmp_path):
        assert "not found" in check_file(tmp_path / "nope.mp4")
        empty = tmp_path / "empty.mp4"
        empty.write_bytes(b"")
        assert "empty" in check_file(empty)

    def test_dry_run_reports_real_start_and_end(self, tmp_path):
        f = tmp_path / "ad.mp4"
        f.write_bytes(b"x")
        starts = []
        r = DryRunPlayer(speed=0, quiet=True).play(f, 15, on_start=starts.append)
        assert r.ok and r.completed and r.started_at <= r.ended_at
        assert starts == [r.started_at]

    def test_dry_run_missing_file_is_not_started(self, tmp_path):
        starts = []
        r = DryRunPlayer(speed=0, quiet=True).play(tmp_path / "nope.mp4", 15, on_start=starts.append)
        assert not r.ok and starts == []

    def test_demo_videos_exist_for_every_sample_ad(self):
        missing = [a["file"] for a in ADS if check_file(EDGE / a["file"])]
        if missing:
            pytest.skip(f"demo videos not copied into ads_cache yet: {missing}")


# ====================================================== playlists
class TestPlaylists:
    def test_first_playlist_is_the_venue_default(self):
        assert [a["ad_id"] for a in first_playlist(ADS, MALL)] == MALL["default_playlist"]

    def test_first_playlist_without_default_is_allowed_ads_by_weight(self):
        p = first_playlist(ADS, {**HOSPITAL, "default_playlist": []})
        assert all(a["category"] not in HOSPITAL["banned_categories"] for a in p)
        assert [a["importance_weight"] for a in p] == sorted((a["importance_weight"] for a in p), reverse=True)

    def test_fallback_rechecks_the_last_playlist_against_the_policy(self):
        last = [a for a in ADS if a["ad_id"] in (5, 7)]  # 7 is fast_food
        assert [a["ad_id"] for a in fallback_playlist(last, ADS, HOSPITAL)] == [5]

    def test_fallback_uses_default_when_nothing_passes(self):
        last = [a for a in ADS if a["ad_id"] == 7]
        assert [a["ad_id"] for a in fallback_playlist(last, ADS, HOSPITAL)] == HOSPITAL["default_playlist"]


# ====================================================== the loop
class TestLoop:
    def test_one_cycle_plays_logs_counts_and_builds_next_playlist(self):
        n = node(audience=ScriptedAudience(counts(child=3, adult=1)))
        s = n.step()
        assert [a["ad_id"] for a in s["played"]] == [6, 7]  # default 6,7,1: two 15 s ads fill 30 s
        assert n.log.count("playback_event") == (2, 2)
        assert n.log.count("audience_count") == (1, 1)
        assert [a["target_tag"] for a in s["next"]] == ["CHILD", "CHILD"]  # dominant group: children

    def test_every_played_ad_has_start_and_end(self):
        n = node()
        n.step()
        for row in n.log.latest("playback_event"):
            assert row["start_time"] and row["end_time"] and row["completed"] == 1 and row["node_id"] == "N-01"

    def test_played_ads_feed_the_engine_cooldown(self):
        n = node()
        n.step()
        assert set(n.engine.last_played) == {6, 7}

    def test_missing_file_is_skipped_logged_and_next_ad_plays(self):
        n = node(player=FakePlayer(missing=["fun_park.mp4"]))
        s = n.step()
        assert [a["ad_id"] for a in s["played"]] == [7, 1]
        errors = [r for r in n.log.latest("node_log") if r["event"] == "AD_SKIPPED"]
        assert len(errors) == 1 and "ad 6" in errors[0]["details"]

    def test_no_playable_ad_is_logged_and_the_loop_continues(self):
        n = node(player=FakePlayer(missing=[Path(a["file"]).name for a in ADS]))
        s = n.step()
        assert s["played"] == []
        assert any(r["event"] == "NO_PLAYABLE_AD" for r in n.log.latest("node_log"))
        assert s["next"]  # still a playlist for the next cycle

    def test_banned_ads_never_play_at_the_hospital(self):
        aud = FakeAudience()
        n = node(policy=HOSPITAL, audience=aud, config={"cycle_seconds": 60, "node_id": "N-02"})
        played = [a for _ in range(6) for a in n.step()["played"]]
        assert played and all(a["category"] not in HOSPITAL["banned_categories"] for a in played)

    def test_camera_failure_is_logged(self):
        n = node(audience=ScriptedAudience(counts(adult=1, camera_ok=False)))
        n.step()
        assert any(r["event"] == "CAMERA_UNAVAILABLE" for r in n.log.latest("node_log"))

    def test_engine_memory_is_saved_every_cycle(self):
        n = node(audience=ScriptedAudience(counts(child=2, adult=2)))
        n.step()
        state = n.log.load_engine_state()
        assert state["last_served_group"] in ("CHILD", "ADULT") and state["last_played"]

    def test_run_logs_startup_and_shutdown_and_closes_the_player(self):
        player = FakePlayer()
        n = node(player=player, audience=ScriptedAudience(counts(adult=1), counts(adult=1)))
        n.run(cycles=2)
        events = [r["event"] for r in reversed(n.log.latest("node_log"))]
        assert events[0] == "STARTUP" and events[-1] == "SHUTDOWN" and player.closed


# ====================================================== real VLC (optional)
def _vlc_ok():
    try:
        import vlc
        return vlc.Instance(["--quiet"]) is not None
    except Exception:
        return False


# Opt-in: a crash inside VLC itself would stop the whole pytest run, so this test only
# runs with  RUN_VLC_TEST=1 . On a laptop, check VLC with:  python -m player.player
@pytest.mark.skipif(os.environ.get("RUN_VLC_TEST") != "1" or not _vlc_ok()
                    or check_file(EDGE / "ads_cache/toyland.mp4") is not None,
                    reason="real VLC test is opt-in (RUN_VLC_TEST=1); use: python -m player.player")
def test_real_vlc_plays_a_demo_ad_to_the_end():
    from player.player import VLCPlayer

    p = VLCPlayer(fullscreen=False, extra_args=["--vout=dummy", "--aout=dummy"])  # no window needed
    try:
        r = p.play(EDGE / "ads_cache/toyland.mp4", 15)
        assert r.ok and r.completed
        assert 13 <= r.ended_at - r.started_at <= 18
        bad = EDGE / "ads_cache/_broken_test.mp4"
        bad.write_bytes(b"this is not a video")
        try:
            assert not p.play(bad, 15).ok  # UC-14 2a: corrupt file
        finally:
            bad.unlink()
    finally:
        p.close()
