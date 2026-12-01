import csv
import io

from server.exports import case_csv, case_pdf


def example_case():
    return {
        'id': 'test-case', 'title': 'QC <review>', 'view': 'A4C', 'platform': 'dedicated-echo',
        'reviewed': True, 'created_at': '2026-11-30T00:00:00+00:00',
        'updated_at': '2026-11-30T01:00:00+00:00', 'notes': '=UNTRUSTED()', 'annotations': [],
        'analysis': {
            'source': 'published_a4c_cc_by_2', 'warnings': ['Research only'],
            'media': {'kind': 'video', 'width': 300, 'height': 300, 'frame_count': 476,
                      'fps': 25, 'sha256': 'a' * 64},
            'inference': {'status': 'research_only', 'model': 'EchoNet-Dynamic',
                          'input_sha256': 'a' * 64, 'model_sha256': {'EF': 'b' * 64},
                          'ef_model_output_pct': 60.1, 'warnings': ['Not diagnostic']},
            'measurements': {'selected_frame': 0, 'items': [
                {'kind': 'contour', 'frame': 0, 'length_px': 40.0, 'area_px2': 100.0,
                 'length_mm': 20.0, 'area_mm2': 25.0, 'origin': 'research_model_copy'}]},
        },
    }


def test_csv_includes_source_time_hashes_and_formula_escape():
    case = example_case()
    rows = dict(csv.reader(io.StringIO(case_csv(case).decode('utf-8-sig'))))
    assert rows['notes'] == "'=UNTRUSTED()"
    assert rows['updated_at'] == case['updated_at']
    assert 'published_a4c_cc_by_2' in rows['source']
    assert 'a' * 64 in rows['inference.input_sha256']
    assert 'research_model_copy' in rows['measurements.items']
    assert 'not a server-signed' not in rows['clinical_use']
    assert 'Client-supplied' in rows['record_provenance']


def test_pdf_distinguishes_research_copy_from_manual_and_clinical_result(monkeypatch):
    from reportlab import rl_config
    monkeypatch.setattr(rl_config, 'pageCompression', 0)
    data = case_pdf(example_case())
    assert data.startswith(b'%PDF')
    assert b'research model copy' in data
    assert b'not a server-signed clinical result' in data
    assert b'Recorded media SHA-256' in data
    assert b'Recorded inference input SHA-256' in data
    assert b'QC <review>' in data
    assert b'not a clinical LVEF' in data
