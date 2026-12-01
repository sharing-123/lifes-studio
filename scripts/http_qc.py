import argparse
import json
import os
from pathlib import Path
from uuid import uuid4
import httpx


def run(base):
    ws={"X-Workspace":str(uuid4())}
    user=os.getenv('LIFES_QC_USER');auth=(user,os.environ['LIFES_QC_PASSWORD']) if user else None
    with httpx.Client(base_url=base,timeout=60,auth=auth) as client:
        health=client.get('/api/health');health.raise_for_status()
        assert health.json()['database']=='ready'
        page=client.get('/');assert page.status_code==200 and '<div id="root">' in page.text
        sample=client.get('/api/sample',headers=ws);sample.raise_for_status()
        analysis=client.post('/api/analyze',headers=ws,files={'file':('SYNTHETIC-QC.avi',sample.content)})
        analysis.raise_for_status();a=analysis.json();assert a['media']['frame_count']==96
        a.pop('frames');a.pop('motion')
        body={'title':'SYNTHETIC-CONTAINER-QC','view':'PLAX','platform':'unknown','analysis':a,'notes':'Disposable automated QC, not a patient.'}
        saved=client.post('/api/cases',headers=ws,json=body);saved.raise_for_status();cid=saved.json()['id']
        try:
            assert client.get(f'/api/cases/{cid}',headers={'X-Workspace':str(uuid4())}).status_code==404
            pdf=client.get(f'/api/cases/{cid}/export.pdf',headers=ws);assert pdf.status_code==200 and pdf.content.startswith(b'%PDF')
            csv=client.get(f'/api/cases/{cid}/export.csv',headers=ws);assert csv.status_code==200
            assert client.post('/api/infer',headers=ws,files={'file':('phantom.avi',sample.content)}).status_code==503
            assert client.post('/api/analyze',headers=ws,files={'file':('bad.mp4',b'corrupt')}).status_code==422
        finally:
            assert client.delete(f'/api/cases/{cid}',headers=ws).status_code==204
        print(json.dumps({'http_qc':'passed','base':base,'database':health.json()['database'],
                          'upload_frames':96,'export_pdf_csv':True,'workspace_isolation':True,'missing_lifes_model_503':True,'corrupt_input_422':True}))


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--base',default='http://127.0.0.1:8010');args=parser.parse_args();run(args.base)
