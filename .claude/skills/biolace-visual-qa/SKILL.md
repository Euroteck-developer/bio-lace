---
name: biolace-visual-qa
description: How to visually and functionally verify the Bio-Lace site after any change – screenshots of every scroll-story point at desktop/phone sizes, stage-card placement, snapping, hand-off, axe accessibility, HTML validity, links and Lighthouse. Use before reporting any Bio-Lace UI or 3D change as done.
---

# Bio-Lace visual QA

Never report a scene or layout change as working without running these. Screenshots are the evidence.

## 1. Build and serve
```bash
npm run build
node node_modules/vite/bin/vite.js preview --port 4173 --strictPort --host 127.0.0.1   # run in background; stop it when done
```
(Start the server with `node …/vite.js` directly, not `npx`, so stopping the task really stops the server.)

## 2. Screenshots of every story point
```bash
node scripts/qa/cdp-shots.mjs <out-dir> 1440x900,390x844,320x568
```
Points come from `POINTS` in `scripts/qa/lib.mjs`: landscape, straight (½ and full), approach, each stage centre,
each stage boundary, reveal, three hand-off positions. Headless Chrome uses SwiftShader (software GL, ~1–2 fps):
use `WAIT=5000+` and run long batches in the background. Look at every image; check:
- stage card readable, fully on screen, on the correct side (1 left, 2 right, 3 left);
- the studied rope is opposite the card and visibly submerged through the clear "lens";
- boundaries never show two half-faded texts; the reveal shows no card;
- hand-off: `#proof` covers the scene (no text over half-faded 3D).

## 3. Automated audit (exit code 1 on failure)
```bash
node scripts/qa/audit.mjs 1440x900,768x1024,390x844,320x568
```
Checks: one active stage at full opacity per centre, card inside the viewport, stage text not clipped, card side,
snap-to-centre (desktop), card hidden in the reveal, opaque hand-off, axe (WCAG A/AA) at hero + each stage,
reduced motion (no pin, all stages listed), console errors. Prints `window.__biolace` (`dpr`, `fps`) – only
exposed in dev or with `?qa` in the URL.

## 4. Static checks
```bash
npx html-validate index.html
npx linkinator http://127.0.0.1:4173/ --recurse
CHROME_PATH="C:/Program Files/Google/Chrome/Application/chrome.exe" npx lighthouse http://127.0.0.1:4173/ --quiet --output=json --output-path=lh.json
```
Lighthouse performance under SwiftShader is not representative of real GPUs – report it with that caveat.

## 5. Clean up
Stop the preview server and confirm port 4173 is free; make sure no headless Chrome launched by the scripts is left running.
