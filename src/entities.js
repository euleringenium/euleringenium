import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* ------------------------------------------------------------------ *
 *  Track entities — open manholes, barriers, crates, explosive
 *  "BOOM!" barrels and Y2K mixtape pickups.
 * ------------------------------------------------------------------ */

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

function stripeTexture() {
  return canvasTex(256, 64, (x, w, h) => {
    x.fillStyle = '#ffcc1f'; x.fillRect(0, 0, w, h);
    x.fillStyle = '#14151c';
    for (let i = -h; i < w + h; i += 52) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 24, 0); x.lineTo(i + 24 - h, h); x.lineTo(i - h, h); x.closePath(); x.fill(); }
    x.fillStyle = 'rgba(0,0,0,0.22)'; x.fillRect(0, h - 9, w, 9);
    for (let i = 0; i < 70; i++) { x.fillStyle = 'rgba(255,255,255,0.12)'; x.fillRect((i * 73) % w, (i * 29) % h, 4 + (i % 7), 2); }
  });
}

function woodTexture() {
  return canvasTex(256, 256, (x, w, h) => {
    x.fillStyle = '#76573a'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 5; i++) {
      const px = i * w / 5;
      x.fillStyle = i % 2 ? '#6d4f34' : '#80603f'; x.fillRect(px + 2, 0, w / 5 - 4, h);
      for (let k = 0; k < 7; k++) { x.strokeStyle = 'rgba(35,20,8,0.26)'; x.lineWidth = 1 + (k % 2); x.beginPath(); const yy = (k * 41 + i * 17) % h; x.moveTo(px + 6, yy); x.bezierCurveTo(px + 22, yy + 9, px + 32, yy - 6, px + 44, yy + 3); x.stroke(); }
      x.fillStyle = 'rgba(0,0,0,0.4)'; x.fillRect(px, 0, 3, h);
    }
    // stencilled star
    x.save(); x.translate(w / 2, h / 2); x.strokeStyle = 'rgba(182,255,61,0.82)'; x.lineWidth = 9; x.lineJoin = 'round';
    x.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 34 : 72, a = -Math.PI / 2 + i * Math.PI / 5; x[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } x.closePath(); x.stroke(); x.restore();
    x.fillStyle = 'rgba(0,0,0,0.2)'; x.fillRect(0, 0, w, 10); x.fillRect(0, h - 10, w, 10);
  });
}

function cassetteTexture() {
  return canvasTex(256, 160, (x, w, h) => {
    x.fillStyle = '#171923'; x.fillRect(0, 0, w, h);
    x.fillStyle = '#b6ff3d'; x.fillRect(10, 12, w - 20, 34);
    x.fillStyle = '#0b0d13'; x.font = '400 25px Bungee, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('NIX MIX · 04', w / 2, 30);
    x.fillStyle = '#f2eadb'; x.fillRect(14, 52, w - 28, 74);
    // tape window with reels
    x.fillStyle = '#1a1420'; x.beginPath(); x.roundRect(34, 62, w - 68, 48, 12); x.fill();
    for (const rx of [82, 174]) {
      x.fillStyle = '#0b0d13'; x.beginPath(); x.arc(rx, 86, 20, 0, 7); x.fill();
      x.fillStyle = '#f2eadb'; x.beginPath(); x.arc(rx, 86, 9, 0, 7); x.fill();
      for (let k = 0; k < 6; k++) { x.strokeStyle = '#b6ff3d'; x.lineWidth = 3; x.beginPath(); x.moveTo(rx + Math.cos(k) * 10, 86 + Math.sin(k) * 10); x.lineTo(rx + Math.cos(k) * 18, 86 + Math.sin(k) * 18); x.stroke(); }
    }
    x.fillStyle = '#ff2d90'; x.beginPath(); x.moveTo(18, h - 12); x.lineTo(w - 18, h - 12); x.lineTo(w - 36, h - 36); x.lineTo(36, h - 36); x.closePath(); x.fill();
    x.fillStyle = '#171923'; x.beginPath(); x.arc(44, h - 22, 5, 0, 7); x.arc(w - 44, h - 22, 5, 0, 7); x.fill();
  });
}

function hdr(color, k = 2) { return new THREE.Color(color).multiplyScalar(k); }

export function createEntityFactory(scene, tex) {
  const layer = new THREE.Group(); layer.name = 'entities'; scene.add(layer);
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x20232d, roughness: 0.42, metalness: 0.72, envMapIntensity: 0.9 });
  const holeMat = new THREE.MeshBasicMaterial({ color: 0x010207 });
  const holeWallMat = new THREE.MeshBasicMaterial({ color: 0x05060c, side: THREE.BackSide });
  const stripeMat = new THREE.MeshStandardMaterial({ map: stripeTexture(), roughness: 0.62, metalness: 0.05, emissive: 0x1a1302, emissiveIntensity: 0.25 });
  const woodMat = new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.85 });
  const woodEdgeMat = new THREE.MeshStandardMaterial({ color: 0x3a2a1b, roughness: 0.8 });
  const lampMat = new THREE.MeshBasicMaterial({ color: hdr(0xff8a20, 2.4) });
  const barrelMat = new THREE.MeshStandardMaterial({ map: tex.barrelLabel, roughness: 0.4, metalness: 0.25, emissiveMap: tex.barrelLabel, emissive: 0xffffff, emissiveIntensity: 0.22 });
  const barrelRimMat = new THREE.MeshStandardMaterial({ color: 0x1a1c25, roughness: 0.35, metalness: 0.8 });
  const cassetteMat = new THREE.MeshStandardMaterial({ map: cassetteTexture(), roughness: 0.42, metalness: 0.2, emissiveMap: null, emissive: 0xffffff, emissiveIntensity: 0.0 });
  cassetteMat.emissiveMap = cassetteMat.map; cassetteMat.emissiveIntensity = 0.42;
  const cassetteSideMat = new THREE.MeshStandardMaterial({ color: 0x11131b, roughness: 0.45, metalness: 0.25 });

  const steamMatA = new THREE.SpriteMaterial({ map: tex.puff, color: 0xa9b8d8, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.NormalBlending });
  const steamMatB = new THREE.SpriteMaterial({ map: tex.puff, color: 0x8f9bbd, transparent: true, opacity: 0.13, depthWrite: false, blending: THREE.NormalBlending });
  const themeGlow = {
    pink: new THREE.SpriteMaterial({ map: tex.glow, color: 0xff3ba6, transparent: true, opacity: 0.62, depthWrite: false, blending: THREE.AdditiveBlending }),
    lime: new THREE.SpriteMaterial({ map: tex.glow, color: 0xb6ff3d, transparent: true, opacity: 0.58, depthWrite: false, blending: THREE.AdditiveBlending }),
    orange: new THREE.SpriteMaterial({ map: tex.glow, color: 0xff8a2e, transparent: true, opacity: 0.62, depthWrite: false, blending: THREE.AdditiveBlending }),
  };
  const themeMat = {
    pink: new THREE.MeshStandardMaterial({ color: 0xff2d90, roughness: 0.38, metalness: 0.5, emissive: 0x8a0f45, emissiveIntensity: 0.8 }),
    lime: new THREE.MeshStandardMaterial({ color: 0xb6ff3d, roughness: 0.38, metalness: 0.5, emissive: 0x4a7a0c, emissiveIntensity: 0.8 }),
    orange: new THREE.MeshStandardMaterial({ color: 0xff7a2e, roughness: 0.38, metalness: 0.5, emissive: 0x7a2a08, emissiveIntensity: 0.8 }),
  };
  const tokenGlow = new THREE.SpriteMaterial({ map: tex.glow, color: 0xb6ff3d, transparent: true, opacity: 0.38, depthWrite: false, blending: THREE.AdditiveBlending });
  const barrierGlow = new THREE.SpriteMaterial({ map: tex.glow, color: 0xff8a2e, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending });

  // shared geometries
  const holeGeo = new THREE.CircleGeometry(0.52, 30); holeGeo.rotateX(-Math.PI / 2);
  const holeWallGeo = new THREE.CylinderGeometry(0.52, 0.4, 0.4, 30, 1, true);
  const ringGeo = new THREE.TorusGeometry(0.57, 0.085, 8, 30); ringGeo.rotateX(Math.PI / 2);
  const coverGeo = new THREE.CylinderGeometry(0.49, 0.49, 0.048, 28);
  const coverRing1 = new THREE.TorusGeometry(0.36, 0.02, 5, 24); coverRing1.rotateX(Math.PI / 2);
  const coverRing2 = new THREE.TorusGeometry(0.18, 0.02, 5, 20); coverRing2.rotateX(Math.PI / 2);
  const coverBarGeo = new THREE.BoxGeometry(0.76, 0.03, 0.05);
  const coverMerged = (() => {
    const gs = [];
    const add = (g, m) => { const n = g.index ? g.toNonIndexed() : g.clone(); n.applyMatrix4(m); gs.push(n); };
    add(coverGeo, new THREE.Matrix4());
    add(coverRing1, new THREE.Matrix4().makeTranslation(0, 0.028, 0));
    add(coverRing2, new THREE.Matrix4().makeTranslation(0, 0.03, 0));
    for (let i = 0; i < 3; i++) { const m = new THREE.Matrix4().makeRotationY(i * Math.PI / 3); m.setPosition(0, 0.03, 0); add(coverBarGeo, m); }
    return mergeGeometries(gs, false);
  })();
  const coverMat = new THREE.MeshStandardMaterial({ color: 0x3a3f4b, roughness: 0.42, metalness: 0.74, envMapIntensity: 1.0 });

  const boardGeo = new THREE.BoxGeometry(1.62, 0.34, 0.075);
  const boardLowGeo = new THREE.BoxGeometry(1.5, 0.17, 0.065);
  const tubeLegGeo = (() => {
    const gs = [];
    const addTube = (a, b, r = 0.032) => {
      const dir = new THREE.Vector3().subVectors(b, a); const len = dir.length();
      const g = new THREE.CylinderGeometry(r, r, len, 8);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
      const m = new THREE.Matrix4().compose(new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
      g.applyMatrix4(m); gs.push(g.index ? g.toNonIndexed() : g);
    };
    for (const sx of [-0.68, 0.68]) for (const sz of [-1, 1]) {
      addTube(new THREE.Vector3(sx, 0.04, sz * 0.26), new THREE.Vector3(sx, 0.98, 0));
      addTube(new THREE.Vector3(sx, 0.04, sz * 0.26), new THREE.Vector3(sx, 0.04, -sz * 0.26));
    }
    addTube(new THREE.Vector3(-0.68, 0.4, 0), new THREE.Vector3(0.68, 0.4, 0));
    return mergeGeometries(gs, false);
  })();
  const crateBaseGeo = new THREE.BoxGeometry(1.05, 0.82, 0.86);
  const crateTopGeo = new THREE.BoxGeometry(0.72, 0.6, 0.66);
  const crateEdgeParts = (() => {
    const gs = [];
    const add = (w, h, d, x, y, z) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); gs.push(g.toNonIndexed()); };
    // edge battens on the big crate
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(0.07, 0.86, 0.07, sx * 0.5, 0.41, sz * 0.41);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(0.06, 0.64, 0.06, 0.33 + sx * 0.0, 1.1, sz * 0.31);
    return mergeGeometries(gs, false);
  })();
  const barrelBodyGeo = new THREE.CylinderGeometry(0.3, 0.34, 0.86, 22, 1, false);
  const barrelRimGeo = new THREE.TorusGeometry(0.318, 0.028, 8, 24); barrelRimGeo.rotateX(Math.PI / 2);
  const cassetteBodyGeo = new THREE.BoxGeometry(0.44, 0.285, 0.075);
  const cassetteFaceGeo = new THREE.PlaneGeometry(0.4, 0.245);

  function addToLayer(group) { layer.add(group); return group; }

  function spawnManhole(x, z) {
    const g = new THREE.Group();
    const hole = new THREE.Mesh(holeGeo, holeMat); hole.position.y = 0.018; g.add(hole);
    const wall = new THREE.Mesh(holeWallGeo, holeWallMat); wall.position.y = -0.19; g.add(wall);
    const ring = new THREE.Mesh(ringGeo, ironMat); ring.position.y = 0.035; ring.castShadow = true; ring.receiveShadow = true; g.add(ring);
    const cover = new THREE.Mesh(coverMerged, coverMat); cover.position.set(0.86, 0.11, 0.1); cover.rotation.set(0.12, 0.5, 0.3); cover.castShadow = true; g.add(cover);
    // little hazard cone beside the hole
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.38, 10), new THREE.MeshStandardMaterial({ color: 0xff7a22, roughness: 0.6 }));
    cone.position.set(-0.58, 0.2, 0.42); cone.castShadow = true; g.add(cone);
    const coneBase = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.04, 0.3), cone.material); coneBase.position.set(-0.58, 0.02, 0.42); g.add(coneBase);
    // roiling steam columns (soft layered sprites)
    const steam = [];
    for (let i = 0; i < 4; i++) {
      const sp = new THREE.Sprite(i % 2 ? steamMatB : steamMatA);
      sp.position.set((i - 1.5) * 0.13, 0.45, -0.06 + (i % 2) * 0.12);
      sp.scale.set(1.5 + i * 0.25, 1.6 + i * 0.22, 1);
      g.add(sp); steam.push(sp);
    }
    g.position.set(x, 0, z);
    addToLayer(g);
    return { kind: 'manhole', group: g, x, z, y: 0, colW: 0.52, colZ: 0.52, height: 0, steam, phase: Math.random() * 5, hit: false, dead: false };
  }

  function spawnBarrier(x, z) {
    const g = new THREE.Group();
    const legs = new THREE.Mesh(tubeLegGeo, ironMat); legs.castShadow = true; g.add(legs);
    const board = new THREE.Mesh(boardGeo, stripeMat); board.position.set(0, 0.82, 0.02); board.castShadow = true; g.add(board);
    const board2 = new THREE.Mesh(boardLowGeo, stripeMat); board2.position.set(0, 0.42, 0.02); board2.castShadow = true; g.add(board2);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 8), lampMat); lamp.position.set(0, 1.06, 0); g.add(lamp);
    const gl = new THREE.Sprite(barrierGlow); gl.position.set(0, 1.07, 0.05); gl.scale.set(1.5, 1.5, 1); g.add(gl);
    g.position.set(x, 0, z);
    addToLayer(g);
    return { kind: 'barrier', group: g, x, z, y: 0, colW: 0.78, colZ: 0.32, height: 1.0, lamp, glow: gl, hit: false, dead: false, phase: Math.random() * 6 };
  }

  function spawnCrate(x, z) {
    const g = new THREE.Group();
    const base = new THREE.Mesh(crateBaseGeo, woodMat); base.position.y = 0.41; base.castShadow = true; base.receiveShadow = true; g.add(base);
    const top = new THREE.Mesh(crateTopGeo, woodMat); top.position.set(0.08, 1.11, 0.03); top.rotation.y = 0.22; top.castShadow = true; g.add(top);
    const edges = new THREE.Mesh(crateEdgeParts, woodEdgeMat); edges.castShadow = true; g.add(edges);
    const tape = new THREE.Mesh(new THREE.PlaneGeometry(0.98, 0.13), new THREE.MeshStandardMaterial({ color: 0xb6ff3d, roughness: 0.65, emissive: 0x2b4c06, emissiveIntensity: 0.4 }));
    tape.position.set(0, 0.66, 0.431); g.add(tape);
    g.position.set(x, 0, z);
    addToLayer(g);
    return { kind: 'crate', group: g, x, z, y: 0, colW: 0.6, colZ: 0.45, height: 1.38, hit: false, dead: false };
  }

  function spawnBarrel(x, z, theme = 'pink') {
    const g = new THREE.Group();
    const body = new THREE.Mesh(barrelBodyGeo, barrelMat); body.rotation.y = -Math.PI * 0.75; body.castShadow = true; g.add(body);
    const rimT = new THREE.Mesh(barrelRimGeo, themeMat[theme]); rimT.position.y = 0.4; rimT.castShadow = true; g.add(rimT);
    const rimB = new THREE.Mesh(barrelRimGeo, themeMat[theme]); rimB.position.y = -0.4; rimB.castShadow = true; g.add(rimB);
    const core = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.022, 6, 24), themeMat[theme]); core.rotation.x = Math.PI / 2; core.position.y = 0.02; g.add(core);
    const gl = new THREE.Sprite(themeGlow[theme]); gl.scale.set(2.7, 2.7, 1); gl.position.set(0.05, 0.05, 0.2); g.add(gl);
    g.position.set(x, 0.46, z);
    addToLayer(g);
    return { kind: 'barrel', group: g, x, z, y: 0.46, baseY: 0.46, colW: 0.4, colZ: 0.4, height: 0.95, theme, hit: false, dead: false, phase: Math.random() * 6 };
  }

  function spawnToken(x, z, y = 1.2, phase = 0) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(cassetteBodyGeo, cassetteSideMat); body.castShadow = true; g.add(body);
    const f1 = new THREE.Mesh(cassetteFaceGeo, cassetteMat); f1.position.z = 0.0385; g.add(f1);
    const f2 = new THREE.Mesh(cassetteFaceGeo, cassetteMat); f2.position.z = -0.0385; f2.rotation.y = Math.PI; g.add(f2);
    const gl = new THREE.Sprite(tokenGlow); gl.scale.set(1.55, 1.55, 1); g.add(gl);
    g.position.set(x, y, z);
    addToLayer(g);
    return { kind: 'token', group: g, x, z, y, baseY: y, colW: 0.3, colZ: 0.36, height: 0.5, hit: false, dead: false, phase };
  }

  function spawnTokenArc(x, z, count = 5, spread = 0.95) {
    const arr = [];
    for (let i = 0; i < count; i++) {
      const yy = 1.08 + Math.sin((i / Math.max(1, count - 1)) * Math.PI) * 1.12;
      arr.push(spawnToken(x + i * spread, z, yy, i * 0.5));
    }
    return arr;
  }

  return { layer, spawnManhole, spawnBarrier, spawnCrate, spawnBarrel, spawnToken, spawnTokenArc, steamMatA, steamMatB };
}
