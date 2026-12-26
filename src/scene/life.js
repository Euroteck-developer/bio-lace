import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { CHANNEL, cleanAtJS, clamp01 } from './shared.js';
import { normalised, rng } from './models.js';
import { PARK } from './greenery.js';


function findClip(clips, name) { return clips.find((c) => c.name.toLowerCase().endsWith(name.toLowerCase())) || clips[0]; }

function animated(gltf, opts) {
  const obj = cloneSkinned(gltf.scene);
  obj.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; } });
  const wrap = normalised(obj, opts);
  const mixer = new THREE.AnimationMixer(obj);
  return { wrap, obj, mixer };
}

const KID_PALETTES = [
  { shirt: '#e5533d', pants: '#2f4a7a', skin: '#b97a50', hair: '#1a1512', shoe: '#f2f2ee' },
  { shirt: '#f2c14e', pants: '#3a3a3a', skin: '#8d5a3b', hair: '#120f0d', shoe: '#c0392b' },
  { shirt: '#3fa7d6', pants: '#6b4f3a', skin: '#d29a72', hair: '#2a1d14', shoe: '#222222' },
  { shirt: '#7bc36a', pants: '#24324a', skin: '#a26b45', hair: '#0f0d0c', shoe: '#f4f4f4' },
  { shirt: '#e86fa8', pants: '#3c4f6b', skin: '#c48a60', hair: '#1c140f', shoe: '#ffffff' },
  { shirt: '#f08a24', pants: '#2b2b38', skin: '#9b6440', hair: '#151110', shoe: '#2d6cdf' },
  { shirt: '#ffffff', pants: '#1f5f8b', skin: '#b5774c', hair: '#18120e', shoe: '#e0402e' },
];

/** Colour a plain character by height above its feet: shoes, trousers, shirt, skin, hair. */
function paintKid(obj, pal) {
  const u = { uBaseY: { value: 0 }, uHeight: { value: 1 } };
  const cols = Object.fromEntries(Object.entries(pal).map(([k, v]) => ['u' + k[0].toUpperCase() + k.slice(1), { value: new THREE.Color(v) }]));
  obj.traverse((o) => {
    if (!o.isMesh) return;
    o.material = o.material.clone();
    o.material.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u, cols);
      sh.vertexShader = 'uniform float uBaseY, uHeight;\nvarying float vKidH;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vKidH = ((modelMatrix * vec4(transformed, 1.0)).y - uBaseY) / uHeight;');
      sh.fragmentShader = 'uniform vec3 uShirt, uPants, uSkin, uHair, uShoe;\nvarying float vKidH;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        vec3 kc = vKidH < 0.07 ? uShoe : vKidH < 0.47 ? uPants : vKidH < 0.83 ? uShirt : vKidH < 0.95 ? uSkin : uHair;
        diffuseColor.rgb = kc;`);
    };
    o.material.customProgramCacheKey = () => 'kid-paint';
  });
  return u;
}

/**
 * Everything that comes alive once the nala runs clean: fish under the
 * surface (one jumps now and then), ducks, and children fishing from both
 * banks. Children also play in the park the whole time.
 */
export function createLife({ gltfs, mobile, fishYaw = 0, kidYaw = 0 }) {
  const group = new THREE.Group();
  const R = rng(21);
  const mixers = [];
  const actors = [];

  /* ---- fish ---- */
  if (gltfs.fish) {
    const n = mobile ? 7 : 12;
    for (let i = 0; i < n; i++) {
      const { wrap, obj: fishObj, mixer } = animated(gltfs.fish, { size: 0.5 + R() * 0.25, axis: 'max' });
      // river fish, not reef fish: shift saturated warm colours to silvery olive
      fishObj.traverse((o) => {
        if (!o.isMesh) return;
        o.material = o.material.clone();
        const hsl = {}; o.material.color.getHSL(hsl);
        if (hsl.s > 0.35 && hsl.h < 0.15) o.material.color.setHSL(0.17 + R() * 0.06, 0.25, 0.3 + R() * 0.08);
        o.material.roughness = 0.35; o.material.metalness = 0.25;
      });
      const clip = findClip(gltfs.fish.animations, 'swim');
      if (clip) { const a = mixer.clipAction(clip); a.play(); a.time = R() * clip.duration; a.timeScale = 0.8 + R() * 0.6; }
      mixers.push(mixer);
      const holder = new THREE.Group(); holder.add(wrap); wrap.rotation.y = fishYaw;
      group.add(holder);
      actors.push({
        kind: i === 0 ? 'jumper' : 'fish', holder,
        cx: (R() - 0.5) * (CHANNEL.halfWidth - 0.5) * 2, cz: 0.5 + R() * 12, ax: 0.15 + R() * 0.3, az: 1 + R() * 2.4,
        w: 0.25 + R() * 0.35, ph: R() * 6.28, depth: 0.35 + R() * 0.55, vis: 0,
      });
    }
  }

  /* ---- ducks ---- */
  if (gltfs.duck) {
    for (let i = 0; i < 3; i++) {
      const wrap = normalised(gltfs.duck.scene.clone(), { size: 0.42, axis: 'max' });
      wrap.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      const holder = new THREE.Group(); holder.add(wrap);
      group.add(holder);
      actors.push({ kind: 'duck', holder, cx: (i - 1) * (CHANNEL.halfWidth - 0.45), cz: 4 + i * 3.2, ph: i * 2.1, vis: 0 });
    }
  }

  /* ---- children playing in the park (no anglers) ---- */
  const kidHeight = 1.18;
  let kidIndex = 0;
  function makeKid({ x, z, faceX, anim = 'idle', walkRadius = 0 }) {
    if (!gltfs.kid) return;
    const { wrap, obj, mixer } = animated(gltfs.kid, { size: kidHeight });
    const paint = paintKid(obj, KID_PALETTES[kidIndex++ % KID_PALETTES.length]);
    const clip = findClip(gltfs.kid.animations, anim);
    mixer.clipAction(clip).play().time = R() * clip.duration;
    mixers.push(mixer);
    const holder = new THREE.Group();
    holder.add(wrap);
    wrap.rotation.y = kidYaw;
    holder.position.set(x, CHANNEL.wallTop + 0.015, z);
    holder.rotation.y = Math.atan2(faceX, 0);
    group.add(holder);
    actors.push({ kind: walkRadius ? 'walker' : 'player', holder, ph: R() * 6.28, walkRadius, paint });
  }
  // one runs laps of the safety surface, one jumps about by the merry-go-round
  makeKid({ x: PARK.x, z: PARK.z, faceX: 1, anim: 'run', walkRadius: 3.3 });
  makeKid({ x: PARK.x + 0.4, z: PARK.z + 1.5, faceX: 1, anim: 'jump' });


  return {
    group,
    update(time, dt, { life }) {
      for (const m of mixers) m.update(dt);
      for (const a of actors) {
        if (a.paint) { a.paint.uBaseY.value = a.holder.position.y; a.paint.uHeight.value = kidHeight * Math.max(0.05, a.holder.scale.y); }
        if (a.kind === 'fish' || a.kind === 'jumper') {
          const t = time * a.w + a.ph;
          const x = a.cx + Math.sin(t) * a.ax, z = a.cz + Math.cos(t * 0.7) * a.az;
          const x2 = a.cx + Math.sin(t + 0.05) * a.ax, z2 = a.cz + Math.cos((t + 0.05) * 0.7) * a.az;
          let y = -a.depth + Math.sin(t * 2.3) * 0.05;
          const target = clamp01((cleanAtJS(z) - 0.85) * 20) * life;   // only where the water is < 15% brown (past module 4)
          a.vis += (target - a.vis) * Math.min(1, dt * 2.5);
          let pitch = 0;
          if (a.kind === 'jumper' && a.vis > 0.9) {             // a leap every 7 s
            const j = (time % 7) / 1.1;
            if (j < 1) { y = -0.2 + Math.sin(j * Math.PI) * 0.75; pitch = Math.cos(j * Math.PI) * 0.9; }
          }
          a.holder.position.set(Math.max(-(CHANNEL.halfWidth - 0.25), Math.min(CHANNEL.halfWidth - 0.25, x)), y, z);
          a.holder.rotation.set(0, Math.atan2(x2 - x, z2 - z), 0);
          a.holder.rotateX(-pitch);
          a.holder.scale.setScalar(Math.max(0.001, a.vis));
          a.holder.visible = a.vis > 0.01;
        } else if (a.kind === 'duck') {
          const z = a.cz + Math.sin(time * 0.12 + a.ph) * 1.5;
          const target = clamp01((cleanAtJS(z) - 0.85) * 20) * life;
          a.vis += (target - a.vis) * Math.min(1, dt * 2);
          a.holder.position.set(a.cx + Math.sin(time * 0.2 + a.ph) * 0.2, Math.sin(time * 1.6 + a.ph) * 0.012, z);
          a.holder.rotation.y = Math.PI + Math.sin(time * 0.3 + a.ph) * 0.6;
          a.holder.scale.setScalar(Math.max(0.001, a.vis));
          a.holder.visible = a.vis > 0.01;
        } else if (a.kind === 'walker') {
          const t = time * 0.55 + a.ph;
          a.holder.position.set(PARK.x + Math.cos(t) * a.walkRadius, CHANNEL.wallTop + 0.01, PARK.z + Math.sin(t) * a.walkRadius);
          a.holder.rotation.y = -t;                            // tangent to the circle
        }
      }
    },
  };
}
