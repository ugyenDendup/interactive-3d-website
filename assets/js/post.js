// Shared post-processing: demonic aura, bloom, lens (chromatic aberration + glitch + vignette), film grain.
import {
  Color, HalfFloatType, MeshBasicMaterial, ShaderMaterial, UniformsUtils, Vector2, WebGLRenderTarget,
} from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/** Software renderers (SwiftShader, llvmpipe…) get a lighter pipeline and a lower pixel ratio. */
export function isLowPower(renderer) {
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
  } catch {
    return false;
  }
}

const quadVertex = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;

const hashGLSL = /* glsl */ `
  float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
`;

const BlurShader = {
  uniforms: { tMap: { value: null }, uDir: { value: new Vector2() } },
  vertexShader: quadVertex,
  fragmentShader: /* glsl */ `
    uniform sampler2D tMap;
    uniform vec2 uDir;
    varying vec2 vUv;
    void main() {
      // 9-tap Gaussian folded into 5 linear samples
      vec4 s = texture2D(tMap, vUv) * 0.2270270270;
      s += texture2D(tMap, vUv + uDir * 1.3846153846) * 0.3162162162;
      s += texture2D(tMap, vUv - uDir * 1.3846153846) * 0.3162162162;
      s += texture2D(tMap, vUv + uDir * 3.2307692308) * 0.0702702703;
      s += texture2D(tMap, vUv - uDir * 3.2307692308) * 0.0702702703;
      gl_FragColor = s;
    }
  `,
};

const AuraShader = {
  uniforms: {
    tDiffuse: { value: null },
    tNear: { value: null },
    tFar: { value: null },
    uTime: { value: 0 },
    uAspect: { value: 1 },
    uIntensity: { value: 0 },
    uFlame: { value: 1 },
    uHaze: { value: 0.004 },
    uInner: { value: new Color() },
    uOuter: { value: new Color() },
  },
  vertexShader: quadVertex,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tNear;
    uniform sampler2D tFar;
    uniform float uTime;
    uniform float uAspect;
    uniform float uIntensity;
    uniform float uFlame;
    uniform float uHaze;
    uniform vec3 uInner;
    uniform vec3 uOuter;
    varying vec2 vUv;

    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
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

    void main() {
      vec2 uv = vUv;
      vec2 q = vec2(uv.x * uAspect, uv.y);
      float t = uTime;
      float n1 = fbm(q * 4.0 + vec2(0.0, -t * 0.55));
      float n2 = fbm(q * 7.5 + vec2(5.2, -t * 1.15));
      float n3 = fbm(q * 13.0 + vec2(1.7, -t * 1.9));

      // sample the glow from below the pixel so it streams upwards like flames
      vec2 lift = vec2((n1 - 0.5) * 0.03, -(0.006 + n2 * 0.045) * uFlame);
      float nearG = texture2D(tNear, uv + lift).r;
      float farG = texture2D(tFar, uv + lift * 1.9 + vec2((n3 - 0.5) * 0.02, 0.0)).r;
      float inside = smoothstep(0.42, 0.88, texture2D(tNear, uv).r);

      float aura = nearG * 0.6 + farG * 0.75;
      float tongues = smoothstep(0.34, 0.8, n2 * 0.65 + n3 * 0.45);
      aura *= 0.2 + 1.3 * tongues;
      aura *= 1.0 - inside;                // glow around the body, not painted over it
      aura = pow(max(aura, 0.0), 1.15);

      // heat haze where the aura is strong
      vec2 haze = (vec2(n2, n3) - 0.5) * uHaze * smoothstep(0.02, 0.4, aura) * min(uIntensity, 1.0);
      vec3 col = texture2D(tDiffuse, uv + haze).rgb;

      float heat = smoothstep(0.08, 0.75, aura);
      col += mix(uOuter, uInner, heat) * aura * uIntensity;
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

/**
 * Renders the character (layer 1) as a white silhouette, blurs it twice (near and far halo),
 * then composites licking flames around the silhouette.
 */
export class AuraPass extends Pass {
  constructor(scene, camera) {
    super();
    this.scene = scene;
    this.camera = camera;
    const rt = () => new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
    this.maskRT = new WebGLRenderTarget(1, 1, { type: HalfFloatType });
    this.nearA = rt();
    this.nearB = rt();
    this.farA = rt();
    this.farB = rt();
    this.maskMaterial = new MeshBasicMaterial({ color: 0xffffff });
    this.blur = new ShaderMaterial({ ...BlurShader, uniforms: UniformsUtils.clone(BlurShader.uniforms), depthTest: false, depthWrite: false });
    this.composite = new ShaderMaterial({ ...AuraShader, uniforms: UniformsUtils.clone(AuraShader.uniforms), depthTest: false, depthWrite: false });
    this.uniforms = this.composite.uniforms;
    this.quad = new FullScreenQuad();
    this._clear = new Color();
  }

  setSize(w, h) {
    this.maskRT.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));
    for (const rt of [this.nearA, this.nearB]) rt.setSize(Math.max(1, w >> 2), Math.max(1, h >> 2));
    for (const rt of [this.farA, this.farB]) rt.setSize(Math.max(1, w >> 3), Math.max(1, h >> 3));
    this.uniforms.uAspect.value = w / h;
  }

  #blur(src, tmp, dst, spread) {
    const r = this.renderer;
    const { uDir, tMap } = this.blur.uniforms;
    this.quad.material = this.blur;
    tMap.value = src.texture;
    uDir.value.set(spread / tmp.width, 0);
    r.setRenderTarget(tmp);
    this.quad.render(r);
    tMap.value = tmp.texture;
    uDir.value.set(0, spread / dst.height);
    r.setRenderTarget(dst);
    this.quad.render(r);
  }

  render(renderer, writeBuffer, readBuffer) {
    this.renderer = renderer;
    const u = this.uniforms;
    if (u.uIntensity.value > 0.001) {
      const { camera, scene } = this;
      const mask = camera.layers.mask;
      const override = scene.overrideMaterial;
      const bg = scene.background;
      renderer.getClearColor(this._clear);
      const alpha = renderer.getClearAlpha();
      camera.layers.set(1);
      scene.overrideMaterial = this.maskMaterial;
      scene.background = null;
      renderer.setRenderTarget(this.maskRT);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(scene, camera);
      camera.layers.mask = mask;
      scene.overrideMaterial = override;
      scene.background = bg;
      renderer.setClearColor(this._clear, alpha);
      this.#blur(this.maskRT, this.nearA, this.nearB, 1.6);
      this.#blur(this.nearB, this.farA, this.farB, 2.4);
    }
    u.tDiffuse.value = readBuffer.texture;
    u.tNear.value = this.nearB.texture;
    u.tFar.value = this.farB.texture;
    this.quad.material = this.composite;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  dispose() {
    for (const rt of [this.maskRT, this.nearA, this.nearB, this.farA, this.farB]) rt.dispose();
    this.maskMaterial.dispose();
    this.blur.dispose();
    this.composite.dispose();
    this.quad.dispose();
  }
}

export const LensShader = {
  uniforms: {
    tDiffuse: { value: null },
    uCA: { value: 0.0022 },
    uGlitch: { value: 0 },
    uTime: { value: 0 },
    uVignette: { value: 0.28 },
  },
  vertexShader: quadVertex,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uCA;
    uniform float uGlitch;
    uniform float uTime;
    uniform float uVignette;
    varying vec2 vUv;
    ${hashGLSL}
    void main() {
      vec2 uv = vUv;
      if (uGlitch > 0.001) {
        float band = floor(uv.y * 38.0 + floor(uTime * 24.0) * 7.0);
        float r = hash(vec2(band, floor(uTime * 24.0)));
        uv.x += (r - 0.5) * 0.08 * uGlitch * step(0.62, r);
      }
      vec2 dir = uv - 0.5;
      float d2 = dot(dir, dir);
      vec2 off = dir * (uCA + uGlitch * 0.025) * (0.35 + d2 * 3.0);
      vec3 col;
      col.r = texture2D(tDiffuse, uv + off).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - off).b;
      float vig = smoothstep(0.98, 0.2, length(dir * vec2(1.0, 0.82)));
      col *= mix(1.0 - uVignette, 1.0, vig);
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export const GrainShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uAmount: { value: 0.085 },
    uRes: { value: new Vector2(1, 1) },
    uDots: { value: 0.035 },
  },
  vertexShader: quadVertex,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uAmount;
    uniform vec2 uRes;
    uniform float uDots;
    varying vec2 vUv;
    ${hashGLSL}
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec2 px = vUv * uRes;
      float n = hash(px + fract(uTime * 13.37) * 517.0) - 0.5;
      float lum = dot(c.rgb, vec3(0.299, 0.587, 0.114));
      c.rgb += n * uAmount * (0.35 + 0.65 * (1.0 - lum));
      // dot screen that only shows on lit surfaces
      float dots = 0.5 + 0.5 * sin(px.x * 1.9) * sin(px.y * 1.9);
      c.rgb *= 1.0 - uDots * dots * smoothstep(0.05, 0.6, lum);
      gl_FragColor = c;
    }
  `,
};

/** The hero pipeline: scene → aura → bloom → lens → output (tone map + sRGB) → SMAA → grain. */
export function createHeroPost(renderer, scene, camera, { samples = 0, lite = false } = {}) {
  const size = renderer.getDrawingBufferSize(new Vector2());
  const composer = new EffectComposer(renderer, new WebGLRenderTarget(size.x, size.y, { type: HalfFloatType, samples }));
  composer.addPass(new RenderPass(scene, camera));
  const aura = new AuraPass(scene, camera);
  composer.addPass(aura);
  const bloom = new UnrealBloomPass(new Vector2(size.x / 2, size.y / 2), 0.32, 0.65, 0.82);
  composer.addPass(bloom);
  const lens = new ShaderPass(LensShader);
  composer.addPass(lens);
  composer.addPass(new OutputPass());
  if (!lite) composer.addPass(new SMAAPass());
  const grain = new ShaderPass(GrainShader);
  composer.addPass(grain);

  return {
    composer, aura, bloom, lens, grain,
    setSize(w, h, ratio) {
      composer.setPixelRatio(ratio);
      composer.setSize(w, h);
      bloom.resolution.set((w * ratio) / 2, (h * ratio) / 2);
      grain.uniforms.uRes.value.set(w * ratio, h * ratio);
    },
    render(time) {
      aura.uniforms.uTime.value = time;
      lens.uniforms.uTime.value = time;
      grain.uniforms.uTime.value = time;
      composer.render();
    },
  };
}
