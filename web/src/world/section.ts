import * as THREE from 'three';
import { centroid, type Atlas } from './atlas';
import type { Section as UsSection } from './ultrasound';
import type { Key, Ui } from './state';

const OFF = 40;
const offsetShell = (g: THREE.BufferGeometry, d: number) => {
  const out = g.clone(); const p = out.getAttribute('position'); const n = g.getAttribute('normal');
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + n.getX(i) * d, p.getY(i) + n.getY(i) * d, p.getZ(i) + n.getZ(i) * d);
  return out;
};

export function buildSection(atlas: Atlas) {
  const planes = { myo: new THREE.Plane(), epi: new THREE.Plane(), endo: new THREE.Plane() };
  for (const p of atlas.parts) if (p.group !== 'valves' && p.group !== 'inner') p.mesh.material.clippingPlanes = [planes.myo];
  const root = new THREE.Group();
  const shellMat = (color: string, plane: THREE.Plane, rough: number) => new THREE.MeshPhysicalMaterial({ color, roughness: rough, clearcoat: 0.28, clearcoatRoughness: 0.4, envMapIntensity: 0.55, side: THREE.DoubleSide, transparent: true, clippingPlanes: [plane], sheen: 0.7, sheenColor: new THREE.Color('#ffe3c4') });
  const epiMat = shellMat('#c2904e', planes.epi, 0.52), endoMat = shellMat('#d98f88', planes.endo, 0.46);
  for (const id of ['lv', 'rv'] as const) {
    const g = atlas.byId[id].mesh.geometry;
    const epi = new THREE.Mesh(offsetShell(g, 0.05), epiMat), endo = new THREE.Mesh(offsetShell(g, -0.05), endoMat);
    epi.userData.part = endo.userData.part = id; root.add(epi, endo);
  }
  const depth = centroid('lv').z - 0.05;
  const keep = new THREE.Vector3(); const toCam = new THREE.Vector3();
  return {
    root, planes,
    update(key: Key, ui: Ui, body: THREE.Object3D, camera: THREE.Camera, us: UsSection) {
      const explode = ui.explode ?? key.explode; const cut = ui.cut ?? key.cut;
      const layered = Math.min(1, key.cut * 3);
      root.visible = layered > 0.01 && cut > 0.01 && !ui.hidden.walls;
      epiMat.opacity = endoMat.opacity = layered;
      for (const m of root.children) m.position.copy(atlas.byId[m.userData.part as 'lv'].mesh.position);
      body.updateWorldMatrix(true, false);
      if (key.usg > 0.05) {
        toCam.copy(camera.position); body.worldToLocal(toCam).sub(us.origin);
        keep.copy(us.normal).multiplyScalar(toCam.dot(us.normal) > 0 ? -1 : 1);
        const t = THREE.MathUtils.smoothstep(key.usg, 0.35, 1);
        planes.myo.set(keep, -keep.dot(us.origin) + 0.012 + (1 - t) * 5).applyMatrix4(body.matrixWorld);
        planes.epi.copy(planes.myo); planes.endo.copy(planes.myo);
      } else {
        const c = cut > 0.005 ? THREE.MathUtils.lerp(2.5 + explode * 4, depth, cut) : OFF;
        keep.set(0, 0, -1);
        planes.myo.set(keep, c).applyMatrix4(body.matrixWorld);
        planes.epi.set(keep, cut > 0.005 ? c - 0.55 * cut : OFF).applyMatrix4(body.matrixWorld);
        planes.endo.set(keep, cut > 0.005 ? c + 0.42 * cut : OFF).applyMatrix4(body.matrixWorld);
      }
    },
  };
}
