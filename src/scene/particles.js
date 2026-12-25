import * as THREE from 'three';
import { CHANNEL, ROWS_Z, FLOW_SPEED, shared, TURBIDITY_GLSL } from './shared.js';

const LEN = CHANNEL.zEnd - CHANNEL.zStart;

/**
 * Floating trash: plastic bits, leaves and scum clumps riding the current.
 * Once the Bio-Lace floats are in, the first boom catches them and they pile
 * up upstream of it – nothing floats past into the treated water.
 */
export function createDebris({ count }) {
  const geo = new THREE.CircleGeometry(1, 6);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;                       // make each piece irregular
  for (let i = 1; i < pos.count; i++) pos.setXYZ(i, pos.getX(i) * (0.6 + Math.random() * 0.6), 0, pos.getZ(i) * (0.5 + Math.random() * 0.7));
  geo.computeVertexNormals();

  const data = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    data.set([(Math.random() * 2 - 1) * (CHANNEL.halfWidth - 0.25), CHANNEL.zStart + Math.random() * LEN, Math.random(), 0.035 + Math.random() * 0.09], i * 4);
  }
  geo.setAttribute('aData', new THREE.InstancedBufferAttribute(data, 4));

  const mat = new THREE.MeshStandardMaterial({ roughness: 0.75, side: THREE.DoubleSide });
  const extra = { uFlow: { value: FLOW_SPEED }, uBoom: { value: ROWS_Z[0] }, uLen: { value: LEN }, uZ0: { value: CHANNEL.zStart } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared, extra);
    sh.vertexShader = `attribute vec4 aData;\nuniform float uTime, uFlow, uInstalled, uBoom, uLen, uZ0;\n` + sh.vertexShader.replace('#include <project_vertex>', /* glsl */`
      float speed = uFlow * (0.8 + aData.z * 0.35);
      float z = uZ0 + mod(aData.y + uTime * speed - uZ0, uLen);
      float stopZ = uBoom - 0.16 - aData.z * 1.7;              // the trash pile behind the boom
      float vis = 1.0;
      if (z > uBoom - 0.1) vis = 1.0 - uInstalled;             // nothing gets past once installed
      else if (z > stopZ) z = mix(z, stopZ, uInstalled);
      float spin = uTime * (aData.z - 0.5) * 0.8;
      mat2 rot = mat2(cos(spin), -sin(spin), sin(spin), cos(spin));
      vec3 p = transformed * aData.w * vis;
      p.xz = rot * p.xz;
      p += vec3(aData.x + sin(uTime * 0.7 + aData.z * 20.0) * 0.05, ${CHANNEL.waterY.toFixed(2)} + 0.015 + sin(uTime * 1.9 + aData.z * 30.0) * 0.008, z);
      vec4 mvPosition = vec4(p, 1.0);
      #ifdef USE_INSTANCING
        mvPosition = instanceMatrix * mvPosition;
      #endif
      mvPosition = modelViewMatrix * mvPosition;
      gl_Position = projectionMatrix * mvPosition;`);
  };
  mat.customProgramCacheKey = () => 'debris';

  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const palette = ['#3b3426', '#4a4130', '#2d2a22', '#57503f', '#b9b4a6', '#3f4a36', '#2b2620', '#8a8476', '#4f5a62', '#6b3a2c', '#35302a', '#a09a8a'];
  const c = new THREE.Color();
  for (let i = 0; i < count; i++) mesh.setColorAt(i, c.set(palette[i % palette.length]));
  mesh.frustumCulled = false;          // positions are computed on the GPU
  mesh.renderOrder = 3;
  return mesh;
}

/**
 * Suspended sludge in the water column. Upstream it drifts with the flow;
 * at the Bio-Lace zone it is pulled onto the nearest rope, and downstream of
 * the zone the water is left clear.
 */
export function createSludge({ count, ropeXs, span }) {
  const pos = new Float32Array(count * 3), seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const depth = Math.pow(Math.random(), 1.8);                 // most near the surface where you can see them
    pos.set([(Math.random() * 2 - 1) * (CHANNEL.halfWidth - 0.1), CHANNEL.waterY - 0.03 - depth * 1.3, CHANNEL.zStart + Math.random() * LEN], i * 3);
    seed[i] = Math.random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const step = (ropeXs[ropeXs.length - 1] - ropeXs[0]) / (ropeXs.length - 1);

  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: {
      ...shared,
      uCapture: { value: 0 }, uScale: { value: 600 }, uFlow: { value: FLOW_SPEED },
      uLen: { value: LEN }, uZ0: { value: CHANNEL.zStart },
      uRows: { value: new THREE.Vector3(...ROWS_Z) },
      uRope0: { value: ropeXs[0] }, uRopeStep: { value: step }, uRopeN: { value: ropeXs.length - 1 },
    },
    vertexShader: /* glsl */`
      ${TURBIDITY_GLSL}
      attribute float aSeed;
      uniform float uCapture, uScale, uFlow, uLen, uZ0, uRope0, uRopeStep, uRopeN;
      uniform vec3 uRows;
      varying float vAlpha; varying vec3 vCol;
      void main() {
        float z = uZ0 + mod(position.z + uTime * uFlow * (0.7 + aSeed * 0.4) - uZ0, uLen);
        vec3 p = vec3(position.x + sin(uTime * 0.6 + aSeed * 40.0) * 0.08, position.y + sin(uTime * 0.8 + aSeed * 17.0) * 0.04, z);

        // capture: approach the rope zone → drawn onto the nearest rope
        float approach = smoothstep(${(ROWS_Z[0] - 3).toFixed(1)}, ${ROWS_Z[0].toFixed(1)}, z);
        float k = clamp(uCapture * 1.4 - aSeed * 0.4, 0.0, 1.0) * approach;
        float ri = clamp(floor((p.x - uRope0) / uRopeStep + 0.5), 0.0, uRopeN);
        float rowZ = aSeed < 0.33 ? uRows.x : (aSeed < 0.66 ? uRows.y : uRows.z);
        vec3 target = vec3(uRope0 + ri * uRopeStep + (aSeed - 0.5) * 0.09, clamp(p.y, -1.2, -0.08), rowZ + (fract(aSeed * 7.0) - 0.5) * 0.09);
        p = mix(p, target, k);

        // downstream of the zone, captured water carries no sludge
        float downstream = smoothstep(${(ROWS_Z[0] - 0.5).toFixed(1)}, ${(ROWS_Z[2] + 1).toFixed(1)}, z);
        float a = 1.0 - downstream * clamp(uCapture * 1.3, 0.0, 1.0);

        float depth = max(0.0, -p.y);
        float t = viewTurbidity(p);
        a *= exp(-depth * mix(0.6, 3.2, t));
        vAlpha = a * 0.85;
        vCol = mix(vec3(0.2, 0.17, 0.11), vec3(0.06, 0.05, 0.04), k);

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (0.022 + aSeed * 0.03) * uScale / max(0.3, -mv.z);
      }`,
    fragmentShader: /* glsl */`
      varying float vAlpha; varying vec3 vCol;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        gl_FragColor = vec4(vCol, smoothstep(0.5, 0.15, d) * vAlpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 1;          // before the water surface
  return { points, capture: mat.uniforms.uCapture, scale: mat.uniforms.uScale, span };
}

/**
 * Stage 01 close-up: glowing microbes drifting around the ropes that the
 * camera is looking at, settling onto the fibres as attach goes 0 → 1, then
 * fading into the dark biofilm as the sludge builds up.
 */
export function createMicrobes({ count, ropeXs, rows, ropeTop }) {
  const pos = new Float32Array(count * 3), tgt = new Float32Array(count * 3), seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const rx = ropeXs[Math.floor(Math.random() * ropeXs.length)];
    const rz = rows[Math.floor(Math.random() * rows.length)];
    const a = Math.random() * Math.PI * 2, y = ropeTop - Math.random() * 0.85;
    tgt.set([rx + Math.cos(a) * 0.068, y, rz + Math.sin(a) * 0.068], i * 3);
    const r = 0.12 + Math.random() * 0.45, b = Math.random() * Math.PI * 2;
    pos.set([rx + Math.cos(b) * r, y + (Math.random() - 0.5) * 0.4, rz + Math.sin(b) * r], i * 3);
    seed[i] = Math.random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aTarget', new THREE.BufferAttribute(tgt, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: shared.uTime, uAttach: { value: 0 }, uSludge: { value: 0 }, uScale: { value: 600 } },
    vertexShader: /* glsl */`
      attribute vec3 aTarget; attribute float aSeed;
      uniform float uTime, uAttach, uSludge, uScale;
      varying float vA;
      void main() {
        float t = uTime * 0.6 + aSeed * 30.0;
        vec3 drift = position + vec3(sin(t) * 0.05, sin(t * 1.3) * 0.04, cos(t * 0.9) * 0.05);
        float k = smoothstep(aSeed * 0.7, aSeed * 0.7 + 0.3, uAttach);
        vec3 p = mix(drift, aTarget, k);
        vA = (0.55 + 0.45 * sin(uTime * 3.0 + aSeed * 40.0)) * (1.0 - smoothstep(0.1, 0.7, uSludge));
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (0.012 + aSeed * 0.014) * uScale / max(0.2, -mv.z);
      }`,
    fragmentShader: /* glsl */`
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float core = smoothstep(0.5, 0.0, d);
        gl_FragColor = vec4(vec3(0.35, 1.0, 0.85) * core * vA * 1.6, core * vA);
        #include <colorspace_fragment>
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 4;
  return { points, attach: mat.uniforms.uAttach, sludge: mat.uniforms.uSludge, scale: mat.uniforms.uScale };
}
