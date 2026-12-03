# Edge ↔ Cloud API contract (REST over JSON, HTTPS)

All edge calls send header `Authorization: Bearer <node token>`.
Edge nodes always start the connection (SRDS 3.3.4).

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
    { "local_id": 55, "ad_id": "A-07",
      "start": "2026-12-03T10:00:01Z", "end": "2026-12-03T10:00:16Z" }
  ],
  "dwell": [
    { "playback_local_id": 55, "group": "adult", "viewers": 2,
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
  "venue_id": "V-01",
  "cycle_seconds": 60,
  "banned_categories": ["fast_food"],
  "camera_zone": { "x": 0.1, "y": 0.0, "w": 0.8, "h": 1.0 },
  "default_playlist": ["A-01", "A-02"],
  "ads": [
    { "ad_id": "A-07", "url": "https://…/a07.mp4", "category": "toys",
      "target": ["child", "family"], "importance_weight": 8, "duration_s": 15 }
  ]
}
```
