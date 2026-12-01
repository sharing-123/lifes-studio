import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { useText } from '../i18n';
import sprite from '../assets/cine-a4c.webp?url';

const COLS = 8, FRAMES = 64, SIZE = 300, FPS = 12.5;

export function Cine({ active }: { active: boolean }) {
  const t = useText(); const canvas = useRef<HTMLCanvasElement>(null); const image = useRef<HTMLImageElement | null>(null);
  const frame = useRef(0); const [shown, setShown] = useState(0); const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => { if (!active || image.current) return; const img = new Image(); img.onload = () => setReady(true); img.src = sprite; image.current = img; }, [active]);
  const draw = (n: number) => { const c = canvas.current?.getContext('2d'); if (c && image.current) c.drawImage(image.current, (n % COLS) * SIZE, Math.floor(n / COLS) * SIZE, SIZE, SIZE, 0, 0, SIZE, SIZE); };
  useEffect(() => {
    if (!ready) return; draw(frame.current);
    if (!active || !playing) return;
    const timer = setInterval(() => { frame.current = (frame.current + 1) % FRAMES; draw(frame.current); setShown(frame.current); }, 1000 / FPS);
    return () => clearInterval(timer);
  }, [ready, active, playing]);
  return <figure className="cine">
    <canvas ref={canvas} width={SIZE} height={SIZE} role="img" aria-label={t('Cine-loop ekokardiografi empat ruang apikal dari publikasi', 'Published apical four-chamber echocardiography loop')} />
    <div className="cine-bar">
      <button className="round" onClick={() => setPlaying(!playing)} aria-label={playing ? t('Jeda video', 'Pause video') : t('Putar video', 'Play video')}>{playing ? <Pause size={15} /> : <Play size={15} />}</button>
      <input type="range" min="0" max={FRAMES - 1} value={shown} aria-label={t('Pilih frame', 'Choose frame')} style={{ ['--fill' as string]: `${(shown / (FRAMES - 1)) * 100}%` }} onChange={(e) => { setPlaying(false); frame.current = +e.target.value; setShown(frame.current); draw(frame.current); }} />
    </div>
    <figcaption>Marš T et al. <i>Cardiovasc Ultrasound</i> 2010;8:27, <a href="https://doi.org/10.1186/1476-7120-8-27" target="_blank" rel="noreferrer">doi:10.1186/1476-7120-8-27</a>. <a href="https://creativecommons.org/licenses/by/2.0/" target="_blank" rel="noreferrer">CC BY 2.0</a>, {t('dipotong', 'cropped')}.</figcaption>
  </figure>;
}
