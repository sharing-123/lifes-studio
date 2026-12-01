from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from server.api import create_app


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(f"sqlite:///{tmp_path / 'integrity.sqlite'}", static_dir=tmp_path / 'empty')) as client:
        client.headers['X-Workspace'] = str(uuid4())
        yield client


@pytest.mark.parametrize('analysis', [
    {'measurements': {'selected_frame': 'one'}},
    {'measurements': {'items': 'not a list'}},
    {'measurements': {'items': [None]}},
    {'measurements': {'items': [{'length_px': 'invalid'}]}},
    {'measurements': {'items': [{'area_px2': -1}]}},
    {'quality': {'reasons': 'not a list'}},
    {'inference': {'warnings': {'warning': 'not a list'}}},
    {'inference': {'clinical_use': True}},
    {'thumbnail': []},
    {'media': {'width': 0}},
    {'media': {'frame_count': True}},
    {'media': {'width': 10 ** 400}},
    {'media': {'frame_count': 2}, 'measurements': {'selected_frame': 2}},
])
def test_malformed_saved_analysis_rejected(client, analysis):
    response = client.post('/api/cases', json={'analysis': analysis})
    assert response.status_code == 422, response.text
    assert client.get('/api/cases').json()['total'] == 0


def test_patch_validates_merged_record_and_preserves_original(client):
    annotation = {'kind': 'caliper', 'frame': 9, 'points': [{'x': 0, 'y': 0}, {'x': 1, 'y': 1}]}
    body = {'analysis': {'media': {'width': 100, 'height': 100, 'frame_count': 10}}, 'annotations': [annotation]}
    response = client.post('/api/cases', json=body)
    assert response.status_code == 201, response.text
    cid = response.json()['id']
    changed = {'analysis': {'media': {'width': 100, 'height': 100, 'frame_count': 2}}}
    assert client.patch(f'/api/cases/{cid}', json=changed).status_code == 422
    assert client.get(f'/api/cases/{cid}').json()['analysis']['media']['frame_count'] == 10
    assert client.get(f'/api/cases/{cid}/export.pdf').status_code == 200


def test_zero_length_calibration_rejected(client):
    scale = {'kind': 'scale', 'frame': 0, 'mm': 10, 'points': [{'x': .5, 'y': .5}, {'x': .5, 'y': .5}]}
    assert client.post('/api/cases', json={'annotations': [scale]}).status_code == 422


def test_nearly_coincident_calibration_cannot_overflow_geometry(client):
    scale = {'kind': 'scale', 'frame': 0, 'mm': 1000, 'points': [{'x': 0, 'y': 0}, {'x': 1e-310, 'y': 0}]}
    body = {'analysis': {'media': {'width': 100, 'height': 100, 'frame_count': 1}}, 'annotations': [scale]}
    assert client.post('/api/cases', json=body).status_code == 422


def test_saved_source_dimensions_match_decoder_bound(client):
    body = {'analysis': {'media': {'width': 12000, 'height': 100, 'frame_count': 1}}}
    assert client.post('/api/cases', json=body).status_code == 201
    body['analysis']['media']['height'] = 2000
    assert client.post('/api/cases', json=body).status_code == 422


def test_case_dates_are_explicit_utc_and_roundtrip(client):
    saved = client.post('/api/cases', json={'title': 'UTC regression'}).json()
    reopened = client.get(f"/api/cases/{saved['id']}").json()
    assert reopened['created_at'] == saved['created_at']
    assert reopened['created_at'].endswith(('Z', '+00:00'))


def test_geometry_is_recomputed_and_calibration_stays_in_its_frame(client):
    points = [{'x': 0, 'y': 0}, {'x': .5, 'y': 0}]
    scale = {'kind': 'scale', 'frame': 0, 'mm': 10, 'points': points}
    caliper = {'kind': 'caliper', 'frame': 0, 'points': points, 'origin': 'research_model_copy'}
    body = {'analysis': {'media': {'width': 200, 'height': 100, 'frame_count': 2},
                         'measurements': {'selected_frame': 0, 'items': [{'length_mm': 999}]}},
            'annotations': [scale, caliper, {**caliper, 'frame': 1}]}
    response = client.post('/api/cases', json=body)
    assert response.status_code == 201, response.text
    saved = response.json()
    items = saved['analysis']['measurements']['items']
    assert items[0]['length_px'] == 100 and items[0]['length_mm'] == 10
    assert items[0]['origin'] == 'research_model_copy'
    assert items[1]['length_px'] == 100 and items[1]['length_mm'] is None
    patch = client.patch(f"/api/cases/{saved['id']}", json={'annotations': [caliper]})
    assert patch.status_code == 200, patch.text
    assert patch.json()['analysis']['measurements']['items'][0]['length_mm'] is None


def test_inference_source_must_match_saved_upload(client):
    body = {'analysis': {'media': {'sha256': 'a' * 64}, 'inference': {'input_sha256': 'b' * 64}}}
    assert client.post('/api/cases', json=body).status_code == 422
    body['analysis']['inference']['input_sha256'] = 'a' * 64
    saved = client.post('/api/cases', json=body)
    assert saved.status_code == 201, saved.text
    changed = {'analysis': {'media': {'sha256': 'a' * 64}, 'inference': {'input_sha256': 'c' * 64}}}
    assert client.patch(f"/api/cases/{saved.json()['id']}", json=changed).status_code == 422


@pytest.mark.parametrize('content_type', ['application/json', 'application/vnd.api+json', None])
@pytest.mark.parametrize('number', ['NaN', 'Infinity', '-Infinity', '1e999'])
def test_nonfinite_json_is_rejected_without_server_error(client, number, content_type):
    response = client.post('/api/cases', content='{"analysis":{"quality":{"contrast":' + number + '}}}',
                           headers={'Content-Type': content_type} if content_type else {})
    assert response.status_code == 422


def test_chunked_multipart_is_capped_before_endpoint_reads_upload(tmp_path, monkeypatch):
    import server.api as api
    monkeypatch.setattr(api, 'MAX_UPLOAD', 1024)

    async def must_not_reach_endpoint(file):
        pytest.fail('Oversized request reached endpoint after multipart parsing')

    monkeypatch.setattr(api, 'read_upload', must_not_reach_endpoint)
    with TestClient(create_app(f"sqlite:///{tmp_path / 'chunked.sqlite'}", static_dir=tmp_path / 'empty')) as client:
        client.headers['X-Workspace'] = str(uuid4())
        request = client.build_request('POST', '/api/analyze', files={'file': ('huge.avi', b'x' * 200000)})
        del request.headers['Content-Length']
        request.headers['Transfer-Encoding'] = 'chunked'
        assert client.send(request).status_code == 413
