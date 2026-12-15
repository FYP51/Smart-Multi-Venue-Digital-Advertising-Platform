"""Live test of M1 with the webcam: prints one Counts JSON per cycle.

From edge-client/ (venv active):
    python -m capture.demo_capture                    # 10 s cycles, counts in the terminal
    python -m capture.demo_capture --show             # also shows the 5 frames with boxes
    python -m capture.demo_capture --zone 0.25,0,0.5,1 --show   # only the middle half counts
    python -m capture.demo_capture --cycles 3         # stop after 3 cycles

Stop with Ctrl + C in the terminal.
The window (--show) is only for testing: nothing is saved (FR-4.15).
"""
import argparse
import json
import logging
import time
from pathlib import Path

from capture.capture import AudienceCapture, OpenCVCamera
from capture.detector import FULL_FRAME_ZONE, PersonDetector

HERE = Path(__file__).resolve().parents[1]  # edge-client/


def load_config() -> dict:
    for name in ("config.json", "config.example.json"):
        path = HERE / name
        if path.exists():
            return json.loads(path.read_text())
    return {}


def parse_zone(text: str | None) -> dict:
    if not text:
        return FULL_FRAME_ZONE
    x, y, w, h = (float(v) for v in text.split(","))
    return {"x": x, "y": y, "w": w, "h": h}


def make_viewer(zone: dict):
    import cv2

    def show(frame, persons):
        h, w = frame.shape[:2]
        view = frame.copy()
        zx1, zy1 = int(zone["x"] * w), int(zone["y"] * h)
        zx2, zy2 = int((zone["x"] + zone["w"]) * w), int((zone["y"] + zone["h"]) * h)
        cv2.rectangle(view, (zx1, zy1), (zx2, zy2), (255, 200, 0), 2)  # zone: blue
        for p in persons:
            x1, y1, x2, y2 = p["box"]
            cv2.rectangle(view, (x1, y1), (x2, y2), (0, 255, 0), 2)  # person: green
            cv2.putText(view, f"{p['group']} {p['confidence']:.2f}", (x1, max(20, y1 - 8)),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 255, 0), 2)
        cv2.putText(view, f"People in zone: {len(persons)}", (20, 35),
                    cv2.FONT_HERSHEY_SIMPLEX, 1, (0, 255, 0), 2)
        cv2.imshow("M1 capture (test only)", view)
        cv2.waitKey(1)

    return show


def main():
    config = load_config()
    parser = argparse.ArgumentParser()
    parser.add_argument("--cycle", type=float, default=10,
                        help="seconds between snapshots (the real node uses cycle_seconds from config)")
    parser.add_argument("--cycles", type=int, default=0, help="stop after this many cycles (0 = run until Ctrl+C)")
    parser.add_argument("--zone", help="x,y,w,h as fractions of the frame, e.g. 0.25,0,0.5,1")
    parser.add_argument("--show", action="store_true", help="show the frames with boxes")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    zone = parse_zone(args.zone)

    print("Loading YOLOv8 ...")
    detector = PersonDetector(model_path=str(HERE / "yolov8n.pt"), zone=zone,
                              confidence=config.get("person_confidence", 0.4))
    capture = AudienceCapture(
        OpenCVCamera(config.get("camera_index", 0)),
        detector,
        frames=config.get("snapshot_frames", 5),
        interval_s=config.get("snapshot_interval_s", 1),
        fallback_cycles=config.get("camera_fallback_cycles", 2),
    )
    on_frame = make_viewer(zone) if args.show else None

    n = 0
    try:
        while True:
            n += 1
            print(f"\nCycle {n}: taking {capture.frames} frames ...")
            counts = capture.snapshot(on_frame=on_frame)
            print(json.dumps(counts, indent=2))
            if args.cycles and n >= args.cycles:
                break
            time.sleep(args.cycle)
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        if args.show:
            import cv2
            cv2.destroyAllWindows()


if __name__ == "__main__":
    main()
