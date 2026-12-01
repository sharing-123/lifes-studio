import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Columns2, Minus, MousePointer2, Pause, Play, Plus, RotateCcw, Ruler, Scaling, Spline, Trash2 } from 'lucide-react';
import { Annotator } from '../Annotation';
import { useText } from '../i18n';
import type { ExamStore, Tool } from './useExam';

export function Scanner({ title, detail }: { title: string; detail: string }) {
  return <div className="scanner" role="status"><div className="sector" aria-hidden="true"><i className="beam" /><i className="arc a" /><i className="arc b" /><i className="arc c" /><i className="blip x" /><i className="blip y" /><i className="blip z" /></div><h2>{title}</h2><p>{detail}</p></div>;
}

export function Viewer({ s }: { s: ExamStore }) {
  const t = useText();
  const [tool, setTool] = useState<Tool>('inspect'); const [mm, setMm] = useState(10);
  const [playing, setPlaying] = useState(false); const [zoom, setZoom] = useState(1); const [pan, setPan] = useState({ x: 0, y: 0 });
  const [compare, setCompare] = useState(false); const [flow, setFlow] = useState(false); const [disks, setDisks] = useState(true);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const analysis = s.analysis!; const frames = s.frames; const shown = s.shown;
  const src = shown ? shown.src : analysis.thumbnail;
  const { width, height, frame_count } = analysis.media;
  const phase = s.research?.ed_frame === s.frameIndex ? 'ed' : s.research?.es_frame === s.frameIndex ? 'es' : null;
  const chords = phase && s.overlay && disks ? s.research?.chords?.[phase] : undefined;
  const motion = analysis.motion;
  useEffect(() => { if (!playing || frames.length < 2) return; const timer = setInterval(() => s.seek((s.position + 1) % frames.length), 110); return () => clearInterval(timer); }, [playing, frames.length, s.position]);
  useEffect(() => { setZoom(1); setPan({ x: 0, y: 0 }); setPlaying(false); }, [analysis.media.sha256]);
  const step = (d: number) => { setPlaying(false); s.seek((s.position + d + frames.length) % Math.max(1, frames.length)); };
  const scale = (z: number) => { const next = Math.min(4, Math.max(1, z)); setZoom(next); if (next === 1) setPan({ x: 0, y: 0 }); };
  const annotated = [...new Set(s.annotations.map((a) => a.frame))].sort((a, b) => a - b);
  const tools: [Tool, string, typeof Ruler][] = [['inspect', t('Periksa', 'Inspect'), MousePointer2], ['contour', t('Kontur', 'Contour'), Spline], ['caliper', t('Kaliper', 'Caliper'), Ruler], ['scale', t('Skala', 'Scale'), Scaling]];
  const stage = <Annotator src={src} annotations={s.annotations} setAnnotations={(annotations) => s.edit({ annotations })} tool={tool} frame={s.frameIndex} width={width} height={height} scaleMm={mm} brightness={100} contrast={100} flow={flow && motion && s.frameIndex === motion.from_frame ? motion.vectors : undefined} />;

  return <div className="viewer" onKeyDown={(e) => { const target = e.target as HTMLElement; if (target.closest('input,textarea,select,[role=application]')) return; if (e.key === 'ArrowRight') step(1); if (e.key === 'ArrowLeft') step(-1); if (e.key === '+' || e.key === '=') scale(zoom + 0.5); if (e.key === '-') scale(zoom - 0.5); }}>
    <div className="toolbar" role="toolbar" aria-label={t('Alat anotasi', 'Annotation tools')}>
      {tools.map(([id, label, Icon]) => <button key={id} aria-pressed={tool === id} onClick={() => setTool(id)}><Icon size={16} />{label}</button>)}
      {tool === 'scale' && <label className="mm">mm<input type="number" min="1" max="1000" value={mm} onChange={(e) => setMm(Math.max(1, Math.min(1000, +e.target.value || 1)))} /></label>}
      <span className="spacer" />
      <button onClick={() => scale(zoom - 0.5)} aria-label={t('Perkecil', 'Zoom out')}><Minus size={16} /></button><b className="zoom">{zoom.toFixed(1)}×</b>
      <button onClick={() => scale(zoom + 0.5)} aria-label={t('Perbesar', 'Zoom in')}><Plus size={16} /></button>
      <button onClick={() => scale(1)} aria-label={t('Atur ulang tampilan', 'Reset view')}><RotateCcw size={15} /></button>
      <button disabled={!s.annotations.some((a) => a.frame === s.frameIndex)} onClick={() => s.edit({ annotations: s.annotations.filter((a) => a.frame !== s.frameIndex) })} aria-label={t('Hapus anotasi frame ini', 'Delete annotations on this frame')}><Trash2 size={15} /></button>
    </div>
    <div className={`canvas ${zoom > 1 && tool === 'inspect' ? 'pannable' : ''} ${compare && shown?.original ? 'split' : ''}`} tabIndex={0} aria-label={t('Citra. Panah kiri dan kanan mengganti frame, plus dan minus memperbesar.', 'Image. Left and right arrows change frame, plus and minus zoom.')}
      onPointerDown={(e) => { if (zoom > 1 && tool === 'inspect') { drag.current = { x: e.clientX - pan.x, y: e.clientY - pan.y }; e.currentTarget.setPointerCapture(e.pointerId); } }}
      onPointerMove={(e) => { if (drag.current) setPan({ x: e.clientX - drag.current.x, y: e.clientY - drag.current.y }); }} onPointerUp={() => { drag.current = null; }}>
      {compare && shown?.original && <figure><img src={shown.original} alt={t('Frame asli', 'Original frame')} /><figcaption>{t('Asli', 'Original')}</figcaption></figure>}
      <div className="zoomer" style={{ transform: `translate(${pan.x}px,${pan.y}px) scale(${zoom})` }}>
        <div className="frame-wrap" style={{ maxWidth: Math.min(760, (560 * width) / height) }}>{stage}
          {chords && <svg className="disks" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">{chords.disks.map((c, i) => <line key={i} x1={c[0].x * 1000} y1={c[0].y * 1000} x2={c[1].x * 1000} y2={c[1].y * 1000} style={{ animationDelay: `${i * 35}ms` }} />)}<line className="axis" x1={chords.axis[0].x * 1000} y1={chords.axis[0].y * 1000} x2={chords.axis[1].x * 1000} y2={chords.axis[1].y * 1000} /></svg>}
        </div>
      </div>
      {s.busy === 'ai' && <div className="scan-over" aria-hidden="true"><i /></div>}
      {phase && <span className="phase">{phase === 'ed' ? t('Akhir diastol', 'End-diastole') : t('Akhir sistol', 'End-systole')}</span>}
    </div>
    {frames.length > 1 ? <div className="cine-controls">
      <button onClick={() => setPlaying(!playing)} aria-label={playing ? t('Jeda', 'Pause') : t('Putar', 'Play')}>{playing ? <Pause size={16} /> : <Play size={16} />}</button>
      <button onClick={() => step(-1)} aria-label={t('Frame sebelumnya', 'Previous frame')}><ChevronLeft size={16} /></button>
      <div className="track"><input type="range" min="0" max={frames.length - 1} value={Math.min(s.position, frames.length - 1)} aria-label={t('Pilih frame', 'Choose frame')} aria-valuetext={`frame ${s.frameIndex + 1}`} onChange={(e) => { setPlaying(false); s.seek(+e.target.value); }} />
        <div className="marks" aria-hidden="true">{frames.map((f, i) => <i key={f.index} style={{ left: `${(i / (frames.length - 1)) * 100}%` }} className={f.index === s.research?.ed_frame ? 'ed' : f.index === s.research?.es_frame ? 'es' : annotated.includes(f.index) ? 'note' : ''} />)}</div></div>
      <button onClick={() => step(1)} aria-label={t('Frame berikutnya', 'Next frame')}><ChevronRight size={16} /></button>
      <output>{t('Frame sumber', 'Source frame')} <b>{s.frameIndex + 1}</b> / {frame_count}</output>
    </div> : <p className="still-note">{frames.length ? t('Gambar diam.', 'Still image.') : t('Pratinjau tersimpan. Unggah ulang sumber untuk cine-loop.', 'Saved preview. Re-upload the source for the cine loop.')} Frame {s.frameIndex + 1}.</p>}
    <div className="view-options">
      {s.research && s.research.frames.length > 0 && <div className="segments" role="group" aria-label={t('Tampilan citra', 'Image display')}><button aria-pressed={!s.overlay} onClick={() => s.setOverlay(false)}>{t('Asli', 'Original')}</button><button aria-pressed={s.overlay} onClick={() => s.setOverlay(true)}>{t('Overlay AI', 'AI overlay')}</button></div>}
      {s.overlay && shown?.original && <button aria-pressed={compare} onClick={() => setCompare(!compare)}><Columns2 size={15} />{t('Banding berdampingan', 'Side by side')}</button>}
      {s.research?.chords?.ed && <button aria-pressed={disks} onClick={() => setDisks(!disks)}>{t('Cakram Simpson', 'Simpson disks')}</button>}
      {motion && <button aria-pressed={flow} onClick={() => { setFlow(!flow); if (!flow) s.jump(motion.from_frame); }}>{t('Vektor gerak', 'Motion vectors')}</button>}
      {s.research?.contours.some((c) => c.frame === s.frameIndex) && <button className="accent" onClick={() => { if (s.copyContour()) setTool('inspect'); }}>{t('Salin kontur model untuk koreksi', 'Copy model contour to edit')}</button>}
      {annotated.length > 0 && <span className="jumps">{t('Beranotasi:', 'Annotated:')}{annotated.map((i) => <button key={i} aria-current={i === s.frameIndex || undefined} onClick={() => s.jump(i)}>{i + 1}</button>)}</span>}
    </div>
  </div>;
}
