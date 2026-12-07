// Page sections below the hero: world manifesto, special services UI, arsenal, editions, footer and menu.
import { CATEGORIES, CONTRACTS, categoryLabel, fileName, pad, progressFor, titleOf } from './data.js';

const gsap = window.gsap;
const ScrollTrigger = window.ScrollTrigger;
const reduceMotionQuery = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ------------------------------------------------------------------ scramble text (decode effect) */
const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%&*+=<>/\\[]';
const scrambleFrames = new WeakMap();
export function scramble(el, text, { duration = 0.55, delay = 0 } = {}) {
  cancelAnimationFrame(scrambleFrames.get(el));
  if (reduceMotionQuery || !el.isConnected) { el.textContent = text; return; }
  const from = el.textContent;
  const len = Math.max(from.length, text.length);
  const start = performance.now() + delay * 1000;
  const step = (now) => {
    const t = (now - start) / (duration * 1000);
    let out = '';
    for (let i = 0; i < len; i++) {
      const settle = 0.35 + (i / len) * 0.65;
      const ch = text[i] ?? '';
      if (t >= settle) out += ch;
      else if (t >= settle - 0.45 && ch !== ' ') out += GLYPHS[(Math.random() * GLYPHS.length) | 0];
      else out += from[i] ?? '';
    }
    el.textContent = out;
    if (t < 1) scrambleFrames.set(el, requestAnimationFrame(step));
    else el.textContent = text;
  };
  scrambleFrames.set(el, requestAnimationFrame(step));
}

/* ------------------------------------------------------------------ 04 · the world */
export function initWorld({ reduceMotion, lenis, openContract }) {
  const el = document.querySelector('[data-manifesto]');
  if (!el) return;
  initLightbox({ reduceMotion, lenis, openContract });
  const units = [];
  for (const node of [...el.childNodes]) {
    if (node.nodeType !== Node.TEXT_NODE) { units.push(node); continue; }
    const frag = document.createDocumentFragment();
    for (const part of node.textContent.split(/(\s+)/)) {
      if (!part) continue;
      if (/^\s+$/.test(part)) { frag.append(' '); continue; }
      const w = document.createElement('span');
      w.className = 'w';
      w.textContent = part;
      frag.append(w);
      units.push(w);
    }
    node.replaceWith(frag);
  }
  const light = (n) => units.forEach((u, i) => u.classList.toggle('is-lit', i < n));
  if (reduceMotion) light(units.length);
  else {
    ScrollTrigger.create({
      trigger: el,
      start: 'top 80%',
      end: 'bottom 55%',
      onUpdate: (st) => light(Math.round(st.progress * units.length)),
    });
  }

  const counters = gsap.utils.toArray('.world__stats [data-count]');
  ScrollTrigger.create({
    trigger: '.world__stats',
    start: 'top 88%',
    once: true,
    onEnter: () => {
      if (reduceMotion) return;
      for (const c of counters) {
        const v = { n: 0 };
        gsap.to(v, { n: Number(c.dataset.count), duration: 1.6, ease: 'expo.out', onUpdate: () => { c.textContent = String(Math.round(v.n)); } });
      }
    },
  });
}

/* ------------------------------------------------------------------ 04 · image viewer: a picture grows out of the sentence */
function initLightbox({ reduceMotion, lenis, openContract }) {
  const box = document.querySelector('[data-lightbox]');
  const pics = [...document.querySelectorAll('[data-pic]')];
  if (!box || !pics.length) return;
  const q = (s) => box.querySelector(s);
  const frame = q('[data-lb-frame]');
  const img = q('[data-lb-img]');
  const backdrop = q('.lightbox__backdrop');
  const captionItems = [...q('[data-lb-caption]').children];
  const controls = [...q('.lightbox__controls').children];
  const closeBtn = q('.lightbox__close');
  const f = { n: q('[data-lb-n]'), cat: q('[data-lb-cat]'), title: q('[data-lb-title]'), text: q('[data-lb-text]') };
  q('[data-lb-total]').textContent = pad(pics.length - 1);

  const cardOf = (i) => Number(pics[i].dataset.pic);
  const loaded = new Set();
  // the small picture is already on screen; swap in the large one as soon as it arrives
  const srcFor = (i, apply) => {
    const full = `media/cards/${fileName(cardOf(i))}.webp`;
    if (loaded.has(full)) return full;
    const pre = new Image();
    pre.onload = () => { loaded.add(full); apply?.(full); };
    pre.src = full;
    return pics[i].querySelector('img').currentSrc || pics[i].querySelector('img').src;
  };
  const ratioOf = (i) => {
    const im = pics[i].querySelector('img');
    return im.naturalWidth ? im.naturalWidth / im.naturalHeight : 16 / 9;
  };
  const pillRect = (pic) => {
    const r = pic.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height, borderRadius: r.height / 2 };
  };
  const targetRect = (ratio) => {
    const small = innerWidth <= 900;
    const top = small ? 70 : 64;
    const bottom = small ? 250 : 190; // room for the caption
    const side = small ? 16 : Math.max(24, innerWidth * 0.06);
    const availW = innerWidth - side * 2;
    const availH = Math.max(160, innerHeight - top - bottom);
    const width = Math.min(availW, availH * ratio, 1600);
    const height = width / ratio;
    return { left: (innerWidth - width) / 2, top: top + (availH - height) / 2, width, height, borderRadius: small ? 14 : 22 };
  };

  let current = -1;
  let open = false;
  let busy = false;
  let tl = null;

  const fill = (i) => {
    const c = CONTRACTS[cardOf(i)];
    f.n.textContent = pad(i);
    f.cat.textContent = categoryLabel(c.category);
    scramble(f.title, titleOf(c), { duration: 0.6 });
    f.text.textContent = c.text;
  };

  function show(i) {
    tl?.kill();
    current = i;
    open = true;
    pics.forEach((p, k) => p.classList.toggle('is-open', k === i));
    box.hidden = false;
    document.body.classList.add('lightbox-open');
    lenis?.stop();
    img.src = srcFor(i, (full) => { if (current === i) img.src = full; });
    fill(i);
    const to = targetRect(ratioOf(i));
    gsap.set(frame, pillRect(pics[i]));
    tl = gsap.timeline();
    if (reduceMotion) {
      gsap.set(frame, to);
      gsap.set([backdrop, ...captionItems, ...controls], { autoAlpha: 1, y: 0, scale: 1 });
    } else {
      tl.fromTo(backdrop, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.6, ease: 'power2.out' }, 0)
        .to(frame, { ...to, duration: 1.1, ease: 'expo.inOut' }, 0)
        .fromTo(img, { scale: 1.35, xPercent: 0 }, { scale: 1, duration: 1.5, ease: 'expo.out' }, 0.1)
        .fromTo(captionItems, { autoAlpha: 0, y: 16 }, { autoAlpha: 1, y: 0, duration: 0.7, stagger: 0.06, ease: 'power3.out' }, 0.65)
        .fromTo(controls, { autoAlpha: 0, scale: 0.8 }, { autoAlpha: 1, scale: 1, duration: 0.5, stagger: 0.05, ease: 'back.out(2)' }, 0.75);
    }
    closeBtn.focus({ preventScroll: true });
  }

  function hide(after) {
    if (!open) return;
    open = false;
    busy = false;
    tl?.kill();
    frame.querySelectorAll('img:not([data-lb-img])').forEach((l) => l.remove());
    const pic = pics[current];
    const done = () => {
      box.hidden = true;
      pics.forEach((p) => p.classList.remove('is-open'));
      document.body.classList.remove('lightbox-open');
      lenis?.start();
      after?.();
    };
    if (reduceMotion) { done(); pic.focus({ preventScroll: true }); return; }
    tl = gsap.timeline({ onComplete: done });
    tl.to([...captionItems, ...controls], { autoAlpha: 0, y: 8, duration: 0.25, stagger: 0.02, ease: 'power2.in' }, 0)
      .to(frame, { ...pillRect(pic), duration: 0.9, ease: 'expo.inOut' }, 0.05)
      .to(img, { scale: 1.12, xPercent: 0, duration: 0.9, ease: 'expo.inOut' }, 0.05)
      .to(backdrop, { autoAlpha: 0, duration: 0.6, ease: 'power2.inOut' }, 0.35);
    pic.focus({ preventScroll: true });
  }

  function go(dir) {
    if (!open || busy) return;
    busy = true;
    const next = (current + dir + pics.length) % pics.length;
    current = next;
    pics.forEach((p, k) => p.classList.toggle('is-open', k === next));
    fill(next);
    const layer = img.cloneNode();
    layer.removeAttribute('data-lb-img');
    layer.src = srcFor(next, (full) => { if (current === next) { layer.src = full; img.src = full; } });
    frame.append(layer);
    const finish = () => {
      img.src = layer.src;
      gsap.set(img, { xPercent: 0, scale: 1 });
      layer.remove();
      busy = false;
    };
    if (reduceMotion) { gsap.set(frame, targetRect(ratioOf(next))); finish(); return; }
    gsap.to(frame, { ...targetRect(ratioOf(next)), duration: 0.9, ease: 'expo.inOut' });
    gsap.to(img, { xPercent: -dir * 14, scale: 1.05, duration: 0.9, ease: 'expo.inOut' });
    gsap.fromTo(layer,
      { clipPath: dir > 0 ? 'inset(0% 0% 0% 100%)' : 'inset(0% 100% 0% 0%)', scale: 1.2 },
      { clipPath: 'inset(0% 0% 0% 0%)', scale: 1, duration: 0.9, ease: 'expo.inOut', onComplete: finish });
    gsap.fromTo(captionItems, { autoAlpha: 0, y: 10 }, { autoAlpha: 1, y: 0, duration: 0.6, stagger: 0.05, ease: 'power3.out', delay: 0.25 });
  }

  pics.forEach((p, i) => p.addEventListener('click', () => show(i)));
  box.querySelectorAll('[data-lb-close]').forEach((b) => b.addEventListener('click', () => hide()));
  q('[data-lb-prev]').addEventListener('click', () => go(-1));
  q('[data-lb-next]').addEventListener('click', () => go(1));
  q('[data-lb-contract]').addEventListener('click', () => {
    const card = cardOf(current);
    hide(() => openContract?.(card));
  });
  addEventListener('keydown', (e) => {
    if (!open) return;
    if (e.key === 'Escape') hide();
    else if (e.key === 'ArrowRight') go(1);
    else if (e.key === 'ArrowLeft') go(-1);
    else if (e.key === 'Tab') {
      const items = [...box.querySelectorAll('button')];
      const i = items.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); items[items.length - 1].focus(); }
      else if (!e.shiftKey && i === items.length - 1) { e.preventDefault(); items[0].focus(); }
    }
  });
  addEventListener('resize', () => { if (open) gsap.set(frame, targetRect(ratioOf(current))); });
}

/* ------------------------------------------------------------------ 05 · special services (UI around the 3D spiral) */
export function initServices({ lenis, reduceMotion }) {
  const section = document.querySelector('#services');
  if (!section) return null;
  const $ = (s) => section.querySelector(s);
  const stage = $('[data-services-stage]');
  const canvas = $('[data-services-canvas]');
  const head = $('.services__head');
  const hint = $('[data-services-hint]');
  const d = {
    root: $('[data-detail]'),
    index: $('[data-d-index]'),
    cat: $('[data-d-cat]'),
    title: $('[data-d-title]'),
    client: $('[data-d-client]'),
    text: $('[data-d-text]'),
    reward: $('[data-d-reward]'),
    danger: $('[data-d-danger]'),
  };
  const mobile = matchMedia('(max-width: 760px)').matches;

  // accessible list (also the layout when WebGL is unavailable)
  $('[data-services-list]').innerHTML = CONTRACTS.map((c, i) => `
    <li class="svc">
      <img src="media/cards/sm/${fileName(i)}.webp" alt="" loading="lazy" decoding="async" />
      <div class="svc__body">
        <p class="svc__n">${pad(i)} · ${categoryLabel(c.category)}${c.coop ? ' · Co-op' : ''}</p>
        <h3>${titleOf(c)}</h3>
        <p>Client: ${c.client}</p>
        <p>${c.text}</p>
        <p>Reward: ${c.reward} · Danger ${c.danger}/5</p>
      </div>
    </li>`).join('');

  const finder = $('[data-finder-list]');
  finder.innerHTML = CATEGORIES.map((cat) => {
    const n = CONTRACTS.filter((c) => c.category === cat.id).length;
    return `<li><button type="button" data-cat="${cat.id}"><span class="arrow" aria-hidden="true">-&gt;</span>${cat.label}<i>${String(n).padStart(2, '0')}</i></button></li>`;
  }).join('');
  const catButtons = [...finder.querySelectorAll('button')];

  const rail = $('[data-rail]');
  rail.innerHTML = CONTRACTS.map((c, i) => `<li><button type="button" aria-label="${pad(i)} ${titleOf(c)}"></button></li>`).join('');
  const railButtons = [...rail.querySelectorAll('button')];

  if (matchMedia('(hover: none)').matches) hint.lastElementChild.textContent = 'Tap a card to clear the glass';
  d.danger.innerHTML = '<i></i>'.repeat(5);
  const pips = [...d.danger.children];
  d.root.classList.add('is-idle');

  let scene = null;
  let progress = 0;
  let current = -1;
  const trigger = ScrollTrigger.create({
    trigger: section,
    start: 'top top',
    end: 'bottom bottom',
    onUpdate: (st) => {
      progress = st.progress;
      scene?.setProgress(progress);
      hint.classList.toggle('is-hidden', progress > 0.09);
      head.classList.toggle('is-compact', progress > 0.09);
    },
  });

  function scrollToCard(i) {
    const y = trigger.start + (trigger.end - trigger.start) * progressFor(i);
    if (lenis) lenis.scrollTo(y, { duration: 1.6, easing: (t) => 1 - (1 - t) ** 4 });
    else window.scrollTo({ top: y, behavior: reduceMotion ? 'auto' : 'smooth' });
  }

  function showDetail(i) {
    current = i;
    d.root.classList.toggle('is-idle', i < 0);
    railButtons.forEach((b, k) => b.setAttribute('aria-current', String(k === i)));
    const cat = CONTRACTS[i]?.category;
    catButtons.forEach((b) => b.classList.toggle('is-active', b.dataset.cat === cat));
    if (i < 0) return;
    const c = CONTRACTS[i];
    scramble(d.index, pad(i), { duration: 0.35 });
    scramble(d.cat, (c.coop ? 'Co-op raid · ' : '') + categoryLabel(c.category), { duration: 0.4 });
    scramble(d.title, titleOf(c), { duration: 0.6 });
    scramble(d.client, c.client, { duration: 0.5, delay: 0.05 });
    d.reward.textContent = c.reward;
    pips.forEach((p, k) => p.classList.toggle('is-on', k < c.danger));
    d.danger.setAttribute('aria-label', `${c.danger} of 5`);
    gsap.killTweensOf(d.text);
    d.text.textContent = c.text;
    if (!reduceMotion) gsap.fromTo(d.text, { autoAlpha: 0, y: 5 }, { autoAlpha: 1, y: 0, duration: 0.55, ease: 'power2.out' });
  }

  for (const b of catButtons) {
    b.addEventListener('click', () => {
      const matches = CONTRACTS.map((c, i) => (c.category === b.dataset.cat ? i : -1)).filter((i) => i >= 0);
      scrollToCard(matches.find((i) => i > current) ?? matches[0]);
    });
  }
  railButtons.forEach((b, i) => b.addEventListener('click', () => scrollToCard(i)));

  // "Ask the ronin": a tiny weighted keyword search over the contracts
  const ask = $('[data-ask]');
  const askMsg = $('[data-ask-msg]');
  ask.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = ask.querySelector('input');
    const q = input.value.trim().toLowerCase();
    if (!q) return;
    const words = q.split(/\s+/).filter((w) => w.length > 1);
    let best = -1;
    let bestScore = 0;
    CONTRACTS.forEach((c, i) => {
      const fields = [[titleOf(c), 5], [categoryLabel(c.category), 4], [c.client, 3], [c.keywords, 2], [c.text, 1], [c.reward, 1]];
      let score = 0;
      for (const w of words) for (const [f, weight] of fields) if (f.toLowerCase().includes(w)) score += weight;
      if (score > bestScore) { bestScore = score; best = i; }
    });
    if (best < 0) { askMsg.textContent = `No contract mentions “${input.value.trim()}”.`; return; }
    askMsg.textContent = `-> ${pad(best)} ${titleOf(CONTRACTS[best])}`;
    scrollToCard(best);
  });

  async function create() {
    try {
      await Promise.all([
        document.fonts.load('300 100px Archivo', 'AŌō'),
        document.fonts.load('600 100px Archivo', 'AŌō'),
        document.fonts.load('700 100px Archivo', 'A'),
        document.fonts.load('500 100px Archivo', 'A'),
      ]).catch(() => {});
      const { ServicesScene } = await import('./services.js');
      scene = new ServicesScene(canvas, CONTRACTS, { mobile });
    } catch (err) {
      console.error(err);
      section.classList.add('services--fallback');
      ScrollTrigger.refresh();
      return null;
    }
    scene.setProgress(progress);
    scene.on('focus', showDetail);
    scene.on('select', (i) => { if (i !== current) scrollToCard(i); });
    for (const s of [scene.world, scene.cardScene, scene.fx]) await scene.renderer.compileAsync(s, scene.camera).catch(() => {});
    scene.start();
    new IntersectionObserver(([e]) => scene.setActive(e.isIntersecting), { threshold: 0 }).observe(stage);
    new IntersectionObserver(([e]) => { if (e.isIntersecting) scene.loadMedia(); }, { rootMargin: '150% 0px' }).observe(section);
    addEventListener('resize', () => scene.resize());
    const ndc = (e) => {
      const r = canvas.getBoundingClientRect();
      return [((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1];
    };
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      scene.setPointer(...ndc(e), true);
    });
    canvas.addEventListener('pointerleave', () => scene.setPointer(0, 0, false));
    // touch: tap the front card to clear its glass, tap another card to bring it to the front
    canvas.addEventListener('pointerup', (e) => {
      if (e.pointerType === 'mouse') return;
      const hit = scene.pick(...ndc(e));
      if (!hit) return scene.holdHover(-1);
      if (hit.index === current) scene.holdHover(scene.heldHover === hit.index ? -1 : hit.index);
      else scrollToCard(hit.index);
    });
    return scene;
  }

  return { create, scrollToCard, get scene() { return scene; } };
}

/* ------------------------------------------------------------------ 06 · arsenal */
const FEATURES = [
  {
    text: 'A hundred and twelve oni masks, each one a bargain with a demon. Bind one to your soul to rewrite your moveset, then pay its price in blood, sanity or years.',
    tags: ['112 masks', 'Soul-bound powers', 'A price for each'],
  },
  {
    text: 'Flow between four stances in the middle of a combo: Water to parry, Wind to dash, Fire to break a guard and Void to strike before the blade is even drawn.',
    tags: ['4 stances', 'Iaijutsu draws', 'No lock-on needed'],
  },
  {
    text: 'Let the curse fill your rage, then become the demon: crimson flame, hellfire combos and a hunger that does not care who is standing next to you.',
    tags: ['Rage system', 'Transformations', 'Risk for reward'],
  },
  {
    text: 'Kitsune, gashadokuro, jorōgumo and sixty more spirits from Japanese folklore, each with its own rules, its own weakness and its own grudge against you.',
    tags: ['64 yokai', 'Living bestiary', 'Boss rush'],
  },
  {
    text: 'Gather four ronin, descend into Yomi and break the gates of the underworld in drop-in co-op raids that change with every new moon.',
    tags: ['4-player co-op', 'Cross-play', 'Monthly raids'],
  },
];

export function initArsenal({ lenis, reduceMotion }) {
  const section = document.querySelector('#arsenal');
  if (!section) return;
  const buttons = [...section.querySelectorAll('[data-feature]')];
  const layers = [...section.querySelectorAll('.arsenal__layer')];
  const count = section.querySelector('[data-arsenal-count]');
  const text = section.querySelector('[data-arsenal-text]');
  const tags = section.querySelector('[data-arsenal-tags]');
  const total = FEATURES.length;
  let current = -1;
  let inView = false;

  const syncVideo = () => layers.forEach((l, i) => {
    if (l.tagName !== 'VIDEO') return;
    if (inView && i === current) l.play().catch(() => {});
    else l.pause();
  });

  function show(i, animate = true) {
    if (i === current) return;
    current = i;
    buttons.forEach((b, k) => b.setAttribute('aria-current', String(k === i)));
    count.textContent = `${String(i + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`;
    const layer = layers[i];
    layers.forEach((l, k) => { l.style.zIndex = k === i ? '1' : '0'; });
    gsap.killTweensOf(layer);
    if (animate && !reduceMotion) {
      // wipe the new picture up from the bottom
      gsap.fromTo(layer, { clipPath: 'inset(100% 0% 0% 0%)', scale: 1.14 }, {
        clipPath: 'inset(0% 0% 0% 0%)', scale: 1, duration: 1.15, ease: 'expo.inOut',
        onComplete: () => {
          if (current === i) layers.forEach((l, k) => { if (k !== i) gsap.set(l, { clipPath: 'inset(100% 0% 0% 0%)' }); });
        },
      });
    } else {
      layers.forEach((l, k) => gsap.set(l, { clipPath: k === i ? 'inset(0% 0% 0% 0%)' : 'inset(100% 0% 0% 0%)', scale: 1 }));
    }
    syncVideo();
    const f = FEATURES[i];
    text.textContent = f.text;
    tags.innerHTML = f.tags.map((t) => `<li>${t}</li>`).join('');
    if (animate && !reduceMotion) {
      gsap.fromTo(text, { autoAlpha: 0, y: 12 }, { autoAlpha: 1, y: 0, duration: 0.7, ease: 'power3.out', delay: 0.15 });
      gsap.fromTo(tags.children, { autoAlpha: 0, x: 8 }, { autoAlpha: 1, x: 0, duration: 0.5, stagger: 0.06, ease: 'power2.out', delay: 0.25 });
    }
  }

  const st = ScrollTrigger.create({
    trigger: section,
    start: 'top top',
    end: 'bottom bottom',
    onUpdate: (s) => show(Math.min(total - 1, Math.floor(s.progress * total))),
  });
  show(0, false);
  buttons.forEach((b, i) => b.addEventListener('click', () => {
    const y = st.start + (st.end - st.start) * ((i + 0.5) / total);
    if (lenis) lenis.scrollTo(y, { duration: 1.2 });
    else window.scrollTo({ top: y, behavior: reduceMotion ? 'auto' : 'smooth' });
  }));
  new IntersectionObserver(([e]) => { inView = e.isIntersecting; syncVideo(); }).observe(section.querySelector('[data-arsenal-frame]'));
}

/* ------------------------------------------------------------------ 07 · editions */
const RELEASE = Date.UTC(2027, 2, 3, 0, 0, 0);

export function initEditions({ reduceMotion, goTo }) {
  const section = document.querySelector('#editions');
  if (!section) return;
  const lines = [...section.querySelectorAll('.editions__line')].map((l) => {
    const inner = document.createElement('span');
    inner.textContent = l.textContent;
    l.replaceChildren(inner);
    return inner;
  });
  if (!reduceMotion) {
    gsap.set(lines, { yPercent: 110 });
    gsap.set('.edition', { autoAlpha: 0, y: 40 });
    ScrollTrigger.create({
      trigger: '.editions__head', start: 'top 82%', once: true,
      onEnter: () => gsap.to(lines, { yPercent: 0, duration: 1.4, stagger: 0.08, ease: 'expo.out' }),
    });
    ScrollTrigger.create({
      trigger: '.editions__grid', start: 'top 85%', once: true,
      onEnter: () => gsap.to('.edition', { autoAlpha: 1, y: 0, duration: 1.1, stagger: 0.1, ease: 'expo.out' }),
    });
  }

  const cd = Object.fromEntries([...section.querySelectorAll('[data-cd]')].map((e) => [e.dataset.cd, e]));
  const two = (n, w = 2) => String(n).padStart(w, '0');
  const tick = () => {
    const s = Math.floor(Math.max(0, RELEASE - Date.now()) / 1000);
    cd.d.textContent = two(Math.floor(s / 86400), 3);
    cd.h.textContent = two(Math.floor((s % 86400) / 3600));
    cd.m.textContent = two(Math.floor((s % 3600) / 60));
    cd.s.textContent = two(s % 60);
  };
  tick();
  setInterval(tick, 1000);

  for (const cta of section.querySelectorAll('[data-preorder]')) {
    cta.addEventListener('click', (e) => {
      e.preventDefault();
      const edition = cta.closest('.edition')?.querySelector('h3')?.textContent ?? '';
      goTo('#footer', () => {
        const msg = document.querySelector('[data-newsletter-msg]');
        msg.classList.remove('is-error');
        msg.textContent = `Pre-orders open with the next trailer. Swear the oath to get the ${edition} link first.`;
        document.querySelector('#nl-email')?.focus({ preventScroll: true });
      });
    });
  }
}

/* ------------------------------------------------------------------ 08 · footer */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function initFooter({ reduceMotion, goTo }) {
  const form = document.querySelector('[data-newsletter]');
  const msg = document.querySelector('[data-newsletter-msg]');
  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = form.querySelector('input[type="email"]');
    if (!EMAIL.test(input.value.trim())) {
      msg.classList.add('is-error');
      msg.textContent = 'That address will not reach a ronin. Check it and try again.';
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      return;
    }
    input.removeAttribute('aria-invalid');
    msg.classList.remove('is-error');
    msg.textContent = 'Oath sworn. Watch your inbox, ronin.';
    form.reset();
  });

  const letters = gsap.utils.toArray('[data-footer-mark] .footer__mark-line > span');
  if (!reduceMotion && letters.length) {
    gsap.set(letters, { yPercent: 110 });
    ScrollTrigger.create({
      trigger: '[data-footer-mark]', start: 'top 92%', once: true,
      onEnter: () => gsap.to(letters, { yPercent: 0, duration: 1.5, stagger: 0.055, ease: 'expo.out' }),
    });
  }
  document.querySelector('[data-to-top]')?.addEventListener('click', () => goTo(0));
}

/* ------------------------------------------------------------------ menu */
const ICON_OPEN = 'M3 4.5h6M3 7.5h6';
const ICON_CLOSE = 'M3.5 3.5l5 5M8.5 3.5l-5 5';

export function initMenu({ lenis, reduceMotion }) {
  const menu = document.querySelector('[data-menu]');
  const toggle = document.querySelector('[data-menu-toggle]');
  if (!menu || !toggle) return;
  const q = (sel) => menu.querySelector(sel);
  const qa = (sel) => [...menu.querySelectorAll(sel)];
  const icon = toggle.querySelector('path');
  const links = qa('[data-menu-link]');
  const names = qa('.menu__name');
  const nums = qa('.menu__n, .menu__here');
  const curtain = qa('.menu__curtain i');
  const shots = qa('.menu__shot');
  const frame = q('[data-menu-frame]');
  const desc = q('[data-menu-desc]');
  const frameN = q('[data-menu-n]');
  const kanji = q('.menu__kanji');
  const kicker = q('.menu__kicker');
  const footItems = [...q('.menu__foot').children];
  const days = q('[data-menu-days]');
  let open = false;
  let tl = null;
  let shown = -1;
  let z = 1;

  // which section is in the middle of the screen right now
  const here = () => {
    const mid = innerHeight * 0.5;
    let idx = 0;
    links.forEach((l, k) => {
      const el = document.querySelector(l.getAttribute('href'));
      if (el && el.getBoundingClientRect().top <= mid) idx = k;
    });
    return idx;
  };

  // the preview frame: each section's picture wipes up over the last one
  function preview(i) {
    if (i === shown) return;
    shown = i;
    links.forEach((l, k) => l.classList.toggle('is-hover', k === i));
    const shot = shots[i];
    shot.style.zIndex = String(++z);
    gsap.killTweensOf(shot);
    if (reduceMotion) gsap.set(shot, { clipPath: 'inset(0% 0% 0% 0%)', scale: 1 });
    else gsap.fromTo(shot, { clipPath: 'inset(100% 0% 0% 0%)', scale: 1.2 }, { clipPath: 'inset(0% 0% 0% 0%)', scale: 1, duration: 1, ease: 'expo.out' });
    frameN.textContent = links[i].querySelector('.menu__n').textContent;
    desc.textContent = links[i].dataset.desc;
    if (!reduceMotion) gsap.fromTo(desc, { autoAlpha: 0, y: 6 }, { autoAlpha: 1, y: 0, duration: 0.5, ease: 'power2.out' });
  }

  function set(next, { restoreFocus = true, target = null } = {}) {
    if (next === open) return;
    open = next;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    icon.setAttribute('d', open ? ICON_CLOSE : ICON_OPEN);
    document.body.classList.toggle('menu-open', open);
    tl?.kill();

    if (open) {
      const current = here();
      links.forEach((l, k) => (k === current ? l.setAttribute('aria-current', 'page') : l.removeAttribute('aria-current')));
      days.textContent = String(Math.max(0, Math.ceil((RELEASE - Date.now()) / 86400000))).padStart(3, '0');
      menu.hidden = false;
      lenis?.stop();
      shown = -1;
      gsap.set(shots, { clipPath: 'inset(100% 0% 0% 0%)' });
      gsap.set([frame, desc], { autoAlpha: 1 });
      tl = gsap.timeline();
      tl.fromTo(curtain, { scaleY: 0, transformOrigin: '50% 0%' }, { scaleY: 1, duration: 0.8, stagger: 0.06, ease: 'expo.inOut' }, 0)
        .fromTo(kanji, { autoAlpha: 0, yPercent: 10, rotate: -6 }, { autoAlpha: 1, yPercent: 0, rotate: 0, duration: 1.8, ease: 'expo.out' }, 0.35)
        .fromTo(kicker, { autoAlpha: 0, y: 8 }, { autoAlpha: 1, y: 0, duration: 0.6, ease: 'power3.out' }, 0.45)
        .fromTo(names, { yPercent: 110 }, { yPercent: 0, duration: 1, stagger: 0.06, ease: 'expo.out' }, 0.45)
        .fromTo(nums, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.5, stagger: 0.04 }, 0.65)
        .fromTo(frame, { clipPath: 'inset(0% 0% 100% 0%)' }, { clipPath: 'inset(0% 0% 0% 0%)', duration: 1.1, ease: 'expo.inOut' }, 0.4)
        .add(() => preview(current), 0.6)
        .fromTo(footItems, { autoAlpha: 0, y: 10 }, { autoAlpha: 1, y: 0, duration: 0.6, stagger: 0.06, ease: 'power3.out' }, 0.75);
      if (reduceMotion) tl.progress(1);
      links[current].focus({ preventScroll: true });
      return;
    }

    // closing: the words drop out, then the curtain lifts. A chosen section is jumped to while the
    // curtain still covers the page, so it is simply there when the curtain rises.
    lenis?.start();
    const jump = () => {
      if (target == null) return;
      const el = target === '#hero' ? null : document.querySelector(target);
      const y = el ? el.getBoundingClientRect().top + scrollY : 0;
      if (lenis) lenis.scrollTo(y, { immediate: true, force: true });
      else window.scrollTo(0, y);
      ScrollTrigger.update();
    };
    tl = gsap.timeline({ onComplete: () => { menu.hidden = true; } });
    tl.to(names, { yPercent: -110, duration: 0.45, stagger: 0.03, ease: 'power3.in' }, 0)
      .to([kanji, frame, desc, kicker, ...nums, ...footItems], { autoAlpha: 0, duration: 0.3, ease: 'power2.in' }, 0)
      .add(jump, 0.4)
      .to(curtain, { scaleY: 0, transformOrigin: '50% 100%', duration: 0.75, stagger: 0.05, ease: 'expo.inOut' }, 0.4);
    if (reduceMotion) tl.progress(1);
    if (restoreFocus) toggle.focus({ preventScroll: true });
  }

  toggle.addEventListener('click', () => set(!open));
  addEventListener('keydown', (e) => {
    if (!open) return;
    if (e.key === 'Escape') set(false);
    if (e.key === 'Tab') {
      // keep focus inside the menu
      const items = [toggle, ...menu.querySelectorAll('a, button')];
      const i = items.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); items[items.length - 1].focus(); }
      else if (!e.shiftKey && i === items.length - 1) { e.preventDefault(); items[0].focus(); }
    }
  });
  links.forEach((link, i) => {
    link.addEventListener('pointerenter', () => preview(i));
    link.addEventListener('focus', () => preview(i));
    link.addEventListener('click', (e) => {
      e.preventDefault();
      set(false, { restoreFocus: false, target: link.getAttribute('href') });
    });
  });
  for (const a of menu.querySelectorAll('.menu__social a')) a.addEventListener('click', (e) => e.preventDefault());
}
