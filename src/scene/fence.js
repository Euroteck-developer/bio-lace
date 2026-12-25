import * as THREE from 'three';
import { CHANNEL, ROWS_Z } from './shared.js';

/**
 * Steel safety railing along both channel edges: galvanised posts every
 * 1.5 m, top and mid rails, and a brand-green band on every 4th post.
 * Instanced: one draw call each for posts, bands and rails.
 * Gaps are left where the Bio-Lace beams rest on the walls.
 */
export function createFence({ mobile }) {
  const group = new THREE.Group();
  const x0 = CHANNEL.halfWidth + 0.42;
  const y0 = CHANNEL.wallTop + 0.12;                 // top of the coping
  const H = 1.05, step = 1.5;
  const zA = CHANNEL.zStart + 2, zB = CHANNEL.zEnd - 1;
  const nearBeam = (z) => ROWS_Z.some((rz) => Math.abs(z - rz) < 0.55);

  const steel = new THREE.MeshStandardMaterial({ color: '#b9bfc2', metalness: 0.9, roughness: 0.32 });
  const green = new THREE.MeshStandardMaterial({ color: '#078744', metalness: 0.3, roughness: 0.45 });
  const seg = mobile ? 6 : 10;

  const postGeo = new THREE.CylinderGeometry(0.028, 0.032, H, seg);
  postGeo.translate(0, H / 2, 0);
  const capGeo = new THREE.SphereGeometry(0.036, seg, 6);
  capGeo.translate(0, H, 0);
  const postParts = [];
  for (const side of [-1, 1]) for (let z = zA; z <= zB; z += step) if (!nearBeam(z)) postParts.push([side * x0, z]);

  const posts = new THREE.InstancedMesh(postGeo, steel, postParts.length);
  const caps = new THREE.InstancedMesh(capGeo, steel, postParts.length);
  const bandGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.09, seg);
  bandGeo.translate(0, H - 0.16, 0);
  const banded = postParts.filter((_, i) => i % 4 === 0);
  const bands = new THREE.InstancedMesh(bandGeo, green, banded.length);
  const m = new THREE.Matrix4();
  postParts.forEach(([x, z], i) => { m.makeTranslation(x, y0, z); posts.setMatrixAt(i, m); caps.setMatrixAt(i, m); });
  banded.forEach(([x, z], i) => bands.setMatrixAt(i, m.makeTranslation(x, y0, z)));

  // rails: one long tube per run between beam gaps, at two heights
  const runs = [];
  for (const side of [-1, 1]) {
    let start = zA;
    const cuts = [...ROWS_Z].sort((a, b) => a - b);
    for (const rz of cuts) { runs.push([side, start, rz - 0.55]); start = rz + 0.55; }
    runs.push([side, start, zB]);
  }
  const railGeo = new THREE.CylinderGeometry(0.022, 0.022, 1, seg);
  railGeo.rotateX(Math.PI / 2);                      // along z
  const rails = new THREE.InstancedMesh(railGeo, steel, runs.length * 2);
  const q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  let k = 0;
  for (const [side, a, b] of runs) for (const h of [H - 0.02, H * 0.5]) {
    m.compose(p.set(side * x0, y0 + h, (a + b) / 2), q, s.set(1, 1, Math.max(0.01, b - a)));
    rails.setMatrixAt(k++, m);
  }

  for (const im of [posts, caps, bands, rails]) { im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); group.add(im); }
  return group;
}
