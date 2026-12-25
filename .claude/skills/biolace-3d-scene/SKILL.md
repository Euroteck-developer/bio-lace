---
name: biolace-3d-scene
description: Architecture, conventions and performance budget of the Bio-Lace scroll-driven Three.js nala scene (src/scene/*, src/main.js). Use whenever changing the 3D scene, camera path, stage timing, water/rope shaders, models, post-processing or scroll choreography of the Bio-Lace site.
---

# Bio-Lace 3D scene

Vite + Three.js **r188** + GSAP ScrollTrigger + Lenis. One fixed full-screen `<canvas id="gl">` behind the page.

## Map
| File | Owns |
|---|---|
| `src/main.js` | Lenis, ScrollTrigger tracks (`prog.s/t/h/f`), pinned `#how`, stage cards (`setStage`, sides, snap), loader, render tick |
| `src/scene/shared.js` | World constants (`CHANNEL`, `ROWS_Z`), **`STAGES` / `REVEAL_FROM` (single source of stage timing)**, shared uniforms (`uClean`, `uFront`, `uLens`…), GLSL chunks (`TURBIDITY_GLSL`: `cleanAt`, `viewTurbidity`, `lensAt`, `underwater`, `caustic`), `patchUnderwater()` |
| `src/scene/index.js` | Renderer, loaders, `SHOTS` + `KEYS` camera path (Catmull-Rom), `story(p)` mapping scroll → state, post chain, adaptive DPR, `frame()` |
| `src/scene/water.js` | Flowing water ShaderMaterial (normal maps, Fresnel sky, scum/foam, glints) |
| `src/scene/biolace.js` | Braided rope geometry, translucent sludge material, module rows |
| `src/scene/channel.js` | Walls, bed (caustics), coping, outfall |
| `src/scene/fence.js` | Instanced steel railing (gaps at beams) |
| `src/scene/greenery.js` / `playground.js` | Lawns, grass blades, trees, shrubs, promenade, procedural playground |
| `src/scene/life.js` | Fish, ducks, playing children (painted by height shader) |
| `src/scene/particles.js` | Debris, sludge, microbes (GPU-animated points/instances) |

## Story contract
- `p.s` structure entering → camera `landscape → straight` (swing to look down the nala axis).
- `p.t` how entering → `straight → approach`.
- `p.h` pin progress → `stage1/2/3` keys at stage centres, then `reveal` after `REVEAL_FROM`.
- Media is **installed from frame 1** (`modules.update({ install: 1 })`). Ropes are translucent; sludge makes them opaque/black.
- Stage cards alternate sides from `STAGES[i].side`; camera frame shift is the opposite sign (subject opposite the card).
- Sections after `#how` are opaque sheets (`background: var(--clear)`); the canvas fade only frees the GPU.

## Recipes
- **Add/adjust a shot:** edit `SHOTS.desktop` and `SHOTS.mobile` (`[pos, lookAt, [shiftX, shiftY]]`); keep `KEYS` order. Shift x>0 moves the subject right.
- **Retime stages:** edit `STAGES` only; `story()`, `pathProgress()`, `stageAt()` and the snap targets derive from it. Update `POINTS` in `scripts/qa/lib.mjs`.
- **New shared shader effect:** add uniform to `shared`, GLSL to `TURBIDITY_GLSL`, consume via `patchUnderwater()` options (`afterColor`, `afterRoughness`, `afterOpaque`).
- **New model:** optimise with `scripts/optimize-models.mjs` (meshopt + WebP, ≤ ~2 MB), place with `instanceModel()`/`place()` from `models.js`, credit it in the footer + README (CC-BY needs credit).

## r188 gotchas (from the threejs-* skills)
- `HDRLoader` (not RGBELoader); equirect HDR: set `mapping`, assign to `scene.environment` (no manual PMREM).
- `THREE.Timer` (not Clock): `timer.update(ts)` first each frame.
- Custom `ShaderMaterial` must end with `#include <tonemapping_fragment>` and `#include <colorspace_fragment>` on separate lines.
- `onBeforeCompile` replacements target `#include <opaque_fragment>` (not output_fragment).
- `GLTFLoader.setMeshoptDecoder(MeshoptDecoder)` for optimised GLBs.
- Composer MSAA: pass `new WebGLRenderTarget(w, h, { type: HalfFloatType, samples: 4 })` to `EffectComposer`.

## Performance budget
- Desktop: DPR ≤ 1.6, adaptive (EMA frame time > 22 ms → −0.15, < 12 ms → +0.15, floor 0.8); shadows 2048 with frustum following the subject; Bokeh + bloom only when `focus > 0`.
- Phones: no shadows, no Bokeh/bloom, FXAA, DPR ≤ 1.3, fewer grass blades/particles/rope detail.
- Never allocate in `frame()`; instance repeated meshes; keep total transfer ≲ 8 MB mobile / 11 MB desktop.
- Verify every change with the `biolace-visual-qa` skill.
