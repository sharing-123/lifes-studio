import { useText } from '../i18n';
import type { Keyframe, PhaseMeasure, Point, Units } from '../api';

export type Layers = { contour: boolean; disks: boolean; diameters: boolean; wall: boolean };
type Props = { view: string; phase: 'ED' | 'ES' | 'STILL'; data: PhaseMeasure; image?: Keyframe; ghost?: PhaseMeasure; units: Units; layers: Layers; disk: number | null; onDisk: (n: number | null) => void; frame: number };

export const fmt = (value: number | null | undefined, digits = 1) => (value == null || !Number.isFinite(value) ? '—' : value.toLocaleString('id-ID', { minimumFractionDigits: digits, maximumFractionDigits: digits }));
const mid = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export function Plate({ view, phase, data, image, ghost, units, layers, disk, onDisk, frame }: Props) {
  const t = useText();
  const w = image?.width ?? 600, h = image?.height ?? 600, size = Math.max(w, h) / 38;
  const px = (p: Point) => ({ x: p.x * w, y: p.y * h });
  const path = (points: Point[]) => (points.length ? `M${points.map((p) => `${(p.x * w).toFixed(1)},${(p.y * h).toFixed(1)}`).join('L')}Z` : '');
  const [base, apex] = data.axis.map(px);
  const named: [number, string, number][] = [[2, t('basal', 'basal'), data.basal_diameter], [10, t('tengah', 'mid'), data.mid_diameter], [16, t('apikal', 'apical'), data.apical_diameter]];
  const tag = (x: number, y: number, text: string, anchor: 'start' | 'end' | 'middle' = 'start', kind = '') => {
    const width = text.length * size * 0.56 + size * 0.7; const left = anchor === 'start' ? x : anchor === 'end' ? x - width : x - width / 2;
    const safe = Math.min(Math.max(left, 4), w - width - 4);
    return <g className={`tag ${kind}`} transform={`translate(${safe},${Math.min(Math.max(y, size * 1.4), h - 4)})`}><rect y={-size * 1.08} width={width} height={size * 1.5} rx={size * 0.2} /><text x={size * 0.35} y={0} fontSize={size}>{text}</text></g>;
  };
  const hovered = disk != null ? data.chords[disk]?.map(px) : undefined;
  return <figure className={`plate ${phase.toLowerCase()}`}>
    <figcaption><b>{view} · {phase === 'ED' ? t('akhir diastol', 'end-diastole') : phase === 'ES' ? t('akhir sistol', 'end-systole') : t('gambar diam', 'still image')}</b><span>{t('frame', 'frame')} {frame + 1}</span></figcaption>
    <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`${view} ${phase}: ${t('volume', 'volume')} ${fmt(data.volume)} ${units.volume}, ${t('sumbu panjang', 'long axis')} ${fmt(data.length)} ${units.length}`} onPointerLeave={() => onDisk(null)}>
      {image ? <image href={image.src} width={w} height={h} /> : <><rect width={w} height={h} className="void" /><text x={w / 2} y={h - size} fontSize={size} textAnchor="middle" className="faint">{t('Citra tidak disimpan', 'Image not stored')}</text></>}
      {ghost && layers.contour && <path className="ghost" d={path(ghost.outlines.lv)} />}
      {layers.contour && <><path className="epi" d={path(data.outlines.epi)} /><path className="atrium" d={path(data.outlines.la)} /><path className="cavity" d={path(data.outlines.lv)} pathLength={1} /></>}
      {layers.disks && data.chords.map((c, i) => { const [a, b] = c.map(px); return <g key={i} onPointerEnter={() => onDisk(i)} onClick={() => onDisk(i)}><line className={`disk ${disk === i ? 'on' : ''}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} /><line className="hit" x1={a.x} y1={a.y} x2={b.x} y2={b.y} strokeWidth={size * 0.9} /></g>; })}
      <g className="axis"><line x1={base.x} y1={base.y} x2={apex.x} y2={apex.y} /><circle cx={base.x} cy={base.y} r={size * 0.22} /><circle cx={apex.x} cy={apex.y} r={size * 0.22} /></g>
      {tag(apex.x + size, apex.y - size * 0.7, `L ${fmt(data.length)} ${units.length}`, 'start', 'gold')}
      {layers.diameters && named.map(([index, label, value]) => { const chord = data.chords[index]; if (!chord) return null; const [a, b] = chord.map(px); const x = Math.min(w - 4, Math.max(a.x, b.x) + size * 3.2); const end = a.x > b.x ? a : b; return <g key={index} className="caliper"><line x1={a.x} y1={a.y} x2={b.x} y2={b.y} /><circle cx={a.x} cy={a.y} r={size * 0.18} /><circle cx={b.x} cy={b.y} r={size * 0.18} /><polyline points={`${end.x},${end.y} ${x},${end.y}`} />{tag(x, end.y + size * 0.4, `D ${label} ${fmt(value)}`)}</g>; })}
      {layers.wall && [2, 10, 16].map((index) => { const chord = data.chords[index], wall = data.walls[index]; if (!chord || !wall) return null; const [a, b] = chord.map(px); const centre = mid(a, b); return <g key={index} className="wall">{[a, b].map((end, side) => (wall[side] > 0 ? <g key={side}>{tag(end.x + (end.x < centre.x ? -size * 0.6 : size * 0.6), end.y - size * 1.2, `${t('dd', 'wall')} ${fmt(wall[side])}`, end.x < centre.x ? 'end' : 'start', 'rose')}</g> : null))}</g>; })}
      {!units.volume.startsWith('px') && tag(4, size * 1.5, `V ${fmt(data.volume)} ${units.volume}`, 'start', 'gold')}
      {tag(4, size * 3.3, `${t('Luas', 'Area')} ${fmt(data.area)} ${units.area}`)}
      {data.atrium_area > 0 && tag(4, h - size * 0.6, `LA ${fmt(data.atrium_area)} ${units.area}`, 'start', 'blue')}
      {hovered && tag((hovered[0].x + hovered[1].x) / 2, hovered[0].y - size * 0.5, `#${disk! + 1} · ${fmt(data.diameters[disk!], 2)} ${units.length}`, 'middle', 'gold live')}
    </svg>
  </figure>;
}
