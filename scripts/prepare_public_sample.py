import argparse
import hashlib
import json
from pathlib import Path
import cv2

SOURCE='https://doi.org/10.1186/1476-7120-8-27'
ATTRIBUTION='Tomaž Marš, Helena Mikolavčič, Barbara Salobir, Matej Podbregar (2010), Additional file 4'


def prepare(source):
    root=Path(__file__).resolve().parents[1]
    out=root/'web/public/samples';out.mkdir(exist_ok=True)
    cap=cv2.VideoCapture(str(source));fps=cap.get(cv2.CAP_PROP_FPS)
    ok,frame=cap.read()
    if not ok or frame.shape[:2]!=(288,512):
        raise ValueError('Expected the 512x288 publisher demonstration transcode. Inspect before changing the crop.')
    target=out/'published-a4c.avi'
    writer=cv2.VideoWriter(str(target),cv2.VideoWriter_fourcc(*'MJPG'),fps,(300,300))
    count=0
    try:
        while ok:
            crop=frame[28:258,125:425]
            padded=cv2.copyMakeBorder(crop,35,35,0,0,cv2.BORDER_CONSTANT,value=(0,0,0))
            writer.write(padded);count+=1;ok,frame=cap.read()
    finally:
        writer.release();cap.release()
    digest=hashlib.sha256(target.read_bytes()).hexdigest()
    manifest={'title':'Published A4C teaching video, post-pericardiocentesis', 'authors':ATTRIBUTION,
              'source':SOURCE,'supplement':'Additional file 4','license':'CC BY 2.0',
              'license_url':'https://creativecommons.org/licenses/by/2.0/',
              'changes':'Publisher 512x288 transcode cropped x125:425,y28:258 and padded to 300x300; converted to MJPEG AVI; all 476 frames and original 25 fps retained.',
              'frame_count':count,'fps':fps,'duration_seconds':count/fps,'sha256':digest,
              'caveat':'Published abnormal case with chamber labels. Demonstration of code execution, not an independent validation dataset or a normal control.',
              'clinical_validation':False}
    (out/'published-a4c.json').write_text(json.dumps(manifest,indent=2,ensure_ascii=False),encoding='utf-8')
    print(json.dumps({k:v for k,v in manifest.items() if k not in ('authors',)},ensure_ascii=True))


if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('source',type=Path);prepare(p.parse_args().source)
