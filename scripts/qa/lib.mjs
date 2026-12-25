/**
 * Tiny Chrome DevTools Protocol helper for the visual QA scripts.
 * Launches headless Chrome, opens the site, and exposes eval / screenshot.
 * Requires a running preview: `npm run build && npm run preview` (port 4173).
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = process.env.CHROME_PATH
  || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
    : process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome');
export const SITE = process.env.SITE || 'http://127.0.0.1:4173/?qa';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function openBrowser({ port = 9420 + Math.floor(Math.random() * 400) } = {}) {
  const profile = mkdtempSync(join(tmpdir(), 'biolace-qa-'));
  const proc = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    ...(process.env.GL === 'gpu'
      ? ['--use-angle=' + (process.platform === 'win32' ? 'd3d11' : 'default'), '--ignore-gpu-blocklist', '--enable-gpu-rasterization']   // real GPU: representative frame times
      : ['--enable-unsafe-swiftshader', '--use-angle=swiftshader']),                                                                     // software GL: works anywhere, ~1 fps
    '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
  let list;
  for (let i = 0; i < 80; i++) {
    try { list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); if (list.length) break; } catch { /* starting */ }
    await sleep(250);
  }
  const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let id = 0; const pending = new Map(); const errors = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') errors.push('exception: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('console.error: ' + m.params.args.map((a) => a.value || a.description).join(' ').slice(0, 300));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error' && !/GL Driver|GPU stall/.test(m.params.entry.text)) errors.push('log: ' + m.params.entry.text + ' ' + (m.params.entry.url || ''));
  };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');

  const page = {
    errors, send,
    async eval(expr) {
      const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'eval failed');
      return r.result?.result?.value;
    },
    async load(width, height, { reducedMotion = false } = {}) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reducedMotion ? 'reduce' : 'no-preference' }] });
      await send('Page.navigate', { url: SITE });
      for (let i = 0; i < 160; i++) { await sleep(500); if (await page.eval("!document.getElementById('loader') && document.readyState === 'complete'").catch(() => false)) break; }
      await page.eval("new Promise(r => { const t = performance.now(); (function w(){ document.getElementById('gl').classList.contains('ready') || performance.now() - t > 60000 ? r() : requestAnimationFrame(w); })(); })").catch(() => {});
      await sleep(1500);
    },
    /** scroll to a point in the story: { s }, { t }, { h } (0..1), or a CSS selector */
    async scrollTo(where) {
      const js = where.selector ? `document.querySelector('${where.selector}').getBoundingClientRect().top + scrollY + ${where.offset || 0}`
        : where.h !== undefined ? `(() => { const sp = document.querySelector('.pin-spacer'); return sp.getBoundingClientRect().top + scrollY + (sp.offsetHeight - innerHeight) * ${where.h}; })()`
        : where.t !== undefined ? `document.querySelector('#how').getBoundingClientRect().top + scrollY - innerHeight * ${1 - where.t}`
        : `document.querySelector('#structure').getBoundingClientRect().top + scrollY - innerHeight * ${1 - where.s}`;
      await page.eval(`scrollTo(0, ${js}); 1`);
      if (where.h !== undefined) {               // pinned story: wait until ScrollTrigger has caught up (slow software GL)
        const t0 = Date.now();
        while (Date.now() - t0 < 90000) {
          const p = await page.eval('window.__qa ? window.__qa.pin.progress : -1').catch(() => -1);
          if (p < 0 || Math.abs(p - where.h) < 0.015) break;
          await sleep(500);
        }
      }
    },
    async shot(file) {
      const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
      const { writeFileSync } = await import('node:fs');
      writeFileSync(file, Buffer.from(r.result.data, 'base64'));
    },
    async close() { try { ws.close(); } catch { /* closed */ } proc.kill(); await sleep(300); try { rmSync(profile, { recursive: true, force: true }); } catch { /* locked */ } },
  };
  return page;
}

/** The story points every QA run looks at (pin fractions mirror src/scene/shared.js STAGES). */
export const POINTS = [
  ['01-landscape', { s: 0 }],
  ['02-straight-half', { s: 0.5 }],
  ['03-straight', { s: 1 }],
  ['04-approach', { t: 0.7 }],
  ['05-stage1', { h: 0.18 }],
  ['06-boundary-1-2', { h: 0.32 }],
  ['07-stage2', { h: 0.46 }],
  ['08-boundary-2-3', { h: 0.60 }],
  ['09-stage3', { h: 0.73 }],
  ['10-reveal', { h: 0.996 }],
  ['11-handoff-a', { selector: '#proof', offset: -600 }],
  ['12-handoff-b', { selector: '#proof', offset: -300 }],
  ['13-handoff-c', { selector: '#proof', offset: 0 }],
];
