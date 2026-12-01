import { useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { useText } from '../i18n';
import { api, type Research } from '../api';
import type { ExamStore } from './useExam';
import { advise } from './advice';
import { fmt, Plate, type Layers } from './Plate';
import { DiskProfile, Segments, VolumeCurve } from './Charts';
import { LiveCine } from './LiveCine';
import type { Card } from './Validation';
import './report.css';

const CUTS = ['≤40%', '<45%', '<50%'];

function Scale({ result }: { result: Research }) {
  const t = useText(); const ef = result.ef_model_output_pct; const at = (v: number) => `${(Math.min(80, Math.max(0, v)) / 80) * 100}%`;
  return <div className="ef-scale" aria-label={t('Posisi estimasi pada skala fraksi ejeksi', 'Estimate on the ejection fraction scale')}>
    <div className="zones"><span style={{ width: '50.6%' }}>≤40 {t('menurun', 'reduced')}</span><span style={{ width: '11.9%' }}>41–49</span><span style={{ width: '37.5%' }}>≥50 {t('tidak menurun', 'preserved')}</span></div>
    {result.ef_by_model?.map((v, i) => <i key={i} className="dot" style={{ left: at(v) }} title={`${t('Anggota ansambel', 'Ensemble member')} ${i + 1}: ${v}%`} />)}
    {ef != null && <b className="needle" style={{ left: at(ef) }}><em>{fmt(ef)}%</em></b>}
    <div className="ticks">{[0, 20, 40, 50, 60, 80].map((v) => <span key={v} style={{ left: at(v) }}>{v}</span>)}</div>
  </div>;
}

export function Report({ s, result }: { s: ExamStore; result: Research }) {
  const t = useText(); const [layers, setLayers] = useState<Layers>({ contour: true, disks: true, diameters: true, wall: false });
  const [disk, setDisk] = useState<number | null>(null); const [card, setCard] = useState<Card | null>(null);
  useEffect(() => { api<Card>('/research/model-card').then(setCard).catch(() => setCard(null)); }, []);
  const quant = result.quant; const ef = result.ef_model_output_pct; const category = result.screening?.category ?? 'indeterminate';
  const advice = advise(category, result.output_plausible ? ef : null, s.clinic, t);
  const views = Object.entries(quant?.views ?? {}); const units = quant?.units ?? { length: 'px', area: 'px²', volume: 'px³' };
  const mainCut = category === 'reduced' ? '≤40%' : '<50%'; const tested = card?.detection.find((d) => d.cutoff === mainCut);
  const spread = result.ef_by_model?.length ? [Math.min(...result.ef_by_model), Math.max(...result.ef_by_model)] : null;
  const numbers: [string, string, string][] = quant?.volumes ? [

    ...(quant.calibrated ? ([['EDV', fmt(quant.volumes.edv), units.volume], ['ESV', fmt(quant.volumes.esv), units.volume], [t('Isi sekuncup', 'Stroke volume'), fmt(quant.volumes.sv), units.volume]] as [string, string, string][]) : []),
    [t('EF geometrik cakram', 'Geometric disk EF'), fmt(quant.ef_geometric), '%'],
    ...views.flatMap(([name, v]): [string, string, string][] => [[`FAC ${name}`, fmt(v.fac_pct), '%'], [`${t('Pemendekan sumbu', 'Long-axis shortening')} ${name}`, fmt(v.long_axis_shortening_pct), '%']])] : [];
  return <section className={`report tone-${advice.tone}`} id="laporan" aria-label={t('Laporan skrining', 'Screening report')}>
    <header className="verdict">
      <div className="figure"><span>{t('Estimasi fraksi ejeksi ventrikel kiri', 'Estimated left-ventricular ejection fraction')}</span><strong>{ef == null || !result.output_plausible ? '—' : fmt(ef)}<small>%</small></strong>
        {spread && result.output_plausible && <span>{t('antar-model', 'between models')} {fmt(spread[0])}–{fmt(spread[1])}%{card && result.second_view_used ? ` · ${t('galat rata-rata uji', 'mean test error')} ±${fmt(card.ef.mae.value)}` : ''}</span>}</div>
      <div className="say"><h2>{advice.headline}</h2><p>{result.screening && t(result.screening.label, result.screening.label_en)}</p>
        {result.output_plausible && <Scale result={result} />}
        <ul className="chips"><li>{result.second_view_used ? t('Biplan A4C + A2C', 'Biplane A4C + A2C') : t('Satu pandangan', 'Single view')}</li><li>{t('Keyakinan segmentasi', 'Segmentation confidence')} {fmt((result.segmentation_confidence ?? 0) * 100, 0)}%</li>{result.models_used ? <li>{result.models_used} {t('model', 'models')}</li> : null}<li>{quant?.calibrated ? `${t('Terkalibrasi', 'Calibrated')} ${fmt(quant.mm_per_pixel, 3)} mm/px` : t('Belum terkalibrasi: ukuran dalam piksel', 'Uncalibrated: sizes in pixels')}</li>
          {result.demo?.reference_ef != null && <li className="ref">{t('EF rujukan pakar', 'Expert reference EF')} {fmt(result.demo.reference_ef, 0)}%{ef != null ? ` · ${t('selisih', 'difference')} ${ef - result.demo.reference_ef > 0 ? '+' : ''}${fmt(ef - result.demo.reference_ef)}` : ''}</li>}</ul>
        {!!result.domain_notes?.length && <ul className="domain">{result.domain_notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      </div>
      <div className="actions no-print"><button className="run primary" disabled={!!s.busy} onClick={() => s.savePdf()}><Download size={15} />{t('Unduh PDF', 'Download PDF')}</button><button className="run" onClick={() => window.print()}><Printer size={15} />{t('Cetak', 'Print')}</button></div>
    </header>

    {result.probabilities && Object.keys(result.probabilities).length > 0 && <div className="odds">{CUTS.filter((c) => result.probabilities![c]).map((c) => { const p = result.probabilities![c]; return <article key={c} className={p.zone}><h4>P(EF {c})</h4><strong>{fmt(p.probability * 100)}%</strong><div className="meter"><i style={{ width: `${p.probability * 100}%` }} /><u style={{ left: `${p.threshold * 100}%` }} /></div><small>{p.zone === 'indeterminate' ? t('Zona abu-abu: konfirmasi', 'Grey zone: confirm') : p.zone === 'positive' ? t('Positif tegas', 'Clearly positive') : t('Negatif tegas', 'Clearly negative')}</small></article>; })}</div>}

    {numbers.length > 0 && <div className="numbers">{numbers.map(([name, value, unit]) => <div key={name}><span>{name}</span><b>{value}</b><small>{unit}</small></div>)}</div>}

    {Object.keys(quant?.stills ?? {}).length > 0 && <>
      <div className="block-head"><h3>{t('Anotasi otomatis gambar diam', 'Automatic still-image annotation')}</h3></div>
      <p className="legend">{t('Fraksi ejeksi memerlukan video bergerak; gambar diam hanya diukur.', 'Ejection fraction needs a moving clip; a still picture is only measured.')}</p>
      <div className="plates">{Object.entries(quant!.stills!).map(([name, data]) => <Plate key={name} view={name} phase="STILL" data={data} image={result.keyframes?.find((k) => k.view === name)} units={units} layers={layers} disk={disk} onDisk={setDisk} frame={0} />)}</div>
    </>}

    {views.length > 0 && <>
      <div className="block-head"><h3>{t('Plat anotasi frame kunci', 'Annotated key frames')}</h3><div className="segments no-print" role="group" aria-label={t('Lapisan anotasi', 'Annotation layers')}>{([['contour', t('Kontur', 'Contours')], ['disks', t('Cakram', 'Disks')], ['diameters', t('Diameter', 'Diameters')], ['wall', t('Tebal dinding', 'Wall')]] as [keyof Layers, string][]).map(([key, label]) => <button key={key} aria-pressed={layers[key]} onClick={() => setLayers({ ...layers, [key]: !layers[key] })}>{label}</button>)}</div></div>
      <p className="legend"><span className="lv">{t('Rongga LV', 'LV cavity')}</span><span className="epi">{t('Tepi epikard', 'Epicardium')}</span><span className="la">{t('Atrium kiri', 'Left atrium')}</span><span className="prior">{t('Kontur ED pada plat ES', 'ED outline on ES plate')}</span></p>
      <div className="plates">{views.flatMap(([name, v]) => (['ED', 'ES'] as const).map((phase) => <Plate key={name + phase} view={name} phase={phase} data={phase === 'ED' ? v.ed : v.es} ghost={phase === 'ES' ? v.ed : undefined} image={result.keyframes?.find((k) => k.view === name && k.phase === phase)} units={units} layers={layers} disk={disk} onDisk={setDisk} frame={phase === 'ED' ? v.ed_frame : v.es_frame} />))}</div>
      <LiveCine result={result} />
      <div className="charts">{views.map(([name, v], n) => <div key={name}><VolumeCurve view={name} block={v} units={units} onFrame={n === 0 && s.research ? (i) => { s.jump(i); document.querySelector('.stage-panel')?.scrollIntoView({ block: 'start' }); } : undefined} /><DiskProfile view={name} block={v} units={units} disk={disk} onDisk={setDisk} /><Segments view={name} segments={v.segments} units={units} /></div>)}</div>
    </>}

    <div className="advice">
      <div><h3>{t('Rekomendasi langkah berikut', 'Recommended next steps')}</h3><ol>{advice.steps.map((x) => <li key={x}>{x}</li>)}</ol><p className="hint">{advice.basis}</p></div>
      <aside><details><summary>{t('Opsional: gejala dan NT-proBNP mempertajam saran', 'Optional: symptoms and NT-proBNP sharpen the advice')}</summary>
        <label>{t('Gejala/tanda gagal jantung', 'Heart failure symptoms/signs')}<span className="segments">{([['yes', t('Ada', 'Present')], ['no', t('Tidak', 'Absent')], ['unknown', t('Belum dinilai', 'Unknown')]] as const).map(([v, label]) => <button type="button" key={v} aria-pressed={s.clinic.symptoms === v} onClick={() => s.setClinic({ ...s.clinic, symptoms: v })}>{label}</button>)}</span></label>
        <label>NT-proBNP (pg/mL)<input inputMode="decimal" value={s.clinic.ntprobnp} maxLength={8} onChange={(e) => s.setClinic({ ...s.clinic, ntprobnp: e.target.value })} placeholder={t('opsional', 'optional')} /></label>
        <p className="hint">{t('Ikut tersimpan dan tercetak pada PDF.', 'Saved with the case and printed in the PDF.')}</p>
      </details></aside>
    </div>

    {tested && !result.second_view_used && <p className="domain">{t('Angka keandalan di bawah ini diukur pada dua pandangan (biplan). Hasil satu pandangan belum dievaluasi dan lebih lemah.', 'The reliability figures below were measured with two views (biplane). Single-view results were not evaluated and are weaker.')}</p>}
    {tested && <div className="trust"><h3>{t('Seberapa dapat dipercaya', 'How far to trust it')} <small>{mainCut}, {card!.split.cross_validation ? `${card!.split.cross_validation} ${t('pasien, validasi silang', 'patients, cross-validation')}` : `${card!.split.testing} ${t('pasien uji', 'test patients')}`}</small></h3>
      <dl>{(['recall', 'specificity', 'precision', 'accuracy', 'auroc'] as const).map((k) => <div key={k}><dt>{({ recall: t('Sensitivitas', 'Sensitivity'), specificity: t('Spesifisitas', 'Specificity'), precision: t('Presisi', 'Precision'), accuracy: t('Akurasi', 'Accuracy'), auroc: 'AUROC' })[k]}</dt><dd>{fmt(tested.metrics[k].value * 100)}%</dd><small>95% CI {fmt((tested.metrics[k].low ?? 0) * 100)}–{fmt((tested.metrics[k].high ?? 0) * 100)}</small></div>)}</dl></div>}
    <details className="limits-block"><summary>{t('Batas hasil dan asal model', 'Limits and model provenance')}</summary><ul>{result.warnings.map((w) => <li key={w}>{w}</li>)}</ul><p>{result.model} · {t('estimator', 'estimator')}: {result.ef_estimator ?? result.ef_method ?? '—'} · SHA-256 {result.input_sha256.slice(0, 16)}…</p></details>
  </section>;
}
