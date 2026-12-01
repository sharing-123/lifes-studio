import io
import numpy as np
import pytest
from PIL import Image
from server.imaging import InvalidMedia, decode_media, technical_quality
from server.motion import optical_motion
from server.sample import synthetic_cine


def test_uniform_input_rejected():
    image=Image.new('RGB',(128,128),'black');b=io.BytesIO();image.save(b,'PNG')
    frames,meta=decode_media(b.getvalue(),'not-trusted-name.avi')
    assert technical_quality(frames,meta)['status']=='reject'


def test_video_and_magic_bytes():
    f,m=decode_media(synthetic_cine(),'wrong.jpg',count=32)
    assert len(f)==32 and m['kind']=='video' and m['fps']==24
    assert m['frame_count']==96
    assert technical_quality(f,m)['status']!='reject'
    with pytest.raises(InvalidMedia):decode_media(b'GIF89aBAD','.png')


def test_optical_flow_distinguishes_frozen_from_motion():
    a=np.random.default_rng(4).integers(0,255,(120,160,3),dtype=np.uint8)
    frozen=optical_motion([a,a,a])
    moved=optical_motion([a,np.roll(a,4,axis=1),np.roll(a,8,axis=1)])
    assert frozen['mean_displacement']<.01
    assert moved['mean_displacement']>1


def test_exif_is_not_in_preview():
    a=Image.fromarray(np.random.default_rng(3).integers(0,220,(128,160,3),dtype=np.uint8))
    exif=Image.Exif();exif[270]='PRIVATE-TEST-METADATA'
    b=io.BytesIO();a.save(b,'JPEG',exif=exif)
    from server.imaging import analyze_media
    result=analyze_media(b.getvalue())
    import base64
    preview=Image.open(io.BytesIO(base64.b64decode(result['thumbnail'].split(',')[1])))
    assert not preview.getexif()


def test_dicom_temporal_metadata_without_patient_tags():
    from pydicom.dataset import FileDataset,FileMetaDataset
    from pydicom.uid import ExplicitVRLittleEndian,UltrasoundMultiFrameImageStorage,generate_uid
    import json
    from server.imaging import analyze_media
    meta=FileMetaDataset();meta.TransferSyntaxUID=ExplicitVRLittleEndian
    meta.MediaStorageSOPClassUID=UltrasoundMultiFrameImageStorage;meta.MediaStorageSOPInstanceUID=generate_uid()
    ds=FileDataset(None,{},file_meta=meta,preamble=b'\0'*128)
    ds.PatientName='SYNTHETIC^NOT_A_PATIENT';ds.PatientID='SYNTHETIC-PRIVATE-TEST-TAG'
    ds.Rows=96;ds.Columns=96;ds.NumberOfFrames=4;ds.SamplesPerPixel=1
    ds.PhotometricInterpretation='MONOCHROME2';ds.BitsAllocated=16;ds.BitsStored=16;ds.HighBit=15;ds.PixelRepresentation=0;ds.FrameTime=40
    ds.PixelData=np.random.default_rng(3).integers(0,2000,(4,96,96),dtype=np.uint16).tobytes()
    b=io.BytesIO();ds.save_as(b,enforce_file_format=True)
    result=analyze_media(b.getvalue(),'synthetic.dcm')
    assert result['media']['frame_count']==4 and result['media']['fps']==25
    assert result['media']['kind']=='dicom' and len(result['frames'])==4
    assert 'SYNTHETIC-PRIVATE-TEST-TAG' not in json.dumps(result)
