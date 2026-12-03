"""Cross-validated evaluation of amendment 2: out-of-fold predictions, nested second stage, model card, runtime export."""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import sysconfig
from datetime import datetime, timezone
from pathlib import Path

if os.environ.get("HOST_SITE"):  # GPU child: libraries that environment lacks; appended, so its own packages win
    sys.path.append(os.environ["HOST_SITE"])

import nibabel as nib
import numpy as np
import torch
from sklearn.metrics import roc_auc_score, roc_curve

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO), str(REPO / "scripts" / "ml")]
import second_stage  # noqa: E402
from evaluate import interval  # noqa: E402
from prepare import square  # noqa: E402
from server import quant, simpson, stacker  # noqa: E402
from server.cardiac import _phases  # noqa: E402
from train import build  # noqa: E402

DATA = REPO / "work" / "camus"
OUT = REPO / "work" / "models" / "camus"
ENCODERS = ("resnet18", "efficientnet-b0")
GPU = bool(getattr(torch, "xpu", None)) and torch.xpu.is_available()
KEYS = (("A4C", "4CH", "ED"), ("A4C", "4CH", "ES"), ("A2C", "2CH", "ED"), ("A2C", "2CH", "ES"))


def export():
    import onnxruntime as ort
    OUT.mkdir(parents=True, exist_ok=True)
    entries, sessions = [], {}
    for fold in range(5):
        for encoder in ENCODERS:
            saved = torch.load(DATA / "cv" / f"{encoder}-f{fold}.pt", map_location="cpu", weights_only=True)
            model = build(encoder, None)
            model.load_state_dict(saved["state"])
            model.eval()
            target = OUT / f"cv-{encoder}-f{fold}.onnx"
            torch.onnx.export(model, (torch.zeros(2, 1, 256, 256),), str(target), input_names=["image"], output_names=["mask", "view"],
                              opset_version=17, dynamic_axes={"image": {0: "n"}, "mask": {0: "n"}, "view": {0: "n"}}, dynamo=False)
            session = ort.InferenceSession(str(target), providers=["CPUExecutionProvider"])
            probe = torch.randn(2, 1, 256, 256)
            with torch.inference_mode():
                want = model(probe)[0].numpy()
            assert np.abs(want - session.run(None, {"image": probe.numpy()})[0]).max() < 1e-2, "ONNX export differs"
            sessions.setdefault(fold, []).append(model.to("xpu") if GPU else session)  # same weights, parity checked above
            entries.append({"file": target.name, "encoder": encoder, "fold": fold, "epochs": saved["epochs"],
                            "sha256": hashlib.sha256(target.read_bytes()).hexdigest()})
            print("exported", target.name, flush=True)
    return entries, sessions


def run(session, images):
    probs, views = [], []
    for s in range(0, len(images), 8):
        x = (images[s:s + 8].astype(np.float32)[:, None] / 255 - 0.45) / 0.25
        if isinstance(session, torch.nn.Module):
            with torch.inference_mode():
                logits, view = (v.float().cpu().numpy() for v in session(torch.from_numpy(x).to("xpu")))
        else:
            logits, view = session.run(None, {"image": x})
        e = np.exp(logits - logits.max(1, keepdims=True))
        probs.append(e / e.sum(1, keepdims=True))
        views.append(1 / (1 + np.exp(-view[:, 0])))
    return np.concatenate(probs), np.concatenate(views)


def analyse(sessions, images):
    """Four key frames of one patient -> ensemble masks, view scores, second-stage vector."""
    outputs = [run(s, images) for s in sessions]
    probs = np.mean([o[0] for o in outputs], 0)
    masks = [simpson.largest_components(p.argmax(0).astype(np.uint8)) for p in probs]
    confidence = float(np.mean([p[1][m == 1].mean() if (m == 1).any() else 0.0 for p, m in zip(probs, masks)]))
    per_model = []
    for member, _ in outputs:
        found = {}
        for (view, _, phase), p in zip(KEYS, member):
            found[(view, phase)] = quant.measure(simpson.largest_components(p.argmax(0).astype(np.uint8)), 1.0)
        per_model.append(found)
    return masks, np.mean([o[1] for o in outputs], 0), quant.features(per_model, confidence)


def automatic(sessions, patient):
    """The app's pipeline: every half-sequence frame segmented, ED and ES picked from mask area."""
    chosen = []
    if not all((DATA / "database_nifti" / patient / f"{patient}_{v}_half_sequence.nii.gz").exists() for v in ("4CH", "2CH")):
        return None
    for view in ("4CH", "2CH"):
        image = nib.load(str(DATA / "database_nifti" / patient / f"{patient}_{view}_half_sequence.nii.gz"))
        data, zooms = np.asarray(image.dataobj), image.header.get_zooms()[:2]
        frames = np.stack([square(np.swapaxes(data[:, :, k], 0, 1).astype(np.uint8), zooms, False) for k in range(data.shape[2])])
        probs = np.mean([run(s, frames)[0] for s in sessions], 0)
        _, ed, es = _phases([simpson.largest_components(p.argmax(0).astype(np.uint8)) for p in probs])
        if ed is None:
            return None
        chosen += [frames[ed], frames[es]]
    return analyse(sessions, np.stack(chosen))[2]


def binary(items, key):
    """items: (truth, positive, score)."""
    t = np.array([a for a, _, _ in items], bool)
    p = np.array([b for _, b, _ in items], bool)
    if key == "auroc":
        return roc_auc_score(t, [c for _, _, c in items]) if 0 < t.sum() < len(t) else None
    tp, fp, tn, fn = (t & p).sum(), (~t & p).sum(), (~t & ~p).sum(), (t & ~p).sum()
    top, bottom = {"accuracy": (tp + tn, len(t)), "precision": (tp, tp + fp), "recall": (tp, tp + fn),
                   "specificity": (tn, tn + fp), "f1": (2 * tp, 2 * tp + fp + fn), "npv": (tn, tn + fn)}[key]
    return top / bottom if bottom else None


def block(items, cutoff):
    t = np.array([a for a, _, _ in items], bool)
    p = np.array([b for _, b, _ in items], bool)
    fpr, tpr, _ = roc_curve(t, [c for _, _, c in items])
    return {"cutoff": cutoff, "positives": int(t.sum()), "negatives": int((~t).sum()),
            "metrics": {k: interval(items, lambda x, k=k: binary(x, k)) for k in ("accuracy", "recall", "specificity", "precision", "npv", "f1", "auroc")},
            "confusion": {"tp": int((t & p).sum()), "fp": int((~t & p).sum()), "tn": int((~t & ~p).sum()), "fn": int((t & ~p).sum())},
            "roc": [[round(float(a), 4), round(float(b), 4)] for a, b in zip(fpr, tpr)]}


def scores(reference, predicted, who):
    """Detection (all and decided-only) for the listed patients."""
    full, selective = [], []
    for name, rule in second_stage.CUTS.items():
        items = [(bool(rule(reference[p])), predicted[p]["odds"][name]["positive"], predicted[p]["odds"][name]["probability"]) for p in who]
        full.append(block(items, name))
        sure = [(a, predicted[p]["odds"][name]["zone"] == "positive", c) for (a, _, c), p in zip(items, who) if predicted[p]["odds"][name]["zone"] != "indeterminate"]
        selective.append({**block(sure, name), "coverage": round(len(sure) / len(items), 4)})
    return full, selective


def agreement(reference, predicted, who):
    pairs = [(reference[p], predicted[p]["ef"]) for p in who]
    diff = np.array([e - r for r, e in pairs])
    return {"mae": interval(pairs, lambda x: np.mean([abs(e - r) for r, e in x])), "bias": interval(pairs, lambda x: np.mean([e - r for r, e in x])),
            "r": interval(pairs, lambda x: np.corrcoef([r for r, _ in x], [e for _, e in x])[0, 1]),
            "loa": [round(float(diff.mean() - 1.96 * diff.std(ddof=1)), 2), round(float(diff.mean() + 1.96 * diff.std(ddof=1)), 2)],
            "pairs": [[round(float(r), 2), round(float(e), 2)] for r, e in pairs]}


def second(patients, vectors, reference, folds, auto_vectors):
    names = sorted(p for p in patients if vectors[p] is not None)
    predicted, automatic_out, chosen = {}, {}, []
    for fold in range(5):
        train = [p for p in names if folds[p] != fold]
        model = second_stage.fit(np.stack([vectors[p] for p in train]), np.array([reference[p] for p in train]))
        chosen.append({"fold": fold, "regressor": model["choice"], "inner_mae": round(model["inner_mae"], 3)})
        for p in (p for p in patients if folds[p] == fold):
            for source, target in ((vectors, predicted), (auto_vectors, automatic_out)):
                if source[p] is not None:
                    target[p] = {"ef": stacker.regress(model["regressor"], source[p]), "odds": stacker.classify(model["classifiers"], source[p])}
        print("second stage fold", fold, chosen[-1], flush=True)
    final = second_stage.fit(np.stack([vectors[p] for p in names]), np.array([reference[p] for p in names]))
    return predicted, automatic_out, chosen, final


def main() -> None:
    entries, sessions = export()
    cache = np.load(DATA / "cache.npz")
    rows = json.loads((DATA / "cache.json").read_text())
    meta = json.loads((DATA / "all.json").read_text())["patients"]
    images, truth = cache["images"], cache["masks"]
    where = {(r["patient"], r["view"], r["phase"]): i for i, r in enumerate(rows)}
    patients = sorted(meta)
    reference = {p: meta[p]["ef"] for p in patients}
    folds = {p: meta[p]["fold"] for p in patients}
    vectors, auto_vectors, seg, view = {}, {}, {n: {} for n in ("lv", "myo", "la")}, {}
    for number, p in enumerate(patients):
        index = [where[(p, raw, phase)] for _, raw, phase in KEYS]
        masks, four, vectors[p] = analyse(sessions[folds[p]], images[index])
        for label, name in ((1, "lv"), (2, "myo"), (3, "la")):
            seg[name][p] = []
            for pred, i in zip(masks, index):
                a, b = pred == label, truth[i] == label
                tp, fp, fn, tn = (a & b).sum(), (a & ~b).sum(), (~a & b).sum(), (~a & ~b).sum()
                seg[name][p].append({"dice": 2 * tp / max(1, 2 * tp + fp + fn), "iou": tp / max(1, tp + fp + fn), "precision": tp / max(1, tp + fp),
                                     "recall": tp / max(1, tp + fn), "accuracy": (tp + tn) / a.size})
        view[p] = [(raw == "4CH", bool(v >= 0.5), float(v)) for (_, raw, _), v in zip(KEYS, four)]
        auto_vectors[p] = automatic(sessions[folds[p]], p)
        if number % 50 == 49:
            print("predicted", number + 1, "of", len(patients), flush=True)
    predicted, auto_out, chosen, final = second(patients, vectors, reference, folds, auto_vectors)
    who = sorted(predicted)
    detection, selective = scores(reference, predicted, who)
    auto_who = sorted(auto_out)
    auto_detection, auto_selective = scores(reference, auto_out, auto_who)
    groups = {"good or medium quality": [p for p in who if meta[p]["quality"] > 0], "poor quality": [p for p in who if meta[p]["quality"] == 0]}
    segmentation = {name: {k: interval([table[p] for p in patients], lambda g, k=k: np.mean([s[k] for q in g for s in q]))
                           for k in ("dice", "iou", "precision", "recall", "accuracy")} for name, table in seg.items()}
    view_card = {k: interval([view[p] for p in patients], lambda g, k=k: binary([i for q in g for i in q], k)) for k in ("accuracy", "recall", "precision", "f1", "auroc")}
    previous = OUT / "model_card_v1.json"
    old = json.loads((previous if previous.exists() else OUT / "model_card.json").read_text(encoding="utf-8"))
    if not previous.exists():
        shutil.copy(OUT / "model_card.json", previous)
    card = {"name": "LIFES-CAMUS research ensemble v2", "trained": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "dataset": old["dataset"], "evaluation": "5-fold patient-level cross-validation", "split": {"cross_validation": len(who)},
            "models": entries, "upload_members": [e["file"] for e in entries if e["fold"] in (0, 1)],
            "segmentation": segmentation, "view": view_card, "ef": agreement(reference, predicted, who), "detection": detection, "selective": selective,
            "primary_cutoff": "<50%", "end_to_end": {"n": len(auto_who), **agreement(reference, auto_out, auto_who), "detection": auto_detection, "selective": auto_selective},
            "subgroups": [{"name": name, "n": len(ids), "detection": scores(reference, predicted, ids)[0], "ef_mae": round(float(np.mean([abs(predicted[p]["ef"] - reference[p]) for p in ids])), 2)} for name, ids in groups.items() if ids],
            "second_stage": chosen, "stacker": {"regressor": final["regressor"], "classifiers": final["classifiers"]}, "ef_calibration": old["ef_calibration"],
            "previous": {"name": old["name"], "n": old["split"]["testing"], "detection": [{"cutoff": d["cutoff"], "metrics": d["metrics"]} for d in old["detection"]]},
            "notes": ["Cross-validated: every patient is predicted by models and a second stage that did not train on that patient.",
                      "Post hoc relative to v1: the 50 v1 test patients had been seen. This is not an untouched test or an external validation.",
                      "Operating thresholds were chosen inside training folds to balance sensitivity and specificity; the 0.25-0.75 grey zone was fixed in advance.",
                      "Grey-zone results cover only decided patients; read them together with the coverage.",
                      "Main results use the dataset's end-diastole and end-systole frames; the automatic pipeline uses half sequences, easier than free-running clips.",
                      "The app averages four of the ten fold models for uploads, and single-view uploads skip the second stage; neither variant was evaluated separately. Demonstration patients are segmented only by the two models that never saw them, but the deployed second stage was fitted on all 500 patients.",
                      "Single public dataset, dedicated echocardiography. Not validated on conventional convex ultrasound, not the LIFES model of the manuscript, not for clinical use. Non-commercial licence."]}
    demo = OUT / "demo" / "catalogue.json"
    items = json.loads(demo.read_text())
    for item in items:
        item["fold"] = folds[item["patient"]]
    (OUT / "model_card.json").write_text(json.dumps(card), encoding="utf-8")
    demo.write_text(json.dumps(items))
    (REPO / "docs" / "qa" / "model").mkdir(parents=True, exist_ok=True)
    shutil.copy(OUT / "model_card.json", REPO / "docs" / "qa" / "model" / "model_card_v2.json")
    for label, table in (("cv", detection), ("grey-zone", selective), ("automatic", auto_detection)):
        for d in table:
            print(label, d["cutoff"].encode("ascii", "replace").decode(), {k: round(v["value"], 4) for k, v in d["metrics"].items()}, d["confusion"], d.get("coverage", ""))
    print("ef", {k: card["ef"][k]["value"] for k in ("mae", "bias", "r")})
    print("seg", {n: round(v["dice"]["value"], 4) for n, v in segmentation.items()}, "view", view_card["accuracy"]["value"])
    for g in card["subgroups"]:
        print("subgroup", g["name"], g["n"], g["ef_mae"], {d["cutoff"].encode("ascii", "replace").decode(): [round(d["metrics"][k]["value"], 3) for k in ("accuracy", "recall", "specificity", "auroc")] for d in g["detection"]})


def on_gpu() -> bool:
    """Runs this script once in the GPU environment (several times faster inference). False: run here instead."""
    python = Path(os.environ.get("TRAIN_PY") or Path.home() / "AppData" / "Local" / "xl" / "Scripts" / "python.exe")
    if GPU or os.environ.get("HOST_SITE") or not python.exists():
        return False
    environment = {**os.environ, "HOST_SITE": sysconfig.get_paths()["purelib"]}
    return subprocess.call([str(python), "-W", "ignore", "-u", str(Path(__file__).resolve())], env=environment) == 0


if __name__ == "__main__":
    if not on_gpu():
        print("inference device", "xpu" if GPU else "cpu", flush=True)
        main()
