"""Every annotated CAMUS frame (half sequences) -> memory-mappable 256x256 cache, plus the 5 folds of amendment 2."""
import json

import nibabel as nib
import numpy as np

from prepare import ROOT, info, square

FOLDS = 5
QUALITY = {"Poor": 0, "Medium": 1, "Good": 2}


def sequence(patient: str, view: str, suffix: str):
    image = nib.load(str(ROOT / "database_nifti" / patient / f"{patient}_{view}_half_sequence{suffix}.nii.gz"))
    return np.asarray(image.dataobj), image.header.get_zooms()[:2]


def folds(patients: dict) -> dict:
    """Stratified by EF group and worst image quality; deterministic."""
    rng = np.random.default_rng(2026)
    groups: dict = {}
    for name, item in patients.items():
        band = 0 if item["ef"] <= 40 else 1 if item["ef"] < 50 else 2
        groups.setdefault((band, item["quality"]), []).append(name)
    order = []
    for key in sorted(groups):
        names = sorted(groups[key])
        rng.shuffle(names)
        order += names
    return {name: position % FOLDS for position, name in enumerate(order)}


def main() -> None:
    names = []
    for split in ("training", "validation", "testing"):
        names += (ROOT / f"database_split/subgroup_{split}.txt").read_text().split()
    images, masks, rows, patients = [], [], [], {}
    for patient in sorted(names):
        for view in ("2CH", "4CH"):
            meta = info(ROOT / "database_nifti" / patient / f"Info_{view}.cfg")
            item = patients.setdefault(patient, {"ef": float(meta["EF"]), "quality": 2})
            item["quality"] = min(item["quality"], QUALITY[meta.get("ImageQuality", "Medium")])
            try:
                raw, zooms = sequence(patient, view, "")
                truth, _ = sequence(patient, view, "_gt")
                assert raw.shape == truth.shape, (patient, view)
                ed, es = int(meta["ED"]) - 1, int(meta["ES"]) - 1
            except (FileNotFoundError, EOFError, OSError) as error:  # download deadline: key frames only
                folder = ROOT / "database_nifti" / patient
                read = lambda name: nib.load(str(folder / f"{patient}_{view}_{name}.nii.gz"))
                raw = np.stack([np.asarray(read(n).dataobj) for n in ("ED", "ES")], 2)
                truth = np.stack([np.asarray(read(f"{n}_gt").dataobj) for n in ("ED", "ES")], 2)
                zooms, ed, es = read("ED").header.get_zooms()[:2], 0, 1
                print("key frames only:", patient, view, type(error).__name__)
            for k in range(raw.shape[2]):
                frame = np.swapaxes(raw[:, :, k], 0, 1).astype(np.uint8)
                images.append(square(frame, zooms, False))
                masks.append(square(np.swapaxes(truth[:, :, k], 0, 1).astype(np.uint8), zooms, True))
                rows.append({"patient": patient, "view": view, "frame": k, "phase": "ED" if k == ed else "ES" if k == es else "",
                             "mm": max(frame.shape[1] * float(zooms[0]), frame.shape[0] * float(zooms[1])) / 256})
    assignment = folds(patients)
    for name, item in patients.items():
        item["fold"] = assignment[name]
    np.save(ROOT / "all_images.npy", np.stack(images))
    np.save(ROOT / "all_masks.npy", np.stack(masks))
    (ROOT / "all.json").write_text(json.dumps({"rows": rows, "patients": patients}))
    phases = sum(r["phase"] != "" for r in rows)
    print("patients", len(patients), "frames", len(rows), "key frames", phases,
          "per fold", np.bincount(list(assignment.values())).tolist())


if __name__ == "__main__":
    main()
