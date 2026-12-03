"""CAMUS NIfTI -> one compressed cache of square 256x256 frames (isotropic pixels, padded)."""
import json
from pathlib import Path

import cv2
import nibabel as nib
import numpy as np

ROOT = Path(__file__).resolve().parents[2] / "work" / "camus"
SIZE = 256


def load(path: Path):
    image = nib.load(str(path))
    data = np.asarray(image.dataobj)
    return np.swapaxes(data, 0, 1), image.header.get_zooms()[:2]  # -> rows (depth), columns


def square(array: np.ndarray, zooms, nearest: bool) -> np.ndarray:
    """Resample to square pixels, pad to a square, resize to SIZE."""
    sx, sy = float(zooms[0]), float(zooms[1])
    unit = min(sx, sy)
    width, height = round(array.shape[1] * sx / unit), round(array.shape[0] * sy / unit)
    mode = cv2.INTER_NEAREST if nearest else cv2.INTER_AREA
    array = cv2.resize(array, (width, height), interpolation=cv2.INTER_NEAREST if nearest else cv2.INTER_LINEAR)
    side = max(width, height)
    top, left = (side - height) // 2, (side - width) // 2
    padded = cv2.copyMakeBorder(array, top, side - height - top, left, side - width - left, cv2.BORDER_CONSTANT, value=0)
    return cv2.resize(padded, (SIZE, SIZE), interpolation=mode)


def info(path: Path) -> dict:
    return dict(line.split(": ", 1) for line in path.read_text().strip().splitlines())


def main() -> None:
    images, masks, rows = [], [], []
    for split in ("training", "validation", "testing"):
        for patient in (ROOT / f"database_split/subgroup_{split}.txt").read_text().split():
            folder = ROOT / "database_nifti" / patient
            for view in ("2CH", "4CH"):
                meta = info(folder / f"Info_{view}.cfg")
                for phase in ("ED", "ES"):
                    raw, zooms = load(folder / f"{patient}_{view}_{phase}.nii.gz")
                    gt, _ = load(folder / f"{patient}_{view}_{phase}_gt.nii.gz")
                    images.append(square(raw.astype(np.uint8), zooms, False))
                    masks.append(square(gt.astype(np.uint8), zooms, True))
                    rows.append({"split": split, "patient": patient, "view": view, "phase": phase,
                                 "ef": float(meta["EF"]), "quality": meta.get("ImageQuality", ""), "zooms": [float(z) for z in zooms],
                                 "mm": max(raw.shape[1] * float(zooms[0]), raw.shape[0] * float(zooms[1])) / SIZE})
    np.savez(ROOT / "cache.npz", images=np.stack(images), masks=np.stack(masks))
    (ROOT / "cache.json").write_text(json.dumps(rows))
    print("frames", len(rows), "labels", np.unique(np.stack(masks)).tolist(), "zooms", rows[0]["zooms"])
    # Orientation check picture: first patient, both views, contours drawn.
    tiles = []
    for i in (0, 2):
        tile = cv2.cvtColor(images[i], cv2.COLOR_GRAY2BGR)
        for label, colour in ((1, (80, 200, 255)), (2, (80, 255, 120)), (3, (255, 120, 120))):
            found, _ = cv2.findContours((masks[i] == label).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
            cv2.drawContours(tile, found, -1, colour, 1)
        tiles.append(tile)
    cv2.imwrite(str(ROOT / "check.png"), np.hstack(tiles))


if __name__ == "__main__":
    main()
