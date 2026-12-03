"""Descriptive image motion. These vectors are not myocardial strain."""
import base64
import io
import cv2
import numpy as np
from PIL import Image
from .imaging import sample_indices


def preview_frames(frames, total):
    result = []
    for index, rgb in zip(sample_indices(total, len(frames)), frames):
        image = Image.fromarray(rgb)
        image.thumbnail((640, 480))
        buffer = io.BytesIO()
        image.save(buffer, "JPEG", quality=77)
        result.append({"index": index,
                       "src": "data:image/jpeg;base64," + base64.b64encode(buffer.getvalue()).decode()})
    return result


def optical_motion(frames,total=None):
    if len(frames) < 2:
        return None
    grays = [cv2.resize(cv2.cvtColor(f, cv2.COLOR_RGB2GRAY), (160, 120)) for f in frames]
    curve, vectors = [], []
    for i, (a, b) in enumerate(zip(grays[:-1], grays[1:])):
        flow = cv2.calcOpticalFlowFarneback(a, b, None, .5, 3, 15, 3, 5, 1.2, 0)
        magnitude = np.linalg.norm(flow, axis=2)
        curve.append(round(float(np.mean(magnitude)), 4))
        if i == len(grays) // 2 - 1:
            for y in range(12, 110, 12):
                for x in range(12, 150, 12):
                    dx, dy = flow[y, x]
                    if .2 < float(magnitude[y, x]) < 20:
                        vectors.append(dict(x=x / 160, y=y / 120, dx=round(float(dx / 160), 5), dy=round(float(dy / 120), 5)))
    source=len(grays)//2-1
    indices = sample_indices(total or len(frames), len(frames))
    return {"mean_displacement": round(float(np.mean(curve)), 4), "curve": curve, "vectors": vectors,
            "from_frame": indices[source],
            "to_frame": indices[source + 1],
            "scope": "Farneback optical flow, resized 160x120 sampled frames; pixels per sampled interval, not strain, heart rate, or ejection fraction"}
