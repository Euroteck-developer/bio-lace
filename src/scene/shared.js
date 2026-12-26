import * as THREE from 'three';

/* ------------------------------------------------------------------
   World layout (metres). Water flows along +Z, towards the hero camera.
   ------------------------------------------------------------------ */
export const CHANNEL = {
  halfWidth: 1.2,        // inner wall faces at x = ±1.2 – a 2.4 m nala, like the reference installation
  waterY: 0,             // water surface
  bedY: -1.15,           // channel bed
  wallTop: 0.45,         // banks sit only 0.45 m above the water: a full nala
  zStart: -52,           // upstream end
  zEnd: 16,              // downstream end (behind the hero camera)
};
/**
 * Bio-Lace modules as installed in the reference photo: rectangular frames of
 * thin white rods spanning the nala, each carrying a dense curtain of short
 * lace strands, placed one after another with open water between them.
 */
/** street lamps on the left bank: one every 9 m – the modules are installed opposite them */
export const LAMPS = { start: CHANNEL.zStart + 6, step: 9 };
export const MODULE = {
  count: 4, length: 1.3,
  width: CHANNEL.halfWidth * 2 - 0.1,
  pitchX: 0.13, pitchZ: 0.19,            // strand spacing across / along the flow – the same on every module
  strandLen: 0.72,
  frameY: -0.06,                         // threads ~6 cm under water: the media is fully submerged
  railY: -0.01,                          // steel side rails sit at the waterline on the walls
};
/** module centres, upstream → downstream: the lamp positions from z = -28 to z = -1 (9 m apart) */
export const MODULES_Z = Array.from({ length: MODULE.count }, (_, i) => LAMPS.start + (2 + i) * LAMPS.step);
export const MODULE_EDGES = MODULES_Z.map((z) => z - MODULE.length / 2);   // upstream edge of each module
export const ZONE_START = MODULE_EDGES[0];
export const ZONE_END = MODULES_Z[MODULE.count - 1] + MODULE.length / 2;
/** treatment as the water flows through the modules (final state, scaled by uClean / uSludge) */
/** brown fraction of the water along the nala: inlet 100% → M1 80% → M2 60% → M3 35% → M4 10%, one smooth curve (no bands) */
export const BROWN_PTS = [[-40, 1.0], [MODULES_Z[0], 0.8], [MODULES_Z[1], 0.6], [MODULES_Z[2], 0.35], [MODULES_Z[3], 0.10]];
/** water colour by brown level – the hue stays brown and just gets lighter/clearer, never green or teal */
export const BROWN_STOPS = [[1.0, '#4a3a24'], [0.8, '#5e4a2e'], [0.6, '#76603f'], [0.35, '#8e7c5c'], [0.10, '#9a9a8c']];   // darker than the mockup: the scene's lighting/tone mapping brightens the surface
/** sRGB hex → linear GLSL vec3 (same conversion THREE.Color applies to colour uniforms) */
const glslCol = (hex) => { const c = new THREE.Color(hex); return 'vec3(' + [c.r, c.g, c.b].map((v) => v.toFixed(4)).join(', ') + ')'; };
export const STAIN_STEPS = [0.6, 0.4, 0.22, 0.08];   // biofilm on each module's strands: follows the load (M1 meets the dirtiest water)
export const FLOW_SPEED = 0.45;          // m/s surface current – a slow nala

/* ------------------------------------------------------------------
   Uniforms shared by every material, so the water surface, the
   submerged walls, the ropes and the particles all agree on how dirty
   the water is at any point along the channel.
   ------------------------------------------------------------------ */
export const shared = {
  uTime:      { value: 0 },
  uClean:     { value: 0 },   // 0..1 purification strength
  uInstalled: { value: 0 },   // 0..1 Bio-Lace floats sitting in the water
  uDirtyCol:  { value: new THREE.Color('#3b3627') },   // sewage grey-brown
  uCleanCol:  { value: new THREE.Color('#1f8a7e') },   // clear river teal
  uLens:      { value: 0 },   // 0..1 stage "clarity lens" around the studied rope
  uLensPos:   { value: new THREE.Vector3() },
};

export const TURBIDITY_GLSL = /* glsl */`
  uniform float uTime;
  uniform float uClean;
  uniform float uInstalled;
  uniform vec3 uDirtyCol;
  uniform vec3 uCleanCol;
  uniform float uLens;
  uniform vec3 uLensPos;

  // 0 = untouched sewage, 1 = purified. Clean water starts inside the
  // rope zone and is carried downstream (towards +z) by the current.
  // the water gets cleaner in steps as it flows through each Bio-Lace module (blend ±0.25 m at each edge)
  float stepAt(float z, float e) { return smoothstep(e - 0.25, e + 0.25, z); }
  float brownAt(float z) {
    if (z <= ${BROWN_PTS[0][0].toFixed(3)}) return ${BROWN_PTS[0][1].toFixed(3)};
${BROWN_PTS.slice(1).map(([z1, b1], i) => "    if (z <= " + z1.toFixed(3) + ") return mix(" + BROWN_PTS[i][1].toFixed(3) + ", " + b1.toFixed(3) + ", smoothstep(" + BROWN_PTS[i][0].toFixed(3) + ", " + z1.toFixed(3) + ", z));").join("\n")}
    return ${BROWN_PTS[BROWN_PTS.length - 1][1].toFixed(3)};
  }
  float cleanAt(float z) { return uClean * (1.0 - brownAt(z)); }
  // stain of the module a point belongs to (strands only exist inside modules)
  float stainAt(float z) {
    float st = 0.0;
${MODULE_EDGES.map((e, i) => "    st += " + STAIN_STEPS[i].toFixed(3) + " * smoothstep(" + (e - 0.15).toFixed(3) + ", " + (e + 0.05).toFixed(3) + ", z) * (1.0 - smoothstep(" + (e + MODULE.length - 0.05).toFixed(3) + ", " + (e + MODULE.length + 0.15).toFixed(3) + ", z));").join("\n")}
    return st;
  }
  // water colour from its brown level (smooth along the nala)
  vec3 waterColAt(float z) {
    float b = brownAt(z);
${BROWN_STOPS.slice(1).map(([b1, h1], i) => "    if (b >= " + b1.toFixed(3) + ") return mix(" + glslCol(h1) + ", " + glslCol(BROWN_STOPS[i][1]) + ", (b - " + b1.toFixed(3) + ") / " + (BROWN_STOPS[i][0] - b1).toFixed(3) + ");").join("\n")}
    return ${glslCol(BROWN_STOPS[BROWN_STOPS.length - 1][1])};
  }
  float waterAlphaAt(float z) { return mix(0.45, 0.9, brownAt(z)); }   // dirty water is opaque, cleaner water see-through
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
    vec3 wc = waterColAt(wp.z) * 0.58;
    wc = mix(wc, vec3(dot(wc, vec3(0.3333))), 0.3 * lensAt(wp.xz));   // the clarity window is neutral, so media colours read true
    float k = 1.0 - exp(-depth * mix(0.45, 1.9, t));   // submerged media still reads faintly through dirty water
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
  let c = 0;
  let b = BROWN_PTS[BROWN_PTS.length - 1][1];
  if (z <= BROWN_PTS[0][0]) b = BROWN_PTS[0][1];
  else for (let i = 1; i < BROWN_PTS.length; i++) if (z <= BROWN_PTS[i][0]) { b = lerp(BROWN_PTS[i - 1][1], BROWN_PTS[i][1], smooth(BROWN_PTS[i - 1][0], BROWN_PTS[i][0], z)); break; }
  c = 1 - b;
  return shared.uClean.value * c;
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
