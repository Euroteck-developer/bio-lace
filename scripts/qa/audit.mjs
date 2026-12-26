#!/usr/bin/env node
/**
 * Behaviour + layout + accessibility audit of the scroll story.
 *   node scripts/qa/audit.mjs [1440x900,768x1024,390x844,320x568]
 * Exits 1 if any check fails. Needs `npm run preview` on port 4173.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { openBrowser, sleep } from './lib.mjs';

const require = createRequire(import.meta.url);
const axeSrc = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const STAGE_CENTRES = [0.18, 0.46, 0.73];
const SIDES = ['left', 'right', 'left'];
const sizes = (process.argv[2] || '1440x900,768x1024,390x844,320x568').split(',').map((s) => s.split('x').map(Number));
let failed = 0;
const check = (ok, label, detail = '') => { if (!ok) failed++; console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? '  (' + detail + ')' : ''}`); };
const waitFor = async (page, expr, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await page.eval(expr).catch(() => false)) return true; await sleep(400); } return false; };

const page = await openBrowser();
try {
  for (const [w, h] of sizes) {
    console.log(`\n=== ${w}x${h}`);
    await page.load(w, h);
    for (let i = 0; i < 3; i++) {
      await page.scrollTo({ h: STAGE_CENTRES[i] });
      const settled = await waitFor(page, `(() => { const a = document.querySelector('.stage.is-active'); return a && [...document.querySelectorAll('.stage')].indexOf(a) === ${i} && getComputedStyle(a).opacity === '1' && getComputedStyle(document.querySelector('.how-copy')).opacity === '1'; })()`);
      check(settled, `stage ${i + 1}: only stage ${i + 1} active and fully visible`);
      const r = await page.eval(`(() => { const b = document.querySelector('.how-copy').getBoundingClientRect(); return { t: Math.round(b.top), b: Math.round(b.bottom), l: Math.round(b.left), r: Math.round(b.right), cx: (b.left + b.right) / 2, W: innerWidth, H: innerHeight }; })()`);
      check(r.t >= 0 && r.b <= r.H && r.l >= 0 && r.r <= r.W, `stage ${i + 1}: card inside viewport`, `top ${r.t} bottom ${r.b}/${r.H} left ${r.l} right ${r.r}/${r.W}`);
      const clip = await page.eval(`(() => { const a = document.querySelector('.stage.is-active'); const c = document.querySelector('.how-copy').getBoundingClientRect(); const b = a.getBoundingClientRect(); return b.bottom <= c.bottom + 1; })()`);
      check(clip, `stage ${i + 1}: stage text not clipped by the card`);
      if (w >= 900) check(SIDES[i] === 'left' ? r.cx < r.W / 2 : r.cx > r.W / 2, `stage ${i + 1}: card on the ${SIDES[i]}`);
    }
    // snapping: stop between stages → lands on a stage centre (desktop pointer only)
    if (w >= 900) {
      await page.scrollTo({ h: 0.39 });
      await sleep(2600);
      const p = await page.eval(`(() => { const sp = document.querySelector('.pin-spacer'); return (scrollY - (sp.getBoundingClientRect().top + scrollY)) / (sp.offsetHeight - innerHeight); })()`);
      check(STAGE_CENTRES.some((c) => Math.abs(c - p) < 0.02), 'snap: resting between stages snaps to a stage centre', `progress ${p.toFixed(3)}`);
    }
    // reveal: no card over the scene
    await page.scrollTo({ h: 0.97 });
    check(await waitFor(page, `getComputedStyle(document.querySelector('.how-copy')).opacity === '0'`, 8000), 'reveal: stage card fully hidden');
    // hand-off: the next section is an opaque sheet; the canvas is covered/faded once it is in view
    await page.scrollTo({ selector: '#proof', offset: -Math.round(h * 0.4) });
    await sleep(1500);
    const hand = await page.eval(`(() => { const p = document.querySelector('#proof'); const bg = getComputedStyle(p).backgroundColor; const r = p.getBoundingClientRect(); return { bg, top: Math.round(r.top) }; })()`);
    check(/rgb\(|rgba\(.*,\s*1\)/.test(hand.bg) && !/,\s*0(\.\d+)?\)$/.test(hand.bg), 'hand-off: #proof has an opaque background', hand.bg);
    // regression: after the story, scrolling back to the top must bring the landscape view back (no refresh)
    await page.eval('scrollTo(0, 0); 1');
    const back = await waitFor(page, 'window.__biolace && window.__biolace.g !== undefined && window.__biolace.g < 0.02', 20000);
    check(back, 'scroll back to top: camera returns to the landscape view', 'camera path ' + (await page.eval('window.__biolace ? (+window.__biolace.g).toFixed(4) : "n/a"')));
    // axe at the hero and each stage
    await page.scrollTo({ s: 0 }); await sleep(1500);
    await page.eval(axeSrc + ';1');
    const axeRun = async (label) => {
      const v = await page.eval(`axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa'] }, resultTypes: ['violations'] }).then(r => r.violations.map(v => v.impact + ' ' + v.id + ' x' + v.nodes.length))`);
      check(v.length === 0, `axe (${label})`, v.join('; '));
    };
    await axeRun('hero');
    for (let i = 0; i < 3; i++) { await page.scrollTo({ h: STAGE_CENTRES[i] }); await sleep(2500); await axeRun(`stage ${i + 1}`); }
    const perf = await page.eval('window.__biolace ? JSON.stringify({ dpr: window.__biolace.dpr, fps: window.__biolace.fps, tier: window.__biolace.tier ?? "max", drawCalls: window.__biolace.calls }) : "n/a"');
    console.log(`  info  renderer: ${perf}`);
  }
  // reduced motion
  console.log('\n=== reduced motion 1280x800');
  await page.load(1280, 800, { reducedMotion: true });
  const rm = await page.eval(`({ pins: document.querySelectorAll('.pin-spacer').length, visible: [...document.querySelectorAll('.stage')].filter(s => getComputedStyle(s).opacity === '1').length })`);
  check(rm.pins === 0, 'reduced motion: no pinning');
  check(rm.visible === 3, 'reduced motion: all 3 stages listed', `${rm.visible} visible`);
  check(page.errors.length === 0, 'no console errors', page.errors.join(' | '));
} finally { await page.close(); }
console.log(failed ? `\n${failed} check(s) FAILED` : '\nall checks passed');
process.exit(failed ? 1 : 0);
