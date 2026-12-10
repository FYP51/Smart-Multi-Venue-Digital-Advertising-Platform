"""Person detection for one frame (Module M1, FR-4.2).

YOLOv8 finds people (COCO class 0). Its built-in non-maximum suppression
(NMS) merges overlapping boxes, so each person is counted once per frame.
Boxes whose centre is outside the camera viewing zone are then dropped.

Output: a list of Person dicts in the format of docs/contracts.md section 1:
    {"box": [x1, y1, x2, y2], "confidence": 0.91, "face": None, "group": None}

Nothing here is saved or sent anywhere: the list lives only in memory for the
frame being processed (FR-4.15).
"""
from __future__ import annotations

PERSON_CLASS = 0  # COCO class id for "person"

# Whole frame. Fractions of width/height, same format as policy.json camera_zone.zone_area
FULL_FRAME_ZONE = {"x": 0.0, "y": 0.0, "w": 1.0, "h": 1.0}


def in_zone(box, zone: dict, frame_w: int, frame_h: int) -> bool:
    """True when the centre of the box lies inside the zone (edges count as inside)."""
    x1, y1, x2, y2 = box
    cx = (x1 + x2) / 2 / frame_w
    cy = (y1 + y2) / 2 / frame_h
    return (zone["x"] <= cx <= zone["x"] + zone["w"]
            and zone["y"] <= cy <= zone["y"] + zone["h"])


def make_persons(boxes, confidences, zone: dict, frame_w: int, frame_h: int) -> list[dict]:
    """Turn raw boxes into Person dicts, keeping only those inside the zone.

    Kept separate from YOLO so it can be tested without a camera or a model.
    """
    persons = []
    for box, conf in zip(boxes, confidences):
        box = [int(round(v)) for v in box]
        if in_zone(box, zone, frame_w, frame_h):
            persons.append({"box": box, "confidence": round(float(conf), 3),
                            "face": None, "group": None})
    return persons


class PersonDetector:
    """Wraps YOLOv8. Load once at start-up; call detect() for each frame."""

    def __init__(self, model_path: str = "yolov8n.pt", confidence: float = 0.4,
                 nms_iou: float = 0.5, zone: dict | None = None):
        from ultralytics import YOLO  # imported here so tests can run without it

        self.model = YOLO(model_path)  # downloads yolov8n.pt (~6 MB) the first time
        self.confidence = confidence
        self.nms_iou = nms_iou
        self.zone = zone or FULL_FRAME_ZONE

    def set_zone(self, zone: dict | None) -> None:
        """Change the viewing zone, e.g. after a new policy.json arrives."""
        self.zone = zone or FULL_FRAME_ZONE

    def detect(self, frame) -> list[dict]:
        """Return the people found in one BGR frame (numpy array from OpenCV)."""
        frame_h, frame_w = frame.shape[:2]
        result = self.model(frame, classes=[PERSON_CLASS], conf=self.confidence,
                            iou=self.nms_iou, verbose=False)[0]
        boxes = result.boxes.xyxy.tolist()
        confidences = result.boxes.conf.tolist()
        return make_persons(boxes, confidences, self.zone, frame_w, frame_h)
