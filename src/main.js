import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import Lenis from 'lenis';
import { createScene } from './scene/index.js';
import { STAGES, REVEAL_FROM, stageCentre, stageAt } from './scene/shared.js';

gsap.registerPlugin(ScrollTrigger, SplitText);

const root = document.documentElement;
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const lerp = (a, b, t) => a + (b - a) * t;

/* ============ smooth scroll ============ */
let lenis = null;
if (!reduce) {
  lenis = new Lenis({ lerp: 0.085, wheelMultiplier: 1 });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((t) => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
}

/* ============ nav ============ */
const nav = document.getElementById('nav');
const menuBtn = nav.querySelector('.menu-btn');
const closeMenu = () => { nav.classList.remove('open'); menuBtn.setAttribute('aria-expanded', 'false'); menuBtn.textContent = 'Menu'; lenis?.start(); };
menuBtn.addEventListener('click', () => {
  const open = !nav.classList.contains('open');
  nav.classList.toggle('open', open);
  menuBtn.setAttribute('aria-expanded', String(open));
  menuBtn.textContent = open ? 'Close' : 'Menu';
  open ? lenis?.stop() : lenis?.start();
});
addEventListener('keydown', (e) => { if (e.key === 'Escape' && nav.classList.contains('open')) closeMenu(); });
document.querySelectorAll('a[href^="#"]').forEach((a) => a.addEventListener('click', (e) => {
  const id = a.getAttribute('href');
  const el = id === '#top' ? document.body : document.querySelector(id);
  if (!el) return;
  e.preventDefault(); closeMenu();
  if (lenis) lenis.scrollTo(id === '#top' ? 0 : el, { duration: 1.6 });
  else (id === '#top' ? scrollTo({ top: 0 }) : el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' }));
}));
const onScrollNav = () => nav.classList.toggle('is-scrolled', scrollY > 60);
addEventListener('scroll', onScrollNav, { passive: true }); onScrollNav();

/* ============ scroll progress → 3D story ============ */
const prog = { s: 0, t: 0, h: 0, f: 0 };      // raw scroll progress
const sm = { s: 0, t: 0, h: 0, f: 0 };        // smoothed (frame-rate independent)
if (reduce) { prog.h = sm.h = 1; }

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const MURKY = hex('#ECE6D8'), CLEAR = hex('#F2F8F6');
const waterEl = document.getElementById('water');
const canvas = document.getElementById('gl');
const loader = document.getElementById('loader');
const loaderBar = loader?.querySelector('i');

let scene3d = null;
let lastFade = -1, last = performance.now();

function tick() {
  const now = performance.now(), rawDt = Math.min(0.5, (now - last) / 1000); last = now;
  const k = reduce ? 1 : 1 - Math.exp(-rawDt * 6);
  for (const key in prog) {
    sm[key] = lerp(sm[key], prog[key], k);
    // an exponential ease never reaches its target: snap when close, or values like 1e-7 keep
    // the camera parked on a stage key after scrolling back to the top
    if (Math.abs(prog[key] - sm[key]) < 1e-4) sm[key] = prog[key];
  }

  const clean = clamp01((sm.h - 0.66) / 0.3);
  const bg = MURKY.map((v, i) => Math.round(lerp(v, CLEAR[i], clean)));
  waterEl.style.backgroundColor = `rgb(${bg})`;

  if (!scene3d) return;
  const fade = clamp01(sm.f);
  if (Math.abs(fade - lastFade) > 0.001) { canvas.style.opacity = String(1 - fade); lastFade = fade; }
  if (fade > 0.995) return;                       // canvas hidden → no GPU work
  scene3d.frame(sm, now);
}

/* ============ boot the 3D scene ============ */
const hideLoader = () => {
  if (!loader) return;
  gsap.to(loader, { autoAlpha: 0, duration: reduce ? 0 : 0.8, ease: 'power2.out', onComplete: () => loader.remove() });
};
let webgl = true;
try {
  const probe = document.createElement('canvas');
  webgl = !!probe.getContext('webgl2');
} catch { webgl = false; }

const sceneReady = webgl
  ? createScene(canvas, { reduce, onProgress: (p) => { if (loaderBar) loaderBar.style.transform = `scaleX(${p})`; } })
      .then((s) => {
        scene3d = s;
        requestAnimationFrame(() => requestAnimationFrame(() => canvas.classList.add('ready')));   // after the first rendered frame
        if (reduce) {
          const draw = () => s.frame({ s: 1, t: 1, h: 1 }, performance.now());   // the finished state: installed, clean, alive
          draw(); addEventListener('resize', () => requestAnimationFrame(draw));
        }
      })
      .catch((err) => { console.error('3D scene failed', err); root.classList.add('no-webgl'); })
  : Promise.resolve(root.classList.add('no-webgl'));

if (!reduce) gsap.ticker.add(tick); else tick();

/* ============ scroll choreography ============ */
const how = document.getElementById('how');
const howCopy = how.querySelector('.how-copy');
const stagesEl = how.querySelector('.stages');
const stages = [...document.querySelectorAll('.stage')];
const railFill = document.querySelector('.rail-fill');
const railNums = document.querySelectorAll('[data-rail]');
const steps = document.querySelectorAll('.mobile-steps i');
const desktop = () => innerWidth >= 900;

// the stage list is as tall as its tallest stage, so no stage text is ever clipped
const fitStages = () => {
  stagesEl.style.minHeight = '';
  let tallest = 0;
  stages.forEach((st) => { tallest = Math.max(tallest, st.scrollHeight); });
  stagesEl.style.minHeight = tallest + 'px';
};
document.fonts.ready.then(fitStages);
addEventListener('resize', fitStages);

let curStage = -2, swap = null;
const rail = how.querySelector('.rail');
const cardParts = [howCopy, rail];                 // the card and its progress rail move/fade together
const showStage = (i) => {
  stages.forEach((st, n) => st.classList.toggle('is-active', n === i));
  steps.forEach((st, n) => st.classList.toggle('on', n <= i));
  railNums[0].classList.toggle('on', true); railNums[1].classList.toggle('on', i === 2);
  how.dataset.side = STAGES[i].side;
};
const setStage = (p) => {
  railFill.style.transform = `scaleY(${clamp01(p / REVEAL_FROM)})`;
  const i = stageAt(p);
  if (i === curStage) return;
  const prev = curStage; curStage = i;
  swap?.kill(); swap = null;                       // a reversal mid-switch must not replay a stale side
  gsap.killTweensOf(cardParts);
  if (i < 0) { gsap.to(cardParts, { autoAlpha: 0, duration: 0.35, ease: 'power2.out' }); return; }   // the reveal belongs to the scene
  const moving = desktop() && prev >= 0 && STAGES[prev].side !== STAGES[i].side;
  if (!moving) { showStage(i); gsap.to(cardParts, { autoAlpha: 1, x: 0, duration: 0.4, ease: 'power3.out' }); return; }
  // switch sides: fade out, move, fade in on the other side (< 700 ms)
  const dir = STAGES[i].side === 'left' ? -1 : 1;
  swap = gsap.timeline()
    .to(cardParts, { autoAlpha: 0, x: -dir * 36, duration: 0.22, ease: 'power2.in' })
    .add(() => { if (curStage >= 0) showStage(curStage); })
    .fromTo(cardParts, { x: dir * 36 }, { autoAlpha: 1, x: 0, duration: 0.42, ease: 'power3.out' });
};

if (!reduce) {
  const track = (trigger, start, end, key) => ScrollTrigger.create({
    trigger, start, end,
    onUpdate: (s) => { prog[key] = s.progress; },
    onRefresh: (s) => { prog[key] = s.progress; },
  });
  track('#structure', 'top bottom', 'top top', 's');
  track('#how', 'top bottom', 'top top', 't');
  const pin = ScrollTrigger.create({
    trigger: '#how', start: 'top top', end: () => '+=' + innerHeight * 6, pin: true, anticipatePin: 1,
    onUpdate: (s) => { prog.h = s.progress; setStage(s.progress); },
    onRefresh: (s) => { prog.h = s.progress; setStage(s.progress); },
  });
  // the next section slides over the (already covered) scene; the fade only frees the GPU
  track('#proof', 'top bottom', 'top 40%', 'f');

  if (location.search.includes('qa')) window.__qa = { pin, lenis, ScrollTrigger };   // QA harness hooks only
  // snap to stage centres through Lenis (ScrollTrigger's own snap scrolls natively and fights Lenis)
  if (lenis && !matchMedia('(pointer: coarse)').matches) {
    const targets = [0, 1, 2].map(stageCentre).concat(1);
    let idle;
    lenis.on('scroll', () => {
      clearTimeout(idle);
      idle = setTimeout(() => {
        const p = pin.progress;
        if (!pin.isActive || p < 0.02 || p > 0.995) return;
        const goal = targets.reduce((best, t) => (Math.abs(t - p) < Math.abs(best - p) ? t : best), targets[0]);
        if (Math.abs(goal - p) < 0.003) return;
        lenis.scrollTo(pin.start + goal * (pin.end - pin.start), { duration: 0.6, easing: (t) => 1 - Math.pow(1 - t, 3) });
      }, 170);
    });
  }
} else {
  root.classList.add('no-pin');
}

const mm = gsap.matchMedia();

// horizontal applications gallery (desktop, motion OK)
mm.add('(min-width: 900px) and (prefers-reduced-motion: no-preference)', () => {
  const trackEl = document.querySelector('.apps-track');
  const dist = () => Math.max(0, trackEl.scrollWidth - innerWidth);
  const tween = gsap.to(trackEl, {
    x: () => -dist(), ease: 'none',
    scrollTrigger: { trigger: '#apps', start: 'top top', end: () => '+=' + dist(), pin: true, scrub: 0.8, invalidateOnRefresh: true, anticipatePin: 1 },
  });
  trackEl.querySelectorAll('img').forEach((img) => gsap.fromTo(img, { xPercent: -6 }, {
    xPercent: 6, ease: 'none',
    scrollTrigger: { trigger: img.parentElement, containerAnimation: tween, start: 'left right', end: 'right left', scrub: true },
  }));
});

// purely decorative motion
mm.add('(prefers-reduced-motion: no-preference)', () => {
  document.querySelectorAll('[data-count]').forEach((el) => {
    const end = +el.dataset.count, o = { v: 0 };
    el.textContent = '0';
    gsap.to(o, { v: end, duration: 1.8, ease: 'power3.out', onUpdate: () => { el.textContent = Math.round(o.v); },
      scrollTrigger: { trigger: el, start: 'top 88%', once: true } });
  });
  gsap.utils.toArray('.frow').forEach((row) => gsap.from(row, { y: 28, opacity: 0, duration: 0.9, ease: 'power3.out',
    scrollTrigger: { trigger: row, start: 'top 90%', once: true } }));
  const flow = document.querySelector('.flow');
  gsap.fromTo(flow, { '--p': 0 }, { '--p': 1, ease: 'none', scrollTrigger: { trigger: flow, start: 'top 85%', end: 'bottom 55%', scrub: true } });
  gsap.from('.flow li', { y: 16, opacity: 0, stagger: 0.12, duration: 0.8, ease: 'power3.out', scrollTrigger: { trigger: flow, start: 'top 80%', once: true } });
  gsap.utils.toArray('.gallery .photo, .structure .photo').forEach((ph) => gsap.fromTo(ph,
    { clipPath: 'inset(12% 8% 12% 8% round 6px)', opacity: 0.4 },
    { clipPath: 'inset(0% 0% 0% 0% round 6px)', opacity: 1, ease: 'power2.out', scrollTrigger: { trigger: ph, start: 'top 92%', end: 'top 45%', scrub: true } }));
});

// text reveals: wait for fonts (correct line breaks) and the 3D scene (no reveal behind the loader)
// never hold the content hostage to the 3D download: reveal the page after at most ~4 s,
// the scene fades in behind it whenever it is ready
const sceneOrTimeout = Promise.race([sceneReady, new Promise((r) => setTimeout(r, 4000))]);
Promise.all([document.fonts.ready, sceneOrTimeout]).then(() => {
  hideLoader();
  const h1 = document.querySelector('.hero h1');
  if (!reduce) {
    SplitText.create(h1, { type: 'words', mask: 'words', autoSplit: true, onSplit: (self) =>
      gsap.from(self.words, { yPercent: 115, duration: 1.2, ease: 'expo.out', stagger: 0.06, delay: 0.25 }) });
    gsap.set(h1, { visibility: 'visible' });
    gsap.from('[data-intro]', { y: 18, opacity: 0, duration: 1, ease: 'power3.out', stagger: 0.1, delay: 0.6 });
    document.querySelectorAll('[data-split]').forEach((el) => SplitText.create(el, {
      type: 'lines', mask: 'lines', autoSplit: true,
      onSplit: (self) => gsap.from(self.lines, { yPercent: 105, duration: 1.1, ease: 'expo.out', stagger: 0.08,
        scrollTrigger: { trigger: el, start: 'top 86%', once: true } }),
    }));
  }
  ScrollTrigger.refresh();
});

/* ============ installation tabs ============ */
const tabs = [...document.querySelectorAll('.tab')];
const selectTab = (tab) => {
  tabs.forEach((t) => {
    const on = t === tab;
    t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1;
    document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
  });
  document.querySelectorAll('.layout').forEach((g) => g.classList.toggle('on', g.dataset.layout === tab.dataset.type));
};
tabs.forEach((t, i) => {
  t.addEventListener('click', () => selectTab(t));
  t.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    n.focus(); selectTab(n);
  });
});

/* ============ copy + form ============ */
document.querySelectorAll('.copy').forEach((b) => b.addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied'; }
  catch { b.textContent = 'Press Ctrl+C'; }
  setTimeout(() => { b.textContent = 'Copy'; }, 1600);
}));
document.getElementById('enquiry').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.currentTarget;
  if (!f.reportValidity()) return;
  const d = Object.fromEntries(new FormData(f));
  const body = `Name: ${d.name}\nOrganisation: ${d.org || '-'}\nEmail: ${d.email}\nPhone: ${d.phone}\n\n${d.message}`;
  location.href = `mailto:info@bio-lace.com?subject=${encodeURIComponent('Bio-Lace enquiry — ' + d.name)}&body=${encodeURIComponent(body)}`;
});
