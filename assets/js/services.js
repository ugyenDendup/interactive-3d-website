// Special services: fourteen thick glass contract cards spiral down a giant cursed katana.
// Scrolling turns the spiral (cards orbit the blade and descend in perspective); hovering a card
// melts its painterly frost from the point the cursor entered and glitches its title into place.
import { assetURL } from './assets.js';
import {
  ACESFilmicToneMapping, AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, CanvasTexture,
  CatmullRomCurve3, Color, Curve, DataTexture, DirectionalLight, DoubleSide, Euler, ExtrudeGeometry,
  Float32BufferAttribute, Group, HalfFloatType, HemisphereLight, ImageBitmapLoader, InstancedMesh, LinearFilter,
  LinearMipmapLinearFilter, MathUtils, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Path,
  PerspectiveCamera, PlaneGeometry, PMREMGenerator, Points, Quaternion, Raycaster, RedFormat, SRGBColorSpace,
  Scene, ShaderMaterial, Shape, SphereGeometry, Texture, TextureLoader, TorusGeometry, TubeGeometry,
  UnsignedByteType, Vector2, Vector3, VideoTexture, WebGLRenderTarget, WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { GrainShader, LensShader, isLowPower } from './post.js';
import { CATEGORIES, FOCUS_RANGE, SPIRAL, fileName, focusFor, progressFor } from './data.js';

const { clamp, lerp, degToRad } = MathUtils;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/* ================================================================== the katana */
const BLADE = { bladeTop: 2.6, tip: -9.2, width: 0.5, thickness: 0.1, sori: 0.12 };

let seedA = 7;
const randA = () => ((seedA = (seedA * 16807) % 2147483647) - 1) / 2147483646;

/** Curved blade (sori), tapering to a kissaki, with a sharp edge, flat, ridge line (shinogi) and spine. */
function bladeGeometry({ bladeTop, tip, width, thickness, sori }, steps = 320) {
  const length = bladeTop - tip;
  const kissaki = 0.9;
  const section = (t) => {
    const k = Math.max(0, (t - kissaki) / (1 - kissaki));
    const w = width * (1 - 0.24 * Math.min(t / kissaki, 1));
    const half = (thickness / 2) * (1 - 0.35 * t) * (1 - k * k);
    const taper = Math.sqrt(Math.max(0, 1 - k * k));
    const back = -width / 2 + sori * 4 * t * (1 - t);
    return { y: bladeTop - t * length, x: (e) => back + e * w * taper, half };
  };
  // [columns, (section, column, columns) => [x, half-thickness, uv.x]]
  const strips = [
    [7, (s, j, n) => { const r = j / (n - 1); return [s.x(1 - 0.7 * r), s.half * (1 - (1 - r) ** 2.4), r]; }],
    [2, (s, j) => (j === 0 ? [s.x(0.3), s.half, 1] : [s.x(0.045), s.half * 0.6, 1.8])],
    [2, (s, j) => (j === 0 ? [s.x(0.045), s.half * 0.6, 1.8] : [s.x(0), 0, 2])],
  ];
  const parts = [];
  for (const side of [1, -1]) {
    for (const [cols, fn] of strips) {
      const pos = [];
      const uv = [];
      const idx = [];
      for (let i = 0; i <= steps; i++) {
        const s = i / steps;
        const sec = section(s);
        for (let j = 0; j < cols; j++) {
          const [x, z, u] = fn(sec, j, cols);
          pos.push(x, sec.y, z * side);
          uv.push(u, s);
        }
      }
      for (let i = 0; i < steps; i++) {
        for (let j = 0; j < cols - 1; j++) {
          const a = i * cols + j;
          const b = a + 1;
          const c = a + cols;
          const d = c + 1;
          if (side > 0) idx.push(a, b, d, a, d, c);
          else idx.push(a, d, b, a, c, d);
        }
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      parts.push(g);
    }
  }
  return mergeGeometries(parts);
}

/** Polished steel with a wavy hamon (temper line) and a crimson glow pulsing down it. */
function bladeMaterial() {
  const mat = new MeshStandardMaterial({ color: 0xb8bcc4, metalness: 1, roughness: 0.2, envMapIntensity: 1.25 });
  const uniforms = { uTime: { value: 0 }, uGlow: { value: 1 }, uGlowColor: { value: new Color(1, 0.16, 0.05) } };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vBlade;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvBlade = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying vec2 vBlade;
        uniform float uTime;
        uniform float uGlow;
        uniform vec3 uGlowColor;
        float bh(float n) { return fract(sin(n * 91.345) * 47453.21); }
        float bnoise(float x) { float i = floor(x), f = fract(x); return mix(bh(i), bh(i + 1.0), f * f * (3.0 - 2.0 * f)); }
        float hamonLine(float s) {
          // gunome (rounded waves) + notare (slow undulation) + irregular ashi spikes
          float L = s * 90.0;
          float g = pow(abs(sin(L)), 0.6) * (0.55 + 0.45 * bnoise(L * 0.37));
          float n = bnoise(s * 9.0);
          return 0.36 + 0.13 * g + 0.08 * n;
        }
      `)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        float e = vBlade.x;
        float s = vBlade.y;
        float line = hamonLine(s);
        float hamon = 1.0 - smoothstep(line - 0.035, line + 0.035, e);
        float nie = step(0.82, bh(floor(e * 120.0) + floor(s * 3000.0) * 13.0)) * smoothstep(0.12, 0.0, abs(e - line));
        diffuseColor.rgb = mix(diffuseColor.rgb * 0.46, vec3(0.74, 0.75, 0.78), hamon * 0.9) + nie * 0.3;
        float hada = bnoise(e * 14.0 + s * 900.0) * bnoise(s * 260.0 - e * 3.0);
      `)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `#include <roughnessmap_fragment>
        roughnessFactor = mix(0.08 + hada * 0.07, 0.4, hamon * smoothstep(1.0, 0.95, e));
      `)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
        // the demon in the steel: a crimson glow riding the temper line, pulsing down the blade
        float glowLine = exp(-pow((e - line) / 0.028, 2.0)) * step(e, 1.0);
        float pulse = 0.55 + 0.45 * sin(s * 26.0 - uTime * 1.6);
        float tipFade = smoothstep(1.0, 0.93, s);
        totalEmissiveRadiance += uGlowColor * glowLine * pulse * uGlow * 1.6 * tipFade;
        totalEmissiveRadiance += vec3(1.0, 0.55, 0.4) * smoothstep(0.02, 0.0, e) * 0.35 * uGlow;
      `);
  };
  mat.customProgramCacheKey = () => 'oni-blade';
  return { material: mat, uniforms };
}

const metal = (color, roughness, metalness = 1) => new MeshStandardMaterial({ color, roughness, metalness });

function extrude(shape, depth, y, bevel = 0.01) {
  const g = new ExtrudeGeometry(shape, {
    depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 48,
  });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  return g;
}

const ellipseShape = (rx, rz, n = 72) => {
  const s = new Shape();
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rx, Math.sin(a) * rz);
  }
  return s;
};

const bladeSlot = (w, h) => {
  const p = new Path();
  p.moveTo(-w / 2, 0);
  p.quadraticCurveTo(0, h * 1.6, w / 2, 0);
  p.quadraticCurveTo(0, -h * 1.6, -w / 2, 0);
  return p;
};

/** Tsuba (hand guard): a squircle plate with the blade slot, two hitsu-ana and four crescent cut-outs. */
function tsubaShape() {
  const s = new Shape();
  const power = 2.7;
  for (let i = 0; i <= 160; i++) {
    const a = (i / 160) * Math.PI * 2;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    const x = Math.sign(c) * Math.abs(c) ** (2 / power) * 0.8;
    const z = Math.sign(sn) * Math.abs(sn) ** (2 / power) * 0.72;
    const notch = 1 - 0.035 * Math.abs(Math.sin(2 * a)) ** 8;
    s[i ? 'lineTo' : 'moveTo'](x * notch, z * notch);
  }
  s.holes.push(bladeSlot(0.54, 0.075));
  for (const side of [-1, 1]) {
    const h = new Path();
    h.absarc(0, side * 0.38, 0.1, 0, Math.PI * 2, false);
    s.holes.push(h);
  }
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const cx = Math.cos(a) * 0.53;
    const cz = Math.sin(a) * 0.47;
    const r = 0.13;
    const h = new Path();
    const back = a + Math.PI;
    h.absarc(cx, cz, r, back + 0.35 * Math.PI, back - 0.35 * Math.PI + Math.PI * 2, false);
    h.absarc(cx + Math.cos(a) * 0.07, cz + Math.sin(a) * 0.07, r * 0.86, back - 0.29 * Math.PI + Math.PI * 2, back + 0.29 * Math.PI, true);
    s.holes.push(h);
  }
  return s;
}

function tsubaRim(y, rx = 0.8, rz = 0.72, power = 2.7) {
  const pts = [];
  for (let i = 0; i < 160; i++) {
    const a = (i / 160) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const notch = 1 - 0.035 * Math.abs(Math.sin(2 * a)) ** 8;
    pts.push(new Vector3(Math.sign(c) * Math.abs(c) ** (2 / power) * rx * notch, y, Math.sign(s) * Math.abs(s) ** (2 / power) * rz * notch));
  }
  return new TubeGeometry(new CatmullRomCurve3(pts, true), 240, 0.016, 8, true);
}

/** An elliptical tube from y0 to y1 with a radius profile (for the collar, handle and pommel). */
function ellipticTube(rx, rz, y0, y1, profile = () => 1, rows = 72, cols = 56) {
  const pos = [];
  const uv = [];
  const idx = [];
  for (let i = 0; i <= rows; i++) {
    const v = i / rows;
    const k = profile(v);
    for (let j = 0; j <= cols; j++) {
      const u = j / cols;
      const a = u * Math.PI * 2;
      pos.push(Math.cos(a) * rx * k, y0 + (y1 - y0) * v, Math.sin(a) * rz * k);
      uv.push(u, v);
    }
  }
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const a = i * (cols + 1) + j;
      const b = a + 1;
      const c = a + cols + 1;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Tsuka-ito: crimson silk wrapped in diamonds over pale ray skin. */
function handleMaterial() {
  const mat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWrap;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvWrap = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWrap;\nfloat wrapMask;')
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        float a = vWrap.x * 2.0;          // two crossings around the circumference
        float l = vWrap.y * 11.0;         // eleven wraps along the length
        float d1 = abs(fract(l + a) - 0.5);
        float d2 = abs(fract(l - a) - 0.5);
        float band = smoothstep(0.31, 0.34, min(d1, d2));
        float ridge = smoothstep(0.0, 0.31, min(d1, d2));
        wrapMask = 1.0 - band;
        vec3 silk = vec3(0.2, 0.016, 0.022) * (0.55 + 0.45 * ridge);
        float grain = fract(sin(dot(floor(vWrap * vec2(260.0, 900.0)), vec2(12.9898, 78.233))) * 43758.5453);
        vec3 same = vec3(0.78, 0.74, 0.66) * (0.85 + 0.15 * grain);
        diffuseColor.rgb = mix(same, silk, wrapMask);
      `)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.45, 0.72, wrapMask);');
  };
  mat.customProgramCacheKey = () => 'oni-handle';
  return mat;
}

class SpiralCurve extends Curve {
  constructor({ y0, y1, turns, radius, phase }) {
    super();
    Object.assign(this, { y0, y1, turns, radius, phase });
  }
  getPoint(t, out = new Vector3()) {
    const a = this.phase + t * this.turns * Math.PI * 2;
    const r = this.radius * (1 + 0.12 * Math.sin(t * this.turns * Math.PI * 2 * 2 + this.phase));
    return out.set(Math.cos(a) * r, this.y0 + (this.y1 - this.y0) * t, Math.sin(a) * r);
  }
}

/** An iron chain spiralling down the blade. Returns some link positions to hang talismans from. */
function addChain(group, opts) {
  const curve = new SpiralCurve(opts);
  const count = Math.floor(curve.getLength() / (opts.linkLen ?? 0.18));
  const link = new TorusGeometry(0.07, 0.019, 8, 18);
  link.scale(1, 1.55, 1);
  const mesh = new InstancedMesh(link, metal(0x2a2826, 0.38, 1), count);
  const frames = curve.computeFrenetFrames(count, false);
  const m = new Matrix4();
  const x = new Vector3();
  const z = new Vector3();
  const anchors = [];
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const p = curve.getPointAt(t);
    const tangent = frames.tangents[i];
    x.copy(i % 2 ? frames.normals[i] : frames.binormals[i]); // alternate link orientation
    z.crossVectors(x, tangent);
    m.makeBasis(x, tangent, z).setPosition(p);
    mesh.setMatrixAt(i, m);
    if (i % 5 === 2) anchors.push(p.clone());
  }
  group.add(mesh);
  return anchors;
}

/** Four ofuda (paper talismans) painted into one atlas. */
function talismanTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 448;
  const g = c.getContext('2d');
  for (let i = 0; i < 4; i++) {
    const x = i * 128;
    const grad = g.createLinearGradient(0, 0, 0, 448);
    grad.addColorStop(0, '#d9ccb0');
    grad.addColorStop(1, '#b9a581');
    g.fillStyle = grad;
    g.fillRect(x + 4, 0, 120, 448);
    g.strokeStyle = 'rgba(120, 20, 18, 0.9)';
    g.lineWidth = 3;
    g.strokeRect(x + 12, 10, 104, 428);
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(25, 14, 12, 0.92)';
    let y = 46;
    while (y < 330) {
      const k = Math.floor(randA() * 4);
      g.lineWidth = 6 + randA() * 5;
      g.beginPath();
      if (k === 0) { g.moveTo(x + 34, y); g.lineTo(x + 94, y + 4); }
      else if (k === 1) { g.moveTo(x + 64, y - 6); g.lineTo(x + 62, y + 34); }
      else if (k === 2) g.arc(x + 64, y + 14, 16, 0.4, Math.PI * 1.8);
      else { g.moveTo(x + 40, y + 30); g.lineTo(x + 64, y); g.lineTo(x + 88, y + 30); }
      g.stroke();
      y += 22 + randA() * 18;
    }
    g.fillStyle = 'rgba(180, 24, 20, 0.92)';
    g.fillRect(x + 40, 352, 48, 48);
    g.strokeStyle = 'rgba(230, 200, 170, 0.7)';
    g.lineWidth = 3;
    g.strokeRect(x + 46, 358, 36, 36);
    g.beginPath();
    g.moveTo(x + 64, 362); g.lineTo(x + 64, 390);
    g.moveTo(x + 52, 376); g.lineTo(x + 76, 376);
    g.stroke();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function addTalismans(group, anchors) {
  const H = 0.56;
  const geo = new PlaneGeometry(0.15, H, 1, 10);
  geo.translate(0, -H / 2, 0);
  const uniforms = { uTime: { value: 0 } };
  const mat = new MeshStandardMaterial({ map: talismanTexture(), side: DoubleSide, roughness: 0.85, metalness: 0, emissive: 0x2a0503 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv.x = (vMapUv.x + float(gl_InstanceID % 4)) * 0.25;')
      .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        float hang = pow(-position.y / ${H.toFixed(3)}, 1.6);
        float ph = float(gl_InstanceID) * 1.93;
        transformed.z += sin(uTime * 1.4 + ph) * 0.05 * hang + sin(uTime * 3.1 + ph * 2.0) * 0.012 * hang;
        transformed.x += sin(uTime * 0.9 + ph * 0.7) * 0.025 * hang;
      `);
  };
  mat.customProgramCacheKey = () => 'oni-talisman';
  const mesh = new InstancedMesh(geo, mat, anchors.length);
  const m = new Matrix4();
  const q = new Quaternion();
  const e = new Euler();
  const one = new Vector3(1, 1, 1);
  anchors.forEach((p, i) => {
    const facing = Math.atan2(p.x, p.z);
    e.set((randA() - 0.5) * 0.25, facing + (randA() - 0.5) * 0.6, (randA() - 0.5) * 0.2);
    q.setFromEuler(e);
    m.compose(p.clone().multiplyScalar(1.04), q, one);
    mesh.setMatrixAt(i, m);
  });
  group.add(mesh);
  return uniforms;
}

function createKatana() {
  const group = new Group();
  const B = BLADE;
  const blade = bladeMaterial();
  group.add(new Mesh(bladeGeometry(B), blade.material));

  const gold = metal(0xc9973f, 0.3);
  const iron = metal(0x24201d, 0.55, 0.85);
  const black = metal(0x161412, 0.42, 0.9);

  // habaki (blade collar)
  const habaki = new Shape();
  habaki.moveTo(-0.29, 0);
  habaki.quadraticCurveTo(-0.27, 0.085, 0, 0.085);
  habaki.quadraticCurveTo(0.24, 0.07, 0.3, 0);
  habaki.quadraticCurveTo(0.24, -0.07, 0, -0.085);
  habaki.quadraticCurveTo(-0.27, -0.085, -0.29, 0);
  group.add(new Mesh(extrude(habaki, 0.4, B.bladeTop - 0.42, 0.012), metal(0xb7843e, 0.26)));

  // seppa washers, tsuba and its rims
  const seppa = ellipseShape(0.36, 0.17);
  seppa.holes.push(bladeSlot(0.54, 0.075));
  group.add(new Mesh(extrude(seppa, 0.03, B.bladeTop - 0.02, 0.004), gold));
  group.add(new Mesh(extrude(tsubaShape(), 0.07, B.bladeTop + 0.03, 0.012), iron));
  group.add(new Mesh(tsubaRim(B.bladeTop + 0.03), gold));
  group.add(new Mesh(tsubaRim(B.bladeTop + 0.11), gold));
  group.add(new Mesh(extrude(seppa, 0.03, B.bladeTop + 0.14, 0.004), gold));

  // fuchi (collar), wrapped handle, menuki ornaments, kashira (pommel)
  const fuchi = B.bladeTop + 0.18;
  group.add(new Mesh(ellipticTube(0.235, 0.165, fuchi, fuchi + 0.16), black));
  group.add(new Mesh(ellipticTube(0.24, 0.17, fuchi, fuchi + 0.025), gold));
  const h0 = fuchi + 0.16;
  const h1 = h0 + 3.3;
  group.add(new Mesh(ellipticTube(0.215, 0.15, h0, h1, (v) => 1 - 0.05 * Math.sin(Math.PI * v), 96, 64), handleMaterial()));
  for (const side of [-1, 1]) {
    const menuki = new Mesh(new SphereGeometry(1, 20, 12), gold);
    menuki.scale.set(0.09, 0.22, 0.035);
    menuki.position.set(side * 0.02, h0 + 1.1 + (side > 0 ? 0 : 0.7), side * 0.15);
    group.add(menuki);
  }
  const kashira = new Mesh(new SphereGeometry(1, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2), black);
  kashira.scale.set(0.225, 0.14, 0.158);
  kashira.position.y = h1;
  group.add(kashira);
  group.add(new Mesh(ellipticTube(0.228, 0.161, h1 - 0.03, h1 + 0.02), gold));

  // two chains wind down the blade, with paper talismans hanging from them
  const anchors = [
    ...addChain(group, { y0: B.bladeTop - 0.55, y1: -6.6, turns: 2.25, radius: 0.37, phase: 0 }),
    ...addChain(group, { y0: B.bladeTop - 1.4, y1: -7.4, turns: 1.85, radius: 0.4, phase: Math.PI }),
  ].filter((_, i) => i % 2 === 0);
  const talismans = addTalismans(group, anchors);

  return {
    group,
    update(t) { blade.uniforms.uTime.value = t; talismans.uTime.value = t; },
    setGlow(v) { blade.uniforms.uGlow.value = v; },
  };
}

/* ================================================================== atmosphere */
let seedB = 11;
const randB = () => ((seedB = (seedB * 16807) % 2147483647) - 1) / 2147483646;
const range = (a, b) => a + (b - a) * randB();

function servicesBackdrop() {
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const mat = new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uRes: { value: new Vector2(1, 1) },
      uTime: { value: 0 },
      uScroll: { value: 0 },
      uBase: { value: new Color(0.0235, 0.0226, 0.0214) },
      uGlow: { value: new Color(0.2, 0.03, 0.018) },
    },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec2 uRes;
      uniform float uTime;
      uniform float uScroll;
      uniform vec3 uBase;
      uniform vec3 uGlow;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
      }
      void main() {
        vec2 uv = gl_FragCoord.xy / uRes;
        float aspect = uRes.x / uRes.y;
        vec2 p = (uv - 0.5) * vec2(aspect, 1.0);
        // a crimson column of light behind the blade, breathing slowly
        float n = noise(vec2(p.x * 3.0, p.y * 1.4 + uScroll * 0.35 - uTime * 0.04));
        float column = exp(-p.x * p.x * 7.0) * (0.55 + 0.45 * n);
        float violet = exp(-dot(p - vec2(-0.75, 0.42), p - vec2(-0.75, 0.42)) * 1.6);
        float ember = exp(-dot(p - vec2(0.8, -0.45), p - vec2(0.8, -0.45)) * 1.8);
        float vig = smoothstep(1.3, 0.1, length(p * vec2(0.75, 1.0)));
        vec3 col = uBase * (0.62 + 0.42 * vig);
        col += uGlow * column * 0.12;
        col += vec3(0.02, 0.008, 0.034) * violet * (0.6 + 0.4 * n);
        col += vec3(0.034, 0.014, 0.005) * ember;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  return mesh;
}

/** "SPECIAL SERVICES" set in 3D behind the blade, lit from below. */
function headlinePlane(text, { width = 9.6, color = '#3a332d' } = {}) {
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d');
  const font = "500 240px Archivo, 'Helvetica Neue', Arial, sans-serif";
  const setFont = () => {
    g.font = font;
    if ('fontStretch' in g) g.fontStretch = 'semi-expanded';
    if ('letterSpacing' in g) g.letterSpacing = `${-0.045 * 240}px`;
  };
  setFont();
  const m = g.measureText(text);
  canvas.width = Math.ceil(m.width + 72);
  canvas.height = 252;
  setFont();
  g.textBaseline = 'middle';
  g.fillStyle = '#fff';
  g.fillText(text, 36, canvas.height * 0.54);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = '';
  tex.anisotropy = 4;
  const h = (width * canvas.height) / canvas.width;
  const mat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { tText: { value: tex }, uColor: { value: new Color(color) }, uOpacity: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D tText;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        float a = texture2D(tText, vUv).a;
        vec3 col = uColor * (0.75 + 0.5 * (1.0 - vUv.y));
        gl_FragColor = vec4(col, a * uOpacity);
      }
    `,
  });
  const mesh = new Mesh(new PlaneGeometry(width, h), mat);
  mesh.renderOrder = -900;
  return mesh;
}

// spider lily palettes (red, red, ghost white, violet)
const LILY_PALETTES = [
  { petal: [0.95, 0.035, 0.05], tip: [1, 0.16, 0.12], stamen: [1, 0.12, 0.18], anther: [1, 0.55, 0.3] },
  { petal: [0.95, 0.035, 0.05], tip: [1, 0.16, 0.12], stamen: [1, 0.12, 0.18], anther: [1, 0.55, 0.3] },
  { petal: [0.85, 0.82, 0.9], tip: [1, 0.95, 1], stamen: [1, 0.85, 0.9], anther: [1, 0.75, 0.5] },
  { petal: [0.55, 0.06, 0.85], tip: [0.9, 0.25, 1], stamen: [0.9, 0.2, 0.9], anther: [1, 0.5, 0.8] },
];

function basis(dir) {
  const a = dir.clone().normalize();
  const ref = Math.abs(a.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
  const u = new Vector3().crossVectors(a, ref).normalize();
  return { a, u, v: new Vector3().crossVectors(a, u).normalize() };
}

/** One spider lily (higanbana) in points: six recurved petals and long curling stamens. */
function addLily(buf, center, dir, size, pal) {
  const { a, u, v } = basis(dir);
  const side = new Vector3();
  const across = new Vector3();
  const p = new Vector3();
  const push = (pt, col, s, k = 1) => {
    buf.pos.push(pt.x, pt.y, pt.z);
    buf.col.push(col[0] * k, col[1] * k, col[2] * k);
    buf.size.push(s);
    buf.phase.push(randB() * 100);
  };
  const mixc = (x, y, t) => [x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t];
  const start = randB() * Math.PI * 2;
  for (let i = 0; i < 6; i++) {
    const ang = start + (i / 6) * Math.PI * 2 + range(-0.12, 0.12);
    side.copy(u).multiplyScalar(Math.cos(ang)).addScaledVector(v, Math.sin(ang));
    across.crossVectors(a, side);
    const curl = range(0.65, 0.95);
    for (let j = 0; j < 46; j++) {
      const t = (j + randB()) / 46;
      const w = size * 0.13 * Math.sin(Math.PI * Math.min(1, t * 1.1)) ** 0.8;
      for (let k = 0; k < 2; k++) {
        p.copy(center)
          .addScaledVector(side, size * t)
          .addScaledVector(a, size * (0.32 * Math.sin(Math.PI * t * 0.85) - curl * t * t))
          .addScaledVector(across, (randB() - 0.5) * w + Math.sin(t * 16 + i) * size * 0.025);
        push(p, mixc(pal.petal, pal.tip, t * t), range(1, 1.7), 0.55);
      }
    }
    const sa = ang + Math.PI / 6;
    const sdir = new Vector3().copy(u).multiplyScalar(Math.cos(sa)).addScaledVector(v, Math.sin(sa));
    const len = range(1.1, 1.5);
    for (let j = 0; j < 18; j++) {
      const t = (j + randB()) / 18;
      p.copy(center).addScaledVector(a, size * len * t).addScaledVector(sdir, size * 1.15 * t ** 1.7);
      push(p, pal.stamen, 0.75, 0.45);
    }
    const tipPt = new Vector3().copy(center).addScaledVector(a, size * len).addScaledVector(sdir, size * 1.15);
    for (let j = 0; j < 5; j++) {
      p.copy(tipPt).add(new Vector3(range(-1, 1), range(-1, 1), range(-1, 1)).multiplyScalar(size * 0.04));
      push(p, pal.anther, 1.5, 0.85);
    }
  }
}

function createLilies({ top = 2.2, bottom = -9, clusters = 15 } = {}) {
  const buf = { pos: [], col: [], size: [], phase: [] };
  for (let i = 0; i < clusters; i++) {
    const y = top + (bottom - top) * ((i + range(0.1, 0.9)) / clusters);
    const ang = i * 2.4 + range(-0.4, 0.4);
    const r = range(0.42, 0.85);
    const center = new Vector3(Math.sin(ang) * r, y, Math.cos(ang) * r);
    const out = new Vector3(Math.sin(ang), range(0.3, 0.9), Math.cos(ang)).normalize();
    const pal = LILY_PALETTES[i % 7 === 3 ? 2 : i % 5 === 4 ? 3 : 0];
    const blooms = 8 + Math.floor(randB() * 5);
    const size = range(0.2, 0.3);
    for (let k = 0; k < blooms; k++) {
      const d = out.clone().add(new Vector3(range(-1, 1), range(-0.6, 1), range(-1, 1)).multiplyScalar(0.75)).normalize();
      addLily(buf, center.clone().addScaledVector(d, size * range(0.8, 1.6)), d, size * range(0.85, 1.15), pal);
    }
    // pollen drifting around the cluster
    for (let k = 0; k < 220; k++) {
      const p = center.clone().add(new Vector3(range(-1, 1), range(-0.8, 1.4), range(-1, 1)).multiplyScalar(size * 4.2));
      buf.pos.push(p.x, p.y, p.z);
      const b = range(0.15, 0.35);
      buf.col.push(pal.tip[0] * b, pal.tip[1] * b, pal.tip[2] * b);
      buf.size.push(range(0.5, 1.1));
      buf.phase.push(randB() * 100 + 1000);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(buf.pos, 3));
  geo.setAttribute('aColor', new Float32BufferAttribute(buf.col, 3));
  geo.setAttribute('aSize', new Float32BufferAttribute(buf.size, 1));
  geo.setAttribute('aPhase', new Float32BufferAttribute(buf.phase, 1));
  const mat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uScale: { value: 1 }, uOpacity: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aPhase;
      uniform float uTime;
      uniform float uScale;
      uniform float uOpacity;
      varying vec3 vColor;
      void main() {
        vec3 p = position;
        float pollen = step(1000.0, aPhase);
        float ph = mod(aPhase, 1000.0);
        float sway = mix(0.012, 0.09, pollen);
        p.x += sin(uTime * 0.6 + p.y * 1.7 + ph) * sway;
        p.z += cos(uTime * 0.5 + p.y * 1.3 + ph * 1.3) * sway;
        p.y += pollen * mod(uTime * 0.04 + ph * 0.01, 0.6);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = aSize * uScale / max(0.3, -mv.z);
        gl_Position = projectionMatrix * mv;
        float twinkle = 0.7 + 0.3 * sin(uTime * (0.8 + fract(ph) * 2.5) + ph * 9.0);
        vColor = aColor * twinkle * uOpacity * smoothstep(0.35, 1.4, -mv.z);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d);
        gl_FragColor = vec4(vColor * a * a * 1.6, 1.0);
      }
    `,
  });
  const pts = new Points(geo, mat);
  pts.frustumCulled = false;
  return pts;
}

function createEmbers({ count = 900, top = 6.5, bottom = -11 } = {}) {
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const r = 0.3 + Math.sqrt(randB()) * 3.4;
    const a = randB() * Math.PI * 2;
    pos.set([Math.cos(a) * r, bottom + randB() * (top - bottom), Math.sin(a) * r], i * 3);
    seed.set([randB() * 100, 0.5 + randB(), 0.6 + randB() ** 3 * 2.6, +(randB() < 0.35)], i * 4);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new BufferAttribute(seed, 4));
  const mat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uScale: { value: 1 }, uTop: { value: top }, uBottom: { value: bottom }, uOpacity: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime;
      uniform float uScale;
      uniform float uTop;
      uniform float uBottom;
      uniform float uOpacity;
      varying float vAlpha;
      varying float vEmber;
      void main() {
        vec3 p = position;
        float span = uTop - uBottom;
        float rise = aSeed.w > 0.5 ? 0.16 : 0.03;
        p.y = uBottom + mod(p.y - uBottom + uTime * rise * aSeed.y, span);
        p.x += sin(uTime * 0.37 * aSeed.y + aSeed.x) * 0.25;
        p.z += cos(uTime * 0.29 * aSeed.y + aSeed.x * 1.3) * 0.25;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = aSeed.z * (aSeed.w > 0.5 ? 1.25 : 0.9) * uScale / max(0.25, -mv.z);
        gl_Position = projectionMatrix * mv;
        float flicker = 0.6 + 0.4 * sin(uTime * (1.5 + aSeed.y * 3.0) + aSeed.x * 7.0);
        vAlpha = flicker * smoothstep(0.4, 1.8, -mv.z) * uOpacity;
        vEmber = aSeed.w;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      varying float vEmber;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d);
        vec3 dust = vec3(1.0, 0.8, 0.6) * 0.16;
        vec3 ember = vec3(1.0, 0.32, 0.08) * 0.85;
        gl_FragColor = vec4(mix(dust, ember, vEmber) * a * a * vAlpha, 1.0);
      }
    `,
  });
  const pts = new Points(geo, mat);
  pts.frustumCulled = false;
  return pts;
}

/** Faint distant stars/dust far behind the spiral, plus a band at the horizon that follows the camera. */
function createFarDust({ count = 2600, top = 9, bottom = -15 } = {}) {
  const pos = new Float32Array(count * 3);
  const extra = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const band = i < count * 0.2;
    const a = range(-1.25, 1.25) + Math.PI;
    const r = range(9, 17);
    const y = band ? (randB() - 0.5) * (randB() * 1.6) : bottom + randB() * (top - bottom);
    pos.set([Math.sin(a) * r, y, Math.cos(a) * r], i * 3);
    extra.set([randB() * 100, band ? 1 : 0], i * 2);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('aExtra', new BufferAttribute(extra, 2));
  const mat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uScale: { value: 1 }, uCamY: { value: 0 }, uOpacity: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec2 aExtra;
      uniform float uTime;
      uniform float uScale;
      uniform float uCamY;
      uniform float uOpacity;
      varying float vAlpha;
      void main() {
        vec3 p = position;
        p.y += aExtra.y * (uCamY - 0.4);
        p.x += sin(uTime * 0.05 + aExtra.x) * 0.3;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (aExtra.y > 0.5 ? 1.6 : 1.2) * uScale / max(1.0, -mv.z) * 6.0;
        gl_Position = projectionMatrix * mv;
        vAlpha = (0.45 + 0.55 * sin(uTime * 0.7 + aExtra.x * 13.0)) * uOpacity * (aExtra.y > 0.5 ? 0.5 : 0.55);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d);
        gl_FragColor = vec4(vec3(0.75, 0.62, 0.55) * 0.22 * a * vAlpha, 1.0);
      }
    `,
  });
  const pts = new Points(geo, mat);
  pts.frustumCulled = false;
  return pts;
}

/* ================================================================== glass cards */
const CARD = { W: 1.6, H: 1, T: 0.07 };

/** A thick slab with rounded corners and fully rounded (bullnose) edges. */
function slabGeometry({ W, H, T } = CARD, corner = 0.085, cornerSteps = 10, edgeSteps = 10) {
  const r = T / 2;
  const hx = W / 2 - r;
  const hy = H / 2 - r;
  const cr = corner - r;
  const ring = [];
  const corners = [
    [hx - cr, hy - cr, 0], [-(hx - cr), hy - cr, Math.PI / 2],
    [-(hx - cr), -(hy - cr), Math.PI], [hx - cr, -(hy - cr), Math.PI * 1.5],
  ];
  for (const [cx, cy, a0] of corners) {
    for (let i = 0; i <= cornerSteps; i++) {
      const a = a0 + (i / cornerSteps) * (Math.PI / 2);
      ring.push([cx + Math.cos(a) * cr, cy + Math.sin(a) * cr, Math.cos(a), Math.sin(a)]);
    }
  }
  const n = ring.length;
  const pos = [];
  const nrm = [];
  const idx = [];
  const vert = (p, q) => { pos.push(...p); nrm.push(...q); return pos.length / 3 - 1; };
  for (const side of [1, -1]) {
    const c = vert([0, 0, r * side], [0, 0, side]);
    const rim = ring.map(([x, y]) => vert([x, y, r * side], [0, 0, side]));
    for (let i = 0; i < n; i++) {
      const a = rim[i];
      const b = rim[(i + 1) % n];
      if (side > 0) idx.push(c, a, b); else idx.push(c, b, a);
    }
  }
  const rows = [];
  for (let j = 0; j <= edgeSteps; j++) {
    const phi = -Math.PI / 2 + (j / edgeSteps) * Math.PI;
    const cp = Math.cos(phi);
    const sp = Math.sin(phi);
    rows.push(ring.map(([x, y, nx, ny]) => vert([x + nx * r * cp, y + ny * r * cp, r * sp], [nx * cp, ny * cp, sp])));
  }
  for (let j = 0; j < edgeSteps; j++) {
    for (let i = 0; i < n; i++) {
      const a = rows[j][i];
      const b = rows[j][(i + 1) % n];
      const c = rows[j + 1][i];
      const d = rows[j + 1][(i + 1) % n];
      idx.push(a, b, d, a, d, c);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

const NOISE_GLSL = /* glsl */ `
  float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
    return v;
  }
  vec2 hash2(vec2 p) {
    p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
    return fract(sin(p) * 43758.5453);
  }
  // centre of the Voronoi cell around p: an organic mosaic for the painterly frost
  vec2 cellCentre(vec2 p, float t) {
    vec2 n = floor(p), f = fract(p);
    float md = 8.0;
    vec2 mc = vec2(0.0);
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(float(i), float(j));
        vec2 o = 0.5 + 0.45 * sin(t + 6.2831 * hash2(n + g));
        vec2 r = g + o - f;
        float d = dot(r, r);
        if (d < md) { md = d; mc = n + g + o; }
      }
    }
    return mc;
  }
`;

const GLASS_VERT = /* glsl */ `
  varying vec3 vPosL;
  varying vec3 vNrmL;
  varying vec3 vPosV;
  varying vec3 vNrmV;
  void main() {
    vPosL = position;
    vNrmL = normal;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vPosV = mv.xyz;
    vNrmV = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mv;
  }
`;

const GLASS_FRAG = /* glsl */ `
  uniform sampler2D tBehind;
  uniform vec2 uRes;
  uniform sampler2D tMap;
  uniform sampler2D tVideo;
  uniform float uVideoMix;
  uniform float uMapAspect;
  uniform vec3 uSize;
  uniform vec3 uCamLocal;
  uniform float uFocus;
  uniform float uHover;
  uniform vec2 uHoverUV;
  uniform float uTime;
  uniform float uSeed;
  uniform vec3 uTint;
  uniform float uDim;
  uniform float uLoaded;
  varying vec3 vPosL;
  varying vec3 vNrmL;
  varying vec3 vPosV;
  varying vec3 vNrmV;
  ${NOISE_GLSL}

  // soft studio panels mirrored in the glass (view space): a wide softbox above, a warm strip to the
  // right (the blade's glow), a cool kicker to the left
  vec3 studio(vec3 r) {
    float top = smoothstep(0.3, 0.85, r.y) * smoothstep(-1.0, 0.3, r.x);
    float right = smoothstep(0.55, 0.92, r.x) * smoothstep(-0.55, 0.25, r.y) * smoothstep(0.95, 0.3, r.y);
    float left = smoothstep(0.72, 0.98, -r.x) * smoothstep(-0.3, 0.5, r.y);
    return vec3(1.0, 0.93, 0.84) * top * 0.85 + vec3(1.0, 0.4, 0.18) * right * 0.85 + vec3(0.45, 0.55, 0.85) * left * 0.35;
  }

  void main() {
    vec3 Nl = normalize(vNrmL);
    vec3 Nv = normalize(vNrmV);
    vec3 Vv = normalize(-vPosV);
    float ndv = clamp(dot(Nv, Vv), 0.0, 1.0);
    float cap = smoothstep(0.9, 0.995, abs(Nl.z));
    float rim = 1.0 - cap;
    float side = Nl.z >= 0.0 ? 1.0 : -1.0;
    vec2 suv = gl_FragCoord.xy / uRes;

    // 1. the world behind the glass, bent by the surface (hard on the rim) with colour fringes
    vec3 rd = refract(-Vv, Nv, 0.66);
    vec2 bend = (rd.xy + Vv.xy) * (0.035 + 0.3 * rim);
    float lod = mix(3.4, 1.2, uHover) + rim * 1.4;
    vec3 behind;
    behind.r = textureLod(tBehind, suv + bend * 1.07, lod).r;
    behind.g = textureLod(tBehind, suv + bend, lod).g;
    behind.b = textureLod(tBehind, suv + bend * 0.93, lod).b;
    vec3 glass = behind * vec3(0.8, 0.86, 0.84);

    // 2. the picture, on a plane recessed inside the slab (parallax with the viewing angle)
    vec3 vl = normalize(uCamLocal - vPosL);
    vl.z *= side;
    float depth = uSize.z * 0.85;
    vec2 cp = vPosL.xy - vl.xy / max(vl.z, 0.2) * depth;
    cp.x *= side; // from behind the picture reads mirrored
    vec2 halfSize = uSize.xy * 0.5 - 0.052;
    float radius = 0.05;
    vec2 q = abs(cp) - (halfSize - radius);
    float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
    float inside = 1.0 - smoothstep(-0.003, 0.003, sd);
    vec2 uv = cp / (halfSize * 2.0) + 0.5;
    float panelAspect = halfSize.x / halfSize.y;
    vec2 muv = uv;
    if (uMapAspect > panelAspect) muv.x = (uv.x - 0.5) * panelAspect / uMapAspect + 0.5;
    else muv.y = (uv.y - 0.5) * uMapAspect / panelAspect + 0.5;

    // hover: the frost melts away from the point the cursor entered, outwards
    float n0 = fbm(uv * 3.5 + uSeed * 7.0 + uTime * 0.06);
    float dist = length((uv - uHoverUV) * vec2(panelAspect, 1.0));
    float reach = uHover * 2.2;
    float clear = (1.0 - smoothstep(reach - 0.45, reach, dist + (n0 - 0.5) * 0.5)) * smoothstep(0.0, 0.06, uHover);
    float frost = 1.0 - clear;

    // painterly frost: domain-warped, broken into a drifting organic mosaic, softened via the mip chain
    vec2 w = vec2(fbm(muv * 2.3 + uSeed + uTime * 0.02), fbm(muv * 2.3 + uSeed + 5.2 - uTime * 0.02)) - 0.5;
    vec2 cellScale = vec2(34.0, 19.0);
    vec2 cc = cellCentre(muv * cellScale + w * 4.0, uTime * 0.25 + uSeed * 10.0) / cellScale;
    vec2 warped = muv + w * 0.07;
    vec2 puv = mix(muv, mix(warped, cc, 0.55), frost);
    float bias = frost * 1.6;
    vec3 img = texture2D(tMap, puv, bias).rgb;
    vec3 smear = texture2D(tMap, mix(muv, warped + w * 0.05, frost), bias + 1.0).rgb;
    if (uVideoMix > 0.001) {
      img = mix(img, texture2D(tVideo, puv, bias).rgb, uVideoMix);
      smear = mix(smear, texture2D(tVideo, mix(muv, warped + w * 0.05, frost), bias + 1.0).rgb, uVideoMix);
    }
    img = mix(img, smear, frost * 0.35);
    float luma = dot(img, vec3(0.2126, 0.7152, 0.0722));
    vec3 frosted = mix(vec3(luma), img, 0.82) * 0.78 + uTint * luma * 0.12 + 0.012;
    vec3 picture = mix(img * 1.06, frosted, frost);
    picture *= mix(0.55, 1.0, uFocus) * mix(0.7, 1.0, cap) * (side > 0.0 ? 1.0 : 0.62);

    float alpha = inside * mix(0.84, 0.97, clear) * uLoaded;
    vec3 col = mix(glass, picture, alpha);
    // the dark lip where the sealed picture meets the clear glass
    col *= 1.0 - 0.5 * smoothstep(0.022, 0.0, abs(sd)) * cap;

    // 3. surface: fresnel reflections, iridescent rim, a sheen sweeping the face as it turns
    vec3 R = reflect(-Vv, Nv);
    float F = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
    col += studio(R) * (F + 0.022) * (0.7 + 0.5 * rim);
    vec3 irid = 0.5 + 0.5 * cos(6.2831 * (vec3(0.0, 0.33, 0.67) + ndv * 1.4 + uSeed));
    col += rim * (irid * 0.09 + vec3(0.95, 0.97, 1.0) * pow(1.0 - ndv, 2.2) * 0.17);
    float sweep = smoothstep(0.9, 1.0, sin(vPosL.x * 1.4 + vPosL.y * 0.8 + R.x * 5.0) * 0.5 + 0.5);
    col += cap * sweep * 0.035 * (0.4 + uFocus);

    gl_FragColor = vec4(col * uDim, 1.0);
  }
`;

const TITLE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;

const TITLE_FRAG = /* glsl */ `
  uniform sampler2D tTitle;
  uniform float uFocus;
  uniform float uGlitch;
  uniform float uTime;
  uniform float uSeed;
  uniform float uDim;
  uniform float uOpacity;
  varying vec2 vUv;
  ${NOISE_GLSL}
  float ink(vec2 uv) { return texture2D(tTitle, uv).r; }
  void main() {
    float off = 1.0 - uFocus;
    float g = clamp(off * 1.25 + uGlitch, 0.0, 1.5);
    // horizontal slices jump sideways in steps
    float tq = floor(uTime * 16.0);
    float band = floor(vUv.y * 22.0);
    float rj = hash(vec2(band, tq + uSeed * 31.0));
    float shift = (rj - 0.5) * 0.05 * g * step(0.5, rj);
    vec2 uv = vUv + vec2(shift, 0.0);
    // doubled letters: ghost copies that slide back into place as the card reaches the front
    float spread = off * 0.03 + uGlitch * 0.012;
    float a = ink(uv);
    float ghost = max(ink(uv - vec2(spread, 0.0)), ink(uv + vec2(spread * 0.55, 0.0)) * 0.7);
    float ca = 0.0025 + g * 0.009;
    vec3 col = vec3(ink(uv + vec2(ca, 0.0)), a, ink(uv - vec2(ca, 0.0)));
    col = max(col, vec3(ghost * min(1.0, off * 1.6 + uGlitch)));
    col *= 0.9 + 0.1 * sin(vUv.y * 420.0 + uTime * 6.0);
    gl_FragColor = vec4(col * vec3(1.0, 0.97, 0.93) * 0.8 * uDim * uOpacity, 1.0);
  }
`;

const TW = 1024;
const TH = 640;

function categoryIcon(g, category, x, y, r) {
  g.save();
  g.translate(x, y);
  g.lineWidth = r * 0.12;
  g.strokeStyle = '#fff';
  g.fillStyle = '#fff';
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  if (category === 'bounties') {
    g.moveTo(0, -r * 0.62); g.lineTo(r * 0.62, 0); g.lineTo(0, r * 0.62); g.lineTo(-r * 0.62, 0); g.closePath();
    g.stroke();
    g.beginPath();
    g.arc(0, 0, r * 0.14, 0, Math.PI * 2);
    g.fill();
  } else if (category === 'duels') {
    g.moveTo(-r * 0.55, -r * 0.55); g.lineTo(r * 0.55, r * 0.55);
    g.moveTo(r * 0.55, -r * 0.55); g.lineTo(-r * 0.55, r * 0.55);
    g.moveTo(-r * 0.62, r * 0.25); g.lineTo(-r * 0.25, r * 0.62);
    g.moveTo(r * 0.62, r * 0.25); g.lineTo(r * 0.25, r * 0.62);
    g.stroke();
  } else if (category === 'exorcisms') {
    for (let i = 0; i <= 5; i++) {
      const a = -Math.PI / 2 + (i * 4 * Math.PI) / 5;
      g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r * 0.72, Math.sin(a) * r * 0.72);
    }
    g.stroke();
  } else if (category === 'escorts') {
    g.ellipse(0, 0, r * 0.36, r * 0.5, 0, 0, Math.PI * 2);
    g.moveTo(-r * 0.36, -r * 0.16); g.lineTo(r * 0.36, -r * 0.16);
    g.moveTo(-r * 0.36, r * 0.16); g.lineTo(r * 0.36, r * 0.16);
    g.moveTo(0, -r * 0.5); g.lineTo(0, -r * 0.72);
    g.stroke();
  } else {
    g.rect(-r * 0.42, -r * 0.42, r * 0.84, r * 0.84);
    g.stroke();
    g.beginPath();
    g.arc(0, -r * 0.08, r * 0.13, 0, Math.PI * 2);
    g.fill();
    g.fillRect(-r * 0.05, -r * 0.05, r * 0.1, r * 0.3);
  }
  g.restore();
}

function setType(g, weight, size, stretch, tracking) {
  g.font = `${weight} ${size}px Archivo, 'Helvetica Neue', Arial, sans-serif`;
  if ('fontStretch' in g) g.fontStretch = stretch;
  if ('letterSpacing' in g) g.letterSpacing = `${tracking * size}px`;
}

/** Card face typography (title, client, index, category, danger pips, reward) as a single-channel texture. */
function titleTexture(contract, index, total) {
  const canvas = document.createElement('canvas');
  canvas.width = TW;
  canvas.height = TH;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  const lines = contract.lines.map((l) => l.toUpperCase());
  const size = lines.some((l) => l.length > 10) ? 92 : 104;
  const block = lines.length * size * 0.98;
  const top = TH / 2 - block / 2 + 20;

  setType(g, 600, 21, 'expanded', 0.22);
  g.globalAlpha = 0.82;
  g.fillText(`[ ${contract.client.toUpperCase()} ]`, TW / 2, top - 44);
  categoryIcon(g, contract.category, TW / 2, top - 98, 17);
  g.globalAlpha = 1;
  setType(g, 300, size, 'expanded', 0.035);
  lines.forEach((l, i) => g.fillText(l, TW / 2, top + size * 0.8 + i * size * 0.98));

  setType(g, 700, 15, 'expanded', 0.16);
  g.globalAlpha = 0.55;
  g.textAlign = 'left';
  g.fillText(`N°${String(index + 1).padStart(2, '0')} / ${total}`, 58, 64);
  g.textAlign = 'right';
  const cat = CATEGORIES.find((c) => c.id === contract.category)?.label ?? '';
  g.fillText((contract.coop ? 'CO-OP · ' : '') + cat.toUpperCase(), 966, 64);
  g.strokeStyle = '#fff';
  g.lineWidth = 1.5;
  for (let i = 0; i < 5; i++) {
    const x = 58 + i * 15;
    if (i < contract.danger) g.fillRect(x, 576, 9, 16);
    else g.strokeRect(x + 0.75, 576.75, 7.5, 14.5);
  }
  g.textAlign = 'right';
  g.fillText(contract.reward.toUpperCase(), 966, 590);

  // alpha → red channel, flipped for GL
  const src = g.getImageData(0, 0, TW, TH).data;
  const data = new Uint8Array(TW * TH);
  for (let y = 0; y < TH; y++) {
    const row = (TH - 1 - y) * TW;
    for (let x = 0; x < TW; x++) data[row + x] = src[(y * TW + x) * 4 + 3];
  }
  const tex = new DataTexture(data, TW, TH, RedFormat, UnsignedByteType);
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

const PLACEHOLDER = new DataTexture(new Uint8Array([10, 9, 8, 255]), 1, 1);
PLACEHOLDER.needsUpdate = true;

class Card {
  constructor(contract, index, total, shared) {
    this.service = contract;
    this.index = index;
    this.group = new Group();
    this.hover = 0;
    this.hoverTarget = 0;
    this.focus = 0;
    this.glitch = 0;
    this.video = null;
    this.videoMix = 0;
    const seed = (index * 0.618) % 1;
    this.glass = new Mesh(shared.slab, new ShaderMaterial({
      vertexShader: GLASS_VERT,
      fragmentShader: GLASS_FRAG,
      uniforms: {
        tBehind: shared.behind,
        uRes: shared.res,
        uTime: shared.time,
        tMap: { value: PLACEHOLDER },
        tVideo: { value: PLACEHOLDER },
        uVideoMix: { value: 0 },
        uMapAspect: { value: 16 / 9 },
        uSize: { value: new Vector3(CARD.W, CARD.H, CARD.T) },
        uCamLocal: { value: new Vector3() },
        uFocus: { value: 0 },
        uHover: { value: 0 },
        uHoverUV: { value: new Vector2(0.5, 0.5) },
        uSeed: { value: seed },
        uTint: { value: new Vector3(...contract.tint) },
        uDim: { value: 1 },
        uLoaded: { value: 0 },
      },
    }));
    this.group.add(this.glass);
    this.title = new Mesh(shared.titlePlane, new ShaderMaterial({
      vertexShader: TITLE_VERT,
      fragmentShader: TITLE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: {
        tTitle: { value: titleTexture(contract, index, total) },
        uTime: shared.time,
        uFocus: { value: 0 },
        uGlitch: { value: 0 },
        uSeed: { value: seed },
        uDim: { value: 1 },
        uOpacity: { value: 1 },
      },
    }));
    this.title.position.z = CARD.T / 2 + 0.004;
    this.title.renderOrder = 2;
    this.group.add(this.title);
    this.u = this.glass.material.uniforms;
    this.tu = this.title.material.uniforms;
  }

  setMap(tex) {
    this.u.tMap.value = tex;
    const img = tex.image;
    if (img?.width) this.u.uMapAspect.value = img.width / img.height;
    this.loaded = true;
  }
}

/** Renders the world, copies it (with mips) for the glass to refract, then draws cards and particles on top. */
class SpiralPass extends Pass {
  constructor({ world, cards, fx, camera, behind }) {
    super();
    Object.assign(this, { world, cards, fx, camera, behind });
    this.needsSwap = false;
    this.copy = new FullScreenQuad(new ShaderMaterial({
      uniforms: { tDiffuse: { value: null } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main() { gl_FragColor = texture2D(tDiffuse, vUv); }',
      depthTest: false,
      depthWrite: false,
    }));
  }

  render(renderer, writeBuffer, readBuffer) {
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(readBuffer);
    renderer.clear(true, true, false);
    renderer.render(this.world, this.camera);
    this.copy.material.uniforms.tDiffuse.value = readBuffer.texture;
    renderer.setRenderTarget(this.behind);
    this.copy.render(renderer);
    renderer.setRenderTarget(readBuffer);
    renderer.render(this.cards, this.camera);
    renderer.render(this.fx, this.camera);
    renderer.autoClear = autoClear;
  }

  dispose() { this.copy.dispose(); }
}

/* ================================================================== the scene */
export class ServicesScene {
  constructor(canvas, services, { mobile = false } = {}) {
    this.canvas = canvas;
    this.services = services;
    this.mobile = mobile;
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.camera = new PerspectiveCamera(34, 1, 0.05, 80);
    this.world = new Scene();
    this.cardScene = new Scene();
    this.fx = new Scene();
    this.state = {
      progress: 0,
      target: FOCUS_RANGE[0],
      focus: FOCUS_RANGE[0],
      pointer: new Vector2(),
      pointerSmooth: new Vector2(),
      pointerInside: false,
      reveal: 0,
    };
    this.time = 0;
    this.active = false;
    this.lowPower = isLowPower(this.renderer);
    this.pixelRatioCap = this.lowPower ? 0.5 : mobile ? 1.25 : 1.5;
    this.hovered = -1;
    this.focusIndex = -1;
    this.heldHover = -1;
    this.listeners = { focus: [], hover: [], select: [] };
    this._ray = new Raycaster();
    this._inv = new Matrix4();
    this._v = new Vector3();
    this._o = new Vector3();
    this._d = new Vector3();
    this._ndc = new Vector2();
    this._uv = new Vector2();
    this._frameTimes = [];
    this.#build();
    this.resize();
    canvas.addEventListener('click', () => {
      if (this.hovered >= 0) this.#emit('select', this.hovered);
    });
  }

  on(event, fn) { this.listeners[event].push(fn); }
  #emit(event, value) { for (const fn of this.listeners[event]) fn(value); }

  #build() {
    const { renderer, world } = this;

    // studio environment for the steel and gold: dark dome with a few soft light panels
    const env = new Scene();
    env.add(new Mesh(new SphereGeometry(10, 32, 16), new MeshBasicMaterial({ color: 0x050404, side: BackSide })));
    const panel = (color, w, h, pos, look) => {
      const m = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color, side: DoubleSide }));
      m.position.set(...pos);
      m.lookAt(...look);
      env.add(m);
    };
    panel(new Color(2.4, 2.2, 2), 6, 1.4, [-1.5, 6, 3], [0, 0, 0]);
    panel(new Color(3.2, 0.7, 0.3), 0.7, 9, [6, 0, -1.5], [0, 0, 0]);
    panel(new Color(0.5, 0.65, 1.1), 0.5, 7, [-6, -0.5, 1.5], [0, 0, 0]);
    panel(new Color(1.6, 0.9, 0.45), 8, 0.6, [0, -6, 2], [0, 0, 0]);
    panel(new Color(0.12, 0.11, 0.1), 5, 12, [1.2, 0, 7.5], [0, 0, 0]);
    panel(new Color(2, 1.85, 1.7), 0.35, 12, [-2.2, 0, 7], [0, 0, 0]);
    const pmrem = new PMREMGenerator(renderer);
    world.environment = pmrem.fromScene(env, 0.02).texture;
    world.environmentIntensity = 0.9;
    pmrem.dispose();

    world.add(new HemisphereLight(0x3a2c24, 0x070505, 0.5));
    const key = new DirectionalLight(0xffe6cc, 1.6);
    key.position.set(-3, 5, 4);
    const ember = new DirectionalLight(0xff4a22, 2.4);
    ember.position.set(4, 1, -3);
    world.add(key, ember);

    this.backdrop = servicesBackdrop();
    world.add(this.backdrop);
    this.headline = headlinePlane('SPECIAL SERVICES', { width: 7.6, color: '#5c524a' });
    this.headline.position.set(0, BLADE.bladeTop - 0.35, -2.6);
    world.add(this.headline);
    this.katana = createKatana();
    world.add(this.katana.group);

    this.lilies = createLilies();
    this.embers = createEmbers();
    this.farDust = createFarDust();
    this.fx.add(this.lilies, this.embers, this.farDust);

    this.behind = new WebGLRenderTarget(1, 1, {
      type: HalfFloatType,
      generateMipmaps: true,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      depthBuffer: false,
    });
    const shared = {
      slab: slabGeometry(CARD),
      titlePlane: new PlaneGeometry(CARD.W, CARD.H),
      behind: { value: this.behind.texture },
      res: { value: new Vector2(1, 1) },
      time: { value: 0 },
    };
    this.shared = shared;
    this.cards = this.services.map((c, i) => new Card(c, i, this.services.length, shared));
    for (const c of this.cards) this.cardScene.add(c.group);

    const size = renderer.getDrawingBufferSize(new Vector2());
    this.composer = new EffectComposer(renderer, new WebGLRenderTarget(size.x, size.y, { type: HalfFloatType }));
    this.composer.addPass(new SpiralPass({ world, cards: this.cardScene, fx: this.fx, camera: this.camera, behind: this.behind }));
    this.bloom = new UnrealBloomPass(new Vector2(size.x / 2, size.y / 2), 0.5, 0.55, 0.86);
    this.composer.addPass(this.bloom);
    this.lens = new ShaderPass(LensShader);
    this.lens.uniforms.uVignette.value = 0.32;
    this.composer.addPass(this.lens);
    this.composer.addPass(new OutputPass());
    if (!this.mobile && !this.lowPower) this.composer.addPass(new SMAAPass());
    this.grain = new ShaderPass(GrainShader);
    this.composer.addPass(this.grain);
  }

  /** Card art, nearest-to-focus first. */
  async loadMedia() {
    if (this.mediaPromise) return this.mediaPromise;
    const bitmaps = typeof createImageBitmap === 'function';
    const loader = bitmaps
      ? new ImageBitmapLoader().setOptions({ imageOrientation: 'flipY', premultiplyAlpha: 'none' })
      : new TextureLoader();
    const dir = this.mobile ? 'media/cards/sm/' : 'media/cards/';
    const order = this.cards.map((c) => c.index).sort((a, b) => Math.abs(a - this.state.focus) - Math.abs(b - this.state.focus));
    this.mediaPromise = (async () => {
      for (const i of order) {
        try {
          const loaded = await loader.loadAsync(assetURL(`${dir}${fileName(i)}.webp`));
          const tex = bitmaps ? new Texture(loaded) : loaded;
          tex.colorSpace = SRGBColorSpace;
          tex.flipY = !bitmaps;
          tex.generateMipmaps = true;
          tex.minFilter = LinearMipmapLinearFilter;
          tex.anisotropy = 4;
          tex.needsUpdate = true;
          this.renderer.initTexture(tex);
          this.cards[i].setMap(tex);
        } catch (err) {
          console.warn('card art failed to load', i, err);
        }
      }
    })();
    return this.mediaPromise;
  }

  #ensureVideo(card) {
    if (card.video || !card.service.video) return;
    const v = document.createElement('video');
    v.src = assetURL(`media/cards/${fileName(card.index)}.mp4`);
    v.muted = true;
    v.loop = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.setAttribute('aria-hidden', 'true');
    const tex = new VideoTexture(v);
    tex.colorSpace = SRGBColorSpace;
    tex.generateMipmaps = true;
    tex.minFilter = LinearMipmapLinearFilter;
    card.video = v;
    card.u.tVideo.value = tex;
  }

  setProgress(p) {
    this.state.progress = clamp(p, 0, 1);
    this.state.target = focusFor(this.state.progress);
  }

  progressFor(index) { return progressFor(index); }

  setPointer(x, y, inside) {
    this.state.pointer.set(x, y);
    this.state.pointerInside = inside;
  }

  setActive(on) {
    if (on === this.active) return;
    this.active = on;
    if (on) { this.lastTick = performance.now(); this._lastFrame = undefined; this._frameTimes.length = 0; }
    else for (const c of this.cards) c.video?.pause();
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    if (!w || !h) return;
    this.width = w;
    this.height = h;
    const ratio = Math.min(window.devicePixelRatio || 1, this.pixelRatioCap);
    this.pixelRatio = ratio;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
    const bw = Math.floor(w * ratio);
    const bh = Math.floor(h * ratio);
    this.bloom.resolution.set(bw / 2, bh / 2);
    this.grain.uniforms.uRes.value.set(bw, bh);
    this.behind.setSize(Math.max(1, bw >> 1), Math.max(1, bh >> 1));
    this.shared.res.value.set(bw, bh);
    this.backdrop.material.uniforms.uRes.value.set(bw, bh);
    const scale = bh * 0.0105;
    for (const p of [this.lilies, this.embers, this.farDust]) p.material.uniforms.uScale.value = scale;
  }

  start() {
    this.lastTick = performance.now();
    this.renderer.setAnimationLoop(() => this.tick());
  }

  tick() {
    const now = performance.now();
    const dt = Math.min((now - this.lastTick) / 1000, 1 / 20);
    this.lastTick = now;
    if (!this.active || !this.width) return;
    this.time += dt;
    const s = this.state;
    s.focus += (s.target - s.focus) * (1 - Math.exp(-dt * 6));
    s.pointerSmooth.lerp(s.pointer, 1 - Math.exp(-dt * 3));
    s.reveal = Math.min(1, s.reveal + dt * 0.8);
    this.shared.time.value = this.time;
    this.#updateCamera();
    this.#updateCards(dt);
    this.#updateHover();
    this.#updateFocus();
    this.katana.update(this.time);
    this.backdrop.material.uniforms.uTime.value = this.time;
    this.backdrop.material.uniforms.uScroll.value = s.focus * SPIRAL.drop;
    for (const p of [this.lilies, this.embers, this.farDust]) p.material.uniforms.uTime.value = this.time;
    this.farDust.material.uniforms.uCamY.value = this.camera.position.y;
    this.lens.uniforms.uTime.value = this.time;
    this.grain.uniforms.uTime.value = this.time;
    this.composer.render();
    this.#adaptQuality();
  }

  /** The camera rides down with the focus card; it starts high on the hilt and pulls back at the end. */
  #updateCamera() {
    const { camera, state } = this;
    const f = state.focus;
    const aspect = this.width / this.height;
    const portrait = clamp((1.2 - aspect) / 0.7, 0, 1);
    const fov = lerp(34, 46, portrait);
    if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
    const cardShare = lerp(0.47, 0.84, portrait); // how much of the screen width the front card fills
    const fit = CARD.W / cardShare / (2 * Math.tan(degToRad(fov / 2)) * aspect);
    const dist = Math.max(3.6, fit + SPIRAL.radius * 0.98);
    const intro = smooth(-0.3, -2.4, f) ** 1.3;
    const outro = smooth(13.1, FOCUS_RANGE[1], f);
    const y = -f * SPIRAL.drop;
    const x = Math.sin(SPIRAL.front) * SPIRAL.radius * portrait;
    const t = this.time;
    camera.position.set(
      x + state.pointerSmooth.x * 0.12 + Math.sin(t * 0.21) * 0.03,
      y + 0.2 + intro * 2.5 + state.pointerSmooth.y * 0.05 + Math.sin(t * 0.33) * 0.02,
      dist + intro * 1.3 + outro * 0.2,
    );
    camera.lookAt(x, y - 0.14 + intro * 1.25 - outro * 0.4 - portrait * 0.32, 0);
  }

  #updateCards(dt) {
    const f = this.state.focus;
    const cam = this.camera;
    for (const card of this.cards) {
      const rel = card.index - f;
      const angle = SPIRAL.front + rel * SPIRAL.step;
      const g = card.group;
      const visible = Math.abs(rel) < 5.2;
      g.visible = visible;
      if (!visible) { card.video?.pause(); continue; }
      g.position.set(Math.sin(angle) * SPIRAL.radius, -card.index * SPIRAL.drop, Math.cos(angle) * SPIRAL.radius);
      g.rotation.set(0, angle, 0);
      g.updateMatrixWorld();

      const away = Math.abs(rel);
      const facing = Math.cos(angle);
      card.focus = 1 - smooth(0, 1, away);
      const dim = lerp(0.5, 1, smooth(-0.4, 0.75, facing)) * smooth(4.8, 2.8, away) * this.state.reveal;
      const u = card.u;
      const tu = card.tu;
      u.uFocus.value = card.focus;
      u.uDim.value = dim;
      tu.uFocus.value = card.focus;
      tu.uDim.value = dim * lerp(0.5, 1, card.focus) * smooth(-0.1, 0.4, facing);
      g.worldToLocal(u.uCamLocal.value.copy(cam.position));
      u.uLoaded.value += ((card.loaded ? 1 : 0) - u.uLoaded.value) * (1 - Math.exp(-dt * 3));

      const rate = card.hoverTarget > card.hover ? 2.4 : 1.4;
      card.hover += (card.hoverTarget - card.hover) * (1 - Math.exp(-dt * rate));
      u.uHover.value = card.hover;
      card.glitch = Math.max(0, card.glitch - dt * 2.2);
      if (card.hoverTarget > 0 && Math.random() < dt * 0.5) card.glitch = Math.max(card.glitch, 0.35);
      tu.uGlitch.value = card.glitch * card.glitch;

      if (card.service.video) {
        if ((away < 0.6 || card.hoverTarget > 0) && this.active) {
          this.#ensureVideo(card);
          if (card.video.paused) card.video.play().catch(() => {});
        } else if (card.video && !card.video.paused) {
          card.video.pause();
        }
        const playing = card.video && !card.video.paused && card.video.readyState >= 2 ? 1 : 0;
        card.videoMix += (playing - card.videoMix) * (1 - Math.exp(-dt * 4));
        u.uVideoMix.value = card.videoMix;
      }
    }
  }

  /** Ray against the front face of the cards near the focus; returns the card and the hit uv. */
  pick(x, y) {
    this._ray.setFromCamera(this._ndc.set(x, y), this.camera);
    const { origin, direction } = this._ray.ray;
    let hit = null;
    let best = Infinity;
    for (const card of this.cards) {
      if (!card.group.visible || Math.abs(card.index - this.state.focus) > 2.2) continue;
      this._inv.copy(card.group.matrixWorld).invert();
      const o = this._o.copy(origin).applyMatrix4(this._inv);
      const d = this._d.copy(direction).transformDirection(this._inv);
      if (d.z >= -1e-4) continue;
      const t = (CARD.T / 2 - o.z) / d.z;
      if (t <= 0) continue;
      const px = o.x + d.x * t;
      const py = o.y + d.y * t;
      if (Math.abs(px) > CARD.W / 2 || Math.abs(py) > CARD.H / 2) continue;
      const dist = this._v.set(px, py, CARD.T / 2).applyMatrix4(card.group.matrixWorld).distanceTo(origin);
      if (dist < best) {
        best = dist;
        hit = { index: card.index, uv: [px / CARD.W + 0.5, py / CARD.H + 0.5] };
      }
    }
    return hit;
  }

  holdHover(index) { this.heldHover = index; }

  #updateHover() {
    const s = this.state;
    let hit = s.pointerInside ? this.pick(s.pointer.x, s.pointer.y) : null;
    if (!hit && this.heldHover >= 0 && Math.abs(this.heldHover - s.focus) < 0.6) hit = { index: this.heldHover, uv: [0.5, 0.5] };
    const index = hit ? hit.index : -1;
    for (const card of this.cards) {
      const on = card.index === index;
      if (on && card.hoverTarget === 0) { card.u.uHoverUV.value.set(...hit.uv); card.glitch = 0.9; }
      if (on) card.u.uHoverUV.value.lerp(this._uv.set(...hit.uv), 0.04);
      card.hoverTarget = on ? 1 : 0;
    }
    if (index !== this.hovered) {
      this.hovered = index;
      this.canvas.style.cursor = index >= 0 && s.pointerInside ? 'pointer' : '';
      this.#emit('hover', index);
    }
  }

  #updateFocus() {
    const f = this.state.focus;
    const nearest = clamp(Math.round(f), 0, this.cards.length - 1);
    const index = f > -0.6 && f < this.cards.length - 0.4 ? nearest : -1;
    if (index !== this.focusIndex) {
      if (index >= 0) this.cards[index].glitch = 1;
      this.focusIndex = index;
      this.#emit('focus', index);
    }
  }

  #adaptQuality() {
    const now = performance.now();
    const dt = (now - (this._lastFrame ?? now)) / 1000;
    this._lastFrame = now;
    if (this.time < (this.lowPower ? 1 : 4)) return;
    const f = this._frameTimes;
    f.push(dt);
    if (f.length < (this.lowPower ? 20 : 90)) return;
    const avg = f.reduce((a, b) => a + b, 0) / f.length;
    f.length = 0;
    const floor = 0.5;
    if (avg > 1 / 45 && this.pixelRatioCap > floor) {
      this.pixelRatioCap = avg > 1 / 15 ? floor : Math.max(floor, this.pixelRatioCap - 0.25);
      this.resize();
    }
  }
}
