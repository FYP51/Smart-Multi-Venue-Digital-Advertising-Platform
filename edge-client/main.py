"""Edge client main loop.

Cycle:
  play playlist (UC-14) + dwell sampling (UC-12)
  -> 5-frame snapshot (UC-11)
  -> generate adaptive playlist (UC-13)
  -> log events (UC-15), background sync
"""
import json
from pathlib import Path

CONFIG = json.loads((Path(__file__).parent / "config.json").read_text())


def main():
    print(f"Edge node {CONFIG['node_id']} starting...")
    # TODO: load cached ads + policies from local DB
    # TODO: loop: play -> snapshot -> decide -> log


if __name__ == "__main__":
    main()
