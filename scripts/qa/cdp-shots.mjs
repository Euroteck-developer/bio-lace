#!/usr/bin/env node
/**
 * Screenshots of every story point at several viewports.
 *   node scripts/qa/cdp-shots.mjs <out-dir> [1440x900,390x844,320x568]
 * Env WAIT (ms after each scroll, default 5000) – raise it on slow (software) renderers.
 */
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { openBrowser, POINTS, sleep } from './lib.mjs';

const out = resolve(process.argv[2] || 'qa-shots');
const sizes = (process.argv[3] || '1440x900,390x844').split(',').map((s) => s.split('x').map(Number));
const WAIT = +(process.env.WAIT || 5000);
mkdirSync(out, { recursive: true });
const page = await openBrowser();
try {
  for (const [w, h] of sizes) {
    await page.load(w, h);
    for (const [name, where] of POINTS) {
      await page.scrollTo(where);
      await sleep(WAIT);
      await page.shot(join(out, `${w}-${name}.jpg`));
    }
    console.log(`${w}x${h}: ${POINTS.length} shots`);
  }
  console.log(page.errors.length ? 'ERRORS:\n' + page.errors.join('\n') : 'console: no errors');
} finally { await page.close(); }
