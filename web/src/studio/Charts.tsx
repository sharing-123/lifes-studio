import { useState } from 'react';
import { useText } from '../i18n';
import type { Segment, Units, ViewMeasure } from '../api';
import { fmt } from './Plate';

export function VolumeCurve({ view, block, units, onFrame }: { view: string; block: ViewMeasure; units: Units; onFrame?: (index: number) => void }) {
  const t = useText(); const [hover, setHover] = useState<number | null>(null);
  const points = block.curve.filter((p) => p.volume != null) as { index: number; volume: number }[];
  if (points.length < 2) return null;
  const top = Math.max(...points.map((p) => p.volume)) * 1.08, low = Math.min(...points.map((p) => p.volume)) * 0.85;
  const first = points[0].index, span = Math.max(1, points[points.length - 1].index - first);
  const x = (i: number) => 44 + ((i - first) / span) * 540, y = (v: number) => 168 - ((v - low) / Math.max(1e-6, top - low)) * 148;
  const nearest = (index: number) => points.reduce((a, b) => (Math.abs(b.index - index) < Math.abs(a.index - index) ? b : a));
  const active = hover == null ? null : nearest(hover);
  return <article className="chart"><h4>{t('Kurva volume', 'Volume curve')} {view}<small>{t('satu bidang', 'single plane')}</small></h4>
    <svg viewBox="0 0 600 196" role="img" aria-label={`${t('Volume ventrikel kiri per frame', 'LV volume per frame')} ${view}`} onPointerLeave={() => setHover(null)}
      onPointerMove={(e) => { const box = e.currentTarget.getBoundingClientRect(); setHover(first + ((((e.clientX - box.left) / box.width) * 600 - 44) / 540) * span); }} onClick={() => active && onFrame?.(active.index)}>
      {[0, 0.5, 1].map((f) => { const v = low + (top - low) * f; return <g key={f} className="grid-line"><line x1="44" x2="584" y1={y(v)} y2={y(v)} /><text x="38" y={y(v) + 4} textAnchor="end">{fmt(v, 0)}</text></g>; })}
      <path className="fill" d={`M${x(points[0].index)},168 ${points.map((p) => `L${x(p.index)},${y(p.volume)}`).join(' ')} L${x(points[points.length - 1].index)},168Z`} />
      <polyline className="line" pathLength={1} points={points.map((p) => `${x(p.index)},${y(p.volume)}`).join(' ')} />
      {([['ED', block.ed_frame], ['ES', block.es_frame]] as const).map(([name, index]) => { const p = nearest(index); return <g key={name} className={`mark ${name.toLowerCase()}`}><line x1={x(p.index)} x2={x(p.index)} y1="20" y2="168" /><circle cx={x(p.index)} cy={y(p.volume)} r="5" /><text x={Math.min(548, Math.max(80, x(p.index)))} y={name === 'ED' ? 12 : 26} textAnchor="middle">{name} {fmt(p.volume)}</text></g>; })}
      {active && <g className="probe"><line x1={x(active.index)} x2={x(active.index)} y1="20" y2="168" /><circle cx={x(active.index)} cy={y(active.volume)} r="4" /></g>}
      <text x="314" y="190" textAnchor="middle" className="axis-name">{active ? `${t('frame', 'frame')} ${active.index + 1}: ${fmt(active.volume, 2)} ${units.volume}` : `${t('frame sumber', 'source frame')} · ${units.volume}`}</text>
    </svg></article>;
}

export function DiskProfile({ view, block, units, disk, onDisk }: { view: string; block: ViewMeasure; units: Units; disk: number | null; onDisk: (n: number | null) => void }) {
  const t = useText(); const top = Math.max(...block.ed.diameters, ...block.es.diameters, 1);
  const shown = disk ?? 10;
  return <article className="chart"><h4>{t('Diameter 20 cakram', '20 disk diameters')} {view}<small>{t('basal → apeks', 'base → apex')}</small></h4>
    <div className="profile" onPointerLeave={() => onDisk(null)}>{block.ed.diameters.map((d, i) => <button key={i} className={disk === i ? 'on' : ''} onPointerEnter={() => onDisk(i)} onFocus={() => onDisk(i)} onClick={() => onDisk(i)} aria-label={`${t('Cakram', 'Disk')} ${i + 1}: ED ${fmt(d)}, ES ${fmt(block.es.diameters[i])} ${units.length}`}><i className="ed" style={{ height: `${(d / top) * 100}%` }} /><i className="es" style={{ height: `${((block.es.diameters[i] ?? 0) / top) * 100}%` }} /></button>)}</div>
    <p className="readout"><b>#{shown + 1}</b> ED {fmt(block.ed.diameters[shown], 2)} → ES {fmt(block.es.diameters[shown], 2)} {units.length}<span>{block.ed.diameters[shown] ? `Δ ${fmt(((block.ed.diameters[shown] - block.es.diameters[shown]) / block.ed.diameters[shown]) * 100)}%` : ''}</span></p></article>;
}

const LEVEL: Record<string, [string, string]> = { basal: ['basal', 'basal'], mid: ['tengah', 'mid'], apical: ['apikal', 'apical'] };
const WALL: Record<string, [string, string]> = { septal: ['septal', 'septal'], lateral: ['lateral', 'lateral'], inferior: ['inferior', 'inferior'], anterior: ['anterior', 'anterior'], left: ['kiri', 'left'], right: ['kanan', 'right'] };

export function Segments({ view, segments, units }: { view: string; segments: Segment[]; units: Units }) {
  const t = useText();
  return <article className="chart segments-table"><h4>{t('Enam segmen', 'Six segments')} {view}<small>{t('deskriptif, belum divalidasi', 'descriptive, not validated')}</small></h4>
    <table><thead><tr><th>{t('Segmen', 'Segment')}</th><th>{t('Gerak ke dalam', 'Inward motion')}</th><th>{t('Tebal ED → ES', 'Thickness ED → ES')}</th><th>{t('Penebalan', 'Thickening')}</th></tr></thead>
      <tbody>{segments.map((s) => { const motion = s.radial_shortening_pct; return <tr key={s.wall + s.level}><th>{t(...(WALL[s.wall] ?? WALL.left))} {t(...LEVEL[s.level])}</th>
        <td><span className="bar"><i className={motion != null && motion < 15 ? 'low' : ''} style={{ width: `${Math.max(0, Math.min(100, (motion ?? 0) * 2))}%` }} /></span>{fmt(motion)}%</td>
        <td>{fmt(s.thickness_ed)} → {fmt(s.thickness_es)} {units.length}</td><td>{fmt(s.thickening_pct)}%</td></tr>; })}</tbody></table></article>;
}
