import argparse
import json
from pathlib import Path

from engine.decision_engine import DecisionEngine

DATA = Path(__file__).parent / "sample_data"

# Fake cycles: (label, counts). Each cycle is 60 s after the previous one.
CYCLES = [
    ("Mostly children", {"child": 4, "teen": 0, "adult": 1, "family_groups": 0}),
    ("Same audience again (cooldown)", {"child": 4, "teen": 0, "adult": 1, "family_groups": 0}),
    ("Family arrives", {"child": 2, "teen": 0, "adult": 3, "family_groups": 1}),
    ("Tie child = adult (round-robin)", {"child": 2, "teen": 0, "adult": 2, "family_groups": 0}),
    ("Tie again (other group's turn)", {"child": 3, "teen": 0, "adult": 3, "family_groups": 0}),
    ("Teenagers", {"child": 0, "teen": 5, "adult": 1, "family_groups": 0}),
    ("Nobody there (Level 3 skipped)", {"child": 0, "teen": 0, "adult": 0, "family_groups": 0}),
]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--venue", choices=["mall", "hospital"], default="mall")
    args = parser.parse_args()

    ads = json.loads((DATA / "ads.json").read_text())
    policy = json.loads((DATA / f"policy_{args.venue}.json").read_text())
    engine = DecisionEngine(base_cooldown_s=300)

    print(f"Venue: {args.venue}   banned: {policy['banned_categories'] or 'none'}\n")
    now = 0.0
    for label, c in CYCLES:
        counts = {"total": c["child"] + c["teen"] + c["adult"], **c,
                  "people_in_families": 0, "camera_ok": True}
        playlist = engine.generate_playlist(counts, ads, policy, now)

        target = engine.last_served_group if counts["total"] > 0 else "none (Level 3 skipped)"
        print(f"[t={int(now):>3}s] {label}")
        print(f"         counts: child={c['child']} teen={c['teen']} adult={c['adult']} "
              f"family_groups={c['family_groups']}   target group: {target}")
        for ad in playlist:
            print(f"         -> {ad['title']:<24} {ad['target_tag']:<6} w={ad['importance_weight']}")

        # pretend the first ad of the playlist was played (the player M4 does this)
        if playlist:
            engine.record_played(playlist[0]["ad_id"], now)
        now += 60
        print()


if __name__ == "__main__":
    main()
