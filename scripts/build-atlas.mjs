import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const [heartPath, vascPath, outDir, tools] = process.argv.slice(2);
const req = createRequire(path.join(path.resolve(tools), 'x.js'));
const load = async (n) => import(pathToFileURL(req.resolve(n)).href);
const { NodeIO, Document } = await load('@gltf-transform/core');
const { ALL_EXTENSIONS } = await load('@gltf-transform/extensions');
const { meshopt } = await load('@gltf-transform/functions');
const { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } = await load('meshoptimizer');
await MeshoptEncoder.ready; await MeshoptDecoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

const SPEC = [
  ['lv', 'h', /(heart_)?left_ventricle$/, 8, 24000, 0],
  ['rv', 'h', /(heart_)?right_ventricle$/, 8, 30000, 0],
  ['la', 'h', /left_cardiac_atrium$/, 8, 26000, 0],
  ['ra', 'h', /right_cardiac_atrium$/, 8, 30000, 0],
  ['septum', 'h', /interventricular_septum$/, 8, 9000, 0],
  ['mv', 'h', /mitral_valve$/, 3, 7000, 0],
  ['tv', 'h', /tricuspid_valve$/, 3, 9000, 0],
  ['av', 'h', /aortic_valve$/, 3, 4000, 0],
  ['pv', 'h', /pulmonary_valve$/, 3, 7000, 0],
  ['pap_l', 'h', /papillary.*(anterolateral|posteromedial)$/, 2, 3000, 0],
  ['pap_r', 'h', /papillary.*(_anterior|_medial|_posterior)$/, 2, 2000, 0],
  ['aorta', 'v', /^(ascending_aorta|aortic_arch|aorta|descending_aorta(_[ab])?|brachiocephalic_artery(_[ab])?|left_common_carotid_artery(_[ab])?|left_subclavian_artery(_[ab])?)$/, 5, 26000, 2.15],
  ['pulm_a', 'v', /^pulmonary_(trunk|artery(_[LR])?)$/, 5, 16000, 1.75],
  ['pulm_v', 'v', /^pulmonary_vein(_[LR]_(inf|sup))?$/, 5, 14000, 1.55],
  ['cava', 'v', /^(superior_vena_cava|inferior_vena_cava(_[ab])?|vena_cava|brachiocephalic_vein(_[LR])?)$/, 5, 14000, 2.1],
  ['cor_l', 'v', /(left_coronary|of_left_coronary|left_anterior_descending|left_marginal|anterior_interventricular|circumflex)/, 1, 20000, 1.7],
  ['cor_r', 'v', /(right_coronary|right_marginal|of_right_coronary|posterior_interventricular)/, 1, 16000, 1.7],
  ['veins', 'v', /(coronary_sinus|cardiac_vein)/, 1, 18000, 1.7],
];

const clean = (n) => n.replace(/^VH_[MF]_/, '');
async function read(file) {
  const doc = await io.read(file); const out = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh(); if (!mesh) continue; const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const p = prim.getAttribute('POSITION'); const idx = prim.getIndices(); const pos = []; const v = [0, 0, 0];
      for (let i = 0; i < p.getCount(); i++) { p.getElement(i, v); const [x, y, z] = v; pos.push(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]); }
      const tri = idx ? Array.from(idx.getArray()) : [...Array(p.getCount()).keys()];
      out.push({ name: clean(node.getName()), pos, tri });
    }
  }
  return out;
}
const src = { h: await read(heartPath), v: await read(vascPath) };
console.log('vascular nodes:', src.v.map((n) => n.name).filter((n) => /coron|cardiac|aort|pulm|cava|marginal|interventr|circumflex|diagonal/.test(n)).join(' '));

const core = src.h.flatMap((n) => n.pos);
const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
core.forEach((x, i) => { const k = i % 3; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; });
const center = lo.map((x, k) => (x + hi[k]) / 2); const half = (hi[1] - lo[1]) / 2; const S = 2 / half;

function weld(parts) {
  const map = new Map(); const pos = []; const tri = [];
  for (const part of parts) {
    const remap = [];
    for (let i = 0; i < part.pos.length; i += 3) {
      const q = [0, 1, 2].map((k) => (part.pos[i + k] - center[k]) * S);
      const key = q.map((x) => Math.round(x * 2000)).join();
      let j = map.get(key); if (j === undefined) { j = pos.length / 3; pos.push(...q); map.set(key, j); } remap.push(j);
    }
    for (let i = 0; i < part.tri.length; i += 3) { const [a, b, c] = [0, 1, 2].map((k) => remap[part.tri[i + k]]); if (a !== b && b !== c && a !== c) tri.push(a, b, c); }
  }
  return { pos: Float32Array.from(pos), tri: Uint32Array.from(tri) };
}
function neighbours(g) {
  const n = Array.from({ length: g.pos.length / 3 }, () => new Set());
  for (let i = 0; i < g.tri.length; i += 3) { const t = g.tri.subarray(i, i + 3); for (let k = 0; k < 3; k++) { n[t[k]].add(t[(k + 1) % 3]); n[t[(k + 1) % 3]].add(t[k]); } }
  return n;
}
function taubin(g, passes) {
  const nb = neighbours(g);
  for (let it = 0; it < passes * 2; it++) {
    const f = it % 2 ? -0.53 : 0.5; const next = g.pos.slice();
    nb.forEach((set, i) => { if (!set.size) return; for (let k = 0; k < 3; k++) { let s = 0; for (const j of set) s += g.pos[j * 3 + k]; next[i * 3 + k] += f * (s / set.size - g.pos[i * 3 + k]); } });
    g.pos = next;
  }
}
function crop(g, r) {
  const keep = [];
  for (let i = 0; i < g.tri.length; i += 3) {
    const c = [0, 1, 2].map((k) => (g.pos[g.tri[i] * 3 + k] + g.pos[g.tri[i + 1] * 3 + k] + g.pos[g.tri[i + 2] * 3 + k]) / 3);
    if (Math.hypot(c[0], c[1] * 0.82, c[2]) < r * 2) keep.push(g.tri[i], g.tri[i + 1], g.tri[i + 2]);
  }
  g.tri = Uint32Array.from(keep);
}
function compact(g) {
  const remap = new Map(); const pos = []; const tri = new Uint32Array(g.tri.length);
  g.tri.forEach((v, i) => { let j = remap.get(v); if (j === undefined) { j = remap.size; remap.set(v, j); pos.push(g.pos[v * 3], g.pos[v * 3 + 1], g.pos[v * 3 + 2]); } tri[i] = j; });
  return { pos: Float32Array.from(pos), tri };
}
function normals(g) {
  const n = new Float32Array(g.pos.length);
  for (let i = 0; i < g.tri.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => g.tri[i + k] * 3); const p = g.pos;
    const u = [0, 1, 2].map((k) => p[b + k] - p[a + k]), v = [0, 1, 2].map((k) => p[c + k] - p[a + k]);
    const x = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const o of [a, b, c]) for (let k = 0; k < 3; k++) n[o + k] += x[k];
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  return n;
}
const boundary = (g) => { const e = new Map(); for (let i = 0; i < g.tri.length; i += 3) for (let k = 0; k < 3; k++) { const a = g.tri[i + k], b = g.tri[i + (k + 1) % 3]; const key = a < b ? a + '_' + b : b + '_' + a; e.set(key, (e.get(key) || 0) + 1); } return [...e.values()].filter((x) => x !== 2).length; };
const centroid = (g) => { const c = [0, 0, 0]; for (let i = 0; i < g.pos.length; i++) c[i % 3] += g.pos[i]; return c.map((x) => +(x / (g.pos.length / 3)).toFixed(4)); };
const farthest = (g, p) => { let best = 0, at = [0, 0, 0]; for (let i = 0; i < g.pos.length; i += 3) { const d = Math.hypot(g.pos[i] - p[0], g.pos[i + 1] - p[1], g.pos[i + 2] - p[2]); if (d > best) { best = d; at = [g.pos[i], g.pos[i + 1], g.pos[i + 2]]; } } return at.map((x) => +x.toFixed(4)); };

function geodesic(g, seed) {
  const nb = neighbours(g); const N = nb.length; const d = new Float64Array(N).fill(Infinity); const heap = [];
  const push = (v, i) => { heap.push([v, i]); let c = heap.length - 1; while (c) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (;;) { let m = c; for (const k of [2 * c + 1, 2 * c + 2]) if (k < heap.length && heap[k][0] < heap[m][0]) m = k; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
  const dist = (a, p) => Math.hypot(g.pos[a * 3] - p[0], g.pos[a * 3 + 1] - p[1], g.pos[a * 3 + 2] - p[2]);
  const todo = new Set(Array.from({ length: N }, (_, i) => i));
  while (todo.size) {
    let s = -1, best = Infinity; for (const i of todo) { const x = dist(i, seed); if (x < best) { best = x; s = i; } }
    d[s] = best; push(best, s);
    while (heap.length) { const [v, i] = pop(); if (v > d[i]) continue; todo.delete(i); for (const j of nb[i]) { const nv = v + dist(j, [g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2]]); if (nv < d[j]) { d[j] = nv; push(nv, j); } } }
  }
  return d;
}

const geo = {};
for (const [id, s, re, passes, max, r] of SPEC) {
  const parts = src[s].filter((n) => re.test(n.name)); if (!parts.length) { console.log('MISSING', id); continue; }
  let g = weld(parts); if (r) crop(g, r); g = compact(g); taubin(g, passes);
  if (g.tri.length / 3 > max) { const [tri] = MeshoptSimplifier.simplify(g.tri, g.pos, 3, max * 3, 0.004); g = compact({ pos: g.pos, tri }); }
  geo[id] = g; console.log(id, parts.length, 'tris', g.tri.length / 3, 'openEdges', boundary(g), 'c', centroid(g).join(','));
}

const C = Object.fromEntries(Object.entries(geo).map(([k, g]) => [k, centroid(g)]));
const meta = { centroids: C, apex: farthest(geo.lv, C.mv), halfHeight: 2 };
const seeds = { cor_l: C.av, cor_r: C.av, aorta: C.av, pulm_a: C.pv, pulm_v: C.la, cava: C.ra, veins: C.ra };

const doc = new Document(); const buffer = doc.createBuffer(); const scene = doc.createScene();
for (const [id, g] of Object.entries(geo)) {
  const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buffer);
  const prim = doc.createPrimitive().setAttribute('POSITION', acc('VEC3', g.pos)).setAttribute('NORMAL', acc('VEC3', normals(g))).setIndices(acc('SCALAR', g.tri));
  if (seeds[id]) { const d = geodesic(g, seeds[id]); const uv = new Float32Array(d.length * 2); d.forEach((x, i) => { uv[i * 2] = x; }); prim.setAttribute('TEXCOORD_0', acc('VEC2', uv)); }
  scene.addChild(doc.createNode(id).setMesh(doc.createMesh(id).addPrimitive(prim)));
}
await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 14 }));
fs.mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, 'heart-atlas.glb'); await io.write(out, doc);
fs.writeFileSync(path.join(outDir, 'atlas-meta.json'), JSON.stringify(meta));
console.log('bytes', fs.statSync(out).size, JSON.stringify({ apex: meta.apex }));
