import { useEffect, useState } from 'react';
import { api } from '../api';
import { useText } from '../i18n';

type Metric = { value: number; low?: number; high?: number };
export type Card = {
  name: string; trained: string; dataset: string; split: Record<string, number>; models: { file: string; encoder: string }[];
  segmentation: Record<string, Record<'dice' | 'iou' | 'precision' | 'recall' | 'accuracy', Metric>>;
  view: Record<string, Metric>; ef: { mae: Metric; bias: Metric; loa: [number, number]; r: Metric; pairs: [number, number][] };
  detection: { cutoff: string; positives: number; negatives: number; metrics: Record<string, Metric>; confusion: { tp: number; fp: number; tn: number; fn: number }; roc: [number, number][] }[];
  robustness?: { condition: string; lv_dice: number; ef_mae: number }[]; notes: string[];
  primary_cutoff?: string; end_to_end?: { n: number; mae: Metric; bias: Metric; r: Metric; detection: Card['detection'] };
  selective?: (Card['detection'][number] & { coverage: number })[]; subgroups?: { name: string; n: number; ef_mae: number; detection: Card['detection'] }[];
  previous?: { name: string; n: number; detection: { cutoff: string; metrics: Record<string, Metric> }[] };
};
const NAMES: Record<string, [string, string]> = { lv: ['Rongga ventrikel kiri', 'LV cavity'], myo: ['Miokardium', 'Myocardium'], la: ['Atrium kiri', 'Left atrium'], accuracy: ['Akurasi', 'Accuracy'], precision: ['Presisi', 'Precision'], recall: ['Recall / sensitivitas', 'Recall / sensitivity'], specificity: ['Spesifisitas', 'Specificity'], npv: ['Nilai prediksi negatif', 'Negative predictive value'], f1: ['F1', 'F1'], auroc: ['AUROC', 'AUROC'], dice: ['Dice', 'Dice'], iou: ['IoU', 'IoU'] };

export function Validation() {
  const t = useText(); const [card, setCard] = useState<Card | null>(null); const [error, setError] = useState('');
  useEffect(() => { api<Card>('/research/model-card').then(setCard).catch((e) => setError(e.message || 'unavailable')); }, []);
  if (error) return <p className="empty validation">{t('Kartu model belum tersedia.', 'Model card unavailable.')} {error}</p>;
  if (!card) return <p className="empty validation" role="status">{t('Memuat hasil uji…', 'Loading evaluation…')}</p>;
  const label = (k: string) => (NAMES[k] ? t(...NAMES[k]) : k);
  const bar = (m: Metric) => <><div className={`meter ${m.value >= 0.85 ? 'meets' : 'below'}`}><i style={{ width: `${m.value * 100}%` }} /><u /></div><b>{(m.value * 100).toFixed(1)}%</b><small>{m.low != null ? `95% CI ${(m.low * 100).toFixed(1)}–${(m.high! * 100).toFixed(1)}` : ''}</small></>;
  const rows = (m: Record<string, Metric>) => <ul className="metrics">{Object.entries(m).map(([k, v]) => <li key={k}><span>{label(k)}</span>{bar(v)}</li>)}</ul>;
  const primary = (cutoff: string) => cutoff === card.primary_cutoff;
  const ordered = [...card.detection].sort((a, b) => Number(primary(b.cutoff)) - Number(primary(a.cutoff)));
  const auto = card.end_to_end; const autoMain = auto?.detection.find((d) => primary(d.cutoff));
  return <div className="validation">
    <div className="intro"><h2>{card.name}</h2><p>{card.dataset}. {card.split.cross_validation ? <><b>{t('Validasi silang 5 lipatan', '5-fold cross-validation')}, {card.split.cross_validation} {t('pasien', 'patients')}</b></> : <>{t('Split pasien resmi', 'Official patient split')}: {card.split.training} {t('latih', 'train')}, {card.split.validation} {t('validasi', 'validation')}, <b>{card.split.testing} {t('uji', 'test')}</b></>}. {t('Garis emas pada bilah menandai 85%.', 'The gold tick on each bar marks 85%.')}</p></div>
    <div className="grid">
      {ordered.map((d) => <article key={d.cutoff}><h3>{t('Deteksi EF menurun', 'Reduced-EF detection')} {d.cutoff}{primary(d.cutoff) ? ` · ${t('utama', 'primary')}` : ''}</h3><p className="hint">{d.positives} {t('positif', 'positive')} / {d.negatives} {t('negatif', 'negative')}</p>{rows(d.metrics)}
        <div className="pair"><svg viewBox="-12 -6 124 124" role="img" aria-label={`ROC ${d.cutoff}`}><rect width="100" height="100" /><line x1="0" y1="100" x2="100" y2="0" /><polyline points={d.roc.map(([f, s]) => `${f * 100},${100 - s * 100}`).join(' ')} /><text x="50" y="112">1 − {t('spesifisitas', 'specificity')}</text></svg>
          <table><caption>{t('Matriks kebingungan', 'Confusion matrix')}</caption><thead><tr><td /><th>AI +</th><th>AI −</th></tr></thead><tbody><tr><th>{t('Rujukan', 'Ref')} +</th><td className="good">{d.confusion.tp}</td><td>{d.confusion.fn}</td></tr><tr><th>{t('Rujukan', 'Ref')} −</th><td>{d.confusion.fp}</td><td className="good">{d.confusion.tn}</td></tr></tbody></table></div></article>)}
      <article><h3>{t('Pengenalan pandangan A2C/A4C', 'View recognition A2C/A4C')}</h3>{rows(card.view)}</article>
      {Object.entries(card.segmentation).map(([k, m]) => <article key={k}><h3>{t('Segmentasi', 'Segmentation')}: {label(k)}</h3>{rows(m)}</article>)}
      <article><h3>{t('Estimasi LVEF', 'LVEF estimation')}</h3><dl><div><dt>MAE</dt><dd>{card.ef.mae.value.toFixed(1)} {t('poin', 'points')}</dd></div><div><dt>Bias</dt><dd>{card.ef.bias.value.toFixed(1)}</dd></div><div><dt>{t('Batas kesepakatan 95%', '95% limits of agreement')}</dt><dd>{card.ef.loa[0].toFixed(1)} … {card.ef.loa[1].toFixed(1)}</dd></div><div><dt>Pearson r</dt><dd>{card.ef.r.value.toFixed(3)}</dd></div></dl>
        <svg className="scatter" viewBox="-14 -6 128 126" role="img" aria-label={t('EF rujukan terhadap EF model', 'Reference EF against model EF')}><rect width="100" height="100" /><line x1="0" y1="100" x2="100" y2="0" />{card.ef.pairs.map(([ref, est], i) => <circle key={i} cx={ref} cy={100 - est} r="1.6" />)}<text x="50" y="114">{t('EF rujukan (%)', 'Reference EF (%)')}</text></svg></article>
      {auto && autoMain && <article><h3>{t('Alur otomatis penuh', 'Fully automatic pipeline')} {autoMain.cutoff}</h3><p className="hint">{t('Frame ED/ES dipilih otomatis, seperti di aplikasi.', 'ED/ES frames picked automatically, as in the app.')} n={auto.n}, EF MAE {auto.mae.value.toFixed(1)}</p>{rows(autoMain.metrics)}</article>}
      {card.selective?.map((d) => <article key={`z${d.cutoff}`}><h3>{t('Dengan zona abu-abu', 'With grey zone')} {d.cutoff}</h3><p className="hint">{t('Diputuskan', 'Decided')} {(d.coverage * 100).toFixed(1)}% · {t('sisanya dirujuk konfirmasi', 'the rest is referred for confirmation')}</p>{rows(d.metrics)}</article>)}
      {card.subgroups && <article><h3>{t('Menurut mutu citra', 'By image quality')}</h3><table><thead><tr><th>{t('Kelompok', 'Group')}</th><th>n</th><th>EF MAE</th><th>AUROC &lt;50%</th></tr></thead><tbody>{card.subgroups.map((g) => <tr key={g.name}><th>{g.name}</th><td>{g.n}</td><td>{g.ef_mae.toFixed(1)}</td><td>{((g.detection.find((d) => d.cutoff === '<50%')?.metrics.auroc.value ?? 0) * 100).toFixed(1)}%</td></tr>)}</tbody></table></article>}
      {card.previous && <article><h3>{t('Hasil versi 1 (uji sekali)', 'Version 1 result (single test)')}</h3><p className="hint">{card.previous.n} {t('pasien uji; tetap dicatat.', 'test patients; kept on record.')}</p><table><thead><tr><th>EF</th><th>{t('Akurasi', 'Accuracy')}</th><th>Sens.</th><th>Spes.</th><th>AUROC</th></tr></thead><tbody>{card.previous.detection.map((d) => <tr key={d.cutoff}><th>{d.cutoff}</th>{['accuracy', 'recall', 'specificity', 'auroc'].map((k) => <td key={k}>{(d.metrics[k].value * 100).toFixed(1)}</td>)}</tr>)}</tbody></table></article>}
      {card.robustness && <article><h3>{t('Ketahanan terhadap citra mutu rendah (simulasi)', 'Robustness to degraded images (simulated)')}</h3><table><thead><tr><th>{t('Kondisi', 'Condition')}</th><th>LV Dice</th><th>EF MAE</th></tr></thead><tbody>{card.robustness.map((r) => <tr key={r.condition}><th>{r.condition}</th><td>{(r.lv_dice * 100).toFixed(1)}%</td><td>{r.ef_mae.toFixed(1)}</td></tr>)}</tbody></table><p className="hint">{t('Simulasi digital, bukan validasi pada USG konveks.', 'Digital simulation, not validation on convex ultrasound.')}</p></article>}
    </div>
    <ul className="limits">{card.notes.map((n) => <li key={n}>{n}</li>)}</ul>
  </div>;
}
