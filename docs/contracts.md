# Module contracts (30% milestone)

These are the data formats the modules hand to each other. Each member can build a
module alone and test it with fake data in these formats, and the code will still fit
together on integration day. Change a contract only when both members agree, and
update this file in the same Pull Request.

Field names follow the SRDS (FR-4.7) and the ERD (Figure 5.4).

## Age groups (SRDS, Definitions)

| Group | Estimated age |
|---|---|
| `CHILD` | below 13 |
| `TEEN` | 13 to 17 |
| `ADULT` | 18 or above |

A Family group is a cluster of 2 to 6 people (configurable) with at least one `ADULT`
and at least one `CHILD` or `TEEN` (FR-4.5). It is a group-level count and does not
change the individual counts.

---

## 1. Person (M1 → M2), one per detected person, in memory only

```json
{ "box": [x1, y1, x2, y2], "confidence": 0.91, "face": null, "group": null }
```

| Field | Type | Filled by | Notes |
|---|---|---|---|
| `box` | 4 ints, pixels | M1 | After NMS, only boxes inside the camera zone (FR-4.2) |
| `confidence` | float 0–1 | M1 | YOLOv8 score |
| `face` | 4 ints or `null` | M2 | Face box inside `box`, `null` if no face found |
| `group` | `"CHILD"`, `"TEEN"`, `"ADULT"` | M2 | Exactly one per person (FR-4.3) |

M1 returns a list of these for each frame. Until M2 is ready, M1 sets every `group`
to `"ADULT"` so the pipeline can run end to end.

Persons are never written to disk, logged or sent anywhere. The frame and the list are
deleted as soon as the counts are made (FR-4.15).

## 2. Counts (M1/M2 → M3, M4), one per cycle

```json
{
  "captured_at": "2026-12-08T10:00:05Z",
  "total": 5,
  "child": 2,
  "teen": 0,
  "adult": 3,
  "family_groups": 1,
  "people_in_families": 3,
  "camera_ok": true
}
```

Rules (FR-4.6, FR-4.9):
- Each of `child`, `teen`, `adult`, `family_groups`, `people_in_families` is the
  median across the 5 frames.
- `total = child + teen + adult` (computed after the medians, not a median itself).
- If `family_groups == 0`, then `people_in_families == 0`.
- `people_in_families <= total`.
- `camera_ok` is `false` when the counts were reused because the camera failed. After
  `camera_fallback_cycles` (default 2) failed cycles, all counts are `0`.

M4 saves this object in the SQLite `audience_count` table.

## 3. ads.json (M8 → M3, M4)

Exported by the portal's "Export for edge" button and read by the edge client.

```json
[
  {
    "ad_id": 1,
    "title": "ToyLand 50% Off",
    "file": "ads_cache/toyland.mp4",
    "duration_sec": 15,
    "category": "toys",
    "target_tag": "CHILD",
    "importance_weight": 8
  }
]
```

| Field | Type | Notes |
|---|---|---|
| `ad_id` | int | Same as `ad.ad_id` in PostgreSQL |
| `file` | string | Path relative to `edge-client/` |
| `category` | string | Lower-case, underscores, e.g. `fast_food` |
| `target_tag` | `"CHILD"`, `"TEEN"`, `"ADULT"`, `"FAMILY"` | One value (ERD) |
| `importance_weight` | int 1–10 | Higher plays first at Level 4 and has a shorter cooldown: `base × (11 − weight) / 10` (SRDS Definitions) |

Only ads with status `ACTIVE` are exported.

## 4. policy.json (M7 → M3, M4)

One file per venue the node belongs to.

```json
{
  "venue_id": 1,
  "banned_categories": ["fast_food", "energy_drink"],
  "default_playlist": [3, 1, 2],
  "camera_zone": {
    "zone_area": { "x": 0.1, "y": 0.0, "w": 0.8, "h": 1.0 },
    "closeness_threshold": 1.5,
    "max_family_size": 6
  }
}
```

- `default_playlist` is a list of `ad_id`s in play order (FR-2.7). It is played only
  when no ad passes the engine.
- `zone_area` values are fractions of the frame width and height (0–1), so they work
  for any camera resolution. M1 ignores every box whose center is outside this area.

---

## Decided

`docs/api-contract.md` (the sync API, 60%) uses the same formats as this file and the
database: one upper-case `target_tag` per ad, and integer `ad_id` / `venue_id`.
Earlier drafts used a list of targets and text IDs such as `"A-07"`; those are no
longer used.
