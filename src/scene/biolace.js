import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MODULE, MODULES_Z, patchUnderwater } from './shared.js';

const TAU = Math.PI * 2;

/**
 * One braided Bio-Lace rope, hanging down the -Y axis from y = 0.
 * Two counter-rotating strand sets weave over/under, lace loops stick out of
 * the braid, and the whole thing is merged into a single geometry so a row of
 * ropes is one instanced draw call.
 */
export function makeRopeGeometry({ len = 1.3, R = 0.05, strands = 6, tube = 0.016, loops = 46, detail = 1 }) {
  const parts = [];
  const turns = len * 3.6;
  for (let i = 0; i < strands; i++) {
    const dir = i % 2 ? 1 : -1;
    const phase = Math.floor(i / 2) / (strands / 2) * TAU + (dir > 0 ? 0 : Math.PI / 3);
    const pts = [];
    for (let k = 0; k <= 120; k++) {
      const t = k / 120, th = t * turns * TAU, a = phase + dir * th;
      const r = R + R * 0.22 * dir * Math.sin(6 * th + phase * 3);
      pts.push(new THREE.Vector3(Math.cos(a) * r, -t * len, Math.sin(a) * r));
    }
    parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), Math.round(140 * detail), tube, 6, false));
  }
  const core = new THREE.CylinderGeometry(R * 0.6, R * 0.6, len, 10, 1, true);
  core.translate(0, -len / 2, 0);
  parts.push(core);

  const dummy = new THREE.Object3D();
  for (let i = 0; i < loops; i++) {
    const y = -Math.random() * len, a = Math.random() * TAU, rr = R * 1.15;
    const torus = new THREE.TorusGeometry(R * 0.55 * (0.7 + Math.random() * 0.7), tube * 0.22, 4, 14, Math.PI * 1.45);
    dummy.position.set(Math.cos(a) * rr, y, Math.sin(a) * rr);
    dummy.lookAt(Math.cos(a) * 5, y + (Math.random() - 0.5) * 2, Math.sin(a) * 5);
    dummy.rotateX(Math.PI / 2 + (Math.random() - 0.5) * 0.9);
    dummy.rotateZ(Math.random() * TAU);
    dummy.updateMatrix();
    torus.applyMatrix4(dummy.matrix);
    parts.push(torus);
  }
  for (const g of parts) { g.deleteAttribute('uv'); }
  const merged = mergeGeometries(parts, false);
  parts.forEach(g => g.dispose());
  return merged;
}

/** Sludge-darkening fibre material shared by every rope. */
export function createRopeMaterial(sludgeUniform) {
  // translucent polymer fibre: milky and see-through, solid only where sludge has built up
  const mat = new THREE.MeshStandardMaterial({ name: 'rope', color: '#f2f6f3', roughness: 0.45, metalness: 0, transparent: true });
  return patchUnderwater(mat, {
    extraUniforms: { uSludge: sludgeUniform },
    vertex: /* glsl */`
      vec3 _bp = position;
      #ifdef USE_INSTANCING
        _bp += instanceMatrix[3].xyz * 3.7;
      #endif
      float _bv = fbm3(_bp * 26.0);
      transformed += objectNormal * uSludge * 0.006 * smoothstep(0.35, 0.8, _bv);
      // strands lean a little downstream (+z, world) and sway in the slow current; more towards the free end
      float _d = clamp(-position.y / ${MODULE.strandLen.toFixed(2)}, 0.0, 1.0);
      float _ph = 0.0;
      mat3 _toLocal = mat3(1.0);
      #ifdef USE_INSTANCING
        _ph = instanceMatrix[3].x * 7.0 + instanceMatrix[3].z * 3.0;
        _toLocal = transpose(mat3(instanceMatrix));
      #endif
      vec3 _lean = vec3(0.012 * sin(uTime * 0.6 + _ph * 1.3), 0.0, 0.04 + 0.018 * sin(uTime * 0.8 + _ph));
      transformed += _toLocal * _lean * _d * _d;`,
    afterColor: /* glsl */`
      // the stain of this module (follows the load: M1 most biofilm … M4 almost white)
      float sl = uSludge * stainAt(vWP.z);
      // braided lace: fine diagonal bands along each cord (cheap strands get their braid from this)
      float braid = sin(vWP.y * 110.0 + (vWP.x + vWP.z) * 70.0) * sin(vWP.y * 110.0 - (vWP.x - vWP.z) * 70.0);
      diffuseColor.rgb *= 0.84 + 0.16 * smoothstep(-0.4, 0.4, braid);
      // sludge collects underwater first, then creeps up the wet fibres
      float sub = smoothstep(0.15, -0.25, vWP.y);
      float sn = fbm3(vWP * 55.0) * 0.6 + fbm3(vWP * 9.0) * 0.4 + sub * 0.35;
      // patchy biofilm, never a solid colour: more on the submerged part and in noise blotches
      float pk = clamp(sl * (0.5 + 0.9 * sub) * (0.45 + 1.0 * sn), 0.0, 1.0);
      float cover = smoothstep(1.0 - sl * 0.6, 1.3 - sl * 0.6, sn) * smoothstep(0.45, 0.6, sl) * 0.7;   // a few dark colonies, only on module 1
      float grain = vnoise3(vWP * 140.0);
      vec3 sludgeCol = mix(vec3(0.10, 0.075, 0.045), vec3(0.18, 0.14, 0.085), grain * grain);   // dark brown, not black
      vec3 stainTone = mix(vec3(0.79, 0.68, 0.50), vec3(0.43, 0.33, 0.21), smoothstep(0.3, 0.8, pk));   // light tan → mid-brown
      diffuseColor.rgb *= mix(vec3(1.0), stainTone, smoothstep(0.0, 0.3, pk));
      diffuseColor.rgb = mix(diffuseColor.rgb, sludgeCol, cover);
      // wet fibres are darker even before sludge arrives
      diffuseColor.rgb *= mix(1.0, 0.72, sub * uInstalled);`,
    afterRoughness: `roughnessFactor = mix(roughnessFactor, 0.42, cover);`,
    afterOpaque: /* glsl */`
      float fres = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 2.0);
      // light glows through the thin fibre edges; the core of each strand lets the scene show through
      float stain = smoothstep(0.0, 0.3, pk);
      gl_FragColor.rgb += vec3(0.82, 0.95, 0.92) * fres * 0.35 * (1.0 - cover) * (1.0 - 0.75 * stain);
      gl_FragColor.a = mix(mix(0.24, 0.88, fres), 1.0, max(cover, stain * 0.8));
      // dappled sunlight on the submerged fibres wherever the water is clear enough to see them
      float seen = (1.0 - viewTurbidity(vWP)) * step(vWP.y, 0.0);
      gl_FragColor.rgb += vec3(0.5, 0.72, 0.66) * caustic(vWP.xz * 3.0 + vWP.y, uTime) * seen * 0.55 * (1.0 - cover) * (1.0 - 0.6 * stain);`,
  });
}

/**
 * Bio-Lace modules as approved (v7): installed opposite the street lamps, 9 m apart.
 * Steel rails only along the two walls (at the waterline, on small brackets); taut threads
 * span wall to wall with a slight sag and carry the lace strands. Everything below the rails
 * is fully submerged. Every module carries the same strand grid.
 */
export function createModules({ mobile }) {
  const sludge = { value: 0 };
  // only the module studied in the closest close-up (the last one) is translucent; the others draw
  // opaque so the GPU can reject hidden pixels (many overlapping translucent strands are fill-rate heavy)
  const strandMat = createRopeMaterial(sludge);
  const strandMatOpaque = createRopeMaterial(sludge);
  strandMatOpaque.transparent = false;
  const steel = new THREE.MeshStandardMaterial({ color: '#a9b0b4', metalness: 0.9, roughness: 0.35 });
  const threadMat = new THREE.MeshStandardMaterial({ color: '#efefe8', roughness: 0.6 });

  const { length: L, width: W, strandLen, frameY, railY } = MODULE;
  const pitchX = mobile ? 0.17 : MODULE.pitchX, pitchZ = MODULE.pitchZ;
  const nx = Math.floor(W / pitchX), nz = Math.floor(L / pitchZ);
  const x0 = -((nx - 1) * pitchX) / 2, z0 = -((nz - 1) * pitchZ) / 2;
  const railX = W / 2 + 0.015;                         // rails hug the wall faces
  const SAG = 0.02;
  const sagAt = (x) => SAG * (1 - (x / railX) ** 2);

  // strands: braided lace on every module (never plain rods) – near braid for the front rows each close-up studies,
  // a lighter far braid behind (and for every strand on mobile)
  const cheap = makeRopeGeometry({ len: strandLen, R: 0.016, strands: 4, tube: 0.006, loops: 4, detail: 0.15 });
  const detailed = mobile ? null : makeRopeGeometry({ len: strandLen, R: 0.016, strands: 4, tube: 0.0055, loops: 14, detail: 0.35 });
  const nearMeshes = [];   // [mesh, moduleZ] – only the studied module casts strand shadows (speed)

  // one sagging thread, shared by every row (instanced)
  const pts = [];
  for (let k = 0; k <= 24; k++) { const x = -railX + (2 * railX * k) / 24; pts.push(new THREE.Vector3(x, -sagAt(x), 0)); }
  const threadGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.0045, 5);
  const railGeo = new THREE.BoxGeometry(0.05, 0.07, L);
  const bracketGeo = new THREE.BoxGeometry(0.06, 0.06, 0.08);

  const group = new THREE.Group();
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0), I = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
  const focusIndex = MODULES_Z.length - 1;

  // rails + brackets for all modules: 2 instanced draws
  const rails = new THREE.InstancedMesh(railGeo, steel, MODULES_Z.length * 2);
  const brackets = new THREE.InstancedMesh(bracketGeo, steel, MODULES_Z.length * 4);
  let ri = 0, bi = 0;
  MODULES_Z.forEach((zc) => {
    for (const side of [-1, 1]) {
      rails.setMatrixAt(ri++, m.compose(p.set(side * railX, railY, zc), I, one));
      for (const dz of [-L / 2 + 0.07, L / 2 - 0.07]) brackets.setMatrixAt(bi++, m.compose(p.set(side * (railX + 0.01), railY + 0.05, zc + dz), I, one));
    }
  });
  for (const im of [rails, brackets]) { im.castShadow = im.receiveShadow = true; im.computeBoundingSphere(); group.add(im); }

  // threads for all modules: 1 instanced draw
  const threads = new THREE.InstancedMesh(threadGeo, threadMat, MODULES_Z.length * nz);
  let ti = 0;
  MODULES_Z.forEach((zc) => { for (let j = 0; j < nz; j++) threads.setMatrixAt(ti++, m.compose(p.set(0, frameY, zc + z0 + j * pitchZ), I, one)); });
  threads.computeBoundingSphere();
  group.add(threads);

  // strands, per module (so frustum culling works)
  MODULES_Z.forEach((zc, mi) => {
    const cheapList = [], detailList = [];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const close = detailed && j >= nz - 3;   // front rows of every module
      const x = x0 + i * pitchX + (Math.random() - 0.5) * 0.02;
      (close ? detailList : cheapList).push([x, zc + z0 + j * pitchZ + (Math.random() - 0.5) * 0.02]);
    }
    // the front rows exist twice (full-detail braid + light braid): only the studied module shows the full detail
    const sets = [[cheap, cheapList, null], [detailed, detailList, 'near'], [detailed ? cheap : null, detailList, 'farFront']];
    for (const [geo, list, role] of sets) {
      if (!geo || !list.length) continue;
      const im = new THREE.InstancedMesh(geo, mi === focusIndex ? strandMat : strandMatOpaque, list.length);
      list.forEach(([x, z], k) => {
        q.setFromAxisAngle(up, Math.random() * TAU);
        m.compose(p.set(x, frameY - sagAt(x) - 0.005, z), q, s.set(1, 0.9 + Math.random() * 0.2, 1));
        im.setMatrixAt(k, m);
      });
      im.computeBoundingSphere();
      im.castShadow = false;
      if (role) { nearMeshes.push([im, zc, role]); im.visible = role === 'farFront'; }
      im.renderOrder = 1;
      group.add(im);
    }
  });

  return {
    group,
    sludge,
    /** strand layout for particles / focus: x0 + i*pitchX, moduleZ + z0 + j*pitchZ */
    strandGrid: { x0, pitchX, nx, z0, pitchZ, nz, modulesZ: MODULES_Z, top: frameY, len: strandLen },
    update({ sludgeAmt, focusZ }) {
      sludge.value = sludgeAmt;
      if (focusZ !== undefined) for (const [im, zc, role] of nearMeshes) {
        const studied = Math.abs(zc - focusZ) < 4.5;
        im.visible = role === 'near' ? studied : !studied;
        im.castShadow = role === 'near' && studied;
      }
    },
  };
}
