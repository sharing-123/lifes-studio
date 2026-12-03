import hashlib
import json
import sys
import time
import zipfile
from pathlib import Path

import cv2
import numpy as np
import csv

from a4c_pipeline import CV, REPO, analyse_frames, load_ensembles, probabilities
from prepare import square
from server import simpson, stacker
from server.cardiac import _phases

ZIP = Path(sys.argv[1])
WORK = Path(sys.argv[2])
OUT = REPO / "work" / "phase1a"
FROZEN = json.loads((REPO / "work" / "phase0" / "freeze_manifest.json").read_text())


def verify():
    for name, digest in FROZEN["sha256"].items():
        path = REPO / name
        if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise SystemExit(f"frozen file changed: {name}")


def read_video(path):
    capture = cv2.VideoCapture(str(path))
    frames = []
    while True:
        ok, frame = capture.read()
        if not ok:
            break
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        frames.append(square(gray, (1.0, 1.0), False))
    capture.release()
    return np.stack(frames) if frames else None


def area_instability(masks):
    areas = np.array([float((m == 1).sum()) for m in masks])
    if len(areas) < 5 or areas.mean() == 0:
        return None
    padded = np.pad(areas, 1, mode="edge")
    smooth = np.median(np.stack([padded[:-2], padded[1:-1], padded[2:]]), 0)
    return float(np.std(areas - smooth) / areas.mean())


def main() -> None:
    verify()
    OUT.mkdir(exist_ok=True)
    stack = json.loads((REPO / "work" / "phase0" / "a4c_stacker.json").read_text())
    with (WORK / "EchoNet-Dynamic" / "FileList.csv").open() as handle:
        test = [r for r in csv.DictReader(handle) if r["Split"] == "TEST"]
    target = OUT / "external_raw.jsonl"
    done = set()
    if target.exists():
        done = {json.loads(line)["name"] for line in target.read_text().splitlines()}
    ensembles = load_ensembles()
    selector = ensembles[0][0]
    archive = zipfile.ZipFile(ZIP)
    started = time.time()
    with target.open("a") as sink:
        for number, row in enumerate(test):
            name = row["FileName"] if row["FileName"].endswith(".avi") else row["FileName"] + ".avi"
            if name in done:
                continue
            record = {"name": name, "ef_reference": float(row["EF"]), "frames": None, "status": "ok"}
            member = f"EchoNet-Dynamic/Videos/{name}"
            path = WORK / "Videos" / name
            path.parent.mkdir(exist_ok=True)
            try:
                path.write_bytes(archive.read(member))
                frames = read_video(path)
            except Exception as error:
                frames, record["status"] = None, f"read_error {type(error).__name__}"
            if frames is not None:
                record["frames"] = len(frames)
                masks = [simpson.largest_components(p.argmax(0).astype(np.uint8)) for p in probabilities(selector, frames)]
                _, ed, es = _phases(masks)
                if ed is None or ed == es:
                    record["status"] = "no_phase"
                else:
                    record.update(ed=ed, es=es, instability=area_instability(masks), folds={})
                    for fold, members in ensembles.items():
                        vector = analyse_frames(members, frames, fixed=(ed, es))
                        if vector is None:
                            record["folds"][fold] = None
                            continue
                        odds = stacker.classify(stack["classifiers"], vector)
                        record["folds"][fold] = {"vector": [float(v) for v in vector], "ef": stacker.regress(stack["regressor"], vector),
                                                 "odds": {k: {"probability": v["probability"], "threshold": v["threshold"]} for k, v in odds.items()}}
            elif record["status"] == "ok":
                record["status"] = "empty_video"
            sink.write(json.dumps(record) + "\n")
            sink.flush()
            path.unlink(missing_ok=True)
            if number % 50 == 49:
                print(number + 1, f"{time.time() - started:.0f}s", flush=True)


if __name__ == "__main__":
    main()
