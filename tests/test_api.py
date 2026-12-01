import io
from uuid import uuid4
import numpy as np
import pytest
from PIL import Image
from fastapi.testclient import TestClient
from server.api import create_app


@pytest.fixture
def client(tmp_path,monkeypatch):
    monkeypatch.delenv('ALLOWED_ORIGINS',raising=False)
    monkeypatch.setenv('LIFES_MODEL_PATH',str(tmp_path/'missing.onnx'))
    monkeypatch.setenv('LIFES_MODEL_MANIFEST',str(tmp_path/'missing.json'))
    with TestClient(create_app(f"sqlite:///{tmp_path/'cases.sqlite'}", static_dir=tmp_path/'empty')) as c:
        yield c


@pytest.fixture
def headers():
    return {"X-Workspace": str(uuid4())}


def image_bytes():
    a = np.random.default_rng(1).integers(0, 220, (120, 160, 3), dtype=np.uint8)
    buffer = io.BytesIO()
    Image.fromarray(a).save(buffer, "PNG")
    return buffer.getvalue()


def test_health_honest(client):
    r = client.get('/api/health')
    assert r.status_code == 200
    assert r.json()['database'] == 'ready'
    assert r.json()['clinical_use'] is False
    assert r.json()['model']['available'] is False


def test_workspace_required_and_scoped_crud_exports(client, headers):
    assert client.get('/api/cases').status_code == 400
    assert client.get('/api/cases',headers={'X-Workspace':'bad'}).status_code == 400
    body={'title':'LFS-QC','view':'PLAX','platform':'high-end','notes':'Synthetic QC only'}
    r=client.post('/api/cases',headers=headers,json=body)
    assert r.status_code==201, r.text
    cid=r.json()['id']
    assert client.get('/api/cases',headers=headers).json()['total']==1
    other={'X-Workspace':str(uuid4())}
    for method,path in [('get',f'/api/cases/{cid}'),('patch',f'/api/cases/{cid}'),('delete',f'/api/cases/{cid}'),('get',f'/api/cases/{cid}/export.pdf')]:
        kwargs={'json':{'title':'changed'}} if method=='patch' else {}
        assert getattr(client,method)(path,headers=other,**kwargs).status_code==404
    assert client.get('/api/cases',headers=other).json()['total']==0
    assert client.patch(f'/api/cases/{cid}',headers=headers,json={'reviewed':True}).json()['reviewed']
    assert client.patch(f'/api/cases/{cid}',headers=headers,json={'title':None}).status_code==422
    pdf=client.get(f'/api/cases/{cid}/export.pdf',headers=headers)
    assert pdf.status_code==200 and pdf.content.startswith(b'%PDF')
    csv=client.get(f'/api/cases/{cid}/export.csv',headers=headers)
    assert csv.status_code==200 and b'Research only' in csv.content
    assert client.delete(f'/api/cases/{cid}',headers=headers).status_code==204
    assert client.get(f'/api/cases/{cid}',headers=headers).status_code==404


def test_upload_real_qc_and_save_thumbnail(client,headers):
    r=client.post('/api/analyze',headers=headers,files={'file':('misleading.exe',image_bytes(),'application/octet-stream')})
    assert r.status_code==200,r.text
    a=r.json()
    assert a['media']['width']==160 and a['media']['frame_count']==1
    assert a['quality']['contrast']>10 and a['quality']['scope'].startswith('technical_only')
    assert len(a['frames'])==1 and a['motion'] is None
    assert a['thumbnail'].startswith('data:image/jpeg;base64,')
    a.pop('frames');a.pop('motion')
    r=client.post('/api/cases',headers=headers,json={'analysis':a})
    assert r.status_code==201,r.text
    assert 'frames' not in r.json()['analysis']


@pytest.mark.parametrize('data',[b'',b'not a medical image',b'\x89PNG\r\n\x1a\ntruncated'])
def test_corrupt_upload_rejected(client,headers,data):
    assert client.post('/api/analyze',headers=headers,files={'file':('test.png',data)}).status_code==422


def test_size_and_input_boundaries(client,headers):
    assert client.post('/api/analyze',headers={**headers,'Content-Length':str(30*1024*1024)},content=b'x').status_code==413
    assert client.post('/api/cases',headers=headers,json={'title':'x'*101}).status_code==422
    assert client.post('/api/cases',headers=headers,json={'platform':'not-a-platform'}).status_code==422
    assert client.post('/api/cases',headers=headers,json={'analysis':{'raw_patient_data':'not allowed'}}).status_code==422
    assert client.post('/api/cases',headers=headers,json={'analysis':{'thumbnail':'data:image/svg+xml,bad'}}).status_code==422
    assert client.post('/api/cases',headers=headers,json={'analysis':{'quality':'wrong'}}).status_code==422
    assert client.post('/api/cases',headers=headers,json={'annotations':[{'kind':'caliper','frame':0,'points':[{'x':0,'y':0},{'x':2,'y':1}]}]}).status_code==422
    assert client.get('/api/cases?limit=0',headers=headers).status_code==422


def test_origin_and_security_headers(client,headers):
    for origin in ('http://127.0.0.1:8010','http://localhost:8010'):
        assert client.get('/api/health',headers={'Origin':origin}).status_code==200
    assert client.post('/api/cases',headers={**headers,'Origin':'https://untrusted.example'},json={}).status_code==403
    r=client.get('/api/health')
    assert r.headers['x-content-type-options']=='nosniff'
    assert r.headers['cache-control']=='no-store'


def test_rate_limit(client,headers):
    client.app.state.rate_limit=2
    assert client.get('/api/cases',headers=headers).status_code==200
    assert client.get('/api/cases',headers=headers).status_code==200
    r=client.get('/api/cases',headers=headers)
    assert r.status_code==429 and r.headers['retry-after']=='60'


def test_model_missing_503_and_external_model_domain_guard(client,headers):
    files={'file':('test.png',image_bytes())}
    assert client.post('/api/infer',headers=headers,files=files).status_code==503
    r=client.post('/api/research/echonet',headers=headers,files=files,data={'view':'PLAX','platform':'low-end','research_ack':'true'})
    assert r.status_code==422 and 'domain' in r.json()['detail']
    r=client.post('/api/research/echonet',headers=headers,files=files,data={'view':'A4C','platform':'dedicated-echo','research_ack':'true'})
    assert r.status_code==422 and '64' in r.json()['detail']


def test_actual_video_qc_motion(client,headers):
    r=client.get('/api/sample',headers=headers)
    assert r.status_code==200 and r.content[:4]==b'RIFF'
    a=client.post('/api/analyze',headers=headers,files={'file':('phantom.avi',r.content)}).json()
    assert a['media']['frame_count']==96 and a['media']['duration_seconds']==4
    assert len(a['frames'])==16 and a['frames'][-1]['index']==95
    assert len(a['motion']['curve'])==15 and a['motion']['mean_displacement']>0


def test_csv_formula_injection(client,headers):
    cid=client.post('/api/cases',headers=headers,json={'title':'=HYPERLINK("x")'}).json()['id']
    content=client.get(f'/api/cases/{cid}/export.csv',headers=headers).text
    assert "'=HYPERLINK" in content
