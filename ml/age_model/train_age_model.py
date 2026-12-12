from __future__ import annotations

import argparse
import csv
import json
import random
import sys
import tempfile
import time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import torch
from PIL import Image
from torch import nn
from torch.utils.data import DataLoader, Dataset
from torchvision import models, transforms

REPO = Path(__file__).resolve().parents[2]
CLASSES = ["CHILD", "TEEN", "ADULT"]  # index 0, 1, 2 (also stored in the model file)
IMAGENET_MEAN = [0.485, 0.456, 0.406]
IMAGENET_STD = [0.229, 0.224, 0.225]


# ----------------------------------------------------------------- data
def read_labels(csv_path: Path, images_dir: Path, limit: int | None) -> dict[str, list[tuple[Path, int]]]:
    """{'train': [(path, class_index), ...], 'val': [...], 'test': [...]}; missing images are skipped."""
    splits: dict[str, list[tuple[Path, int]]] = {"train": [], "val": [], "test": []}
    missing = 0
    with csv_path.open(newline="") as f:
        for row in csv.DictReader(f):
            path = images_dir / row["file"]
            if not path.exists():
                missing += 1
                continue
            splits[row["split"]].append((path, CLASSES.index(row["label"])))
    if missing:
        print(f"Note: {missing} images listed in the CSV were not found in {images_dir} and are skipped.")
    if limit:  # quick runs: keep at most `limit` images per split, all classes mixed
        rng = random.Random(0)
        for name in splits:
            rng.shuffle(splits[name])
            splits[name] = splits[name][:limit]
    return splits


class FaceDataset(Dataset):
    def __init__(self, items, transform):
        self.items, self.transform = items, transform

    def __len__(self):
        return len(self.items)

    def __getitem__(self, i):
        path, label = self.items[i]
        with Image.open(path) as img:
            return self.transform(img.convert("RGB")), label


def make_transforms(img_size: int):
    train = transforms.Compose([
        transforms.RandomResizedCrop(img_size, scale=(0.8, 1.0), ratio=(0.9, 1.1)),
        transforms.RandomHorizontalFlip(),
        transforms.RandomRotation(10),
        transforms.ColorJitter(brightness=0.3, contrast=0.3, saturation=0.2),  # different cameras and light
        transforms.ToTensor(),
        transforms.Normalize(IMAGENET_MEAN, IMAGENET_STD),
    ])
    evaluate = transforms.Compose([
        transforms.Resize((img_size, img_size)),
        transforms.ToTensor(),
        transforms.Normalize(IMAGENET_MEAN, IMAGENET_STD),
    ])
    return train, evaluate


def class_weights(train_items) -> torch.Tensor:
    """weight_c = N / (3 * count_c): a class with fewer images counts more in the loss."""
    counts = Counter(label for _, label in train_items)
    n = len(train_items)
    return torch.tensor([n / (len(CLASSES) * max(counts[c], 1)) for c in range(len(CLASSES))], dtype=torch.float32)


# ---------------------------------------------------------------- model
def build_model(pretrained: bool, finetune_all: bool) -> nn.Module:
    weights = models.MobileNet_V2_Weights.IMAGENET1K_V1 if pretrained else None
    model = models.mobilenet_v2(weights=weights)  # pretrained weights download once (~14 MB)
    model.classifier[1] = nn.Linear(model.last_channel, len(CLASSES))  # 1000 ImageNet classes -> 3 groups
    if not finetune_all:
        for p in model.features.parameters():
            p.requires_grad = False  # CPU: train only the last layer, much faster
    return model


# ---------------------------------------------------------------- metrics
def confusion(model, loader, device) -> list[list[int]]:
    """matrix[true][predicted]"""
    m = [[0] * len(CLASSES) for _ in CLASSES]
    model.eval()
    with torch.no_grad():
        for x, y in loader:
            pred = model(x.to(device)).argmax(1).cpu()
            for t, p in zip(y.tolist(), pred.tolist()):
                m[t][p] += 1
    return m


def summarize(matrix: list[list[int]]) -> dict:
    total = sum(map(sum, matrix))
    correct = sum(matrix[i][i] for i in range(len(CLASSES)))
    per_class = {}
    for i, name in enumerate(CLASSES):
        tp = matrix[i][i]
        actual = sum(matrix[i])
        predicted = sum(row[i] for row in matrix)
        recall = tp / actual if actual else 0.0
        precision = tp / predicted if predicted else 0.0
        f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
        per_class[name] = {"images": actual, "precision": round(precision, 3), "recall": round(recall, 3), "f1": round(f1, 3)}
    return {
        "images": total,
        "accuracy": round(correct / total, 3) if total else 0.0,
        "balanced_accuracy": round(sum(c["recall"] for c in per_class.values()) / len(CLASSES), 3),
        "per_class": per_class,
        "confusion_matrix": {"rows_true_cols_predicted": CLASSES, "values": matrix},
    }


def print_report(title: str, s: dict) -> None:
    print(f"\n{title}: accuracy {s['accuracy']:.1%}   balanced accuracy {s['balanced_accuracy']:.1%}   ({s['images']} images)")
    print(f"{'group':<7}{'images':>8}{'precision':>11}{'recall':>8}{'f1':>7}")
    for name, c in s["per_class"].items():
        print(f"{name:<7}{c['images']:>8}{c['precision']:>11.2f}{c['recall']:>8.2f}{c['f1']:>7.2f}")
    print("confusion matrix (rows = true, columns = predicted):")
    print("        " + "".join(f"{c:>7}" for c in CLASSES))
    for name, row in zip(CLASSES, s["confusion_matrix"]["values"]):
        print(f"{name:<8}" + "".join(f"{v:>7}" for v in row))


# ---------------------------------------------------------------- smoke test
def make_fake_dataset(folder: Path) -> Path:
    """A few coloured squares named like UTKFace files, to check the setup quickly."""
    rows = []
    rng = random.Random(1)
    for i in range(60):
        age = rng.choice([5, 8, 15, 16, 30, 45])
        name = f"{age}_0_0_2017{i:08d}.jpg.chip.jpg"
        shade = {5: 40, 8: 60, 15: 120, 16: 140, 30: 200, 45: 220}[age]
        Image.new("RGB", (200, 200), (shade, shade // 2, 255 - shade)).save(folder / name)
        label = "CHILD" if age < 13 else "TEEN" if age <= 17 else "ADULT"
        rows.append({"file": name, "age": age, "label": label, "split": ["train", "train", "train", "val", "test"][i % 5]})
    csv_path = folder / "labels.csv"
    with csv_path.open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["file", "age", "label", "split"])
        w.writeheader()
        w.writerows(rows)
    return csv_path


# ---------------------------------------------------------------- main
def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--labels", type=Path, default=REPO / "ml/age_model/utkface_labels.csv")
    ap.add_argument("--images", type=Path, default=REPO / "ml/data/UTKFace")
    ap.add_argument("--out", type=Path, default=REPO / "edge-client/models/age_model.pt")
    ap.add_argument("--metrics", type=Path, default=REPO / "ml/age_model/results/metrics.json")
    ap.add_argument("--epochs", type=int, default=6)
    ap.add_argument("--img-size", type=int, default=128, help="128 for CPU, 224 for GPU")
    ap.add_argument("--batch-size", type=int, default=64)
    ap.add_argument("--lr", type=float, default=1e-3)
    ap.add_argument("--finetune-all", action="store_true", help="train every layer (use on a GPU)")
    ap.add_argument("--limit", type=int, help="use at most this many images per split (quick try)")
    ap.add_argument("--workers", type=int, default=2, help="image-loading processes (0 on Windows if it hangs)")
    ap.add_argument("--no-pretrained", action="store_true", help="start from random weights (offline only)")
    ap.add_argument("--smoke-test", action="store_true", help="1 epoch on fake images to check the setup")
    ap.add_argument("--seed", type=int, default=42)
    args = ap.parse_args(argv)

    torch.manual_seed(args.seed)
    random.seed(args.seed)
    tmp = None
    if args.smoke_test:
        tmp = tempfile.TemporaryDirectory()
        args.images = Path(tmp.name)
        args.labels = make_fake_dataset(args.images)
        args.out = Path(tmp.name) / "age_model.pt"
        args.metrics = Path(tmp.name) / "metrics.json"
        args.epochs, args.img_size, args.batch_size, args.workers = 1, 64, 16, 0
        print("SMOKE TEST: 60 fake images, 1 epoch. This checks the setup, not the accuracy.")

    if not args.labels.exists():
        print(f"Labels file not found: {args.labels}\nRun prepare_utkface.py first.")
        return 1
    if not args.images.is_dir():
        print(f"Images folder not found: {args.images}\nDownload UTKFace (see the guide) or pass --images.")
        return 1

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    splits = read_labels(args.labels, args.images, args.limit)
    if not splits["train"] or not splits["val"]:
        print("No training or validation images found. Check --images and --labels.")
        return 1

    counts = Counter(CLASSES[label] for _, label in splits["train"])
    weights = class_weights(splits["train"])
    print(f"Device: {device}   image size: {args.img_size}   epochs: {args.epochs}   "
          f"{'all layers' if args.finetune_all else 'last layer only (backbone frozen)'}")
    print(f"Images: train {len(splits['train'])}, val {len(splits['val'])}, test {len(splits['test'])}")
    print("Train images per group: " + ", ".join(f"{c} {counts[c]}" for c in CLASSES))
    print("Class weights in the loss: " + ", ".join(f"{c} {w:.2f}" for c, w in zip(CLASSES, weights.tolist())))

    train_tf, eval_tf = make_transforms(args.img_size)
    pin = device.type == "cuda"
    train_dl = DataLoader(FaceDataset(splits["train"], train_tf), batch_size=args.batch_size, shuffle=True,
                          num_workers=args.workers, pin_memory=pin)
    val_dl = DataLoader(FaceDataset(splits["val"], eval_tf), batch_size=args.batch_size, num_workers=args.workers, pin_memory=pin)
    test_dl = DataLoader(FaceDataset(splits["test"], eval_tf), batch_size=args.batch_size, num_workers=args.workers, pin_memory=pin)

    model = build_model(pretrained=not args.no_pretrained, finetune_all=args.finetune_all).to(device)
    trainable = [p for p in model.parameters() if p.requires_grad]
    optimizer = torch.optim.AdamW(trainable, lr=args.lr, weight_decay=1e-4)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=max(args.epochs, 1))
    loss_fn = nn.CrossEntropyLoss(weight=weights.to(device))

    best_score, best_state, history = -1.0, None, []
    for epoch in range(1, args.epochs + 1):
        started = time.time()
        model.train()
        if not args.finetune_all:
            model.features.eval()  # frozen backbone: keep its batch-norm statistics fixed
        running, seen = 0.0, 0
        for step, (x, y) in enumerate(train_dl, 1):
            x, y = x.to(device), y.to(device)
            optimizer.zero_grad()
            loss = loss_fn(model(x), y)
            loss.backward()
            optimizer.step()
            running += loss.item() * len(y)
            seen += len(y)
            if step % 50 == 0:
                print(f"  epoch {epoch} step {step}/{len(train_dl)}  loss {running / seen:.3f}", flush=True)
        scheduler.step()

        val = summarize(confusion(model, val_dl, device))
        took = time.time() - started
        history.append({"epoch": epoch, "train_loss": round(running / seen, 4), "val_accuracy": val["accuracy"],
                        "val_balanced_accuracy": val["balanced_accuracy"], "seconds": round(took)})
        better = val["balanced_accuracy"] > best_score
        if better:
            best_score = val["balanced_accuracy"]
            best_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
        print(f"Epoch {epoch}/{args.epochs}: loss {running / seen:.3f}   val accuracy {val['accuracy']:.1%}   "
              f"val balanced {val['balanced_accuracy']:.1%}   {took:.0f} s{'   <- best so far' if better else ''}", flush=True)

    # final check on images the model never saw while training or choosing the epoch
    model.load_state_dict(best_state)
    test = summarize(confusion(model, test_dl, device)) if splits["test"] else None
    if test:
        print_report("TEST SET (best epoch)", test)

    args.out.parent.mkdir(parents=True, exist_ok=True)
    torch.save({
        "arch": "mobilenet_v2",
        "classes": CLASSES,
        "img_size": args.img_size,
        "mean": IMAGENET_MEAN,
        "std": IMAGENET_STD,
        "state_dict": best_state,
        "test_metrics": test,
        "trained_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }, args.out)

    args.metrics.parent.mkdir(parents=True, exist_ok=True)
    args.metrics.write_text(json.dumps({
        "model": "MobileNetV2 (ImageNet weights)" if not args.no_pretrained else "MobileNetV2 (random start)",
        "dataset": "UTKFace, SRDS groups CHILD <13, TEEN 13-17, ADULT >=18",
        "settings": {"epochs": args.epochs, "img_size": args.img_size, "batch_size": args.batch_size, "lr": args.lr,
                     "finetune_all": args.finetune_all, "class_weights": dict(zip(CLASSES, [round(w, 3) for w in weights.tolist()])),
                     "device": str(device), "limit": args.limit},
        "train_images_per_group": dict(counts),
        "history": history,
        "test": test,
    }, indent=2))

    print(f"\nSaved model:   {args.out}")
    print(f"Saved metrics: {args.metrics}")
    if tmp:
        tmp.cleanup()
        print("SMOKE TEST PASSED: the setup works. Now run without --smoke-test.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
