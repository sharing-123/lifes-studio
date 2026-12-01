import hashlib
import json
from pathlib import Path
from urllib.request import urlopen, Request

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / "work" / "models" / "echonet"
FILES = ["deeplabv3_resnet50_random.pt", "r2plus1d_18_32_2_pretrained.pt"]
EXPECTED = {
    "deeplabv3_resnet50_random.pt": "b32ea45b8200e11298ff4021166ff8d187204fb0c27a937bcdb4c518ffcbe1ed",
    "r2plus1d_18_32_2_pretrained.pt": "dd8f8ef7b5d10b4e7994006eb49fd0344f06e1e2d86671b610c9d8343bd0339f",
}


def checksum(path):
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def download_verified(url, target, expected):
    if target.is_file() and checksum(target) == expected:
        return expected
    print(f"Downloading official research weights: {target.name}", flush=True)
    part = target.with_suffix(".partial")
    try:
        with urlopen(Request(url, headers={"User-Agent": "LIFES-Research-Setup"}), timeout=60) as source, part.open("wb") as output:
            size = 0
            for chunk in iter(lambda: source.read(1024 * 1024), b""):
                size += len(chunk)
                if size > 600 * 1024 * 1024:
                    raise ValueError("Research weight download exceeds 600 MB")
                output.write(chunk)
        actual = checksum(part)
        if actual != expected:
            raise ValueError(f"Research weight checksum mismatch: {target.name}; file was not installed")
        part.replace(target)
        return actual
    finally:
        part.unlink(missing_ok=True)


def install():
    DEST.mkdir(parents=True, exist_ok=True)
    records = []
    for name in FILES:
        url = f"https://github.com/echonet/dynamic/releases/download/v1.0.0/{name}"
        target = DEST / name
        sha = download_verified(url, target, EXPECTED[name])
        records.append({"name": name, "url": url, "sha256": sha, "bytes": target.stat().st_size})
        print(f"Verified local SHA256: {name} {sha}", flush=True)
    for name in ("LICENSE", "LICENSE.txt"):
        url = f"https://raw.githubusercontent.com/echonet/dynamic/master/{name}"
        with urlopen(url, timeout=30) as source:
            (DEST / name).write_bytes(source.read())
    manifest = {"name": "EchoNet-Dynamic", "release": "v1.0.0", "source": "https://github.com/echonet/dynamic",
                "domain": "Dedicated echocardiography, apical four-chamber; NOT validated for convex ultrasound",
                "license_note": "Repository has MIT LICENSE and a legacy restrictive LICENSE.txt. Both retained; research installation only, redistribution/commercial use requires clarification.",
                "preprocessing": "RGB 112x112; per-upload mean/std, matching external-evaluation notebook pattern; 32-frame clips at period 2 for EF",
                "clinical_use": False, "files": records}
    (DEST / "provenance.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print("Research weights installed locally. No LIFES weights supplied. No clinical validation asserted.")


if __name__ == "__main__":
    install()
