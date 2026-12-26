import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';
import { CHANNEL, MODULES_Z, STAGES, REVEAL_FROM, stageCentre, shared, clamp01, lerp, easeInOut } from './shared.js';
import { createWater } from './water.js';
import { createChannel } from './channel.js';
import { createModules } from './biolace.js';
import { createDebris, createSludge, createMicrobes } from './particles.js';
import { createGreenery } from './greenery.js';
import { createLife } from './life.js';
import { createFence } from './fence.js';

const BASE = import.meta.env.BASE_URL;
// the strand the stages study: front (downstream) row of the last module, just left of centre –
// snapped to the real strand grid once the modules exist
const FOCUS_POINT = new THREE.Vector3();           // where the lens / depth of field look – follows the camera path
/** module studied at each camera key (index into MODULES_Z); -1 = none (wide shots) */
const KEY_MODULE = [0, 0, 0, 1, 2, 3, 3];   // approach studies module 1 (upstream, past the pipe)

/* Camera keys along one continuous path: [position, look-at, [frame shift x, frame shift y]].
   The frame shift (camera view offset, as a fraction of the viewport) puts the
   subject opposite the text: hero copy left; structure card right; stage cards
   alternate left / right / left (desktop) or sit at the bottom (phones). */
const KEYS = ['landscape', 'straight', 'approach', 'stage1', 'stage2', 'stage3', 'reveal'];
const SHOTS = {
  desktop: {
    landscape: [[11, 11.5, 25],      [-4.5, 0.2, -3],      [0.13, 0]],   // the diagonal aerial the client likes
    straight:  [[0, 0.95, 6.5],      [0, 0.0, -30],        [-0.15, 0]],  // swung round: straight down the nala, modules opposite the lamps
    approach:  [[0.3, 0.55, -25.4],  [-0.35, -0.3, -27.6], [0.05, 0]],   // fly up the nala over the pipe to module 1
    stage1:    [[0.25, 0.4, -17.5],  [-0.35, -0.3, -18.6], [0.2, 0]],    // card left → module 2 right: microbes on white strands
    stage2:    [[-0.85, 0.38, -8.5], [-0.35, -0.3, -9.6],  [-0.2, 0]],   // card right → module 3 left: stained strands, lighter water
    stage3:    [[0.35, 0.55, 0.75],  [-0.35, -0.4, -0.5],  [0.2, 0]],    // card left → module 4 right: clear water
    reveal:    [[6, 5.5, 15],        [-2.5, -0.2, 0],      [-0.1, 0]],   // the clean nala, fish and park
  },
  mobile: {
    landscape: [[6, 14, 26],         [-3.5, 0, -2],        [0, 0.14]],
    straight:  [[0, 1.3, 8],         [0, 0, -26],          [0, 0.18]],
    approach:  [[0.2, 0.75, -25.3],  [-0.35, -0.4, -27.6], [0, 0.2]],
    stage1:    [[0.2, 0.62, -17.3],  [-0.35, -0.4, -18.6], [0, 0.17]],
    stage2:    [[-0.8, 0.58, -8.3],  [-0.35, -0.4, -9.6],  [0, 0.17]],
    stage3:    [[0.3, 0.75, 0.95],   [-0.35, -0.5, -0.5],  [0, 0.17]],
    reveal:    [[3.5, 7.5, 17],      [-3.5, -0.4, 2.5],    [0, 0.2]],
  },
};

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uSat: { value: 1.16 }, uContrast: { value: 1.08 }, uVignette: { value: 0.26 }, uWarm: { value: 0.03 }, uFocus: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uSat, uContrast, uVignette, uWarm, uFocus; varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;                       // linear HDR, before tone mapping
      vec2 d = vUv - 0.5;
      float edge = smoothstep(0.2, 0.9, dot(d, d) * 2.4);
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, uSat * (1.0 - uFocus * 0.45 * edge));    // stages: surroundings lose colour…
      c = 0.18 * pow(max(c, 0.0) / 0.18, vec3(uContrast));
      c *= vec3(1.0 + uWarm, 1.0, 1.0 - uWarm);
      c *= 1.0 - (uVignette + uFocus * 0.3) * edge;                // …and fall into shadow, so the eye stays on the rope
      gl_FragColor = vec4(c, 1.0);
    }`,
};

/** Average colour of the sky just above the horizon (equirect row at ~4° elevation). */
function horizonColour(tex, out) {
  const { data, width, height } = tex.image;
  const half = data instanceof Uint16Array;
  const rowFromTop = Math.round(height * (0.5 - 4 / 180));
  const row = tex.flipY ? rowFromTop : height - 1 - rowFromTop;
  let r = 0, g = 0, b = 0;
  for (let x = 0; x < width; x++) {
    const k = (row * width + x) * 4;
    r += half ? THREE.DataUtils.fromHalfFloat(data[k]) : data[k];
    g += half ? THREE.DataUtils.fromHalfFloat(data[k + 1]) : data[k + 1];
    b += half ? THREE.DataUtils.fromHalfFloat(data[k + 2]) : data[k + 2];
  }
  return out.setRGB(r / width, g / width, b / width).multiplyScalar(0.85);   // linear, matches the lit scene
}

/** Direction of the brightest pixel of an equirect HDR = where the sun is. */
function findSun(tex) {
  const { data, width, height } = tex.image;
  const half = data instanceof Uint16Array;
  let best = -1, bi = 0;
  // every 2nd row and column is plenty for a sun disc this size (4× less work on the main thread)
  for (let y = 0; y < height; y += 2) for (let x = 0; x < width; x += 2) {
    const i = y * width + x, k = i * 4;
    const r = half ? THREE.DataUtils.fromHalfFloat(data[k]) : data[k];
    const g = half ? THREE.DataUtils.fromHalfFloat(data[k + 1]) : data[k + 1];
    const b = half ? THREE.DataUtils.fromHalfFloat(data[k + 2]) : data[k + 2];
    const lum = r * 0.2126 + g * 0.7152 + b * 0.0722;
    if (lum > best) { best = lum; bi = i; }
  }
  const col = bi % width, row = Math.floor(bi / width);
  const u = (col + 0.5) / width, v = tex.flipY ? 1 - (row + 0.5) / height : (row + 0.5) / height;
  const phi = (u - 0.5) * Math.PI * 2, theta = (v - 0.5) * Math.PI;
  return new THREE.Vector3(Math.cos(phi) * Math.cos(theta), Math.sin(theta), Math.sin(phi) * Math.cos(theta)).normalize();
}

export async function createScene(canvas, { reduce, onProgress }) {
  const mobile = Math.min(innerWidth, innerHeight) < 700 || matchMedia('(pointer: coarse)').matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.3 : 1.6));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = !mobile;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const fogCol = new THREE.Color('#cfdde4');
  scene.fog = new THREE.Fog(fogCol, 30, 85);
  scene.background = fogCol.clone();
  const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.03, 250);

  /* ---------- assets ---------- */
  const manager = new THREE.LoadingManager();
  manager.onProgress = (_u, loaded, total) => onProgress?.(loaded / total);
  const texLoader = new THREE.TextureLoader(manager);
  const gltfLoader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
  const tex = (f) => texLoader.loadAsync(`${BASE}textures/${f}.webp`).catch(() => null);
  const glb = (f) => gltfLoader.loadAsync(`${BASE}models/${f}.glb`).catch((e) => { console.warn('model', f, e); return null; });
  const names = ['kid', 'fish', 'duck', 'tree', 'shrub', 'flowers', 'grassclump', 'bench', 'lamp'];
  const [wallDiff, wallNor, mudDiff, mudNor, grassDiff, grassNor, normal1, normal2, hdr, ...models] = await Promise.all([
    tex('wall_diff'), tex('wall_nor'), tex('mud_diff'), tex('mud_nor'), tex('grass_diff'), tex('grass_nor'),
    tex('water_nor1'), tex('water_nor2'),
    new HDRLoader(manager).loadAsync(`${BASE}hdr/sunny_${mobile ? '1k' : '2k'}.hdr`).catch(() => null),
    ...names.map(glb),
  ]);
  const gltfs = Object.fromEntries(names.map((n, i) => [n, models[i]]));
  const statics = Object.fromEntries(names.map((n, i) => [n, models[i]?.scene]));

  /* ---------- light: sky, and a sun exactly where the sky's sun is ---------- */
  const sunDir = new THREE.Vector3(-0.5, 0.65, -0.55).normalize();
  if (hdr) {
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    scene.environment = hdr;
    scene.background = hdr;
    scene.environmentIntensity = 0.85;
    sunDir.copy(findSun(hdr));
    horizonColour(hdr, fogCol);                       // haze = the sky's real horizon colour, no seam at the world's edge
    scene.fog.color.copy(fogCol);
    if (sunDir.y < 0.25) { sunDir.y = 0.25; sunDir.normalize(); }
  } else {
    scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  }
  const sun = new THREE.DirectionalLight('#fff1d6', 3.2);
  sun.position.copy(sunDir).multiplyScalar(40).add(new THREE.Vector3(-3, 0, 0));
  sun.target.position.set(-3, 0, 0);
  sun.castShadow = renderer.shadowMap.enabled;
  Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 24, bottom: -24, near: 1, far: 100 });
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);

  /* ---------- world ---------- */
  const aniso = renderer.capabilities.getMaxAnisotropy();
  const channel = createChannel({ wallDiff, wallNor, mudDiff, mudNor, aniso });
  channel.traverse((o) => { if (o.isMesh) o.receiveShadow = true; });
  scene.add(channel);
  const water = createWater({ normal1, normal2, env: hdr, sunDir });
  scene.add(water);

  const modules = createModules({ mobile });
  modules.group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  scene.add(modules.group);
  const debris = createDebris({ count: mobile ? 140 : 300 });
  scene.add(debris);
  const grid = modules.strandGrid;
  const focusX = grid.x0 + Math.round((-0.35 - grid.x0) / grid.pitchX) * grid.pitchX;
  const MODULE_FOCUS = grid.modulesZ.map((zc) => new THREE.Vector3(focusX, -0.3, zc + grid.z0 + (grid.nz - 1) * grid.pitchZ));
  FOCUS_POINT.copy(MODULE_FOCUS[1]);
  const sludge = createSludge({ count: mobile ? 1400 : 3200, grid });
  scene.add(sludge.points);
  const microbes = createMicrobes({ count: mobile ? 900 : 2200, grid, moduleIndex: 1 });   // stage 1 studies module 2
  scene.add(microbes.points);

  const greenery = createGreenery({ grassDiff, grassNor, wallDiff, models: statics, aniso, mobile });
  scene.add(greenery.group);
  const life = createLife({ gltfs, mobile });
  scene.add(life.group);

  scene.add(createFence({ mobile }));

  /* ---------- post: MSAA render → depth of field → bloom → grade → tone map (→ FXAA on phones) ---------- */
  const target = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: mobile ? 0 : 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bokeh = mobile ? null : new BokehPass(scene, camera, { focus: 2, aperture: 0, maxblur: 0.012 });
  if (bokeh) composer.addPass(bokeh);
  const bloom = mobile ? null : new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.22, 0.35, 2.4);
  if (bloom) composer.addPass(bloom);
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);
  composer.addPass(new OutputPass());
  const fxaa = mobile ? new FXAAPass() : null;
  if (fxaa) composer.addPass(fxaa);

  /* ---------- camera: one continuous Catmull-Rom path through the keys ---------- */
  const pos = new THREE.Vector3(), tgt = new THREE.Vector3(), shift = new THREE.Vector2();
  let curves = null, curvesFor = '';
  function buildCurves() {
    const set = innerWidth < 900 ? 'mobile' : 'desktop';
    if (curvesFor === set) return;
    const S = SHOTS[set];
    curves = {
      pos: new THREE.CatmullRomCurve3(KEYS.map((k) => new THREE.Vector3(...S[k][0])), false, 'centripetal'),
      tgt: new THREE.CatmullRomCurve3(KEYS.map((k) => new THREE.Vector3(...S[k][1])), false, 'centripetal'),
      shift: KEYS.map((k) => new THREE.Vector2(...S[k][2])),
    };
    curvesFor = set;
  }
  /** g in [0, KEYS.length-1]; each segment is eased so the camera settles on every key. */
  function cameraAt(g) {
    const n = KEYS.length - 1;
    const i = Math.min(n - 1, Math.floor(g)), u = easeInOut(clamp01(g - i));
    const t = (i + u) / n;
    curves.pos.getPoint(t, pos);
    curves.tgt.getPoint(t, tgt);
    shift.copy(curves.shift[i]).lerp(curves.shift[i + 1], u);
  }
  /** Scroll → position on the camera path. */
  function pathProgress(p) {
    const c = [0, 1, 2].map(stageCentre);
    let g = p.s;                                                     // landscape → straight
    if (p.t > 0.001) g = 1 + p.t;                                    // straight → approach
    if (p.h > 0.001) {
      if (p.h < c[0]) g = 2 + p.h / c[0];                            // approach → stage 1
      else if (p.h < c[1]) g = 3 + (p.h - c[0]) / (c[1] - c[0]);     // stage 1 → 2
      else if (p.h < c[2]) g = 4 + (p.h - c[1]) / (c[2] - c[1]);     // stage 2 → 3
      else g = 5 + clamp01((p.h - REVEAL_FROM) / (1 - REVEAL_FROM)); // hold on stage 3, then the reveal
    }
    return g;
  }

  let dpr = renderer.getPixelRatio();
  const maxDpr = dpr;
  function resize() {
    const w = innerWidth, h = innerHeight;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(dpr);
    composer.setSize(w, h);
    if (bloom) bloom.setSize(w / 2, h / 2);
    camera.aspect = w / h;
    camera.fov = camera.aspect < 0.8 ? 62 : camera.aspect < 1.2 ? 52 : 42;
    camera.updateProjectionMatrix();
    const scale = (h * dpr * 0.5) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    sludge.scale.value = microbes.scale.value = scale;
    buildCurves();
  }
  addEventListener('resize', resize);
  resize();

  const timer = new THREE.Timer();
  timer.connect(document);
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  if (!reduce && !mobile) addEventListener('pointermove', (e) => {
    pointer.x = (e.clientX / innerWidth) * 2 - 1;
    pointer.y = (e.clientY / innerHeight) * 2 - 1;
  }, { passive: true });

  /**
   * p.s: structure section entering (camera swings round to look down the nala)
   * p.t: how-it-works entering (glide in to the media)
   * p.h: pinned stages – see STAGES / REVEAL_FROM in shared.js
   */
  function story(p) {
    const seg = (i) => clamp01((p.h - STAGES[i].from) / (STAGES[i].to - STAGES[i].from));
    const reveal = easeInOut(clamp01((p.h - REVEAL_FROM) / (1 - REVEAL_FROM)));
    return {
      attach:  clamp01(p.h / STAGES[0].to),
      sludge:  easeInOut(clamp01(seg(1) * 1.6)),   // stains are clearly visible by the middle of stage 2
      capture: seg(1),
      clean:   easeInOut(clamp01((p.h - STAGES[1].from) / (STAGES[2].from + 0.08 - STAGES[1].from))),
      life:    clamp01((seg(2) - 0.5) * 2 + reveal),
      reveal,
      focus:   easeInOut(p.t) * (1 - reveal),
    };
  }

  // adaptive resolution: hold ~60 fps by trading pixels, never below 0.8
  let ema = 16, lastAdapt = 0, tier = mobile ? 0 : 2;
  const shadowCam = sun.shadow.camera;
  const debug = { dpr, fps: 60 };
  if (import.meta.env.DEV || location.search.includes('qa')) window.__biolace = debug;   // QA metrics only (dpr, fps, tier, calls)

  function frame(p, timestamp) {
    timer.update(timestamp);
    const rawDt = timer.getDelta();
    const dt = Math.min(0.1, rawDt);
    const time = reduce ? 4 : timer.getElapsed();
    const st = story(p);

    modules.update({ sludgeAmt: 1, focusZ: FOCUS_POINT.z });   // colours on from the first view; strand shadows follow the studied module
    shared.uTime.value = time;
    shared.uInstalled.value = 1;                     // Bio-Lace is already in the nala
    shared.uClean.value = 1;                         // each module's water colour is on from the first view
    shared.uLens.value = st.focus;                   // stages: clear window into the water around the rope
    shared.uLensPos.value.copy(FOCUS_POINT);
    sludge.capture.value = st.capture;
    microbes.attach.value = st.attach;
    microbes.sludge.value = st.sludge;
    greenery.update(time);
    life.update(time, reduce ? 0 : dt, { life: st.life });

    const g = pathProgress(p);
    debug.g = g;
    cameraAt(g);
    // the trash pile sits at the boom upstream; once the camera has moved downstream to modules 3–4 it is
    // far behind/out of view, and skipping it measurably speeds up the close-ups (≈10 → 20 fps on the UHD 620)
    debris.visible = !(g > 3.6 && g < 5.02);
    {
      const i = Math.min(KEY_MODULE.length - 2, Math.floor(g)), u = easeInOut(clamp01(g - i));
      FOCUS_POINT.copy(MODULE_FOCUS[KEY_MODULE[i]]).lerp(MODULE_FOCUS[KEY_MODULE[i + 1]], u);
    }
    const k = 1 - Math.exp(-dt * 3);
    pointer.sx = lerp(pointer.sx, pointer.x, k); pointer.sy = lerp(pointer.sy, pointer.y, k);
    const dist = pos.distanceTo(tgt);
    const close = 1 - clamp01(dist / 6);                             // calmer parallax in close-ups
    camera.position.copy(pos);
    camera.position.x += pointer.sx * lerp(0.4, 0.03, close);
    camera.position.y -= pointer.sy * lerp(0.2, 0.015, close);
    if (!reduce) camera.position.y += Math.sin(time * 0.5) * lerp(0.03, 0.004, close);
    camera.lookAt(tgt);
    const w = innerWidth, h = innerHeight;
    camera.setViewOffset(w, h, -shift.x * w, shift.y * h, w, h);

    // shadows follow the subject: a tight, crisp frustum in close-ups, wide over the landscape
    if (sun.castShadow) {
      const half = lerp(24, 7, close);
      sun.target.position.copy(tgt);
      sun.position.copy(sunDir).multiplyScalar(40).add(tgt);
      if (Math.abs(shadowCam.right - half) > 0.05) {
        Object.assign(shadowCam, { left: -half, right: half, top: half, bottom: -half });
        shadowCam.updateProjectionMatrix();
      }
    }

    // stages: shallow depth of field on the studied rope, quieter surroundings
    grade.uniforms.uFocus.value = st.focus;
    if (bokeh) {
      bokeh.enabled = st.focus > 0.02;
      bokeh.uniforms.focus.value = camera.position.distanceTo(FOCUS_POINT);
      bokeh.uniforms.aperture.value = 0.0045 * st.focus;
    }

    renderer.info.autoReset = false; renderer.info.reset();          // count the whole frame (scene + shadow + post passes)
    composer.render(dt);
    if (window.__biolace) { debug.calls = renderer.info.render.calls; debug.tris = renderer.info.render.triangles; }

    if (!reduce && rawDt > 0 && rawDt < 0.5) {
      ema = ema * 0.92 + rawDt * 1000 * 0.08;
      if (timestamp - lastAdapt > 2000) {
        lastAdapt = timestamp;
        const next = ema > 22 ? Math.max(0.8, dpr - 0.15) : ema < 12 ? Math.min(maxDpr, dpr + 0.15) : dpr;
        if (next !== dpr) { dpr = next; resize(); }
        else if (dpr <= 0.8 && ema > 28 && tier > 0) {
          // still too slow at the lowest resolution: step down the quality ladder (bloom → MSAA)
          tier--;
          if (tier === 1 && bloom) bloom.enabled = false;
          if (tier === 0) { for (const rt of [composer.renderTarget1, composer.renderTarget2]) { rt.samples = 0; rt.dispose(); } }
          debug.tier = tier;
        }
        debug.dpr = dpr; debug.fps = Math.round(1000 / ema);
      }
    }
    return st;
  }

  // warm-up behind the loader: one stage frame (depth of field, bloom, lens, microbes on) and one
  // reveal frame compile every program now, instead of stalling the first scroll into the stages
  await renderer.compileAsync(scene, camera);
  frame({ s: 1, t: 1, h: stageCentre(0) }, performance.now());
  frame({ s: 1, t: 1, h: 0.97 }, performance.now());
  frame({ s: 0, t: 0, h: 0 }, performance.now());
  return { frame, story, resize, renderer };
}
