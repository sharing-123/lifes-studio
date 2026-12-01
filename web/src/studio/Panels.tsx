import { useState } from 'react';
import { AlertTriangle, Download, Save, ScanHeart } from 'lucide-react';
import { useText } from '../i18n';
import { useMessage } from '../messages';
import { measurements } from '../geometry';
import type { ExamStore } from './useExam';

const num = (v: number | null | undefined, d = 1) => (v == null ? '—' : v.toFixed(d));

function Curve({ values, marks, label, onPick }: { values: number[]; marks?: { at: number; name: string }[]; label: string; onPick?: (i: number) => void }) {
  if (values.length < 2) return null;
  const max = Math.max(...values, 1e-9), min = Math.min(...values);
  const x = (i: number) => (i / (values.length - 1)) * 300, y = (v: number) => 82 - ((v - min) / (max - min || 1)) * 70;
  const line = values.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  return <figure className="curve"><figcaption>{label}</figcaption><svg viewBox="-6 0 312 90" role="img" aria-label={label} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); onPick?.(Math.round(((e.clientX - r.left) / r.width) * (values.length - 1))); }}>
    <polygon points={`0,90 ${line} 300,90`} /><polyline points={line} />
    {marks?.map((m) => m.at >= 0 && <g key={m.name}><circle cx={x(m.at)} cy={y(values[m.at])} r="3.5" /><text x={x(m.at)} y={y(values[m.at]) < 24 ? y(values[m.at]) + 15 : y(values[m.at]) - 7}>{m.name}</text></g>)}
  </svg></figure>;
}

export function QualityPanel({ s }: { s: ExamStore }) {
  const t = useText(); const message = useMessage(); const a = s.analysis;
  if (!a) return <p className="empty">{t('Unggah rekaman untuk menghitung kualitas teknis dari pikselnya.', 'Upload a recording to compute technical quality from its pixels.')}</p>;
  const q = a.quality; const rows: [string, string][] = [[t('Kecerahan rerata', 'Mean brightness'), `${num(q.brightness)} / 255`], [t('Kontras (SD)', 'Contrast (SD)'), num(q.contrast)], [t('Ketajaman tepi', 'Edge sharpness'), num(q.sharpness)], [t('Rentang intensitas', 'Intensity range'), num(q.dynamic_range)], [t('Variasi antar-frame', 'Between-frame change'), num(q.frame_variation, 2)],
    [t('Ukuran sumber', 'Source size'), `${a.media.width}×${a.media.height}`], [t('Frame / fps', 'Frames / fps'), `${a.media.frame_count} / ${num(a.media.fps)}`]];
  return <>
    <p className={`verdict ${q.status}`}><b>{q.status === 'reject' ? t('Perlu unggah ulang', 'Re-upload needed') : q.status === 'needs_review' ? t('Perlu ditelaah', 'Needs review') : t('Berkas dapat ditelaah', 'Ready for review')}</b><span>{t('Pemeriksaan teknis, bukan penilaian anatomi atau kelayakan diagnostik.', 'A technical check, not an anatomical or diagnostic adequacy judgement.')}</span></p>
    <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    {q.reasons.map((r) => <p key={r} className="warn"><AlertTriangle size={14} />{message(r)}</p>)}
    {a.motion && <><Curve values={a.motion.curve} label={t('Gerak antar-frame (optical flow)', 'Between-frame motion (optical flow)')} /><p className="hint">{t('Piksel per interval sampel. Bukan strain, LVEF, atau pelacakan miokard.', 'Pixels per sampled interval. Not strain, LVEF or myocardial tracking.')}</p></>}
  </>;
}

export function MeasurePanel({ s }: { s: ExamStore }) {
  const t = useText(); const a = s.analysis;
  if (!a) return <p className="empty">{t('Belum ada citra untuk diukur.', 'No image to measure yet.')}</p>;
  const live = [...new Set(s.annotations.map((x) => x.frame))].sort((p, q) => p - q).flatMap((f) => measurements(s.annotations, a.media.width, a.media.height, f));
  const server = !s.dirty && s.saved ? a.measurements?.items : undefined; const list = server ?? live;
  return <>
    <p className="hint">{server ? t('Nilai dari server (tersimpan).', 'Server values (saved).') : t('Pratinjau di browser. Server menghitung ulang saat disimpan.', 'Browser preview. The server recomputes on save.')}</p>
    {list.length === 0 && <p className="empty">{t('Pilih alat kontur atau kaliper, lalu tandai pada citra. Keyboard: panah, Spasi, Enter.', 'Choose contour or caliper and mark the image. Keyboard: arrows, Space, Enter.')}</p>}
    <ul className="measures">{list.map((m, i) => <li key={i}><button onClick={() => s.jump(m.frame)}>Frame {m.frame + 1}</button><span>{m.kind === 'contour' ? t('Kontur', 'Contour') : t('Kaliper', 'Caliper')}</span>
      <b>{m.kind === 'contour' ? (m.area_mm2 != null ? `${num(m.area_mm2)} mm²` : `${num(m.area_px2, 0)} px²`) : m.length_mm != null ? `${num(m.length_mm)} mm` : `${num(m.length_px)} px`}</b></li>)}</ul>
    <p className="hint">{s.annotations.some((x) => x.origin === 'research_model_copy') ? t('Sebagian kontur adalah salinan model riset yang dapat Anda koreksi. Mengubahnya tidak menghitung ulang keluaran EF model.', 'Some contours are editable copies of the research model. Editing them does not recompute the model EF output.') : t('Satuan fisik muncul hanya bila skala dikalibrasi pada frame yang sama. Ukuran 2D bukan volume atau diagnosis.', 'Physical units appear only with a scale on the same frame. A 2D size is not a volume or a diagnosis.')}</p>
  </>;
}

export function AiPanel({ s }: { s: ExamStore }) {
  const t = useText(); const message = useMessage(); const [ack, setAck] = useState(false);
  const h = s.health; const r = s.research; const a = s.analysis;
  const apical = s.view !== 'PLAX';
  const echoOk = s.view === 'A4C' && s.platform === 'dedicated-echo' && !!a && a.media.frame_count >= 64 && !!a.media.fps;
  const ready = !!s.file && !!a && a.quality.status !== 'reject' && !s.busy;
  const c = r?.screening?.category; const ef = r?.ef_model_output_pct;
  const marks = r?.lv_area_fraction ? [{ name: 'ED', at: r.frames.findIndex((f) => f.index === r.ed_frame) }, { name: 'ES', at: r.frames.findIndex((f) => f.index === r.es_frame) }] : [];
  return <>
    {r && r.screening && <div className={`screen-card ${c}`}>
      <div className="dial" style={{ ['--ef' as string]: ef ?? 0 }} role="img" aria-label={`LVEF ${ef ?? '—'}%`}><span><b>{ef == null ? '—' : ef.toFixed(0)}</b>{ef != null && '%'}<small>{t('estimasi LVEF', 'LVEF estimate')}</small></span></div>
      <p className="flag">{t(r.screening.label, r.screening.label_en)}</p>
      <dl><div><dt>{t('Metode', 'Method')}</dt><dd>{r.ef_method === 'biplane method of disks' ? t('Cakram biplan', 'Biplane disks') : r.ef_method ? t('Cakram satu bidang', 'Single-plane disks') : '—'}</dd></div>
        <div><dt>{t('Keyakinan segmentasi', 'Mask confidence')}</dt><dd>{num((r.segmentation_confidence ?? 0) * 100, 0)}%</dd></div>
        <div><dt>{t('Pandangan terbaca', 'View read as')}</dt><dd>{r.view_prediction?.label} ({num(100 * (r.view_prediction?.label === 'A4C' ? r.view_prediction.probability_a4c : 1 - (r.view_prediction?.probability_a4c ?? 0)), 0)}%)</dd></div></dl>
      {r.domain_notes?.map((n) => <p key={n} className="warn"><AlertTriangle size={14} />{message(n)}</p>)}
      {r.lv_area_fraction && <Curve values={r.lv_area_fraction} marks={marks} label={t('Luas rongga LV per frame (klik untuk lompat)', 'LV cavity area per frame (click to jump)')} onPick={(i) => r.frames[i] && s.jump(r.frames[i].index)} />}
    </div>}
    {r && !r.screening && <div className="screen-card indeterminate">
      <div className="dial" style={{ ['--ef' as string]: ef ?? 0 }}><span><b>{ef == null ? '—' : ef.toFixed(1)}</b>%<small>{t('keluaran EF eksperimental', 'experimental EF output')}</small></span></div>
      <p className="flag">{t('Angka yang masuk akal tidak membuktikan mask benar. Periksa overlay.', 'A plausible number does not prove the mask is right. Check the overlay.')}</p>
      <dl>{r.clip_outputs?.map((v, i) => <div key={i}><dt>{t('Klip', 'Clip')} {i + 1}</dt><dd>{v.toFixed(1)}%</dd></div>)}</dl>
      {r.sampled_lv_area_px112 && <Curve values={r.sampled_lv_area_px112} label={t('Luas mask pada frame tersampel (piksel 112²)', 'Mask area on sampled frames (112² pixels)')} onPick={(i) => r.frames[i] && s.jump(r.frames[i].index)} />}
    </div>}
    {r && <details className="tech"><summary>{t('Peringatan dan asal model', 'Warnings and model provenance')}</summary><p><b>{r.model}</b></p>{r.warnings.map((w) => <p key={w}>{message(w)}</p>)}<code>input {r.input_sha256}</code></details>}
    {!r && a?.inference && a.inference.status === 'research_only' && <p className="hint">{t('Ringkasan model tersimpan:', 'Saved model summary:')} {String(a.inference.model)} · EF {String(a.inference.ef_model_output_pct ?? '—')}%. {t('Unggah ulang sumber untuk melihat mask.', 'Re-upload the source to see masks.')}</p>}
    {!r && a?.inference?.reason && <p className="warn"><AlertTriangle size={14} />{message(a.inference.reason)}</p>}

    <h3>{t('Jalankan analisis', 'Run an analysis')}</h3>
    <label className="ack"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />{t('Saya menyatakan rekaman ini sudah tanpa identitas pasien dan dipakai untuk riset.', 'I confirm this recording is de-identified and used for research.')}</label>
    <div className="engine">
      <div><b>LIFES-CAMUS</b><span className={h?.cardiac_model?.available ? 'on' : 'off'}>{h?.cardiac_model?.available ? t('siap', 'ready') : t('tidak tersedia', 'unavailable')}</span></div>
      <p>{t('Segmentasi LV, miokard, atrium kiri, cakram Simpson, tanda EF menurun. Apikal A4C/A2C. Di luar ekokardiografi khusus: eksperimental.', 'LV, myocardium and left atrium masks, Simpson disks, reduced-EF flag. Apical A4C/A2C. Experimental outside dedicated echo.')}</p>
      {s.view === 'A4C' && <label className="second">{t('Opsional untuk biplan: berkas A2C pasien yang sama', 'Optional for biplane: A2C file of the same patient')}<input type="file" accept=".mp4,.avi,.dcm" onChange={(e) => s.edit({ second: e.target.files?.[0] ?? null })} />{s.second && <em>{s.second.name}</em>}</label>}
      <button className="run primary" disabled={!ready || !ack || !apical || !h?.cardiac_model?.available} onClick={() => s.runAi('cardiac', ack)}><ScanHeart size={17} />{s.busy === 'ai' ? t('Memproses…', 'Processing…') : t('Skrining fungsi sistolik', 'Screen systolic function')}</button>
      {!apical && <p className="hint">{t('PLAX tidak didukung model ini.', 'PLAX is not supported by this model.')}</p>}
    </div>
    <div className="engine">
      <div><b>EchoNet-Dynamic</b><span className={h?.research_model.available ? 'on' : 'off'}>{h?.research_model.available ? t('siap', 'ready') : t('tidak tersedia', 'unavailable')}</span></div>
      <p>{t('Hanya A4C, ekokardiografi khusus, minimal 64 frame. Bukan LIFES.', 'A4C, dedicated echo, 64+ frames only. Not LIFES.')}</p>
      <button className="run" disabled={!ready || !ack || !echoOk || !h?.research_model.available} onClick={() => s.runAi('echonet', ack)}>{t('Jalankan AI video riset', 'Run research video AI')}</button>
    </div>
    <div className="engine">
      <div><b>LIFES (naskah)</b><span className={h?.model.available ? 'on' : 'off'}>{h?.model.available ? t('siap', 'ready') : t('bobot belum tersedia', 'weights unavailable')}</span></div>
      <p>{message(h?.model.reason ?? '')}</p>
      <button className="run" disabled={!s.file || !!s.busy} onClick={() => s.runAi('lifes', true)}>{t('Periksa inferensi model', 'Check model inference')}</button>
    </div>
  </>;
}

export function SaveBar({ s }: { s: ExamStore }) {
  const t = useText(); const off = !s.analysis;
  return <form className="savebar" onSubmit={(e) => { e.preventDefault(); s.save(); }}>
    <label>{t('Kode pemeriksaan', 'Examination code')}<input value={s.title} maxLength={100} onChange={(e) => s.edit({ title: e.target.value })} /></label>
    <label className="grow">{t('Catatan pemeriksa', 'Reviewer notes')}<textarea value={s.notes} maxLength={2000} rows={2} onChange={(e) => s.edit({ notes: e.target.value })} placeholder={t('Temuan dan keterbatasan…', 'Findings and limitations…')} /></label>
    <label className="reviewed"><input type="checkbox" checked={s.reviewed} onChange={(e) => s.edit({ reviewed: e.target.checked })} />{t('Sudah ditelaah (penanda alur kerja)', 'Reviewed (workflow marker)')}</label>
    <div className="buttons">
      <button type="submit" className="run primary" disabled={off || !!s.busy}><Save size={16} />{s.busy === 'save' ? t('Menyimpan…', 'Saving…') : s.saved ? t('Perbarui', 'Update') : t('Simpan', 'Save')}</button>
      <button type="button" className="run" disabled={!s.saved} onClick={() => s.exportCase('pdf')}><Download size={15} />PDF</button>
      <button type="button" className="run" disabled={!s.saved} onClick={() => s.exportCase('csv')}><Download size={15} />CSV</button>
    </div>
    {s.saved && s.dirty && <p className="hint">{t('Ada perubahan belum disimpan. Ekspor memakai versi tersimpan.', 'Unsaved changes. Exports use the saved version.')}</p>}
  </form>;
}
