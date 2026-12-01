import { useState } from 'react';
import { ChevronRight, Upload } from 'lucide-react';
import { useText } from '../i18n';
import type { ExamStore } from './useExam';

export function Showcase({ s, onFiles, onChoose, compact, auto = true }: { s: ExamStore; onFiles: (files: File[]) => void; onChoose: () => void; compact: boolean; auto?: boolean }) {
  const t = useText(); const [over, setOver] = useState(false);
  const run = (kind: Parameters<ExamStore['fromUrl']>[0]) => s.fromUrl(kind, auto);
  const demos = s.demos.filter((d) => !d.id.endsWith('-a2c'));
  return <div className="showcase">
    {!compact && <header><h2>{t('Satu klik. Seluruh hasil keluar.', 'One click. The whole report.')}</h2>
      <p>{t('Pilih satu gambar contoh atau unggah rekaman USG, video maupun gambar. Pandangan dikenali, jantung dianotasi, fraksi ejeksi dihitung, dan saran disusun otomatis.', 'Pick an example or upload an ultrasound video or picture. The view is recognised, the heart annotated, ejection fraction computed and next steps composed automatically.')}</p></header>}
    <div className="cards">
      <button className={`card upload ${over ? 'over' : ''}`} disabled={!!s.busy} onClick={onChoose} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); onFiles(Array.from(e.dataTransfer.files)); }}>
        <span className="shot"><Upload size={54} strokeWidth={1.2} /></span>
        <span className="meta"><span><b>{t('Unggah USG Anda', 'Upload your ultrasound')}</b><small>{t('Video atau gambar; dua berkas (A4C + A2C) lebih akurat', 'Video or picture; two files (A4C + A2C) are more accurate')}</small></span><span className="go"><ChevronRight size={20} /></span></span>
      </button>
      {demos.map((d, i) => <button key={d.id} className="card" style={{ animationDelay: `${(i + 1) * 70}ms` }} disabled={!!s.busy} onClick={() => run(d)}>
        <span className="shot"><img src={d.poster} alt="" /></span>
        <span className="meta"><span><b>{t('Contoh', 'Example')} {i + 1}</b><small>{d.patient} · {d.view}{d.second ? ' + A2C' : ''} · {t('EF rujukan', 'reference EF')} {d.reference_ef}%</small></span><span className="go"><ChevronRight size={20} /></span></span>
      </button>)}
      <button className="card" disabled={!!s.busy} onClick={() => run('published')}><span className="shot"><span className="tile">A4C</span></span><span className="meta"><span><b>{t('Video publik', 'Public video')}</b><small>CC BY 2.0 · 476 frame</small></span><span className="go"><ChevronRight size={20} /></span></span></button>
      {!auto && <button className="card" disabled={!!s.busy} onClick={() => run('synthetic')}><span className="shot"><span className="tile">SYN</span></span><span className="meta"><span><b>{t('Fantom', 'Phantom')}</b><small>{t('Sintetis, bukan pasien', 'Synthetic, not a patient')}</small></span><span className="go"><ChevronRight size={20} /></span></span></button>}
    </div>
    <p className="hint">{t('Dengan mengunggah atau memilih contoh, Anda menyatakan rekaman tanpa identitas pasien dan dipakai untuk riset. Pada contoh CAMUS, model segmentasi tidak pernah melihat pasiennya (tahap kedua dilatih pada seluruh 500 pasien); lisensi non-komersial (CC BY-NC-SA 4.0).', 'By uploading or picking an example you confirm the recording carries no patient identifiers and is used for research. On CAMUS examples the segmentation models never saw the patient (the second stage was fitted on all 500); non-commercial licence (CC BY-NC-SA 4.0).')}</p>
  </div>;
}
