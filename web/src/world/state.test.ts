import { describe, expect, it } from 'vitest';
import { evaluate, ORDER } from './state';

const vh = 900;
let top = 0;
const sections = ORDER.map((_, i) => { const height = i === 0 ? 1150 : 1575; const s = { top, height }; top += height; return s; });
const center = (i: number) => (i === 0 ? 0 : sections[i].top + (sections[i].height - vh) / 2);

describe('scroll world state', () => {
  it('is a pure function of the scroll position, forwards and backwards', () => {
    const ys = Array.from({ length: 400 }, (_, i) => (i / 399) * (top - vh));
    const forward = ys.map((y) => evaluate(sections, y, vh));
    const backward = [...ys].reverse().map((y) => evaluate(sections, y, vh)).reverse();
    expect(backward).toEqual(forward);
  });
  it('reaches every chapter at its centre', () => {
    ORDER.forEach((_, i) => expect(evaluate(sections, center(i), vh).index).toBe(i));
  });
  it('moves without jumps', () => {
    let previous = evaluate(sections, 0, vh).key;
    for (let y = 2; y < top - vh; y += 2) {
      const key = evaluate(sections, y, vh).key;
      for (const name of ['explode', 'cut', 'ghost', 'usg', 'face', 'peri'] as const) expect(Math.abs(key[name] - previous[name])).toBeLessThan(0.05);
      previous = key;
    }
  });
  it('separates, then fully reassembles', () => {
    expect(evaluate(sections, center(ORDER.indexOf('chambers')), vh).key.explode).toBeGreaterThan(0.9);
    expect(evaluate(sections, center(ORDER.indexOf('enter')), vh).key.explode).toBe(0);
    expect(evaluate(sections, 0, vh).key.explode).toBe(0);
  });
});
