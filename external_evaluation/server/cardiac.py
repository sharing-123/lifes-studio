"""Research cardiac model: ONNX ensemble trained on CAMUS (apical views), LV segmentation to LVEF screening.

Not the LIFES model of the manuscript. Not validated on convex-probe ultrasound. Not a diagnosis.
"""
import base64
import hashlib
import io
import json
import os
import threading
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

from . import quant, simpson, stacker
from .imaging import InvalidMedia, decode_media, pixel_spacing, sample_indices, technical_quality
from .model import ModelUnavailable

MODEL_DIR = Path(os.getenv("CARDIAC_MODEL_DIR", Path(__file__).resolve().parents[1] / "work" / "models" / "camus"))
SIZE = 256
FRAMES = 48
COLOURS = {1: (236, 196, 112), 2: (214, 84, 84), 3: (110, 150, 232)}
LOCK = threading.Lock()
_CACHE: dict = {}
_RESULTS: OrderedDict = OrderedDict()  # identical input and model give identical output: keep the last few
WORKERS = ThreadPoolExecutor(max_workers=4)
CORES = max(1, (os.cpu_count() or 4) - 2)  # leave room for the browser drawing the scan


def card() -> dict | None:
    try:
        return json.loads((MODEL_DIR / "model_card.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def status() -> dict:
    info = card()
    present = bool(info) and all((MODEL_DIR / m["file"]).is_file() for m in info["models"])
    return {"available": present, "name": info["name"] if info else "LIFES-CAMUS research ensemble",
            "domain": "Apical A4C/A2C, dedicated echocardiography (CAMUS). Other equipment is experimental.",
            "reason": "Ready" if present else "Research weights are not installed.", "clinical_use": False}


def demo_item(digest: str) -> dict | None:
    try:
        items = json.loads((MODEL_DIR / "demo" / "catalogue.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return next((item for item in items if item.get("sha256") == digest), None)


def sessions():
    if "models" not in _CACHE:
        info = card()
        if not info:
            raise ModelUnavailable("Research cardiac weights are not installed.")
        try:
            import onnxruntime as ort
            loaded = []
            for entry in info["models"]:
                path = MODEL_DIR / entry["file"]
                if hashlib.sha256(path.read_bytes()).hexdigest() != entry["sha256"]:
                    raise ModelUnavailable("Research cardiac weight checksum mismatch.")
                options = ort.SessionOptions()  # members run side by side and share the cores
                options.intra_op_num_threads = max(1, CORES // min(4, len(info["models"])))
                options.add_session_config_entry("session.intra_op.allow_spinning", "0")
                loaded.append((entry, ort.InferenceSession(str(path), sess_options=options, providers=["CPUExecutionProvider"])))
        except (OSError, ImportError) as exc:
            raise ModelUnavailable("Research cardiac runtime is unavailable.") from exc
        _CACHE["models"] = loaded
        _CACHE["card"] = info
    return _CACHE["models"], _CACHE["card"]


def to_square(rgb: np.ndarray):
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    height, width = gray.shape
    side = max(height, width)
    top, left = (side - height) // 2, (side - width) // 2
    padded = cv2.copyMakeBorder(gray, top, side - height - top, left, side - width - left, cv2.BORDER_CONSTANT, value=0)
    return cv2.resize(padded, (SIZE, SIZE), interpolation=cv2.INTER_AREA), (side, top, left, height, width)


def from_square(mask: np.ndarray, geometry):
    side, top, left, height, width = geometry
    large = cv2.resize(mask, (side, side), interpolation=cv2.INTER_NEAREST)
    return large[top:top + height, left:left + width]


def _run(session, squares):
    x = (np.stack(squares).astype(np.float32)[:, None] / 255 - 0.45) / 0.25
    logits, view_logit = session.run(None, {session.get_inputs()[0].name: x})
    shifted = np.exp(logits - logits.max(1, keepdims=True))
    return shifted / shifted.sum(1, keepdims=True), 1 / (1 + np.exp(-view_logit[:, 0]))


def segment(frames: list[np.ndarray], models, report=lambda *a, **k: None, stage="segment"):
    squares, geometries = zip(*[to_square(f) for f in frames])
    masks, confidence, four_chamber = [], [], []
    for start in range(0, len(squares), 4):
        report(stage, start, len(squares))
        batch = squares[start:start + 4]
        with LOCK:  # one request at a time uses the cores
            outputs = list(WORKERS.map(lambda member: _run(member[1], batch), models))
        probs, view = sum(o[0] for o in outputs), sum(o[1] for o in outputs)
        probs, view = probs / len(models), view / len(models)
        if not np.isfinite(probs).all():
            raise ModelUnavailable("Research segmentation returned non-finite values.")
        for p, v in zip(probs, view):
            mask = simpson.largest_components(p.argmax(0).astype(np.uint8))
            inside = mask == 1
            confidence.append(float(p[1][inside].mean()) if inside.any() else 0.0)
            masks.append(mask)
            four_chamber.append(float(v))
    report(stage, len(squares), len(squares))
    return list(squares), masks, geometries, confidence, four_chamber


def _jpeg(rgb: np.ndarray, limit: int = 640) -> str:
    image = Image.fromarray(rgb)
    image.thumbnail((limit, limit))
    buffer = io.BytesIO()
    image.save(buffer, "JPEG", quality=84)
    return "data:image/jpeg;base64," + base64.b64encode(buffer.getvalue()).decode()


def _overlay(rgb: np.ndarray, mask: np.ndarray) -> str:
    canvas = rgb.copy()
    for label, colour in COLOURS.items():
        region = mask == label
        canvas[region] = (canvas[region] * 0.68 + np.array(colour) * 0.32).astype(np.uint8)
        found, _ = cv2.findContours(region.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        cv2.drawContours(canvas, found, -1, colour, max(1, round(rgb.shape[1] / 420)), cv2.LINE_AA)
    return _jpeg(canvas)


def _normalised(points, geometry):
    side, top, left, height, width = geometry
    scale = side / SIZE
    return [{"x": round(float(np.clip((x * scale - left) / width, 0, 1)), 5), "y": round(float(np.clip((y * scale - top) / height, 0, 1)), 5)} for x, y in points]


def _phases(masks):
    areas = np.array([float((m == 1).sum()) for m in masks])
    if len(areas) >= 5:
        padded = np.pad(areas, 1, mode="edge")
        smooth = np.median(np.stack([padded[:-2], padded[1:-1], padded[2:]]), 0)
    else:
        smooth = areas
    valid = np.where(areas > 0.004 * SIZE * SIZE)[0]
    if len(valid) < 2:
        return areas, None, None
    return areas, int(valid[np.argmax(smooth[valid])]), int(valid[np.argmin(smooth[valid])])


def _view_run(data: bytes, filename: str, models, report, stage: str):
    report("decode")
    frames, media = decode_media(data, filename, count=FRAMES)
    if technical_quality(frames, media)["status"] == "reject":
        raise InvalidMedia("Technical QC rejected this input.")
    squares, masks, geometries, confidence, four = segment(frames, models, report, stage)
    areas, ed, es = _phases(masks)
    indices = sample_indices(media["frame_count"], len(frames))
    moving = media["frame_count"] >= 8 and ed is not None and es is not None
    return {"scale": media["width"] / frames[0].shape[1], "spacing": pixel_spacing(data), "frames": frames, "squares": squares, "media": media, "masks": masks, "geometries": geometries, "confidence": confidence,
            "four": float(np.mean(four)), "areas": areas, "ed": ed, "es": es, "indices": indices, "moving": moving}


def screening(ef, plausible: bool) -> dict:
    if ef is None or not plausible:
        return {"category": "indeterminate", "label": "Tidak dapat ditentukan: periksa citra dan segmentasi, atau rujuk ekokardiografi bila ada kecurigaan klinis.",
                "label_en": "Indeterminate: check the image and masks, or refer for echocardiography if clinically suspected."}
    if ef <= 40:
        return {"category": "reduced", "label": "Tanda fraksi ejeksi menurun (estimasi ≤40%). Konfirmasi dengan ekokardiografi formal.",
                "label_en": "Reduced ejection fraction signal (estimate ≤40%). Confirm with formal echocardiography."}
    if ef < 50:
        return {"category": "mildly_reduced", "label": "Estimasi 41–49% (sedikit menurun). Konfirmasi dengan ekokardiografi formal.",
                "label_en": "Estimate 41–49% (mildly reduced). Confirm with formal echocardiography."}
    return {"category": "preserved", "label": "Tidak ada tanda penurunan fraksi ejeksi pada estimasi ini. Gagal jantung dengan EF terjaga tidak dapat disingkirkan.",
            "label_en": "No reduced-EF signal in this estimate. Heart failure with preserved EF is not excluded."}


def _public(phase: dict, mask, geometry, area_unit: float, volume_unit: float) -> dict:
    """JSON form of one measured phase, with drawing points normalised to the source image."""
    rounded = lambda v: round(float(v), 2)
    return {"area": rounded(phase["area"] / area_unit), "myocardium_area": rounded(phase["myocardium_area"] / area_unit),
            "atrium_area": rounded(phase["atrium_area"] / area_unit), "volume": rounded(phase["volume"] / volume_unit),
            **{k: rounded(phase[k]) for k in ("length", "basal_diameter", "mid_diameter", "apical_diameter", "max_diameter")},
            "diameters": [rounded(v) for v in phase["diameters"]], "walls": [[rounded(a), rounded(b)] for a, b in phase["walls"]],
            "chords": [_normalised(c, geometry) for c in phase["chords"]], "axis": _normalised(phase["axis"], geometry),
            "outlines": {name: _normalised(quant.outline(mask, labels), geometry) for name, labels in (("lv", [1]), ("epi", [1, 2]), ("la", [3]))}}


def _measurements(runs: dict, mm_per_pixel):
    """Quantitative block for every analysed view, plus keyframe images for annotated plates."""
    mm_per_pixel = mm_per_pixel or next((r["spacing"] for r in runs.values() if r["spacing"]), None)
    calibrated = mm_per_pixel is not None
    # spacing refers to source pixels; large uploads are decoded smaller
    factor = lambda run, position: run["geometries"][position][0] / SIZE * (mm_per_pixel * run["scale"] if mm_per_pixel else 1.0)
    area_unit, volume_unit = (100.0, 1000.0) if calibrated else (1.0, 1.0)
    views, raw, keyframes, stills = {}, {}, [], {}
    for view, run in runs.items():
        if not run["moving"]:  # a still picture is annotated and measured, never given an ejection fraction
            phase = quant.measure(run["masks"][0], factor(run, 0))
            if phase is not None:
                geometry = run["geometries"][0]
                stills[view] = _public(phase, run["masks"][0], geometry, area_unit, volume_unit)
                keyframes.append({"view": view, "phase": "STILL", "frame": run["indices"][0], "src": _jpeg(run["frames"][0]),
                                  "width": geometry[4], "height": geometry[3]})
            continue
        ed, es = (quant.measure(run["masks"][run[k]], factor(run, run[k])) for k in ("ed", "es"))
        if ed is None or es is None:
            continue
        raw[view] = (ed, es)
        block = {"segments": quant.segments(ed, es, view), "ed_frame": run["indices"][run["ed"]], "es_frame": run["indices"][run["es"]]}
        for key, phase in (("ed", ed), ("es", es)):
            position = run[key]
            geometry = run["geometries"][position]
            block[key] = _public(phase, run["masks"][position], geometry, area_unit, volume_unit)
            keyframes.append({"view": view, "phase": key.upper(), "frame": run["indices"][position], "src": _jpeg(run["frames"][position]),
                              "width": geometry[4], "height": geometry[3]})
        ef = quant.view_ef(ed, es)
        block.update({"ef_single_plane": None if ef is None else round(ef, 1),
                      "fac_pct": quant._change(ed["area"], es["area"]), "long_axis_shortening_pct": quant._change(ed["length"], es["length"]),
                      "mid_diameter_shortening_pct": quant._change(ed["mid_diameter"], es["mid_diameter"])})
        curve = []
        for position, mask in enumerate(run["masks"]):
            found = quant.measure(mask, factor(run, position))
            curve.append({"index": run["indices"][position], "volume": None if found is None else round(found["volume"] / volume_unit, 2)})
        block["curve"] = curve
        views[view] = block
    out = {"calibrated": calibrated, "mm_per_pixel": mm_per_pixel,
           "units": {"length": "mm", "area": "cm²", "volume": "mL"} if calibrated else {"length": "px", "area": "px²", "volume": "px³"},
           "views": views, "stills": stills}
    if raw:
        first = next(iter(raw.values()))
        second = list(raw.values())[1] if len(raw) > 1 else None
        edv = simpson.volume(first[0]["disk"], second[0]["disk"] if second else None)
        esv = simpson.volume(first[1]["disk"], second[1]["disk"] if second else None)
        out["volumes"] = {"edv": round(edv / volume_unit, 2), "esv": round(esv / volume_unit, 2), "sv": round((edv - esv) / volume_unit, 2),
                          "method": "biplane" if second else "single-plane"}
        out["ef_geometric"] = None if edv <= 0 else round((edv - esv) / edv * 100, 1)
    return out, raw, keyframes


def _per_model(runs: dict, models):
    """Each ensemble member on the chosen key frames only: [{(view, phase): measure}]."""
    wanted = [(view, key) for view, run in runs.items() if run["moving"] for key in ("ed", "es")]
    if not wanted:
        return []
    squares = [runs[v]["squares"][runs[v][k]] for v, k in wanted]
    out = []
    for _, session in models:
        probs, _ = _run(session, squares)
        found = {}
        for (view, key), p in zip(wanted, probs):
            mask = simpson.largest_components(p.argmax(0).astype(np.uint8))
            found[(view, key.upper())] = quant.measure(mask, runs[view]["geometries"][runs[view][key]][0] / SIZE)
        out.append(found)
    return out


def _disks(found: dict, views) -> list | None:
    phases = [found.get((v, p)) for v in views for p in ("ED", "ES")]
    return [p["disk"] for p in phases] if all(phases) else None


def research_cardiac(data, filename, view, platform, research_ack, second=None, second_name="", mm_per_pixel=None,
                     report=lambda *a, **k: None):
    """Cached front of the analysis. The acknowledgement is checked on every call."""
    if not research_ack:
        raise InvalidMedia("Confirm that the upload is de-identified research media first.")
    if view not in ("A4C", "A2C", "auto"):
        raise InvalidMedia("The research cardiac model reads apical A4C or A2C only. PLAX is outside its domain.")
    models, info = sessions()
    key = (str(MODEL_DIR), info.get("trained"), hashlib.sha256(data).hexdigest(),
           hashlib.sha256(second).hexdigest() if second else None, view, platform, mm_per_pixel)
    if key not in _RESULTS:
        _RESULTS[key] = _analyse(data, filename, view, platform, research_ack, second, second_name, mm_per_pixel, report)
        while len(_RESULTS) > 8:
            _RESULTS.popitem(last=False)
    _RESULTS.move_to_end(key)
    report("done")
    return _RESULTS[key]


def _analyse(data, filename, view, platform, research_ack, second, second_name, mm_per_pixel, report):
    if not research_ack:
        raise InvalidMedia("Confirm that the upload is de-identified research media first.")
    if view not in ("A4C", "A2C", "auto"):
        raise InvalidMedia("The research cardiac model reads apical A4C or A2C only. PLAX is outside its domain.")
    if mm_per_pixel is not None and not 0.02 <= mm_per_pixel <= 5:
        raise InvalidMedia("Pixel spacing must be between 0.02 and 5 mm.")
    report("load")
    models, info = sessions()
    digest = hashlib.sha256(data).hexdigest()
    demo = demo_item(digest)
    if demo:
        mm_per_pixel = mm_per_pixel or demo.get("mm_per_pixel")
        if demo.get("fold") is not None:  # demonstration patients are read only by models that never saw them
            models = [m for m in models if m[0].get("fold") == demo["fold"]]
    elif info.get("upload_members"):  # a fixed subset keeps CPU analysis time acceptable
        models = [m for m in models if m[0]["file"] in info["upload_members"]]
    main = _view_run(data, filename, models, report, "segment")
    predicted = "A4C" if main["four"] >= 0.5 else "A2C"
    automatic, view_note = view == "auto", None
    if automatic:
        view = predicted
        if 0.2 < main["four"] < 0.8:
            view_note = "The automatic view recognition is uncertain; check that the clip is an apical four- or two-chamber view."
    other_view = "A2C" if view == "A4C" else "A4C"
    runs = {view: main}
    if second:
        extra = _view_run(second, second_name, models, report, "second")
        if automatic and ("A4C" if extra["four"] >= 0.5 else "A2C") == view:
            view_note = f"Both files read as {view}; only the first was used."
        else:
            runs[other_view] = extra
    report("measure")
    measured, raw, keyframes = _measurements(runs, mm_per_pixel)
    biplane = view in raw and other_view in raw
    used = (view, other_view) if biplane else (view,)
    per_model = _per_model(runs, models)
    mapping = (info.get("ef_calibration") or {}).get("biplane" if biplane else view)
    to_scale = lambda value: simpson.to_reference(value, mapping) if mapping else value
    ef, method, probabilities, estimator = None, None, {}, "method of disks"
    if view in raw:
        method = "biplane method of disks" if biplane else "single-plane method of disks"
        # both files are measured in source pixels, so a biplane volume needs equal square pixels
        pixel = {(v, k.upper()): quant.measure(runs[v]["masks"][runs[v][k]], runs[v]["geometries"][runs[v][k]][0] / SIZE) for v in used for k in ("ed", "es")}
        disks = _disks(pixel, used)
        if disks:
            geometric = simpson.ejection_fraction(*disks)
            ef = None if geometric is None else to_scale(geometric)
        if ef is not None and biplane and info.get("stacker"):
            vector = quant.features(per_model, float(np.mean([runs[v]["confidence"][runs[v][k]] for v in used for k in ("ed", "es")])))
            if vector is not None:
                ef = stacker.regress(info["stacker"]["regressor"], vector)
                probabilities = stacker.classify(info["stacker"]["classifiers"], vector)
                estimator = "second-stage estimator on biplane ensemble measurements"
    model_efs = []
    for found in per_model:  # each member through the same estimator as the headline number
        if probabilities:
            vector = quant.features([found], float(np.mean([runs[v]["confidence"][runs[v][k]] for v in used for k in ("ed", "es")])))
            value = None if vector is None else stacker.regress(info["stacker"]["regressor"], vector)
        else:
            disks = _disks(found, used) if view in raw else None
            value = simpson.ejection_fraction(*disks) if disks else None
            value = None if value is None else to_scale(value)
        if value is not None:
            model_efs.append(round(value, 1))
    confidence = float(np.mean(main["confidence"]))
    reasons = [view_note] if view_note else []
    if platform != "dedicated-echo":
        reasons.append("Equipment is outside the validated domain (CAMUS dedicated echocardiography). Output is experimental.")
    if predicted != view:
        reasons.append(f"The view classifier reads this as {predicted}, not the declared {view}.")
    if confidence < 0.75:
        reasons.append("Low segmentation confidence.")
    if not main["moving"]:
        reasons.append("A moving clip is needed to estimate ejection fraction.")
    if ef is not None and not 8 <= ef <= 85:
        reasons.append("Ejection fraction estimate is physiologically implausible.")
    plausible = ef is not None and 8 <= ef <= 85 and confidence >= 0.75 and predicted == view
    report("render")
    overlays, contours = [], []
    pictures = list(WORKERS.map(lambda item: (_overlay(item[0], from_square(item[1], item[2])), _jpeg(item[0])),
                                zip(main["frames"], main["masks"], main["geometries"])))
    for position, (mask, geometry) in enumerate(zip(main["masks"], main["geometries"])):
        overlays.append({"index": main["indices"][position], "src": pictures[position][0], "original": pictures[position][1]})
        outline = quant.outline(mask, [1], 64)  # smoothed boundary of the cavity on this frame
        if len(outline) >= 3:
            contours.append({"frame": main["indices"][position], "kind": "contour", "points": _normalised(outline, geometry)})
    chords = {}
    if view in measured["views"]:
        chords = {key: {"axis": measured["views"][view][key]["axis"], "disks": measured["views"][view][key]["chords"]} for key in ("ed", "es")}
    pick = lambda key: None if main[key] is None else main["indices"][main[key]]
    report("done")
    return {"status": "research_only", "model": info["name"], "clinical_use": False, "view": view, "view_automatic": automatic,
            "input_sha256": digest, "model_sha256": {m[0]["file"]: m[0]["sha256"] for m in models}, "models_used": len(models),
            "ef_model_output_pct": None if ef is None or not 0 <= ef <= 100 else round(ef, 1), "ef_method": method, "ef_estimator": estimator,
            "ef_by_model": model_efs, "probabilities": probabilities,
            "output_plausible": plausible, "screening": screening(ef, plausible),
            "view_prediction": {"label": predicted, "probability_a4c": round(main["four"], 4)},
            "segmentation_confidence": round(confidence, 4), "ed_frame": pick("ed"), "es_frame": pick("es"),
            "lv_area_fraction": [round(float(a) / (SIZE * SIZE), 5) for a in main["areas"]],
            "second_view_used": biplane, "chords": chords, "quant": measured, "keyframes": keyframes,
            "demo": None if not demo else {"patient": demo.get("patient"), "reference_ef": demo.get("reference_ef")},
            "frames": overlays, "contours": contours, "domain_notes": reasons,
            "warnings": ["Research output trained on CAMUS; not the LIFES model of the manuscript and not a clinical LVEF measurement or heart failure diagnosis.",
                         "Not validated on conventional convex primary-care ultrasound.",
                         "The estimate is expressed on the CAMUS reference scale; geometric disk volumes read systematically higher EF.",
                         "Wall thickness and segmental motion are geometric derivatives of the masks and are not validated.",
                         "Square pixels are assumed. Verify the mask on every key frame before reading any number.", *reasons]}
