import { useEffect, useRef } from 'react';
import { useText } from '../i18n';
import type { ExamStore } from './useExam';

type Stage = { key: string; id: string; en: string };
const STAGES: Stage[] = [
  { key: 'load', id: 'Memuat dan memverifikasi bobot model', en: 'Loading and verifying model weights' },
  { key: 'decode', id: 'Membaca frame cine-loop', en: 'Decoding cine frames' },
  { key: 'segment', id: 'Segmentasi rongga, miokard, dan atrium (pandangan 1)', en: 'Segmenting cavity, myocardium and atrium (view 1)' },
  { key: 'second', id: 'Segmentasi pandangan apikal kedua', en: 'Segmenting the second apical view' },
  { key: 'measure', id: 'Memilih ED/ES, cakram Simpson, volume, dinding', en: 'Picking ED/ES, Simpson disks, volumes, walls' },
  { key: 'render', id: 'Menyusun anotasi dan laporan', en: 'Composing annotations and report' },
];
const FPS = 11;

export function ScanOverlay({ s }: { s: ExamStore }) {
  const t = useText();
  const canvas = useRef<HTMLCanvasElement>(null); const clock = useRef<HTMLSpanElement>(null); const bar = useRef<HTMLElement>(null); const root = useRef<HTMLDivElement>(null); const target = useRef(0);
  const progress = s.progress; const stages = STAGES.filter((x) => x.key !== 'second' || s.second);
  const at = progress ? Math.max(0, stages.findIndex((x) => x.key === progress.stage)) : 0;
  const inner = progress && progress.total ? progress.done / progress.total : 0;
  const fraction = progress ? (progress.stage === 'done' ? 1 : (at + inner) / stages.length) : null;
  target.current = Math.max(target.current, fraction ?? 0);

  useEffect(() => {
    const images = (s.analysis?.frames ?? []).map((f) => { const image = new Image(); image.src = f.src; return image; });
    const started = performance.now(); let shown = 0, request = 0;
    const draw = (now: number) => {
      const seconds = Math.max(0, now - started) / 1000;  const surface = canvas.current; const ready = images.filter((i) => i.complete && i.naturalWidth);
      if (surface && ready.length) {

        const span = ready.length - 1; const phase = span ? (seconds * FPS) % (span * 2) : 0; const position = phase > span ? span * 2 - phase : phase;
        const first = Math.floor(position); const second = Math.min(ready.length - 1, first + 1);
        if (surface.width !== ready[0].naturalWidth) { surface.width = ready[0].naturalWidth; surface.height = ready[0].naturalHeight; }
        const pen = surface.getContext('2d')!; pen.globalAlpha = 1; pen.drawImage(ready[first], 0, 0, surface.width, surface.height);
        pen.globalAlpha = position - first; pen.drawImage(ready[second], 0, 0, surface.width, surface.height);
      }
      shown += (target.current - shown) * 0.07;
      if (bar.current) bar.current.style.transform = `scaleX(${shown})`;
      if (clock.current) clock.current.textContent = `${seconds.toFixed(1)} s`;
      request = requestAnimationFrame(draw);
    };
    request = requestAnimationFrame(draw);
    root.current?.scrollIntoView({ block: 'nearest' });
    return () => cancelAnimationFrame(request);
  }, [s.analysis]);

  return <div className="scan" role="status" aria-live="polite" ref={root}>
    <div className="scan-eye" aria-hidden="true">
      <canvas ref={canvas} />
      <i className="sc-grid" /><i className="sc-line" /><i className="sc-ring r1" /><i className="sc-ring r2" /><i className="sc-ring r3" />
      <i className="sc-corner tl" /><i className="sc-corner tr" /><i className="sc-corner bl" /><i className="sc-corner br" />
      {Array.from({ length: 14 }, (_, i) => <em key={i} style={{ left: `${50 + 24 * Math.cos(i * 0.449)}%`, top: `${52 + 31 * Math.sin(i * 0.449)}%`, animationDelay: `${i * 0.11}s` }} />)}
      <span className="hud a">LIFES · {s.view}{s.second ? ' + A2C' : ''}</span><span className="hud b" ref={clock} />
      <span className="hud c">{progress?.total ? `${t('frame', 'frame')} ${progress.done}/${progress.total}` : ''}</span>
    </div>
    <div className="scan-text">
      <h3>{t('Memindai jantung', 'Scanning the heart')}</h3>
      {progress ? <ol>{stages.map((x, i) => <li key={x.key} className={i < at || progress.stage === 'done' ? 'done' : i === at ? 'now' : ''}><b />{t(x.id, x.en)}{i === at && progress.total ? <span>{Math.round(inner * 100)}%</span> : null}</li>)}</ol>
        : <p>{t('Model berjalan di server. Menunggu laporan kemajuan.', 'The model is running on the server. Waiting for progress.')}</p>}
      <div className={`scan-bar ${fraction == null ? 'unknown' : ''}`} role="progressbar" aria-valuenow={fraction == null ? undefined : Math.round(fraction * 100)} aria-valuemin={0} aria-valuemax={100}><i ref={fraction == null ? undefined : bar} /></div>
    </div>
  </div>;
}
