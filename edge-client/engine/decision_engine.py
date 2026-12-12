from __future__ import annotations

import json
import logging
from pathlib import Path

log = logging.getLogger(__name__)

# Order used for round-robin between tied groups (FR-5.6).
GROUPS = ("CHILD", "TEEN", "ADULT")

# Count keys compared to decide whether the audience "stays the same"
# (SRDS Definitions: Child, Teen, Adult and Family group counts all equal).
SAME_AUDIENCE_KEYS = ("child", "teen", "adult", "family_groups")

DEFAULT_BASE_COOLDOWN_S = 300  # 5 minutes, overridden by config.json


def cooldown_seconds(importance_weight: int, base_cooldown_s: float) -> float:
    """Cooldown(ad) = baseCooldown x (11 - importanceWeight) / 10  (SRDS Definitions).

    Weight 10 waits 0.1 x base (30 s for a 5 min base); weight 1 waits the full base.
    """
    weight = min(max(int(importance_weight), 1), 10)  # keep inside 1..10
    return base_cooldown_s * (11 - weight) / 10


def same_audience(counts: dict, prev_counts: dict | None) -> bool:
    """True when Child, Teen, Adult and Family group counts all equal last cycle's."""
    if prev_counts is None:
        return False
    return all(counts.get(k, 0) == prev_counts.get(k, 0) for k in SAME_AUDIENCE_KEYS)


class DecisionEngine:
    """Keeps the state needed between cycles and generates each playlist.

    State (saved between cycles, later stored in SQLite by M4):
        previous_counts      counts of the last cycle (for Level 2)
        last_served_group    last group chosen by round-robin (FR-5.6)
        last_valid_playlist  copies of the ads in the last normal playlist (for 2a);
                             full ads, so they still exist after ads.json changes
        last_played          {ad_id: time the ad last started playing}
    """

    def __init__(self, base_cooldown_s: float = DEFAULT_BASE_COOLDOWN_S):
        self.base_cooldown_s = base_cooldown_s
        self.previous_counts: dict | None = None
        self.last_served_group: str | None = None
        self.last_valid_playlist: list[dict] = []
        self.last_played: dict[int, float] = {}

    # ------------------------------------------------------------------ main
    def generate_playlist(self, counts: dict, ads: list[dict], policy: dict, now: float) -> list[dict]:
        """Return the ordered playlist (list of ad dicts) for this cycle.

        counts  Counts JSON for this cycle (docs/contracts.md section 2)
        ads     every ad cached on the node (ads.json)
        policy  this venue's policy.json
        now     current time in seconds (time.time())
        """
        prev_counts = self.previous_counts
        self.previous_counts = dict(counts)  # saved before anything else (pseudocode)

        banned = set(policy.get("banned_categories", []))
        ads_by_id = {ad["ad_id"]: ad for ad in ads}

        # ---- Level 1: venue policy filter (always first) ----
        allowed = [ad for ad in ads if ad["category"] not in banned]

        if not allowed:  # UC-13 alternative 2a
            log.warning("all ads blocked by venue policy")
            safe = [ad for ad in self.last_valid_playlist if ad["category"] not in banned]
            if safe:
                return safe
            return [ads_by_id[ad_id] for ad_id in policy.get("default_playlist", []) if ad_id in ads_by_id]

        # ---- Level 2: anti-fatigue cooldown (only when the audience is the same) ----
        eligible = allowed
        if same_audience(counts, prev_counts):
            eligible = [ad for ad in allowed if not self._in_cooldown(ad, now)]

        if not eligible:  # UC-13 alternative 3a: every ad is in cooldown
            oldest = min(allowed, key=lambda ad: self.last_played.get(ad["ad_id"], float("-inf")))
            return [oldest]

        # ---- Level 3: demographic priority ----
        if counts.get("total", 0) > 0:
            target = self._choose_target_group(counts)
            self.last_served_group = target  # stored for the next cycle (FR-5.6)
            has_family = counts.get("family_groups", 0) >= 1
            matching = [
                ad for ad in eligible
                if ad["target_tag"] == target or (ad["target_tag"] == "FAMILY" and has_family)
            ]
            if matching:
                eligible = matching
        # else: UC-13 alternative 4b, all counts zero -> Level 3 skipped

        # ---- Level 4: importance weight (highest first; stable for equal weights) ----
        playlist = sorted(eligible, key=lambda ad: ad["importance_weight"], reverse=True)

        self.last_valid_playlist = [dict(ad) for ad in playlist]
        return playlist

    def record_played(self, ad_id: int, started_at: float) -> None:
        """Call this from the player (M4) every time an ad starts playing."""
        self.last_played[ad_id] = started_at

    # --------------------------------------------------------------- helpers
    def _in_cooldown(self, ad: dict, now: float) -> bool:
        last = self.last_played.get(ad["ad_id"])
        if last is None:  # never played -> not in cooldown
            return False
        return now - last < cooldown_seconds(ad["importance_weight"], self.base_cooldown_s)

    def _choose_target_group(self, counts: dict) -> str:
        """Dominant group; on a tie, the next tied group after last_served_group."""
        group_counts = {g: counts.get(g.lower(), 0) for g in GROUPS}
        top = max(group_counts.values())
        dominant = [g for g in GROUPS if group_counts[g] == top]

        if len(dominant) == 1:
            return dominant[0]

        # Tie: walk the fixed order CHILD -> TEEN -> ADULT -> CHILD ... starting
        # just after the last served group, and take the first tied group found.
        if self.last_served_group not in GROUPS:
            return dominant[0]
        start = GROUPS.index(self.last_served_group)
        for step in range(1, len(GROUPS) + 1):
            candidate = GROUPS[(start + step) % len(GROUPS)]
            if candidate in dominant:
                return candidate
        return dominant[0]  # not reached

    # ----------------------------------------------------------- persistence
    def to_dict(self) -> dict:
        return {
            "previous_counts": self.previous_counts,
            "last_served_group": self.last_served_group,
            "last_valid_playlist": self.last_valid_playlist,
            "last_played": {str(k): v for k, v in self.last_played.items()},
        }

    def load_dict(self, data: dict) -> None:
        self.previous_counts = data.get("previous_counts")
        self.last_served_group = data.get("last_served_group")
        self.last_valid_playlist = list(data.get("last_valid_playlist", []))
        self.last_played = {int(k): float(v) for k, v in data.get("last_played", {}).items()}

    def save_state(self, path: str | Path) -> None:
        """Temporary JSON storage until M4 moves the state into SQLite."""
        Path(path).write_text(json.dumps(self.to_dict(), indent=2))

    def load_state(self, path: str | Path) -> None:
        p = Path(path)
        if p.exists():
            self.load_dict(json.loads(p.read_text()))
