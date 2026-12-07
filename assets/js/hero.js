// Hero: the walking oni on a glossy lacquered floor, a scroll-driven camera orbit, drifting embers,
// a crimson aura, a calm/enraged lighting mood, and the giant wordmark rendered *behind* the character.
import { assetBuffer, isEmbedded } from './assets.js';
import {
  ACESFilmicToneMapping, AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, CircleGeometry,
  Color, CustomBlending, DirectionalLight, Float32BufferAttribute, Group, HalfFloatType, HemisphereLight,
  LinearFilter, MathUtils, Matrix4, Mesh, MeshBasicMaterial, OneMinusSrcAlphaFactor, PerspectiveCamera, Plane,
  PlaneGeometry, PMREMGenerator, Points, SRGBColorSpace, Scene, ShaderMaterial, SrcAlphaFactor, UniformsUtils,
  Vector2, Vector3, Vector4, WebGLRenderTarget, WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { WalkCycle } from './walk.js';
import { createHeroPost, isLowPower } from './post.js';

const { clamp, lerp, degToRad, smoothstep } = MathUtils;
const gsap = window.gsap;

/* ------------------------------------------------------------------ camera path
   Keyframes over hero scroll progress: orbit angle (deg), distance, camera height, look-at height
   and a horizontal frame shift that slides the character off-centre for the chapter copy. */
const CAMERA_KEYS = [
  { p: 0.0, theta: -12, radius: 1.62, y: 1.5, ty: 1.6, shift: 0 },
  { p: 0.1, theta: -50, radius: 1.85, y: 1.4, ty: 1.56, shift: 0 },
  { p: 0.19, theta: -96, radius: 2.05, y: 1.26, ty: 1.52, shift: 0 },
  { p: 0.28, theta: -158, radius: 2.0, y: 1.32, ty: 1.47, shift: 0 },
  { p: 0.36, theta: -204, radius: 2.1, y: 1.28, ty: 1.42, shift: 0 },
  { p: 0.46, theta: -262, radius: 2.65, y: 1.02, ty: 1.3, shift: -0.2 },
  { p: 0.56, theta: -302, radius: 3.25, y: 0.8, ty: 1.14, shift: -0.18 },
  { p: 0.66, theta: -338, radius: 4.1, y: 0.6, ty: 1.0, shift: 0.02 },
  { p: 0.76, theta: -358, radius: 4.45, y: 0.56, ty: 0.98, shift: 0.24 },
  { p: 0.88, theta: -368, radius: 4.8, y: 0.66, ty: 0.97, shift: 0.24 },
  { p: 1.0, theta: -374, radius: 5.05, y: 0.74, ty: 0.95, shift: 0.24 },
];
const CAMERA_FIELDS = ['theta', 'radius', 'y', 'ty', 'shift'];

// Monotone (Fritsch–Carlson) tangents so the camera never overshoots between keys.
function monotoneTangents(keys, field) {
  const n = keys.length;
  const slopes = [];
  const m = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) slopes.push((keys[i + 1][field] - keys[i][field]) / (keys[i + 1].p - keys[i].p));
  m[0] = slopes[0];
  m[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = slopes[i - 1] * slopes[i] <= 0 ? 0 : (slopes[i - 1] + slopes[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (slopes[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / slopes[i];
    const b = m[i + 1] / slopes[i];
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * slopes[i];
      m[i + 1] = t * b * slopes[i];
    }
  }
  return m;
}
const TANGENTS = Object.fromEntries(CAMERA_FIELDS.map((f) => [f, monotoneTangents(CAMERA_KEYS, f)]));

function sampleCamera(p, out = {}) {
  const k = CAMERA_KEYS;
  p = clamp(p, 0, 1);
  let i = 0;
  while (i < k.length - 2 && p > k[i + 1].p) i++;
  const a = k[i];
  const b = k[i + 1];
  const h = b.p - a.p;
  const t = (p - a.p) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;
  for (const f of CAMERA_FIELDS) {
    const m = TANGENTS[f];
    out[f] = h00 * a[f] + h10 * h * m[i] + h01 * b[f] + h11 * h * m[i + 1];
  }
  return out;
}

/* ------------------------------------------------------------------ embers & dust motes */
function createDust({ count = 260, radius = 4.2, height = 3.4 } = {}) {
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const r = 0.35 + Math.sqrt(Math.random()) * radius;
    const a = Math.random() * Math.PI * 2;
    pos.set([Math.cos(a) * r, Math.random() * height, Math.sin(a) * r], i * 3);
    seed.set([Math.random() * 100, 0.4 + Math.random() * 0.8, 0.5 + Math.random() ** 3 * 2.4, +(Math.random() < 0.22)], i * 4);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new BufferAttribute(seed, 4));
  const mat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uHeight: { value: height },
      uScale: { value: 1 },
      uDust: { value: new Color(1, 0.78, 0.5) },
      uEmber: { value: new Color(1, 0.32, 0.12) },
      uEmberBoost: { value: 0 },
      uOpacity: { value: 1 },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime;
      uniform float uHeight;
      uniform float uScale;
      uniform float uEmberBoost;
      varying float vAlpha;
      varying float vEmber;
      void main() {
        vec3 p = position;
        float t = uTime * aSeed.y;
        float rise = aSeed.w > 0.5 ? (0.11 + uEmberBoost * 0.25) : 0.035;
        p.y = mod(p.y + uTime * rise * aSeed.y, uHeight);
        p.x += sin(t * 0.37 + aSeed.x) * 0.22;
        p.z += cos(t * 0.29 + aSeed.x * 1.3) * 0.22;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float size = aSeed.z * (aSeed.w > 0.5 ? 1.15 + uEmberBoost * 0.6 : 1.0);
        gl_PointSize = size * uScale / max(0.2, -mv.z);
        gl_Position = projectionMatrix * mv;
        float edge = smoothstep(0.0, 0.35, p.y) * smoothstep(uHeight, uHeight - 0.6, p.y);
        float flicker = 0.65 + 0.35 * sin(uTime * (1.5 + aSeed.y * 3.0) + aSeed.x * 7.0);
        float nearFade = smoothstep(0.35, 1.6, -mv.z); // near-camera motes become big bokeh: keep them faint
        vAlpha = edge * flicker * nearFade;
        vEmber = aSeed.w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uDust;
      uniform vec3 uEmber;
      uniform float uEmberBoost;
      uniform float uOpacity;
      varying float vAlpha;
      varying float vEmber;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d);
        a *= a;
        vec3 col = mix(uDust * 0.55, uEmber * (1.6 + uEmberBoost * 2.5), vEmber);
        gl_FragColor = vec4(col * a * vAlpha * uOpacity, 1.0);
      }
    `,
  });
  const points = new Points(geo, mat);
  points.frustumCulled = false;
  return points;
}

/* ------------------------------------------------------------------ glossy floor (planar reflection) */
const GlossyFloorShader = {
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    uOpacity: { value: 1 },
    uGlow: { value: new Color(0.55, 0.33, 0.14) },
    uReflect: { value: 1.35 },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec3 vWorld;
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorld = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    uniform float uOpacity;
    uniform vec3 uGlow;
    uniform float uReflect;
    varying vec4 vUv;
    varying vec3 vWorld;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 uv = vUv.xy / vUv.w;
      float r = length(vWorld.xz);
      // blur grows away from the contact point, like a rough lacquered floor
      float blur = 0.0025 + 0.01 * smoothstep(0.0, 2.5, r);
      vec3 refl = texture2D(tDiffuse, uv).rgb * 0.2;
      refl += texture2D(tDiffuse, uv + vec2( blur, 0.0)).rgb * 0.1;
      refl += texture2D(tDiffuse, uv + vec2(-blur, 0.0)).rgb * 0.1;
      refl += texture2D(tDiffuse, uv + vec2(0.0,  blur)).rgb * 0.1;
      refl += texture2D(tDiffuse, uv + vec2(0.0, -blur)).rgb * 0.1;
      refl += texture2D(tDiffuse, uv + vec2( blur,  blur) * 1.8).rgb * 0.1;
      refl += texture2D(tDiffuse, uv + vec2(-blur,  blur) * 1.8).rgb * 0.1;
      refl += texture2D(tDiffuse, uv + vec2( blur, -blur) * 1.8).rgb * 0.1;
      refl += texture2D(tDiffuse, uv + vec2(-blur, -blur) * 1.8).rgb * 0.1;
      float pool = exp(-r * r * 0.45);
      float grain = hash(floor(vWorld.xz * 400.0)) * 0.04;
      vec3 base = color * (0.85 + grain) + uGlow * pool * 0.05;
      vec3 col = base + refl * uReflect * (0.35 + 0.65 * pool);
      float fade = 1.0 - smoothstep(1.2, 6.5, r);
      gl_FragColor = vec4(col, fade * uOpacity);
    }
  `,
};

/** Planar mirror (the three.js Reflector technique) whose reflection camera only sees layer 0. */
class GlossyReflector extends Mesh {
  constructor(geometry, { color, textureWidth = 512, textureHeight = 512, clipBias = 0, shader }) {
    super(geometry);
    this.isReflector = true;
    const reflectorPlane = new Plane();
    const normal = new Vector3();
    const reflectorWorld = new Vector3();
    const cameraWorld = new Vector3();
    const rotation = new Matrix4();
    const lookAt = new Vector3(0, 0, -1);
    const clipPlane = new Vector4();
    const view = new Vector3();
    const target = new Vector3();
    const q = new Vector4();
    const textureMatrix = new Matrix4();
    const virtualCamera = new PerspectiveCamera(); // layer 0 only: no wordmark in the reflection
    const renderTarget = new WebGLRenderTarget(textureWidth, textureHeight, { type: HalfFloatType });

    this.material = new ShaderMaterial({
      uniforms: UniformsUtils.clone(shader.uniforms),
      vertexShader: shader.vertexShader,
      fragmentShader: shader.fragmentShader,
    });
    this.material.uniforms.tDiffuse.value = renderTarget.texture;
    this.material.uniforms.color.value = new Color(color);
    this.material.uniforms.textureMatrix.value = textureMatrix;

    this.onBeforeRender = (renderer, scene, camera) => {
      reflectorWorld.setFromMatrixPosition(this.matrixWorld);
      cameraWorld.setFromMatrixPosition(camera.matrixWorld);
      rotation.extractRotation(this.matrixWorld);
      normal.set(0, 0, 1).applyMatrix4(rotation);
      view.subVectors(reflectorWorld, cameraWorld);
      if (view.dot(normal) > 0) return; // camera behind the mirror

      view.reflect(normal).negate().add(reflectorWorld);
      rotation.extractRotation(camera.matrixWorld);
      lookAt.set(0, 0, -1).applyMatrix4(rotation).add(cameraWorld);
      target.subVectors(reflectorWorld, lookAt).reflect(normal).negate().add(reflectorWorld);

      virtualCamera.position.copy(view);
      virtualCamera.up.set(0, 1, 0).applyMatrix4(rotation).reflect(normal);
      virtualCamera.lookAt(target);
      virtualCamera.far = camera.far;
      virtualCamera.updateMatrixWorld();
      virtualCamera.projectionMatrix.copy(camera.projectionMatrix);

      textureMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
      textureMatrix.multiply(virtualCamera.projectionMatrix).multiply(virtualCamera.matrixWorldInverse).multiply(this.matrixWorld);

      // oblique near-plane clipping so nothing below the floor leaks into the reflection
      reflectorPlane.setFromNormalAndCoplanarPoint(normal, reflectorWorld);
      reflectorPlane.applyMatrix4(virtualCamera.matrixWorldInverse);
      clipPlane.set(reflectorPlane.normal.x, reflectorPlane.normal.y, reflectorPlane.normal.z, reflectorPlane.constant);
      const pm = virtualCamera.projectionMatrix;
      q.x = (Math.sign(clipPlane.x) + pm.elements[8]) / pm.elements[0];
      q.y = (Math.sign(clipPlane.y) + pm.elements[9]) / pm.elements[5];
      q.z = -1.0;
      q.w = (1.0 + pm.elements[10]) / pm.elements[14];
      clipPlane.multiplyScalar(2.0 / clipPlane.dot(q));
      pm.elements[2] = clipPlane.x;
      pm.elements[6] = clipPlane.y;
      pm.elements[10] = clipPlane.z + 1.0 - clipBias;
      pm.elements[14] = clipPlane.w;

      this.visible = false;
      const current = renderer.getRenderTarget();
      const xr = renderer.xr.enabled;
      const shadow = renderer.shadowMap.autoUpdate;
      renderer.xr.enabled = false;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(renderTarget);
      renderer.state.buffers.depth.setMask(true);
      if (renderer.autoClear === false) renderer.clear();
      renderer.render(scene, virtualCamera);
      renderer.xr.enabled = xr;
      renderer.shadowMap.autoUpdate = shadow;
      renderer.setRenderTarget(current);
      if (camera.viewport !== undefined) renderer.state.viewport(camera.viewport);
      this.visible = true;
    };
    this.dispose = () => { renderTarget.dispose(); this.material.dispose(); };
  }
}

function radialShadowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(0,0,0,1)');
  grad.addColorStop(0.45, 'rgba(0,0,0,0.55)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

function createFloor({ resolution = 1024 } = {}) {
  const group = new Group();
  const reflector = new GlossyReflector(new CircleGeometry(8, 72), {
    textureWidth: resolution,
    textureHeight: resolution,
    clipBias: 0.002,
    color: new Color(0.021, 0.0202, 0.0192),
    shader: GlossyFloorShader,
  });
  reflector.rotation.x = -Math.PI / 2;
  reflector.material.transparent = true;
  reflector.material.depthWrite = false;
  reflector.renderOrder = -10;
  group.add(reflector);

  const tex = radialShadowTexture();
  const shadowMat = (opacity) => new MeshBasicMaterial({ map: tex, transparent: true, opacity, depthWrite: false, toneMapped: false });
  const contact = new Mesh(new PlaneGeometry(1.7, 1.25), shadowMat(0.75));
  contact.rotation.x = -Math.PI / 2;
  contact.position.y = 0.002;
  contact.renderOrder = -9;
  group.add(contact);

  const feet = [0, 1].map(() => {
    const m = new Mesh(new PlaneGeometry(0.42, 0.6), shadowMat(0.8));
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.003;
    m.renderOrder = -8;
    group.add(m);
    return m;
  });

  const tmp = new Vector3();
  let opacity = 1;
  return {
    group,
    reflector,
    updateFeet(bones) {
      bones.forEach((bone, i) => {
        bone.getWorldPosition(tmp);
        const lift = clamp((tmp.y - 0.12) / 0.2, 0, 1);
        feet[i].position.x = tmp.x;
        feet[i].position.z = tmp.z + 0.06;
        feet[i].material.opacity = 0.8 * (1 - lift * 0.75) * opacity;
        feet[i].scale.setScalar(1 + lift * 0.5);
      });
    },
    setOpacity(v) {
      opacity = v;
      reflector.material.uniforms.uOpacity.value = v;
      contact.material.opacity = 0.75 * v;
      reflector.visible = v > 0.01;
    },
  };
}

/* ------------------------------------------------------------------ backdrop: warm glow behind the body + light shaft */
function createBackdrop() {
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const mat = new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uRes: { value: new Vector2(1, 1) },
      uGlowPos: { value: new Vector2(0.5, 0.55) },
      uGlowColor: { value: new Color(0.5, 0.42, 0.32) },
      uBase: { value: new Color(0.0235, 0.0226, 0.0214) },
      uTime: { value: 0 },
      uIntensity: { value: 1 },
    },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec2 uRes;
      uniform vec2 uGlowPos;
      uniform vec3 uGlowColor;
      uniform vec3 uBase;
      uniform float uTime;
      uniform float uIntensity;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
      }
      void main() {
        vec2 uv = gl_FragCoord.xy / uRes;
        float aspect = uRes.x / uRes.y;
        vec2 d = (uv - uGlowPos) * vec2(aspect, 1.0);
        float glow = exp(-dot(d, d) * 3.2) * 0.022 + exp(-dot(d, d) * 0.9) * 0.008;
        // slow, faint light shaft from the upper right
        vec2 q = (uv - vec2(0.82, 1.05)) * vec2(aspect, 1.0);
        float along = dot(q, normalize(vec2(-0.55, -1.0)));
        float across = dot(q, normalize(vec2(1.0, -0.55)));
        float shaft = exp(-across * across * 24.0) * smoothstep(1.4, 0.0, along) * smoothstep(-0.1, 0.25, along);
        shaft *= 0.5 + 0.5 * noise(vec2(across * 6.0, along * 2.0 - uTime * 0.05));
        float vig = smoothstep(1.25, 0.15, length((uv - 0.5) * vec2(aspect * 0.75, 1.0)));
        vec3 col = uBase * (0.78 + 0.34 * vig);
        col += uGlowColor * (glow + shaft * 0.012) * uIntensity;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  return mesh;
}

/* ------------------------------------------------------------------ the wordmark, drawn in WebGL behind the character
   Each DOM letter is rasterised into an atlas and drawn as a screen-space quad that tracks the
   letter's live layout (including its GSAP reveal and the page scroll), clipped to the line box. */
const STRETCH = [
  [50, 'ultra-condensed'], [62.5, 'extra-condensed'], [75, 'condensed'], [87.5, 'semi-condensed'],
  [100, 'normal'], [112.5, 'semi-expanded'], [125, 'expanded'], [150, 'extra-expanded'], [200, 'ultra-expanded'],
];
const stretchKeyword = (v) => {
  const n = parseFloat(v) || 100;
  return STRETCH.reduce((best, s) => (Math.abs(s[0] - n) < Math.abs(best[0] - n) ? s : best))[1];
};

const letterMaterial = (atlas) => new ShaderMaterial({
  depthTest: false,
  depthWrite: false,
  blending: CustomBlending,
  blendSrc: SrcAlphaFactor,
  blendDst: OneMinusSrcAlphaFactor,
  uniforms: {
    uAtlas: { value: atlas },
    uRect: { value: new Vector4() },
    uUV: { value: new Vector4() },
    uView: { value: new Vector2(1, 1) },
    uColor: { value: new Color() },
    uOpacity: { value: 1 },
  },
  vertexShader: /* glsl */ `
    uniform vec4 uRect;
    uniform vec2 uView;
    varying vec2 vUv;
    void main() {
      vUv = uv;
      vec2 css = uRect.xy + vec2(uv.x, 1.0 - uv.y) * uRect.zw;
      gl_Position = vec4(css.x / uView.x * 2.0 - 1.0, 1.0 - css.y / uView.y * 2.0, 0.0, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D uAtlas;
    uniform vec4 uUV;
    uniform vec3 uColor;
    uniform float uOpacity;
    varying vec2 vUv;
    void main() {
      vec2 st = vec2(mix(uUV.x, uUV.z, vUv.x), mix(uUV.y, uUV.w, 1.0 - vUv.y));
      gl_FragColor = vec4(uColor, texture2D(uAtlas, st).a * uOpacity);
    }
  `,
});

export class GLWordmark {
  constructor({ wordmark, line, chars }) {
    this.wordmark = wordmark;
    this.line = line;
    this.chars = chars;
    this.group = new Group();
    this.letters = [];
    this.geometry = new PlaneGeometry(1, 1);
    this.texture = null;
  }

  build(ratio = 1) {
    for (const l of this.letters) { this.group.remove(l.mesh); l.mesh.material.dispose(); }
    this.texture?.dispose();
    this.letters = [];

    const probe = document.createElement('span');
    probe.style.color = 'var(--wordmark, rgba(7, 6, 5, 0.9))';
    document.body.append(probe);
    const css = getComputedStyle(probe).color || 'rgba(7, 6, 5, 0.9)';
    probe.remove();
    const alphaMatch = /rgba?\([^)]*,\s*([\d.]+)\s*\)/.exec(css);
    this.color = new Color().setStyle(css.replace(/rgba\(([^,]+),([^,]+),([^,]+),[^)]+\)/, 'rgb($1,$2,$3)'));
    this.alpha = alphaMatch ? parseFloat(alphaMatch[1]) : 1;

    const items = this.chars.map((el) => {
      const s = getComputedStyle(el);
      const size = parseFloat(s.fontSize);
      const pad = size * 0.3;
      return {
        el, s, size, pad, text: el.textContent,
        x: el.offsetLeft - pad,
        y: el.offsetTop - pad,
        w: el.offsetWidth + pad * 2,
        h: el.offsetHeight + pad * 2,
        boxH: el.offsetHeight,
      };
    });
    const width = Math.ceil(items.reduce((sum, it) => sum + it.w + 4, 0) * ratio);
    const height = Math.ceil(Math.max(...items.map((it) => it.h)) * ratio);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, width);
    canvas.height = Math.max(1, height);
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff';
    g.textBaseline = 'alphabetic';
    let x = 0;
    for (const it of items) {
      const { s } = it;
      g.font = `${s.fontStyle} ${s.fontWeight} ${it.size * ratio}px ${s.fontFamily}`;
      if ('fontStretch' in g) g.fontStretch = stretchKeyword(s.fontStretch);
      const m = g.measureText(it.text);
      const asc = m.fontBoundingBoxAscent ?? m.actualBoundingBoxAscent;
      const desc = m.fontBoundingBoxDescent ?? m.actualBoundingBoxDescent;
      const baseline = (it.boxH * ratio - (asc + desc)) / 2 + asc;
      g.fillText(it.text, x + it.pad * ratio, it.pad * ratio + baseline);
      it.uv = [x / canvas.width, 0, (x + it.w * ratio) / canvas.width, (it.h * ratio) / canvas.height];
      x += (it.w + 4) * ratio;
    }
    this.texture = new CanvasTexture(canvas);
    this.texture.flipY = false;
    this.texture.colorSpace = '';
    this.texture.generateMipmaps = false;
    this.texture.minFilter = LinearFilter;

    for (const it of items) {
      const mesh = new Mesh(this.geometry, letterMaterial(this.texture));
      mesh.frustumCulled = false;
      mesh.renderOrder = -999; // after the backdrop, before the floor and the character
      mesh.layers.set(2); // not in the aura mask, not in the floor reflection
      mesh.material.uniforms.uColor.value.copy(this.color);
      this.group.add(mesh);
      this.letters.push({ ...it, mesh });
    }
  }

  update(viewW, viewH, opacity = 1) {
    if (!this.letters.length) return;
    const box = this.wordmark.getBoundingClientRect();
    const line = this.line.getBoundingClientRect();
    const visible = line.bottom > 0 && line.top < viewH;
    this.group.visible = visible;
    if (!visible) return;
    for (const l of this.letters) {
      const u = l.mesh.material.uniforms;
      const yPercent = Number(gsap.getProperty(l.el, 'yPercent')) || 0;
      const x0 = box.left + l.x;
      const y0 = box.top + l.y + (yPercent / 100) * l.boxH;
      const cx0 = Math.max(x0, line.left);
      const cx1 = Math.min(x0 + l.w, line.right);
      const cy0 = Math.max(y0, line.top);
      const cy1 = Math.min(y0 + l.h, line.bottom);
      if (cx1 <= cx0 || cy1 <= cy0) { l.mesh.visible = false; continue; }
      l.mesh.visible = true;
      u.uRect.value.set(cx0, cy0, cx1 - cx0, cy1 - cy0);
      const [a, b, c, d] = l.uv;
      u.uUV.value.set(
        a + ((cx0 - x0) / l.w) * (c - a),
        b + ((cy0 - y0) / l.h) * (d - b),
        a + ((cx1 - x0) / l.w) * (c - a),
        b + ((cy1 - y0) / l.h) * (d - b),
      );
      u.uView.value.set(viewW, viewH);
      u.uOpacity.value = this.alpha * opacity;
    }
  }
}

/* ------------------------------------------------------------------ lighting moods: calm → enraged (Space) */
const MOODS = [
  {
    key: [0xffc27a, 3.6], rim: [0xff8a3d, 4.6], rim2: [0xffb070, 1.8], fill: [0x4a6aa0, 0.5],
    hemi: 0.3, glow: new Color(0.5, 0.42, 0.32), dust: new Color(1, 0.78, 0.5), ember: 0, env: 0.16,
    aura: { inner: new Color(0.9, 0.24, 0.06), outer: new Color(0.22, 0.012, 0.008), intensity: 0.42, flame: 0.9, haze: 0.003 },
  },
  {
    key: [0xff5a36, 2.9], rim: [0xff2a10, 6.0], rim2: [0xff6a3a, 2.4], fill: [0x3a2440, 0.45],
    hemi: 0.32, glow: new Color(0.8, 0.1, 0.04), dust: new Color(1, 0.45, 0.3), ember: 1, env: 0.12,
    aura: { inner: new Color(1, 0.13, 0.04), outer: new Color(0.4, 0, 0.06), intensity: 1, flame: 1.45, haze: 0.006 },
  },
];
const LIGHT_KEYS = ['key', 'rim', 'rim2', 'fill'];
for (const m of MOODS) for (const k of LIGHT_KEYS) m[k][0] = new Color(m[k][0]);

/* ------------------------------------------------------------------ the scene */
export class HeroScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.scene = new Scene();
    this.camera = new PerspectiveCamera(30, 1, 0.05, 60);
    this.camera.position.set(0, 1.4, 3);
    this.camera.layers.enable(2); // wordmark layer
    this.state = {
      progress: 0, smooth: 0,
      pointer: new Vector2(), pointerSmooth: new Vector2(),
      reveal: 0, mood: 0, moodTarget: 0, glitch: 0,
    };
    this.lowPower = isLowPower(this.renderer);
    this.pixelRatioCap = this.lowPower ? 0.5 : 1.75;
    this.active = true;
    this.time = 0;
    this._cam = {};
    this._glowTarget = new Vector2(0.5, 0.6);
    this._v = new Vector3();
    this._frameTimes = [];
    this.#build();
    this.post = createHeroPost(this.renderer, this.scene, this.camera, { lite: this.lowPower });
    this.resize();
  }

  #build() {
    const { scene, renderer } = this;
    const pmrem = new PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = MOODS[0].env;
    pmrem.dispose();

    this.backdrop = createBackdrop();
    scene.add(this.backdrop);
    this.hemi = new HemisphereLight(0x3a3128, 0x050404, MOODS[0].hemi);
    scene.add(this.hemi);

    const light = (pos) => {
      const l = new DirectionalLight(0xffffff, 1);
      l.position.set(...pos);
      l.target.position.set(0, 1, 0);
      scene.add(l, l.target);
      return l;
    };
    this.lights = {
      key: light([2.4, 3.8, 2.6]),
      rim: light([-2.6, 2.8, -3]),
      rim2: light([2.8, 2.2, -2.4]),
      fill: light([-3, 1, 2.6]),
    };
    this.floor = createFloor();
    scene.add(this.floor.group);
    this.dust = createDust();
    scene.add(this.dust);
  }

  async load(url, onProgress) {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const gltf = isEmbedded(url)
      ? await loader.parseAsync(await assetBuffer(url), '')
      : await loader.loadAsync(url, (e) => { if (e.total) onProgress?.(e.loaded / e.total); });
    const root = gltf.scene;
    root.traverse((o) => {
      if (o.isSkinnedMesh) {
        o.frustumCulled = false;
        o.material.envMapIntensity = 1;
        o.layers.enable(1); // the aura mask renders layer 1
      }
    });
    this.character = root;
    this.scene.add(root);
    this.walk = new WalkCycle(root);
    this.walk.time = 0.35;
    this.bones = this.walk.bones;
    this.footBones = [this.bones.LeftFoot, this.bones.RightFoot];
    this.walk.update(0);
    await this.renderer.compileAsync(this.scene, this.camera);
    onProgress?.(1);
  }

  attachWordmark(wordmark) {
    this.wordmark = wordmark;
    wordmark.build(this.pixelRatio);
    this.scene.add(wordmark.group);
  }

  setProgress(p) { this.state.progress = clamp(p, 0, 1); }
  setPointer(x, y) { this.state.pointer.set(x, y); }
  setMood(enraged) { this.state.moodTarget = enraged ? 1 : 0; this.state.glitch = 1; }
  setActive(on) {
    this.active = on;
    if (on) { this.lastTick = performance.now(); this._lastFrame = undefined; this._frameTimes.length = 0; }
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    if (!w || !h) return;
    this.width = w;
    this.height = h;
    const ratio = Math.min(window.devicePixelRatio || 1, w < 760 ? Math.min(1.5, this.pixelRatioCap) : this.pixelRatioCap);
    this.pixelRatio = ratio;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.post.setSize(w, h, ratio);
    this.backdrop.material.uniforms.uRes.value.set(w * ratio, h * ratio);
    this.dust.material.uniforms.uScale.value = h * ratio * 0.0125;
    this.wordmark?.build(ratio);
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
    s.smooth += (s.progress - s.smooth) * (1 - Math.exp(-dt * 5));
    s.pointerSmooth.lerp(s.pointer, 1 - Math.exp(-dt * 2.5));
    s.mood += (s.moodTarget - s.mood) * (1 - Math.exp(-dt * 3.2));
    s.glitch = Math.max(0, s.glitch - dt * 2.4);
    this.walk?.update(dt);
    this.#updateCamera();
    this.#updateLook(dt);
    this.wordmark?.update(this.width, this.height);
    this.post.render(this.time);
    this.#adaptQuality();
  }

  #updateCamera() {
    const s = this.state;
    const cam = this.camera;
    const k = sampleCamera(s.smooth, this._cam);
    const portrait = clamp((1.15 - this.width / this.height) / 0.65, 0, 1);
    const fov = lerp(30, 40, portrait);
    if (Math.abs(cam.fov - fov) > 0.01) cam.fov = fov;
    const t = this.time;
    const theta = degToRad(k.theta + s.pointerSmooth.x * 2.2 + Math.sin(t * 0.31) * 0.5);
    const radius = k.radius * lerp(1, 1.32, portrait);
    const y = k.y - s.pointerSmooth.y * 0.05 + Math.sin(t * 0.47) * 0.012; // a slow handheld breath
    cam.position.set(Math.sin(theta) * radius, y, Math.cos(theta) * radius);
    cam.lookAt(0, k.ty, 0);
    const shift = k.shift * (1 - portrait);
    cam.setViewOffset(this.width, this.height, (-shift * this.width) / 2, 0, this.width, this.height);
  }

  #updateLook(dt) {
    const s = this.state;
    const m = s.mood;
    const r = s.reveal;
    const [calm, rage] = MOODS;
    for (const key of LIGHT_KEYS) {
      const l = this.lights[key];
      l.color.lerpColors(calm[key][0], rage[key][0], m);
      l.intensity = lerp(calm[key][1], rage[key][1], m) * r;
    }
    this.hemi.intensity = lerp(calm.hemi, rage.hemi, m) * (0.25 + 0.75 * r);
    this.scene.environmentIntensity = lerp(calm.env, rage.env, m) * r;

    // the backdrop glow follows the character's chest on screen
    const bu = this.backdrop.material.uniforms;
    if (this.bones) {
      this.bones.Chest.getWorldPosition(this._v).project(this.camera);
      this._glowTarget.set(this._v.x * 0.5 + 0.5, this._v.y * 0.5 + 0.5);
    }
    bu.uGlowPos.value.lerp(this._glowTarget, 1 - Math.exp(-dt * 4));
    bu.uGlowColor.value.copy(calm.glow).lerp(rage.glow, m);
    bu.uIntensity.value = r;
    bu.uTime.value = this.time;

    const du = this.dust.material.uniforms;
    du.uTime.value = this.time;
    du.uEmberBoost.value = lerp(calm.ember, rage.ember, m);
    du.uDust.value.copy(calm.dust).lerp(rage.dust, m);
    du.uOpacity.value = r;

    // the floor fades in once the camera drops low enough to see it
    this.floor.setOpacity(smoothstep(s.smooth, 0.36, 0.56) * r);
    if (this.footBones) this.floor.updateFeet(this.footBones);

    const lu = this.post.lens.uniforms;
    lu.uGlitch.value = s.glitch * s.glitch;
    lu.uCA.value = 0.0022 + m * 0.0012;
    this.post.bloom.strength = lerp(0.32, 0.48, m);

    const au = this.post.aura.uniforms;
    au.uInner.value.lerpColors(calm.aura.inner, rage.aura.inner, m);
    au.uOuter.value.lerpColors(calm.aura.outer, rage.aura.outer, m);
    const burst = 1 + s.glitch * 1.5;
    au.uIntensity.value = lerp(calm.aura.intensity, rage.aura.intensity, m) * r * burst;
    au.uFlame.value = lerp(calm.aura.flame, rage.aura.flame, m);
    au.uHaze.value = lerp(calm.aura.haze, rage.aura.haze, m);
  }

  /** Drop the pixel ratio if the frame rate stays low. */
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

/* ------------------------------------------------------------------ chapter copy: lines flip in, dim, then flip out */
export class Chapter {
  constructor(el, { enter, dim, exit }) {
    this.el = el;
    this.enter = enter;
    this.dim = dim;
    this.exit = exit;
    this.state = 'hidden';
    this.index = el.querySelector('.chapter__index');
    this.lines = [...el.querySelectorAll('.chapter__line')];
    this.colors = this.lines.map((l) => getComputedStyle(l).color);
    gsap.set(this.lines, { transformPerspective: 520, transformOrigin: '0% 50% -12px', opacity: 0 });
    gsap.set(this.index, { opacity: 0 });
  }

  update(p) {
    let next = 'hidden';
    if (p >= this.enter && p < this.exit) next = p >= this.dim ? 'dimmed' : 'active';
    if (next === this.state) return;
    const prev = this.state;
    this.state = next;
    this.tl?.kill();
    const tl = (this.tl = gsap.timeline());
    const dimmed = next === 'dimmed';
    const look = { opacity: dimmed ? 0.55 : 1, color: (i) => (dimmed ? '#6d6861' : this.colors[i]) };
    if (next !== 'hidden' && prev === 'hidden') {
      gsap.set(this.el, { visibility: 'visible' });
      tl.fromTo(this.index, { opacity: 0, x: -6 }, { opacity: dimmed ? 0.4 : 1, x: 0, duration: 0.5, ease: 'power2.out' }, 0);
      tl.fromTo(
        this.lines,
        { rotateX: -92, rotateZ: 4, y: 10, opacity: 0, color: '#4a4640' },
        { rotateX: 0, rotateZ: 0, y: 0, ...look, duration: 0.75, ease: 'power3.out', stagger: 0.075 },
        0.05,
      );
    } else if (next === 'hidden') {
      tl.to(this.lines, { rotateX: 75, rotateZ: -2, y: -6, opacity: 0, duration: 0.4, stagger: 0.035, ease: 'power2.in' }, 0);
      tl.to(this.index, { opacity: 0, duration: 0.3 }, 0);
      tl.set(this.el, { visibility: 'hidden' });
    } else {
      tl.to(this.lines, { ...look, duration: 0.5, stagger: 0.025, ease: 'power2.out' }, 0);
      tl.to(this.index, { opacity: dimmed ? 0.4 : 1, duration: 0.5 }, 0);
    }
  }
}
