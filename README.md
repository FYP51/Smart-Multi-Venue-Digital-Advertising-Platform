# Smart Multi-Venue Digital Advertising Platform
### with Real-Time Audience Analytics and Adaptive Scheduling

Final Year Project, COMSATS University Islamabad (Wah Campus)

| | |
|---|---|
| Team | Wajiha Batool (FA23-BCS-032), Faiqa Umer (FA23-BCS-159) |
| Supervisor | Dr. Muhammad Khalil Afzal |

## Overview
A cloud web portal plus edge display nodes. Each edge node captures a 5-frame audience
snapshot at the end of every 30–60 s playlist cycle, counts and classifies people
(Child / Teen / Adult / Family group) in memory with YOLOv8 + MediaPipe, discards every
frame, and re-sequences the playlist through a four-level rule engine:

1. Venue policy filter
2. Anti-fatigue cooldown
3. Demographic priority (round-robin on ties)
4. Ad importance weight

Logs are kept offline-first in SQLite and synced to PostgreSQL. Semester 2 adds
Decision Tree / Random Forest forecasting.

## Repository structure
```
web-portal/    Next.js portal + REST API (Admin, Campaign Manager, Advertiser)
edge-client/   Python edge node: capture, classify, engine, player, storage, sync
ml/            Semester 2 models (scikit-learn)
docs/          SRDS, diagrams, API contract
```

## Tech stack
| Layer | Technology |
|---|---|
| Web portal | Next.js (TypeScript), Tailwind CSS, shadcn/ui, Prisma, Auth.js, Recharts |
| Cloud DB / storage | PostgreSQL + Storage (Supabase) |
| Hosting | Vercel |
| Edge | Python 3.11, OpenCV, Ultralytics YOLOv8, MediaPipe, python-vlc, SQLite |
| ML (Sem 2) | scikit-learn, pandas, joblib |

## Getting started

### Web portal
```bash
cd web-portal
npm install
cp .env.example .env      # fill in values
npx prisma migrate dev
npm run dev               # http://localhost:3000
```

### Edge client (Windows)
```bash
cd edge-client
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
copy config.example.json config.json   # fill in node_id / api_key / api_url
python test_cam.py        # camera + YOLO sanity check
python main.py
```

## Progress
| Milestone | Use cases | Status |
|---|---|---|
| 30% | UC-01, 02, 03, 03a, 04, 07, 11, 13, 14, 15 (basic) | In progress |
| 60% | UC-04b, 08, 06, 12, 15 (full sync) | Planned |
| Final | UC-09, 10, 05 (ML) | Planned |

## Branching
- `main` – always demo-ready, protected
- `dev` – integration branch
- `feature/<name>` – one branch per task, merged into `dev` through a Pull Request

## Privacy
No video is recorded and no image, face data, box position or temporary ID is stored or
transmitted. Only anonymous aggregate counts leave the edge node.
