from __future__ import annotations

import argparse
import csv
import random
import sys
from collections import Counter, defaultdict
from pathlib import Path

GROUPS = ("CHILD", "TEEN", "ADULT")
IMAGE_EXTS = (".jpg", ".jpeg", ".png")


def age_to_group(age: int) -> str:
    """SRDS age limits: CHILD < 13, TEEN 13-17, ADULT >= 18."""
    if age < 13:
        return "CHILD"
    if age <= 17:
        return "TEEN"
    return "ADULT"


def parse_age(filename: str) -> int | None:
    """Return the age at the start of a UTKFace file name, or None if it is malformed."""
    first = filename.split("_", 1)[0]
    if not first.isdigit():
        return None
    age = int(first)
    if not 0 <= age <= 116:  # UTKFace covers 0 to 116 years
        return None
    return age


def stratified_split(rows: list[dict], seed: int, train: float, val: float) -> None:
    """Add a 'split' key to each row: train / val / test, separately inside each group."""
    rng = random.Random(seed)
    by_group: dict[str, list[dict]] = defaultdict(list)
    for row in rows:
        by_group[row["label"]].append(row)
    for group_rows in by_group.values():
        group_rows.sort(key=lambda r: r["file"])  # same order on every computer
        rng.shuffle(group_rows)
        n = len(group_rows)
        n_train = round(n * train)
        n_val = round(n * val)
        for i, row in enumerate(group_rows):
            row["split"] = "train" if i < n_train else "val" if i < n_train + n_val else "test"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--src", default="ml/data/UTKFace", help="folder with the UTKFace images")
    parser.add_argument("--out", default="ml/age_model/utkface_labels.csv", help="CSV file to write")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--train", type=float, default=0.70)
    parser.add_argument("--val", type=float, default=0.15)
    args = parser.parse_args(argv)

    src = Path(args.src)
    if not src.is_dir():
        print(f"Folder not found: {src}\nDownload UTKFace first (see the guide, Day 1 step 4).")
        return 1

    rows, skipped = [], []
    for path in sorted(src.iterdir()):
        if not path.is_file() or not path.name.lower().endswith(IMAGE_EXTS):
            continue
        age = parse_age(path.name)
        if age is None:
            skipped.append(path.name)
            continue
        rows.append({"file": path.name, "age": age, "label": age_to_group(age)})

    if not rows:
        print(f"No UTKFace images found in {src}")
        return 1

    stratified_split(rows, args.seed, args.train, args.val)

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open("w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=["file", "age", "label", "split"])
        writer.writeheader()
        writer.writerows(rows)

    # ---- report ----
    totals = Counter(r["label"] for r in rows)
    per_split = Counter((r["label"], r["split"]) for r in rows)
    print(f"Images used: {len(rows)}   skipped (bad file name): {len(skipped)}")
    print(f"{'group':<7}{'total':>7}{'share':>8}{'train':>7}{'val':>6}{'test':>6}")
    for g in GROUPS:
        print(f"{g:<7}{totals[g]:>7}{totals[g] / len(rows):>8.1%}"
              f"{per_split[(g, 'train')]:>7}{per_split[(g, 'val')]:>6}{per_split[(g, 'test')]:>6}")
    print(f"\nSaved {out}")
    if skipped:
        print("Skipped files:", ", ".join(skipped[:5]), "..." if len(skipped) > 5 else "")
    return 0


if __name__ == "__main__":
    sys.exit(main())
