"""Bounded, pseudonymous case metadata accepted at the API boundary."""
import base64
import io
import json
import math
from copy import deepcopy
from typing import Literal

from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel, ConfigDict, Field, field_validator

View = Literal["PLAX", "A4C", "A2C"]
Platform = Literal["high-end", "low-end", "unknown", "dedicated-echo"]


def bounded_number(value, label, minimum=0, maximum=1e15, integer=False, nullable=False):
    if nullable and value is None:
        return
    types = (int,) if integer else (int, float)
    if type(value) not in types or not minimum <= value <= maximum or not math.isfinite(value):
        raise ValueError(f"{label} must be a bounded finite {'integer' if integer else 'number'}")


def bounded_text(value, label, maximum=2000):
    if not isinstance(value, str) or len(value) > maximum:
        raise ValueError(f"{label} must be bounded text")


def text_entries(value, label):
    if not isinstance(value, list) or len(value) > 30:
        raise ValueError(f"{label} must be a bounded text list")
    for item in value:
        bounded_text(item, label)


def validate_analysis_details(value):
    media = value.get('media', {})
    for key in ('width', 'height', 'frame_count', 'sampled_frames'):
        if key in media:
            bounded_number(media[key], f'media.{key}', 1, 16_000_000 if key in ('width', 'height') else 10000, integer=True)
    if media.get('width', 1) * media.get('height', 1) > 16_000_000:
        raise ValueError('Source dimensions exceed the decoder limit of 16 megapixels')
    for key in ('fps', 'duration_seconds'):
        if key in media:
            bounded_number(media[key], f'media.{key}', 0, 100000, nullable=True)
    for key in ('kind', 'sha256'):
        if key in media:
            bounded_text(media[key], f'media.{key}', 100)
    quality = value.get('quality', {})
    for key in ('brightness', 'contrast', 'sharpness', 'dynamic_range', 'frame_variation'):
        if key in quality:
            bounded_number(quality[key], f'quality.{key}', nullable=key == 'frame_variation')
    for key in ('status', 'scope'):
        if key in quality:
            bounded_text(quality[key], f'quality.{key}')
    if 'reasons' in quality:
        text_entries(quality['reasons'], 'quality.reasons')
    inference = value.get('inference', {})
    for key in ('status', 'model', 'reason'):
        if key in inference:
            bounded_text(inference[key], f'inference.{key}')
    if 'warnings' in inference:
        text_entries(inference['warnings'], 'inference.warnings')
    if 'clinical_use' in inference and inference['clinical_use'] is not False:
        raise ValueError('Saved model results cannot claim clinical use')
    if 'input_sha256' in inference:
        digest = inference['input_sha256']
        if not isinstance(digest, str) or len(digest) != 64 or any(c not in '0123456789abcdef' for c in digest):
            raise ValueError('inference.input_sha256 must be a lowercase SHA-256 digest')
    if 'ef_model_output_pct' in inference:
        bounded_number(inference['ef_model_output_pct'], 'inference.ef_model_output_pct', 0, 100, nullable=True)
    measurements = value.get('measurements', {})
    if 'selected_frame' in measurements:
        bounded_number(measurements['selected_frame'], 'measurements.selected_frame', 0, 10000, integer=True)
    if 'preview_kind' in measurements and measurements['preview_kind'] not in ('original_frame', 'research_model_overlay', 'image_preview'):
        raise ValueError('Unsupported measurements.preview_kind')
    items = measurements.get('items', [])
    if not isinstance(items, list) or len(items) > 100:
        raise ValueError('measurements.items must be a bounded list')
    for item in items:
        if not isinstance(item, dict):
            raise ValueError('Each measurement must be an object')
        if 'kind' in item and item['kind'] not in ('contour', 'caliper'):
            raise ValueError('Unsupported measurement kind')
        if 'frame' in item:
            bounded_number(item['frame'], 'measurement.frame', 0, 10000, integer=True)
        for key in ('length_px', 'area_px2', 'length_mm', 'area_mm2', 'mm_per_pixel'):
            if key in item:
                bounded_number(item[key], f'measurement.{key}', nullable=True)
    if 'source' in value:
        bounded_text(value['source'], 'source')


def clean_analysis(value):
    allowed = {"media", "quality", "thumbnail", "warnings", "inference", "measurements", "source"}
    if not set(value).issubset(allowed):
        raise ValueError("Analysis contains unsupported fields")
    if len(json.dumps(value, allow_nan=False)) > 300_000:
        raise ValueError("Analysis is too large")
    for key in ("media", "quality", "inference", "measurements"):
        if key in value and not isinstance(value[key], dict):
            raise ValueError(f"{key} must be an object")
    validate_analysis_details(value)
    if "warnings" in value and (not isinstance(value["warnings"], list) or len(value["warnings"]) > 30
                                 or any(not isinstance(x, str) or len(x) > 2000 for x in value["warnings"])):
        raise ValueError("Warnings must be bounded text entries")
    thumbnail = value.get("thumbnail")
    if 'thumbnail' in value:
        if not isinstance(thumbnail, str) or not thumbnail.startswith("data:image/jpeg;base64,"):
            raise ValueError("Only sanitized JPEG thumbnails can be saved")
        try:
            content = base64.b64decode(thumbnail.split(",", 1)[1], validate=True)
            image = Image.open(io.BytesIO(content))
            if image.width > 1024 or image.height > 1024:
                raise ValueError("Thumbnail dimensions exceed 1024 pixels")
            image.load()
            image = image.convert("RGB")
            image.thumbnail((480, 480))
            output = io.BytesIO()
            image.save(output, "JPEG", quality=75)
            value["thumbnail"] = "data:image/jpeg;base64," + base64.b64encode(output.getvalue()).decode()
        except (UnidentifiedImageError, OSError, ValueError) as exc:
            raise ValueError("Invalid JPEG thumbnail") from exc
    return value


def clean_annotations(value):
    if len(json.dumps(value, allow_nan=False)) > 30_000:
        raise ValueError("Annotations are too large")
    for item in value:
        if not set(item).issubset({"kind", "points", "frame", "mm", "origin"}) or item.get("kind") not in ("contour", "caliper", "scale"):
            raise ValueError("Unsupported annotation kind or fields")
        if item.get('origin','manual') not in ('manual','research_model_copy'):
            raise ValueError('Unsupported annotation origin')
        points = item.get("points")
        if not isinstance(points, list) or not 2 <= len(points) <= 256:
            raise ValueError("An annotation needs 2-256 points")
        if item["kind"] == "contour" and len(points) < 3:
            raise ValueError("A contour needs at least 3 points")
        if item["kind"] in ("scale", "caliper") and len(points) != 2:
            raise ValueError("A scale or caliper needs exactly 2 points")
        for point in points:
            if not isinstance(point, dict) or set(point) != {"x", "y"}:
                raise ValueError("Each point needs x and y")
            if any(type(v) not in (int, float) or not math.isfinite(v) or not 0 <= v <= 1 for v in point.values()):
                raise ValueError("Point coordinates must be finite and normalized 0-1")
        if type(item.get("frame")) is not int or not 0 <= item["frame"] <= 10_000:
            raise ValueError("Invalid annotation frame")
        if "mm" in item and (type(item["mm"]) not in (int, float) or not 0 < item["mm"] <= 1000):
            raise ValueError("Reference length must be 0-1000 mm")
        if item['kind'] == 'scale' and ('mm' not in item or points[0] == points[1]):
            raise ValueError('Calibration needs a reference length and two distinct points')
    return value


def prepare_case(payload):
    """Validate the merged record and replace client-calculated geometry."""
    from .geometry import measurement_items
    payload = deepcopy(payload)
    analysis, annotations = payload['analysis'], payload['annotations']
    media = analysis.get('media', {})
    inference_digest = analysis.get('inference', {}).get('input_sha256')
    if inference_digest and media.get('sha256') and inference_digest != media['sha256']:
        raise ValueError('Saved inference belongs to a different source upload')
    measurements = analysis.get('measurements', {})
    frames = [a['frame'] for a in annotations]
    if 'selected_frame' in measurements:
        frames.append(measurements['selected_frame'])
    frames.extend(item['frame'] for item in measurements.get('items', []) if 'frame' in item)
    if 'frame_count' in media and any(frame >= media['frame_count'] for frame in frames):
        raise ValueError('Annotation or selected frame is outside the source media')
    if annotations and not all(key in media for key in ('width', 'height', 'frame_count')):
        raise ValueError('Annotations require source dimensions and frame count')
    for annotation in annotations:
        if annotation['kind'] == 'scale':
            a, b = annotation['points']
            span = math.hypot((a['x'] - b['x']) * media['width'], (a['y'] - b['y']) * media['height'])
            if span < 1e-6:
                raise ValueError('Calibration span is too small to measure reliably')
    if annotations or 'measurements' in analysis:
        measurements['items'] = measurement_items(annotations, media.get('width', 1), media.get('height', 1))
        analysis['measurements'] = measurements
    return payload


class CaseCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(default="Pemeriksaan tanpa nama", min_length=1, max_length=100)
    view: View = "PLAX"
    platform: Platform = "unknown"
    analysis: dict = Field(default_factory=dict)
    annotations: list[dict] = Field(default_factory=list, max_length=100)
    notes: str = Field(default="", max_length=2000)
    reviewed: bool = False

    @field_validator("analysis")
    @classmethod
    def validate_analysis(cls, value):
        return clean_analysis(value)

    @field_validator("annotations")
    @classmethod
    def validate_annotations(cls, value):
        return clean_annotations(value)


class CaseUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str | None = Field(default=None, min_length=1, max_length=100)
    view: View | None = None
    platform: Platform | None = None
    analysis: dict | None = None
    annotations: list[dict] | None = Field(default=None, max_length=100)
    notes: str | None = Field(default=None, max_length=2000)
    reviewed: bool | None = None

    @field_validator("analysis")
    @classmethod
    def validate_analysis(cls, value):
        return clean_analysis(value) if value is not None else value

    @field_validator("annotations")
    @classmethod
    def validate_annotations(cls, value):
        return clean_annotations(value) if value is not None else value
