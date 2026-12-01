import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, Rotate3d, RotateCcw } from 'lucide-react';
import { useText } from './i18n';
import { Evidence } from './StudyEvidence';
import type { Engine } from './world/engine';
import { evaluate, freshUi, type Ui } from './world/state';
import { CHAPTERS, PARTS, PICKABLE, PINS } from './landing/content';
import { Controls } from './landing/Controls';
import { startMotion, scrollToY } from './motion';
import posterWide from './assets/poster-wide.webp?url';
import posterTall from './assets/poster-tall.webp?url';
import './landing/landing.css';
import './landing/controls.css';
import { ScrollCue } from './landing/ScrollCue';
import './landing/luxe.css';
import './landing/luxe-after.css';
import { Colophon, Frame, Gilding, Overture, ROMAN, Words } from './landing/Luxe';

type WorldState = 'idle' | 'loading' | 'ready' | 'failed';
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function Landing() {
  const t = useText();
  const story = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), engineRef = useRef<Engine | null>(null);
  const [engine, setEngine] = useState<Engine | null>(null);
  const [world, setWorld] = useState<WorldState>('idle'); const [progress, setProgress] = useState(0);
  const [index, setIndex] = useState(0); const [inStory, setInStory] = useState(true);
  const [ui, setUi] = useState<Ui>(() => freshUi(reducedMotion()));
  const patch = useCallback((p: Partial<Ui>) => setUi((u) => ({ ...u, ...p })), []);
  const chapter = CHAPTERS[index];

  useEffect(() => startMotion(), []);

  useEffect(() => {
    const save = () => { try { sessionStorage.setItem('lifes-y', String(Math.round(scrollY))); } catch {  } };
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    let timer = 0;
    try { const y = Number(sessionStorage.getItem('lifes-y')); if (nav?.type === 'reload' && y > 0 && !location.hash.startsWith('#/studio')) timer = window.setTimeout(() => { if (scrollY < 4) window.scrollTo(0, y); }, 120); } catch {  }
    addEventListener('pagehide', save); return () => { clearTimeout(timer); removeEventListener('pagehide', save); };
  }, []);
  useEffect(() => { document.documentElement.classList.toggle('past-story', !inStory); return () => document.documentElement.classList.remove('past-story'); }, [inStory]);

  useEffect(() => {
    let dead = false; const capture = new URLSearchParams(location.search).has('capture');

    const supported = () => !!document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: !capture });
    const begin = () => !supported() ? setWorld('failed') : (setWorld('loading'), void import('./world/engine').then(({ createEngine }) => createEngine({
      canvas: canvas.current!, host: story.current!, capture,
      onProgress: (r) => !dead && setProgress(r),
      onSelect: (selected) => !dead && setUi((u) => ({ ...u, selected: u.selected === selected ? null : selected })),
      onSpin: (dx, dy) => !dead && setUi((u) => ({ ...u, spinY: u.spinY + dx, spinX: Math.max(-0.6, Math.min(0.6, u.spinX + dy)) })),
    })).then((e) => {
      if (dead) return e.dispose();
      if (capture) document.documentElement.classList.add('capture');
      engineRef.current = e; if (capture) (window as unknown as { __lifes: Engine }).__lifes = e;
      setEngine(e); setWorld('ready');
    }).catch((error) => { console.info('3D world unavailable, showing the still image.', String(error?.message ?? error)); if (!dead) setWorld('failed'); }));

    if (!capture && matchMedia('(pointer: coarse), (max-width: 899px)').matches && scrollY < 40) {
      const events = ['pointerdown', 'touchstart', 'wheel', 'scroll', 'keydown'] as const;
      const off = () => events.forEach((n) => removeEventListener(n, wake));
      const wake = () => { off(); begin(); };
      events.forEach((n) => addEventListener(n, wake, { passive: true }));
      return () => { dead = true; off(); engineRef.current?.dispose(); engineRef.current = null; };
    }
    const hasIdle = 'requestIdleCallback' in window;
    const idle = hasIdle ? requestIdleCallback(begin, { timeout: 900 }) : Number(setTimeout(begin, 250));
    return () => { dead = true; if (hasIdle) cancelIdleCallback(idle); else clearTimeout(idle); engineRef.current?.dispose(); engineRef.current = null; };
  }, []);

  useEffect(() => {
    let sections: { top: number; height: number }[] = []; let queued = 0;
    const read = () => { queued = 0; setIndex(evaluate(sections, scrollY, innerHeight).index); const s = story.current!; setInStory(scrollY < s.offsetTop + s.offsetHeight - innerHeight * 0.75); };
    const measure = () => { sections = [...story.current!.querySelectorAll<HTMLElement>('.chapter')].map((el) => ({ top: el.offsetTop, height: el.offsetHeight })); engine?.setSections(sections); read(); };
    const onScroll = () => { queued ||= requestAnimationFrame(read); };
    const observer = new ResizeObserver(measure); observer.observe(story.current!); measure(); addEventListener('scroll', onScroll, { passive: true });
    return () => { observer.disconnect(); removeEventListener('scroll', onScroll); cancelAnimationFrame(queued); };
  }, [engine]);

  useEffect(() => { setUi((u) => ({ ...freshUi(u.paused), view: u.view })); }, [index]);
  useEffect(() => { engine?.setUi(ui); }, [engine, ui]);
  useEffect(() => {
    if (!engine) return;
    const pins = [...story.current!.querySelectorAll<HTMLElement>('.pin')].map((el) => ({ el, id: el.dataset.part as never, dir: JSON.parse(el.dataset.dir!) }));
    engine.setPins(pins); engine.setPickable(PICKABLE[chapter.id] ?? null);
    const avoid = () => engine.setAvoid(story.current!.querySelectorAll('.copy')[index]?.getBoundingClientRect() ?? null);
    const timer = setTimeout(avoid, 650); addEventListener('scroll', avoid, { passive: true }); addEventListener('resize', avoid);
    return () => { clearTimeout(timer); removeEventListener('scroll', avoid); removeEventListener('resize', avoid); };
  }, [engine, index, chapter.id]);

  const go = (i: number) => { const el = story.current!.querySelectorAll<HTMLElement>('.chapter')[i]; if (el) scrollToY(i === 0 ? 0 : el.offsetTop + Math.max(0, el.offsetHeight - innerHeight) / 2); };
  const tools = index > 0 && index < CHAPTERS.length - 1 && chapter.id !== 'cine' && chapter.id !== 'views';

  return <div className="landing">
    <Overture /><Gilding />{inStory && <Frame />}
    <div className="story" ref={story} data-chapter={chapter.id} data-world={world}>
      <div className="stage" aria-hidden="true">
        <picture className="poster"><source media="(max-width: 899px)" srcSet={posterTall} /><img src={posterWide} alt="" width="1440" height="900" fetchPriority="high" /></picture>
        <canvas ref={canvas} className="world" />
      </div>
      <div className="pins" data-ui>{(PINS[chapter.id] ?? []).map(([id, dir]) => <button className="pin" key={`${chapter.id}-${id}`} data-part={id} data-dir={JSON.stringify(dir)} data-on="false" aria-pressed={ui.selected === id} onClick={() => patch({ selected: ui.selected === id ? null : id })}><i /><span>{t(...PARTS[id].name)}</span></button>)}</div>

      {CHAPTERS.map((c, i) => <section className={`chapter chapter-${c.id} side-${c.side}`} id={c.id} key={c.id} aria-labelledby={`h-${c.id}`}>
        <div className="pane"><div className={`copy ${i === index ? 'on' : ''}`}>
          {i > 0 && c.id !== 'enter' && <span className="numeral" aria-hidden="true">{ROMAN[i]}</span>}
          {(() => { const Title = i === 0 ? 'h1' : 'h2'; return <Title id={`h-${c.id}`}><span><Words text={t(...c.title)} /></span>{' '}<em><Words text={t(...c.em)} from={t(...c.title).split(' ').length} /></em></Title>; })()}
          <span className="flourish" aria-hidden="true" />
          <p className="lead">{t(...c.body)}</p>
          <Controls id={c.id} index={i} ui={ui} patch={patch} engine={engine} active={i === index} />
          {c.note && <p className="note">{t(...c.note)}</p>}
        </div></div>
      </section>)}

      {inStory && <nav className="rail" aria-label={t('Bab atlas', 'Atlas chapters')} data-ui>
        <ol>{CHAPTERS.map((c, i) => <li key={c.id}><button aria-current={i === index ? 'step' : undefined} onClick={() => go(i)}><span>{t(...c.name)}</span><i /></button></li>)}</ol>
        <div className="rail-mobile"><button className="round" disabled={index === 0} onClick={() => go(index - 1)} aria-label={t('Bab sebelumnya', 'Previous chapter')}><ChevronLeft size={18} /></button><p><b>{index + 1}</b> / {CHAPTERS.length} · {t(...chapter.name)}</p><button className="round" disabled={index === CHAPTERS.length - 1} onClick={() => go(index + 1)} aria-label={t('Bab berikutnya', 'Next chapter')}><ChevronRight size={18} /></button></div>
      </nav>}

      {inStory && tools && world === 'ready' && <div className={`specimen side-${chapter.side}`} role="toolbar" aria-label={t('Alat spesimen', 'Specimen tools')} data-ui
        onKeyDown={(e) => { const step: Record<string, [number, number]> = { ArrowLeft: [-0.25, 0], ArrowRight: [0.25, 0], ArrowUp: [0, -0.15], ArrowDown: [0, 0.15] }; const d = step[e.key]; if (d) { e.preventDefault(); patch({ spinY: ui.spinY + d[0], spinX: Math.max(-0.6, Math.min(0.6, ui.spinX + d[1])) }); } }}>
        <button onClick={() => patch({ spinY: ui.spinY - 0.4 })} aria-label={t('Putar ke kiri', 'Turn left')}><ChevronLeft size={17} /></button>
        <button className="turn" aria-pressed={ui.explore} onClick={() => patch({ explore: !ui.explore })} title={t('Tombol panah juga memutar', 'Arrow keys also turn it')}><Rotate3d size={17} /><span>{t('Putar', 'Turn')}</span></button>
        <button onClick={() => patch({ spinY: ui.spinY + 0.4 })} aria-label={t('Putar ke kanan', 'Turn right')}><ChevronRight size={17} /></button>
        <button onClick={() => setUi({ ...freshUi(ui.paused), view: ui.view })} aria-label={t('Atur ulang kamera dan lapisan', 'Reset camera and layers')}><RotateCcw size={16} /></button>
        <button onClick={() => patch({ paused: !ui.paused })} aria-pressed={ui.paused} aria-label={ui.paused ? t('Jalankan gerak ilustratif', 'Play illustrative motion') : t('Jeda gerak ilustratif', 'Pause illustrative motion')}>{ui.paused ? <Play size={16} /> : <Pause size={16} />}</button>
      </div>}
      {ui.explore && <div className="touch-turn" aria-hidden="true" />}

      {inStory && index === 0 && <ScrollCue />}

      {world === 'loading' && index === 0 && <p className="world-status" role="status"><span style={{ transform: `scaleX(${progress})` }} />{t('Menyiapkan anatomi 3D', 'Preparing the 3D anatomy')}</p>}
      {world === 'failed' && <p className="world-status failed" role="status">{t('Perangkat ini tidak menjalankan WebGL dengan lancar. Gambar diam ditampilkan; seluruh teks dan workbench tetap berfungsi.', 'This device cannot run WebGL smoothly. A still image is shown; all text and the workbench still work.')}</p>}
    </div>

    <div className="after">
      <Colophon />
      <Evidence />
      <footer className="footer">
        <p className="footer-mark">LIFES <em>studio</em></p>
        <div><p>{t('Ruang riset USG jantung konveks.', 'A research space for convex cardiac ultrasound.')}</p><p>{t('Analisis lokal. Keputusan tetap pada pemeriksa.', 'Local analysis. The physician retains the decision.')}</p><a href="https://doi.org/10.17605/OSF.IO/25UKZ" target="_blank" rel="noreferrer">{t('Registrasi penelitian', 'Study registration')}</a></div>
        <p className="credits">{t('Anatomi jantung dan pembuluh', 'Heart and vessel anatomy')}: <a href="https://humanatlas.io/3d-reference-library" target="_blank" rel="noreferrer">Human Reference Atlas (HuBMAP)</a>, Visible Human Male v1.3, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>. {t('Diubah: dipilih, dipotong, dihaluskan, disederhanakan, diberi material. Perikardium, chordae, lapisan dinding, probe, dan aliran adalah ilustrasi buatan aplikasi. Bukan rekonstruksi pasien.', 'Modified: selected, cropped, smoothed, simplified and shaded. Pericardium, chordae, wall layers, probe and flow are illustrations made for this app. Not a patient reconstruction.')}</p>
      </footer>
    </div>
  </div>;
}
