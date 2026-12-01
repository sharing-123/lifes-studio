from types import SimpleNamespace

import cv2
import numpy as np
import pytest

from server.imaging import InvalidMedia, _bounded_rgb, decode_media, sample_indices
from server.motion import optical_motion, preview_frames


class Capture:
    def __init__(self, total=96, width=96, height=96, fps=24):
        self.values = {cv2.CAP_PROP_FRAME_COUNT: total, cv2.CAP_PROP_FRAME_WIDTH: width,
                       cv2.CAP_PROP_FRAME_HEIGHT: height, cv2.CAP_PROP_FPS: fps}
        self.index = 0
        self.released = False

    def isOpened(self):
        return True

    def get(self, key):
        return self.values[key]

    def set(self, key, value):
        self.index = value

    def read(self):
        return True, np.full((96, 96, 3), self.index, dtype=np.uint8)

    def release(self):
        self.released = True


def test_source_indices_match_decoded_pixels_previews_and_flow(monkeypatch):
    capture = Capture()
    monkeypatch.setattr(cv2, 'VideoCapture', lambda _: capture)
    frames, media = decode_media(b'RIFF0000AVI mock', count=16)
    expected = sample_indices(96, 16)
    assert [int(frame[0, 0, 0]) for frame in frames] == expected
    assert [frame['index'] for frame in preview_frames(frames, media['frame_count'])] == expected
    motion = optical_motion(frames, 96)
    assert (motion['from_frame'], motion['to_frame']) == (expected[7], expected[8])
    assert capture.released


@pytest.mark.parametrize('metadata', [dict(total=float('nan')), dict(width=0), dict(height=float('inf'))])
def test_invalid_video_metadata_is_rejected_and_capture_released(monkeypatch, metadata):
    capture = Capture(**metadata)
    monkeypatch.setattr(cv2, 'VideoCapture', lambda _: capture)
    with pytest.raises(InvalidMedia):
        decode_media(b'RIFF0000AVI mock')
    assert capture.released


@pytest.mark.parametrize('fps', [float('nan'), float('inf'), -1])
def test_unknown_video_timing_serializes_without_nonfinite_values(monkeypatch, fps):
    monkeypatch.setattr(cv2, 'VideoCapture', lambda _: Capture(fps=fps))
    _, media = decode_media(b'RIFF0000AVI mock')
    assert media['fps'] is None and media['duration_seconds'] is None


def test_extreme_aspect_ratio_remains_decodable():
    frame = _bounded_rgb(np.zeros((1, 2000, 3), dtype=np.uint8))
    assert frame.shape == (1, 640, 3)


@pytest.mark.parametrize('metadata', [dict(NumberOfFrames=0), dict(Rows=0),
                                    dict(Rows=1024, Columns=1024, NumberOfFrames=64, BitsAllocated=32)])
def test_dicom_allocation_is_bounded_before_pixel_decode(monkeypatch, metadata):
    import pydicom

    class NoPixelDecode(SimpleNamespace):
        @property
        def pixel_array(self):
            pytest.fail('Oversized or invalid DICOM must be rejected before pixel decoding')

    values = dict(Rows=96, Columns=96, NumberOfFrames=4, SamplesPerPixel=1, BitsAllocated=16)
    values.update(metadata)
    monkeypatch.setattr(pydicom, 'dcmread', lambda _: NoPixelDecode(**values))
    with pytest.raises(InvalidMedia, match='DICOM terlalu besar'):
        decode_media(b'\0' * 128 + b'DICMmock')


def test_optional_runtime_failure_is_model_unavailable(monkeypatch):
    from server import echonet
    from server.model import ModelUnavailable

    def broken_runtime():
        raise RuntimeError('incompatible optional torch/torchvision installation')

    echonet.models.cache_clear()
    monkeypatch.setattr(echonet, '_build_models', broken_runtime)
    with pytest.raises(ModelUnavailable, match='runtime could not load'):
        echonet.models()
    echonet.models.cache_clear()


def test_nonfinite_segmentation_is_not_silently_presented_as_empty_mask(monkeypatch):
    torch = pytest.importorskip('torch')
    from server import echonet
    from server.model import ModelUnavailable
    from server.sample import synthetic_cine

    ef = lambda _: torch.tensor([50.0])
    seg = lambda _: {'out': torch.full((1, 1, 112, 112), float('nan'))}
    monkeypatch.setattr(echonet, 'models', lambda: (ef, seg))
    with pytest.raises(ModelUnavailable, match='non-finite'):
        echonet.research_analysis(synthetic_cine(), 'phantom.avi', 'A4C', 'dedicated-echo', True)
