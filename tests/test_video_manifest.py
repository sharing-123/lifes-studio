import csv
from pathlib import Path
import pytest
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from check_video_manifest import check_manifest


def write(tmp_path,leak=False,duplicate=False):
    rows=[]
    for split in ('train','validation','test'):
        for label in ('0','1'):
            p=tmp_path/f'{split}-{label}.avi';p.write_bytes((f'{split}-{label}' if not duplicate else label).encode())
            rows.append({'patient_id':f'{split}-{label}' if not leak else label,'video_path':p.name,'view':'A4C','platform':'high-end','label':label,'split':split})
    p=tmp_path/'manifest.csv'
    with p.open('w',newline='') as f:
        w=csv.DictWriter(f,fieldnames=rows[0]);w.writeheader();w.writerows(rows)
    return p


def test_patient_and_content_leakage(tmp_path):
    assert check_manifest(write(tmp_path))['patients']==6
    with pytest.raises(ValueError,match='Patient leakage'):check_manifest(write(tmp_path,leak=True))
    with pytest.raises(ValueError,match='Video leakage'):check_manifest(write(tmp_path,duplicate=True))
