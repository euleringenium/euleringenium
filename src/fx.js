import * as THREE from 'three';

/* ------------------------------------------------------------------ *
 *  FX — raymarched volumetric explosions, soil debris, sparks, dust
 *  and shockwaves.  Explosions are true 3D volumes, not billboard balloons.
 * ------------------------------------------------------------------ */

const VOL_VERT = /* glsl */`
varying vec3 vLocal;
void main() {
  vLocal = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const VOL_FRAG = /* glsl */`
precision highp float;
uniform vec3 uCamLocal;
uniform vec3 uSmokeA, uSmokeB, uDust, uGlow;
uniform float uTime, uProgress, uSeed, uDensity;
varying vec3 vLocal;

float hash13(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise3(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), f.x), mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), f.x), mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
float fbm3(vec3 p) {
  float a = 0.52, s = 0.0;
  for (int i = 0; i < 3; i++) { s += a * noise3(p); p = p * 2.07 + vec3(7.1, 3.7, 1.3); a *= 0.5; }
  return s / 0.885;
}
vec2 boxHit(vec3 ro, vec3 rd) {
  vec3 inv = 1.0 / rd;
  vec3 t0 = (-1.0 - ro) * inv, t1 = (1.0 - ro) * inv;
  vec3 tmin = min(t0, t1), tmax = max(t0, t1);
  float tn = max(max(tmin.x, tmin.y), tmin.z);
  float tf = min(min(tmax.x, tmax.y), tmax.z);
  return vec2(max(tn, 0.0), tf);
}
void main() {
  vec3 ro = uCamLocal;
  vec3 rd = normalize(vLocal - ro);
  vec2 th = boxHit(ro, rd);
  if (th.y <= th.x) discard;
  const int STEPS = 18;
  float dt = (th.y - th.x) / float(STEPS);
  float jitter = hash13(vec3(gl_FragCoord.xy, uSeed + floor(uTime * 20.0)));
  float t = th.x + jitter * dt;
  float trans = 1.0;
  vec3 acc = vec3(0.0);
  float pgr = clamp(uProgress, 0.0, 1.2);
  float grow = 1.0 - pow(1.0 - clamp(pgr * 1.06, 0.0, 1.0), 3.0);
  float rad = mix(0.2, 0.92, grow);
  float life = 1.0 - smoothstep(0.62, 1.0, pgr);
  float heat = pow(clamp(1.0 - pgr * 2.1, 0.0, 1.0), 1.25);

  for (int i = 0; i < STEPS; i++) {
    vec3 p = ro + rd * t;
    vec3 q = p;
    q.y -= pgr * 0.24;                                  // billows climb
    q.x -= sin(uSeed * 3.0 + pgr * 2.0) * pgr * 0.12;
    float n = fbm3(q * 2.15 + vec3(uSeed * 1.7, -uTime * 0.55 + uSeed, uSeed * 0.37));
    float n2 = noise3(q * 5.0 + vec3(-uTime * 0.4, uSeed * 2.0, 0.0));
    float turb = n * 0.76 + n2 * 0.24 - 0.47;
    float r = length(q * vec3(1.0, 1.1, 1.0));
    float dens = smoothstep(rad, rad - 0.52, r + turb * 0.95 * rad);
    // feather the edges of the unit cube so no hard boundary is ever visible
    dens *= smoothstep(1.0, 0.72, max(abs(q.x), max(abs(q.y), abs(q.z))));
    dens *= life * uDensity;
    if (dens > 0.003) {
      float up = clamp(q.y * 0.6 + 0.45, 0.0, 1.0);
      float lit = 0.38 + 0.8 * up + 0.22 * clamp(-q.x * 0.6 + 0.1, 0.0, 1.0);
      vec3 smoke = mix(uSmokeA, uSmokeB, smoothstep(0.2, 0.82, n + q.y * 0.22));
      smoke = mix(smoke, uDust, smoothstep(0.25, 0.95, -q.y + turb * 0.5) * (1.0 - pgr * 0.35));
      vec3 col = smoke * lit;
      col += smoke * 0.42 * pow(clamp(dens * 1.5, 0.0, 1.0), 2.0);
      col += uGlow * heat * (0.5 + 0.95 * dens) * (0.65 + 0.6 * n2);
      float sigma = dens * 3.3;
      float a = 1.0 - exp(-sigma * dt * 2.3);
      acc += trans * a * col;
      trans *= 1.0 - a;
      if (trans < 0.025) break;
    }
    t += dt;
  }
  float alpha = 1.0 - trans;
  if (alpha < 0.005) discard;
  gl_FragColor = vec4(acc / max(alpha, 0.0001), alpha);
}`;

export function makeExplosionMaterial(seed = 0) {
  return new THREE.ShaderMaterial({
    vertexShader: VOL_VERT,
    fragmentShader: VOL_FRAG,
    uniforms: {
      uCamLocal: { value: new THREE.Vector3() },
      uTime: { value: 0 }, uProgress: { value: 0 }, uSeed: { value: seed }, uDensity: { value: 1.0 },
      uSmokeA: { value: new THREE.Color(0.055, 0.052, 0.06) },
      uSmokeB: { value: new THREE.Color(0.34, 0.31, 0.29) },
      uDust: { value: new THREE.Color(0.34, 0.24, 0.15) },
      uGlow: { value: new THREE.Color(5.2, 1.9, 0.42) },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.FrontSide,
    blending: THREE.NormalBlending,
  });
}

const DUST_VERT = /* glsl */`
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
uniform float uPixelScale;
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uPixelScale / max(0.35, -mv.z);
  gl_Position = projectionMatrix * mv;
  vAlpha = aAlpha; vColor = aColor;
}`;
const DUST_FRAG = /* glsl */`
uniform sampler2D uMap;
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec4 t = texture2D(uMap, gl_PointCoord);
  float a = t.a * vAlpha;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vColor * (0.65 + t.r * 0.5), a);
}`;

const SPARK_VERT = /* glsl */`
attribute float aSize;
attribute float aLife;
uniform float uPixelScale;
varying float vLife;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uPixelScale / max(0.4, -mv.z);
  gl_Position = projectionMatrix * mv;
  vLife = aLife;
}`;
const SPARK_FRAG = /* glsl */`
uniform sampler2D uMap;
uniform vec3 uColor;
varying float vLife;
void main() {
  vec4 t = texture2D(uMap, gl_PointCoord);
  vec3 c = mix(vec3(1.0, 0.35, 0.05), uColor, vLife);
  gl_FragColor = vec4(c * t.rgb * (1.2 + 3.4 * vLife), t.a * smoothstep(0.0, 0.2, vLife));
}`;

export class FxSystem {
  constructor(scene, camera, textures) {
    this.scene = scene; this.camera = camera;
    this.time = 0;
    this.pixelScale = 700;
    this.rnd = (() => { let s = 12345; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; })();

    /* ---------- volumetric explosion clouds (4 slots) ---------- */
    this.clouds = [];
    this.volGeo = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < 4; i++) {
      const mat = makeExplosionMaterial(i * 7.13 + 1.7);
      const mesh = new THREE.Mesh(this.volGeo, mat);
      mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 8;
      scene.add(mesh);
      this.clouds.push({ mesh, mat, active: false, age: 0, life: 1, scale: 3, vel: new THREE.Vector3(), rise: 1.3 });
    }
    this.cloudCursor = 0;
    this.flash = new THREE.PointLight(0xffa24a, 0, 18, 2);
    scene.add(this.flash);
    this.flashLife = 0; this.flashMax = 0; this.flashPower = 0;

    /* ---------- dust / smoke point sprites ---------- */
    this.dustMax = 180;
    const dg = new THREE.BufferGeometry();
    this.dPos = new Float32Array(this.dustMax * 3);
    this.dSize = new Float32Array(this.dustMax);
    this.dAlpha = new Float32Array(this.dustMax);
    this.dCol = new Float32Array(this.dustMax * 3);
    this.dVel = new Float32Array(this.dustMax * 3);
    this.dLife = new Float32Array(this.dustMax);
    this.dMaxLife = new Float32Array(this.dustMax);
    this.dS0 = new Float32Array(this.dustMax); this.dS1 = new Float32Array(this.dustMax);
    this.dA0 = new Float32Array(this.dustMax); this.dGrav = new Float32Array(this.dustMax); this.dDrag = new Float32Array(this.dustMax);
    dg.setAttribute('position', new THREE.BufferAttribute(this.dPos, 3).setUsage(THREE.DynamicDrawUsage));
    dg.setAttribute('aSize', new THREE.BufferAttribute(this.dSize, 1).setUsage(THREE.DynamicDrawUsage));
    dg.setAttribute('aAlpha', new THREE.BufferAttribute(this.dAlpha, 1).setUsage(THREE.DynamicDrawUsage));
    dg.setAttribute('aColor', new THREE.BufferAttribute(this.dCol, 3).setUsage(THREE.DynamicDrawUsage));
    this.dustGeo = dg;
    const dm = new THREE.ShaderMaterial({
      vertexShader: DUST_VERT, fragmentShader: DUST_FRAG,
      uniforms: { uMap: { value: textures.puff }, uPixelScale: { value: 700 } },
      transparent: true, depthWrite: false, blending: THREE.NormalBlending,
    });
    this.dust = new THREE.Points(dg, dm);
    this.dust.frustumCulled = false; this.dust.renderOrder = 7;
    scene.add(this.dust);
    this.dustCursor = 0;
    for (let i = 0; i < this.dustMax; i++) { this.dAlpha[i] = 0; this.dSize[i] = 0; this.dLife[i] = 0; }

    /* ---------- sparks ---------- */
    this.sparkMax = 110;
    const sg = new THREE.BufferGeometry();
    this.sPos = new Float32Array(this.sparkMax * 3); this.sVel = new Float32Array(this.sparkMax * 3);
    this.sLife = new Float32Array(this.sparkMax); this.sMax = new Float32Array(this.sparkMax);
    this.sSize = new Float32Array(this.sparkMax); this.sA = new Float32Array(this.sparkMax);
    sg.setAttribute('position', new THREE.BufferAttribute(this.sPos, 3).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('aSize', new THREE.BufferAttribute(this.sSize, 1).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('aLife', new THREE.BufferAttribute(this.sA, 1).setUsage(THREE.DynamicDrawUsage));
    this.sparkGeo = sg;
    const sm = new THREE.ShaderMaterial({
      vertexShader: SPARK_VERT, fragmentShader: SPARK_FRAG,
      uniforms: { uMap: { value: textures.spark }, uPixelScale: { value: 700 }, uColor: { value: new THREE.Color(1.0, 0.75, 0.25) } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.sparks = new THREE.Points(sg, sm); this.sparks.frustumCulled = false; this.sparks.renderOrder = 9;
    scene.add(this.sparks); this.sparkCursor = 0;
    for (let i = 0; i < this.sparkMax; i++) { this.sA[i] = 0; this.sSize[i] = 0; this.sLife[i] = 0; }

    /* ---------- dirt clods (instanced) ---------- */
    this.debrisMax = 60;
    const dgeo = new THREE.DodecahedronGeometry(0.065, 0);
    const dmat = new THREE.MeshStandardMaterial({ color: 0x4a3a2c, roughness: 0.95, metalness: 0.0 });
    this.debris = new THREE.InstancedMesh(dgeo, dmat, this.debrisMax);
    this.debris.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.debris.frustumCulled = false; this.debris.castShadow = false;
    scene.add(this.debris);
    this.debState = [];
    for (let i = 0; i < this.debrisMax; i++) this.debState.push({ life: 0, pos: new THREE.Vector3(), vel: new THREE.Vector3(), rot: new THREE.Euler(), spin: new THREE.Vector3(), scale: 1 });
    this.debrisCursor = 0;
    this._dm = new THREE.Matrix4(); this._dq = new THREE.Quaternion(); this._ds = new THREE.Vector3();
    this._zeroM = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.debrisMax; i++) this.debris.setMatrixAt(i, this._zeroM);
    this._debCols();

    /* ---------- shockwave rings on the ground ---------- */
    this.rings = [];
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffc27a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(new THREE.RingGeometry(0.7, 0.94, 40), mat);
      mesh.rotation.x = -Math.PI / 2; mesh.visible = false; mesh.renderOrder = 6;
      scene.add(mesh);
      this.rings.push({ mesh, mat, life: 0, max: 0.5, r: 3 });
    }
  }

  _debCols() {
    const rnd = this.rnd;
    for (let i = 0; i < this.debrisMax; i++) {
      const shade = 0.55 + rnd() * 0.6;
      this.debris.setColorAt(i, new THREE.Color(0.3 * shade, 0.23 * shade, 0.16 * shade));
    }
    this.debris.instanceColor.needsUpdate = true;
  }

  setViewport(heightPx, projY) {
    this.pixelScale = heightPx * projY * 0.5;
    this.dust.material.uniforms.uPixelScale.value = this.pixelScale;
    this.sparks.material.uniforms.uPixelScale.value = this.pixelScale;
  }

  /** Dense, ground-hugging dust / smoke burst. */
  dustBurst(pos, { count = 14, spread = 0.5, up = 1.2, size = 0.6, grow = 1.7, alpha = 0.5, color = [0.5, 0.46, 0.42], dir = null, life = 1.0, gravity = -0.25, drag = 1.6 } = {}) {
    const r = this.rnd;
    for (let n = 0; n < count; n++) {
      const i = this.dustCursor; this.dustCursor = (this.dustCursor + 1) % this.dustMax;
      const a = r() * Math.PI * 2, rad = Math.sqrt(r()) * spread;
      this.dPos[i * 3] = pos.x + Math.cos(a) * rad;
      this.dPos[i * 3 + 1] = pos.y + r() * 0.18;
      this.dPos[i * 3 + 2] = pos.z + Math.sin(a) * rad * 0.75;
      this.dVel[i * 3] = Math.cos(a) * (0.4 + r() * 1.5) * spread + (dir ? dir.x : 0);
      this.dVel[i * 3 + 1] = up * (0.3 + r() * 0.9);
      this.dVel[i * 3 + 2] = Math.sin(a) * (0.4 + r() * 1.2) * spread * 0.7 + (dir ? dir.z : 0);
      const lf = life * (0.65 + r() * 0.65);
      this.dLife[i] = lf; this.dMaxLife[i] = lf;
      this.dS0[i] = size * (0.55 + r() * 0.6); this.dS1[i] = this.dS0[i] * grow;
      this.dA0[i] = alpha * (0.6 + r() * 0.6);
      const c = 0.8 + r() * 0.45;
      this.dCol[i * 3] = color[0] * c; this.dCol[i * 3 + 1] = color[1] * c; this.dCol[i * 3 + 2] = color[2] * c;
      this.dGrav[i] = gravity; this.dDrag[i] = drag;
    }
  }

  sparksBurst(pos, { count = 28, speed = 5.5, up = 2.5, life = 0.55, size = 0.09, dir = null } = {}) {
    const r = this.rnd;
    for (let n = 0; n < count; n++) {
      const i = this.sparkCursor; this.sparkCursor = (this.sparkCursor + 1) % this.sparkMax;
      const a = r() * Math.PI * 2, el = r() * 1.2, sp = speed * (0.35 + r() * 0.85);
      this.sPos[i * 3] = pos.x + (r() - 0.5) * 0.25; this.sPos[i * 3 + 1] = pos.y + r() * 0.25; this.sPos[i * 3 + 2] = pos.z + (r() - 0.5) * 0.25;
      this.sVel[i * 3] = Math.cos(a) * Math.cos(el) * sp + (dir ? dir.x * 0.5 : 0);
      this.sVel[i * 3 + 1] = (0.45 + Math.abs(Math.sin(el))) * up * (0.4 + r()) + (dir ? dir.y * 0.4 : 0);
      this.sVel[i * 3 + 2] = Math.sin(a) * Math.cos(el) * sp * 0.75;
      const lf = life * (0.5 + r() * 0.8);
      this.sLife[i] = lf; this.sMax[i] = lf; this.sSize[i] = size * (0.6 + r() * 0.9); this.sA[i] = 1;
    }
  }

  debrisBurst(pos, { count = 18, speed = 4.6, up = 6.2, life = 1.6, scale = 1.0 } = {}) {
    const r = this.rnd;
    for (let n = 0; n < count; n++) {
      const i = this.debrisCursor; this.debrisCursor = (this.debrisCursor + 1) % this.debrisMax;
      const d = this.debState[i];
      const a = r() * Math.PI * 2, sp = speed * (0.3 + r());
      d.pos.set(pos.x + Math.cos(a) * 0.3, 0.15 + r() * 0.35, pos.z + Math.sin(a) * 0.25);
      d.vel.set(Math.cos(a) * sp, up * (0.45 + r() * 0.75), Math.sin(a) * sp * 0.7);
      d.life = life * (0.7 + r() * 0.5); d.scale = scale * (0.55 + r() * 0.95);
      d.spin.set((r() - 0.5) * 14, (r() - 0.5) * 16, (r() - 0.5) * 14);
    }
  }

  /**
   * Full explosion: volumetric fire→smoke, dirt, sparks, shockwave and a flash.
   * `theme`: 'orange' | 'lime' | 'pink'
   */
  explode(pos, { scale = 2.8, life = 3.6, theme = 'orange', count = 1 } = {}) {
    const themes = {
      orange: { glow: [5.4, 1.9, 0.38], smokeA: [0.05, 0.048, 0.055], smokeB: [0.35, 0.32, 0.30], dust: [0.36, 0.25, 0.15], spark: [1.0, 0.76, 0.28] },
      lime: { glow: [1.3, 4.8, 0.55], smokeA: [0.04, 0.05, 0.045], smokeB: [0.3, 0.36, 0.29], dust: [0.3, 0.26, 0.16], spark: [0.75, 1.0, 0.35] },
      pink: { glow: [4.8, 0.55, 2.2], smokeA: [0.055, 0.045, 0.06], smokeB: [0.36, 0.29, 0.34], dust: [0.35, 0.25, 0.18], spark: [1.0, 0.5, 0.85] },
    };
    const th = themes[theme] || themes.orange;
    const r = this.rnd;
    for (let c = 0; c < count; c++) {
      const cl = this.clouds[this.cloudCursor]; this.cloudCursor = (this.cloudCursor + 1) % this.clouds.length;
      cl.active = true; cl.age = 0; cl.life = life * (c === 0 ? 1 : 0.75);
      cl.scale = scale * (c === 0 ? 1 : 0.72);
      cl.mesh.position.set(pos.x + (c ? (r() - 0.5) * 0.9 : 0), pos.y + (c ? 0.45 : 0.2) * scale * 0.3, pos.z + (c ? (r() - 0.5) * 1.6 : 0));
      cl.baseY = cl.mesh.position.y;
      cl.vel.set((r() - 0.5) * 0.35 - 0.5, 0, (r() - 0.5) * 0.3);
      cl.rise = 1.1 + r() * 0.4;
      cl.mesh.visible = true;
      cl.mat.uniforms.uSmokeA.value.setRGB(...th.smokeA);
      cl.mat.uniforms.uSmokeB.value.setRGB(...th.smokeB);
      cl.mat.uniforms.uDust.value.setRGB(...th.dust);
      cl.mat.uniforms.uGlow.value.setRGB(...th.glow);
      cl.mat.uniforms.uSeed.value = r() * 20 + 1.3;
      cl.mat.uniforms.uDensity.value = 1.05;
      cl.mat.uniforms.uProgress.value = 0;
      cl.mesh.scale.setScalar(cl.scale * 0.55);
    }
    this.dustBurst(pos, { count: 26, spread: 1.3 * scale * 0.44, up: 2.6, size: 0.8, grow: 2.2, alpha: 0.62, color: [0.35, 0.3, 0.26], life: 1.9, gravity: 0.35, drag: 1.4 });
    this.dustBurst(pos, { count: 18, spread: 1.0 * scale * 0.42, up: 1.2, size: 0.95, grow: 2.0, alpha: 0.52, color: [0.52, 0.37, 0.23], life: 2.1, gravity: -0.1, drag: 1.8 });
    this.dustBurst(pos, { count: 9, spread: 0.55 * scale * 0.4, up: 3.2, size: 0.7, grow: 2.3, alpha: 0.35, color: [0.62, 0.58, 0.55], life: 2.6, gravity: 0.55, drag: 1.2 });
    this.sparksBurst(pos, { count: 42, speed: 7.5, up: 3.4, life: 0.7, size: 0.11 });
    this.debrisBurst(pos, { count: 26, speed: 4.8, up: 7.4, life: 1.8, scale: 1.0 });
    // ground shockwave
    const ring = this.rings.find(rg => rg.life <= 0) || this.rings[0];
    ring.life = ring.max = 0.55; ring.r = 3.2 * scale * 0.45; ring.mesh.position.set(pos.x, 0.035, pos.z); ring.mesh.visible = true;
    ring.mesh.scale.setScalar(0.25);
    // light pulse
    this.flash.position.set(pos.x + 0.3, pos.y + 1.0, Math.max(pos.z, 0) + 0.8);
    this.flashLife = this.flashMax = 0.34; this.flashPower = 75 * (scale / 2.8);
    // camera punch handled by caller via callback
  }

  update(dt) {
    this.time += dt;
    const t = this.time;

    /* clouds */
    for (const cl of this.clouds) {
      if (!cl.active) continue;
      cl.age += dt;
      const p = cl.age / cl.life;
      if (p >= 1) { cl.active = false; cl.mesh.visible = false; continue; }
      const grow = 0.55 + (1 - Math.pow(1 - Math.min(1, p * 1.05), 3)) * 0.62 + p * 0.12;
      cl.mesh.scale.setScalar(cl.scale * grow);
      cl.mesh.position.x += cl.vel.x * dt * (1 - p * 0.5);
      cl.mesh.position.z += cl.vel.z * dt * (1 - p * 0.5);
      cl.mesh.position.y = cl.baseY + p * cl.rise + Math.sin(p * Math.PI) * 0.25;
      cl.mesh.rotation.y += dt * 0.1;
      cl.mat.uniforms.uTime.value = cl.age;
      cl.mat.uniforms.uProgress.value = p;
      cl.mesh.updateMatrixWorld(true);
      cl.mat.uniforms.uCamLocal.value.copy(this.camera.position);
      cl.mesh.worldToLocal(cl.mat.uniforms.uCamLocal.value);
    }

    /* flash */
    if (this.flashLife > 0) {
      this.flashLife -= dt;
      const k = Math.max(0, this.flashLife / this.flashMax);
      this.flash.intensity = this.flashPower * k * k;
    } else this.flash.intensity = 0;

    /* dust points */
    for (let i = 0; i < this.dustMax; i++) {
      if (this.dLife[i] <= 0) continue;
      this.dLife[i] -= dt;
      const i3 = i * 3;
      if (this.dLife[i] <= 0) { this.dAlpha[i] = 0; this.dSize[i] = 0; continue; }
      const k = 1 - this.dLife[i] / this.dMaxLife[i];
      this.dVel[i3 + 1] += this.dGrav[i] * dt;
      const dr = Math.exp(-this.dDrag[i] * dt);
      this.dVel[i3] *= dr; this.dVel[i3 + 1] *= dr; this.dVel[i3 + 2] *= dr;
      this.dPos[i3] += this.dVel[i3] * dt; this.dPos[i3 + 1] += this.dVel[i3 + 1] * dt; this.dPos[i3 + 2] += this.dVel[i3 + 2] * dt;
      this.dSize[i] = this.dS0[i] + (this.dS1[i] - this.dS0[i]) * (1 - Math.pow(1 - k, 2));
      this.dAlpha[i] = this.dA0[i] * Math.min(1, k * 8) * Math.pow(1 - k, 1.4);
    }
    this.dustGeo.attributes.position.needsUpdate = true;
    this.dustGeo.attributes.aSize.needsUpdate = true;
    this.dustGeo.attributes.aAlpha.needsUpdate = true;
    this.dustGeo.attributes.aColor.needsUpdate = true;

    /* sparks */
    for (let i = 0; i < this.sparkMax; i++) {
      if (this.sLife[i] <= 0) continue;
      this.sLife[i] -= dt;
      const i3 = i * 3;
      if (this.sLife[i] <= 0) { this.sA[i] = 0; this.sSize[i] = 0; continue; }
      this.sVel[i3 + 1] -= 12.5 * dt;
      const dr = Math.exp(-1.1 * dt);
      this.sVel[i3] *= dr; this.sVel[i3 + 1] *= dr; this.sVel[i3 + 2] *= dr;
      this.sPos[i3] += this.sVel[i3] * dt; this.sPos[i3 + 1] += this.sVel[i3 + 1] * dt; this.sPos[i3 + 2] += this.sVel[i3 + 2] * dt;
      if (this.sPos[i3 + 1] < 0.03) { this.sPos[i3 + 1] = 0.03; this.sVel[i3 + 1] *= -0.35; }
      const k = Math.max(0, this.sLife[i] / this.sMax[i]);
      this.sA[i] = k;
      this.sSize[i] = 0.075 + 0.08 * k;
    }
    this.sparkGeo.attributes.position.needsUpdate = true;
    this.sparkGeo.attributes.aSize.needsUpdate = true;
    this.sparkGeo.attributes.aLife.needsUpdate = true;

    /* debris */
    let anyDebris = false;
    for (let i = 0; i < this.debrisMax; i++) {
      const d = this.debState[i];
      if (d.life <= 0) continue;
      anyDebris = true;
      d.life -= dt;
      if (d.life <= 0) { this.debris.setMatrixAt(i, this._zeroM); continue; }
      d.vel.y -= 17.5 * dt;
      d.pos.addScaledVector(d.vel, dt);
      if (d.pos.y < 0.06) { d.pos.y = 0.06; d.vel.y = Math.abs(d.vel.y) * 0.32; d.vel.x *= 0.62; d.vel.z *= 0.62; d.spin.multiplyScalar(0.55); }
      d.rot.x += d.spin.x * dt; d.rot.y += d.spin.y * dt; d.rot.z += d.spin.z * dt;
      const fade = Math.min(1, d.life * 2.5);
      this._dq.setFromEuler(d.rot); this._ds.setScalar(d.scale * fade);
      this._dm.compose(d.pos, this._dq, this._ds);
      this.debris.setMatrixAt(i, this._dm);
    }
    if (anyDebris) this.debris.instanceMatrix.needsUpdate = true;

    /* shockwaves */
    for (const rg of this.rings) {
      if (rg.life <= 0) { if (rg.mesh.visible) rg.mesh.visible = false; continue; }
      rg.life -= dt;
      const k = 1 - Math.max(0, rg.life / rg.max);
      rg.mesh.scale.setScalar(0.25 + k * rg.r);
      rg.mat.opacity = (1 - k) * 0.72;
      if (rg.life <= 0) rg.mesh.visible = false;
    }
  }
}
