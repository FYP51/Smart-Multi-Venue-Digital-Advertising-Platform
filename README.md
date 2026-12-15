# Smart Multi-Venue Digital Advertising Platform
### with Real-Time Audience Analytics and Adaptive Scheduling

Final Year Project, COMSATS University Islamabad (Wah Campus)

| | |
|---|---|
| Team | Wajiha Batool (FA23-BCS-032), Faiqa Umer (FA23-BCS-159) |
| Supervisor | Dr. Muhammad Khalil Afzal |

## Overview
A cloud web portal plus edge display nodes. Each edge node captures a 5-frame audience
snapshot at the end of every 30–60 s playlist cycle, counts people with YOLOv8, gives each
person an age group (Child / Teen / Adult) from their face, finds Family groups, discards
every frame, and re-sequences the playlist through a four-level rule engine:

1. Venue policy filter
2. Anti-fatigue cooldown
3. Demographic priority (round-robin on ties)
4. Ad importance weight

Logs are kept offline-first in SQLite and (from the 60% milestone) synced to PostgreSQL.
Semester 2 adds Decision Tree / Random Forest forecasting.

## Repository structure
```
web-portal/    Next.js portal (Admin, Campaign Manager, Advertiser), Prisma schema, tests
edge-client/   Python edge node: capture, classify, engine, player, storage, main loop
ml/            Age model training (PyTorch, UTKFace) and its results
docs/          contracts.md (data formats), api-contract.md (sync API, 60%)
```

## Tech stack
| Layer | Technology |
|---|---|
| Web portal | Next.js 16 (TypeScript, App Router), Tailwind CSS, Prisma 7 |
| Auth | bcrypt password hashes, signed JWT session cookie (jose), role-based access |
| Cloud DB / storage | PostgreSQL on Supabase; ad videos in a local folder or a private Supabase Storage bucket |
| Edge | Python, OpenCV, Ultralytics YOLOv8, MediaPipe, PyTorch (MobileNetV2), python-vlc, SQLite |
| ML (Sem 2) | scikit-learn, pandas |

## Getting started

### Web portal
```bash
cd web-portal
npm install                # also runs prisma generate
# .env: get it from a team member (never commit it); .env.example lists the keys
npm run db:check           # checks the shared database: 20 passed
npm run dev                # open http://localhost:3000 (use localhost, not the IP)
```
Do not run `npm run db:migrate` against the shared database unless the schema changed
and the team agreed.

### Edge client (Windows)
```bash
cd edge-client
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
pip install torch torchvision
copy config.example.json config.json
python -m classify.face_detector --download    # MediaPipe face model
# models\age_model.pt: train it (ml/age_model) or copy it from a team member
python main.py --dry-run --no-camera --speed 0.1 --cycles 3   # quick check, no screen
python main.py --windowed --show-camera                       # camera + VLC
```
Ads and the venue policy come from the portal: **Export for edge** gives a zip with
`ads.json`, `policy.json` and the videos. Unzip it in `edge-client` and set
`"ads_file": "ads.json"` and `"policy_file": "policy.json"` in `config.json`.

### Tests
```bash
cd web-portal && npm run test:m6 && npm run test:m78
cd edge-client && python -m pytest -q
```

## Progress
| Milestone | Use cases | Status |
|---|---|---|
| 30% | UC-01, 02, 03, 03a, 04, 07, 11, 13, 14, 15 (local log) | Done |
| 60% | UC-04b, 08, 06, 12, 15 (full sync) | Planned |
| Final | UC-09, 10, 05 (ML) | Planned |

## Branching
- `main` – milestones only (demo-ready)
- `dev` – daily integration branch
- one branch per task, merged into `dev` through a Pull Request with one approval

## Privacy
No video is recorded and no image or face data is stored or transmitted. Each frame is
processed in memory and discarded. Only anonymous counts are saved on the edge node.
