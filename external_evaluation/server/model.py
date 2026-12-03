"""Opt-in research classifier. No weights, probabilities or diagnoses are fabricated."""
from __future__ import annotations

import hashlib
import json
import os
from functools import lru_cache
from pathlib import Path

import cv2
import numpy as np

from .imaging import InvalidMedia, decode_media, technical_quality


class ModelUnavailable(RuntimeError):
    """Inference cannot run until an explicit compatible model is installed."""


def _paths() -> tuple[Path, Path]:
    model = Path(os.environ.get("LIFES_MODEL_PATH", "models/lifes.onnx"))
    manifest = Path(os.environ.get("LIFES_MODEL_MANIFEST", "models/manifest.json"))
    return model, manifest


def validate_manifest(m: dict) -> dict:
    """A manifest documents the exact trained input contract, never guessed defaults."""
    required = {"name", "version", "sha256", "task", "classes", "frames", "height", "width",
                "mean", "std", "roi", "resize", "output", "supported_views", "supported_platforms",
                "license", "training_domain", "validation_status", "sampling", "fps_range",
                "duration_range_seconds", "decode_max_dimension"}
    if not isinstance(m, dict) or required - m.keys():
        raise ModelUnavailable("Manifest model tidak lengkap. Kontrak input, lisensi, dan validasi wajib dicantumkan.")
    if m["task"] not in ("binary_hf", "three_class_hf"):
        raise ModelUnavailable("Task model tidak didukung oleh adapter LIFES.")
    expected = {"non-HF", "HF"} if m["task"] == "binary_hf" else {"non-HF", "HFpEF", "HFrEF"}
    if (not isinstance(m["classes"], list) or not all(isinstance(x, str) for x in m["classes"])
            or set(m["classes"]) != expected or len(m["classes"]) != len(expected)):
        raise ModelUnavailable("Nama dan urutan kelas harus dinyatakan secara eksplisit.")
    if any(type(m[k]) is not int for k in ("frames", "height", "width")):
        raise ModelUnavailable("Dimensi input model harus berupa integer.")
    if not 2 <= m["frames"] <= 64 or not all(32 <= m[k] <= 512 for k in ("height", "width")):
        raise ModelUnavailable("Dimensi input di luar batas adapter.")
    if m["resize"] != "stretch" or m["output"] not in ("logits", "probabilities"):
        raise ModelUnavailable("Adapter ini memerlukan resize=stretch dan output logits/probabilities yang eksplisit.")
    if m["sampling"] != "uniform_entire_loop" or m["decode_max_dimension"] != 640:
        raise ModelUnavailable("Kontrak sampling harus uniform_entire_loop, dekode dimensi maksimum 640 piksel.")
    for key in ("fps_range", "duration_range_seconds"):
        try:
            limits = np.asarray(m[key], dtype=float)
        except (ValueError, TypeError) as exc:
            raise ModelUnavailable("Rentang temporal model tidak valid.") from exc
        if limits.shape != (2,) or not np.isfinite(limits).all() or not 0 < limits[0] <= limits[1] <= 1000:
            raise ModelUnavailable("Rentang temporal model harus positif dan berurutan.")
    for key in ("mean", "std"):
        try:
            values = np.asarray(m[key], dtype=np.float32)
        except (ValueError, TypeError) as exc:
            raise ModelUnavailable("Normalisasi model tidak valid.") from exc
        if values.shape != (3,) or not np.isfinite(values).all() or (key == "std" and (values <= 0).any()):
            raise ModelUnavailable("Normalisasi harus berisi tiga mean/std finite; std harus positif.")
    try:
        roi = np.asarray(m["roi"], dtype=float)
    except (ValueError, TypeError) as exc:
        raise ModelUnavailable("ROI model tidak valid.") from exc
    if roi.shape != (4,) or not np.isfinite(roi).all() or not (0 <= roi[0] < roi[2] <= 1 and 0 <= roi[1] < roi[3] <= 1):
        raise ModelUnavailable("ROI harus [left, top, right, bottom] ternormalisasi.")
    if not isinstance(m["sha256"], str) or len(m["sha256"]) != 64 or any(c not in "0123456789abcdef" for c in m["sha256"]):
        raise ModelUnavailable("Checksum SHA-256 model wajib valid.")
    for key in ("supported_views", "supported_platforms"):
        if not isinstance(m[key], list) or not m[key] or not all(isinstance(x, str) and x.strip() for x in m[key]):
            raise ModelUnavailable("Domain dukungan model harus disebutkan, tanpa wildcard.")
    for key in ("name", "version", "license", "training_domain", "validation_status"):
        if not isinstance(m[key], str) or not m[key].strip() or len(m[key]) > 1000:
            raise ModelUnavailable("Identitas dan bukti model tidak valid.")
    return m


@lru_cache(maxsize=2)
def _load(model_path: str, manifest_path: str, model_stamp: tuple, manifest_stamp: tuple):
    try:
        import onnxruntime as ort
        source = Path(manifest_path)
        if source.stat().st_size > 65_536:
            raise ModelUnavailable("Manifest terlalu besar.")
        manifest = validate_manifest(json.loads(source.read_text(encoding="utf-8")))
        digest = hashlib.sha256()
        with open(model_path, "rb") as stream:
            for block in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(block)
        if digest.hexdigest() != manifest["sha256"]:
            raise ModelUnavailable("Checksum bobot tidak cocok dengan manifest.")
        options = ort.SessionOptions()
        options.intra_op_num_threads = 2
        session = ort.InferenceSession(model_path, sess_options=options, providers=["CPUExecutionProvider"])
        inputs, outputs = session.get_inputs(), session.get_outputs()
        shape = [1, 3, manifest["frames"], manifest["height"], manifest["width"]]
        if len(inputs) != 1 or inputs[0].type != "tensor(float)" or inputs[0].shape != shape:
            raise ModelUnavailable("Input ONNX harus float32 statis [1,3,T,H,W] sesuai manifest.")
        if len(outputs) != 1 or outputs[0].shape != [1, len(manifest["classes"])]:
            raise ModelUnavailable("Output ONNX harus [1,jumlah_kelas].")
        return session, manifest
    except ModelUnavailable:
        raise
    except Exception as exc:
        raise ModelUnavailable("Model tidak dapat dimuat. Periksa format ONNX, runtime, dan manifest.") from exc


def _runtime():
    model, manifest = _paths()
    if not model.is_file() or not manifest.is_file():
        raise ModelUnavailable("Bobot LIFES dan manifest belum tersedia. Naskah tidak menyertakan bobot atau pipeline pelatihan.")
    return _load(str(model.resolve()), str(manifest.resolve()),
                 (model.stat().st_mtime_ns, model.stat().st_size),
                 (manifest.stat().st_mtime_ns, manifest.stat().st_size))


def health() -> dict:
    try:
        _, manifest = _runtime()
        return dict(available=True, status="research_only", name=manifest["name"], version=manifest["version"],
                    reason="Model terpasang untuk riset; bukan persetujuan klinis.", clinical_use=False,
                    validation_status=manifest["validation_status"], supported_views=manifest["supported_views"],
                    supported_platforms=manifest["supported_platforms"])
    except ModelUnavailable as exc:
        return dict(available=False, status="unavailable", reason=str(exc), clinical_use=False)


def run_inference(data: bytes, filename: str = "", view: str = "PLAX", platform: str = "unknown") -> dict:
    session, manifest = _runtime()
    if view not in manifest["supported_views"] or platform not in manifest["supported_platforms"]:
        raise InvalidMedia("Bidang pandang atau platform di luar domain model. Tidak ada prediksi yang dikeluarkan.")
    frames, media = decode_media(data, filename, manifest["frames"])
    quality = technical_quality(frames, media)
    if quality["status"] == "reject":
        raise InvalidMedia("Input ditolak oleh QC teknis. Perbaiki akuisisi sebelum inferensi.")
    if media["frame_count"] < manifest["frames"] or len(frames) != manifest["frames"]:
        raise InvalidMedia("Cine-loop tidak memiliki cukup frame untuk kontrak model. Gambar diam tidak didukung.")
    if media["fps"] is None:
        raise InvalidMedia("Frame rate cine-loop tidak tersedia.")
    if media["kind"] == "dicom":
        raise InvalidMedia("DICOM didukung untuk QC. Ekspor video dengan pipeline tervalidasi sebelum inferensi model ini.")
    if not manifest["fps_range"][0] <= media["fps"] <= manifest["fps_range"][1]:
        raise InvalidMedia("Frame rate berada di luar rentang akuisisi model.")
    duration = media["duration_seconds"]
    if duration is None or not manifest["duration_range_seconds"][0] <= duration <= manifest["duration_range_seconds"][1]:
        raise InvalidMedia("Durasi cine-loop berada di luar rentang akuisisi model.")
    left, top, right, bottom = manifest["roi"]
    resized = []
    for frame in frames:
        h, w = frame.shape[:2]
        crop = frame[int(top * h):int(bottom * h), int(left * w):int(right * w)]
        if min(crop.shape[:2]) < 1:
            raise InvalidMedia("ROI model kosong pada input ini.")
        resized.append(cv2.resize(crop, (manifest["width"], manifest["height"])))
    pixels = np.stack(resized).astype(np.float32) / 255.0
    pixels = (pixels - np.array(manifest["mean"], dtype=np.float32)) / np.array(manifest["std"], dtype=np.float32)
    tensor = np.transpose(pixels, (3, 0, 1, 2))[None]
    try:
        result = np.asarray(session.run(None, {session.get_inputs()[0].name: tensor})[0], dtype=float)
    except Exception as exc:
        raise ModelUnavailable("Inferensi gagal pada runtime model. Tidak ada keluaran klinis yang dibuat.") from exc
    if result.shape != (1, len(manifest["classes"])) or not np.isfinite(result).all():
        raise ModelUnavailable("Model mengeluarkan nilai tidak valid.")
    scores = result[0]
    if manifest["output"] == "logits":
        scores = np.exp(scores - np.max(scores))
        scores /= scores.sum()
    elif (scores < 0).any() or (scores > 1).any() or not np.isclose(scores.sum(), 1, atol=1e-3):
        raise ModelUnavailable("Probabilitas model tidak valid.")
    return dict(status="research_only", model=manifest["name"], version=manifest["version"],
                input_sha256=hashlib.sha256(data).hexdigest(),
                model_sha256=manifest["sha256"], scores=dict(zip(manifest["classes"], map(float, scores))),
                predicted_class=manifest["classes"][int(np.argmax(scores))], clinical_use=False,
                interpretation="Skor keluaran model riset; bukan risiko terkalibrasi atau diagnosis gagal jantung.",
                warnings=quality["reasons"] + ["Bidang pandang dinyatakan pengguna; belum diverifikasi oleh model pengenal anatomi."])
