import pytest
import hashlib
from server.echonet import status,research_analysis
from server.sample import synthetic_cine
from server.model import ModelUnavailable,validate_manifest


def test_missing_manifest_is_not_silently_defaulted():
    with pytest.raises(ModelUnavailable):validate_manifest({})


@pytest.mark.skipif(not status()['available'],reason='Optional published research weights not installed')
def test_published_models_process_actual_cine():
    data=synthetic_cine()
    result=research_analysis(data,'phantom.avi','A4C','dedicated-echo',True)
    assert result['input_sha256']==hashlib.sha256(data).hexdigest()
    from server.echonet import EXPECTED
    from server.imaging import sample_indices
    assert result['model_sha256']==EXPECTED
    assert [frame['index'] for frame in result['frames']]==sample_indices(96,16)
    assert [contour['frame'] for contour in result['contours']]==sample_indices(96,16)
    assert result['clinical_use'] is False
    assert result['status']=='research_only'
    assert len(result['clip_outputs'])==3
    assert len(result['frames'])==16 and len(result['sampled_lv_area_px112'])==16
    assert all(0<=n<=112*112 for n in result['sampled_lv_area_px112'])
    assert result['frames'][0]['src'].startswith('data:image/jpeg;base64,')
    assert result['frames'][-1]['index']==95
    assert 'not a clinical' in ' '.join(result['warnings'])
