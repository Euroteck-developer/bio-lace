import * as THREE from 'three';
import { CHANNEL, MODULE, MODULES_Z, FLOW_SPEED, shared, TURBIDITY_GLSL, NOISE_GLSL } from './shared.js';

/**
 * Flowing nala surface. Written from scratch after studying three's Water2:
 * two scrolling normal maps give the current, an equirect sky gives Fresnel
 * reflections, and the shared turbidity field decides – per metre of channel –
 * whether the water is sewage-dark with scum and foam, or clear enough to see
 * the bed and the submerged Bio-Lace through it.
 */
export function createWater({ normal1, normal2, env, sunDir }) {
  const w = CHANNEL.halfWidth * 2, len = CHANNEL.zEnd - CHANNEL.zStart;
  const geo = new THREE.PlaneGeometry(w, len, 1, 1);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, CHANNEL.waterY, (CHANNEL.zStart + CHANNEL.zEnd) / 2);

  for (const t of [normal1, normal2]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; }

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      ...shared,                                 // same objects → updates are shared
      uNor1: { value: normal1 },
      uNor2: { value: normal2 },
      uEnv: { value: env },
      uHasEnv: { value: env ? 1 : 0 },
      uSky: { value: new THREE.Color('#c9d1cf') },
      uFlow: { value: FLOW_SPEED },
      uModEdge: { value: MODULES_Z.map((z) => z - MODULE.length / 2) },   // upstream edge of each module frame
      uSunDir: { value: (sunDir || new THREE.Vector3(0, 1, 0)).clone() },
    },
    vertexShader: /* glsl */`
      #include <fog_pars_vertex>
      varying vec3 vWP;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWP = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <fog_pars_fragment>
      ${TURBIDITY_GLSL}
      ${NOISE_GLSL}
      uniform sampler2D uNor1, uNor2, uEnv;
      uniform float uHasEnv, uFlow;
      uniform vec3 uSky, uSunDir;
      uniform float uModEdge[${MODULE.count}];
      varying vec3 vWP;

      vec3 envSample(vec3 d) {
        if (uHasEnv < 0.5) return uSky;
        vec2 uv = vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5);
        return texture2D(uEnv, uv).rgb;
      }

      void main() {
        float t = viewTurbidity(vWP);
        float clean = 1.0 - t;
        vec2 p = vWP.xz;
        // flow towards +z (uniform offset: an x-dependent speed would shear the maps further every second)
        float tf = uTime * uFlow;

        vec3 n1 = texture2D(uNor1, p * vec2(0.21, 0.17) + vec2(0.03 * uTime, -tf * 0.17)).rgb * 2.0 - 1.0;
        vec3 n2 = texture2D(uNor2, p * vec2(0.37, 0.31) + vec2(-0.02 * uTime, -tf * 0.29)).rgb * 2.0 - 1.0;
        vec3 n = n1 + n2;
        float rough = mix(0.85, 0.55, t);                     // sewage scum flattens the ripples
        vec3 N = normalize(vec3(n.x * rough, n.z, n.y * rough));

        vec3 V = normalize(cameraPosition - vWP);
        float NdV = clamp(dot(N, V), 0.0, 1.0);
        float F = 0.02 + 0.98 * pow(1.0 - NdV, 5.0);

        vec3 refl = envSample(reflect(-V, N));
        vec3 body = waterColAt(vWP.z);   // each module's own water colour
        // a little light scatters back out of the water body
        body *= 0.75 + 0.35 * clamp(N.y, 0.0, 1.0);

        // ---- scum, foam and oil on dirty water ----
        vec2 fp = vec2(p.x * 1.3, (p.y - tf) * 0.9);
        float scum = smoothstep(0.52, 0.8, fbm2(fp * 3.4 + fbm2(fp * 1.1) * 1.6)) * (0.35 + 0.65 * vnoise2(fp * 9.0)) * 0.75;
        float edge = smoothstep(${(CHANNEL.halfWidth - 0.35).toFixed(2)}, ${CHANNEL.halfWidth.toFixed(2)}, abs(p.x)) * (0.45 + 0.55 * vnoise2(vec2(p.x * 9.0, (p.y - tf) * 3.0)));
        float oil  = fbm2(p * 0.9 + vec2(0.0, -tf * 0.4));
        vec3 oilTint = 0.5 + 0.5 * cos(6.2831 * (oil * 1.7 + vec3(0.0, 0.33, 0.67)));

        // foam and scum collect against the upstream edge of each Bio-Lace frame and drift
        // through the open water between frames
        float boom = 0.0;
        for (int i = 0; i < ${MODULE.count}; i++) {
          float dz = p.y - uModEdge[i];
          boom += exp(-abs(dz) * (dz < 0.0 ? 5.0 : 11.0)) * (0.55 + 0.45 * vnoise2(vec2(p.x * 4.0, uTime * 0.4 + float(i) * 7.0)));
        }
        boom *= smoothstep(-${CHANNEL.halfWidth.toFixed(2)}, -${(CHANNEL.halfWidth - 0.25).toFixed(2)}, -abs(p.x));

        float foam = clamp(scum * t * 0.85 + edge * mix(0.12, 0.75, t) + boom * mix(0.35, 0.8, t), 0.0, 1.0);
        vec3 foamCol = mix(vec3(0.86, 0.88, 0.85), vec3(0.4, 0.37, 0.3), t);

        // inside the stage clarity window the surface gets out of the way: little sky glare,
        // so the submerged Bio-Lace strands read clearly through the water
        float win = lensAt(p);
        float bodyA = waterAlphaAt(vWP.z) * (1.0 - 0.45 * win);   // the clarity window shows the media's true colour
        body = mix(body, vec3(dot(body, vec3(0.3333))), 0.25 * win);
        vec3 col = mix(body, refl, F * mix(0.9, 0.32, t) * (1.0 - 0.75 * win) * (1.4 - bodyA) * (1.0 - 0.65 * brownAt(vWP.z)));   // less sky glare on brown water, so the brown reads from above
        col += (oilTint - 0.5) * 0.025 * t * (1.0 - foam);
        // sun glints – sharp on clean water, dulled by the scum on sewage
        float glint = pow(max(dot(reflect(-V, N), uSunDir), 0.0), mix(900.0, 220.0, t));
        col += vec3(1.0, 0.95, 0.85) * glint * mix(9.0, 1.2, t) * (1.0 - foam);
        // light that scatters inside clean water (turquoise glow near the surface)
        col = mix(col, foamCol, foam);

        // clean water is see-through, sewage is opaque
        float alpha = clamp(max(mix(0.3, 0.72, t), bodyA) + F * 0.45 * (1.0 - 0.8 * win) + foam * (1.0 - 0.6 * win), 0.0, 1.0) * (1.0 - 0.6 * win);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.renderOrder = 2;
  return mesh;
}
