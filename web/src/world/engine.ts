import * as THREE from 'three';
import { loadAtlas, updateAtlas, type PartId } from './atlas';
import { buildChordae, buildCirculation, buildPericardium } from './details';
import { buildUltrasound } from './ultrasound';
import { buildSection } from './section';
import { buildStage } from './hall';
import { buildPost } from './post';
import { evaluate, freshUi, type Key, type Section, type Ui } from './state';

export interface Pin { id: PartId; dir: [number, number, number]; el: HTMLElement }
export interface EngineOptions {
  canvas: HTMLCanvasElement; host: HTMLElement; capture?: boolean;
  onProgress?: (ratio: number) => void; onSelect?: (id: PartId | null) => void; onHover?: (id: PartId | null) => void; onSpin?: (dx: number, dy: number) => void;
}
export type Engine = Awaited<ReturnType<typeof createEngine>>;

export async function createEngine(o: EngineOptions) {
  const coarse = matchMedia('(pointer: coarse)').matches;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const renderer = new THREE.WebGLRenderer({ canvas: o.canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!o.capture, failIfMajorPerformanceCaveat: !o.capture });
  renderer.debug.checkShaderErrors = !import.meta.env.PROD;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.1;
  renderer.shadowMap.enabled = !coarse; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.localClippingEnabled = true;
  const scene = new THREE.Scene(); const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 360);

  const atlas = await loadAtlas(o.onProgress);
  const stage = buildStage(scene, renderer, !coarse);
  const body = new THREE.Group(); scene.add(body);
  const anatomy = new THREE.Group(); body.add(anatomy);
  const pericardium = buildPericardium(atlas), chordae = buildChordae(atlas), circulation = buildCirculation(atlas);
  const us = buildUltrasound(atlas); const section = buildSection(atlas);
  anatomy.add(atlas.root, pericardium.root, chordae.root, circulation.root, section.root); body.add(us.root);
  const post = buildPost(renderer, scene, camera, !coarse);

  let sections: Section[] = []; let ui: Ui = freshUi(reduced); let pins: Pin[] = []; let avoid: DOMRect | null = null; let pickable: PartId[] | null = null;
  let width = 1, height = 1, ratio = 1, quality = 2;
  let cur: Key | null = null; let hover: PartId | null = null; let last = performance.now(); let beatTime = 0; let clock = 0;
  let ema = 16, frames = 0, raf = 0, onScreen = true, alive = true, lastY = scrollY, speed = 0;
  let forced: number | null = null;

  function resize() {
    width = o.canvas.clientWidth || innerWidth; height = o.canvas.clientHeight || innerHeight;

    const full = Math.max(0.85, Math.min(devicePixelRatio, 1.5, Math.sqrt(2.4e6 / (width * height))));
    ratio = Math.min(devicePixelRatio, full * [0.7, 0.82, 1][quality]);
    renderer.setPixelRatio(ratio); renderer.setSize(width, height, false); post.size(width, height, ratio); camera.aspect = width / height;
  }
  resize();

  const anchors = new Map<string, THREE.Vector3>();
  function anchor(pin: Pin) {
    const k = pin.id + pin.dir.join(); let v = anchors.get(k);
    if (!v) {
      const a = atlas.byId[pin.id].mesh.geometry.getAttribute('position'); const d = new THREE.Vector3(...pin.dir).normalize(); const p = new THREE.Vector3(); let best = -1e9; v = new THREE.Vector3();
      for (let i = 0; i < a.count; i++) { p.fromBufferAttribute(a, i); const s = p.dot(d); if (s > best) { best = s; v.copy(p); } }
      anchors.set(k, v);
    }
    return v;
  }
  const proj = new THREE.Vector3();
  function placePins() {
    const placed: { x: number; y: number; right: boolean }[] = [];
    for (const pin of pins) {
      const part = atlas.byId[pin.id];
      proj.copy(anchor(pin)).add(part.mesh.position); anatomy.localToWorld(proj);
      const clipped = !!part.mesh.material.clippingPlanes && section.planes.myo.distanceToPoint(proj) < -0.05;
      proj.project(camera);
      const x = (proj.x * 0.5 + 0.5) * width; let y = (-proj.y * 0.5 + 0.5) * height;
      const right = x > width * (0.5 + (cur?.shift ?? 0));
      const hiddenByCopy = avoid && x > avoid.left - 30 && x < avoid.right + 30 && y > avoid.top - 26 && y < avoid.bottom + 20;
      let ok = part.mesh.visible && !clipped && proj.z < 1 && x > 12 && x < width - 12 && y > 90 && y < height - 40 && !hiddenByCopy;
      if (ok) { for (const q of placed) if (q.right === right && Math.abs(q.y - y) < 40 && Math.abs(q.x - x) < 190) y = q.y + 40; placed.push({ x, y, right }); }

      const need = (pin.el.lastElementChild as HTMLElement).offsetWidth + (width < 900 ? 22 : 46);
      const edge = width < 900 && y < 250 ? width - 62 : width - 6;
      const fitsRight = x + need < edge, fitsLeft = x - need > 6;

      const clear = (from: number, to: number) => !avoid || y < avoid.top - 20 || y > avoid.bottom + 20 || to < avoid.left - 8 || from > avoid.right + 8;
      const rightOk = fitsRight && clear(x, x + need), leftOk = fitsLeft && clear(x - need, x);
      const side = right ? (rightOk ? 'right' : 'left') : leftOk ? 'left' : 'right';
      ok &&= side === 'right' ? rightOk : leftOk;
      pin.el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`;
      pin.el.dataset.side = side;
      pin.el.dataset.on = ok ? 'true' : 'false';
    }
  }

  const sph = new THREE.Vector3(), target = new THREE.Vector3(), face = new THREE.Vector3(), up = new THREE.Vector3(), tmp = new THREE.Vector3();
  function pose(k: Key) {
    const narrow = width < 900; const portrait = Math.max(0, 1.15 - camera.aspect);
    let dist = k.dist * 1.42 * (1 + portrait * (narrow ? 1.2 : 0.6));
    if (!narrow && camera.aspect < 1.5) dist *= 1 + (1.5 - camera.aspect) * 0.28;
    const { az, el } = k;
    sph.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    target.set(k.tx, k.ty, 0); up.set(0, 1, 0);
    if (k.face > 0.001) {
      const s = us.section; face.copy(s.normal).negate().applyQuaternion(body.quaternion);
      sph.lerp(face, k.face).normalize();
      tmp.copy(s.down).negate().applyQuaternion(body.quaternion); up.lerp(tmp, k.face).normalize();
      tmp.copy(s.origin).addScaledVector(s.down, s.depth * 0.5); body.localToWorld(tmp); target.lerp(tmp, k.face);
    }
    camera.up.copy(up); camera.position.copy(target).addScaledVector(sph, dist); camera.lookAt(target); camera.fov = k.fov;
    camera.setViewOffset(width, height, narrow ? 0 : -k.shift * width * (camera.aspect < 1.4 ? 0.9 : 1), narrow ? height * (0.225 + k.face * 0.015) : 0, width, height);
    camera.updateProjectionMatrix();
  }

  function frame(now: number, snap = false) {
    const dt = Math.min(0.05, (now - last) / 1000) || 0.016; last = now; clock += dt;
    if (!ui.paused && !reduced) beatTime += dt;
    const y = forced ?? scrollY;
    const f = evaluate(sections, y, innerHeight);
    if (!cur || snap || reduced) cur = { ...f.key };
    else { const a = 1 - Math.exp(-dt * 7.5); for (const n in cur) cur[n as keyof Key] += (f.key[n as keyof Key] - cur[n as keyof Key]) * a; }
    const calm = Math.max(0, 1 - (ui.explode ?? cur.explode) * 3) * (1 - cur.usg);
    const phase = beatTime % 1.15; const beat = Math.exp(-(((phase - 0.12) / 0.07) ** 2)) + 0.55 * Math.exp(-(((phase - 0.36) / 0.09) ** 2));
    anatomy.scale.setScalar(1 - beat * 0.017 * calm);
    body.rotation.set(ui.spinX * (1 - cur.face), (cur.spinY + ui.spinY) * (1 - cur.face), 0);
    body.updateMatrixWorld(true);
    pose(cur);
    us.update(cur, ui, beatTime, snap ? 10 : dt);
    updateAtlas(atlas, cur, ui, hover, beatTime, snap ? 10 : dt);
    pericardium.update(cur, ui); chordae.update(cur, ui); circulation.update(cur, ui, beatTime);
    section.update(cur, ui, body, camera, us.section);
    stage.update(cur, reduced ? 0 : clock, y, camera.position.length());
    camera.updateMatrixWorld();
    speed += (Math.min(1, Math.abs(y - lastY) / (dt * 4200)) - speed) * Math.min(1, dt * 6); lastY = y;
    post.render(reduced ? 0 : clock, reduced ? 0 : speed);
    placePins();
  }

  function loop(now: number) {
    if (!alive) return;
    raf = requestAnimationFrame(loop);
    if (!onScreen || document.hidden) { last = now; return; }
    const gap = now - last; frame(now);
    if (!o.capture && gap < 70) { ema += (gap - ema) * 0.05; frames++; }

    if (frames > 45 && ema > 19.5 && quality > 0) { quality--; frames = 0; ema = 16; if (!quality) { stage.setRich(false); post.bloom.enabled = false; } resize(); }
  }

  const ray = new THREE.Raycaster(); const ndc = new THREE.Vector2(); let pickAt = 0; let drag: { x: number; y: number; moved: number } | null = null;
  function pick(e: PointerEvent): PartId | null {
    if (!pickable) return null;
    ndc.set((e.clientX / width) * 2 - 1, -(e.clientY / height) * 2 + 1); ray.setFromCamera(ndc, camera);
    const meshes = pickable.map((id) => atlas.byId[id].mesh).filter((m) => m.visible);
    const hit = ray.intersectObjects(meshes, false).find((h) => !h.object.userData || section.planes.myo.distanceToPoint(h.point) > -0.02 || !(h.object as THREE.Mesh<THREE.BufferGeometry, THREE.Material>).material.clippingPlanes);
    return (hit?.object.name as PartId) ?? null;
  }
  const free = (e: Event) => { const t = e.target as Element; return o.host.contains(t) && !t.closest('a,button,input,select,label,[data-ui]'); };
  const down = (e: PointerEvent) => { if (e.button !== 0 || !free(e) || (e.pointerType === 'touch' && !ui.explore)) { if (e.pointerType !== 'touch') return; } drag = { x: e.clientX, y: e.clientY, moved: 0 }; };
  const move = (e: PointerEvent) => {
    if (drag && (e.pointerType !== 'touch' || ui.explore)) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.moved += Math.abs(dx) + Math.abs(dy); drag.x = e.clientX; drag.y = e.clientY;
      if (drag.moved > 6) { o.onSpin?.(dx * 0.006, dy * 0.004); document.documentElement.classList.add('is-turning'); }
      return;
    }
    if (e.pointerType === 'touch' || performance.now() - pickAt < 70) return; pickAt = performance.now();
    const next = free(e) ? pick(e) : null; if (next !== hover) { hover = next; o.onHover?.(next); document.documentElement.classList.toggle('is-over-part', !!next); }
  };
  const upHandler = (e: PointerEvent) => { if (drag && drag.moved <= 6 && free(e) && pickable) o.onSelect?.(pick(e)); drag = null; document.documentElement.classList.remove('is-turning'); };
  const cancel = () => { drag = null; document.documentElement.classList.remove('is-turning'); };
  addEventListener('pointerdown', down); addEventListener('pointermove', move, { passive: true }); addEventListener('pointerup', upHandler); addEventListener('pointercancel', cancel);
  const io = new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; }); io.observe(o.host);
  const ro = new ResizeObserver(() => resize()); ro.observe(o.canvas);

  const hidden: THREE.Object3D[] = []; scene.traverse((obj) => { if (!obj.visible) { hidden.push(obj); obj.visible = true; } });
  const culled: THREE.Object3D[] = []; scene.traverse((obj) => { if (obj.frustumCulled) { culled.push(obj); obj.frustumCulled = false; } });
  us.prime(ui); renderer.initTexture(us.texture);
  renderer.setRenderTarget(post.target);
  await renderer.compileAsync(scene, camera);
  renderer.setRenderTarget(null);
  pose(evaluate([], 0, innerHeight).key); post.render(0, 0); hidden.forEach((obj) => { obj.visible = false; });
  culled.forEach((obj) => { obj.frustumCulled = true; });
  last = performance.now(); frame(last, true);
  raf = requestAnimationFrame(loop);

  return {
    usCanvas: us.canvas,
    onSlice(fn: () => void) { us.listeners.add(fn); return () => { us.listeners.delete(fn); }; },
    setSections(s: Section[]) { sections = s; },
    setUi(next: Ui) { ui = next; },
    setPins(next: Pin[]) { pins = next; },
    setAvoid(rect: DOMRect | null) { avoid = rect; },
    setPickable(ids: PartId[] | null) { pickable = ids; hover = null; document.documentElement.classList.remove('is-over-part'); },

    snap(y: number | null) { forced = y; for (let i = 0; i < 2; i++) frame(performance.now(), true); return o.capture ? o.canvas.toDataURL('image/webp', 0.9) : ''; },
    release() { forced = null; },
    stats() { return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, ratio, quality, frameMs: Math.round(ema), programs: renderer.info.programs?.length }; },
    dispose() {
      alive = false; cancelAnimationFrame(raf); io.disconnect(); ro.disconnect();
      removeEventListener('pointerdown', down); removeEventListener('pointermove', move); removeEventListener('pointerup', upHandler); removeEventListener('pointercancel', cancel);
      scene.traverse((obj) => { const m = obj as THREE.Mesh; m.geometry?.dispose(); const mat = m.material; if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose(); });
      post.dispose(); renderer.dispose();
    },
  };
}
