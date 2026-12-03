import json
import time

import nibabel as nib
import numpy as np

from a4c_pipeline import FEATURES, REPO, analyse_frames, load_ensembles
import second_stage
from eval_cv import agreement, scores
from prepare import square
from server import stacker

DATA = REPO / "work" / "camus"
OUT = REPO / "work" / "phase0"


def half_sequence(patient):
    path = DATA / "database_nifti" / patient / f"{patient}_4CH_half_sequence.nii.gz"
    if not path.exists():
        return None
    image = nib.load(str(path))
    data, zooms = np.asarray(image.dataobj), image.header.get_zooms()[:2]
    return np.stack([square(np.swapaxes(data[:, :, k], 0, 1).astype(np.uint8), zooms, False) for k in range(data.shape[2])])


def predict(model, vector):
    return {"ef": stacker.regress(model["regressor"], vector), "odds": stacker.classify(model["classifiers"], vector)}


def cross_validate(vectors, reference, folds):
    names = sorted(p for p in vectors if vectors[p] is not None)
    predicted, chosen = {}, []
    for fold in range(5):
        train = [p for p in names if folds[p] != fold]
        model = second_stage.fit(np.stack([vectors[p] for p in train]), np.array([reference[p] for p in train]))
        chosen.append({"fold": fold, "regressor": model["choice"], "inner_mae": round(model["inner_mae"], 3)})
        for p in (p for p in names if folds[p] == fold):
            predicted[p] = predict(model, vectors[p])
    final = second_stage.fit(np.stack([vectors[p] for p in names]), np.array([reference[p] for p in names]))
    return predicted, chosen, final


def summary(reference, predicted, total):
    who = sorted(predicted)
    detection, selective = scores(reference, predicted, who)
    pick = lambda table: [{"cutoff": d["cutoff"], "n": len(who), "coverage": d.get("coverage"), "positives": d["positives"], "confusion": d["confusion"],
                           **{k: v["value"] for k, v in d["metrics"].items()}, **{k + "_ci": [v["low"], v["high"]] for k, v in d["metrics"].items()}} for d in table]
    ef = agreement(reference, predicted, who)
    return {"analysed": len(who), "of": total, "no_result": total - len(who), "all": pick(detection), "decided": pick(selective),
            "ef": {k: ef[k] for k in ("mae", "bias", "r", "loa")}}


def main() -> None:
    OUT.mkdir(exist_ok=True)
    meta = json.loads((DATA / "all.json").read_text())["patients"]
    rows = json.loads((DATA / "cache.json").read_text())
    images = np.load(DATA / "cache.npz")["images"]
    where = {(r["patient"], r["view"], r["phase"]): i for i, r in enumerate(rows)}
    patients = sorted(meta)
    reference = {p: meta[p]["ef"] for p in patients}
    folds = {p: meta[p]["fold"] for p in patients}
    ensembles = load_ensembles()
    auto, fixed, frames_seen = {}, {}, 0
    started = time.time()
    for number, p in enumerate(patients):
        members = ensembles[folds[p]]
        frames = half_sequence(p)
        auto[p] = None if frames is None else analyse_frames(members, frames)
        frames_seen += 0 if frames is None else len(frames)
        key = [where[(p, "4CH", "ED")], where[(p, "4CH", "ES")]]
        fixed[p] = analyse_frames(members, images[key], fixed=(0, 1))
        if number % 100 == 99:
            print("patients", number + 1, "frames", frames_seen, f"{time.time() - started:.0f}s", flush=True)
    result = {"frames_per_second_all_members": round(frames_seen * 2 / (time.time() - started), 1)}
    for name, vectors in (("automatic_half_sequence", auto), ("dataset_key_frames", fixed)):
        predicted, chosen, final = cross_validate(vectors, reference, folds)
        result[name] = {**summary(reference, predicted, len(patients)), "second_stage": chosen}
        if name == "automatic_half_sequence":
            (OUT / "a4c_stacker.json").write_text(json.dumps({"features": list(FEATURES), "regressor": final["regressor"],
                                                              "classifiers": final["classifiers"], "band": [0.25, 0.75]}))
            (OUT / "oof_predictions.json").write_text(json.dumps({p: {"fold": folds[p], "ef_reference": reference[p], "ef": v["ef"], "odds": v["odds"],
                                                                       "vector": [float(x) for x in auto[p]]} for p, v in predicted.items()}))
    (OUT / "phase0_results.json").write_text(json.dumps(result, indent=1))
    for name in ("automatic_half_sequence", "dataset_key_frames"):
        r = result[name]
        print(name, "analysed", r["analysed"], "of", r["of"], "ef", {k: r["ef"][k]["value"] if isinstance(r["ef"][k], dict) else r["ef"][k] for k in ("mae", "bias", "r", "loa")})
        for a, d in zip(r["all"], r["decided"]):
            print(" ", a["cutoff"].encode("ascii", "replace").decode(), "all acc", round(a["accuracy"], 3), "auroc", round(a["auroc"], 3), "| decided acc", round(d["accuracy"], 3), "coverage", d["coverage"])


if __name__ == "__main__":
    main()
