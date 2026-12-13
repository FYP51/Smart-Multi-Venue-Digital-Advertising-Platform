"""Local SQLite log of the edge node (Module M4, UC-15, FR-6.3, FR-7.1).

Tables (SRDS section 5: local copies of AUDIENCE_COUNT, PLAYBACK_EVENT and
TELEMETRY / node log, each with a synced flag):

    audience_count   one row per cycle: the Counts JSON of M1 (docs/contracts.md section 2)
    playback_event   one row per ad played: ad_id, node_id, start and end time (FR-6.3)
    node_log         telemetry: start-up, camera failures, skipped ads, errors
    engine_state     the decision engine's memory between restarts (cooldowns, round-robin)

Every record gets a unique record_id (UUID) and synced = 0 ("pending"). The
sync agent (60% milestone) uploads pending rows and then marks them synced
(FR-7.3), so a retry never creates duplicates and nothing is lost offline.

Look at the log of a running or finished node:
    python -m storage.logger            (from edge-client/, prints the latest rows)
"""
from __future__ import annotations

import json
import sqlite3
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path

EDGE_DIR = Path(__file__).resolve().parents[1]
DEFAULT_DB = EDGE_DIR / "edge.db"

SYNCED_TABLES = ("audience_count", "playback_event", "node_log")

SCHEMA = """
CREATE TABLE IF NOT EXISTS audience_count (
    local_id           INTEGER PRIMARY KEY AUTOINCREMENT,
    record_id          TEXT NOT NULL UNIQUE,
    node_id            TEXT NOT NULL,
    captured_at        TEXT NOT NULL,
    total              INTEGER NOT NULL,
    child              INTEGER NOT NULL,
    teen               INTEGER NOT NULL,
    adult              INTEGER NOT NULL,
    family_groups      INTEGER NOT NULL,
    people_in_families INTEGER NOT NULL,
    camera_ok          INTEGER NOT NULL,
    synced             INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS playback_event (
    local_id    INTEGER PRIMARY KEY AUTOINCREMENT,
    record_id   TEXT NOT NULL UNIQUE,
    node_id     TEXT NOT NULL,
    ad_id       INTEGER NOT NULL,
    start_time  TEXT NOT NULL,
    end_time    TEXT,             -- empty while the ad is still playing
    completed   INTEGER NOT NULL DEFAULT 0,
    synced      INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS node_log (
    local_id   INTEGER PRIMARY KEY AUTOINCREMENT,
    record_id  TEXT NOT NULL UNIQUE,
    node_id    TEXT NOT NULL,
    logged_at  TEXT NOT NULL,
    level      TEXT NOT NULL,     -- INFO, WARNING, ERROR
    event      TEXT NOT NULL,     -- e.g. STARTUP, CAMERA_UNAVAILABLE, AD_SKIPPED
    details    TEXT,
    synced     INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS engine_state (
    key    TEXT PRIMARY KEY,
    value  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audience_synced ON audience_count(synced);
CREATE INDEX IF NOT EXISTS idx_playback_synced ON playback_event(synced);
CREATE INDEX IF NOT EXISTS idx_nodelog_synced  ON node_log(synced);
"""


def utc_iso(epoch: float | None = None) -> str:
    dt = datetime.now(timezone.utc) if epoch is None else datetime.fromtimestamp(epoch, timezone.utc)
    return dt.strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def new_record_id() -> str:
    return str(uuid.uuid4())


class EdgeLog:
    """All writes of one edge node. Use ':memory:' as the path in tests."""

    def __init__(self, path: str | Path = DEFAULT_DB, node_id: str = "N-01"):
        self.node_id = node_id
        self.db = sqlite3.connect(str(path))
        self.db.row_factory = sqlite3.Row
        self.db.executescript(SCHEMA)
        self.db.commit()

    # ------------------------------------------------------------- writes
    def log_counts(self, counts: dict) -> int:
        """Save one Counts JSON (docs/contracts.md section 2). Returns local_id."""
        cur = self.db.execute(
            """INSERT INTO audience_count (record_id, node_id, captured_at, total, child, teen, adult,
                                           family_groups, people_in_families, camera_ok)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (new_record_id(), self.node_id, counts.get("captured_at") or utc_iso(), counts["total"], counts["child"],
             counts["teen"], counts["adult"], counts["family_groups"], counts["people_in_families"],
             int(bool(counts.get("camera_ok", True)))),
        )
        self.db.commit()
        return cur.lastrowid

    def start_playback(self, ad_id: int, started_at: float) -> int:
        """Called when an ad starts. The row exists even if the node stops mid-ad."""
        cur = self.db.execute(
            "INSERT INTO playback_event (record_id, node_id, ad_id, start_time) VALUES (?, ?, ?, ?)",
            (new_record_id(), self.node_id, ad_id, utc_iso(started_at)),
        )
        self.db.commit()
        return cur.lastrowid

    def end_playback(self, local_id: int, ended_at: float, completed: bool) -> None:
        self.db.execute(
            "UPDATE playback_event SET end_time = ?, completed = ? WHERE local_id = ?",
            (utc_iso(ended_at), int(completed), local_id),
        )
        self.db.commit()

    def log_event(self, level: str, event: str, details: str | None = None) -> int:
        cur = self.db.execute(
            "INSERT INTO node_log (record_id, node_id, logged_at, level, event, details) VALUES (?, ?, ?, ?, ?, ?)",
            (new_record_id(), self.node_id, utc_iso(), level, event, details),
        )
        self.db.commit()
        return cur.lastrowid

    # ------------------------------------------------------ engine memory
    def save_engine_state(self, state: dict) -> None:
        self.db.execute(
            "INSERT INTO engine_state (key, value) VALUES ('decision_engine', ?) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (json.dumps(state),),
        )
        self.db.commit()

    def load_engine_state(self) -> dict | None:
        row = self.db.execute("SELECT value FROM engine_state WHERE key = 'decision_engine'").fetchone()
        return json.loads(row["value"]) if row else None

    # ----------------------------------------------- for the sync agent (60%)
    def pending(self, table: str, limit: int = 500) -> list[dict]:
        """Rows not uploaded yet (synced = 0), oldest first."""
        if table not in SYNCED_TABLES:
            raise ValueError(f"unknown table {table}")
        rows = self.db.execute(f"SELECT * FROM {table} WHERE synced = 0 ORDER BY local_id LIMIT ?", (limit,))
        return [dict(r) for r in rows]

    def mark_synced(self, table: str, record_ids: list[str]) -> int:
        """Called only after the cloud has acknowledged these records (FR-7.3)."""
        if table not in SYNCED_TABLES:
            raise ValueError(f"unknown table {table}")
        if not record_ids:
            return 0
        marks = ",".join("?" * len(record_ids))
        cur = self.db.execute(f"UPDATE {table} SET synced = 1 WHERE record_id IN ({marks})", record_ids)
        self.db.commit()
        return cur.rowcount

    # ------------------------------------------------------------- reads
    def latest(self, table: str, limit: int = 10) -> list[dict]:
        if table not in SYNCED_TABLES:
            raise ValueError(f"unknown table {table}")
        rows = self.db.execute(f"SELECT * FROM {table} ORDER BY local_id DESC LIMIT ?", (limit,))
        return [dict(r) for r in rows]

    def count(self, table: str) -> tuple[int, int]:
        """(all rows, pending rows)"""
        if table not in SYNCED_TABLES:
            raise ValueError(f"unknown table {table}")
        total = self.db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
        pending = self.db.execute(f"SELECT COUNT(*) FROM {table} WHERE synced = 0").fetchone()[0]
        return total, pending

    def close(self) -> None:
        self.db.close()


def show(path: Path = DEFAULT_DB, limit: int = 8) -> None:
    """Print what the node has logged: python -m storage.logger"""
    if not Path(path).exists():
        print(f"No log yet: {path} (run main.py first)")
        return
    log = EdgeLog(path)
    for table in SYNCED_TABLES:
        total, pending = log.count(table)
        print(f"\n== {table}: {total} rows, {pending} pending sync")
        for row in reversed(log.latest(table, limit)):
            row.pop("record_id", None)
            print("  ", {k: v for k, v in row.items() if k not in ("node_id", "synced")})
    log.close()


if __name__ == "__main__":
    show(Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_DB)
