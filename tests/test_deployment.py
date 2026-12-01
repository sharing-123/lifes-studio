from fastapi.testclient import TestClient
from server.api import create_app


def test_empty_frontend_mount_returns_404_without_breaking_api(tmp_path):
    empty = tmp_path / 'dist'
    empty.mkdir()
    with TestClient(create_app(f"sqlite:///{tmp_path / 'backend.sqlite'}", static_dir=empty)) as client:
        assert client.get('/').status_code == 404
        assert client.get('/unknown-screen').status_code == 404
        assert client.get('/api/health').status_code == 200
        assert client.get('/docs').status_code == 200
        assert client.get('/openapi.json').json()['info']['title'] == 'LIFES Studio Research API'
