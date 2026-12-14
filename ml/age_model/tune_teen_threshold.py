"""Choose the TEEN threshold for the age model (Module M2, Day 5).

The Day 4 model calls many adults TEEN (TEEN precision was 13 %). This script
runs the trained model once on the validation images, then tries thresholds:
a face is TEEN only if P(TEEN) >= threshold, otherwise CHILD or ADULT.
It picks the threshold with the best macro-F1 (it rewards getting TEEN right
without calling every adult a teen), then reports that choice on the test set.

Usage, from the repository root with the edge-client venv active:
    python ml/age_model/tune_teen_threshold.py
Then put the printed value in edge-client/config.json as "teen_threshold".
Output: ml/age_model/results/teen_threshold.json
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "edge-client"))
from classify.age_classifier import GROUPS, AgeClassifier, decide  # noqa: E402

CANDIDATES = [None] + [round(0.35 + 0.05 * i, 2) for i in range(12)]  # argmax, 0.35 ... 0.90


def load_split(csv_path: Path, images: Path, split: str, limit: int | None):
    rows = []
    with csv_path.open(newline="") as f:
        for r in csv.DictReader(f):
            if r["split"] == split and (images / r["file"]).exists():
                rows.append((images / r["file"], r["label"]))
    return rows[:limit] if limit else rows


def all_probabilities(ages: AgeClassifier, rows, batch: int = 64):
    out = []
    for i in range(0, len(rows), batch):
        crops = []
        for path, _ in rows[i:i + batch]:
            with Image.open(path) as img:
                crops.append(np.array(img.convert("RGB"))[:, :, ::-1])  # RGB -> BGR like OpenCV
        out.extend(ages.probabilities_many(crops))
        print(f"  {min(i + batch, len(rows))}/{len(rows)} images", end="\r", flush=True)
    print()
    return out


def scores(probs, labels, threshold) -> dict:
    m = {t: {p: 0 for p in GROUPS} for t in GROUPS}
    for pr, t in zip(probs, labels):
        m[t][decide(pr, threshold)] += 1
    per = {}
    for g in GROUPS:
        tp = m[g][g]
        actual = sum(m[g].values())
        predicted = sum(m[t][g] for t in GROUPS)
        rec = tp / actual if actual else 0.0
        prec = tp / predicted if predicted else 0.0
        per[g] = {"precision": round(prec, 3), "recall": round(rec, 3),
                  "f1": round(2 * prec * rec / (prec + rec), 3) if prec + rec else 0.0}
    total = len(labels)
    return {
        "threshold": threshold,
        "accuracy": round(sum(m[g][g] for g in GROUPS) / total, 3) if total else 0.0,
        "balanced_accuracy": round(sum(per[g]["recall"] for g in GROUPS) / 3, 3),
        "macro_f1": round(sum(per[g]["f1"] for g in GROUPS) / 3, 3),
        "per_class": per,
        "confusion": [[m[t][p] for p in GROUPS] for t in GROUPS],
    }


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--labels", type=Path, default=REPO / "ml/age_model/utkface_labels.csv")
    ap.add_argument("--images", type=Path, default=REPO / "ml/data/UTKFace")
    ap.add_argument("--model", type=Path, default=REPO / "edge-client/models/age_model.pt")
    ap.add_argument("--out", type=Path, default=REPO / "ml/age_model/results/teen_threshold.json")
    ap.add_argument("--limit", type=int, help="at most this many images per split (quick try)")
    args = ap.parse_args(argv)

    ages = AgeClassifier(args.model)
    val = load_split(args.labels, args.images, "val", args.limit)
    test = load_split(args.labels, args.images, "test", args.limit)
    if not val:
        print(f"No validation images found in {args.images}")
        return 1

    print(f"Validation images: {len(val)}")
    val_probs = all_probabilities(ages, val)
    val_labels = [label for _, label in val]

    results = [scores(val_probs, val_labels, t) for t in CANDIDATES]
    print(f"\n{'threshold':>10}{'accuracy':>10}{'balanced':>10}{'macro-F1':>10}{'TEEN prec':>11}{'TEEN rec':>10}{'ADULT rec':>11}")
    for r in results:
        t = "argmax" if r["threshold"] is None else f"{r['threshold']:.2f}"
        print(f"{t:>10}{r['accuracy']:>10.1%}{r['balanced_accuracy']:>10.1%}{r['macro_f1']:>10.3f}"
              f"{r['per_class']['TEEN']['precision']:>11.2f}{r['per_class']['TEEN']['recall']:>10.2f}"
              f"{r['per_class']['ADULT']['recall']:>11.2f}")
    best = max(results, key=lambda r: r["macro_f1"])
    chosen = best["threshold"]
    print(f"\nBest on validation (macro-F1): {'argmax (no threshold)' if chosen is None else chosen}")

    test_result = None
    if test:
        print(f"\nChecking it on {len(test)} test images ...")
        test_probs = all_probabilities(ages, test)
        test_labels = [label for _, label in test]
        before = scores(test_probs, test_labels, None)
        test_result = scores(test_probs, test_labels, chosen)
        for name, r in (("without threshold", before), ("with threshold", test_result)):
            print(f"  TEST {name:<18} accuracy {r['accuracy']:.1%}  balanced {r['balanced_accuracy']:.1%}  "
                  f"TEEN precision {r['per_class']['TEEN']['precision']:.2f}  recall {r['per_class']['TEEN']['recall']:.2f}")

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps({"teen_threshold": chosen, "chosen_by": "best macro-F1 on validation",
                                    "validation": results, "test_with_threshold": test_result}, indent=2))
    print(f"\nSaved {args.out}")
    if chosen is not None:
        print(f'Put this in edge-client/config.json:   "teen_threshold": {chosen}')
    return 0


if __name__ == "__main__":
    sys.exit(main())
