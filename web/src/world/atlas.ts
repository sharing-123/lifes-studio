import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import atlasUrl from '../assets/heart-atlas.glb?url';
import meta from '../assets/atlas-meta.json';
import { tissue, setPresence, type Look, type Tissue } from './materials';
import type { Key, LayerId, Ui } from './state';

export type PartId = 'lv' | 'rv' | 'la' | 'ra' | 'septum' | 'mv' | 'tv' | 'av' | 'pv' | 'pap_l' | 'pap_r' | 'aorta' | 'pulm_a' | 'pulm_v' | 'cava' | 'cor_l' | 'cor_r' | 'veins';
type Group = 'walls' | 'valves' | 'inner' | 'great' | 'coro';

export const META = meta as unknown as { centroids: Record<PartId, number[]>; apex: number[] };
export const centroid = (id: PartId) => new THREE.Vector3().fromArray(META.centroids[id]);
export const APEX = new THREE.Vector3().fromArray(META.apex);

const LOOKS: Record<PartId, Look & { group: Group; layer: LayerId }> = {
  lv: { group: 'walls', layer: 'walls', color: '#74161f', cut: '#a8383c', sheen: '#ff8f7a' },
  rv: { group: 'walls', layer: 'walls', color: '#821d24', cut: '#a4464a', sheen: '#ff9a82' },
  la: { group: 'walls', layer: 'walls', color: '#7e2c3a', cut: '#b96a66', fibre: 0.45, sheen: '#ffb3a0' },
  ra: { group: 'walls', layer: 'walls', color: '#652439', cut: '#a9606a', fibre: 0.45, sheen: '#e9a6b4' },
  septum: { group: 'walls', layer: 'walls', color: '#6a161f', cut: '#94323a', sheen: '#e9705f' },
  mv: { group: 'valves', layer: 'valves', color: '#ecdcc4', cut: '#d8bfa4', grain: 0.35, fibre: 0.2, roughness: 0.34, clearcoat: 0.9, sheen: '#fff1dc', accent: '#ffe6b0' },
  tv: { group: 'valves', layer: 'valves', color: '#e4cdbb', cut: '#cfae9d', grain: 0.35, fibre: 0.2, roughness: 0.34, clearcoat: 0.9, sheen: '#ffe8dc', accent: '#ffe6b0' },
  av: { group: 'valves', layer: 'valves', color: '#f1e5cf', cut: '#d8c8ac', grain: 0.3, fibre: 0.2, roughness: 0.3, clearcoat: 0.9, sheen: '#fff4e0', accent: '#ffe6b0' },
  pv: { group: 'valves', layer: 'valves', color: '#dfd3c9', cut: '#c4b2a8', grain: 0.3, fibre: 0.2, roughness: 0.3, clearcoat: 0.9, sheen: '#f4ecff', accent: '#ffe6b0' },
  pap_l: { group: 'inner', layer: 'valves', color: '#b4524a', cut: '#9a3b38', accent: '#ffc48f' },
  pap_r: { group: 'inner', layer: 'valves', color: '#a95250', cut: '#93403f', accent: '#ffc48f' },
  aorta: { group: 'great', layer: 'great', color: '#a82f27', cut: '#7c2a2a', grain: 0.55, fibre: 0.15, vessel: true, accent: '#ff7a52', sheen: '#ffc0a4' },
  pulm_a: { group: 'great', layer: 'great', color: '#31507f', cut: '#2d3f62', grain: 0.55, fibre: 0.15, vessel: true, accent: '#79a8ff', sheen: '#a9c4ff' },
  pulm_v: { group: 'great', layer: 'great', color: '#9a433f', cut: '#74393a', grain: 0.55, fibre: 0.15, vessel: true, accent: '#ff8f6e', sheen: '#ffc4b4' },
  cava: { group: 'great', layer: 'great', color: '#2b3d6a', cut: '#26314f', grain: 0.55, fibre: 0.15, vessel: true, accent: '#6c93ee', sheen: '#9db4f0' },
  cor_l: { group: 'coro', layer: 'arteries', color: '#f07a45', cut: '#8d2d22', grain: 0.4, fibre: 0, roughness: 0.3, clearcoat: 0.85, vessel: true, accent: '#ff9448' },
  cor_r: { group: 'coro', layer: 'arteries', color: '#ec7c46', cut: '#8d2d22', grain: 0.4, fibre: 0, roughness: 0.3, clearcoat: 0.85, vessel: true, accent: '#ff9448' },
  veins: { group: 'coro', layer: 'veins', color: '#4f6fb0', cut: '#2b3d68', grain: 0.4, fibre: 0, roughness: 0.32, clearcoat: 0.85, vessel: true, accent: '#6fb4ff' },
};

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const LV = V(1.75, -0.65, -0.35), RV = V(-0.55, -0.85, 1.85), LA = V(0.85, 1.2, -1.45), RA = V(-1.85, 0.5, 0.15), AO = V(0.05, 2.15, -0.15), PA = V(0.8, 1.7, 1.25);
const mid = (a: THREE.Vector3, b: THREE.Vector3, k = 0.5) => a.clone().add(b).multiplyScalar(k);
export const EXPLODE: Record<PartId, THREE.Vector3> = {
  lv: LV, rv: RV, la: LA, ra: RA, septum: V(0, 0, 0), mv: mid(LV, LA, 0.42), tv: mid(RV, RA, 0.42), av: AO.clone().multiplyScalar(0.46), pv: PA.clone().multiplyScalar(0.46),
  pap_l: LV.clone().multiplyScalar(0.55), pap_r: RV.clone().multiplyScalar(0.55), aorta: AO, pulm_a: PA, pulm_v: LA.clone().multiplyScalar(1.35), cava: RA.clone().multiplyScalar(1.15),
  cor_l: LV.clone().multiplyScalar(1.22), cor_r: RV.clone().multiplyScalar(1.22), veins: V(1.1, -0.2, -1.9),
};

export interface Part { id: PartId; mesh: THREE.Mesh<THREE.BufferGeometry, Tissue>; group: Group; layer: LayerId; glow: number }
export interface Atlas { root: THREE.Group; parts: Part[]; byId: Record<PartId, Part> }

export async function loadAtlas(onProgress?: (ratio: number) => void): Promise<Atlas> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(atlasUrl, (e) => { if (e.total) onProgress?.(e.loaded / e.total); });
  gltf.scene.updateMatrixWorld(true);
  const root = new THREE.Group(); const parts: Part[] = []; const found: THREE.Mesh[] = [];
  gltf.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) found.push(o as THREE.Mesh); });
  for (const src of found) {
    const id = (src.name in LOOKS ? src.name : src.parent?.name) as PartId; const look = LOOKS[id]; if (!look) continue;

    const g = new THREE.BufferGeometry();
    for (const [from, to] of [['position', 'position'], ['normal', 'normal']] as const) {
      const a = src.geometry.getAttribute(from); const out = new Float32Array(a.count * 3);
      for (let i = 0; i < a.count; i++) out.set([a.getX(i), a.getY(i), a.getZ(i)], i * 3);
      g.setAttribute(to, new THREE.BufferAttribute(out, 3));
    }
    g.setIndex(src.geometry.getIndex());
    g.applyMatrix4(src.matrixWorld); g.normalizeNormals();
    const uv = src.geometry.getAttribute('uv');
    if (look.vessel) { const d = new Float32Array(g.getAttribute('position').count); if (uv) for (let i = 0; i < d.length; i++) d[i] = uv.getX(i); g.setAttribute('aDist', new THREE.BufferAttribute(d, 1)); }
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, tissue(look)); mesh.name = id; mesh.castShadow = mesh.receiveShadow = true;
    if (look.group !== 'walls') { mesh.renderOrder = 1; }
    root.add(mesh); parts.push({ id, mesh, group: look.group, layer: look.layer, glow: 0 });
  }
  paintFat(parts);
  return { root, parts, byId: Object.fromEntries(parts.map((p) => [p.id, p])) as Record<PartId, Part> };
}

function paintFat(parts: Part[]) {
  const CELL = 0.3; const grid = new Map<string, number[]>(); const key = (x: number, y: number, z: number) => `${x},${y},${z}`;
  for (const p of parts) if (p.group === 'coro') { const a = p.mesh.geometry.getAttribute('position'); for (let i = 0; i < a.count; i += 6) { const v = [a.getX(i), a.getY(i), a.getZ(i)]; const k = key(Math.floor(v[0] / CELL), Math.floor(v[1] / CELL), Math.floor(v[2] / CELL)); let c = grid.get(k); if (!c) grid.set(k, (c = [])); c.push(...v); } }
  for (const p of parts) {
    if (p.group !== 'walls') continue; const a = p.mesh.geometry.getAttribute('position'); const fat = new Float32Array(a.count);
    for (let i = 0; i < a.count; i++) {
      const x = a.getX(i), y = a.getY(i), z = a.getZ(i); let best = CELL * CELL;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) { const c = grid.get(key(Math.floor(x / CELL) + dx, Math.floor(y / CELL) + dy, Math.floor(z / CELL) + dz)); if (c) for (let j = 0; j < c.length; j += 3) best = Math.min(best, (c[j] - x) ** 2 + (c[j + 1] - y) ** 2 + (c[j + 2] - z) ** 2); }
      fat[i] = Math.max(0, 1 - Math.sqrt(best) / CELL);
    }
    p.mesh.geometry.setAttribute('aFat', new THREE.BufferAttribute(fat, 1));
  }
}

export function updateAtlas(atlas: Atlas, key: Key, ui: Ui, hover: string | null, time: number, dt: number) {
  const explode = ui.explode ?? key.explode;
  const ghostBase = ui.mode === 'surface' ? 0 : key.ghost;
  for (const p of atlas.parts) {
    p.mesh.position.copy(EXPLODE[p.id]).multiplyScalar(explode);
    let fade = 1, ghost = 0;
    if (p.group === 'walls') ghost = ghostBase;
    if (p.group === 'great') { fade = key.great; ghost = ghostBase * 0.45; }
    if (p.group === 'coro') fade = Math.min(1, key.coro);
    if (p.group === 'inner' || p.group === 'valves') p.mesh.material.tissue.uCutColor.value.set(p.group === 'valves' ? '#cdb094' : '#93403f');
    if (ui.hidden[p.layer]) fade = 0;
    const selected = ui.selected === p.id; const hovered = hover === p.id;
    if (selected) { fade = Math.max(fade, 0.95); ghost = 0; }
    else if (ui.selected && p.group === 'walls') ghost = Math.max(ghost, 0.5);
    setPresence(p.mesh, fade, ghost);
    const u = p.mesh.material.tissue;
    const target = selected ? 0.85 : hovered ? 0.45 : p.group === 'inner' || p.group === 'valves' ? key.inner * 0.16 : p.group === 'coro' ? 0.1 + Math.max(0, key.coro - 1) * 0.35 : 0;
    p.glow += (target - p.glow) * Math.min(1, dt * 9); u.uGlow.value = p.glow;
    u.uFlow.value = p.group === 'coro' || p.group === 'great' ? key.flow * (p.group === 'coro' ? 1 : 0.55) : 0;
    u.uTime.value = time;
  }
}
