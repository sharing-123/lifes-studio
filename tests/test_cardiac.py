import uuid

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from server import cardiac, simpson
from server.api import create_app


def phantom(half_width: int, length: int) -> np.ndarray:
    mask = np.zeros((256, 256), np.uint8)
    cv2.ellipse(mask, (128, 120), (half_width, length // 2), 0, 0, 360, 1, -1)
    mask[120 + int(length * 0.40):, :] = 0
    atrium = np.zeros_like(mask)
    cv2.ellipse(atrium, (128, 120 + int(length * 0.40) + 18), (half_width // 2, 18), 0, 0, 360, 1, -1)
    mask[(atrium == 1) & (mask == 0)] = 3
    return mask


def test_disks_follow_the_cavity_and_ef_is_scale_free():
    large, small = simpson.disks(phantom(50, 160)), simpson.disks(phantom(34, 140))
    assert large["length"] > small["length"]
    ef = simpson.ejection_fraction(large, small)
    assert 40 < ef < 75
    doubled = simpson.ejection_fraction(simpson.rescale(large, 2.0), simpson.rescale(small, 2.0))
    assert doubled == pytest.approx(ef)


def test_empty_mask_has_no_axis():
    assert simpson.disks(np.zeros((256, 256), np.uint8)) is None


def test_screening_categories_are_conservative():
    assert cardiac.screening(35, True)["category"] == "reduced"
    assert cardiac.screening(45, True)["category"] == "mildly_reduced"
    assert cardiac.screening(60, True)["category"] == "preserved"
    assert cardiac.screening(35, False)["category"] == "indeterminate"
    assert cardiac.screening(None, True)["category"] == "indeterminate"


@pytest.fixture()
def client(tmp_path):
    with TestClient(create_app(f"sqlite:///{tmp_path / 'c.db'}")) as test_client:
        yield test_client


def post(client, **form):
    return client.post("/api/research/cardiac", headers={"X-Workspace": str(uuid.uuid4())},
                       files={"file": ("a.avi", b"RIFF0000AVI broken", "video/x-msvideo")}, data=form)


def test_research_needs_confirmation(client):
    response = post(client, view="A4C", platform="dedicated-echo")
    assert response.status_code == 422 and "de-identified" in response.json()["detail"]


def test_plax_is_outside_domain(client):
    response = post(client, view="PLAX", platform="dedicated-echo", research_ack="true")
    assert response.status_code == 422


def test_missing_weights_report_unavailable(client, monkeypatch, tmp_path):
    monkeypatch.setattr(cardiac, "MODEL_DIR", tmp_path)
    cardiac._CACHE.clear()
    assert client.get("/api/research/model-card").status_code == 503
    assert post(client, view="A4C", research_ack="true").status_code == 503
    assert client.get("/api/health").json()["cardiac_model"]["available"] is False


def test_unknown_demo_is_404(client):
    response = client.get("/api/demo/../../server/api.py", headers={"X-Workspace": str(uuid.uuid4())})
    assert response.status_code in (404, 200) and b"create_app" not in response.content
    assert client.get("/api/demo/nope", headers={"X-Workspace": str(uuid.uuid4())}).status_code == 404


def test_reference_scale_mapping():
    assert simpson.to_reference(None, [0.96, -6.3]) is None
    assert simpson.to_reference(60.0, [0.96, -6.3]) == pytest.approx(51.3)
