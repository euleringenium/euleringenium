import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/* ------------------------------------------------------------------ *
 *  Cinematic finishing pass:
 *  - depth-driven bokeh (golden-angle spiral gather with circle-of-confusion)
 *  - speed radial streak while boosting
 *  - teal/magenta split-tone, saturation, vignette, film grain
 *  - flash punch for impacts
 * ------------------------------------------------------------------ */
const DofShader = {
  name: 'CinematicDofShader',
  uniforms: {
    tDiffuse: { value: null },
    tDepth: { value: null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uNear: { value: 0.1 },
    uFar: { value: 300 },
    uFocus: { value: 8.0 },
    uFocusMin: { value: 1.15 },
    uStrength: { value: 1.9 },
    uMaxBlur: { value: 7.5 },
    uTime: { value: 0 },
    uSpeed: { value: 0 },
    uVignette: { value: 1.0 },
    uFlash: { value: new THREE.Vector4(1, 0.3, 0.1, 0) },
    uLetterbox: { value: 0.0 },
    uExposure: { value: 1.0 },
    uDofOn: { value: 1.0 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */`
    precision highp float;
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform vec2 uResolution;
    uniform float uNear, uFar, uFocus, uFocusMin, uStrength, uMaxBlur, uTime, uSpeed, uVignette, uLetterbox, uExposure, uDofOn;
    uniform vec4 uFlash;
    varying vec2 vUv;

    float linearDepth(float z) {
      float ndc = z * 2.0 - 1.0;
      return (2.0 * uNear * uFar) / (uFar + uNear - ndc * (uFar - uNear));
    }
    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }
    void main() {
      vec2 uv = vUv;
      float rawDepth = texture2D(tDepth, uv).x;
      float depth = linearDepth(rawDepth);
      float diff = depth - uFocus;
      // near-sighted bokeh; defocus begins just outside the rider's plane
      float coc = clamp((abs(diff) - uFocusMin) * uStrength, 0.0, uMaxBlur) * uDofOn;
      // near field blooms slightly faster than far field
      coc *= diff < 0.0 ? 1.3 : 1.0;
      coc *= smoothstep(0.0, 0.5, abs(diff));
      vec2 px = 1.0 / uResolution;

      vec3 color = texture2D(tDiffuse, uv).rgb;
      if (coc > 0.35) {
        vec3 sum = color * 1.3;
        float wsum = 1.3;
        // golden-angle spiral gather, weighted slightly toward bright bokeh
        for (int i = 0; i < 12; i++) {
          float fi = float(i);
          float a = fi * 2.39996323 + 0.35;
          float r = sqrt((fi + 0.5) / 12.0) * coc;
          vec2 off = vec2(cos(a), sin(a)) * r * px;
          vec3 s = texture2D(tDiffuse, uv + off).rgb;
          float w = 1.0 + smoothstep(1.0, 4.0, dot(s, vec3(0.2126, 0.7152, 0.0722))) * 0.9;
          sum += s * w; wsum += w;
        }
        color = sum / wsum;
      }

      // boost zoom blur (only toward the frame edges)
      if (uSpeed > 0.001) {
        vec2 dir = uv - 0.5;
        float edge = smoothstep(0.16, 0.62, length(dir));
        vec3 acc = color; float ws = 1.0;
        for (int i = 1; i <= 5; i++) {
          float k = float(i) * 0.012 * uSpeed * (0.35 + edge);
          acc += texture2D(tDiffuse, uv - dir * k).rgb; ws += 1.0;
        }
        color = mix(color, acc / ws, edge * 0.78);
      }

      // film grade: cool shadows, warm highlights, gentle contrast
      color *= uExposure;
      float lum = dot(color, vec3(0.2126, 0.7152, 0.0722));
      color = mix(vec3(lum), color, 1.12);
      vec3 shadowTint = vec3(0.88, 0.97, 1.16);
      vec3 highTint = vec3(1.06, 1.0, 0.93);
      vec3 tint = mix(shadowTint, highTint, smoothstep(0.02, 0.75, lum));
      color *= tint;
      color = max(vec3(0.0), (color - 0.18) * 1.05 + 0.18);
      color += vec3(0.004, 0.006, 0.018);                   // lifted navy blacks

      // vignette
      vec2 q = uv - 0.5;
      float vig = smoothstep(1.0, 0.34, length(q * vec2(1.02, 1.12)));
      color *= mix(1.0, 0.56 + 0.44 * vig, uVignette);

      // impact flash
      color += uFlash.rgb * uFlash.a * (0.55 + 0.45 * (1.0 - vig));

      // grain
      float g = hash12(gl_FragCoord.xy + fract(uTime) * 731.0) - 0.5;
      color += g * 0.024 * (0.35 + 0.65 * smoothstep(0.0, 0.5, lum));

      // optional soft letterbox
      float bar = smoothstep(0.0, 0.035, uv.y - uLetterbox * 0.5) * smoothstep(0.0, 0.035, 1.0 - uv.y - uLetterbox * 0.5);
      color *= mix(1.0, bar, step(0.0001, uLetterbox));

      gl_FragColor = vec4(max(color, 0.0), 1.0);
    }
  `,
};

export class PostFX {
  constructor(renderer, scene, camera) {
    this.renderer = renderer; this.scene = scene; this.camera = camera;
    this.composer = new EffectComposer(renderer);
    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);
    // attach depth textures to both ping-pong buffers so every frame has scene depth
    for (const rt of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      if (!rt.depthTexture) {
        const dt = new THREE.DepthTexture(rt.width, rt.height);
        dt.minFilter = THREE.NearestFilter; dt.magFilter = THREE.NearestFilter;
        rt.depthTexture = dt;
      }
    }
    this.dofPass = new ShaderPass(DofShader);
    this.dofPass.uniforms.tDepth.value = this.composer.readBuffer.depthTexture;
    this.composer.addPass(this.dofPass);
    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);
    this.uniforms = this.dofPass.uniforms;
    this.uniforms.uNear.value = camera.near;
    this.uniforms.uFar.value = camera.far;
    const size = renderer.getSize(new THREE.Vector2());
    this.resize(size.x, size.y);
  }

  /** w, h are CSS pixels (the composer applies the renderer pixel ratio itself). */
  resize(w, h) {
    this.composer.setSize(w, h);
    const rt = this.composer.renderTarget1;
    this.uniforms.uResolution.value.set(rt.width, rt.height);
  }

  render(dt) {
    this.uniforms.tDepth.value = this.composer.readBuffer.depthTexture;
    this.composer.render(dt);
  }
}
