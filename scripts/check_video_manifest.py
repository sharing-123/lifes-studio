"""Require patient-linked source videos before any adaptation of image models."""
import argparse
import csv
import hashlib
import json
from collections import Counter,defaultdict
from pathlib import Path

REQUIRED={'patient_id','video_path','view','platform','label','split'}


def check_manifest(path):
    path=Path(path).resolve()
    with path.open(encoding='utf-8-sig',newline='') as source:
        reader=csv.DictReader(source)
        if not REQUIRED.issubset(reader.fieldnames or []):
            raise ValueError('Required CSV columns: '+','.join(sorted(REQUIRED)))
        records=list(reader)
    if not records:
        raise ValueError('Manifest has no records')
    patient_splits=defaultdict(set);hash_splits=defaultdict(set);classes=defaultdict(set);counts=Counter()
    for row in records:
        split=row['split'].lower().strip()
        if split not in ('train','validation','test') or row['label'] not in ('0','1','2') or row['view'] not in ('PLAX','A4C','A2C'):
            raise ValueError('Invalid split, class label, or view')
        if not row['patient_id'].strip():
            raise ValueError('Patient IDs must be pseudonymous, present, and linked to every video')
        video=(path.parent/row['video_path']).resolve()
        if not video.is_file() or video.stat().st_size>25*1024*1024:
            raise ValueError('Video missing or exceeds 25 MB')
        with video.open('rb') as source:
            digest=hashlib.file_digest(source,'sha256').hexdigest()
        patient_splits[row['patient_id']].add(split);hash_splits[digest].add(split);classes[split].add(row['label']);counts[split]+=1
    if any(len(v)>1 for v in patient_splits.values()):
        raise ValueError('Patient leakage: a patient occurs in multiple splits')
    if any(len(v)>1 for v in hash_splits.values()):
        raise ValueError('Video leakage: identical content occurs in multiple splits')
    if set(counts)!= {'train','validation','test'}:
        raise ValueError('Train, validation, and test splits are all required')
    if len({tuple(sorted(v)) for v in classes.values()})!=1 or len(classes['train'])<2:
        raise ValueError('Every split must contain the same classes, with at least two classes')
    return {'records':len(records),'patients':len(patient_splits),'split_counts':dict(counts),
            'patient_leakage':False,'duplicate_content_leakage':False,'clinical_validation':False}


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('manifest',type=Path);args=parser.parse_args()
    print(json.dumps(check_manifest(args.manifest),indent=2))
