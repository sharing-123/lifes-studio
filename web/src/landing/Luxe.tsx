import { useEffect, useRef, useState } from 'react';
import { useText } from '../i18n';
import { PARTS } from './content';

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

export function Words({ text, from = 0 }: { text: string; from?: number }) {
  return <>{text.split(' ').map((word, i) => <span key={`${word}-${i}`}>{i > 0 && ' '}<span className="w"><span style={{ ['--i' as string]: from + i }}>{word}</span></span></span>)}</>;
}

export function Overture() {
  const t = useText();
  const [phase, setPhase] = useState<'on' | 'leaving' | 'off'>(() => {
    try { if (still() || scrollY > 40 || new URLSearchParams(location.search).has('capture') || sessionStorage.getItem('lifes-overture')) return 'off'; } catch {  }
    return 'on';
  });
  useEffect(() => {
    if (phase === 'off') return;
    try { sessionStorage.setItem('lifes-overture', '1'); } catch {  }
    if (phase === 'leaving') { const done = setTimeout(() => setPhase('off'), 1000); return () => clearTimeout(done); }
    const leave = () => setPhase('leaving'); const timer = setTimeout(leave, 1750);
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    events.forEach((n) => addEventListener(n, leave, { passive: true, once: true }));
    return () => { clearTimeout(timer); events.forEach((n) => removeEventListener(n, leave)); };
  }, [phase]);
  if (phase === 'off') return null;
  return <div className={`overture ${phase}`} aria-hidden="true" data-ui>
    <i className="curtain left" /><i className="curtain right" />
    <div className="seal">
      <svg viewBox="0 0 400 400">{[190, 172, 140, 132].map((r, i) => <circle key={r} cx="200" cy="200" r={r} pathLength="1" style={{ ['--i' as string]: i }} />)}<circle className="graduation" cx="200" cy="200" r="181" /></svg>
      <p><b>LIFES</b><em>studio</em><small>{t('Atlas jantung', 'A cardiac atlas')}</small></p>
    </div>
  </div>;
}

const Corner = ({ at }: { at: string }) => <svg className={`corner ${at}`} viewBox="0 0 90 90"><path d="M1 89V22C1 10 10 1 22 1H89" /><path d="M8 66V26C8 16 16 8 26 8H66" /><path d="M15 40c0-14 11-25 25-25" /><path className="gem" d="M15 9l6 6-6 6-6-6z" /></svg>;

export function Frame() {
  return <div className="frame" aria-hidden="true">{['tl', 'tr', 'bl', 'br'].map((at) => <Corner key={at} at={at} />)}</div>;
}

export function Gilding() {
  const thread = useRef<HTMLDivElement>(null), halo = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const progress = () => { const max = document.documentElement.scrollHeight - innerHeight; if (thread.current) thread.current.style.transform = `scaleX(${max > 0 ? scrollY / max : 0})`; };
    progress(); addEventListener('scroll', progress, { passive: true });
    if (!matchMedia('(pointer: fine)').matches || still()) return () => removeEventListener('scroll', progress);
    let x = -100, y = -100, hx = x, hy = y, raf = 0; let magnet: HTMLElement | null = null;
    const follow = () => { hx += (x - hx) * 0.18; hy += (y - hy) * 0.18; if (halo.current) halo.current.style.transform = `translate3d(${hx}px,${hy}px,0)`; raf = Math.abs(x - hx) + Math.abs(y - hy) > 0.2 ? requestAnimationFrame(follow) : 0; };
    const move = (e: PointerEvent) => {
      x = e.clientX; y = e.clientY; raf ||= requestAnimationFrame(follow);
      const target = e.target as Element;
      halo.current?.classList.toggle('over', !!target.closest?.('a,button,input,summary'));
      const next = target.closest?.<HTMLElement>('.cta,.ghost,.nav-cta') ?? null;
      if (magnet && magnet !== next) magnet.style.translate = '';
      magnet = next;
      if (magnet) { const r = magnet.getBoundingClientRect(); magnet.style.translate = `${(x - r.left - r.width / 2) * 0.14}px ${(y - r.top - r.height / 2) * 0.22}px`; }
    };
    addEventListener('pointermove', move, { passive: true });
    return () => { removeEventListener('scroll', progress); removeEventListener('pointermove', move); cancelAnimationFrame(raf); if (magnet) magnet.style.translate = ''; };
  }, []);
  return <><div className="thread" ref={thread} aria-hidden="true" /><div className="halo" ref={halo} aria-hidden="true"><i /></div></>;
}

export function Colophon() {
  const t = useText(); const names = Object.values(PARTS).map((p) => t(...p.name));
  const row = (list: string[], reverse?: boolean) => <div className={`frieze ${reverse ? 'reverse' : ''}`} aria-hidden="true"><div>{[0, 1].map((k) => <p key={k}>{list.map((n) => <span key={n}>{n}<i /></span>)}</p>)}</div></div>;
  return <section className="colophon" aria-labelledby="colophon-title">
    <span className="flourish" aria-hidden="true" />
    <h2 id="colophon-title">{t('Setiap bagian,', 'Every part,')}<em>{t('bernama.', 'named.')}</em></h2>
    <p>{t('Ruang, katup, otot, dan pembuluh pada spesimen ini dapat dipilih satu per satu.', 'Chambers, valves, muscles and vessels in this specimen can each be selected.')}</p>
    <ul className="sr-only">{names.map((n) => <li key={n}>{n}</li>)}</ul>
    {row(names.slice(0, 9))}{row(names.slice(9), true)}
    <a className="cta" href="#/studio">{t('Buka pemeriksaan', 'Open the workbench')}</a>
  </section>;
}
