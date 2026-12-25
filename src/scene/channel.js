import * as THREE from 'three';
import { CHANNEL, patchUnderwater } from './shared.js';

function tiled(tex, rx, ry, srgb, aniso) {
  if (!tex) return null;
  const t = tex.clone();
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

/** Concrete-lined drain with wet stains at the waterline and a mud bed. */
export function createChannel({ wallDiff, wallNor, mudDiff, mudNor, aniso }) {
  const group = new THREE.Group();
  const { halfWidth: hw, bedY, wallTop, zStart, zEnd } = CHANNEL;
  const len = zEnd - zStart, zMid = (zStart + zEnd) / 2;
  const wallH = wallTop - bedY + 0.2, wallT = 0.5;

  /* ---- walls ---- */
  const wallMat = patchUnderwater(new THREE.MeshStandardMaterial({
    name: 'wall',
    color: wallDiff ? '#ffffff' : '#8d8a7e',
    map: tiled(wallDiff, len / 3.2, wallH / 3.2, true, aniso),
    normalMap: tiled(wallNor, len / 3.2, wallH / 3.2, false, aniso),
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughness: 0.92,
  }), {
    // dark, slimy band where sewage has wetted the concrete for years
    afterColor: /* glsl */`
      float wetBand = smoothstep(0.55, 0.0, vWP.y);
      float streak = vnoise2(vec2(vWP.z * 2.3, vWP.y * 0.6)) * smoothstep(1.2, 0.2, vWP.y);
      diffuseColor.rgb *= mix(1.0, 0.42, clamp(wetBand + streak * 0.35, 0.0, 1.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.17, 0.1), wetBand * 0.35);`,
    afterRoughness: `roughnessFactor = mix(roughnessFactor, 0.35, smoothstep(0.3, 0.0, vWP.y));`,
  });
  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(wallT, wallH, len), wallMat);
    wall.position.set(side * (hw + wallT / 2), bedY - 0.2 + wallH / 2, zMid);
    group.add(wall);
  }

  /* ---- bed: mud, with sun caustics once the water clears ---- */
  const bedMat = patchUnderwater(new THREE.MeshStandardMaterial({
    name: 'bed',
    color: mudDiff ? '#9a9080' : '#4a4234',
    map: tiled(mudDiff, hw * 2 / 2.5, len / 2.5, true, aniso),
    normalMap: tiled(mudNor, hw * 2 / 2.5, len / 2.5, false, aniso),
    roughness: 0.95,
  }), {
    afterOpaque: `gl_FragColor.rgb += vec3(0.55, 0.75, 0.7) * caustic(vWP.xz, uTime) * (1.0 - viewTurbidity(vWP)) * 0.9;`,
  });
  const bed = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2 + 0.2, len), bedMat);
  bed.rotation.x = -Math.PI / 2;
  bed.position.set(0, bedY, zMid);
  group.add(bed);

  /* ---- a few concrete coping slabs + an outfall pipe upstream for context ---- */
  const slabMat = new THREE.MeshStandardMaterial({ color: '#b3aea0', roughness: 0.9, map: tiled(wallDiff, len / 2.5, 0.35, true, aniso) });
  for (const side of [-1, 1]) {
    const coping = new THREE.Mesh(new THREE.BoxGeometry(wallT + 0.25, 0.12, len), slabMat);
    coping.position.set(side * (hw + wallT / 2), wallTop + 0.06, zMid);
    group.add(coping);
  }
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.6, 24, 1, true), new THREE.MeshStandardMaterial({ color: '#6f6a5e', roughness: 0.8, side: THREE.DoubleSide }));
  pipe.rotation.z = Math.PI / 2;
  pipe.position.set(-hw - 0.2, 0.35, -24);
  group.add(pipe);

  return group;
}
