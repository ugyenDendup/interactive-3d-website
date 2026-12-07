// Boot: smooth scroll, the hero scene, the loader and the enter sequence, then every section below.
import { HeroScene, GLWordmark, Chapter } from './hero.js';
import { initWorld, initServices, initArsenal, initEditions, initFooter, initMenu } from './sections.js';
import { Soundtrack } from './soundtrack.js';
import { assetsReady } from './assets.js';

const { gsap, ScrollTrigger, Lenis } = window;
gsap.registerPlugin(ScrollTrigger);

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const touch = matchMedia('(hover: none)').matches;
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
scrollTo(0, 0);

/* ------------------------------------------------------------------ smooth scroll */
let lenis = null;
if (!reduceMotion && Lenis) {
  lenis = new Lenis({ lerp: 0.085, wheelMultiplier: 0.85, touchMultiplier: 1.3 });
  lenis.stop(); // until the visitor enters
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((t) => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
}

const easeOutQuart = (t) => 1 - (1 - t) ** 4;
function goTo(target, cb) {
  const dest = target === '#hero' || target === 0 ? 0 : target;
  const el = typeof dest === 'string' ? document.querySelector(dest) : null;
  if (typeof dest === 'string' && !el) return;
  if (lenis) {
    lenis.scrollTo(el ?? dest, { duration: 1.6, easing: easeOutQuart, onComplete: () => cb?.() });
  } else {
    const top = el ? el.getBoundingClientRect().top + scrollY : dest;
    window.scrollTo({ top, behavior: reduceMotion ? 'auto' : 'smooth' });
    if (cb) setTimeout(cb, reduceMotion ? 0 : 900);
  }
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#"]');
  if (!a || a.matches('[data-menu-link], [data-preorder]')) return;
  e.preventDefault();
  const href = a.getAttribute('href');
  if (href.length > 1) goTo(href);
});

/* ------------------------------------------------------------------ hero */
const stage = document.querySelector('[data-stage]');
const canvas = document.querySelector('[data-canvas]');
let hero;
try {
  hero = new HeroScene(canvas);
} catch (err) {
  console.error('WebGL unavailable, the hero runs without its 3D scene.', err);
  document.body.classList.add('no-webgl');
  const state = { progress: 0, smooth: 0, reveal: 0 };
  hero = {
    state,
    load: async (_u, p) => p?.(1),
    attachWordmark() {},
    setProgress: (v) => { state.progress = v; state.smooth = v; },
    setPointer() {}, setMood() {}, setActive() {}, resize() {}, start() {},
  };
}

const chapters = [
  new Chapter(document.querySelector('[data-chapter="2"]'), { enter: 0.42, dim: 0.6, exit: 0.665 }),
  new Chapter(document.querySelector('[data-chapter="3"]'), { enter: 0.705, dim: 0.985, exit: 1.01 }),
];
ScrollTrigger.create({
  trigger: '#hero',
  start: 'top top',
  end: 'bottom bottom',
  onUpdate: (st) => hero.setProgress(st.progress),
});

// once the camera starts moving, the intro-only top-bar items step aside for the logo
let introShown = true;
const introItems = document.querySelectorAll('[data-intro-only]');
const logo = document.querySelector('[data-logo]');
gsap.set(logo, { autoAlpha: 0 });
function setIntro(show) {
  if (show === introShown) return;
  introShown = show;
  gsap.killTweensOf([...introItems, logo]);
  if (show) {
    gsap.to(logo, { autoAlpha: 0, x: -8, duration: 0.3, ease: 'power2.in' });
    gsap.to(introItems, { autoAlpha: 1, y: 0, duration: 0.5, stagger: 0.04, ease: 'power2.out', delay: 0.1 });
  } else {
    gsap.to(introItems, { autoAlpha: 0, y: -6, duration: 0.35, stagger: 0.04, ease: 'power2.in' });
    gsap.fromTo(logo, { autoAlpha: 0, x: -8 }, { autoAlpha: 1, x: 0, duration: 0.5, ease: 'power2.out', delay: 0.15 });
  }
}
let entered = false;
gsap.ticker.add(() => {
  const p = hero.state.smooth;
  for (const c of chapters) c.update(p);
  if (entered) setIntro(hero.state.progress <= 0.035);
});

new IntersectionObserver(([e]) => hero.setActive(e.isIntersecting), { threshold: 0 }).observe(stage);
let resizeFrame = 0;
addEventListener('resize', () => {
  cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => hero.resize());
});
addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  hero.setPointer((e.clientX / innerWidth) * 2 - 1, -((e.clientY / innerHeight) * 2 - 1));
});

/* ------------------------------------------------------------------ Space: enrage / calm */
const switchBtn = document.querySelector('[data-switch]');
const switchVerb = document.querySelector('[data-switch-verb]');
const switchLabel = document.querySelector('[data-switch-label]');
let enraged = false;
function setRage(next) {
  enraged = next;
  hero.setMood(enraged);
  switchBtn.setAttribute('aria-pressed', String(enraged));
  switchVerb.textContent = enraged ? 'calm' : 'enrage';
  if (touch) switchLabel.textContent = enraged ? 'Calm' : 'Enrage';
  switchBtn.classList.add('is-pressed');
  setTimeout(() => switchBtn.classList.remove('is-pressed'), 140);
}
if (touch) switchLabel.textContent = 'Enrage';
switchBtn.addEventListener('click', () => setRage(!enraged));
addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || e.repeat) return;
  if (document.body.classList.contains('is-loading') || document.body.classList.contains('menu-open') || document.body.classList.contains('lightbox-open')) return;
  if (e.target.closest('input, textarea, select, button, a, [contenteditable]')) return;
  if (hero.state.progress >= 1) return; // past the hero, Space scrolls the page as usual
  e.preventDefault();
  setRage(!enraged);
});

/* ------------------------------------------------------------------ sections */
const services = initServices({ lenis, reduceMotion });
initWorld({ reduceMotion, lenis, openContract: (i) => services?.scrollToCard(i) });
initArsenal({ lenis, reduceMotion });
initEditions({ reduceMotion, goTo });
initFooter({ reduceMotion, goTo });
initMenu({ lenis, reduceMotion });

// below the hero, a soft scrim behind the top bar keeps section labels from colliding with the logo
const topbar = document.querySelector('[data-topbar]');
ScrollTrigger.create({
  trigger: '#world',
  start: 'top 58px',
  endTrigger: 'html',
  end: 'bottom top',
  onToggle: (st) => topbar.classList.toggle('is-solid', st.isActive),
});

const soundtrack = new Soundtrack({
  src: 'media/audio/hero-theme.mp3',
  button: document.querySelector('[data-sound]'),
});

/* ------------------------------------------------------------------ loader → enter */
const loader = document.querySelector('[data-loader]');
const bar = document.querySelector('[data-loader-bar]');
const pct = document.querySelector('[data-loader-pct]');
const label = document.querySelector('[data-loader-label]');
const actions = document.querySelector('[data-loader-actions]');
const wordmarkChars = document.querySelectorAll('.wordmark__char');
const statements = document.querySelectorAll('.hero__statements p');
const topbarItems = document.querySelectorAll('.topbar > *');
const hudItems = document.querySelectorAll('.hud > *');

let shown = 0;
function progress(p) {
  shown = Math.max(shown, p);
  gsap.to(bar, { scaleX: shown, duration: 0.5, ease: 'power2.out', overwrite: true });
  pct.textContent = `${Math.round(shown * 100)}%`;
}

gsap.set(bar, { scaleX: 0, transformOrigin: '0% 50%' });
gsap.set(wordmarkChars, { yPercent: 110 });
gsap.set([...statements, ...topbarItems, ...hudItems], { autoAlpha: 0 });

async function boot() {
  if (window.__oniEmbed) {
    // opened from disk: the embedded asset pack loads first
    progress(0.08);
    await assetsReady;
    progress(0.35);
  }
  try {
    await hero.load('oni-samurai.glb', (p) => progress(p * 0.94));
    progress(0.94);
  } catch (err) {
    console.error(err);
    label.textContent = 'Could not load the character';
  }
  try {
    await Promise.all([document.fonts.load('500 100px Archivo', 'ONIR®'), document.fonts.load('900 100px Archivo', 'ONIR')]);
    await document.fonts.ready;
    const wordmark = document.querySelector('.wordmark');
    hero.attachWordmark(new GLWordmark({
      wordmark,
      line: wordmark.querySelector('.wordmark__line'),
      chars: [...wordmarkChars],
    }));
    if (!document.body.classList.contains('no-webgl')) document.body.classList.add('gl-wordmark');
  } catch (err) {
    console.warn('The wordmark stays in the DOM.', err);
  }
  progress(1);
  if (label.textContent !== 'Could not load the character') label.textContent = 'The oni awakens';
  hero.start();
  actions.hidden = false;
  gsap.from(actions.children, { autoAlpha: 0, y: 10, duration: 0.7, stagger: 0.08, ease: 'power3.out' });
  actions.querySelector('[data-enter="sound"]').focus({ preventScroll: true });
}

let entering = false;
function enter(withSound) {
  if (entering) return;
  entering = true;
  if (withSound) soundtrack.play();
  document.body.classList.remove('is-loading');
  scrollTo(0, 0);
  lenis?.start();
  const tl = gsap.timeline({
    onComplete: () => {
      entered = true;
      const idle = window.requestIdleCallback ?? ((fn) => setTimeout(fn, 200));
      idle(() => services?.create().then(() => ScrollTrigger.refresh()));
    },
  });
  tl.to(loader, { clipPath: 'inset(0% 0% 100% 0%)', duration: reduceMotion ? 0.01 : 1.15, ease: 'expo.inOut' }, 0)
    .set(loader, { display: 'none' })
    .to(hero.state, { reveal: 1, duration: reduceMotion ? 0.01 : 2.8, ease: 'power2.inOut' }, 0.15)
    .to(wordmarkChars, { yPercent: 0, duration: 1.5, stagger: 0.055, ease: 'expo.out' }, 0.55)
    .to(statements, { autoAlpha: 1, duration: 1, stagger: 0.1, ease: 'power2.out' }, 1.1)
    .fromTo(topbarItems, { autoAlpha: 0, y: -10 }, { autoAlpha: 1, y: 0, duration: 0.8, stagger: 0.06, ease: 'power3.out' }, 1)
    .fromTo(hudItems, { autoAlpha: 0, y: 10 }, { autoAlpha: 1, y: 0, duration: 0.8, stagger: 0.06, ease: 'power3.out' }, 1.15);
}
for (const btn of document.querySelectorAll('[data-enter]')) {
  btn.addEventListener('click', () => enter(btn.dataset.enter === 'sound'));
}

boot();
