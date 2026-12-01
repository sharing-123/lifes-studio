import concurrent.futures as cf
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / "work" / "camus"
BASE = "https://huggingface.co/datasets/miyuki17/CAMUS_public/resolve/main/"


def fetch(rel: str) -> bool:
    out = ROOT / rel
    if out.exists() and out.stat().st_size > 0:
        return True
    out.parent.mkdir(parents=True, exist_ok=True)
    for attempt in range(6):
        try:
            with urllib.request.urlopen(BASE + rel, timeout=90) as response:
                data = response.read()
                expected = response.headers.get("Content-Length")
            if expected and int(expected) != len(data):
                raise OSError("truncated")
            part = out.with_suffix(out.suffix + ".part")
            part.write_bytes(data)
            part.replace(out)
            return True
        except Exception as error:
            if attempt == 5:
                print("failed", rel, error, flush=True)
            time.sleep(3 * (attempt + 1))
    return False


def main() -> None:
    splits = [f"database_split/subgroup_{n}.txt" for n in ("training", "validation", "testing")]
    for rel in splits + ["database_split/LICENSE_TERMS.md", "database_split/information.txt"]:
        fetch(rel)
    patients = {s: (ROOT / f"database_split/subgroup_{s}.txt").read_text().split() for s in ("training", "validation", "testing")}
    wanted = []
    for split, names in patients.items():
        for p in names:
            folder = f"database_nifti/{p}/"
            for view in ("2CH", "4CH"):
                wanted.append(folder + f"Info_{view}.cfg")
                for phase in ("ED", "ES"):
                    wanted += [folder + f"{p}_{view}_{phase}.nii.gz", folder + f"{p}_{view}_{phase}_gt.nii.gz"]
                wanted += [folder + f"{p}_{view}_half_sequence.nii.gz", folder + f"{p}_{view}_half_sequence_gt.nii.gz"]
    print({k: len(v) for k, v in patients.items()}, "files", len(wanted), flush=True)
    done = 0
    failures = 0
    with cf.ThreadPoolExecutor(max_workers=16) as pool:
        for ok in pool.map(fetch, wanted):
            done += 1
            failures += not ok
            if done % 500 == 0:
                print(done, "of", len(wanted), flush=True)
    print("finished; failures", failures)
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
