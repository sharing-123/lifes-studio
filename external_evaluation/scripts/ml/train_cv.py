"""5-fold segmentation training of amendment 2. Fixed recipe, no selection on the held-out fold.

Usage: train_cv.py [epochs]   (skips runs whose final weights already exist, so it can be resumed)
"""
import copy
import json
import random
import sys
import time

import numpy as np
import torch
import torch.nn.functional as F

from train import ROOT, augment, build, dice_loss

OUT = ROOT / "cv"
ENCODERS = ("resnet18", "efficientnet-b0")


def run(encoder: str, fold: int, epochs: int, images, masks, meta, device) -> None:
    target = OUT / f"{encoder}-f{fold}.pt"
    if target.exists():
        return
    seed = 100 * fold + len(encoder)
    random.seed(seed); np.random.seed(seed); torch.manual_seed(seed)
    keys, others = {}, {}
    for i, row in enumerate(meta["rows"]):
        if meta["patients"][row["patient"]]["fold"] == fold:
            continue
        (keys if row["phase"] else others).setdefault((row["patient"], row["view"]), []).append(i)
    model = build(encoder).to(device)
    average = copy.deepcopy(model).eval()
    batch = 16
    per_epoch = sum(len(v) for v in keys.values()) + len(others)
    steps = per_epoch // batch
    optim = torch.optim.AdamW(model.parameters(), lr=4e-4, weight_decay=1e-2)
    schedule = torch.optim.lr_scheduler.OneCycleLR(optim, max_lr=1e-3, total_steps=steps * epochs, pct_start=0.1)
    for epoch in range(epochs):
        chosen = [i for v in keys.values() for i in v] + [random.choice(v) for v in others.values()]
        random.shuffle(chosen)
        model.train(); started = time.time(); total = 0.0
        for step in range(steps):
            index = np.sort(chosen[step * batch:(step + 1) * batch])
            x = torch.from_numpy(images[index]).to(device).float()[:, None] / 255
            y = torch.from_numpy(masks[index]).to(device).long()
            view = torch.tensor([meta["rows"][i]["view"] == "4CH" for i in index], dtype=torch.float32, device=device)
            x, y = augment(x, y)
            with torch.autocast(device_type=device, dtype=torch.bfloat16, enabled=device == "xpu"):
                logits, view_logit = model((x - 0.45) / 0.25)
            logits, view_logit = logits.float(), view_logit.float()
            loss = F.cross_entropy(logits, y) + dice_loss(logits, y) + 0.2 * F.binary_cross_entropy_with_logits(view_logit[:, 0], view)
            optim.zero_grad(set_to_none=True); loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 5.0)
            optim.step(); schedule.step(); total += loss.item()
            with torch.no_grad():  # exponential moving average of weights and batch-norm statistics
                decay = min(0.995, (epoch * steps + step) / (epoch * steps + step + 20))
                for mean, live in zip(average.state_dict().values(), model.state_dict().values()):
                    if mean.dtype.is_floating_point:
                        mean.mul_(decay).add_(live, alpha=1 - decay)
                    else:
                        mean.copy_(live)
        print(f"{encoder} fold {fold} {epoch + 1}/{epochs} loss {total / steps:.4f} {time.time() - started:.0f}s", flush=True)
    torch.save({"encoder": encoder, "fold": fold, "epochs": epochs, "state": {k: v.cpu() for k, v in average.state_dict().items()}}, target)


def main() -> None:
    epochs = int(sys.argv[1]) if len(sys.argv) > 1 else 16
    device = "xpu" if hasattr(torch, "xpu") and torch.xpu.is_available() else "cpu"
    if device == "cpu":
        raise SystemExit("XPU not available; refusing a multi-day CPU run")
    images = np.load(ROOT / "all_images.npy", mmap_mode="r")
    masks = np.load(ROOT / "all_masks.npy", mmap_mode="r")
    meta = json.loads((ROOT / "all.json").read_text())
    OUT.mkdir(exist_ok=True)
    for fold in range(5):
        for encoder in ENCODERS:
            run(encoder, fold, epochs, images, masks, meta, device)
    print("cv finished", flush=True)


if __name__ == "__main__":
    main()
