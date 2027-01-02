import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ClothFlag } from './cloth.js';

/* ------------------------------------------------------------------ *
 *  Plaza de la Catedral Vieja — a fixed, scrolling gothic plaza.
 *  Castle modules, PBR stone, stained glass, real cloth flags, wet
 *  pavers, foreground props, far skyline and a static dusk sky.
 * ------------------------------------------------------------------ */

const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();

function cloneTex(tex, rx, ry) {
  const t = tex.clone(); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.needsUpdate = true; return t;
}

function batch(parts, material, { cast = true, receive = true } = {}) {
  const geos = [];
  for (const part of parts) {
    const g = part.geo.index ? part.geo.toNonIndexed() : part.geo.clone();
    _e.set(...(part.rot || [0, 0, 0])); _q.setFromEuler(_e);
    _p.set(...(part.pos || [12, 0, 0])); // dummy overwritten below
    _p.set(...(part.pos || [0, 0, 0]));
    _s.set(...(part.scale || [1, 1, 1]));
    _m4.compose(_p, _q, _s); g.applyMatrix4(_m4);
    geos.push(g);
  }
  const merged = mergeGeometries(geos, false);
  geos.forEach(g => g.dispose());
  const mesh = new THREE.Mesh(merged, material);
  mesh.castShadow = cast; mesh.receiveShadow = receive;
  return mesh;
}

function gothicArch(w, h) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(-w / 2, h * 0.6);
  s.quadraticCurveTo(-w / 2, h * 0.85, 0, h);
  s.quadraticCurveTo(w / 2, h * 0.85, w / 2, h * 0.6);
  s.lineTo(w / 2, 0);
  s.closePath();
  return s;
}

function stoneMaterial(stone, rx, ry, { color = 0xcfd5ea, roughness = 1.0, normalScale = 1.15, envMapIntensity = 0.5 } = {}) {
  return new THREE.MeshStandardMaterial({
    map: cloneTex(stone.map, rx, ry), normalMap: cloneTex(stone.normalMap, rx, ry), roughnessMap: cloneTex(stone.roughnessMap, rx, ry),
    color, roughness, metalness: 0.04, normalScale: new THREE.Vector2(normalScale, normalScale), envMapIntensity,
  });
}

function makeBannerGeometry(w, h) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, -h * 0.82); s.lineTo(0, -h);
  s.lineTo(-w / 2, -h * 0.82); s.closePath();
  const g = new THREE.ShapeGeometry(s);
  // remap shape UVs nicely to 0..1
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + w / 2) / w, (pos.getY(i) + h) / h);
  uv.needsUpdate = true;
  return g;
}

function makeRoseTexture() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d'), rnd = (() => { let s = 7; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();
  x.fillStyle = '#0b0912'; x.fillRect(0, 0, S, S);
  const cols = ['#ffb14e', '#ff7d3c', '#ffd486', '#cf5be0', '#ff9650', '#65bdf0'];
  for (let ring = 0; ring < 3; ring++) {
    const rr = 118 - ring * 34, segs = [12, 8, 6][ring];
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2 + 0.05, a1 = ((i + 1) / segs) * Math.PI * 2 - 0.05;
      x.beginPath(); x.moveTo(S / 2, S / 2); x.arc(S / 2, S / 2, rr, a0, a1); x.closePath();
      x.fillStyle = cols[Math.floor(rnd() * cols.length)]; x.fill();
      x.strokeStyle = '#0b0912'; x.lineWidth = 6; x.stroke();
    }
  }
  x.beginPath(); x.arc(S / 2, S / 2, 28, 0, 7); x.fillStyle = '#ffe29a'; x.fill(); x.strokeStyle = '#0b0912'; x.lineWidth = 6; x.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function createWorld(scene, renderer, tex, fx) {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const world = {
    time: 0, flags: [], modules: [], props: [], backdrop: [], windStrength: 1,
    update(dt, dx, time, camera, speedK = 0.5, propDx = dx) {
      this.time = time;
      this.scroll += dx;
      const u = ((this.scroll / 4.29) % 1);
      this.groundMats.forEach(m => { for (const key of ['map', 'normalMap', 'roughnessMap']) if (m[key]) m[key].offset.x = u; });
      // modules
      const base = -(this.scroll % 18) - 18;
      this.modules.forEach((mod, i) => { mod.group.position.x = base + i * 18; });
      for (const f of this.flags) f.update(dt);
      // foreground props (held still on the title screen so they never wipe across the logo)
      for (const p of this.props) {
        p.group.position.x -= propDx;
        if (p.group.position.x < -13) p.group.position.x += 38;
      }
      // far skyline parallax
      for (const b of this.backdrop) {
        b.position.x -= dx * 0.1;
        if (b.position.x < -32) b.position.x += 64;
      }
      this.skyGroup.position.copy(camera.position);
      // gentle moon halo pulse
      if (this.moonGlow) this.moonGlow.material.opacity = 0.42 + Math.sin(time * 0.5) * 0.05;
    },
  };
  world.scroll = 0;

  /* ------------------------------ SKY ------------------------------ */
  const skyGroup = new THREE.Group();
  world.skyGroup = skyGroup; scene.add(skyGroup);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      uZenith: { value: new THREE.Color(0.012, 0.018, 0.07) },
      uMid: { value: new THREE.Color(0.07, 0.055, 0.22) },
      uHorizon: { value: new THREE.Color(0.55, 0.2, 0.28) },
      uGlow: { value: new THREE.Color(1.3, 0.42, 0.19) },
      uTime: { value: 0 },
    },
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      precision highp float;
      varying vec3 vDir;
      uniform vec3 uZenith, uMid, uHorizon, uGlow; uniform float uTime;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
      float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<4;i++){ s+=a*noise(p); p=p*2.03+vec2(13.1,7.3); a*=.5; } return s; }
      void main(){
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.24, h));
        col = mix(col, uZenith, smoothstep(0.22, 0.78, h));
        // hot dusk glow hugging the rooftops
        float glow = exp(-max(h + 0.02, 0.0) * 9.5);
        col += uGlow * glow * 0.72;
        // wispy high clouds catching magenta light
        vec2 cp = d.xz / (max(h, 0.0) + 0.34);
        float cl = fbm(cp * 1.35 + vec2(uTime * 0.008, 0.0));
        cl = smoothstep(0.5, 0.82, cl) * smoothstep(-0.02, 0.24, h) * (1.0 - smoothstep(0.55, 0.95, h));
        vec3 cloudCol = mix(vec3(0.32, 0.18, 0.36), vec3(0.82, 0.38, 0.34), exp(-h * 4.5));
        col = mix(col, cloudCol, cl * 0.62);
        // deep floor below horizon (never visible, keeps seams dark)
        col = mix(vec3(0.02, 0.025, 0.055), col, smoothstep(-0.12, 0.02, h));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(190, 32, 20), skyMat);
  sky.frustumCulled = false; sky.renderOrder = -20; skyGroup.add(sky);

  // stars
  {
    const rnd = (() => { let s = 99; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();
    const N = 340, pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const az = rnd() * Math.PI * 2, el = Math.asin(0.08 + rnd() * 0.9);
      const r = 172;
      pos[i * 3] = Math.cos(el) * Math.cos(az) * r; pos[i * 3 + 1] = Math.sin(el) * r; pos[i * 3 + 2] = Math.cos(el) * Math.sin(az) * r;
      const warm = rnd();
      const b = 0.5 + rnd() * 0.7;
      col[i * 3] = b * (0.8 + warm * 0.3); col[i * 3 + 1] = b * 0.9; col[i * 3 + 2] = b * (1.1 - warm * 0.25);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const stars = new THREE.Points(g, new THREE.PointsMaterial({ size: 1.25, map: tex.glow, vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false }));
    stars.frustumCulled = false; stars.renderOrder = -19; skyGroup.add(stars);
  }
  // moon with soft halo
  {
    const mc = document.createElement('canvas'); mc.width = mc.height = 256; const mx = mc.getContext('2d');
    const gr = mx.createRadialGradient(108, 100, 8, 128, 128, 130);
    gr.addColorStop(0, '#fff7e4'); gr.addColorStop(0.62, '#e8d9c4'); gr.addColorStop(1, '#b9a995');
    mx.fillStyle = gr; mx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 18; i++) { const a = i * 2.4, r = 18 + (i * 13) % 62; mx.fillStyle = `rgba(150,135,130,${0.12 + (i % 4) * 0.04})`; mx.beginPath(); mx.arc(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 6 + (i % 5) * 3, 0, 7); mx.fill(); }
    const moonTex = new THREE.CanvasTexture(mc); moonTex.colorSpace = THREE.SRGBColorSpace;
    const moon = new THREE.Mesh(new THREE.SphereGeometry(2.6, 28, 20), new THREE.MeshBasicMaterial({ map: moonTex, color: new THREE.Color(1.25, 1.12, 0.92), fog: false }));
    moon.position.set(-9, 15.5, -46); skyGroup.add(moon);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.glow, color: 0xffd3a0, transparent: true, opacity: 0.46, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, fog: false }));
    halo.scale.set(22, 22, 1); halo.position.copy(moon.position).add(new THREE.Vector3(0, 0, -1)); halo.renderOrder = -18; skyGroup.add(halo);
    world.moonGlow = halo; world.moon = moon;
  }

  /* --------------------------- MATERIALS --------------------------- */
  const stone = tex.stone;
  const wallMat = stoneMaterial(stone, 3.2, 1.45, { color: 0xd0d6ee, normalScale: 1.35 });
  const trimMat = stoneMaterial(stone, 1.25, 1.25, { color: 0xe3e6f5, normalScale: 1.2 });
  const towerMat = stoneMaterial(stone, 1.7, 2.6, { color: 0xc6cdea, normalScale: 1.3 });
  const darkStoneMat = new THREE.MeshStandardMaterial({ color: 0x161a26, roughness: 0.82, metalness: 0.05 });
  const trimBase = stoneMaterial(stone, 1.6, 0.6, { color: 0xb9c1dd });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x2a2145, roughness: 0.52, metalness: 0.32, envMapIntensity: 0.9 });
  const roofMatB = new THREE.MeshStandardMaterial({ color: 0x441c3f, roughness: 0.5, metalness: 0.3, envMapIntensity: 0.9 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xd8aa52, roughness: 0.32, metalness: 0.86, envMapIntensity: 1.3 });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x151824, roughness: 0.48, metalness: 0.68, envMapIntensity: 0.8 });
  const ivyMat = new THREE.MeshStandardMaterial({ color: 0x1c4a31, roughness: 0.9 });
  const glassMats = [0, 1, 2].map(v => {
    const wt = tex.window(v); wt.anisotropy = aniso;
    return new THREE.MeshStandardMaterial({ map: wt, emissiveMap: wt, emissive: new THREE.Color(0xffffff), emissiveIntensity: 2.2, color: 0xffffff, roughness: 0.35, metalness: 0.0 });
  });
  const roseMat = new THREE.MeshStandardMaterial({ map: makeRoseTexture(), emissiveMap: null, emissive: new THREE.Color(0xffffff), color: 0xffffff, roughness: 0.4, emissiveIntensity: 0.75 });
  roseMat.emissiveMap = roseMat.map; roseMat.emissiveIntensity = 2.1;
  const lampCoreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.35, 0.55) });
  const bannerMats = [0, 1, 2].map(v => new THREE.MeshStandardMaterial({ map: tex.flag(v), roughness: 0.85, side: THREE.DoubleSide, emissiveMap: tex.flag(v), emissive: new THREE.Color(0xffffff), emissiveIntensity: 0.18 }));

  /* ------------------------- CASTLE TEMPLATE ----------------------- */
  const SIDE_WALK = 0.14;
  const template = new THREE.Group();
  // main curtain wall: one draw call, seamless stone PBR
  {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(18, 6.2, 1.3), wallMat);
    wall.position.set(9, 3.1, -6.85); wall.castShadow = true; wall.receiveShadow = true; template.add(wall);
  }
  // trim / buttresses / merlons / plinths / sidewalks — merged
  {
    const parts = [];
    parts.push({ geo: new THREE.BoxGeometry(18.25, 0.34, 1.62), pos: [9, 6.28, -6.75] });                 // cornice
    for (let i = 0; i < 10; i++) parts.push({ geo: new THREE.BoxGeometry(0.95, 0.9, 1.32), pos: [0.95 + i * 1.8, 6.86, -6.82] }); // merlons
    for (const bx of [2.3, 9.0, 15.7]) {
      parts.push({ geo: new THREE.BoxGeometry(0.78, 5.1, 0.95), pos: [bx, 2.55, -6.02] });
      parts.push({ geo: new THREE.BoxGeometry(0.9, 0.75, 1.15), pos: [bx, 5.1, -5.98], rot: [0.32, 0, 0] });
      parts.push({ geo: new THREE.BoxGeometry(0.62, 0.55, 0.8), pos: [bx, 6.35, -6.0] });
    }
    parts.push({ geo: new THREE.BoxGeometry(18.3, 0.52, 1.7), pos: [9, 0.26, -6.2] });                     // wall footing
    parts.push({ geo: new THREE.BoxGeometry(18, SIDE_WALK, 2.78), pos: [9, SIDE_WALK / 2, -4.82] });       // rear sidewalk
    // shallow steps
    parts.push({ geo: new THREE.BoxGeometry(3.6, 0.3, 0.5), pos: [9.0, 0.15, -3.25] });
    parts.push({ geo: new THREE.BoxGeometry(2.4, 0.52, 0.45), pos: [9.0, 0.26, -3.45] });
    // window sills
    for (const wx of [5.2, 12.8]) parts.push({ geo: new THREE.BoxGeometry(1.85, 0.2, 0.38), pos: [wx, 2.28, -6.0] });
    template.add(batch(parts, trimMat, { cast: true, receive: true }));
  }
  // window arches: dark stone surround, then glowing leaded glass
  {
    const frameParts = [], glassParts = [];
    for (let i = 0; i < 2; i++) {
      const wx = i === 0 ? 5.2 : 12.8;
      frameParts.push({ geo: new THREE.ShapeGeometry(gothicArch(1.86, 3.75)), pos: [wx, 2.3, -6.175] });
      glassParts.push({ geo: new THREE.ShapeGeometry(gothicArch(1.46, 3.3)), pos: [wx, 2.42, -6.155] });
      // tracery mullions
      frameParts.push({ geo: new THREE.BoxGeometry(0.075, 3.2, 0.05), pos: [wx, 4.0, -6.13] });
      for (const yy of [3.3, 4.15, 4.8]) frameParts.push({ geo: new THREE.BoxGeometry(1.44, 0.07, 0.05), pos: [wx, yy, -6.13] });
    }
    const fm = batch(frameParts, darkStoneMat, { cast: false, receive: true });
    template.add(fm);
    // separate glass per window so the 3 palettes glow differently
    for (let i = 0; i < 2; i++) {
      const wx = i === 0 ? 5.2 : 12.8;
      const gm = new THREE.Mesh(new THREE.ShapeGeometry(gothicArch(1.46, 3.3)), glassMats[i]);
      gm.position.set(wx, 2.42, -6.15); gm.castShadow = false; template.add(gm);
    }
  }
  // tower at module boundary (x=0 / x=18), plus two slim turrets behind
  {
    const towerBody = new THREE.Mesh(new THREE.CylinderGeometry(1.36, 1.48, 10.6, 20, 1, false), towerMat);
    towerBody.position.set(0, 5.3, -8.55); towerBody.castShadow = true; towerBody.receiveShadow = true; template.add(towerBody);
    const trimParts = [
      { geo: new THREE.CylinderGeometry(1.58, 1.5, 0.42, 20), pos: [0, 10.5, -8.55] },
      { geo: new THREE.CylinderGeometry(1.64, 1.64, 0.26, 20), pos: [0, 7.2, -8.55] },
      { geo: new THREE.CylinderGeometry(1.52, 1.56, 0.3, 20), pos: [0, 4.2, -8.55] },
      { geo: new THREE.CylinderGeometry(1.56, 1.56, 0.35, 20), pos: [0, 0.4, -8.55] },
    ];
    // small turret shafts
    for (const tx of [7.4, 14.0]) {
      trimParts.push({ geo: new THREE.CylinderGeometry(0.6, 0.64, 0.25, 12), pos: [tx, 8.9, -10.6] });
    }
    template.add(batch(trimParts, trimMat, { cast: true, receive: true }));
    const roofBig = new THREE.Mesh(new THREE.ConeGeometry(1.82, 4.0, 20), roofMat);
    roofBig.position.set(0, 12.7, -8.55); roofBig.castShadow = true; template.add(roofBig);
    const r2 = new THREE.Mesh(new THREE.ConeGeometry(1.04, 2.75, 14), (0 % 2) ? roofMatB : roofMat);
    r2.position.set(7.4, 10.2, -10.6); r2.castShadow = true; template.add(r2);
    const r3 = new THREE.Mesh(new THREE.ConeGeometry(1.04, 2.75, 14), roofMatB);
    r3.position.set(14.0, 10.2, -10.6); r3.castShadow = true; template.add(r3);
    const spires = [];
    spires.push({ geo: new THREE.CylinderGeometry(0.05, 0.08, 1.1, 8), pos: [0, 15.1, -8.55] });
    spires.push({ geo: new THREE.SphereGeometry(0.18, 10, 8), pos: [0, 14.85, -8.55] });
    spires.push({ geo: new THREE.CylinderGeometry(0.04, 0.06, 0.8, 8), pos: [7.4, 11.7, -10.6] });
    spires.push({ geo: new THREE.CylinderGeometry(0.04, 0.06, 0.8, 8), pos: [14.0, 11.7, -10.6] });
    template.add(batch(spires, goldMat, { cast: false }));
    // tower windows: tall glowing slits + rose window
    const slitParts = [];
    for (const yy of [4.5, 8.7]) for (const sx of [-0.36, 0.36]) {
      slitParts.push({ geo: new THREE.PlaneGeometry(0.22, 1.15), pos: [sx, yy, -7.03] });
    }
    const slits = batch(slitParts, glassMats[2], { cast: false, receive: false });
    slits.material.side = THREE.DoubleSide; template.add(slits);
    const rose = new THREE.Mesh(new THREE.CircleGeometry(0.58, 28), roseMat);
    rose.position.set(0, 6.35, -7.03); template.add(rose);
    const roseFrame = new THREE.Mesh(new THREE.TorusGeometry(0.63, 0.065, 8, 28), darkStoneMat);
    roseFrame.position.set(0, 6.35, -7.01); template.add(roseFrame);
  }
  // banners hanging on the wall
  {
    const bannerGeo = makeBannerGeometry(0.95, 2.25);
    for (let i = 0; i < 2; i++) {
      const bx = i === 0 ? 9.0 : 17.0;
      const b = new THREE.Mesh(bannerGeo, bannerMats[i]);
      b.position.set(bx, 5.45, -6.08); b.castShadow = false; template.add(b);
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.25, 8), goldMat);
      rod.rotation.z = Math.PI / 2; rod.position.set(bx, 5.47, -6.06); template.add(rod);
    }
  }
  // lantern brackets on the wall
  {
    const metal = [];
    for (const lx of [7.0, 15.35]) {
      metal.push({ geo: new THREE.BoxGeometry(0.09, 0.09, 0.75), pos: [lx, 4.05, -5.68] });
      metal.push({ geo: new THREE.CylinderGeometry(0.012, 0.012, 0.42, 6), pos: [lx, 3.84, -5.34] });
      metal.push({ geo: new THREE.CylinderGeometry(0.11, 0.075, 0.06, 6), pos: [lx, 3.64, -5.34] });
      metal.push({ geo: new THREE.CylinderGeometry(0.075, 0.1, 0.05, 6), pos: [lx, 3.3, -5.34] });
    }
    template.add(batch(metal, ironMat, { cast: false }));
    const cores = [];
    for (const lx of [7.0, 15.35]) cores.push({ geo: new THREE.CylinderGeometry(0.085, 0.085, 0.28, 6), pos: [lx, 3.47, -5.34] });
    template.add(batch(cores, lampCoreMat, { cast: false, receive: false }));
  }
  // ivy clusters
  {
    const ivy = [];
    const spots = [[1.6, 3.4, -6.08, 0.5], [1.9, 2.6, -6.05, 0.4], [10.3, 2.4, -6.06, 0.55], [10.6, 3.2, -6.05, 0.35], [16.5, 3.8, -6.05, 0.48], [16.3, 2.8, -6.06, 0.35]];
    for (const [x, y, z, r] of spots) ivy.push({ geo: new THREE.IcosahedronGeometry(r, 6), pos: [x, y, z], scale: [1, 0.9, 0.35] });
    template.add(batch(ivy, ivyMat, { cast: false, receive: true }));
  }

  // add glow sprites (shared material instances for cheap draw)
  const glowWarm = new THREE.SpriteMaterial({ map: tex.glow, color: 0xffb060, transparent: true, opacity: 0.42, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const glowWindow = new THREE.SpriteMaterial({ map: tex.glow, color: 0xff9548, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const glowLamp = new THREE.SpriteMaterial({ map: tex.glow, color: 0xffc070, transparent: true, opacity: 0.62, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  function addGlow(parent, mat, pos, sx, sy) {
    const sp = new THREE.Sprite(mat); sp.position.set(...pos); sp.scale.set(sx, sy, 1); parent.add(sp); return sp;
  }

  /* -------------------- MODULE INSTANCES + FLAGS ------------------- */
  const tempFlagMat = [0, 1, 2].map(v => new THREE.MeshStandardMaterial({
    map: tex.flag(v), roughness: 0.84, metalness: 0.0, side: THREE.DoubleSide,
    emissiveMap: tex.flag(v), emissive: new THREE.Color(0xffffff), emissiveIntensity: 0.22,
  }));
  const flagClothGeoMat = tempFlagMat;
  for (let i = 0; i < 3; i++) {
    const group = template.clone(true);
    // module-specific glow sprites (cloned sprites share materials but have transforms)
    addGlow(group, glowWindow, [5.2, 4.0, -5.95], 3.6, 5.2);
    addGlow(group, glowWindow, [12.8, 4.0, -5.95], 3.6, 5.2);
    addGlow(group, glowLamp, [7.0, 3.47, -5.2], 2.4, 2.4);
    addGlow(group, glowLamp, [15.35, 3.47, -5.2], 2.4, 2.4);
    addGlow(group, glowWarm, [0, 6.35, -6.9], 4.2, 4.2);
    scene.add(group);

    // free-standing flagpole nearer to the track + pole on the wall
    const poleParts = [
      { geo: new THREE.CylinderGeometry(0.055, 0.085, 8.5, 10), pos: [10.9, 4.25, -4.35] },
      { geo: new THREE.SphereGeometry(0.14, 10, 8), pos: [10.9, 8.56, -4.35] },
      { geo: new THREE.CylinderGeometry(0.07, 0.11, 0.34, 10), pos: [10.9, 0.17, -4.35] },
      { geo: new THREE.CylinderGeometry(0.045, 0.065, 3.9, 8), pos: [3.2, 8.15, -6.02] },
      { geo: new THREE.SphereGeometry(0.11, 8, 6), pos: [3.2, 10.13, -6.02] },
    ];
    group.add(batch(poleParts, i === 1 ? roofMatB : ironMat, { cast: true, receive: true }));
    const themeA = (i + 1) % 3, themeB = i % 3;
    const flagA = new ClothFlag(group, {
      position: new THREE.Vector3(10.94, 8.38, -4.35), width: 2.7, height: 1.52, cols: 15, rows: 9,
      material: flagClothGeoMat[themeA], seed: i * 2.3 + 1.1, wind: [3.8, 0.25, 2.4],
    });
    const flagB = new ClothFlag(group, {
      position: new THREE.Vector3(3.23, 10.0, -6.02), width: 2.1, height: 1.18, cols: 13, rows: 8,
      material: flagClothGeoMat[themeB], seed: i * 1.7 + 4.2, wind: [3.2, 0.2, 2.0],
    });
    world.flags.push(flagA, flagB);
    world.modules.push({ group, flagA, flagB });
  }

  /* ------------------------ FAR SKYLINE ---------------------------- */
  {
    const farGroup = new THREE.Group();
    const hill = new THREE.Shape();
    hill.moveTo(0, 0); hill.lineTo(0, 3.2);
    const rnd = (() => { let s = 5; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();
    for (let i = 1; i <= 16; i++) hill.lineTo(i * 4, 2.2 + Math.sin(i * 1.7) * 1.5 + rnd() * 2.0);
    hill.lineTo(64, 3.0); hill.lineTo(64, 0); hill.closePath();
    const hillMesh = new THREE.Mesh(new THREE.ShapeGeometry(hill), new THREE.MeshBasicMaterial({ color: 0x0d1327, fog: false }));
    hillMesh.position.set(-32, 0, -37); farGroup.add(hillMesh);
    // distant citadel silhouette (towers + keep)
    const cityParts = [];
    const rnd2 = (() => { let s = 88; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();
    for (let i = 0; i < 26; i++) {
      const x = -28 + i * 2.4 + rnd2() * 1.2, w = 1.1 + rnd2() * 1.8, h = 3.0 + rnd2() * 6.5;
      cityParts.push({ geo: new THREE.BoxGeometry(w, h, 1.2), pos: [x, 3.2 + h / 2, 0] });
      if (rnd2() > 0.35) cityParts.push({ geo: new THREE.ConeGeometry(w * 0.72, 2.0 + rnd2() * 2.6, 4), pos: [x, 3.2 + h + 1.2, 0], rot: [0, Math.PI / 4, 0] });
    }
    const city = batch(cityParts, new THREE.MeshBasicMaterial({ color: 0x0f1630, fog: false }), { cast: false, receive: false });
    city.position.z = -36.5; farGroup.add(city);
    // glowing distant windows (points)
    const N = 110, wp = new Float32Array(N * 3), wc = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      wp[i * 3] = -22 + rnd2() * 44; wp[i * 3 + 1] = 4.5 + rnd2() * 8.5; wp[i * 3 + 2] = -35.8;
      const b = 0.5 + rnd2() * 0.9; wc[i * 3] = 1.4 * b; wc[i * 3 + 1] = 0.72 * b; wc[i * 3 + 2] = 0.28 * b;
    }
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.BufferAttribute(wp, 3)); wg.setAttribute('color', new THREE.BufferAttribute(wc, 3));
    const fp = new THREE.Points(wg, new THREE.PointsMaterial({ size: 0.9, map: tex.glow, vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false }));
    farGroup.add(fp);
    farGroup.position.z = 0;
    // two copies for seamless parallax wrapping
    for (let i = 0; i < 2; i++) {
      const g = farGroup.clone(true);
      g.position.set(i * 64 - 32, 0, 0);
      scene.add(g); world.backdrop.push(g);
    }
  }

  /* --------------------------- GROUND ------------------------------ */
  const pv = tex.pavers;
  const groundMats = [];
  function paverMat(rx, ry, color = 0xbfc8e2) {
    const m = new THREE.MeshStandardMaterial({
      map: cloneTex(pv.map, rx, ry), normalMap: cloneTex(pv.normalMap, rx, ry), roughnessMap: cloneTex(pv.roughnessMap, rx, ry),
      color, roughness: 0.98, metalness: 0.06, normalScale: new THREE.Vector2(1.25, 1.25), envMapIntensity: 1.25,
    });
    groundMats.push(m); return m;
  }
  world.groundMats = groundMats;
  {
    const trackMat = paverMat(14, 1.6, 0xc4cdf0);
    const track = new THREE.Mesh(new THREE.PlaneGeometry(60, 6.62, 1, 1), trackMat);
    track.rotation.x = -Math.PI / 2; track.position.set(10, 0, -0.15); track.receiveShadow = true; scene.add(track);

    const frontMat = paverMat(14, 0.9, 0xb3bcdc);
    const fg = new THREE.Mesh(new THREE.BoxGeometry(60, 0.16, 3.9), frontMat);
    fg.position.set(10, 0.08, 5.14); fg.receiveShadow = true; fg.castShadow = false; scene.add(fg);
    // curb lip
    const curb = new THREE.Mesh(new THREE.BoxGeometry(60, 0.11, 0.24), trimMat);
    curb.position.set(10, 0.055, 3.16); curb.receiveShadow = true; scene.add(curb);
    // rear curb strip where the track meets the castle sidewalk
    const curb2 = new THREE.Mesh(new THREE.BoxGeometry(60, 0.16, 0.2), trimMat);
    curb2.position.set(10, 0.08, -3.43); curb2.receiveShadow = true; scene.add(curb2);
  }

  /* ------------------------ FOREGROUND PROPS ----------------------- */
  const propBuilders = {
    lamp() {
      const g = new THREE.Group();
      const parts = [
        { geo: new THREE.CylinderGeometry(0.06, 0.1, 5.4, 10), pos: [0, 2.7, 0] },
        { geo: new THREE.CylinderGeometry(0.14, 0.18, 0.42, 10), pos: [0, 0.21, 0] },
        { geo: new THREE.CylinderGeometry(0.04, 0.04, 1.35, 8), pos: [0, 5.35, -0.62], rot: [Math.PI / 2, 0, 0] },
        { geo: new THREE.ConeGeometry(0.26, 0.28, 8), pos: [0, 5.4, -1.26] },
        { geo: new THREE.BoxGeometry(0.26, 0.04, 0.26), pos: [0, 5.2, -1.26] },
      ];
      g.add(batch(parts, ironMat, { cast: true }));
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), lampCoreMat); bulb.position.set(0, 5.06, -1.26); bulb.scale.set(1, 1.25, 1); g.add(bulb);
      const sp = new THREE.Sprite(glowLamp); sp.position.set(0, 5.05, -1.26); sp.scale.set(3.6, 3.6, 1); g.add(sp);
      return g;
    },
    hydrant() {
      const g = new THREE.Group();
      const redMat = new THREE.MeshStandardMaterial({ color: 0xc92f38, roughness: 0.52, metalness: 0.35 });
      const parts = [
        { geo: new THREE.CylinderGeometry(0.12, 0.15, 0.62, 12), pos: [0, 0.34, 0] },
        { geo: new THREE.SphereGeometry(0.135, 12, 8), pos: [0, 0.68, 0] },
        { geo: new THREE.CylinderGeometry(0.055, 0.055, 0.15, 8), pos: [0, 0.8, 0] },
        { geo: new THREE.CylinderGeometry(0.06, 0.06, 0.44, 8), pos: [0, 0.47, 0], rot: [Math.PI / 2, 0, 0] },
        { geo: new THREE.CylinderGeometry(0.17, 0.17, 0.08, 12), pos: [0, 0.05, 0] },
      ];
      g.add(batch(parts, redMat, { cast: true }));
      return g;
    },
    planter() {
      const g = new THREE.Group();
      const parts = [
        { geo: new THREE.BoxGeometry(1.45, 0.62, 0.7), pos: [0, 0.31, 0] },
        { geo: new THREE.BoxGeometry(1.6, 0.12, 0.82), pos: [0, 0.68, 0] },
      ];
      g.add(batch(parts, trimBase, { cast: true }));
      const bushes = [];
      for (const [x, y, z, r] of [[-0.45, 0.95, 0, 0.34], [0.0, 1.08, 0.05, 0.42], [0.45, 0.96, -0.02, 0.35], [0.15, 0.92, -0.2, 0.26]]) bushes.push({ geo: new THREE.IcosahedronGeometry(r, 3), pos: [x, y, z], scale: [1, 0.88, 0.9] });
      g.add(batch(bushes, ivyMat, { cast: true }));
      const flowers = [];
      for (const [x, y, z] of [[-0.4, 1.2, 0.22], [0.12, 1.42, 0.1], [0.48, 1.2, 0.16], [-0.05, 1.22, -0.3]]) flowers.push({ geo: new THREE.IcosahedronGeometry(0.07, 4), pos: [x, y, z] });
      const fm = new THREE.MeshStandardMaterial({ color: 0xff4e9a, roughness: 0.5, emissive: 0x5a1036, emissiveIntensity: 0.6 });
      g.add(batch(flowers, fm, { cast: false }));
      return g;
    },
    cones() {
      const g = new THREE.Group();
      const orange = new THREE.MeshStandardMaterial({ color: 0xff6a22, roughness: 0.6 });
      const white = new THREE.MeshStandardMaterial({ color: 0xf5eee0, roughness: 0.7 });
      for (const x of [-0.45, 0.35]) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.6, 12), orange); cone.position.set(x, 0.33, 0); cone.castShadow = true; g.add(cone);
        const base = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.055, 0.42), orange); base.position.set(x, 0.03, 0); g.add(base);
        const band = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.13, 0.12, 12, 1, true), white); band.position.set(x, 0.32, 0); g.add(band);
      }
      return g;
    },
    crate() {
      const g = new THREE.Group();
      const wood = new THREE.MeshStandardMaterial({ color: 0x6e5138, roughness: 0.86 });
      const p = [{ geo: new THREE.BoxGeometry(0.95, 0.82, 0.8), pos: [0, 0.41, 0] }, { geo: new THREE.BoxGeometry(1.02, 0.08, 0.86), pos: [0, 0.78, 0] }, { geo: new THREE.BoxGeometry(1.02, 0.08, 0.86), pos: [0, 0.06, 0] }];
      g.add(batch(p, wood, { cast: true }));
      // a leaning skateboard against the crate
      const deck = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.82, 0.045), new THREE.MeshStandardMaterial({ color: 0xb6ff3d, roughness: 0.55 }));
      deck.position.set(0.62, 0.42, 0.1); deck.rotation.z = -0.22; deck.castShadow = true; g.add(deck);
      return g;
    },
  };
  // props sit along the rear promenade so they frame the rider without ever
  // sliding between the camera and the action
  const propPlan = [
    { type: 'lamp', x: 1.5, z: -3.05, ry: 0 },
    { type: 'planter', x: 6.8, z: -3.35, ry: -0.08 },
    { type: 'hydrant', x: 11.4, z: -3.0, ry: 0.2 },
    { type: 'cones', x: 16.2, z: -3.3, ry: 0 },
    { type: 'crate', x: 20.5, z: -3.75, ry: -0.15 },
    { type: 'lamp', x: 25.5, z: -3.05, ry: 0 },
    { type: 'planter', x: 30.5, z: -3.35, ry: 0.1 },
    { type: 'hydrant', x: 36.0, z: -3.05, ry: 0 },
  ];
  for (const p of propPlan) {
    const g = propBuilders[p.type]();
    g.position.set(p.x, 0.16, p.z); g.rotation.y = p.ry || 0;
    scene.add(g); world.props.push({ group: g, type: p.type });
  }

  return world;
}
