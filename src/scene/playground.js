import * as THREE from 'three';

/*
 * A children's playground built from real-world proportions (EN 1176-ish):
 * powder-coated steel frames, rubber seats on chains, a stainless slide chute,
 * a see-saw, a merry-go-round, a poured-rubber safety surface and a low fence.
 * Everything is created in code so it matches the realistic scene lighting
 * (no low-poly downloads). Moving parts are returned for animation.
 */

const mat = {
  red:    new THREE.MeshStandardMaterial({ color: '#c8382a', roughness: 0.42, metalness: 0.25 }),
  yellow: new THREE.MeshStandardMaterial({ color: '#f1b528', roughness: 0.42, metalness: 0.2 }),
  blue:   new THREE.MeshStandardMaterial({ color: '#2a63c9', roughness: 0.42, metalness: 0.25 }),
  green:  new THREE.MeshStandardMaterial({ color: '#2f9a55', roughness: 0.45, metalness: 0.2 }),
  steel:  new THREE.MeshStandardMaterial({ color: '#c9cdd0', roughness: 0.22, metalness: 1 }),
  chain:  new THREE.MeshStandardMaterial({ color: '#9aa0a4', roughness: 0.35, metalness: 1 }),
  rubber: new THREE.MeshStandardMaterial({ color: '#1d1f22', roughness: 0.8 }),
  wood:   new THREE.MeshStandardMaterial({ color: '#8b5a35', roughness: 0.75 }),
  plastic:new THREE.MeshStandardMaterial({ color: '#f1b528', roughness: 0.3, side: THREE.DoubleSide }),
};

function tube(a, b, r, m) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, dir.length(), 14), m);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);

function swingSet() {
  const g = new THREE.Group(), swings = [];
  const H = 2.25, half = 1.4, spread = 0.75;
  for (const z of [-half, half]) {                               // A-frame ends
    g.add(tube(V(-spread, 0, z), V(0, H, z), 0.045, mat.red));
    g.add(tube(V(spread, 0, z), V(0, H, z), 0.045, mat.red));
    g.add(tube(V(-spread * 0.45, H * 0.4, z), V(spread * 0.45, H * 0.4, z), 0.03, mat.red));
  }
  g.add(tube(V(0, H, -half - 0.1), V(0, H, half + 0.1), 0.055, mat.red));   // top beam
  for (const z of [-0.55, 0.55]) {
    const pivot = new THREE.Group();
    pivot.position.set(0, H - 0.05, z);
    for (const dz of [-0.2, 0.2]) {                              // chains as thin links
      for (let k = 0; k < 18; k++) {
        const link = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.005, 5, 10), mat.chain);
        link.position.set(0, -0.05 - k * 0.092, dz);
        link.rotation.y = k % 2 ? Math.PI / 2 : 0;
        link.scale.y = 2.2;
        pivot.add(link);
      }
    }
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.035, 0.46), mat.rubber);
    seat.position.y = -1.72;
    pivot.add(seat);
    g.add(pivot);
    swings.push(pivot);
  }
  return { g, swings };
}

function slide() {
  const g = new THREE.Group();
  const P = 1.4;                                                 // platform height
  for (const [x, z] of [[-0.45, -0.45], [0.45, -0.45], [-0.45, 0.45], [0.45, 0.45]]) g.add(tube(V(x, 0, z), V(x, P + 0.9, z), 0.04, mat.blue));
  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.06, 0.95), mat.wood);
  deck.position.y = P; g.add(deck);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(0.8, 0.55, 4), mat.red);
  roof.position.y = P + 1.18; roof.rotation.y = Math.PI / 4; g.add(roof);
  for (const z of [-0.45, 0.45]) g.add(tube(V(-0.45, P + 0.55, z), V(0.45, P + 0.55, z), 0.025, mat.yellow));   // guard rails
  // ladder
  for (const z of [-0.22, 0.22]) g.add(tube(V(-0.48, P, z), V(-1.05, 0, z), 0.03, mat.yellow));
  for (let k = 1; k < 6; k++) { const t = k / 6; g.add(tube(V(-0.48 - 0.57 * t, P * (1 - t), -0.22), V(-0.48 - 0.57 * t, P * (1 - t), 0.22), 0.02, mat.steel)); }
  // stainless chute: a U-profile swept along a curve
  const curve = new THREE.CatmullRomCurve3([V(0.47, P, 0), V(1.2, P - 0.55, 0), V(2.1, 0.45, 0), V(2.7, 0.3, 0)]);
  const N = 40, W = 0.25, rim = 0.16, prof = [];
  for (let i = 0; i <= 10; i++) { const a = Math.PI * (i / 10); prof.push([-Math.cos(a) * W, rim - Math.sin(a) * rim]); }
  const pos = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const c = curve.getPointAt(i / N);
    for (const [pz, py] of prof) pos.push(c.x, c.y + py, pz);
  }
  const C = prof.length;
  for (let i = 0; i < N; i++) for (let j = 0; j < C - 1; j++) { const a = i * C + j, b = a + C; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const chuteGeo = new THREE.BufferGeometry();
  chuteGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  chuteGeo.setIndex(idx); chuteGeo.computeVertexNormals();
  g.add(new THREE.Mesh(chuteGeo, new THREE.MeshStandardMaterial({ color: '#dfe3e6', roughness: 0.15, metalness: 1, side: THREE.DoubleSide })));
  return { g };
}

function seeSaw() {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.5, 16), mat.green);
  base.position.y = 0.25; g.add(base);
  const beam = new THREE.Group(); beam.position.y = 0.52; g.add(beam);
  const plank = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.06, 0.26), mat.yellow); beam.add(plank);
  for (const x of [-1.3, 1.3]) {
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.05, 0.3), mat.red); seat.position.set(x, 0.05, 0); beam.add(seat);
    beam.add(tube(V(x * 0.83, 0.03, -0.12), V(x * 0.83, 0.32, -0.12), 0.018, mat.steel));
    beam.add(tube(V(x * 0.83, 0.03, 0.12), V(x * 0.83, 0.32, 0.12), 0.018, mat.steel));
    beam.add(tube(V(x * 0.83, 0.32, -0.13), V(x * 0.83, 0.32, 0.13), 0.018, mat.steel));
  }
  return { g, beam };
}

function merryGoRound() {
  const g = new THREE.Group();
  const spin = new THREE.Group(); g.add(spin);
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.07, 40), mat.blue); disc.position.y = 0.22; spin.add(disc);
  for (let i = 0; i < 4; i++) {
    const a = i / 4 * Math.PI * 2;
    spin.add(tube(V(Math.cos(a) * 0.15, 0.26, Math.sin(a) * 0.15), V(Math.cos(a) * 0.85, 0.75, Math.sin(a) * 0.85), 0.022, mat.yellow));
  }
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.022, 8, 48), mat.yellow);
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.75; spin.add(ring);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.6, 16), mat.red); hub.position.y = 0.5; spin.add(hub);
  return { g, spin };
}

/** Build the whole playground at (cx, groundY, cz). */
export function createPlayground({ cx, cz, groundY, radius }) {
  const group = new THREE.Group();
  group.position.set(cx, groundY, cz);

  // poured-rubber safety surface (two-tone) with a concrete kerb
  const surf = new THREE.Mesh(new THREE.CircleGeometry(radius, 64), new THREE.MeshStandardMaterial({ color: '#2f7d55', roughness: 0.95 }));
  surf.rotation.x = -Math.PI / 2; surf.position.y = 0.012; group.add(surf);
  const inner = new THREE.Mesh(new THREE.RingGeometry(radius * 0.32, radius * 0.5, 64), new THREE.MeshStandardMaterial({ color: '#c0503a', roughness: 0.95 }));
  inner.rotation.x = -Math.PI / 2; inner.position.y = 0.014; group.add(inner);
  const kerb = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.08, 8, 72), new THREE.MeshStandardMaterial({ color: '#b7b2a6', roughness: 0.85 }));
  kerb.rotation.x = -Math.PI / 2; kerb.position.y = 0.03; group.add(kerb);

  const sw = swingSet(); sw.g.position.set(-1.6, 0, 2.2); sw.g.rotation.y = 0.15; group.add(sw.g);
  const sl = slide(); sl.g.position.set(-2.2, 0, -1.6); sl.g.rotation.y = -0.5; group.add(sl.g);
  const ss = seeSaw(); ss.g.position.set(1.7, 0, -2.3); ss.g.rotation.y = 0.9; group.add(ss.g);
  const mg = merryGoRound(); mg.g.position.set(1.6, 0, 1.2); group.add(mg.g);

  // low wooden fence with a gap facing the nala (+x)
  const posts = [];
  for (let i = 0; i < 40; i++) {
    const a = i / 40 * Math.PI * 2;
    if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.32) continue;     // entrance
    posts.push(a);
  }
  const postGeo = new THREE.BoxGeometry(0.08, 0.75, 0.08);
  const postMesh = new THREE.InstancedMesh(postGeo, mat.wood, posts.length);
  const m = new THREE.Matrix4();
  posts.forEach((a, i) => postMesh.setMatrixAt(i, m.makeTranslation(Math.cos(a) * (radius + 0.35), 0.375, Math.sin(a) * (radius + 0.35))));
  group.add(postMesh);
  for (const h of [0.3, 0.62]) {
    const rail = new THREE.Mesh(new THREE.TorusGeometry(radius + 0.35, 0.025, 6, 80, Math.PI * 2 - 0.68), mat.wood);
    rail.rotation.x = -Math.PI / 2; rail.rotation.z = 0.34; rail.position.y = h; group.add(rail);
  }

  group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  surf.castShadow = inner.castShadow = kerb.castShadow = false;

  return {
    group,
    update(time) {
      sw.swings.forEach((p, i) => { p.rotation.z = Math.sin(time * 1.9 + i * 1.3) * (0.32 + i * 0.12); });
      ss.beam.rotation.z = Math.sin(time * 1.1) * 0.22;
      mg.spin.rotation.y = time * 0.7;
    },
  };
}
