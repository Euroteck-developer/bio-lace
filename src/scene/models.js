import * as THREE from 'three';

/**
 * Normalise a loaded glTF scene: scale it so its largest dimension along
 * `axis` equals `size`, sit its base on y = 0 and centre it on x/z.
 * Returns the matrix that does this (so it can be baked into instances).
 */
export function normaliseMatrix(object, { size = 1, axis = 'y' } = {}) {
  object.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(object, true);
  const dim = box.getSize(new THREE.Vector3());
  const s = size / (axis === 'max' ? Math.max(dim.x, dim.y, dim.z) : dim[axis]);
  const c = box.getCenter(new THREE.Vector3());
  return new THREE.Matrix4().makeScale(s, s, s).multiply(new THREE.Matrix4().makeTranslation(-c.x, -box.min.y, -c.z));
}

/** Wrap a glTF scene in a normalised group (for unique, animated objects). */
export function normalised(object, opts) {
  const wrap = new THREE.Group();
  const m = normaliseMatrix(object, opts);
  object.applyMatrix4(m);
  wrap.add(object);
  return wrap;
}

/**
 * Instance every mesh of a static glTF scene at many placements.
 * Placements are split into spatial chunks (`chunk` metres square) so that
 * frustum culling can skip the ones out of view – a single InstancedMesh
 * spanning the whole world is never culled.
 */
export function instanceModel(object, placements, { size = 1, axis = 'y', castShadow = true, receiveShadow = true, tint, chunk = 14, variants = false } = {}) {
  const group = new THREE.Group();
  const tmp = new THREE.Matrix4(), v = new THREE.Vector3();
  const binOf = (list) => {
    const bins = new Map();
    list.forEach((i) => {
      v.setFromMatrixPosition(placements[i]);
      const key = Math.floor(v.x / chunk) + ':' + Math.floor(v.z / chunk);
      if (!bins.has(key)) bins.set(key, []);
      bins.get(key).push(i);
    });
    return bins;
  };

  if (variants) {
    // "variant strip" assets: each mesh is one clump/plant laid out beside the others. Normalise every
    // variant by its own bounds (largest side = size) and give each placement exactly one variant, so a
    // placement is one small clump – never the whole metres-wide strip.
    object.updateMatrixWorld(true);
    const meshes = [];
    object.traverse((o) => { if (o.isMesh) meshes.push(o); });
    const box = new THREE.Box3(), dim = new THREE.Vector3(), c = new THREE.Vector3();
    meshes.forEach((o, vi) => {
      o.geometry.computeBoundingBox();
      box.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
      box.getSize(dim); box.getCenter(c);
      const s = size / (axis === 'y' ? dim.y : Math.max(dim.x, dim.y, dim.z));
      const norm = new THREE.Matrix4().makeScale(s, s, s).multiply(new THREE.Matrix4().makeTranslation(-c.x, -box.min.y, -c.z)).multiply(o.matrixWorld);
      const mine = placements.map((_, i) => i).filter((i) => i % meshes.length === vi);
      for (const idx of binOf(mine).values()) {
        const im = new THREE.InstancedMesh(o.geometry, o.material, idx.length);
        idx.forEach((pi, k) => im.setMatrixAt(k, tmp.multiplyMatrices(placements[pi], norm)));
        im.castShadow = castShadow; im.receiveShadow = receiveShadow;
        im.computeBoundingSphere();
        group.add(im);
      }
    });
    return group;
  }

  const norm = normaliseMatrix(object, { size, axis });
  const bins = binOf(placements.map((_, i) => i));
  object.traverse((o) => {
    if (!o.isMesh) return;
    const mat = tint ? o.material.clone() : o.material;
    for (const idx of bins.values()) {
      const im = new THREE.InstancedMesh(o.geometry, mat, idx.length);
      idx.forEach((pi, k) => im.setMatrixAt(k, tmp.multiplyMatrices(placements[pi], norm).multiply(o.matrixWorld)));
      if (tint) idx.forEach((pi, k) => im.setColorAt(k, tint(pi)));
      im.castShadow = castShadow;
      im.receiveShadow = receiveShadow;
      im.computeBoundingSphere();
      group.add(im);
    }
  });
  return group;
}

/** Build a placement matrix. */
export function place(x, y, z, rotY = 0, scale = 1) {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY),
    new THREE.Vector3(scale, scale, scale),
  );
}

/** Mulberry32 – deterministic random so the layout is identical on every load. */
export function rng(seed = 1) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
