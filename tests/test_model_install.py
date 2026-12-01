import hashlib
import importlib.util
import io
from pathlib import Path

import pytest

spec = importlib.util.spec_from_file_location('research_installer', Path(__file__).resolve().parents[1] / 'scripts/install_research_models.py')
installer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(installer)


def test_pinned_hashes_match_runtime():
    from server.echonet import EXPECTED
    assert installer.EXPECTED == EXPECTED


def test_verified_download_reuses_valid_local_file(tmp_path, monkeypatch):
    target = tmp_path / 'weights.pt'
    target.write_bytes(b'known-weights')
    expected = hashlib.sha256(target.read_bytes()).hexdigest()
    def forbidden(*args, **kwargs):
        raise AssertionError('A valid file must not be downloaded again')
    monkeypatch.setattr(installer, 'urlopen', forbidden)
    assert installer.download_verified('https://example.org/weights', target, expected) == expected


def test_bad_download_does_not_replace_local_file(tmp_path, monkeypatch):
    target = tmp_path / 'weights.pt'
    target.write_bytes(b'old-corrupt-file')
    expected = hashlib.sha256(b'correct-file').hexdigest()
    monkeypatch.setattr(installer, 'urlopen', lambda *args, **kwargs: io.BytesIO(b'bad-download'))
    with pytest.raises(ValueError, match='checksum mismatch'):
        installer.download_verified('https://example.org/weights', target, expected)
    assert target.read_bytes() == b'old-corrupt-file'
    assert not target.with_suffix('.partial').exists()


def test_corrupt_local_file_is_replaced_after_verification(tmp_path, monkeypatch):
    target = tmp_path / 'weights.pt'
    target.write_bytes(b'bad')
    payload = b'correct-file'
    expected = hashlib.sha256(payload).hexdigest()
    monkeypatch.setattr(installer, 'urlopen', lambda *args, **kwargs: io.BytesIO(payload))
    assert installer.download_verified('https://example.org/weights', target, expected) == expected
    assert target.read_bytes() == payload
    assert not target.with_suffix('.partial').exists()
