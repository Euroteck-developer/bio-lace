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
| `src/scene/shared.js` | World constants (`CHANNEL`: 2.4 m nala, banks 0.45 m above the water; `LAMPS` (street lamps every 9 m); `MODULE`/`MODULES_Z` (4 modules at z -28/-19/-10/-1, opposite the lamps)/`ZONE_START`/`ZONE_END`; `WATER_STEPS`/`STAIN_STEPS`: per-module treatment progression; `FLOW_SPEED` 0.45 m/s), **`STAGES` / `REVEAL_FROM` (single source of stage timing)**, shared uniforms (`uClean`, `uLens`…), GLSL chunks (`TURBIDITY_GLSL`: `cleanAt`, `stainAt`, `viewTurbidity`, `lensAt`, `underwater`, `caustic`), `patchUnderwater()` |
| `src/scene/index.js` | Renderer, loaders, `SHOTS` + `KEYS` camera path (Catmull-Rom), `story(p)` mapping scroll → state, post chain, adaptive DPR, `frame()` |
| `src/scene/water.js` | Flowing water ShaderMaterial (normal maps, Fresnel sky, scum/foam, glints) |
| `src/scene/biolace.js` | Bio-Lace modules as in the client photo (`src/assets/biolace image.webp`): white rod frames with dense strand curtains, gaps between modules; translucent sludge material with braid bands and current sway; `strandGrid` for particles/focus |
| `src/scene/channel.js` | Walls, bed (caustics), coping, outfall |
| `src/scene/fence.js` | Instanced steel railing (gaps at beams) |
| `src/scene/greenery.js` / `playground.js` | Lawns, grass blades, trees, shrubs, promenade, procedural playground |
| `src/scene/life.js` | Fish, ducks, playing children (painted by height shader) |
| `src/scene/particles.js` | Debris, sludge, microbes (GPU-animated points/instances) |

## Story contract
- `p.s` structure entering → camera `landscape → straight` (swing to look down the nala axis).
- `p.t` how entering → `straight → approach`.
- `p.h` pin progress → `stage1/2/3` keys at stage centres, then `reveal` after `REVEAL_FROM`.
- Media is **installed from frame 1**: 6 frames along the nala (no pipes), ~150 strands each. Strands are translucent; sludge makes them opaque/black. The stage lens also mutes the water surface so submerged strands read clearly.
- Modules: steel box rails only along the two walls at `MODULE.railY`, sagging threads wall to wall at `frameY` (submerged), strands hang from the threads – same strand grid on every module. Every strand is braided lace (never plain cylinders – user requirement): a light far braid (`makeRopeGeometry` loops 4, detail 0.15) everywhere and on mobile; the 3 front rows of each module also exist as the full-detail near braid (loops 14, detail 0.35), shown with strand shadows only for the module the camera studies (`modules.update({ focusZ })`, |z − focus| < 4.5 m) – the others show the light braid there. Only the last module is translucent; the rest are opaque for speed. Budget on the UHD 620: 24–47 fps along the route (stage 2 is the heaviest). Debris (trash at the boom) is hidden while the camera is downstream (camera path 3.6–5.02): drawing it there cost ~2/3 of the stage-3 frame time on the UHD 620.
- Treatment progresses along the flow: water cleanness steps up at each module's upstream edge, blended ±0.25 m (`WATER_STEPS` [0, 0.4, 0.7, 1.0], scaled by `uClean`); strand stain per module from world z (`STAIN_STEPS` [0, 0.8, 0.6, 0.3], scaled by `uSludge`) – M1 dirty water/white media, M2 lighter/fully stained dark brown (+ black colonies above 0.35), M3 lighter again/slightly lighter brown, M4 clear/light tan. The stain tone ramps light tan (0.3) → dark brown (0.8) in `createRopeMaterial`; the stage clarity window desaturates the underwater tint so these colours read true. Edit the tables, not the shaders; `cleanAtJS` mirrors `cleanAt` on the CPU.
- Camera visits all 4 modules: the `approach` key flies up the nala over the inflow pipe (z −24, channel.js) to M1, then stage 1 → M2, stage 2 → M3, stage 3 → M4 (`KEY_MODULE` [0,0,0,1,2,3,3] drives `FOCUS_POINT`). Cards alternate left/right/left.
- Module colours are ON from the first view: `uClean` and the modules' sludge are fixed at 1 (no scroll ramp); only microbes and sludge capture follow the scroll. Water is brown only — never green/teal (user requirement): `BROWN_PTS` gives one smooth curve inlet 100% (z −40) → M1 80% → M2 60% → M3 35% → M4 10% (GLSL `brownAt`, smoothstep between points; `cleanAt` = 1 − brown; `cleanAtJS` mirrors it). `BROWN_STOPS` maps brown level → colour (#4a3a24 … #9a9a8c, kept darker than the mockup because lighting/tone mapping brightens the surface); `waterAlphaAt` = mix(0.45, 0.9, brown); sky reflection is cut by brownness so the brown reads from above. Media biofilm follows the load (`STAIN_STEPS` [0.6, 0.4, 0.22, 0.08]): patchy (`pk` from fbm noise, more on the submerged part), light tan → mid-brown, dark colonies only on M1. Fish/ducks only where clarity > 0.85 (past M4).
- Greenery is deliberately sparse (user feedback: grass must not compete with the media): 6 000 blades desktop / 2 500 mobile, ≥ 2.5 m from the nala, short; 25/12 grass clumps ≥ 3 m back; shrubs ≥ 2.5 m back.
- Greenery props (shrub, flowers, grassclump) are multi-variant strips: they must be exported with `variants` (scripts/optimize-models.mjs) and instanced with `variants: true`; `clearOfNala()` in greenery.js keeps every prop out of the channel.
- Change the layout only through `MODULE` in shared.js – water foam edges, debris boom, sludge capture, microbes, clean zone and `FOCUS_POINT` all derive from it.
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
