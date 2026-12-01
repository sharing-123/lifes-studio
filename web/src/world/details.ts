import * as THREE from 'three';
import { centroid, type Atlas, type PartId } from './atlas';
import type { Key, Ui } from './state';

const points = (g: THREE.BufferGeometry) => {
  const a = g.getAttribute('position'); const out: THREE.Vector3[] = [];
  for (let i = 0; i < a.count; i++) out.push(new THREE.Vector3(a.getX(i), a.getY(i), a.getZ(i)));
  return out;
};

export function buildPericardium(atlas: Atlas) {
  const W = 72, H = 48;
  const verts = (['lv', 'rv', 'la', 'ra'] as PartId[]).flatMap((id) => points(atlas.byId[id].mesh.geometry));
  const centre = new THREE.Box3().setFromPoints(verts).getCenter(new THREE.Vector3());
  const radius = new Float32Array((W + 1) * (H + 1));
  for (const v of verts) {
    const d = v.clone().sub(centre); const r = d.length();
    const x = Math.round(((Math.atan2(d.z, d.x) / (2 * Math.PI) + 1) % 1) * W), y = Math.round((Math.acos(d.y / r) / Math.PI) * H);
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const j = Math.max(0, Math.min(H, y + dy)) * (W + 1) + ((x + dx + W) % W); radius[j] = Math.max(radius[j], r); }
  }
  for (let pass = 0; pass < 14; pass++) {
    const next = radius.slice();
    for (let y = 0; y <= H; y++) for (let x = 0; x < W; x++) {
      const at = (i: number, j: number) => radius[Math.max(0, Math.min(H, j)) * (W + 1) + ((i + W) % W)];
      const avg = (at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1)) / 4;
      next[y * (W + 1) + x] = pass < 9 ? Math.max(radius[y * (W + 1) + x], avg) : avg;
    }
    radius.set(next);
  }
  const surface = (u: number, v: number, extra: number, out: THREE.Vector3) => {
    const x = Math.round(u * W) % W, y = Math.round(v * H);
    const r = radius[y * (W + 1) + x] + 0.2 + extra; const th = u * Math.PI * 2, ph = v * Math.PI;
    return out.set(Math.cos(th) * Math.sin(ph) * r, Math.cos(ph) * r, Math.sin(th) * Math.sin(ph) * r).add(centre);
  };
  const outer = new THREE.MeshPhysicalMaterial({ color: '#e9dccb', roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.12, iridescence: 0.5, iridescenceIOR: 1.34, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false, sheen: 0.6, sheenColor: new THREE.Color('#ffd9c0') });
  const inner = outer.clone(); inner.color.set('#c99a8f'); inner.iridescence = 0;
  const edge = new THREE.LineBasicMaterial({ color: '#f3ddb4', transparent: true, opacity: 0.8 });
  const root = new THREE.Group(); const petals: { group: THREE.Group; hinge: THREE.Vector3; axis: THREE.Vector3; out: THREE.Vector3 }[] = [];
  const N = 5, TOP = 0.045, BOTTOM = 0.955;
  for (let k = 0; k < N; k++) {
    const u0 = k / N + 0.13, du = 1 / N; const group = new THREE.Group();
    const hinge = surface((u0 + du / 2) % 1, 0.86, 0, new THREE.Vector3());
    for (const [extra, mat] of [[0.07, outer], [0, inner]] as const) {
      const g = new THREE.PlaneGeometry(1, 1, 18, 40); const a = g.getAttribute('position'); const p = new THREE.Vector3();
      for (let i = 0; i < a.count; i++) { const u = (u0 + (a.getX(i) + 0.5) * du) % 1, v = TOP + (0.5 - a.getY(i)) * (BOTTOM - TOP); surface(u, v, extra, p).sub(hinge); a.setXYZ(i, p.x, p.y, p.z); }
      g.computeVertexNormals(); group.add(new THREE.Mesh(g, mat));
    }
    const rim: THREE.Vector3[] = []; const S = 40;
    for (let i = 0; i <= S; i++) rim.push(surface(u0 % 1, TOP + (i / S) * (BOTTOM - TOP), 0.07, new THREE.Vector3()).sub(hinge));
    for (let i = 0; i <= 18; i++) rim.push(surface((u0 + (i / 18) * du) % 1, BOTTOM, 0.07, new THREE.Vector3()).sub(hinge));
    for (let i = S; i >= 0; i--) rim.push(surface((u0 + du) % 1, TOP + (i / S) * (BOTTOM - TOP), 0.07, new THREE.Vector3()).sub(hinge));
    for (let i = 18; i >= 0; i--) rim.push(surface((u0 + (i / 18) * du) % 1, TOP, 0.07, new THREE.Vector3()).sub(hinge));
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(rim), edge));
    group.position.copy(hinge); root.add(group);
    const dir = hinge.clone().sub(centre).setY(0).normalize();
    petals.push({ group, hinge, out: dir, axis: new THREE.Vector3(0, 1, 0).cross(dir).normalize() });
  }
  return {
    root,
    update(key: Key, ui: Ui) {
      const presence = ui.hidden.peri ? 0 : key.peri; const open = ui.open ?? key.periOpen;
      root.visible = presence > 0.01;
      outer.opacity = presence * (0.34 - open * 0.08); inner.opacity = presence * 0.2; edge.opacity = presence * 0.85;
      for (const p of petals) {
        p.group.quaternion.setFromAxisAngle(p.axis, open * 1.05);
        p.group.position.copy(p.hinge).addScaledVector(p.out, open * 0.75); p.group.position.y -= open * 0.25;
      }
    },
  };
}

export function buildChordae(atlas: Atlas) {
  const root = new THREE.Group();
  const mat = new THREE.MeshPhysicalMaterial({ color: '#f4e7cf', roughness: 0.3, clearcoat: 1, transparent: true, emissive: '#8a6a3a', emissiveIntensity: 0.25 });
  for (const [pap, valve] of [['pap_l', 'mv'], ['pap_r', 'tv']] as const) {
    const muscle = points(atlas.byId[pap].mesh.geometry); const leaf = points(atlas.byId[valve].mesh.geometry); const target = centroid(valve);
    const tips = muscle.slice().sort((a, b) => a.distanceToSquared(target) - b.distanceToSquared(target)).filter((_, i) => i % 5 === 0).slice(0, 14);
    const papC = centroid(pap);
    const rimPts = leaf.slice().sort((a, b) => a.distanceToSquared(papC) - b.distanceToSquared(papC)).slice(0, Math.floor(leaf.length * 0.45));
    for (let i = 0; i < 18; i++) {
      const to = rimPts[Math.floor((i / 18) * rimPts.length)];
      const from = tips.reduce((best, t) => (t.distanceToSquared(to) < best.distanceToSquared(to) ? t : best), tips[i % tips.length]);
      if (from.distanceTo(to) > 1.6) continue;
      const m = from.clone().lerp(to, 0.5).add(new THREE.Vector3(Math.sin(i * 2.1) * 0.05, -0.03, Math.cos(i * 1.7) * 0.05));
      root.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(from, m, to), 20, 0.0065, 5), mat));
    }
  }
  return {
    root,
    update(key: Key, ui: Ui) {
      const explode = ui.explode ?? key.explode;
      const a = key.inner * Math.max(0, 1 - explode * 5) * (ui.hidden.valves ? 0 : 1);
      root.visible = a > 0.02; mat.opacity = a;
    },
  };
}

export function buildCirculation(atlas: Atlas) {
  const extreme = (id: PartId, score: (v: THREE.Vector3) => number) => points(atlas.byId[id].mesh.geometry).reduce((b, v) => (score(v) > score(b) ? v : b));
  const near = (id: PartId, score: (v: THREE.Vector3) => number) => {
    const all = points(atlas.byId[id].mesh.geometry).sort((a, b) => score(b) - score(a)).slice(0, 80);
    return all.reduce((s, v) => s.add(v), new THREE.Vector3()).divideScalar(all.length);
  };
  const c = centroid; const apexward = (id: PartId) => c(id).lerp(extreme('lv', (v) => -v.y), 0.22);
  const right = [near('cava', (v) => v.y), c('cava').lerp(c('ra'), 0.55), c('ra'), c('tv'), apexward('rv'), c('rv'), c('pv'), c('pulm_a'), near('pulm_a', (v) => -v.x)];
  const left = [near('pulm_v', (v) => v.x), c('pulm_v').lerp(c('la'), 0.5), c('la'), c('mv'), apexward('lv'), c('av'), c('av').add(new THREE.Vector3(-0.05, 0.75, 0)), near('aorta', (v) => v.y), near('aorta', (v) => -v.y - Math.abs(v.x - 0.5))];
  const root = new THREE.Group(); const COUNT = 150;
  const streams = [{ path: right, color: '#5f8dff' }, { path: left, color: '#ff6a45' }].map(({ path, color }) => {
    const curve = new THREE.CatmullRomCurve3(path, false, 'centripetal');
    const lineMat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.35, depthTest: false, blending: THREE.AdditiveBlending });
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getSpacedPoints(160)), lineMat); line.renderOrder = 5;
    const dotMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.9), transparent: true, depthTest: false, blending: THREE.AdditiveBlending });
    const dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.028, 8, 6), dotMat, COUNT); dots.renderOrder = 6; dots.frustumCulled = false;
    root.add(line, dots); return { curve, dots, lineMat, dotMat };
  });
  const dummy = new THREE.Object3D(); const p = new THREE.Vector3(); const jit = new THREE.Vector3();
  return {
    root,
    update(key: Key, ui: Ui, time: number) {
      const a = key.flow * Math.max(0, 1 - (ui.explode ?? key.explode) * 1.6);
      root.visible = a > 0.02; if (!root.visible) return;
      for (const s of streams) {
        s.lineMat.opacity = a * 0.3; s.dotMat.opacity = a;
        for (let i = 0; i < COUNT; i++) {
          const t = (i / COUNT + time * 0.075) % 1; s.curve.getPointAt(t, p);
          jit.set(Math.sin(i * 12.9), Math.sin(i * 4.7), Math.cos(i * 7.3)).multiplyScalar(0.075);
          dummy.position.copy(p).add(jit);
          dummy.scale.setScalar((0.35 + ((i * 37) % 11) / 12) * Math.min(1, Math.min(t, 1 - t) * 14));
          dummy.updateMatrix(); s.dots.setMatrixAt(i, dummy.matrix);
        }
        s.dots.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
