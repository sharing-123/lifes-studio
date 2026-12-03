"""Locally installed published EchoNet research models. Separate from LIFES."""
from functools import lru_cache
from pathlib import Path
import base64
import hashlib
import io
import os
import tempfile
import threading
import importlib.util
import cv2
import numpy as np
from PIL import Image
from .imaging import InvalidMedia, decode_media, technical_quality, sample_indices
from .model import ModelUnavailable

ROOT = Path(__file__).resolve().parents[1] / "work" / "models" / "echonet"
EXPECTED = {"deeplabv3_resnet50_random.pt": "b32ea45b8200e11298ff4021166ff8d187204fb0c27a937bcdb4c518ffcbe1ed",
            "r2plus1d_18_32_2_pretrained.pt": "dd8f8ef7b5d10b4e7994006eb49fd0344f06e1e2d86671b610c9d8343bd0339f"}
LOCK = threading.Lock()


def status():
    weights_present = all((ROOT / f).is_file() for f in EXPECTED)
    dependencies_ready = all(importlib.util.find_spec(x) is not None for x in ("torch", "torchvision"))
    ready = weights_present and dependencies_ready
    return {"available": ready, "name": "EchoNet-Dynamic", "release": "v1.0.0", "clinical_use": False,
            "weights_present": weights_present, "dependencies_ready": dependencies_ready,
            "domain": "Dedicated echocardiography A4C, not conventional convex ultrasound",
            "reason": "Research weights present; checksum and runtime checked at first inference" if ready else "Install requirements-research.txt and run scripts/install_research_models.py for optional research models",
            "license_note": "Both MIT and legacy restrictive notices retained; local research only, clarify before redistribution/commercial use"}


@lru_cache(maxsize=1)
def models():
    try:
        return _build_models()
    except ModelUnavailable:
        raise
    except Exception as exc:
        raise ModelUnavailable("EchoNet research runtime could not load. Check dependencies and reinstall verified weights.") from exc


def _build_models():
    if not status()["available"]:
        raise ModelUnavailable("Bobot EchoNet riset belum terpasang. Jalankan installer riset lokal.")
    try:
        import torch
        import torchvision
    except ImportError as exc:
        raise ModelUnavailable("Install requirements-research.txt to use EchoNet research models.") from exc
    torch.set_num_threads(2)
    for filename, expected in EXPECTED.items():
        with (ROOT / filename).open("rb") as source:
            if hashlib.file_digest(source, "sha256").hexdigest() != expected:
                raise ModelUnavailable("Checksum bobot EchoNet berubah. Instal ulang dari rilis resmi.")
    ef = torchvision.models.video.r2plus1d_18(weights=None)
    ef.fc = torch.nn.Linear(ef.fc.in_features, 1)
    seg = torchvision.models.segmentation.deeplabv3_resnet50(weights=None, weights_backbone=None, aux_loss=False)
    seg.classifier[-1] = torch.nn.Conv2d(seg.classifier[-1].in_channels, 1, kernel_size=1)
    for model, filename in ((ef, "r2plus1d_18_32_2_pretrained.pt"), (seg, "deeplabv3_resnet50_random.pt")):
        # Legacy checkpoint stores its training loss as a NumPy scalar. Allow only
        # these numeric types, while keeping arbitrary pickle execution disabled.
        safe_numeric = [(np._core.multiarray.scalar, "numpy.core.multiarray.scalar"),
                        np.dtype, np.dtypes.Float64DType, np.dtypes.Float32DType]
        with torch.serialization.safe_globals(safe_numeric):
            checkpoint = torch.load(ROOT / filename, map_location="cpu", weights_only=True)
        model.load_state_dict({k.removeprefix("module."): v for k, v in checkpoint["state_dict"].items()}, strict=True)
        model.eval()
    return ef, seg


def video_clips(data, total):
    """Three deterministic 32-frame clips at the published period=2; no loop-wide resampling."""
    if total < 64:
        raise InvalidMedia("EchoNet research requires at least 64 original video frames.")
    suffix = ".avi" if data[:4] == b"RIFF" else ".mp4"
    temp = None
    try:
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as handle:
            handle.write(data)
            temp = handle.name
        cap = cv2.VideoCapture(temp)
        clips = []
        try:
            for start in sorted(set((0, (total - 64) // 2, total - 64))):
                frames = []
                for index in range(start, start + 64, 2):
                    cap.set(cv2.CAP_PROP_POS_FRAMES, index)
                    ok, frame = cap.read()
                    if not ok:
                        raise InvalidMedia("A required EchoNet clip frame cannot be decoded.")
                    frames.append(cv2.resize(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB), (112, 112), interpolation=cv2.INTER_CUBIC))
                clips.append(np.stack(frames))
            return clips
        finally:
            cap.release()
    finally:
        if temp:
            os.unlink(temp)


def research_analysis(data, filename, view, platform, research_ack):
    if not research_ack:
        raise InvalidMedia("Confirm de-identified, preprocessed dedicated A4C research video first.")
    if view != "A4C" or platform != "dedicated-echo":
        raise InvalidMedia("EchoNet research is restricted to dedicated A4C echocardiography. Convex USG and other views are outside its supported domain.")
    sampled, media = decode_media(data, filename, count=16)
    if media["kind"] != "video" or media["fps"] is None or media["frame_count"] < 64:
        raise InvalidMedia("Upload MP4/AVI with at least 64 original frames and known frame rate. Stills and DICOM are not supported by this research adapter.")
    if technical_quality(sampled, media)["status"] == "reject":
        raise InvalidMedia("Technical QC rejected this input.")
    clips = video_clips(data, media["frame_count"])
    # Explicit per-upload normalization mirrors the official external-evaluation
    # notebook's pattern; it is not claimed to reproduce the original test cohort.
    small = np.stack([cv2.resize(f, (112, 112), interpolation=cv2.INTER_CUBIC) for f in sampled]).astype(np.float32)
    mean, std = small.mean(axis=(0, 1, 2)), small.std(axis=(0, 1, 2))
    if np.min(std) < 1:
        raise InvalidMedia("Video has insufficient channel variation for normalization.")
    with LOCK:
        ef, seg = models()
        import torch
        predictions, masks = [], []
        with torch.inference_mode():
            for clip in clips:
                x = torch.from_numpy(np.transpose((clip.astype(np.float32)-mean)/std, (3, 0, 1, 2))[None].copy())
                predictions.append(float(ef(x).item()))
            for frame in small:
                x = torch.from_numpy(np.transpose((frame-mean)/std, (2, 0, 1))[None].copy())
                logits = seg(x)["out"][0, 0].numpy()
                if not np.isfinite(logits).all():
                    raise ModelUnavailable("Research segmentation returned non-finite values.")
                masks.append((logits > 0).astype(np.uint8))
    if not np.isfinite(predictions).all():
        raise ModelUnavailable("Research model returned non-finite values.")
    overlays, contours, area_curve = [], [], []
    for i, (frame, mask) in enumerate(zip(sampled, masks)):
        h, w = frame.shape[:2]
        expanded = cv2.resize(mask, (w, h), interpolation=cv2.INTER_NEAREST).astype(bool)
        rgb = frame.copy()
        rgb[expanded] = (rgb[expanded] * .62 + np.array([219, 191, 135]) * .38).astype(np.uint8)
        buffer = io.BytesIO()
        Image.fromarray(rgb).save(buffer, "JPEG", quality=78)
        found, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        contour = max(found, key=cv2.contourArea) if found else np.empty((0, 1, 2))
        points = [{"x": round(float(p[0][0]/112), 5), "y": round(float(p[0][1]/112), 5)} for p in contour[::max(1,len(contour)//64)]]
        index = sample_indices(media["frame_count"], len(sampled))[i]
        contours.append({"frame": index, "kind": "contour", "points": points})
        overlays.append({"index": index, "src": "data:image/jpeg;base64,"+base64.b64encode(buffer.getvalue()).decode()})
        area_curve.append(int(mask.sum()))
    plausible = all(0 <= p <= 100 for p in predictions)
    return {"status": "research_only", "model": "EchoNet-Dynamic v1.0.0 (not LIFES)", "clinical_use": False,
            "input_sha256": hashlib.sha256(data).hexdigest(), "model_sha256": EXPECTED.copy(),
            "ef_model_output_pct": float(np.mean(predictions)) if plausible else None, "clip_outputs": predictions,
            "output_plausible": plausible, "normalization": {"method":"per-upload sampled RGB mean/std","mean":mean.tolist(),"std":std.tolist()},
            "sampled_lv_area_px112": area_curve, "frames":overlays, "contours":contours,
            "source":"https://github.com/echonet/dynamic/releases/tag/v1.0.0",
            "warnings":["Experimental research output; not a clinical LVEF measurement or HF diagnosis.",
                        "No prospective or external validation of this adapter on supplied patient videos.",
                        "View and cropping declared by user; no automatic domain or view classifier.",
                        "Per-upload normalization differs from a fixed training-cohort normalization; original reported accuracy does not transfer.",
                        "Area curve describes 112x112 segmentation pixels, not ventricular volume.", "Verify mask anatomy manually: stable or numerically plausible outputs can still segment the wrong structure, especially in abnormal or annotated teaching images."]}
