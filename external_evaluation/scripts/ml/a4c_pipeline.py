import os
import sys
from pathlib import Path

if os.environ.get("HOST_SITE"):
    sys.path.append(os.environ["HOST_SITE"])

import numpy as np
import torch

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO), str(REPO / "scripts" / "ml")]
from server import quant, simpson  # noqa: E402
from server.cardiac import _phases  # noqa: E402
from train import build  # noqa: E402

CV = REPO / "work" / "camus" / "cv"
ENCODERS = ("resnet18", "efficientnet-b0")
DEVICE = "xpu" if getattr(torch, "xpu", None) and torch.xpu.is_available() else "cpu"
FEATURES = ("ef_a4c", "ef_area_length", "fac_a4c", "las_a4c", "ef_spread", "confidence", "mid_shortening", "atrium_ratio")
BATCH = 32


def load_ensembles():
    ensembles = {}
    for fold in range(5):
        members = []
        for encoder in ENCODERS:
            saved = torch.load(CV / f"{encoder}-f{fold}.pt", map_location="cpu", weights_only=True)
            model = build(encoder, None)
            model.load_state_dict(saved["state"])
            members.append(model.eval().to(DEVICE))
        ensembles[fold] = members
    return ensembles


def probabilities(model, frames):
    out = []
    for start in range(0, len(frames), BATCH):
        x = (frames[start:start + BATCH].astype(np.float32)[:, None] / 255 - 0.45) / 0.25
        with torch.inference_mode():
            logits = model(torch.from_numpy(x).to(DEVICE))[0].float()
            out.append(logits.softmax(1).cpu().numpy())
    return np.concatenate(out)


def vector_from_measures(per_model, confidence):
    rows = []
    for found in per_model:
        ed, es = found.get("ED"), found.get("ES")
        if not ed or not es:
            continue
        single = quant.view_ef(ed, es)
        area = quant.area_length_ef(ed, es)
        if single is None or area is None:
            continue
        mid_ed, mid_es = ed["mid_diameter"], es["mid_diameter"]
        shortening = quant._change(mid_ed, mid_es) if mid_ed else 0.0
        rows.append([single, area, quant._change(ed["area"], es["area"]), quant._change(ed["length"], es["length"]), 0.0, confidence,
                     0.0 if shortening is None else shortening, es["atrium_area"] / max(ed["area"], 1.0)])
    if not rows:
        return None
    table = np.array(rows, dtype=np.float64)
    vector = table.mean(0)
    vector[FEATURES.index("ef_spread")] = table[:, 0].std()
    return vector


def select_frames(selector, frames):
    masks = [simpson.largest_components(p.argmax(0).astype(np.uint8)) for p in probabilities(selector, frames)]
    _, ed, es = _phases(masks)
    return None if ed is None or ed == es else (ed, es)


def analyse_frames(members, frames, fixed=None):
    if fixed is None:
        fixed = select_frames(members[0], frames)
        if fixed is None:
            return None
    pick = frames[list(fixed)]
    chosen = [probabilities(model, pick) for model in members]
    mean = np.mean(chosen, 0)
    masks = [simpson.largest_components(p.argmax(0).astype(np.uint8)) for p in mean]
    confidence = float(np.mean([p[1][m == 1].mean() if (m == 1).any() else 0.0 for p, m in zip(mean, masks)]))
    per_model = []
    for p in chosen:
        found = {}
        for phase, one in zip(("ED", "ES"), p):
            found[phase] = quant.measure(simpson.largest_components(one.argmax(0).astype(np.uint8)), 1.0)
        per_model.append(found)
    return vector_from_measures(per_model, confidence)
