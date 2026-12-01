import { useEffect, useRef, useState } from 'react';
import { Camera, FileText, FlaskConical, Plus, RefreshCw, Trash2, Upload, X } from 'lucide-react';
import { useText } from '../i18n';
import { Modal } from '../Modal';
import type { Case, Platform, Research, View } from '../api';
import publicSample from '../../public/samples/published-a4c.json';
import { useExam } from './useExam';
import { Scanner, Viewer } from './Viewer';
import { AiPanel, MeasurePanel, QualityPanel, SaveBar } from './Panels';
import { Validation } from './Validation';
import { Report } from './Report';
import { Showcase } from './Showcase';
import { ScanOverlay } from './ScanOverlay';
import './studio.css';

type Tab = 'quality' | 'measure' | 'ai';

export default function Studio() {
  const t = useText(); const s = useExam();
  const input = useRef<HTMLInputElement>(null); const video = useRef<HTMLVideoElement>(null); const stream = useRef<MediaStream | null>(null); const trigger = useRef<HTMLElement | null>(null); const started = useRef(false);
  const [tab, setTab] = useState<Tab>('quality'); const [doomed, setDoomed] = useState<Case | null>(null); const [camera, setCamera] = useState(false); const [drop, setDrop] = useState(false);
  const [section, setSection] = useState<'exam' | 'validation'>('exam'); const [archive, setArchive] = useState(false);
  const [expert, setExpert] = useState(() => { try { return localStorage.getItem('lifes-expert') === '1'; } catch { return false; } });
  const toggleExpert = () => { setExpert(!expert); try { localStorage.setItem('lifes-expert', expert ? '0' : '1'); } catch {  } };
  useEffect(() => () => stream.current?.getTracks().forEach((x) => x.stop()), []);
  useEffect(() => { if (camera && video.current) { video.current.srcObject = stream.current; video.current.play().catch(() => {}); } }, [camera]);
  useEffect(() => { if (s.research) setTab('ai'); }, [s.research]);
  useEffect(() => { if (!s.notice) return; const timer = setTimeout(() => s.setNotice(''), 6000); return () => clearTimeout(timer); }, [s.notice]);
  useEffect(() => {
    if (started.current) return; started.current = true;
    const query = new URLSearchParams(location.hash.split('?')[1]); const start = query.get('mulai'); if (!start) return; history.replaceState(null, '', '#/studio');
    if (start === 'contoh') s.fromUrl('published', true); if (start === 'validasi') setSection('validation');
    if (start === 'unggah') requestAnimationFrame(() => document.querySelector<HTMLElement>('.drop button')?.focus());
  }, []);

  const pickAll = (files: File[]) => { if (!files.length) return; setSection('exam'); setTab('quality'); s.load(files[0], { second: files[1] ?? null, auto: !expert }); };
  const pick = (file?: File) => { if (file) pickAll([file]); };
  const stopCamera = () => { stream.current?.getTracks().forEach((x) => x.stop()); stream.current = null; setCamera(false); };
  const startCamera = async () => { try { stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }); setCamera(true); } catch (e) { s.setError(`${t('Kamera tidak dapat dibuka. Izinkan kamera atau unggah berkas.', 'Cannot open the camera. Allow access or upload a file.')} ${(e as Error).message}`); } };
  const capture = () => { const v = video.current; if (!v) return; const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d')!.drawImage(v, 0, 0); c.toBlob((b) => { if (b) { stopCamera(); pick(new File([b], 'camera-frame.jpg', { type: 'image/jpeg' })); } }, 'image/jpeg', 0.92); };
  const closeDialog = () => { setDoomed(null); requestAnimationFrame(() => (trigger.current?.isConnected ? trigger.current : document.querySelector<HTMLElement>('.new-exam'))?.focus()); };
  const confirmDelete = async () => { if (!doomed) return; try { await s.remove(doomed.id); } catch { s.setError(t('Penghapusan gagal. Coba lagi.', 'Delete failed. Try again.')); } closeDialog(); };

  const stored = s.analysis?.inference as unknown as Research | undefined;
  const result = s.research?.quant ? s.research : !s.research && stored?.quant ? stored : null;
  const toReport = () => document.getElementById('laporan')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });

  const fresh = s.research?.input_sha256;
  useEffect(() => { if (fresh && !expert) requestAnimationFrame(toReport); }, [fresh]);
  useEffect(() => { if (s.busy === 'ai' && !expert) document.querySelector('.viewer-wrap')?.scrollIntoView({ block: 'center' }); }, [s.busy]);

  const step = !s.analysis ? 0 : !s.research ? 1 : !s.saved ? 2 : 3;
  const steps = [t('Unggah', 'Upload'), t('Mutu citra', 'Quality'), t('Analisis AI', 'AI analysis'), t('Telaah & simpan', 'Review & save')];
  const status = (label: string, ok?: boolean) => <span className={ok ? 'on' : 'off'}><i />{label}</span>;

  return <div className="studio">
    <header className="studio-head">
      <div><h1>{t('Skrining gagal jantung berbantuan AI', 'AI-assisted heart failure screening')}</h1><p>Repurposing Conventional Primary Care Ultrasound for AI-Assisted Heart Failure Screening</p></div>
      <div className="health" aria-label={t('Status layanan', 'Service status')}>
        {status(t('Basis data', 'Database'), s.health?.database === 'ready')}{status('LIFES-CAMUS', s.health?.cardiac_model?.available)}{status('EchoNet', s.health?.research_model.available)}{status('LIFES', s.health?.model.available)}
      </div>
    </header>
    <input ref={input} className="sr-only file-input" tabIndex={-1} type="file" multiple accept=".png,.jpg,.jpeg,.mp4,.avi,.dcm,application/dicom" onChange={(e) => { pickAll(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
    <div className="studio-nav">
      <div className="segments" role="tablist"><button role="tab" aria-selected={section === 'exam'} onClick={() => setSection('exam')}>{t('Pemeriksaan', 'Examination')}</button><button role="tab" aria-selected={section === 'validation'} onClick={() => setSection('validation')}><FlaskConical size={15} />{t('Validasi model', 'Model validation')}</button></div>
      {section === 'exam' && <div className="studio-tools">{expert && <ol className="steps">{steps.map((x, i) => <li key={x} className={i < step ? 'done' : i === step ? 'now' : ''} aria-current={i === step ? 'step' : undefined}><b>{i + 1}</b>{x}</li>)}</ol>}
        {!expert && s.analysis && <button className="run primary new-exam" disabled={!!s.busy} onClick={() => s.reset()}><Plus size={16} />{t('Pemeriksaan baru', 'New examination')}</button>}
        <button className="run expert-switch" aria-pressed={expert} onClick={toggleExpert}>{expert ? t('Mode sederhana', 'Simple mode') : t('Mode ahli (manual)', 'Expert mode (manual)')}</button></div>}
    </div>
    {section === 'validation' ? <Validation /> : <div className={`bench ${expert ? '' : 'simple'}`}>
      {expert && <aside className={`archive ${archive ? 'open' : ''}`}>
        <button className="run primary new-exam" onClick={() => { s.reset(); setTab('quality'); }}><Plus size={16} />{t('Pemeriksaan baru', 'New examination')}</button>
        <button className="archive-toggle" aria-expanded={archive} onClick={() => setArchive(!archive)}>{t('Arsip pemeriksaan', 'Saved examinations')} ({s.cases.length})</button>
        <div className="cases"><h2>{t('Arsip', 'Archive')} <span>{s.cases.length}</span></h2>
          {s.cases.length === 0 && <p className="empty">{t('Belum ada kasus tersimpan.', 'No saved examinations yet.')}</p>}
          {s.cases.map((c) => <div key={c.id} className={`case ${s.saved === c.id ? 'selected' : ''}`}>
            <button onClick={() => { s.open(c); setArchive(false); }}><FileText size={15} /><span><b>{c.title}</b><small>{c.view} · {new Date(c.created_at).toLocaleDateString(t('id-ID', 'en-GB'))}{c.reviewed ? ' · ✓' : ''}</small></span></button>
            <button className="trash" aria-label={`${t('Hapus', 'Delete')} ${c.title}`} onClick={(e) => { trigger.current = e.currentTarget; setDoomed(c); }}><Trash2 size={14} /></button></div>)}
          <p className="hint">{t('Ruang kerja lokal per browser, bukan login klinis. Video asli tidak disimpan.', 'A local per-browser workspace, not a clinical login. Source video is not stored.')}</p>
        </div>
      </aside>}

      {(expert || s.analysis || s.busy) ? <section className="stage-panel" aria-label={t('Penampil citra', 'Image viewer')}>
        <div className="acquire">
          <label>{t('Pandangan', 'View')}<select value={s.view} disabled={!!s.analysis} onChange={(e) => s.setView(e.target.value as View)}><option>A4C</option><option>A2C</option><option>PLAX</option></select></label>
          <label className="grow">{t('Perangkat', 'Equipment')}<select value={s.platform} disabled={!!s.analysis} onChange={(e) => s.setPlatform(e.target.value as Platform)}><option value="unknown">{t('Belum diketahui', 'Unspecified')}</option><option value="high-end">{t('USG konveks high-end (GE LOGIQ S7)', 'High-end convex (GE LOGIQ S7)')}</option><option value="low-end">{t('USG konveks low-end (Mindray DP-20)', 'Low-end convex (Mindray DP-20)')}</option><option value="dedicated-echo">{t('Ekokardiografi khusus', 'Dedicated echocardiography')}</option></select></label>
          <button className="run" onClick={() => input.current?.click()}><Upload size={15} />{t('Unggah', 'Upload')}</button>
                  </div>
        {s.analysis?.source === 'published_a4c_cc_by_2' && <p className="credit">{t('Video pengajaran publik (kasus abnormal), dipotong dan dipad.', 'Published teaching video (abnormal case), cropped and padded.')} <a href={publicSample.source} target="_blank" rel="noreferrer">Marš et al. 2010</a> · <a href={publicSample.license_url} target="_blank" rel="noreferrer">CC BY 2.0</a></p>}
        {s.analysis?.source === 'camus_public_demo' && <p className="credit">CAMUS (Leclerc et al., IEEE TMI 2019, <a href="https://doi.org/10.1109/TMI.2019.2900516" target="_blank" rel="noreferrer">doi</a>) · <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" target="_blank" rel="noreferrer">CC BY-NC-SA 4.0</a> · {t('pasien set uji; separuh siklus diputar maju-mundur.', 'test-set patient; half cycle played back and forth.')}</p>}
        {s.analysis?.source === 'synthetic_phantom' && <p className="credit">{t('Fantom sintetis. Bukan pasien.', 'Synthetic phantom. Not a patient.')}</p>}
        <div className="viewer-wrap">{s.busy === 'ai' && <ScanOverlay s={s} />}{s.analysis ? <Viewer s={s} /> : s.busy === 'analyze' || s.busy === 'fetch' ? <Scanner title={t('Memindai rekaman…', 'Scanning the recording…')} detail={t('Mendekode piksel, menghitung mutu teknis dan gerak.', 'Decoding pixels, computing technical quality and motion.')} />
          : <div className={`drop ${drop ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setDrop(true); }} onDragLeave={() => setDrop(false)} onDrop={(e) => { e.preventDefault(); setDrop(false); pick(e.dataTransfer.files[0]); }}>
            <div className="sector idle" aria-hidden="true"><i className="beam" /><i className="arc a" /><i className="arc b" /><i className="arc c" /></div>
            <h2>{t('Letakkan cine-loop di sini', 'Drop a cine loop here')}</h2><p>{t('MP4, AVI, DICOM, PNG atau JPEG tanpa identitas pasien, maksimal 25 MB.', 'De-identified MP4, AVI, DICOM, PNG or JPEG, up to 25 MB.')}</p>
            <div><button className="run primary" onClick={() => input.current?.click()}><Upload size={16} />{t('Pilih berkas', 'Choose a file')}</button><button className="run" onClick={startCamera}><Camera size={16} />{t('Foto layar USG', 'Photograph the screen')}</button></div>
          </div>}</div>
        {result && s.busy !== 'ai' && <div className="report-jump"><button className="run primary" onClick={toReport}>{t('Lihat laporan skrining lengkap', 'See the full screening report')} ↓</button></div>}
        {expert && <div className="gallery"><Showcase s={s} compact auto={false} onFiles={pickAll} onChoose={() => input.current?.click()} /></div>}
      </section> : <Showcase s={s} compact={false} onFiles={pickAll} onChoose={() => input.current?.click()} />}

      {expert && <aside className="results">
        <div className="segments tabs" role="tablist" aria-label={t('Panel hasil', 'Result panels')}>{([['quality', t('Mutu', 'Quality')], ['measure', t('Ukuran', 'Measures')], ['ai', 'AI']] as [Tab, string][]).map(([id, label]) => <button key={id} role="tab" id={`tab-${id}`} aria-controls="result-panel" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>)}</div>
        <div id="result-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>{tab === 'quality' ? <QualityPanel s={s} /> : tab === 'measure' ? <MeasurePanel s={s} /> : <AiPanel key={s.file?.name ?? 'none'} s={s} />}</div>
        <SaveBar s={s} />
      </aside>}
    </div>}
    {section === 'exam' && result && s.busy !== 'ai' && <Report key={result.input_sha256} s={s} result={result} />}
    {section === 'exam' && !expert && result && s.busy === '' && <Showcase s={s} compact onFiles={pickAll} onChoose={() => input.current?.click()} />}
    <div className="toasts">
      {s.error && <div className="toast error" role="alert"><span>{s.error}</span>{s.retry && <button onClick={() => { const again = s.retry!; s.setError(''); again(); }}><RefreshCw size={14} />{t('Coba lagi', 'Retry')}</button>}<button aria-label={t('Tutup', 'Dismiss')} onClick={() => s.setError('')}><X size={15} /></button></div>}
      {s.notice && <div className="toast" role="status"><span>{s.notice}</span><button aria-label={t('Tutup', 'Dismiss')} onClick={() => s.setNotice('')}><X size={15} /></button></div>}
    </div>
    <p className="research-line">{t('Perangkat penelitian. Bukan untuk diagnosis mandiri, menentukan terapi, atau menyingkirkan gagal jantung.', 'Research software. Not for autonomous diagnosis, treatment decisions, or ruling out heart failure.')}</p>
    {camera && <Modal labelledBy="camera-title" onClose={stopCamera}><section className="dialog"><h2 id="camera-title">{t('Foto layar USG', 'Ultrasound screen photo')}</h2><video ref={video} playsInline muted /><p>{t('Pastikan identitas pasien di luar bingkai.', 'Keep patient identifiers outside the frame.')}</p><div><button className="run primary" onClick={capture}>{t('Ambil gambar', 'Capture')}</button><button className="run" onClick={stopCamera}>{t('Tutup', 'Close')}</button></div></section></Modal>}
    {doomed && <Modal labelledBy="delete-title" onClose={closeDialog}><section className="dialog"><h2 id="delete-title">{t('Hapus pemeriksaan ini?', 'Delete this examination?')}</h2><p><b>{doomed.title}</b>. {t('Data lokal tidak dapat dipulihkan.', 'Local data cannot be recovered.')}</p><div><button className="run" autoFocus onClick={closeDialog}>{t('Batalkan', 'Cancel')}</button><button className="run primary" onClick={confirmDelete}>{t('Hapus', 'Delete')}</button></div></section></Modal>}
  </div>;
}
