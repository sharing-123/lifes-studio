export type ChapterId = 'hero' | 'surface' | 'pericardium' | 'chambers' | 'layers' | 'inside' | 'vessels' | 'ultrasound' | 'views' | 'cine' | 'assemble' | 'enter';
export type ViewId = 'plax' | 'a4c' | 'a2c';
export type Mode = 'surface' | 'cutaway' | 'layers';
export type LayerId = 'peri' | 'walls' | 'valves' | 'arteries' | 'veins' | 'great';

export interface Key {
  az: number; el: number; dist: number; tx: number; ty: number; shift: number; fov: number;
  explode: number; peri: number; periOpen: number; cut: number; ghost: number; great: number; coro: number;
  inner: number; flow: number; usg: number; face: number; ring: number; orn: number; warm: number; cool: number; dim: number; spinY: number;
}
type Track = number | [number, number];
type Spec = Partial<Record<keyof Key, Track>>;

const BASE: Key = { az: 0.2, el: 0.08, dist: 11, tx: 0, ty: 0.15, shift: 0.2, fov: 30, explode: 0, peri: 0, periOpen: 0, cut: 0, ghost: 0, great: 1, coro: 1, inner: 0, flow: 0, usg: 0, face: 0, ring: 1, orn: 1, warm: 1, cool: 1, dim: 0, spinY: 0 };

export const KEYS: Record<ChapterId, Spec> = {
  hero: { az: -0.18, el: 0.1, dist: 11.4, shift: 0.2, spinY: [0, 0.2] },
  surface: { orn: 0.3, az: [0.5, 0.95], el: 0.2, dist: 8.4, ty: 0.3, shift: -0.2, warm: 1.15 },
  pericardium: { orn: 0.35, az: [-0.5, -0.2], el: 0.16, dist: 12.4, shift: 0.19, peri: 1, periOpen: [0, 1], great: 0.85 },
  chambers: { orn: 0, az: [0.15, -0.35], el: 0.24, dist: 14.5, shift: -0.19, explode: [0.15, 1], great: 0.75, coro: 0, ring: 0.7 },
  layers: { orn: 0, az: 0.1, el: 0.12, dist: 8.2, ty: -0.25, shift: 0.2, cut: [0.15, 0.8], great: 0.18, coro: 0.15, cool: 0.7 },
  inside: { orn: 0, az: [-0.15, 0.4], el: 0.3, dist: 7.2, ty: 0, shift: -0.2, ghost: 1, inner: 1, great: 0.1, coro: 0, warm: 0.9, dim: 0.35, ring: 0.4 },
  vessels: { orn: 0.22, az: [-0.35, 0.55], el: 0.14, dist: 10.6, shift: 0.2, ghost: [0.35, 0.8], flow: 1, great: 1, coro: 1.6, dim: 0.45, warm: 0.7, cool: 1.4 },
  ultrasound: { orn: 0, az: [0.85, 0.5], el: 0.14, dist: 12.4, ty: -1.15, shift: -0.18, usg: 1, face: 0.08, great: 0.35, coro: 0.3, cool: 0.4, dim: 0.35, ring: 0.3 },
  views: { orn: 0, az: 0, el: 0, dist: 14, ty: -0.5, shift: 0.2, usg: 1, face: 1, great: 0.2, coro: 0.15, dim: 0.35, ring: 0.2 },
  cine: { orn: 0, az: [-0.4, -0.9], el: 0.18, dist: 15, shift: -0.27, ghost: 0.9, explode: [0.2, 0.75], great: 0.35, coro: 0, dim: 0.6, ring: 0.25, flow: 0.3 },
  assemble: { orn: [0.15, 1], az: [-0.8, 0.2], el: [0.3, 0.1], dist: [15, 10.8], shift: 0.2, explode: [0.75, 0], ghost: [0.6, 0], great: [0.35, 1], coro: [0, 1], ring: [0.4, 1], warm: 1.2 },
  enter: { orn: 1, az: 0.28, el: 0.05, dist: 15.8, ty: -2.65, shift: 0, warm: 1.1, dim: 0.25, spinY: [0, 0.35] },
};

export const ORDER = Object.keys(KEYS) as ChapterId[];

const clamp = (x: number) => Math.max(0, Math.min(1, x));
export const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

function resolve(spec: Spec, local: number): Key {
  const out = { ...BASE };
  for (const name in spec) {
    const track = spec[name as keyof Key]!;
    out[name as keyof Key] = Array.isArray(track) ? track[0] + (track[1] - track[0]) * ease(clamp((local - 0.2) / 0.38)) : track;
  }
  return out;
}

export interface Section { top: number; height: number }
export interface Frame { key: Key; index: number; local: number; travel: number }

export function evaluate(sections: Section[], scrollY: number, vh: number): Frame {
  if (!sections.length) return { key: resolve(KEYS.hero, 0), index: 0, local: 0, travel: 0 };
  const locals = sections.map((s) => clamp((scrollY - s.top + vh * 0.5) / (s.height || 1)));
  const centers = sections.map((s, i) => (i === 0 ? 0 : s.top + Math.max(0, s.height - vh) / 2));
  let i = 0;
  while (i < centers.length - 1 && scrollY >= centers[i + 1]) i++;
  const j = Math.min(i + 1, centers.length - 1);
  const t = j === i ? 0 : clamp((scrollY - centers[i]) / (centers[j] - centers[i]));
  const f = ease(clamp((t - 0.22) / 0.56));
  const a = resolve(KEYS[ORDER[i]], locals[i]);
  const b = resolve(KEYS[ORDER[j]], locals[j]);
  const key = { ...a };
  for (const name in key) key[name as keyof Key] = a[name as keyof Key] + (b[name as keyof Key] - a[name as keyof Key]) * f;
  key.el += Math.sin(Math.PI * f) * 0.09;
  const index = f < 0.5 ? i : j;
  return { key, index, local: locals[index], travel: f };
}

export interface Ui {
  explode: number | null; cut: number | null; open: number | null; mode: Mode | null;
  hidden: Partial<Record<LayerId, boolean>>; selected: string | null; view: ViewId; probe: number;
  spinX: number; spinY: number; paused: boolean; explore: boolean;
}
export const freshUi = (paused = false): Ui => ({ explode: null, cut: null, open: null, mode: null, hidden: {}, selected: null, view: 'a4c', probe: 0, spinX: 0, spinY: 0, paused, explore: false });
