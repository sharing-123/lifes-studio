"""Frozen-pipeline evaluation on the official CAMUS test split, ONNX export, model card and demo recordings.

Follows docs/ML_PROTOCOL.md. Ensemble members are every run in work/camus/runs (selected on validation only).
"""
import base64
import hashlib
import io
import json
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path

import cv2
import nibabel as nib
import numpy as np
import torch
from PIL import Image
from sklearn.metrics import roc_auc_score, roc_curve

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO), str(REPO / "scripts" / "ml")]
from server import simpson  # noqa: E402
from server.cardiac import _phases  # noqa: E402
from train import build  # noqa: E402
from prepare import info, square  # noqa: E402

DATA = REPO / "work" / "camus"
OUT = REPO / "work" / "models" / "camus"
RNG = np.random.default_rng(2026)


def export() -> list[dict]:
    OUT.mkdir(parents=True, exist_ok=True)
    entries = []
    for path in sorted((DATA / "runs").glob("*.pt")):
        saved = torch.load(path, map_location="cpu", weights_only=True)
        model = build(saved["encoder"], None)
        model.load_state_dict(saved["state"])
        model.eval()
        target = OUT / f"{path.stem}.onnx"
        x = torch.zeros(2, 1, 256, 256)
        torch.onnx.export(model, (x,), str(target), input_names=["image"], output_names=["mask", "view"], opset_version=17,
                          dynamic_axes={"image": {0: "n"}, "mask": {0: "n"}, "view": {0: "n"}}, dynamo=False)
        import onnxruntime as ort
        probe = torch.randn(2, 1, 256, 256)
        with torch.inference_mode():
            want = model(probe)[0].numpy()
        got = ort.InferenceSession(str(target), providers=["CPUExecutionProvider"]).run(None, {"image": probe.numpy()})[0]
        assert np.abs(want - got).max() < 1e-2, "ONNX export differs from PyTorch"
        entries.append({"file": target.name, "encoder": saved["encoder"], "seed": saved["seed"], "epoch": saved["epoch"],
                        "validation_dice": saved["val_dice"], "sha256": hashlib.sha256(target.read_bytes()).hexdigest()})
        print("exported", target.name, [round(v, 4) for v in saved["val_dice"]], flush=True)
    return entries


def predict(sessions, images):
    masks, views = [], []
    for s in range(0, len(images), 8):
        x = (images[s:s + 8].astype(np.float32)[:, None] / 255 - 0.45) / 0.25
        probs, view = 0, 0
        for session in sessions:
            logits, v = session.run(None, {"image": x})
            e = np.exp(logits - logits.max(1, keepdims=True))
            probs = probs + e / e.sum(1, keepdims=True)
            view = view + 1 / (1 + np.exp(-v[:, 0]))
        for p, v in zip(probs / len(sessions), view / len(sessions)):
            masks.append(simpson.largest_components(p.argmax(0).astype(np.uint8)))
            views.append(float(v))
    return np.stack(masks), np.array(views)


def interval(by_patient, function, rounds=2000):
    """Point estimate with a patient-level bootstrap 95% interval."""
    n = len(by_patient)
    draws = []
    for _ in range(rounds):
        value = function([by_patient[i] for i in RNG.integers(0, n, n)])
        if value is not None and np.isfinite(value):
            draws.append(value)
    return {"value": round(float(function(by_patient)), 5), "low": round(float(np.percentile(draws, 2.5)), 5), "high": round(float(np.percentile(draws, 97.5)), 5)}


def ef_by_patient(rows, masks, subset, mapping=None):
    table = {}
    for position, i in enumerate(subset):
        row = rows[i]
        disk = simpson.disks(masks[position])
        item = table.setdefault(row["patient"], {"ref": None, "disks": {}})
        if row["view"] == "4CH":
            item["ref"] = row["ef"]
        item["disks"][(row["view"], row["phase"])] = None if disk is None else simpson.rescale(disk, row["mm"])
    out = {}
    for name, item in table.items():
        d = item["disks"]
        keys = [("4CH", "ED"), ("4CH", "ES"), ("2CH", "ED"), ("2CH", "ES")]
        ef = simpson.ejection_fraction(*[d[k] for k in keys]) if all(d.get(k) for k in keys) else None
        out[name] = (item["ref"], ef if mapping is None else simpson.to_reference(ef, mapping["biplane"]))
    return out


def fit_mapping(rows, truth) -> dict:
    """Disk EF of training expert masks -> reference EF, for biplane and each single plane (amendment 1)."""
    subset = [i for i, r in enumerate(rows) if r["split"] == "training"]
    disks = {(rows[i]["patient"], rows[i]["view"], rows[i]["phase"]): simpson.disks(simpson.largest_components(truth[i])) for i in subset}
    refs = {rows[i]["patient"]: rows[i]["ef"] for i in subset if rows[i]["view"] == "4CH"}
    scale = {(rows[i]["patient"], rows[i]["view"]): rows[i]["mm"] for i in subset}
    out = {}
    for key, views in (("biplane", ("4CH", "2CH")), ("A4C", ("4CH",)), ("A2C", ("2CH",))):
        pairs = []
        for patient, ref in refs.items():
            found = [disks.get((patient, v, ph)) for v in views for ph in ("ED", "ES")]
            if not all(found):
                continue
            found = [simpson.rescale(d, scale[(patient, views[n // 2])]) for n, d in enumerate(found)]
            ef = simpson.ejection_fraction(*found)
            if ef is not None:
                pairs.append((ef, ref))
        x, y = np.array(pairs).T
        slope, shift = np.polyfit(x, y, 1)
        out[key] = [round(float(slope), 5), round(float(shift), 5)]
    return out


def automatic(sessions, patients, table, mapping):
    """The app's pipeline on half sequences: all frames segmented, ED and ES picked from mask area."""
    pairs = []
    for patient in patients:
        chosen = []
        for view in ("4CH", "2CH"):
            image = nib.load(str(DATA / "database_nifti" / patient / f"{patient}_{view}_half_sequence.nii.gz"))
            data, zooms = np.asarray(image.dataobj), image.header.get_zooms()[:2]
            frames = [np.swapaxes(data[:, :, k], 0, 1).astype(np.uint8) for k in range(data.shape[2])]
            masks = predict(sessions, np.stack([square(f, zooms, False) for f in frames]))[0]
            _, ed, es = _phases(list(masks))
            mm = max(frames[0].shape[1] * float(zooms[0]), frames[0].shape[0] * float(zooms[1])) / 256
            for k in (ed, es):
                d = None if k is None else simpson.disks(masks[k])
                chosen.append(None if d is None else simpson.rescale(d, mm))
        ef = simpson.ejection_fraction(*chosen) if all(chosen) else None
        if ef is not None:
            pairs.append((table[patient][0], simpson.to_reference(ef, mapping["biplane"])))
    return pairs


def agreement(pairs):
    return {"mae": interval(pairs, lambda x: np.mean([abs(e - r) for r, e in x])), "bias": interval(pairs, lambda x: np.mean([e - r for r, e in x])),
            "r": interval(pairs, lambda x: np.corrcoef([r for r, _ in x], [e for _, e in x])[0, 1])}


def detections(pairs):
    return [detection(pairs, "\u226440%", lambda v: v <= 40), detection(pairs, "<45%", lambda v: v < 45), detection(pairs, "<50%", lambda v: v < 50)]


def counts(items, rule):
    truth = np.array([rule(r) for r, _ in items])
    pred = np.array([rule(e) for _, e in items])
    return truth, int((truth & pred).sum()), int((~truth & pred).sum()), int((~truth & ~pred).sum()), int((truth & ~pred).sum())


def detection(pairs, name, rule):
    def metric(items, key):
        truth, tp, fp, tn, fn = counts(items, rule)
        if key == "auroc":
            return roc_auc_score(truth, [-e for _, e in items]) if 0 < truth.sum() < len(truth) else None
        top, bottom = {"accuracy": (tp + tn, len(items)), "precision": (tp, tp + fp), "recall": (tp, tp + fn),
                       "specificity": (tn, tn + fp), "f1": (2 * tp, 2 * tp + fp + fn)}[key]
        return top / bottom if bottom else None
    truth, tp, fp, tn, fn = counts(pairs, rule)
    fpr, tpr, _ = roc_curve(truth, [-e for _, e in pairs])
    return {"cutoff": name, "positives": int(truth.sum()), "negatives": int((~truth).sum()),
            "metrics": {k: interval(pairs, lambda x, k=k: metric(x, k)) for k in ("accuracy", "recall", "specificity", "precision", "f1", "auroc")},
            "confusion": {"tp": tp, "fp": fp, "tn": tn, "fn": fn},
            "roc": [[round(float(a), 4), round(float(b), 4)] for a, b in zip(fpr, tpr)]}


def degrade(images, kind):
    out = []
    for im in images:
        if kind == "half resolution":
            im = cv2.resize(cv2.resize(im, (128, 128), interpolation=cv2.INTER_AREA), (256, 256))
        elif kind == "blur":
            im = cv2.GaussianBlur(im, (0, 0), 2.0)
        elif kind == "speckle noise":
            im = np.clip(im * (1 + RNG.normal(0, 0.25, im.shape)), 0, 255).astype(np.uint8)
        elif kind == "low gain":
            im = (im * 0.6).astype(np.uint8)
        out.append(im)
    return np.stack(out)


def demos(rows, table):
    folder = OUT / "demo"
    folder.mkdir(exist_ok=True)
    patients = sorted({r["patient"] for r in rows if r["split"] == "testing"}, key=lambda p: table[p][0])
    chosen = [patients[int(round(q * (len(patients) - 1)))] for q in (0.04, 0.22, 0.45, 0.65, 0.85, 0.98)]  # by reference EF only
    items = []
    for patient in chosen:
        ids = {}
        for view, label in (("4CH", "A4C"), ("2CH", "A2C")):
            image = nib.load(str(DATA / "database_nifti" / patient / f"{patient}_{view}_half_sequence.nii.gz"))
            data = np.asarray(image.dataobj)
            sx, sy = (float(z) for z in image.header.get_zooms()[:2])
            frames = [np.swapaxes(data[:, :, k], 0, 1).astype(np.uint8) for k in range(data.shape[2])]
            unit = min(sx, sy)
            size = (round(frames[0].shape[1] * sx / unit), round(frames[0].shape[0] * sy / unit))
            frames = [cv2.resize(f, size) for f in frames]
            loop = frames + frames[-2:0:-1]
            loop = loop * max(1, int(np.ceil(48 / len(loop))))
            meta = info(DATA / "database_nifti" / patient / f"Info_{view}.cfg")
            fps = min(60.0, max(10.0, float(meta.get("FrameRate", 25))))
            name = f"{patient}-{label.lower()}"
            writer = cv2.VideoWriter(str(folder / f"{name}.avi"), cv2.VideoWriter_fourcc(*"MJPG"), fps, size)
            for f in loop:
                writer.write(cv2.cvtColor(f, cv2.COLOR_GRAY2BGR))
            writer.release()
            poster = Image.fromarray(frames[0])
            poster.thumbnail((220, 220))
            buffer = io.BytesIO()
            poster.save(buffer, "JPEG", quality=76)
            ids[label] = {"id": name, "file": f"{name}.avi", "view": label, "platform": "dedicated-echo", "patient": patient,
                          "reference_ef": table[patient][0], "quality": meta.get("ImageQuality", ""), "mm_per_pixel": round(unit, 6),
                          "sha256": hashlib.sha256((folder / f"{name}.avi").read_bytes()).hexdigest(),
                          "poster": "data:image/jpeg;base64," + base64.b64encode(buffer.getvalue()).decode()}
        ids["A4C"]["second"] = ids["A2C"]["id"]
        items += [ids["A4C"], ids["A2C"]]
    (folder / "catalogue.json").write_text(json.dumps(items))
    shutil.copy(DATA / "database_split" / "LICENSE_TERMS.md", folder / "LICENSE_TERMS.md")


def main():
    cache = np.load(DATA / "cache.npz")
    rows = json.loads((DATA / "cache.json").read_text())
    images, truth = cache["images"], cache["masks"]
    split = sys.argv[1] if len(sys.argv) > 1 else "testing"
    entries = export()
    import onnxruntime as ort
    sessions = [ort.InferenceSession(str(OUT / e["file"]), providers=["CPUExecutionProvider"]) for e in entries]
    subset = [i for i, r in enumerate(rows) if r["split"] == split]
    masks, views = predict(sessions, images[subset])
    patients = sorted({rows[i]["patient"] for i in subset})

    seg = {}
    for label, name in ((1, "lv"), (2, "myo"), (3, "la")):
        scores = {p: [] for p in patients}
        for pred, i in zip(masks, subset):
            a, b = pred == label, truth[i] == label
            tp, fp, fn, tn = (a & b).sum(), (a & ~b).sum(), (~a & b).sum(), (~a & ~b).sum()
            scores[rows[i]["patient"]].append({"dice": 2 * tp / max(1, 2 * tp + fp + fn), "iou": tp / max(1, tp + fp + fn),
                                               "precision": tp / max(1, tp + fp), "recall": tp / max(1, tp + fn), "accuracy": (tp + tn) / a.size})
        grouped = [scores[p] for p in patients]
        seg[name] = {k: interval(grouped, lambda g, k=k: np.mean([s[k] for q in g for s in q])) for k in ("dice", "iou", "precision", "recall", "accuracy")}

    by = {p: [] for p in patients}
    for v, i in zip(views, subset):
        by[rows[i]["patient"]].append((rows[i]["view"] == "4CH", float(v)))

    def view_metric(group, key):
        t = np.array([a for q in group for a, _ in q])
        s = np.array([b for q in group for _, b in q])
        p = s >= 0.5
        tp, fp, tn, fn = (t & p).sum(), (~t & p).sum(), (~t & ~p).sum(), (t & ~p).sum()
        if key == "auroc":
            return roc_auc_score(t, s) if 0 < t.sum() < len(t) else None
        return {"accuracy": (tp + tn) / len(t), "precision": tp / max(1, tp + fp), "recall": tp / max(1, tp + fn), "f1": 2 * tp / max(1, 2 * tp + fp + fn)}[key]

    grouped = [by[p] for p in patients]
    view = {k: interval(grouped, lambda g, k=k: view_metric(g, k)) for k in ("accuracy", "recall", "precision", "f1", "auroc")}

    mapping = fit_mapping(rows, truth)
    table = ef_by_patient(rows, masks, subset, mapping)
    pairs = [(ref, ef) for ref, ef in table.values() if ef is not None]
    diff = np.array([e - r for r, e in pairs])
    ef = {**agreement(pairs), "loa": [round(float(diff.mean() - 1.96 * diff.std(ddof=1)), 2), round(float(diff.mean() + 1.96 * diff.std(ddof=1)), 2)],
          "pairs": [[round(float(r), 2), round(float(e), 2)] for r, e in pairs]}
    found = detections(pairs)
    summary = {"split": split, "seg": {k: {m: v[m]["value"] for m in v} for k, v in seg.items()}, "view": {k: v["value"] for k, v in view.items()},
               "ef": {"mae": ef["mae"]["value"], "bias": ef["bias"]["value"], "r": ef["r"]["value"]},
               "det": {d["cutoff"]: {**{k: v["value"] for k, v in d["metrics"].items()}, **d["confusion"]} for d in found}}
    print(json.dumps(summary))
    if split != "testing":
        return

    robustness = []
    for kind in ("original", "half resolution", "blur", "speckle noise", "low gain"):
        m = masks if kind == "original" else predict(sessions, degrade(images[subset], kind))[0]
        dice = np.mean([2 * ((a == 1) & (truth[i] == 1)).sum() / max(1, (a == 1).sum() + (truth[i] == 1).sum()) for a, i in zip(m, subset)])
        values = [abs(e - r) for r, e in ef_by_patient(rows, m, subset, mapping).values() if e is not None]
        robustness.append({"condition": kind, "lv_dice": round(float(dice), 4), "ef_mae": round(float(np.mean(values)), 2)})
    auto = automatic(sessions, patients, table, mapping)
    end_to_end = {"n": len(auto), **agreement(auto), "detection": detections(auto)}
    print("end_to_end", json.dumps({"n": len(auto), **{k: end_to_end[k]["value"] for k in ("mae", "bias", "r")},
                                    **{d["cutoff"]: {k: v["value"] for k, v in d["metrics"].items()} for d in end_to_end["detection"]}}))
    card = {"ef_calibration": mapping, "primary_cutoff": "<50%", "end_to_end": end_to_end, "name": "LIFES-CAMUS research ensemble v1", "trained": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "dataset": "CAMUS (Leclerc et al., IEEE TMI 2019, doi:10.1109/TMI.2019.2900516), CC BY-NC-SA 4.0",
            "split": {s: len({r["patient"] for r in rows if r["split"] == s}) for s in ("training", "validation", "testing")},
            "models": entries, "segmentation": seg, "view": view, "ef": ef, "detection": found, "robustness": robustness,
            "notes": ["Official patient-level split; models and settings were chosen on training and validation only; cut-offs are fixed clinical values.",
                      "EF is mapped to the dataset reference scale with a line fitted on training expert masks (the method of disks reads about 8 points high on those masks). Added before test scoring, protocol amendment 1.",
                      "<50% was designated the primary cut-off after validation, before test scoring.",
                      "End-to-end results pick the key frames automatically on half sequences, which is easier than a free-running clip.",
                      "Main results use the dataset's end-diastole and end-systole frames.",
                      f"Test patients without a computable EF: {len(table) - len(pairs)}.",
                      "Single public dataset, dedicated echocardiography, 50 test patients: wide intervals, no external or prospective validation.",
                      "Not validated on conventional convex ultrasound, not the LIFES model of the manuscript, not for clinical use. Non-commercial licence."]}
    (OUT / "model_card.json").write_text(json.dumps(card, indent=1), encoding="utf-8")
    (REPO / "docs" / "qa" / "model").mkdir(parents=True, exist_ok=True)
    shutil.copy(OUT / "model_card.json", REPO / "docs" / "qa" / "model" / "model_card.json")
    demos(rows, table)
    print("testing", json.dumps(summary))
    print("robustness", json.dumps(robustness))


if __name__ == "__main__":
    main()
