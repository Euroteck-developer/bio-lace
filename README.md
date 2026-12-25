# Bio-Lace® website

One-page site for Bio-Lace® braided biofilm media. As you scroll, a realistic Three.js nala (drain) scene plays the treatment story: sewage flows, Bio-Lace modules are installed, the ropes turn black with captured sludge, and clean water flows out downstream.

## Run locally

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build in dist/
npm run preview    # serve the build
```

## Structure

| Path | What it is |
|---|---|
| `index.html` | Page markup (all sections) |
| `src/style.css` | Styles |
| `src/main.js` | Page logic: smooth scroll, ScrollTrigger, text reveals, tabs, form |
| `src/scene/index.js` | Renderer, asset loading, camera path, scroll-to-story mapping |
| `src/scene/water.js` | Custom flowing-water shader (turbidity, scum, reflections) |
| `src/scene/biolace.js` | Braided rope geometry, modules, sludge-blackening shader |
| `src/scene/channel.js` | Concrete channel, mud bed (with caustics), banks |
| `src/scene/particles.js` | Floating trash, suspended sludge and glowing microbes (GPU-animated) |
| `src/scene/greenery.js` | Lawns, wind-blown grass, promenade, lamps, benches, flower beds, trees and the park |
| `src/scene/fence.js` | Instanced steel safety railing along both channel edges |
| `src/scene/playground.js` | Procedural playground: swings, slide, see-saw, merry-go-round, safety surface, fence |
| `src/scene/life.js` | Fish and ducks that appear once the water runs clean; children playing in the park |
| `src/scene/models.js` | glTF helpers: normalise, instance, deterministic random |
| `src/scene/shared.js` | Shared uniforms and GLSL (clean water, stage clarity lens, caustics) and `STAGES` – the stage timing used by both the 3D and the cards |
| `public/` | Logo, favicon, textures, sky HDRI, 3D models |

## Deploy

`.github/workflows/deploy.yml` builds and publishes to GitHub Pages on every push to `main`. One-time setup: in the repo, go to **Settings → Pages → Build and deployment → Source: GitHub Actions**.

## Assets

Models and textures are optimised by `scripts/optimize-models.mjs` (Poly Haven glTF → simplified, meshopt-compressed GLB with WebP textures; texture JPGs in `assets-src/` → WebP):

```bash
node scripts/optimize-models.mjs <download-folder>
```

## Asset credits

- Trees, shrubs, grass clumps, flowers, bench, street lamps, sky HDRI, grass/concrete/mud textures: [Poly Haven](https://polyhaven.com) (CC0)
- Water normal maps: [three.js examples](https://github.com/mrdoob/three.js) (MIT)
- Children and fish: Quaternius (CC0), via [Poly Pizza](https://poly.pizza)
- Duck: Poly by Google (CC-BY 3.0), via Poly Pizza — credited in the site footer as the licence requires
- Playground equipment: modelled in code (`src/scene/playground.js`)

## Quality checks

With `npm run build` and `npm run preview` running:

```bash
node scripts/qa/cdp-shots.mjs qa-shots 1440x900,390x844,320x568   # screenshots of every story point
node scripts/qa/audit.mjs                                          # cards, snapping, hand-off, axe, reduced motion
```

Project skills for AI-assisted work live in `.claude/skills/biolace-*` (scene architecture, content source of truth, visual QA).

Static checks:

```bash
npx html-validate index.html
npx linkinator http://127.0.0.1:4173/ --recurse     # with npm run preview running
npx lighthouse http://127.0.0.1:4173/
```
