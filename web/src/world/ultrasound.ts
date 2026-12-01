import * as THREE from 'three';
import { APEX, centroid, type Atlas, type PartId } from './atlas';
import type { Key, Ui, ViewId } from './state';

export interface Section { origin: THREE.Vector3; down: THREE.Vector3; lateral: THREE.Vector3; normal: THREE.Vector3; depth: number }
export const HALF_ANGLE = THREE.MathUtils.degToRad(37);
const SIZE = 640, PAD = 22;

export function viewSection(view: ViewId, probeDeg: number): Section {
  const mv = centroid('mv'), tv = centroid('tv'), av = centroid('av');
  const axis = mv.clone().sub(APEX).normalize();
  const orth = (v: THREE.Vector3, d: THREE.Vector3) => v.addScaledVector(d, -v.dot(d)).normalize();
  let origin: THREE.Vector3, down: THREE.Vector3, lateral: THREE.Vector3, depth: number;
  if (view === 'plax') {
    const n = mv.clone().sub(APEX).cross(av.clone().sub(APEX)).normalize();
    const front = new THREE.Vector3(0, 0, 1); front.addScaledVector(n, -front.dot(n)); front.addScaledVector(axis, -front.dot(axis));
    if (front.lengthSq() < 0.02) front.copy(n).cross(axis);
    down = front.normalize().negate(); lateral = orth(axis.clone(), down);
    origin = APEX.clone().lerp(av, 0.56); origin.addScaledVector(down, -2.35); depth = 4.9;
  } else {
    down = axis.clone(); lateral = orth(mv.clone().sub(tv), down);
    if (view === 'a2c') lateral.applyAxisAngle(down, THREE.MathUtils.degToRad(-68));
    origin = APEX.clone().addScaledVector(down, -0.5); depth = 4.9;
  }
  lateral.applyAxisAngle(down, THREE.MathUtils.degToRad(probeDeg));
  const normal = lateral.clone().cross(down).normalize();
  return { origin, down, lateral, normal, depth };
}

const ECHO: Partial<Record<PartId, number>> = { lv: 0.6, rv: 0.55, septum: 0.62, la: 0.48, ra: 0.46, mv: 0.95, tv: 0.9, av: 0.95, pv: 0.85, pap_l: 0.66, pap_r: 0.62, aorta: 0.52, pulm_a: 0.42, pulm_v: 0.34, cava: 0.32 };
const NAMES: Partial<Record<PartId, string>> = { lv: 'LV', rv: 'RV', la: 'LA', ra: 'RA', aorta: 'Ao' };

function noiseField(seed: number) {
  const n = new Float32Array(256 * 256); let s = seed;
  for (let i = 0; i < n.length; i++) { s = (s * 16807) % 2147483647; n[i] = s / 2147483647; }
  return (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const at = (i: number, j: number) => n[((j & 255) << 8) | (i & 255)];
    return (at(xi, yi) * (1 - fx) + at(xi + 1, yi) * fx) * (1 - fy) + (at(xi, yi + 1) * (1 - fx) + at(xi + 1, yi + 1) * fx) * fy;
  };
}
const speckA = noiseField(48271), speckB = noiseField(9127);

export function renderSlice(atlas: Atlas, s: Section, canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const scale = (SIZE - PAD * 2) / s.depth;
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.globalCompositeOperation = 'lighten';
  const labels: [string, number, number][] = [];
  const p = new THREE.Vector3();
  for (const part of atlas.parts) {
    const echo = ECHO[part.id]; if (echo === undefined) continue;
    const g = part.mesh.geometry; const pos = g.getAttribute('position'); const index = g.getIndex()!;
    const dist = new Float32Array(pos.count), X = new Float32Array(pos.count), Y = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).sub(s.origin); dist[i] = p.dot(s.normal) + 1e-6;
      X[i] = SIZE / 2 + p.dot(s.lateral) * scale; Y[i] = PAD + p.dot(s.down) * scale;
    }
    const seg: number[] = [];
    for (let t = 0; t < index.count; t += 3) {
      const v = [index.getX(t), index.getX(t + 1), index.getX(t + 2)]; const hit: number[] = [];
      for (let e = 0; e < 3; e++) {
        const a = v[e], b = v[(e + 1) % 3];
        if (dist[a] > 0 !== dist[b] > 0) { const k = dist[a] / (dist[a] - dist[b]); hit.push(X[a] + (X[b] - X[a]) * k, Y[a] + (Y[b] - Y[a]) * k); }
      }
      if (hit.length === 4) seg.push(...hit);
    }
    if (!seg.length) continue;
    const grey = Math.round(echo * 255); ctx.fillStyle = ctx.strokeStyle = `rgb(${grey},${grey},${grey})`;

    const rows = new Map<number, number[]>();
    for (let i = 0; i < seg.length; i += 4) {
      const [x1, y1, x2, y2] = [seg[i], seg[i + 1], seg[i + 2], seg[i + 3]];
      for (let y = Math.ceil(Math.min(y1, y2)); y < Math.max(y1, y2); y++) { let r = rows.get(y); if (!r) rows.set(y, (r = [])); r.push(x1 + ((x2 - x1) * (y - y1)) / (y2 - y1)); }
    }
    rows.forEach((xs, y) => { if (xs.length % 2) return; xs.sort((a, b) => a - b); for (let i = 0; i < xs.length; i += 2) ctx.fillRect(xs[i], y, xs[i + 1] - xs[i], 1); });
    ctx.lineWidth = 3.2; ctx.beginPath();
    for (let i = 0; i < seg.length; i += 4) { ctx.moveTo(seg[i], seg[i + 1]); ctx.lineTo(seg[i + 2], seg[i + 3]); }
    ctx.stroke();
    const name = NAMES[part.id];
    if (name && seg.length > 80) { let x = 0, y = 0; for (let i = 0; i < seg.length; i += 2) { x += seg[i]; y += seg[i + 1]; } labels.push([name, x / (seg.length / 2), y / (seg.length / 2)]); }
  }
  ctx.globalCompositeOperation = 'source-over';
  const soft = document.createElement('canvas'); soft.width = soft.height = SIZE;
  const sc = soft.getContext('2d', { willReadFrequently: true })!; sc.filter = 'blur(2.2px)'; sc.drawImage(canvas, 0, 0);
  const src = sc.getImageData(0, 0, SIZE, SIZE).data; const img = ctx.createImageData(SIZE, SIZE); const out = img.data;
  const R = s.depth * scale;
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const i = (y * SIZE + x) * 4; const dx = x - SIZE / 2, dy = y - PAD + 6; const r = Math.hypot(dx, dy), th = Math.atan2(dx, dy);
    out[i + 3] = 255; if (Math.abs(th) > HALF_ANGLE || r > R || r < 16) continue;
    const grain = speckA(r * 0.42, th * 150) * 0.65 + speckB(r * 0.9, th * 300) * 0.35;
    const tissue = (src[i] / 255) * (0.38 + grain * 1.3);
    const haze = 0.018 + speckB(r * 0.3, th * 90) ** 3 * 0.13 + Math.max(0, 0.1 - r / R / 2) * grain;
    const gain = 1.12 - (r / R) * 0.34; const edge = Math.min(1, (HALF_ANGLE - Math.abs(th)) * 40, (R - r) / 14);
    const v = Math.min(1, (tissue + haze) * gain) * edge * 255;
    out[i] = v * 0.97; out[i + 1] = v; out[i + 2] = Math.min(255, v * 1.04);
  }
  ctx.putImageData(img, 0, 0);
  ctx.font = '600 21px "Hanken Grotesk Variable", sans-serif'; ctx.textAlign = 'center';
  for (const [name, x, y] of labels) {
    const dx = x - SIZE / 2, dy = y - PAD; if (Math.abs(Math.atan2(dx, dy)) > HALF_ANGLE - 0.05 || Math.hypot(dx, dy) > R - 14) continue;
    ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.beginPath(); ctx.arc(x, y - 7, 18, 0, 7); ctx.fill(); ctx.fillStyle = '#ecd9ac'; ctx.fillText(name, x, y);
  }
  ctx.fillStyle = '#ecd9ac'; ctx.beginPath(); ctx.arc(SIZE / 2 + 34, PAD + 4, 5, 0, 7); ctx.fill();
}

function buildProbe() {
  const probe = new THREE.Group();
  const pearl = new THREE.MeshPhysicalMaterial({ color: '#d9d4cb', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.18, sheen: 0.3 });
  const rubber = new THREE.MeshPhysicalMaterial({ color: '#15161a', roughness: 0.55, clearcoat: 0.35 });
  const metal = new THREE.MeshStandardMaterial({ color: '#d8c29a', metalness: 1, roughness: 0.24 });
  const shape = (pts: [number, number][]) => { const s = new THREE.Shape(); pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); return s; };
  const lensShape = new THREE.Shape(); lensShape.moveTo(-0.62, 0.2); lensShape.quadraticCurveTo(0, -0.14, 0.62, 0.2); lensShape.lineTo(0.62, 0.3); lensShape.lineTo(-0.62, 0.3);
  const extrude = (s: THREE.Shape, depth: number, bevel: number) => { const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 5, curveSegments: 28 }); g.translate(0, 0, -depth / 2); return g; };
  probe.add(new THREE.Mesh(extrude(lensShape, 0.26, 0.05), rubber));
  probe.add(new THREE.Mesh(extrude(shape([[-0.66, 0.36], [0.66, 0.36], [0.56, 0.74], [0.3, 1.02], [-0.3, 1.02], [-0.56, 0.74]]), 0.32, 0.07), pearl));
  const profile = [[0.001, 0.96], [0.3, 0.98], [0.24, 1.22], [0.2, 1.5], [0.25, 1.9], [0.27, 2.25], [0.2, 2.5], [0.09, 2.62], [0.075, 2.85]].map(([x, y]) => new THREE.Vector2(x, y));
  const grip = new THREE.Mesh(new THREE.LatheGeometry(profile, 48), pearl); grip.scale.z = 0.72; probe.add(grip);
  for (const [y, r] of [[0.34, 0.6], [1.5, 0.205], [2.5, 0.205]] as const) {
    const ring = new THREE.Mesh(r > 0.4 ? new THREE.BoxGeometry(1.36, 0.035, 0.48) : new THREE.TorusGeometry(r, 0.018, 12, 48), metal);
    ring.position.y = y; if (r < 0.4) { ring.rotation.x = Math.PI / 2; ring.scale.y = 0.72; } probe.add(ring);
  }
  const cable = new THREE.CatmullRomCurve3([[0, 2.82, 0], [0.05, 3.5, 0], [0.5, 4.2, -0.2], [1.5, 4.5, -0.8], [3.2, 4.2, -2]].map((v) => new THREE.Vector3(...(v as [number, number, number]))));
  probe.add(new THREE.Mesh(new THREE.TubeGeometry(cable, 80, 0.072, 10), rubber));
  const marker = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 12), new THREE.MeshBasicMaterial({ color: '#ffd894' })); marker.position.set(0.56, 0.62, 0.22); probe.add(marker);
  probe.traverse((o) => { o.castShadow = true; });
  return probe;
}

export function buildUltrasound(atlas: Atlas) {
  const root = new THREE.Group(); const rig = new THREE.Group(); root.add(rig);
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = SIZE;
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
  const probe = buildProbe(); probe.scale.setScalar(0.62); rig.add(probe);

  const SEG = 64; const verts = [0, 0, 0], uvs: number[] = [], idx: number[] = [];
  const uv = (x: number, down: number) => uvs.push(0.5 + (x * (SIZE - PAD * 2)) / SIZE, 1 - (PAD + down * (SIZE - PAD * 2)) / SIZE);
  uv(0, 0);
  for (let i = 0; i <= SEG; i++) { const a = -HALF_ANGLE + (i / SEG) * HALF_ANGLE * 2; const x = Math.sin(a), y = Math.cos(a); verts.push(x, -y, 0); uv(x, y); if (i) idx.push(0, i, i + 1); }
  const fan = new THREE.BufferGeometry(); fan.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3)); fan.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); fan.setIndex(idx);
  const screen = new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide, toneMapped: false, depthWrite: false });
  const sheet = new THREE.Mesh(fan, screen); sheet.renderOrder = 3; rig.add(sheet);
  const edgePts = [new THREE.Vector3()]; for (let i = 0; i <= SEG; i++) edgePts.push(new THREE.Vector3(verts[(i + 1) * 3], verts[(i + 1) * 3 + 1], 0)); edgePts.push(new THREE.Vector3());
  const edgeMat = new THREE.LineBasicMaterial({ color: '#f1d9a3', transparent: true }); const edge = new THREE.Line(new THREE.BufferGeometry().setFromPoints(edgePts), edgeMat); edge.renderOrder = 4; rig.add(edge);
  const sweepMat = new THREE.LineBasicMaterial({ color: '#bfe3ff', transparent: true, blending: THREE.AdditiveBlending });
  const sweep = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, -1, 0)]), sweepMat); sweep.renderOrder = 4; rig.add(sweep);

  let signature = ''; let current = viewSection('a4c', 0); const quat = new THREE.Quaternion(); const origin = current.origin.clone(); let depth = current.depth; let first = true;
  const listeners = new Set<() => void>();
  const paint = (ui: Ui) => {
    const next = `${ui.view}:${Math.round(ui.probe)}`; if (next === signature) return;
    signature = next; current = viewSection(ui.view, ui.probe); renderSlice(atlas, current, canvas); texture.needsUpdate = true; listeners.forEach((f) => f());
  };
  return {
    root, canvas, listeners, texture, prime: paint,
    get section() { return current; },
    update(key: Key, ui: Ui, time: number, dt: number) {
      root.visible = key.usg > 0.01; if (!root.visible) return;
      paint(ui);
      const target = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(current.lateral, current.down.clone().negate(), current.lateral.clone().cross(current.down.clone().negate())));
      const k = first ? 1 : 1 - Math.exp(-dt * 5); first = false;
      quat.slerp(target, k); origin.lerp(current.origin, k); depth += (current.depth - depth) * k;
      rig.quaternion.copy(quat); rig.position.copy(origin).addScaledVector(current.down, -(1 - key.usg) * 4.5);
      sheet.scale.setScalar(depth); edge.scale.setScalar(depth); sweep.scale.setScalar(depth);
      const a = THREE.MathUtils.smoothstep(key.usg, 0.45, 1);
      screen.opacity = a * (0.8 + key.face * 0.18); edgeMat.opacity = a * 0.9; sweepMat.opacity = a * 0.4;
      sweep.rotation.z = Math.sin(time * 1.6) * HALF_ANGLE;
      probe.visible = key.usg > 0.04;
    },
  };
}
