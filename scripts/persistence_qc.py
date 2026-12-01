"""Verify a disposable local record survives app and database container restarts."""
import argparse
import json
from pathlib import Path
import subprocess
import time
from urllib.parse import urlparse
from uuid import uuid4

import httpx


def run(base, out):
    if urlparse(base).hostname not in ('127.0.0.1', 'localhost'):
        raise ValueError('Persistence restart QC is restricted to the local Docker deployment')
    containers = ['lifes-studio-db-1', 'lifes-studio-app-1']
    for container in containers:
        result = subprocess.run(['docker', 'inspect', '--format',
                                 '{{ index .Config.Labels "com.docker.compose.project" }}', container],
                                check=True, capture_output=True, text=True, timeout=15)
        if result.stdout.strip() != 'lifes-studio':
            raise ValueError('Refusing to restart a container outside the lifes-studio Compose project')
    headers = {'X-Workspace': str(uuid4())}
    points = [{'x': 0, 'y': 0}, {'x': .5, 'y': 0}]
    body = {'title': 'SYNTHETIC-PERSISTENCE-QC', 'notes': 'Disposable synthetic metadata, not a patient.',
            'analysis': {'media': {'width': 200, 'height': 100, 'frame_count': 2}},
            'annotations': [{'kind': 'scale', 'frame': 0, 'points': points, 'mm': 10},
                            {'kind': 'caliper', 'frame': 0, 'points': points}]}
    with httpx.Client(base_url=base, headers=headers, timeout=15) as client:
        saved = client.post('/api/cases', json=body)
        saved.raise_for_status()
        before = saved.json()
        cid = before['id']
        try:
            subprocess.run(['docker', 'restart', *containers], check=True, capture_output=True, timeout=45)
            for _ in range(45):
                try:
                    health = client.get('/api/health', timeout=2)
                    if health.status_code == 200:
                        break
                except httpx.HTTPError:
                    pass
                time.sleep(1)
            else:
                raise RuntimeError('Docker deployment did not become healthy after restart')
            reopened = client.get(f'/api/cases/{cid}')
            reopened.raise_for_status()
            assert reopened.json() == before, 'Saved record changed after restart'
            assert reopened.json()['analysis']['measurements']['items'][0]['length_mm'] == 10
            pdf = client.get(f'/api/cases/{cid}/export.pdf')
            pdf.raise_for_status()
            assert pdf.content.startswith(b'%PDF')
        finally:
            client.delete(f'/api/cases/{cid}').raise_for_status()
        assert client.get(f'/api/cases/{cid}').status_code == 404
    summary = {'persistence_qc': 'passed', 'restarted_containers': containers,
               'entire_record_preserved': True, 'calibrated_geometry_preserved': True,
               'export_after_restart': True, 'disposable_record_deleted': True, 'clinical_validation': False}
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(summary, indent=2), encoding='utf-8')
    print(json.dumps(summary))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base', default='http://127.0.0.1:8012')
    parser.add_argument('--restart-local-containers', action='store_true', required=True)
    parser.add_argument('--out', type=Path, default=Path('docs/qa/backend-final/persistence-qc.json'))
    args = parser.parse_args()
    run(args.base, args.out)
