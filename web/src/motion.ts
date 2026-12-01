import gsap from 'gsap';
import Lenis from 'lenis';

let lenis: Lenis | null = null;

export function startMotion() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};
  lenis = new Lenis({ lerp: 0.09, smoothWheel: true });
  const tick = (time: number) => lenis?.raf(time * 1000);
  gsap.ticker.add(tick);
  return () => { gsap.ticker.remove(tick); lenis?.destroy(); lenis = null; };
}

export function scrollToY(y: number) {
  if (lenis) lenis.scrollTo(y, { duration: 1.8, easing: (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2) });
  else window.scrollTo({ top: y, behavior: 'auto' });
}
