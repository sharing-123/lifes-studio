"""Deterministic acoustic phantom cine. This contains no patient or disease label."""
from functools import lru_cache
import os
import tempfile
import cv2
import numpy as np


@lru_cache(maxsize=1)
def synthetic_cine():
    h, w, count = 240, 320, 96
    y, x = np.mgrid[:h, :w]
    dx, dy = x-w/2, y-5
    radius = np.hypot(dx, dy)
    sector = (dy > 0) & (np.abs(np.arctan2(dx, dy)) < .65) & (radius < 228)
    noise = np.random.default_rng(7319).uniform(0, 60, (h, w))
    name = None
    try:
        handle = tempfile.NamedTemporaryFile(suffix=".avi", delete=False)
        name = handle.name
        handle.close()
        writer = cv2.VideoWriter(name, cv2.VideoWriter_fourcc(*"MJPG"), 24, (w, h))
        if not writer.isOpened():
            raise RuntimeError("MJPEG writer unavailable")
        try:
            for i in range(count):
                phase = (1+np.cos(i/24*2*np.pi))/2
                distance = np.sqrt(((x-w/2)/(38-6*phase))**2+((y-132)/(57-8*phase))**2)
                ring = np.exp(-((distance-1)/.13)**2)*145
                cavity = np.where(distance < .86, .18, 1)
                v = np.where(sector, (25+noise+ring+np.sin(radius*.28+i*.1)*8)*cavity*(1-radius/550), 3)
                frame = cv2.cvtColor(np.clip(v, 0, 255).astype(np.uint8), cv2.COLOR_GRAY2BGR)
                cv2.putText(frame, "SYNTHETIC / NOT A PATIENT", (8, 18), cv2.FONT_HERSHEY_SIMPLEX, .33, (190,190,190), 1)
                writer.write(frame)
        finally:
            writer.release()
        with open(name, "rb") as source:
            return source.read()
    finally:
        if name and os.path.exists(name):
            os.unlink(name)
