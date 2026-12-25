import * as THREE from 'three';

/* ------------------------------------------------------------------
   World layout (metres). Water flows along +Z, towards the hero camera.
   ------------------------------------------------------------------ */
export const CHANNEL = {
  halfWidth: 3,          // inner wall faces at x = ±3
  waterY: 0,             // water surface
  bedY: -1.4,            // channel bed
  wallTop: 1.2,
  zStart: -52,           // upstream end
  zEnd: 16,              // downstream end (behind the hero camera)
};
export const ROWS_Z = [-7, -5, -3];      // Bio-Lace float rows (first row = upstream boom)
export const ZONE_START = ROWS_Z[0];
export const FLOW_SPEED = 1.15;          // m/s surface current

/* ------------------------------------------------------------------
   Uniforms shared by every material, so the water surface, the
   submerged walls, the ropes and the particles all agree on how dirty
   the water is at any point along the channel.
   ------------------------------------------------------------------ */
export const shared = {
  uTime:      { value: 0 },
  uClean:     { value: 0 },   // 0..1 purification strength
  uFront:     { value: 0 },   // metres the clean water has travelled past the rope zone
  uInstalled: { value: 0 },   // 0..1 Bio-Lace floats sitting in the water
  uDirtyCol:  { value: new THREE.Color('#3b3627') },   // sewage grey-brown
  uCleanCol:  { value: new THREE.Color('#1f8a7e') },   // clear river teal
  uLens:      { value: 0 },   // 0..1 stage "clarity lens" around the studied rope
  uLensPos:   { value: new THREE.Vector3() },
};

export const TURBIDITY_GLSL = /* glsl */`
  uniform float uTime;
  uniform float uClean;
  uniform float uFront;
  uniform float uInstalled;
  uniform vec3 uDirtyCol;
  uniform vec3 uCleanCol;
  uniform float uLens;
  uniform vec3 uLensPos;

  // 0 = untouched sewage, 1 = purified. Clean water starts inside the
  // rope zone and is carried downstream (towards +z) by the current.
  float cleanAt(float z) {
    float through = smoothstep(${(ZONE_START - 0.5).toFixed(2)}, ${(ROWS_Z[2] + 0.5).toFixed(2)}, z);
    float front   = 1.0 - smoothstep(${ZONE_START.toFixed(2)} + uFront - 3.0, ${ZONE_START.toFixed(2)} + uFront, z);
    return uClean * through * front;
  }
  float turbidityAt(float z) { return 1.0 - 0.95 * cleanAt(z); }

  // stages: the water around the studied rope clears like a window, so the
  // submerged Bio-Lace can be seen – only light absorption changes, the
  // sludge itself is still there
  float lensAt(vec2 xz) { return uLens * (1.0 - smoothstep(0.6, 2.4, distance(xz, uLensPos.xz))); }
  float viewTurbidity(vec3 wp) { return turbidityAt(wp.z) * (1.0 - 0.85 * lensAt(wp.xz)); }

  // dappled light on submerged surfaces once you can see into the water
  float caustic(vec2 p, float t) {
    vec2 q = p * 1.4; float c = 0.0;
    for (int i = 0; i < 3; i++) { q += vec2(sin(q.y * 1.7 + t * 0.9), cos(q.x * 1.3 - t * 0.7)) * 0.42; c += abs(sin(q.x + q.y)); }
    return pow(clamp(1.0 - c / 3.0, 0.0, 1.0), 5.0);
  }

  // light absorption for anything below the water surface
  vec3 underwater(vec3 col, vec3 wp) {
    float depth = max(0.0, ${CHANNEL.waterY.toFixed(2)} - wp.y);
    float t = viewTurbidity(wp);
    vec3 wc = mix(uCleanCol * 0.55, uDirtyCol * 0.6, t);
    float k = 1.0 - exp(-depth * mix(0.45, 2.8, t));
    return mix(col, wc, k);
  }
`;

export const NOISE_GLSL = /* glsl */`
  float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vnoise2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
  float fbm2(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vnoise2(p); p *= 2.03; a *= 0.5; } return s; }
  float h31(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float vnoise3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
    return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
               mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
  float fbm3(vec3 p){ return 0.6*vnoise3(p) + 0.3*vnoise3(p*2.1) + 0.1*vnoise3(p*4.3); }
`;

/* Inject world position + underwater absorption into any built-in material. */
export function patchUnderwater(material, { extraUniforms = {}, vertex = '', fragmentPars = '', afterColor = '', afterRoughness = '', afterOpaque = '' } = {}) {
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared, extraUniforms);
    sh.vertexShader = 'varying vec3 vWP;\nuniform float uTime;\nuniform float uInstalled;\n' + NOISE_GLSL + Object.keys(extraUniforms).map(u => `uniform ${glslType(extraUniforms[u].value)} ${u};`).join('\n') + '\n' + sh.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertex}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 _wp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          _wp = instanceMatrix * _wp;
        #endif
        vWP = (modelMatrix * _wp).xyz;`);
    sh.fragmentShader = 'varying vec3 vWP;\n' + TURBIDITY_GLSL + NOISE_GLSL + fragmentPars + Object.keys(extraUniforms).map(u => `uniform ${glslType(extraUniforms[u].value)} ${u};`).join('\n') + '\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>\n${afterColor}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${afterRoughness}`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>\n${afterOpaque}\n gl_FragColor.rgb = underwater(gl_FragColor.rgb, vWP);`);
  };
  material.customProgramCacheKey = () => 'uw-' + material.name;
  return material;
}

function glslType(v) {
  if (typeof v === 'number') return 'float';
  if (v?.isColor || v?.isVector3) return 'vec3';
  if (v?.isVector2) return 'vec2';
  return 'float';
}

export const clamp01 = (v) => Math.min(1, Math.max(0, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** CPU copy of cleanAt() in TURBIDITY_GLSL – used to show life only where the water is clean. */
export function cleanAtJS(z) {
  const through = smooth(ZONE_START - 0.5, ROWS_Z[2] + 0.5, z);
  const front = 1 - smooth(ZONE_START + shared.uFront.value - 3, ZONE_START + shared.uFront.value, z);
  return shared.uClean.value * through * front;
}

/**
 * Pinned "How it works" timeline (fraction of the pin), the single source of
 * truth for both the 3D story and the stage cards. Each stage has a hold
 * where its card is fully visible; the page snaps to the stage centres.
 */
export const STAGES = [
  { from: 0.06, to: 0.30, side: 'left' },
  { from: 0.34, to: 0.58, side: 'right' },
  { from: 0.62, to: 0.84, side: 'left' },
];
export const REVEAL_FROM = 0.86;
export const stageCentre = (i) => (STAGES[i].from + STAGES[i].to) / 2;
/** Index of the stage whose card should show at pin progress h (-1 during the reveal). */
export function stageAt(h) {
  if (h >= REVEAL_FROM) return -1;
  if (h < STAGES[0].to + (STAGES[1].from - STAGES[0].to) / 2) return 0;
  if (h < STAGES[1].to + (STAGES[2].from - STAGES[1].to) / 2) return 1;
  return 2;
}
