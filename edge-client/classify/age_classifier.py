"""Age group of each person: CHILD, TEEN or ADULT (Module M2, Day 5, FR-4.3).

Uses the model trained on Day 4 (edge-client/models/age_model.pt). For every
person in a frame:
    face found (face_detector.py)  -> face crop with margin -> model -> group
    no face (back turned, too far) -> no_face_group (default ADULT)
so each person gets exactly one group, as FR-4.3 requires.

TEEN threshold: the Day 4 model says TEEN too often (low TEEN precision). With
teen_threshold set (for example 0.6), a face is called TEEN only when the model
is at least that sure; otherwise the more likely of CHILD and ADULT is used.
Find a good value with ml/age_model/tune_teen_threshold.py and put it in
config.json as "teen_threshold".

Try it on the webcam:   python -m classify.age_classifier --webcam
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

EDGE_DIR = Path(__file__).resolve().parents[1]
DEFAULT_AGE_MODEL = EDGE_DIR / "models" / "age_model.pt"
GROUPS = ("CHILD", "TEEN", "ADULT")


def decide(probs: dict[str, float], teen_threshold: float | None = None) -> str:
    """Pick the group from the model's probabilities, applying the TEEN threshold."""
    if teen_threshold is None:
        return max(probs, key=probs.get)
    if probs["TEEN"] >= teen_threshold:
        return "TEEN"
    return "CHILD" if probs["CHILD"] >= probs["ADULT"] else "ADULT"


class AgeClassifier:
    """Loads age_model.pt once; predicts the group of face crops (BGR, from OpenCV)."""

    def __init__(self, model_path: str | Path = DEFAULT_AGE_MODEL, teen_threshold: float | None = None):
        import torch
        from torch import nn
        from torchvision import models, transforms

        path = Path(model_path)
        if not path.exists():
            raise FileNotFoundError(
                f"Age model not found: {path}\nTrain it (ml/age_model/train_age_model.py) or copy age_model.pt there."
            )
        ck = torch.load(path, map_location="cpu", weights_only=True)
        if ck.get("arch") != "mobilenet_v2":
            raise ValueError(f"Unknown model type in {path}: {ck.get('arch')}")
        self.classes = list(ck["classes"])
        if sorted(self.classes) != sorted(GROUPS):
            raise ValueError(f"Model classes {self.classes} are not {list(GROUPS)}")

        model = models.mobilenet_v2(weights=None)
        model.classifier[1] = nn.Linear(model.last_channel, len(self.classes))
        model.load_state_dict(ck["state_dict"])
        model.eval()
        self.model, self.torch = model, torch
        self.teen_threshold = teen_threshold
        self.img_size = ck["img_size"]
        self.transform = transforms.Compose([
            transforms.Resize((self.img_size, self.img_size)),
            transforms.ToTensor(),
            transforms.Normalize(ck["mean"], ck["std"]),
        ])
        self.test_metrics = ck.get("test_metrics")

    def probabilities_many(self, bgr_crops: list) -> list[dict[str, float]]:
        """One forward pass for all faces of a frame."""
        if not bgr_crops:
            return []
        from PIL import Image

        batch = self.torch.stack([
            self.transform(Image.fromarray(crop[:, :, ::-1].copy()))  # BGR -> RGB
            for crop in bgr_crops
        ])
        with self.torch.no_grad():
            probs = self.torch.softmax(self.model(batch), dim=1).tolist()
        return [dict(zip(self.classes, p)) for p in probs]

    def predict_many(self, bgr_crops: list) -> list[str]:
        return [decide(p, self.teen_threshold) for p in self.probabilities_many(bgr_crops)]

    def predict(self, bgr_crop) -> str:
        return self.predict_many([bgr_crop])[0]


def make_classify_hook(faces, ages, no_face_group: str = "ADULT"):
    """The `classify` function for capture.AudienceCapture (docs/contracts.md section 1).

    Fills p["face"] and p["group"] for every person of the frame.
    """
    if no_face_group not in GROUPS:
        raise ValueError(f"no_face_group must be one of {GROUPS}")
    from classify.face_detector import face_crop

    def classify(frame, persons: list[dict]) -> None:
        faces.add_faces(frame, persons)
        with_face = [p for p in persons if p["face"] is not None]
        groups = ages.predict_many([face_crop(frame, p["face"]) for p in with_face])
        for p, g in zip(with_face, groups):
            p["group"] = g
        for p in persons:
            if p["face"] is None:
                p["group"] = no_face_group  # FR-4.3: still exactly one group

    return classify


# ----------------------------------------------------------- try it
def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Age group of people on the webcam or in a photo")
    ap.add_argument("--webcam", action="store_true")
    ap.add_argument("--image")
    ap.add_argument("--teen-threshold", type=float)
    args = ap.parse_args(argv)
    if not (args.webcam or args.image):
        ap.print_help()
        return 1

    import cv2
    from capture.detector import PersonDetector
    from classify.face_detector import FaceFinder

    people = PersonDetector(model_path=str(EDGE_DIR / "yolov8n.pt"))
    ages = AgeClassifier(teen_threshold=args.teen_threshold)
    colors = {"CHILD": (0, 140, 255), "TEEN": (200, 60, 160), "ADULT": (200, 120, 30)}

    def show(frame, persons, wait):
        view = frame.copy()
        for p in persons:
            x1, y1, x2, y2 = p["box"]
            cv2.rectangle(view, (x1, y1), (x2, y2), colors[p["group"]], 2)
            cv2.putText(view, p["group"] + ("" if p["face"] else " (no face)"), (x1, max(20, y1 - 8)),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.7, colors[p["group"]], 2)
        cv2.imshow("age groups (q / any key to close)", view)
        return cv2.waitKey(wait) & 0xFF

    with FaceFinder() as faces:
        classify = make_classify_hook(faces, ages)
        if args.image:
            frame = cv2.imread(args.image)
            persons = people.detect(frame)
            classify(frame, persons)
            for p in persons:
                print(p)
            show(frame, persons, 0)
        else:
            cap = cv2.VideoCapture(0)
            while True:
                ok, frame = cap.read()
                if not ok:
                    break
                persons = people.detect(frame)
                classify(frame, persons)
                if show(frame, persons, 1) == ord("q"):
                    break
            cap.release()
        cv2.destroyAllWindows()
    return 0


if __name__ == "__main__":
    sys.exit(main())
