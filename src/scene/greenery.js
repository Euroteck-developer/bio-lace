import * as THREE from 'three';
import { CHANNEL, LAMPS, shared } from './shared.js';
import { instanceModel, place, rng } from './models.js';
import { createPlayground } from './playground.js';

const BANK_Y = CHANNEL.wallTop;
/** Children's park on the left bank, downstream of where the Bio-Lace modules are staged. */
export const PARK = { x: -10.2, z: 6.5, r: 4.6 };
const PATH_X = -CHANNEL.halfWidth - 2.2;           // promenade along the left bank

function tiled(tex, rx, ry, srgb, aniso) {
  if (!tex) return null;
  const t = tex.clone();
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}
const inPark = (x, z, pad = 0) => Math.hypot(x - PARK.x, z - PARK.z) < PARK.r + pad;
const onPath = (x) => Math.abs(x - PATH_X) < 1.0;
/** hard guard: a prop of footprint radius r at x must stay clear of the nala and its walls */
const clearOfNala = (x, r) => Math.abs(x) - r >= CHANNEL.halfWidth + 0.55;

/**
 * Lawns, wind-blown grass, a riverside promenade with lamps and benches,
 * flower beds and shrubs, realistic trees, and the playground.
 */
export function createGreenery({ grassDiff, grassNor, wallDiff, models, aniso, mobile }) {
  const group = new THREE.Group();
  const R = rng(7);
  const zA = CHANNEL.zStart, zB = CHANNEL.zEnd;
  const len = zB - zA + 120, zMid = (zA + zB) / 2 - 30;

  /* ---- lawns ---- */
  const lawn = new THREE.MeshStandardMaterial({
    color: grassDiff ? '#a9cf6e' : '#5f8f3a',
    map: tiled(grassDiff, 28, 72, true, aniso),
    normalMap: tiled(grassNor, 28, 72, false, aniso),
    roughness: 0.95,
  });
  for (const side of [-1, 1]) {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(90, len), lawn);
    g.rotation.x = -Math.PI / 2;
    g.position.set(side * (CHANNEL.halfWidth + 0.5 + 45), BANK_Y, zMid);
    g.receiveShadow = true;
    group.add(g);
  }

  /* ---- promenade (paved path) along the left bank ---- */
  const path = new THREE.Mesh(new THREE.PlaneGeometry(1.7, len), new THREE.MeshStandardMaterial({
    color: '#cfc8b8', roughness: 0.9, map: tiled(wallDiff, 1, len / 1.7, true, aniso),
  }));
  path.rotation.x = -Math.PI / 2;
  path.position.set(PATH_X, BANK_Y + 0.008, zMid);
  path.receiveShadow = true;
  group.add(path);

  /* ---- grass blades (instanced, swaying in the wind on the GPU) ---- */
  const bladeGeo = new THREE.PlaneGeometry(0.03, 0.2, 1, 3);
  bladeGeo.translate(0, 0.1, 0);
  const bp = bladeGeo.attributes.position, bn = bladeGeo.attributes.normal;
  for (let i = 0; i < bp.count; i++) { bp.setX(i, bp.getX(i) * (1 - bp.getY(i) / 0.21)); bn.setXYZ(i, 0, 1, 0); }
  const bladeMat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8 });
  bladeMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = shared.uTime;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
      vec3 ip = instanceMatrix[3].xyz;
      float bend = pow(clamp(position.y / 0.2, 0.0, 1.0), 2.0);
      float gust = sin(uTime * 1.7 + ip.x * 0.6 + ip.z * 0.45) * 0.6 + sin(uTime * 3.1 + ip.z * 1.7) * 0.25;
      transformed.x += gust * 0.06 * bend;
      transformed.z += gust * 0.03 * bend;`);
  };
  const bladeCount = mobile ? 2500 : 6000;   // sparse: the eye should go to the water and the media
  // generate, then bin into 12 m chunks so off-screen grass is culled
  const CH = 12, bins = new Map();
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
  for (let i = 0; i < bladeCount; i++) {
    let x, z, tries = 0;
    do {
      const side = R() < 0.5 ? -1 : 1;
      x = side * (CHANNEL.halfWidth + 2.5 + Math.pow(R(), 1.3) * 11);   // the bank next to the nala stays plain lawn
      z = zA + 8 + Math.pow(R(), 0.55) * (zB - zA - 8);
      tries++;
    } while ((inPark(x, z, 0.6) || onPath(x)) && tries < 8);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), R() * Math.PI);
    const key = Math.floor(x / CH) + ':' + Math.floor(z / CH);
    if (!bins.has(key)) bins.set(key, []);
    bins.get(key).push([m.compose(p.set(x, BANK_Y, z), q, s.set(1, 0.5 + R() * 0.4, 1)).clone(), c.setHSL(0.27 + R() * 0.06, 0.5 + R() * 0.2, 0.2 + R() * 0.1).clone()]);
  }
  for (const list of bins.values()) {
    const blades = new THREE.InstancedMesh(bladeGeo, bladeMat, list.length);
    list.forEach(([mat4, col], k) => { blades.setMatrixAt(k, mat4); blades.setColorAt(k, col); });
    blades.receiveShadow = true;
    blades.computeBoundingSphere();
    group.add(blades);
  }

  /* ---- realistic trees (Poly Haven island tree, simplified + instanced) ---- */
  if (models.tree) {
    const trees = [];
    const nTrees = mobile ? 16 : 30;
    for (let i = 0; i < nTrees * 3 && trees.length < nTrees; i++) {
      const side = i % 2 ? 1 : -1;
      const x = side * (CHANNEL.halfWidth + 6.5 + R() * 18);
      const z = zA + R() * (zB - zA);
      if (inPark(x, z, 2) || (z > 2 && Math.abs(x) < 15)) continue;   // keep the park and the camera's view open
      trees.push(place(x, BANK_Y, z, R() * Math.PI * 2, 0.8 + R() * 0.45));
    }
    // shade trees behind the park
    for (let a = 0; a < 4; a++) {
      const ang = Math.PI * 0.65 + a / 3 * Math.PI * 0.7;
      trees.push(place(PARK.x + Math.cos(ang) * (PARK.r + 2.4), BANK_Y, PARK.z + Math.sin(ang) * (PARK.r + 2.4), R() * 6, 0.9 + R() * 0.25));
    }
    group.add(instanceModel(models.tree, trees, { size: 7 }));
  }

  /* ---- shrubs along the channel edge, flower beds and grass clumps ---- */
  if (models.shrub) {
    const list = [];
    for (let i = 0; i < (mobile ? 22 : 40); i++) {
      const side = i % 2 ? 1 : -1;
      const z = zA + 6 + R() * (zB - zA - 6);
      const sc = 0.8 + R() * 0.5, x = side * (CHANNEL.halfWidth + 2.5 + R() * 0.8);
      if (inPark(x, z, 0.5) || !clearOfNala(x, 0.9 * sc * 0.71)) continue;
      list.push(place(x, BANK_Y, z, R() * 6, sc));
    }
    group.add(instanceModel(models.shrub, list, { size: 0.9, axis: 'max', variants: true }));
  }
  if (models.flowers) {
    const list = [];
    for (let i = 0; i < 90; i++) {                                // beds ringing the park and lining the path
      const a = R() * Math.PI * 2, r = PARK.r + 0.9 + R() * 0.6;
      const x = i < 50 ? PARK.x + Math.cos(a) * r : PATH_X - 1.0 - R() * 0.4;
      const z = i < 50 ? PARK.z + Math.sin(a) * r : zA + 10 + R() * (zB - zA - 10);
      const sc = 0.7 + R() * 0.6;
      if ((i < 50 && Math.cos(a) > 0.9) || !clearOfNala(x, 0.45 * sc * 0.71)) continue;   // park entrance / nala guard
      list.push(place(x, BANK_Y, z, R() * 6, sc));
    }
    group.add(instanceModel(models.flowers, list, { size: 0.45, axis: 'max', variants: true, castShadow: false }));
  }
  if (models.grassclump) {
    const list = [];
    for (let i = 0; i < (mobile ? 12 : 25); i++) {
      const side = i % 2 ? 1 : -1;
      const sc = 0.7 + R() * 0.7, x = side * (CHANNEL.halfWidth + 3 + R() * 6), z = zA + 6 + R() * (zB - zA - 6);
      if (inPark(x, z, 0.4) || onPath(x) || !clearOfNala(x, 0.5 * sc * 0.71)) continue;
      list.push(place(x, BANK_Y, z, R() * 6, sc));
    }
    group.add(instanceModel(models.grassclump, list, { size: 0.5, axis: 'max', variants: true, castShadow: false }));
  }

  /* ---- promenade furniture: benches facing the water, street lamps ---- */
  if (models.bench) {
    const list = [];
    for (const z of [-18, -10, PARK.z - 6.2, PARK.z + 6.5, 14]) list.push(place(PATH_X + 0.85, BANK_Y, z, Math.PI / 2));
    group.add(instanceModel(models.bench, list, { size: 0.85 }));
  }
  if (models.lamp) {
    const list = [];
    for (let z = LAMPS.start; z < zB; z += LAMPS.step) list.push(place(PATH_X - 0.95, BANK_Y, z, Math.PI / 2));
    group.add(instanceModel(models.lamp, list, { size: 3.6 }));
  }

  /* ---- the playground ---- */
  const playground = createPlayground({ cx: PARK.x, cz: PARK.z, groundY: BANK_Y, radius: PARK.r });
  group.add(playground.group);

  return { group, update: (time) => playground.update(time) };
}
