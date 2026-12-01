import pytest

from server.geometry import measurement_items


def test_calibrated_rectangle_area_and_perimeter_in_source_pixel_coordinates():
    contour = {'kind': 'contour', 'frame': 7, 'origin': 'research_model_copy',
               'points': [{'x': 0, 'y': 0}, {'x': .5, 'y': 0},
                          {'x': .5, 'y': .5}, {'x': 0, 'y': .5}]}
    scale = {'kind': 'scale', 'frame': 7, 'mm': 10,
             'points': [{'x': 0, 'y': 0}, {'x': .5, 'y': 0}]}
    calibrated, uncalibrated = measurement_items([scale, contour, {**contour, 'frame': 8}], 200, 100)
    assert calibrated['area_px2'] == pytest.approx(5000)
    assert calibrated['length_px'] == pytest.approx(300)
    assert calibrated['mm_per_pixel'] == pytest.approx(.1)
    assert calibrated['area_mm2'] == pytest.approx(50)
    assert calibrated['length_mm'] == pytest.approx(30)
    assert calibrated['origin'] == 'research_model_copy'
    assert uncalibrated['area_px2'] == pytest.approx(5000)
    assert uncalibrated['area_mm2'] is None and uncalibrated['length_mm'] is None
