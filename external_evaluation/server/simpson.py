"""Left-ventricular method of disks on label masks. Shared by model evaluation and the API.

Labels: 1 left-ventricular cavity, 2 myocardium, 3 left atrium. Pixels must be square.
"""
import cv2
import numpy as np

DISKS = 20


def largest_components(mask: np.ndarray) -> np.ndarray:
    """Keeps the largest connected region of every structure and fills holes in the cavity."""
    clean = np.zeros_like(mask)
    for label in (2, 1, 3):
        region = (mask == label).astype(np.uint8)
        count, parts, stats, _ = cv2.connectedComponentsWithStats(region, 8)
        if count < 2:
            continue
        keep = (parts == 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))).astype(np.uint8)
        if label == 1:
            found, _ = cv2.findContours(keep, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
            cv2.drawContours(keep, found, -1, 1, thickness=-1)
        clean[keep > 0] = label
    return clean


def long_axis(mask: np.ndarray):
    """Base (mitral plane midpoint) and apex of the cavity, in pixel (x, y)."""
    cavity = (mask == 1).astype(np.uint8)
    ys, xs = np.nonzero(cavity)
    if len(xs) < 50:
        return None
    points = np.stack([xs, ys], 1).astype(np.float64)
    atrium = cv2.dilate((mask == 3).astype(np.uint8), np.ones((7, 7), np.uint8))
    touching = np.nonzero(atrium & cavity)
    if len(touching[0]) >= 5:
        junction = np.stack([touching[1], touching[0]], 1).astype(np.float64)
        centred = junction - junction.mean(0)
        direction = np.linalg.svd(centred, full_matrices=False)[2][0]
        span = centred @ direction
        base = (junction[span.argmin()] + junction[span.argmax()]) / 2
    else:  # no atrium visible: take the deepest tenth of the cavity as the base
        base = points[points[:, 1] >= np.quantile(points[:, 1], 0.9)].mean(0)
    apex = points[np.argmax(((points - base) ** 2).sum(1))]
    if np.linalg.norm(apex - base) < 5:
        return None
    return base, apex


def disks(mask: np.ndarray):
    """Disk diameters (pixels) perpendicular to the long axis, and the axis itself."""
    axis = long_axis(mask)
    if axis is None:
        return None
    base, apex = axis
    ys, xs = np.nonzero(mask == 1)
    points = np.stack([xs, ys], 1).astype(np.float64) - base
    unit = (apex - base) / np.linalg.norm(apex - base)
    along = points @ unit
    across = points @ np.array([-unit[1], unit[0]])
    length = float(np.linalg.norm(apex - base))
    edges = np.linspace(0, length, DISKS + 1)
    widths, chords = [], []
    for low, high in zip(edges[:-1], edges[1:]):
        inside = (along >= low) & (along < high + 1e-6)
        if not inside.any():
            widths.append(0.0)
            continue
        left, right = across[inside].min() - 0.5, across[inside].max() + 0.5
        widths.append(float(right - left))
        mid = base + unit * (low + high) / 2
        normal = np.array([-unit[1], unit[0]])
        chords.append([(mid + normal * left).tolist(), (mid + normal * right).tolist()])
    return {"diameters": np.array(widths), "length": length, "base": base.tolist(), "apex": apex.tolist(), "chords": chords}


def rescale(disk, factor: float):
    """Same disks expressed in another length unit (source pixels or millimetres)."""
    return {**disk, "diameters": disk["diameters"] * factor, "length": disk["length"] * factor}


def volume(first, second=None) -> float:
    """Single-plane or biplane method-of-disks volume in cubic pixels."""
    other = second or first
    length = max(first["length"], other["length"])
    return float(np.pi / 4 * np.sum(first["diameters"] * other["diameters"]) * length / DISKS)


def to_reference(ef, mapping):
    """Maps a disk EF onto the dataset reference scale: (slope, intercept) fitted on training expert masks."""
    return None if ef is None else float(mapping[0] * ef + mapping[1])


def ejection_fraction(ed, es, ed_second=None, es_second=None):
    end_diastole = volume(ed, ed_second)
    end_systole = volume(es, es_second)
    if end_diastole <= 0:
        return None
    return float((end_diastole - end_systole) / end_diastole * 100)
