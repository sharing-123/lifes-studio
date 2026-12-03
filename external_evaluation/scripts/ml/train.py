"""Multi-task U-Net (segmentation + view recognition) on the official CAMUS training split.

Model selection uses the validation split only. The test split is never read here.
Usage: train.py <encoder> <epochs> [seed]
"""
import json
import math
import random
import sys
import time
from pathlib import Path

import numpy as np
import segmentation_models_pytorch as smp
import torch
import torch.nn.functional as F

ROOT = Path(__file__).resolve().parents[2] / "work" / "camus"
OUT = ROOT / "runs"


def build(encoder: str, weights="imagenet"):
    return smp.Unet(encoder_name=encoder, encoder_weights=weights, in_channels=1, classes=4,
                    aux_params={"classes": 1, "dropout": 0.2})


def augment(x, y):
    """Batched affine and intensity augmentation on the training device."""
    n, device = x.shape[0], x.device
    angle = (torch.rand(n, device=device) - 0.5) * math.radians(36)
    scale = torch.exp((torch.rand(n, device=device) - 0.5) * 0.45)
    shift = (torch.rand(n, 2, device=device) - 0.5) * 0.18
    theta = torch.stack([torch.stack([torch.cos(angle) * scale, -torch.sin(angle) * scale, shift[:, 0]], 1),
                         torch.stack([torch.sin(angle) * scale, torch.cos(angle) * scale, shift[:, 1]], 1)], 1)
    grid = F.affine_grid(theta, x.shape, align_corners=False)
    x = F.grid_sample(x, grid, mode="bilinear", align_corners=False)
    y = F.grid_sample(y[:, None].float(), grid, mode="nearest", align_corners=False)[:, 0].long()
    gamma = torch.exp((torch.rand(n, 1, 1, 1, device=device) - 0.5) * 0.8)
    gain = 1 + (torch.rand(n, 1, 1, 1, device=device) - 0.5) * 0.45
    x = x.clamp(0, 1) ** gamma * gain
    if random.random() < 0.5:  # portable / low-end probe simulation: lose lateral and axial detail
        low = int(x.shape[-1] * random.uniform(0.4, 0.85))
        x = F.interpolate(F.interpolate(x, size=(low, low), mode="bilinear", align_corners=False), size=y.shape[-2:], mode="bilinear", align_corners=False)
    speckle = 1 + torch.randn_like(x) * torch.rand(n, 1, 1, 1, device=device) * 0.12
    return (x * speckle).clamp(0, 1), y


def dice_loss(logits, target):
    probs = logits.softmax(1)[:, 1:]
    one = F.one_hot(target, 4).permute(0, 3, 1, 2)[:, 1:].float()
    inter = (probs * one).sum((0, 2, 3))
    return 1 - ((2 * inter + 1) / (probs.sum((0, 2, 3)) + one.sum((0, 2, 3)) + 1)).mean()


def mean_dice(pred, truth):
    scores = []
    for label in (1, 2, 3):
        a, b = pred == label, truth == label
        inter = (a & b).sum((1, 2)).float()
        scores.append(((2 * inter) / (a.sum((1, 2)) + b.sum((1, 2))).clamp(min=1)).mean().item())
    return scores


def main() -> None:
    encoder, epochs = sys.argv[1], int(sys.argv[2])
    seed = int(sys.argv[3]) if len(sys.argv) > 3 else 7
    random.seed(seed); np.random.seed(seed); torch.manual_seed(seed)
    device = "xpu" if hasattr(torch, "xpu") and torch.xpu.is_available() else "cpu"
    if device == "cpu":
        torch.set_num_threads(14)
    cache = np.load(ROOT / "cache.npz"); rows = json.loads((ROOT / "cache.json").read_text())
    images, masks = torch.from_numpy(cache["images"]), torch.from_numpy(cache["masks"])
    views = torch.tensor([r["view"] == "4CH" for r in rows], dtype=torch.float32)
    train = [i for i, r in enumerate(rows) if r["split"] == "training"]
    valid = [i for i, r in enumerate(rows) if r["split"] == "validation"]
    model = build(encoder).to(device)
    batch = 16 if device == "xpu" else 10
    steps = len(train) // batch
    optim = torch.optim.AdamW(model.parameters(), lr=4e-4, weight_decay=1e-2)
    schedule = torch.optim.lr_scheduler.OneCycleLR(optim, max_lr=8e-4, total_steps=steps * epochs, pct_start=0.1)
    OUT.mkdir(parents=True, exist_ok=True)
    name = f"{encoder}-s{seed}"; best = 0.0; history = []
    for epoch in range(epochs):
        model.train(); random.shuffle(train); started = time.time(); total = 0.0
        for step in range(steps):
            index = train[step * batch:(step + 1) * batch]
            x = images[index].to(device).float()[:, None] / 255
            y = masks[index].to(device).long()
            x, y = augment(x, y)
            logits, view_logit = model((x - 0.45) / 0.25)
            loss = F.cross_entropy(logits, y) + dice_loss(logits, y) + 0.2 * F.binary_cross_entropy_with_logits(view_logit[:, 0], views[index].to(device))
            optim.zero_grad(set_to_none=True); loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 5.0)
            optim.step(); schedule.step(); total += loss.item()
        model.eval(); preds, correct = [], 0
        with torch.inference_mode():
            for s in range(0, len(valid), batch):
                index = valid[s:s + batch]
                logits, view_logit = model((images[index].to(device).float()[:, None] / 255 - 0.45) / 0.25)
                preds.append(logits.argmax(1).cpu())
                correct += ((view_logit[:, 0].cpu() > 0) == (views[index] > 0.5)).sum().item()
        scores = mean_dice(torch.cat(preds), masks[valid].long())
        score = float(np.mean(scores))
        history.append({"epoch": epoch + 1, "loss": total / steps, "val_dice": scores, "val_view_acc": correct / len(valid), "seconds": time.time() - started})
        print(f"{name} {epoch + 1}/{epochs} loss {total / steps:.4f} dice {scores[0]:.4f} {scores[1]:.4f} {scores[2]:.4f} view {correct / len(valid):.3f} {time.time() - started:.0f}s {device}", flush=True)
        if score > best:
            best = score
            torch.save({"encoder": encoder, "seed": seed, "state": {k: v.cpu() for k, v in model.state_dict().items()}, "val_dice": scores, "epoch": epoch + 1}, OUT / f"{name}.pt")
        (OUT / f"{name}.json").write_text(json.dumps(history))
    print("best", name, best)


if __name__ == "__main__":
    main()
