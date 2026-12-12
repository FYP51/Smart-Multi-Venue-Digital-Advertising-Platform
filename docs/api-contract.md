# Edge ↔ Cloud API contract (REST over JSON, HTTPS)

All edge calls send header `Authorization: Bearer <node token>`.
Edge nodes always start the connection (SRDS 3.3.4).

Field names and value formats are the same as in the database (ERD, SRDS Figure 5.4)
and in `docs/contracts.md`:
- IDs (`ad_id`, `venue_id`) are integers, the database primary keys. Only `node_id`
  is text (e.g. `"N-01"`), because the Administrator types it.
- Each ad has exactly one `target_tag`: `"CHILD"`, `"TEEN"`, `"ADULT"` or `"FAMILY"`.
- Age groups are upper case everywhere: `"CHILD"`, `"TEEN"`, `"ADULT"`.
- Times are UTC, ISO 8601, ending in `Z`.

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/edge/auth` | POST | Node exchanges `node_id` + `api_key` for a token |
| `/api/edge/config` | GET | Ads, venue policies, camera zone, default playlist, cycle length |
| `/api/edge/sync` | POST | Batch upload of audience logs, playback events, dwell results, telemetry |
| `/api/edge/heartbeat` | POST | Node status: Online / Degraded |

## POST /api/edge/sync
```json
{
  "node_id": "N-01",
  "batch_id": "6f1c…uuid",
  "audience": [
    { "local_id": 101, "cycle_at": "2026-12-03T10:00:00Z",
      "total": 3, "child": 1, "teen": 0, "adult": 2,
      "family_groups": 1, "people_in_families": 2 }
  ],
  "playback": [
    { "local_id": 55, "ad_id": 7,
      "start": "2026-12-03T10:00:01Z", "end": "2026-12-03T10:00:16Z" }
  ],
  "dwell": [
    { "playback_local_id": 55, "group": "ADULT", "viewers": 2,
      "avg_dwell_s": 9.5, "avg_attention_s": 6.0, "attention_rate": 0.63 }
  ],
  "telemetry": [
    { "at": "2026-12-03T10:00:00Z", "camera_ok": true, "error": null }
  ]
}
```
Response: `{ "accepted": true, "batch_id": "…" }`.
The server ignores a `batch_id` it has already stored, so a retry never creates duplicates (FR-7.3).
The edge marks rows as synced only after `accepted: true`.

## GET /api/edge/config
```json
{
  "venue_id": 2,
  "cycle_seconds": 60,
  "banned_categories": ["fast_food", "energy_drink"],
  "default_playlist": [5, 6],
  "camera_zone": {
    "zone_area": { "x": 0.1, "y": 0.0, "w": 0.8, "h": 1.0 },
    "closeness_threshold": 1.5,
    "max_family_size": 6
  },
  "ads": [
    { "ad_id": 7, "title": "Mega Burger Deal", "url": "https://…/mega_burger.mp4",
      "duration_sec": 15, "category": "fast_food", "target_tag": "FAMILY",
      "importance_weight": 6 }
  ]
}
```
- `url` is where the edge downloads the video. After downloading it to
  `edge-client/ads_cache/`, the edge writes the local path as `file` in its
  `ads.json` (`docs/contracts.md` section 3).
- `default_playlist` and `ads` follow the same rules as `policy.json` and `ads.json`
  in `docs/contracts.md`. Only ads with status `ACTIVE` are sent.
