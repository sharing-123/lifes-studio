import { useEffect, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { useText } from '../i18n';
import type { Research } from '../api';
import { fmt } from './Plate';

export function LiveCine({ result }: { result: Research }) {
  const t = useText(); const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches);
  const frames = result.frames ?? []; const block = result.view ? result.quant?.views[result.view] : undefined;
  useEffect(() => { if (!playing || frames.length < 2) return; const timer = setInterval(() => setAt((n) => (n + 1) % frames.length), 90); return () => clearInterval(timer); }, [playing, frames.length]);
  const frame = frames[at % Math.max(1, frames.length)];
  if (!block || frames.length < 2 || !frame?.original) return null;
  const before = frames[(at + frames.length - 1) % frames.length];
  const contour = result.contours.find((c) => c.frame === frame.index);
  const volume = block.curve.find((p) => p.index === frame.index)?.volume ?? null;
  const top = Math.max(...block.curve.map((p) => p.volume ?? 0), 1);
  const phase = frame.index === block.ed_frame ? 'ED' : frame.index === block.es_frame ? 'ES' : '';
  return <div className="livecine">
    <div className="screen"><img src={before?.original ?? frame.original} alt="" aria-hidden="true" />

      <img key={frame.index} className={playing ? 'blend' : ''} src={frame.original} alt={t('Cine-loop dengan jejak rongga ventrikel kiri', 'Cine loop with the traced left ventricular cavity')} />
      {contour && <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true"><polygon points={contour.points.map((p) => `${p.x},${p.y}`).join(' ')} /></svg>}
      {phase && <span className={`phase ${phase.toLowerCase()}`}>{phase}</span>}
    </div>
    <div className="gauge"><h4>{t('Volume langsung', 'Live volume')} {result.view}</h4><strong>{fmt(volume)}<small>{result.quant!.units.volume}</small></strong>
      <div className="level"><i style={{ height: `${((volume ?? 0) / top) * 100}%` }} /></div>
      <span>{t('frame', 'frame')} {frame.index + 1} · {at + 1}/{frames.length}</span>
      <button className="run" onClick={() => setPlaying(!playing)}>{playing ? <Pause size={15} /> : <Play size={15} />}{playing ? t('Jeda', 'Pause') : t('Putar', 'Play')}</button>
      <input type="range" min={0} max={frames.length - 1} value={at} aria-label={t('Pilih frame', 'Choose frame')} onChange={(e) => { setPlaying(false); setAt(Number(e.target.value)); }} />
    </div>
  </div>;
}
