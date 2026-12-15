from __future__ import annotations

import argparse
import sys
import urllib.request
from pathlib import Path
from typing import Callable

EDGE_DIR = Path(__file__).resolve().parents[1]  # edge-client/
DEFAULT_MODEL_PATH = EDGE_DIR / "models" / "blaze_face_short_range.tflite"
FACE_MODEL_URL = (
    "https://storage.googleapis.com/mediapipe-models/face_detector/"
    "blaze_face_short_range/float16/latest/blaze_face_short_range.tflite"
)

# Part of the person box searched for a face: the top 60 %, a little wider.
HEAD_FRACTION = 0.6
HEAD_WIDEN = 0.1

# A raw detection: (x, y, width, height, score), in pixels of the image it ran on.
Detection = tuple[float, float, float, float, float]


# ----------------------------------------------------------- box helpers
def clamp_box(box, frame_w: int, frame_h: int) -> list[int]:
    """Keep a box inside the frame; returns whole pixels."""
    x1, y1, x2, y2 = box
    return [max(0, int(x1)), max(0, int(y1)), min(frame_w, int(round(x2))), min(frame_h, int(round(y2)))]


def head_region(person_box, frame_w: int, frame_h: int) -> list[int]:
    """The area of the frame to search for the face of this person."""
    x1, y1, x2, y2 = person_box
    w, h = x2 - x1, y2 - y1
    return clamp_box([x1 - w * HEAD_WIDEN, y1, x2 + w * HEAD_WIDEN, y1 + h * HEAD_FRACTION], frame_w, frame_h)


def best_detection(detections: list[Detection]) -> Detection | None:
    """The most confident detection (there should be one face per person box)."""
    return max(detections, key=lambda d: d[4]) if detections else None


def to_frame_box(det: Detection, region: list[int], frame_w: int, frame_h: int) -> list[int]:
    """Detection inside the region -> [x1, y1, x2, y2] in frame pixels."""
    x, y, w, h, _ = det
    rx, ry = region[0], region[1]
    return clamp_box([rx + x, ry + y, rx + x + w, ry + y + h], frame_w, frame_h)


def expand_box(box, margin: float, frame_w: int, frame_h: int) -> list[int]:
    """Grow a face box by `margin` of its size on every side.

    UTKFace training images show the whole head with some space around it, so
    the crop given to the age model includes forehead, chin and ears too.
    """
    x1, y1, x2, y2 = box
    mw, mh = (x2 - x1) * margin, (y2 - y1) * margin
    return clamp_box([x1 - mw, y1 - mh, x2 + mw, y2 + mh], frame_w, frame_h)


def crop(frame, box):
    """Pixels of the frame inside the box (a view, not a copy)."""
    x1, y1, x2, y2 = box
    return frame[y1:y2, x1:x2]


# ----------------------------------------------------------- the finder
def mediapipe_detect_fn(model_path: Path, min_confidence: float):
    """Build MediaPipe's face detector; returns (detect_fn, close_fn)."""
    import cv2
    import mediapipe as mp
    from mediapipe.tasks.python import vision
    from mediapipe.tasks.python.core.base_options import BaseOptions

    if not Path(model_path).exists():
        raise FileNotFoundError(
            f"Face model not found: {model_path}\nDownload it once with:  python -m classify.face_detector --download"
        )
    detector = vision.FaceDetector.create_from_options(
        vision.FaceDetectorOptions(
            base_options=BaseOptions(model_asset_path=str(model_path)),
            min_detection_confidence=min_confidence,
        )
    )

    def detect(bgr_image) -> list[Detection]:
        rgb = cv2.cvtColor(bgr_image, cv2.COLOR_BGR2RGB)
        result = detector.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb))
        out = []
        for d in result.detections:
            b = d.bounding_box
            out.append((b.origin_x, b.origin_y, b.width, b.height, d.categories[0].score))
        return out

    return detect, detector.close


class FaceFinder:
    """Finds one face per person box. Load once at start-up, like the YOLO model.

    detect_fn can be replaced in tests: it takes a BGR image and returns a list of
    (x, y, w, h, score) detections in that image's pixels.
    """

    def __init__(self, model_path: str | Path = DEFAULT_MODEL_PATH, min_confidence: float = 0.5,
                 detect_fn: Callable | None = None):
        self._close = lambda: None
        if detect_fn is None:
            detect_fn, self._close = mediapipe_detect_fn(Path(model_path), min_confidence)
        self._detect = detect_fn

    def find(self, frame, person_box) -> list[int] | None:
        """Face box [x1, y1, x2, y2] in frame pixels, or None if no face is visible."""
        frame_h, frame_w = frame.shape[:2]
        region = head_region(person_box, frame_w, frame_h)
        if region[2] - region[0] < 10 or region[3] - region[1] < 10:
            return None  # too small to hold a face
        det = best_detection(self._detect(crop(frame, region)))
        return to_frame_box(det, region, frame_w, frame_h) if det else None

    def add_faces(self, frame, persons: list[dict]) -> int:
        """Fill p["face"] for every person (None when no face). Returns how many faces were found."""
        found = 0
        for p in persons:
            p["face"] = self.find(frame, p["box"])
            found += p["face"] is not None
        return found

    def close(self) -> None:
        self._close()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()


def face_crop(frame, face_box, margin: float = 0.25):
    """The image given to the age model: the face plus a margin, as a copy."""
    frame_h, frame_w = frame.shape[:2]
    return crop(frame, expand_box(face_box, margin, frame_w, frame_h)).copy()


# ----------------------------------------------------------- command line
def download_model(path: Path = DEFAULT_MODEL_PATH) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    print(f"Downloading the MediaPipe face model to {path} ...")
    urllib.request.urlretrieve(FACE_MODEL_URL, path)
    print(f"Done ({path.stat().st_size // 1024} KB).")
    return path


def draw(frame, persons):
    import cv2

    view = frame.copy()
    for p in persons:
        x1, y1, x2, y2 = p["box"]
        cv2.rectangle(view, (x1, y1), (x2, y2), (0, 255, 0), 2)  # person: green
        if p["face"]:
            fx1, fy1, fx2, fy2 = p["face"]
            cv2.rectangle(view, (fx1, fy1), (fx2, fy2), (0, 200, 255), 2)  # face: orange
    cv2.putText(view, f"people {len(persons)}  faces {sum(p['face'] is not None for p in persons)}",
                (20, 35), cv2.FONT_HERSHEY_SIMPLEX, 1, (0, 255, 0), 2)
    return view


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="MediaPipe face finding inside YOLO person boxes")
    parser.add_argument("--download", action="store_true", help="download the face model (once)")
    parser.add_argument("--image", help="run on one photo and show the result")
    parser.add_argument("--webcam", action="store_true", help="run on the webcam, press q to stop")
    args = parser.parse_args(argv)

    if args.download:
        download_model()
        return 0
    if not (args.image or args.webcam):
        parser.print_help()
        return 1

    import cv2
    from capture.detector import PersonDetector

    people = PersonDetector(model_path=str(EDGE_DIR / "yolov8n.pt"))
    with FaceFinder() as faces:
        if args.image:
            frame = cv2.imread(args.image)
            if frame is None:
                print(f"Could not read {args.image}")
                return 1
            persons = people.detect(frame)
            faces.add_faces(frame, persons)
            for p in persons:
                print(p)
            cv2.imshow("faces (any key to close)", draw(frame, persons))
            cv2.waitKey(0)
        else:
            cap = cv2.VideoCapture(0)
            while True:
                ok, frame = cap.read()
                if not ok:
                    break
                persons = people.detect(frame)
                faces.add_faces(frame, persons)
                cv2.imshow("faces (press q to stop)", draw(frame, persons))
                if cv2.waitKey(1) & 0xFF == ord("q"):
                    break
            cap.release()
        cv2.destroyAllWindows()
    return 0


if __name__ == "__main__":
    sys.exit(main())
