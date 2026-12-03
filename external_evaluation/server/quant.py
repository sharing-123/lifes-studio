"""Quantitative measures from label masks (1 LV cavity, 2 myocardium, 3 left atrium).

Everything is derived from the same geometry that is drawn on screen. Lengths are millimetres when the pixel
spacing is known, otherwise source pixels. Wall and segment values are descriptive and not validated.
"""
import cv2
import numpy as np

from . import simpson

LEVELS = (("basal", 0, 7), ("mid", 7, 14), ("apical", 14, 20))
WALLS = {"A4C": ("septal", "lateral"), "A2C": ("inferior", "anterior")}  # image left, image right (apex up)


def _wall(mask, start, direction, limit=70):
    """Myocardium crossed (mask pixels) when walking outward from an endocardial point."""
    found, gap = 0.0, 0
    for step in np.arange(0.5, limit, 0.5):
        x, y = np.rint(start + direction * step).astype(int)
        if not (0 <= x < mask.shape[1] and 0 <= y < mask.shape[0]):
            break
        if mask[y, x] == 2:
            found += 0.5
        elif found or mask[y, x] == 3:
            gap += 1
        if gap > 3 or (not found and step > 6):
            break
    return found


def measure(mask: np.ndarray, factor: float):
    """One phase of one view. factor = length units per mask pixel."""
    disk = simpson.disks(mask)
    if disk is None:
        return None
    base, apex = np.array(disk["base"]), np.array(disk["apex"])
    unit = (apex - base) / np.linalg.norm(apex - base)
    normal = np.array([-unit[1], unit[0]])
    halves, walls = [], []
    for number, chord in enumerate(disk["chords"]):
        middle = base + unit * (number + 0.5) * disk["length"] / simpson.DISKS
        left, right = np.array(chord[0]), np.array(chord[1])
        halves.append([float(-(left - middle) @ normal) * factor, float((right - middle) @ normal) * factor])
        walls.append([_wall(mask, left, -normal) * factor, _wall(mask, right, normal) * factor])
    sized = simpson.rescale(disk, factor)
    diameters = sized["diameters"]
    return {"disk": sized, "chords": disk["chords"], "axis": [disk["base"], disk["apex"]],
            "area": float((mask == 1).sum()) * factor ** 2, "myocardium_area": float((mask == 2).sum()) * factor ** 2,
            "atrium_area": float((mask == 3).sum()) * factor ** 2, "length": float(sized["length"]),
            "volume": simpson.volume(sized), "diameters": [float(v) for v in diameters],
            "basal_diameter": float(diameters[2]), "mid_diameter": float(diameters[10]), "apical_diameter": float(diameters[16]),
            "max_diameter": float(diameters.max()), "halves": halves, "walls": walls}


def _change(first, second):
    return None if not first else round(float((first - second) / first * 100), 1)


def segments(ed, es, view: str) -> list[dict]:
    """Six wall segments of one apical view: inward motion and thickening between ED and ES."""
    out = []
    for side, wall in enumerate(WALLS.get(view, ("left", "right"))):
        for level, low, high in LEVELS:
            pick = lambda run, key: [row[side] for row in run[key][low:high] if row[side] > 0]
            mean = lambda values: float(np.mean(values)) if values else None
            half_ed, half_es = mean(pick(ed, "halves")), mean(pick(es, "halves"))
            thick_ed, thick_es = mean(pick(ed, "walls")), mean(pick(es, "walls"))
            out.append({"wall": wall, "level": level,
                        "radial_shortening_pct": None if half_ed is None or half_es is None else _change(half_ed, half_es),
                        "thickness_ed": None if thick_ed is None else round(thick_ed, 2),
                        "thickness_es": None if thick_es is None else round(thick_es, 2),
                        "thickening_pct": None if not thick_ed or thick_es is None else round((thick_es - thick_ed) / thick_ed * 100, 1)})
    return out


def view_ef(ed, es):
    return simpson.ejection_fraction(ed["disk"], es["disk"])


def area_length_ef(first_ed, first_es, second_ed=None, second_es=None):
    def volume(a, b):
        return 8 * a["area"] * (b or a)["area"] / (3 * np.pi * max(a["length"], (b or a)["length"]))
    end_diastole = volume(first_ed, second_ed)
    return None if end_diastole <= 0 else float((end_diastole - volume(first_es, second_es)) / end_diastole * 100)


FEATURES = ("ef_biplane", "ef_area_length", "ef_a4c", "ef_a2c", "fac_a4c", "fac_a2c", "las_a4c", "las_a2c",
            "ef_spread", "confidence", "mid_shortening", "atrium_ratio")  # all ratios: no pixel calibration needed


def features(per_model: list[dict], confidence: float):
    """Second-stage inputs for one patient. per_model: [{(view, phase): measure(...)}], same length unit in both views."""
    rows = []
    for found in per_model:
        keys = [("A4C", "ED"), ("A4C", "ES"), ("A2C", "ED"), ("A2C", "ES")]
        if not all(found.get(k) for k in keys):
            continue
        a, b, c, d = (found[k] for k in keys)
        biplane = simpson.ejection_fraction(a["disk"], b["disk"], c["disk"], d["disk"])
        area = area_length_ef(a, b, c, d)
        if biplane is None or area is None:
            continue
        four, two = view_ef(a, b), view_ef(c, d)
        rows.append([biplane, area, biplane if four is None else four, biplane if two is None else two,
                     _change(a["area"], b["area"]), _change(c["area"], d["area"]), _change(a["length"], b["length"]), _change(c["length"], d["length"]),
                     0.0, confidence,
                     (_change(a["mid_diameter"], b["mid_diameter"]) + _change(c["mid_diameter"], d["mid_diameter"])) / 2 if a["mid_diameter"] and c["mid_diameter"] else 0.0,
                     (b["atrium_area"] + d["atrium_area"]) / max(a["area"] + c["area"], 1.0)])
    if not rows:
        return None
    table = np.array(rows, dtype=np.float64)
    vector = table.mean(0)
    vector[FEATURES.index("ef_spread")] = table[:, 0].std()
    return vector


def outline(mask: np.ndarray, labels, points: int = 96):
    """Ordered boundary (mask pixels) of the union of labels, resampled for vector drawing."""
    found, _ = cv2.findContours(np.isin(mask, labels).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    if not found:
        return []
    boundary = max(found, key=cv2.contourArea)[:, 0, :].astype(np.float64)
    if len(boundary) < 8:
        return []
    step = max(1, len(boundary) // points)
    smooth = (np.roll(boundary, 1, 0) + 2 * boundary + np.roll(boundary, -1, 0)) / 4
    return smooth[::step].tolist()
