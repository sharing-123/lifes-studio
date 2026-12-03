"""Public teaching recordings offered for demonstration (CAMUS test patients, CC BY-NC-SA 4.0)."""
import json

from .cardiac import MODEL_DIR

DEMO_DIR = MODEL_DIR / "demo"


def catalogue() -> list[dict]:
    try:
        items = json.loads((DEMO_DIR / "catalogue.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    return [item for item in items if (DEMO_DIR / item["file"]).is_file()]


def path_for(name: str):
    for item in catalogue():
        if item["id"] == name:
            return DEMO_DIR / item["file"]
    return None
