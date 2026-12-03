"""Deterministic 2D geometry; no ventricular volumes or EF are derived here."""
import math


def measurement_items(annotations, width, height):
    def distance(points, closed=False):
        pairs = zip(points, points[1:] + points[:1] if closed else points[1:])
        return sum(math.hypot((a['x'] - b['x']) * width, (a['y'] - b['y']) * height) for a, b in pairs)

    items = []
    for frame in dict.fromkeys(a['frame'] for a in annotations):
        local = [a for a in annotations if a['frame'] == frame]
        scale = next((a for a in local if a['kind'] == 'scale'), None)
        mm_per_pixel = scale['mm'] / distance(scale['points']) if scale else None
        for annotation in local:
            kind, points = annotation['kind'], annotation['points']
            if kind == 'scale':
                continue
            length = distance(points, closed=kind == 'contour')
            area = None
            if kind == 'contour':
                area = abs(sum((a['x'] * b['y'] - b['x'] * a['y']) * width * height
                               for a, b in zip(points, points[1:] + points[:1]))) / 2
            items.append({'kind': kind, 'frame': frame, 'origin': annotation.get('origin', 'manual'),
                          'length_px': length, 'area_px2': area,
                          'length_mm': length * mm_per_pixel if mm_per_pixel else None,
                          'area_mm2': area * mm_per_pixel ** 2 if area is not None and mm_per_pixel else None,
                          'mm_per_pixel': mm_per_pixel})
    return items
