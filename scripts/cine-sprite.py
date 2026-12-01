from pathlib import Path

import cv2
from PIL import Image

root = Path(__file__).resolve().parents[1]
cap = cv2.VideoCapture(str(root / "web/public/samples/published-a4c.avi"))
sheet = Image.new("RGB", (2400, 2400))
for index in range(128):
    ok, frame = cap.read()
    if not ok:
        raise SystemExit(f"frame {index} unreadable")
    if index % 2 == 0:
        slot = index // 2
        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        sheet.paste(Image.fromarray(rgb), ((slot % 8) * 300, (slot // 8) * 300))
out = root / "web/src/assets/cine-a4c.webp"
sheet.save(out, "WEBP", quality=72, method=6)
print(out.stat().st_size)
