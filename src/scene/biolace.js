import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CHANNEL, ROWS_Z, patchUnderwater } from './shared.js';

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
      transformed += objectNormal * uSludge * 0.006 * smoothstep(0.35, 0.8, _bv);`,
    afterColor: /* glsl */`
      // sludge collects underwater first, then creeps up the wet fibres
      float sub = smoothstep(0.15, -0.25, vWP.y);
      float sn = fbm3(vWP * 55.0) * 0.6 + fbm3(vWP * 9.0) * 0.4 + sub * 0.35;
      float cover = smoothstep(1.0 - uSludge * 1.3, 1.32 - uSludge * 1.3, sn);
      float grain = vnoise3(vWP * 140.0);
      vec3 sludgeCol = mix(vec3(0.016, 0.014, 0.011), vec3(0.075, 0.058, 0.035), grain * grain);
      // the whole rope stains brown first, then the black sludge colonies take over
      diffuseColor.rgb *= mix(vec3(1.0), vec3(0.52, 0.45, 0.34), smoothstep(0.0, 0.6, uSludge));
      diffuseColor.rgb = mix(diffuseColor.rgb, sludgeCol, cover);
      // wet fibres are darker even before sludge arrives
      diffuseColor.rgb *= mix(1.0, 0.72, sub * uInstalled);`,
    afterRoughness: `roughnessFactor = mix(roughnessFactor, 0.42, cover);`,
    afterOpaque: /* glsl */`
      float fres = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 2.0);
      // light glows through the thin fibre edges; the core of each strand lets the scene show through
      gl_FragColor.rgb += vec3(0.82, 0.95, 0.92) * fres * 0.35 * (1.0 - cover);
      float stain = smoothstep(0.0, 0.6, uSludge);
      gl_FragColor.a = mix(mix(0.24, 0.88, fres), 1.0, max(cover, stain * 0.55));
      // dappled sunlight on the submerged fibres wherever the water is clear enough to see them
      float seen = (1.0 - viewTurbidity(vWP)) * step(vWP.y, 0.0);
      gl_FragColor.rgb += vec3(0.5, 0.72, 0.66) * caustic(vWP.xz * 3.0 + vWP.y, uTime) * seen * 0.55 * (1.0 - cover);`,
  });
}

/**
 * Three rows of floating Bio-Lace modules: an HDPE float pipe across the
 * channel with braided ropes hanging into the water.
 */
export function createModules({ mobile }) {
  const sludge = { value: 0 };
  const ropeMat = createRopeMaterial(sludge);
  const perRow = mobile ? 7 : 9;
  const ropeLen = 1.22;
  const ropeGeo = makeRopeGeometry({ len: ropeLen, detail: mobile ? 0.6 : 1, loops: mobile ? 26 : 46 });
  // the row the camera studies in close-up gets denser strands and more lace loops
  const ropeGeoHi = mobile ? ropeGeo : makeRopeGeometry({ len: ropeLen, detail: 1.35, loops: 60 });
  const floatMat = new THREE.MeshPhysicalMaterial({ color: '#dfe6e3', roughness: 0.38, clearcoat: 0.4, clearcoatRoughness: 0.5 });
  const bandMat = new THREE.MeshStandardMaterial({ color: '#078744', roughness: 0.55 });   // brand band on the beams
  const steelMat = new THREE.MeshStandardMaterial({ color: '#6d726f', roughness: 0.45, metalness: 0.8 });
  const hairMat = new THREE.LineBasicMaterial({ color: '#dfe7e3', transparent: true, opacity: 0.35, depthWrite: false });
  const span = CHANNEL.halfWidth * 2 - 0.6;

  const rows = ROWS_Z.map((z, r) => {
    const row = new THREE.Group();
    row.position.z = z;

    // HDPE beam spanning wall to wall, resting on steel brackets bolted to the walls
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, CHANNEL.halfWidth * 2 - 0.02, 20), floatMat);
    pipe.rotation.z = Math.PI / 2;
    row.add(pipe);
    for (const side of [-1, 1]) {
      const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.34, 0.3), steelMat);
      bracket.position.set(side * (CHANNEL.halfWidth - 0.08), -0.08, 0);
      row.add(bracket);
    }
    for (const x of [-span / 2 + 0.35, 0, span / 2 - 0.35]) {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.114, 0.114, 0.14, 20), bandMat);
      band.rotation.z = Math.PI / 2; band.position.x = x; row.add(band);
    }

    const ropes = new THREE.InstancedMesh(r === ROWS_Z.length - 1 ? ropeGeoHi : ropeGeo, ropeMat, perRow);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    const xs = [];
    for (let i = 0; i < perRow; i++) {
      const x = -span / 2 + 0.3 + (i / (perRow - 1)) * (span - 0.6);
      xs.push(x);
      q.setFromEuler(new THREE.Euler(0, Math.random() * TAU, 0));
      s.set(1, 0.9 + Math.random() * 0.2, 1);
      m.compose(new THREE.Vector3(x, -0.06, 0), q, s);
      ropes.setMatrixAt(i, m);
    }
    ropes.computeBoundingSphere();
    ropes.renderOrder = 1;                                   // translucent: draw before the water surface
    row.add(ropes);

    // loose fibre hairs around each rope
    const hairCount = (mobile ? 90 : 170) * perRow;
    const hp = new Float32Array(hairCount * 6);
    for (let i = 0; i < hairCount; i++) {
      const x0 = xs[i % perRow], a = Math.random() * TAU, y = -0.08 - Math.random() * ropeLen, r0 = 0.055;
      const l = 0.015 + Math.random() * 0.05;
      hp.set([x0 + Math.cos(a) * r0, y, Math.sin(a) * r0, x0 + Math.cos(a) * (r0 + l), y + (Math.random() - 0.5) * 0.03, Math.sin(a) * (r0 + l)], i * 6);
    }
    const hg = new THREE.BufferGeometry();
    hg.setAttribute('position', new THREE.BufferAttribute(hp, 3));
    const hairs = new THREE.LineSegments(hg, hairMat);
    row.add(hairs);

    row.userData = { xs, phase: r * 1.7, ropes, hairs };
    return row;
  });

  const group = new THREE.Group();
  rows.forEach(r => group.add(r));

  const hairClean = new THREE.Color('#dfe7e3'), hairDirty = new THREE.Color('#1c1814');
  const center = new THREE.Vector3();
  const rowProgress = [0, 0, 0];
  const smooth = (t) => t * t * (3 - 2 * t);
  return {
    group, rows, sludge, ropeLen, center, rowProgress,
    /**
     * install 0..1: the rows are lifted one after another off the left bank,
     * swung over the wall and lowered into the nala; ropes unroll as they go in.
     * y: final beam height (resting on the wall brackets).
     */
    update({ y, install, sludgeAmt, time, still }) {
      sludge.value = sludgeAmt;
      hairMat.color.copy(hairClean).lerp(hairDirty, Math.min(1, sludgeAmt * 1.2));
      center.set(0, 0, 0);
      rows.forEach((row, i) => {
        const p = Math.min(1, Math.max(0, install * 1.75 - i * 0.375));
        rowProgress[i] = p;
        const e = smooth(p);
        // staged on the bank (beam along the channel) → arc over the wall → resting across the channel
        const bankX = -4.9 - i * 0.75, bankY = CHANNEL.wallTop + 0.42, bankZ = ROWS_Z[1];
        const x = (1 - e) * (1 - e) * bankX + 2 * (1 - e) * e * (bankX * 0.35) + e * e * 0;
        const yy = (1 - e) * (1 - e) * bankY + 2 * (1 - e) * e * (bankY + 1.6) + e * e * y;
        const z = bankZ + (ROWS_Z[i] - bankZ) * e;
        const settled = p >= 1 ? 1 : 0;
        const bob = still ? 0 : Math.sin(time * 1.3 + row.userData.phase) * 0.025 * settled;
        row.position.set(x, yy + bob, z);
        row.rotation.set(still ? 0 : Math.sin(time * 0.9 + row.userData.phase) * 0.025 * settled, (1 - e) * Math.PI / 2, 0);
        const unroll = 0.12 + 0.88 * smooth(Math.min(1, Math.max(0, (p - 0.55) / 0.45)));
        row.userData.ropes.scale.y = unroll;
        row.userData.hairs.scale.y = unroll;
        center.add(row.position);
      });
      center.multiplyScalar(1 / rows.length);
    },
  };
}
