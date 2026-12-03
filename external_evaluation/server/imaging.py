"""Bounded local media decoding and technical QC; never a cardiac diagnosis."""
from __future__ import annotations

import base64
import io
import hashlib
import os
import tempfile
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError

MAX_BYTES = 25 * 1024 * 1024
MAX_PIXELS = 16_000_000
MAX_FRAMES = 10_000
Image.MAX_IMAGE_PIXELS = MAX_PIXELS


class InvalidMedia(ValueError):
    """A user-recoverable decoding or safety boundary failure."""


def sample_indices(total: int, count: int) -> list[int]:
    """Exact source indices used by decoding, previews, vectors, and masks."""
    return np.linspace(0, total - 1, min(count, total)).astype(int).tolist()


def _bounded_rgb(frame: np.ndarray) -> np.ndarray:
    if frame.ndim not in (2, 3) or min(frame.shape[:2]) < 1 or frame.shape[0] * frame.shape[1] > MAX_PIXELS:
        raise InvalidMedia("Dimensi gambar melampaui batas 16 megapiksel.")
    if frame.dtype != np.uint8:
        finite = np.isfinite(frame)
        if not finite.all():
            raise InvalidMedia("Data piksel mengandung nilai tidak valid.")
        low, high = float(frame.min()), float(frame.max())
        frame = ((frame.astype(np.float32) - low) * 255 / max(high - low, 1)).astype(np.uint8)
    if frame.ndim == 2:
        frame = cv2.cvtColor(frame, cv2.COLOR_GRAY2RGB)
    elif frame.shape[2] == 4:
        frame = frame[:, :, :3]
    elif frame.shape[2] != 3:
        raise InvalidMedia("Jumlah kanal piksel tidak didukung.")
    h, w = frame.shape[:2]
    if max(h, w) > 640:
        frame = cv2.resize(frame, (max(1, round(w * 640 / max(h, w))), max(1, round(h * 640 / max(h, w)))))
    return np.ascontiguousarray(frame)


def _image(data: bytes) -> tuple[list[np.ndarray], dict]:
    try:
        with Image.open(io.BytesIO(data)) as image:
            if image.format not in ("PNG", "JPEG"):
                raise InvalidMedia("Gunakan PNG atau JPEG untuk gambar diam.")
            if image.width * image.height > MAX_PIXELS:
                raise InvalidMedia("Dimensi gambar melampaui batas 16 megapiksel.")
            image.load()
            oriented = ImageOps.exif_transpose(image).convert("RGB")
            width, height = oriented.size
            frame = _bounded_rgb(np.asarray(oriented))
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError, Image.DecompressionBombWarning) as exc:
        raise InvalidMedia("Gambar rusak atau tidak dapat didekode. Ekspor ulang sebagai PNG/JPEG.") from exc
    return [frame], dict(kind="image", width=width, height=height, frame_count=1,
                         sampled_frames=1, fps=None, duration_seconds=None)


def _video(data: bytes, count: int) -> tuple[list[np.ndarray], dict]:
    suffix = ".avi" if data[:4] == b"RIFF" else ".mp4"
    name = None
    try:
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as handle:
            handle.write(data)
            name = handle.name
        cap = cv2.VideoCapture(name)
        try:
            if not cap.isOpened():
                raise InvalidMedia("Video tidak dapat didekode. Ekspor ulang sebagai MP4 H.264 atau AVI MJPEG.")
            dimensions = [cap.get(key) for key in (cv2.CAP_PROP_FRAME_COUNT, cv2.CAP_PROP_FRAME_WIDTH, cv2.CAP_PROP_FRAME_HEIGHT)]
            if not all(np.isfinite(value) and value >= 1 for value in dimensions):
                raise InvalidMedia("Metadata dimensi atau jumlah frame video tidak valid.")
            total, width, height = map(int, dimensions)
            fps = float(cap.get(cv2.CAP_PROP_FPS))
            if not 1 <= total <= MAX_FRAMES or width * height > MAX_PIXELS:
                raise InvalidMedia("Video harus memiliki 1–10.000 frame dan maksimal 16 megapiksel per frame.")
            duration = total / fps if np.isfinite(fps) and fps > 0 else None
            if duration is not None and duration > 120:
                raise InvalidMedia("Video terlalu panjang. Pilih cine-loop maksimal 120 detik.")
            frames = []
            for index in sample_indices(total, count):
                cap.set(cv2.CAP_PROP_POS_FRAMES, int(index))
                success, bgr = cap.read()
                if not success:
                    raise InvalidMedia("Sebagian frame video rusak. Ekspor ulang cine-loop.")
                frames.append(_bounded_rgb(cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)))
            return frames, dict(kind="video", width=width, height=height, frame_count=total,
                                sampled_frames=len(frames), fps=round(fps, 3) if np.isfinite(fps) and fps > 0 else None,
                                duration_seconds=round(duration, 3) if duration is not None else None)
        finally:
            cap.release()
    finally:
        if name and os.path.exists(name):
            os.unlink(name)


def _dicom(data: bytes, count: int) -> tuple[list[np.ndarray], dict]:
    try:
        import pydicom
        ds = pydicom.dcmread(io.BytesIO(data))
        width, height = int(ds.Columns), int(ds.Rows)
        total = int(getattr(ds, "NumberOfFrames", 1))
        # Bound the decoded allocation, including multi-frame decompression.
        channels = int(getattr(ds, "SamplesPerPixel", 1))
        bits = int(ds.BitsAllocated)
        if (min(width, height, total) < 1 or channels not in (1, 3) or bits not in (8, 16, 32, 64)
                or width * height > MAX_PIXELS or total > MAX_FRAMES
                or width * height * total * channels * (bits // 8) > 128_000_000):
            raise InvalidMedia("DICOM terlalu besar setelah dekode. Ekspor cine-loop terpilih sebagai MP4.")
        pixels = ds.pixel_array
        if total == 1:
            pixels = pixels[None, ...]
        frames = [_bounded_rgb(pixels[i]) for i in sample_indices(total, count)]
        if str(getattr(ds, "PhotometricInterpretation", "")) == "MONOCHROME1":
            frames = [255 - frame for frame in frames]
        frame_time = float(getattr(ds, "FrameTime", 0))
        fps = 1000 / frame_time if frame_time > 0 else None
        return frames, dict(kind="dicom", width=width, height=height, frame_count=total,
                            sampled_frames=len(frames), fps=round(fps, 3) if fps else None,
                            duration_seconds=round(total / fps, 3) if fps else None)
    except InvalidMedia:
        raise
    except ImportError as exc:
        raise InvalidMedia("Dukungan DICOM belum terpasang pada server ini. Gunakan PNG/MP4.") from exc
    except Exception as exc:
        raise InvalidMedia("DICOM tidak dapat didekode; transfer syntax mungkin memerlukan codec tambahan. Ekspor sebagai PNG/MP4.") from exc


def pixel_spacing(data: bytes) -> float | None:
    """Millimetres per source pixel declared by a DICOM file (square pixels only), else None."""
    if not (len(data) > 132 and data[128:132] == b"DICM"):
        return None
    try:
        import pydicom
        ds = pydicom.dcmread(io.BytesIO(data), stop_before_pixels=True)
        for region in getattr(ds, "SequenceOfUltrasoundRegions", []) or []:
            if int(getattr(region, "PhysicalUnitsXDirection", 0)) == 3 and int(getattr(region, "PhysicalUnitsYDirection", 0)) == 3:
                x, y = abs(float(region.PhysicalDeltaX)) * 10, abs(float(region.PhysicalDeltaY)) * 10  # cm -> mm
                break
        else:
            y, x = (float(v) for v in ds.PixelSpacing)
        return (x + y) / 2 if 0.02 <= x <= 5 and abs(x - y) <= 0.02 * x else None
    except Exception:  # calibration is optional; an unreadable tag only leaves sizes in pixels
        return None


def decode_media(data: bytes, filename: str = "", count: int = 16) -> tuple[list[np.ndarray], dict]:
    """Identify bytes, not filename; bound all allocations and sampled frame count."""
    if not data or len(data) > MAX_BYTES:
        raise InvalidMedia("Berkas kosong atau melebihi batas 25 MB.")
    if not 1 <= count <= 64:
        raise ValueError("Sample count must be 1–64.")
    if data.startswith((b"\x89PNG\r\n\x1a\n", b"\xff\xd8\xff")):
        return _image(data)
    if (data[:4] == b"RIFF" and data[8:12] == b"AVI ") or data[4:8] == b"ftyp":
        return _video(data, count)
    if len(data) > 132 and data[128:132] == b"DICM":
        return _dicom(data, count)
    raise InvalidMedia("Format tidak dikenali. Gunakan PNG, JPEG, MP4, AVI, atau DICOM dengan preamble standar.")


def technical_quality(frames: list[np.ndarray], media: dict) -> dict:
    # Technical metrics include the full frame. They do not establish a cardiac view.
    gray = [cv2.cvtColor(f, cv2.COLOR_RGB2GRAY) for f in frames]
    brightness = float(np.median([np.mean(g) for g in gray]))
    contrast = float(np.median([np.std(g) for g in gray]))
    sharpness = float(np.median([cv2.Laplacian(g, cv2.CV_64F).var() for g in gray]))
    dynamic = float(np.median([np.percentile(g, 99) - np.percentile(g, 1) for g in gray]))
    variation = float(np.mean([np.mean(cv2.absdiff(a, b)) for a, b in zip(gray[:-1], gray[1:])])) if len(gray) > 1 else None
    reasons, reject = [], False
    if min(media["width"], media["height"]) < 64:
        reasons.append("Resolusi terlalu kecil untuk telaah citra.")
        reject = True
    if contrast < 2 or dynamic < 8:
        reasons.append("Frame hampir seragam; informasi citra tidak mencukupi.")
        reject = True
    if brightness < 12:
        reasons.append("Frame sangat gelap. Tinjau gain dan acoustic window.")
    if brightness > 242:
        reasons.append("Frame sangat terang. Tinjau gain dan saturasi.")
    if sharpness < 8:
        reasons.append("Detail tepi rendah; periksa fokus, kompresi, dan kualitas ekspor.")
    if media["frame_count"] == 1:
        reasons.append("Gambar diam: dinamika jantung dan fungsi sistolik tidak dapat dinilai otomatis.")
    elif variation is not None and variation < 0.5:
        reasons.append("Perubahan antar-frame sangat kecil; periksa apakah cine-loop membeku.")
    duration = media.get("duration_seconds")
    if duration is not None and duration < 2:
        reasons.append("Cine-loop singkat; akuisisi beberapa siklus jantung untuk penilaian dokter.")
    return dict(status="reject" if reject else "needs_review" if reasons else "technically_usable",
                brightness=round(brightness, 2), contrast=round(contrast, 2), sharpness=round(sharpness, 2),
                dynamic_range=round(dynamic, 2), frame_variation=round(variation, 3) if variation is not None else None,
                reasons=reasons, scope="technical_only_not_anatomy_or_diagnostic_quality")


def analyze_media(data: bytes, filename: str = "", view: str = "PLAX", platform: str = "unknown") -> dict:
    from .motion import optical_motion, preview_frames
    frames, media = decode_media(data, filename)
    media['sha256'] = hashlib.sha256(data).hexdigest()
    quality = technical_quality(frames, media)
    preview = Image.fromarray(frames[len(frames) // 2])
    preview.thumbnail((480, 360))
    buffer = io.BytesIO()
    preview.save(buffer, format="JPEG", quality=80)
    return dict(media=media, quality=quality, frames=preview_frames(frames, media["frame_count"]), motion=optical_motion(frames, media["frame_count"]),
                thumbnail="data:image/jpeg;base64," + base64.b64encode(buffer.getvalue()).decode("ascii"),
                warnings=["QC teknis tidak memastikan anatomi jantung atau ketepatan bidang pandang.",
                          "Metadata DICOM/EXIF tidak disimpan. Identitas yang tercetak di piksel tetap harus disamarkan sebelum unggah.",
                          "Tidak ada diagnosis gagal jantung atau estimasi LVEF dari pemeriksaan kualitas ini."],
                inference=dict(status="unavailable", reason="Inferensi memerlukan model terverifikasi; jalankan melalui endpoint inferensi terpisah."))
