import * as THREE from 'three';
import {
  makeStoneTextures, makePaverTextures, makeSkinTextures, makeDenimTextures,
  makePuffTexture, makeGlowTexture, makeSparkTexture, makeWindowTexture,
  makeFlagTexture, makeTeePrintTexture, makeBarrelLabelTexture,
} from './textures.js';
import { createWorld } from './world.js';
import { createRider, createRiderMaterials } from './rider.js';
import { FxSystem } from './fx.js';
import { createEntityFactory } from './entities.js';
import { PostFX } from './post.js';
import { SoundFX } from './audio.js';
import { MoCapRunner, makeRunnerPalette } from './human.js';

/* ------------------------------------------------------------------ *
 *  NIX — BMX STREET · PLAZA DE LA CATEDRAL VIEJA
 *  A side-scrolling 3D BMX stunt run through a gothic dusk plaza.
 * ------------------------------------------------------------------ */

const $ = (id) => document.getElementById(id);
const canvas = $('gl');
const hud = $('hud');
const overlayMenu = $('overlay-menu');
const overlayPause = $('overlay-pause');
const overlayOver = $('overlay-over');
const touchEl = $('touch');
const guardEl = $('guard');
const feedEl = $('feed');
const comboEl = $('combo');
const comboX = $('combo-x');
const livesEl = $('lives');
const hudScore = $('hud-score');
const hudBest = $('hud-best');
const hudSpeed = $('hud-speed');
const hudDist = $('hud-dist');
const hudBoostFill = $('hud-boost-fill');
const hudBoostPct = $('hud-boost-pct');
const hudBoost = hudBoostFill.closest('.boost');
const menuBest = $('menu-best');
const overScore = $('over-score');
const overDist = $('over-dist');
const overTokens = $('over-tokens');
const overBest = $('over-best');
const overLine = $('over-line');

const PX = 0.2;
const SPAWN_X = 18.5;
const LANES = [-1.8, 0, 1.8];
const Z_MIN = -2.3;
const Z_MAX = 2.2;
const GRAV = 25;
const JUMP_V = 9.1;
const FLASH_MAX = 0.42;
const BEST_KEY = 'nix-bmx-best-v1';

const TRICKS = {
  nohander: { name: 'NO-HANDER', pts: 300, dur: 0.5 },
  barspin: { name: 'BARSPIN', pts: 350, dur: 0.44 },
  spin360: { name: '360 SPIN', pts: 500, dur: 0.58 },
  table: { name: 'TABLE TOP', pts: 400, dur: 0.5 },
};

const CRASH_LABELS = {
  manhole: '¡ALCANTARILLA!',
  barrier: '¡VALLADA!',
  crate: '¡CAJÓN!',
  ped: '¡PEATÓN!',
  trick: 'TRUCO A MEDIAS',
  explosion: '¡BOOM!',
};

/* ------------------------------- STATE ------------------------------- */
const G = {
  state: 'boot', booted: false, pendingStart: false,
  animTime: 0, menuT: 0,
  time: 0, dist: 0, score: 0, lives: 3, tokens: 0,
  speed: 9.8, baseSpeed: 9.8, speedK: 0, boost: 0.65, boosting: false,
  z: 0, vz: 0, y: 0, vy: 0, grounded: true, jumping: false, crankAngle: 0,
  airTime: 0, jumpT: 0, trick: null, combo: 0, crash: null, invuln: 0, pendingOver: false,
  nextPatternAt: 2.5, nextRunnerAt: 36,
  shake: 0, flashT: 0, flashCol: [1, 0.4, 0.1], guardT: 0,
  frameDx: 0, overT: 0, newBest: false,
  camPos: new THREE.Vector3(-3.3, 2.35, 6.9),
  camLook: new THREE.Vector3(1.1, 1.06, -0.35),
  camFov: 42,
};

const sound = new SoundFX();
const keys = new Set();
const virtual = { left: false, right: false, boost: false, jumpHeld: false };

let renderer, scene, camera, post, world, rider, fx, factory, tex;
let runners = [];
let ents = [];
let spawnQueue = [];
let chain = [];
let softRenderer = false;

/* ------------------------------- UI UTILS ---------------------------- */
const fmt = (n) => String(Math.max(0, Math.floor(n))).padStart(6, '0');
function getBest() { try { return parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0; } catch { return 0; } }
function setBest(v) { try { localStorage.setItem(BEST_KEY, String(v)); } catch { /* private mode */ } }

function addFeed(text, pts, cls = '') {
  if (!feedEl) return;
  const el = document.createElement('div');
  el.className = 'feed-item ' + cls;
  const s = document.createElement('span');
  s.textContent = text;
  el.appendChild(s);
  if (pts) { const b = document.createElement('b'); b.textContent = pts; el.appendChild(b); }
  feedEl.prepend(el);
  while (feedEl.children.length > 4) feedEl.lastElementChild.remove();
  setTimeout(() => el.remove(), 1520);
}

function updateLivesUI() {
  if (!livesEl) return;
  livesEl.innerHTML = '';
  for (let i = 0; i < 3; i++) {
    const s = document.createElement('span');
    s.className = 'life' + (i >= G.lives ? ' lost' : '');
    livesEl.appendChild(s);
  }
}

function updateComboUI(pop = false) {
  if (!comboEl) return;
  if (G.combo > 0) {
    comboEl.classList.add('on');
    comboX.textContent = 'x' + G.combo;
    if (pop) { comboEl.classList.remove('pop'); void comboEl.offsetWidth; comboEl.classList.add('pop'); }
  } else {
    comboEl.classList.remove('on');
  }
}

let lastScore = -1, lastSpeed = -1, lastBoost = -1, lastDist = -1, lastBoostActive = null;
function updateHUD(force = false) {
  const sc = Math.floor(G.score);
  if (force || sc !== lastScore) { hudScore.textContent = fmt(sc); lastScore = sc; }
  const sp = Math.round(G.speed * 3.6);
  if (force || sp !== lastSpeed) { hudSpeed.textContent = String(sp); lastSpeed = sp; }
  const bp = Math.round(THREE.MathUtils.clamp(G.boost, 0, 1) * 100);
  if (force || bp !== lastBoost) { hudBoostFill.style.width = bp + '%'; hudBoostPct.textContent = bp + '%'; lastBoost = bp; }
  if (force || G.boosting !== lastBoostActive) { hudBoost.classList.toggle('active', G.boosting); lastBoostActive = G.boosting; }
  const d = Math.floor(G.dist);
  if (force || d !== lastDist) { hudDist.textContent = String(d); lastDist = d; }
}

function updateBestUI() {
  const b = getBest();
  if (menuBest) menuBest.textContent = fmt(b);
  if (hudBest) hudBest.textContent = fmt(b);
}

function setOverlay(el, show) { el.classList.toggle('show', show); }

function showFatal(err) {
  const el = $('fatal');
  el.classList.remove('hidden');
  el.innerHTML = 'NIX NO PUDO ARRANCAR<br><small style="font-family:\'Space Grotesk\',sans-serif;font-size:14px;opacity:.8">' +
    String(err && err.message ? err.message : err) + '</small>';
}

/* ------------------------- SHARED TINY HELPERS ----------------------- */
function rndPick(arr) { return arr[(Math.random() * arr.length) | 0]; }
function shuffled(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function addShake(v) { G.shake = Math.min(1.15, Math.max(G.shake, v)); }
function flash(col, t = 0.3) { G.flashCol = col; G.flashT = Math.max(G.flashT, t); }

/* --------------------------- SPAWN FUNCTIONS ------------------------- */
function spawnEnt(e) { e.x = e.group.position.x; ents.push(e); return e; }

function spawnTokensArc(x, z, count = 5, spread = 0.9) {
  const arr = factory.spawnTokenArc(x, z, count, spread);
  for (const t of arr) { t.x = t.group.position.x; t.baseX = t.x; ents.push(t); }
  return arr;
}

function spawnTokensLine(x, z, count = 4, step = 0.85, y = 1.13) {
  const arr = [];
  for (let i = 0; i < count; i++) {
    const t = factory.spawnToken(x + i * step, z, y, i * 0.41 + Math.random() * 0.3);
    t.x = t.group.position.x; ents.push(t); arr.push(t);
  }
  return arr;
}

function clearEntities() {
  for (const e of ents) {
    if (e.group.parent) e.group.parent.remove(e.group);
    e.group.visible = false;
    e.dead = true;
  }
  ents = [];
  spawnQueue = [];
  chain = [];
}

let runnerPoolBuilt = false;
function buildRunners() {
  if (runnerPoolBuilt) return;
  runnerPoolBuilt = true;
  for (let i = 0; i < 3; i++) {
    const palette = makeRunnerPalette(THREE, i);
    const runner = new MoCapRunner({
      ...palette,
      cadence: 2.5 + i * 0.09,
      stride: 0.64,
      lean: 0.13,
      arms: i % 2 === 0 ? 'swing' : 'pump',
      phase: i * 0.29,
      seed: i + 1,
    });
    const root = runner.root;
    root.visible = false;
    scene.add(root);
    runners.push({ runner, root, active: false, x: 0, z: 0, hitT: 0, hitDir: 1, runSpeed: 2.4, seed: i * 1.7 });
  }
}

function clearRunners() {
  for (const r of runners) {
    r.active = false; r.hitT = 0; r.root.visible = false;
    r.root.rotation.set(0, 0, 0); r.root.position.set(0, 0, 0);
  }
}

function spawnRunner() {
  const r = runners.find((p) => !p.active && p.hitT <= 0);
  if (!r) return false;
  r.active = true; r.hitT = 0; r.x = 19.2;
  r.z = rndPick(LANES) + (Math.random() - 0.5) * 0.5;
  r.z = THREE.MathUtils.clamp(r.z, Z_MIN, Z_MAX);
  r.runSpeed = 2.15 + Math.random() * 0.95;
  r.hitDir = Math.random() < 0.5 ? -1 : 1;
  r.runner.phase = Math.random();
  r.root.visible = true;
  r.root.rotation.set(0, 0, 0);
  r.root.position.set(r.x, 0, r.z);
  // little welcome dust for the incoming jogger
  fx.dustBurst(new THREE.Vector3(r.x, 0.15, r.z), { count: 6, spread: 0.3, up: 0.5, size: 0.32, grow: 1.5, alpha: 0.28, color: [0.48, 0.45, 0.58], life: 0.7 });
  return true;
}

function updateRunners(dt, dx) {
  for (const r of runners) {
    if (!r.active) continue;
    if (r.hitT > 0) {
      r.hitT -= dt;
      const k = 1 - Math.max(0, r.hitT) / 1.15;
      const tip = Math.min(1, k * 3.4);
      r.root.rotation.x = r.hitDir * tip * 1.35;
      r.root.position.y = Math.max(0, Math.sin(Math.min(1, k) * Math.PI)) * 0.18;
      r.x -= Math.max(0, dx - 0.6 * dt);
      r.root.position.x = r.x; r.root.position.z = r.z;
      if (r.hitT <= 0) { r.active = false; r.root.visible = false; r.root.rotation.set(0, 0, 0); r.root.position.y = 0; }
      continue;
    }
    r.x -= dx - r.runSpeed * dt;
    r.runner.update(dt, 1);
    r.root.position.set(r.x, 0, r.z + Math.sin(r.runner.phase * Math.PI * 2 + r.seed) * 0.08);
    r.root.rotation.x = 0;
    if (r.x < -8.5) { r.active = false; r.root.visible = false; continue; }
    if (G.state === 'playing' && !G.crash && G.invuln <= 0) {
      if (Math.abs(r.x - PX) < 0.5 && Math.abs(r.z - G.z) < 0.48 && G.y < 1.42) {
        r.hitT = 1.15;
        fx.dustBurst(new THREE.Vector3(r.x, 0.6, r.z), { count: 10, spread: 0.45, up: 1.4, size: 0.5, grow: 1.8, alpha: 0.36, color: [0.55, 0.5, 0.6], life: 0.8 });
        bail('ped');
        if (G.state !== 'playing') return;
      }
    }
  }
}

/* --------------------------- PATTERN DIRECTOR ------------------------ */
function pickPattern(atDist) {
  const diff = Math.min(1, atDist / 430);
  const r = Math.random();
  const [a, b, c] = shuffled(LANES);
  let len = 11;

  if (r < 0.13) {
    // token arc breather
    spawnQueue.push({ at: atDist, fn: () => { spawnTokensArc(SPAWN_X - 1.7, a, 5, 0.9); } });
    if (diff > 0.15) spawnQueue.push({ at: atDist + 4.2, fn: () => { spawnTokensLine(SPAWN_X - 0.8, b, 3, 0.88, 1.14); } });
    len = 9;
  } else if (r < 0.31) {
    // barriers to hop, cassettes arcing over the top
    spawnQueue.push({ at: atDist, fn: () => {
      spawnEnt(factory.spawnBarrier(SPAWN_X, a));
      spawnTokensArc(SPAWN_X - 1.72, a, 5, 0.86);
    } });
    len = 9.5;
    if (diff > 0.1 && Math.random() < 0.78) {
      spawnQueue.push({ at: atDist + 5.5, fn: () => {
        spawnEnt(factory.spawnBarrier(SPAWN_X, b));
        spawnTokensArc(SPAWN_X - 1.72, b, 5, 0.86);
      } });
      len = 15;
    }
  } else if (r < 0.47) {
    // tall crate hop
    spawnQueue.push({ at: atDist, fn: () => {
      spawnEnt(factory.spawnCrate(SPAWN_X, a));
      spawnTokensArc(SPAWN_X - 1.7, a, 5, 0.86);
    } });
    len = 10;
    if (diff > 0.32 && Math.random() < 0.65) {
      spawnQueue.push({ at: atDist + 5.4, fn: () => { spawnEnt(factory.spawnBarrel(SPAWN_X, b, rndPick(['pink', 'lime', 'orange']))); } });
      len = 14;
    }
  } else if (r < 0.63) {
    // two open manholes, safe lane has a cassette line
    spawnQueue.push({ at: atDist, fn: () => {
      spawnEnt(factory.spawnManhole(SPAWN_X, a));
      spawnEnt(factory.spawnManhole(SPAWN_X, b));
      spawnTokensLine(SPAWN_X - 1.3, c, 4, 0.82, 1.13);
    } });
    len = 10;
  } else if (r < 0.79) {
    // BOOM barrels in two lanes, cassettes in the safe lane
    const theme = rndPick(['pink', 'lime', 'orange']);
    spawnQueue.push({ at: atDist, fn: () => {
      spawnEnt(factory.spawnBarrel(SPAWN_X, a, theme));
      spawnEnt(factory.spawnBarrel(SPAWN_X + 1.05, b, theme));
      spawnTokensLine(SPAWN_X - 1.65, c, 5, 0.86, 1.13);
    } });
    len = 11;
  } else if (r < 0.9 && atDist > 90) {
    // gauntlet: barrier → crate → barrels
    spawnQueue.push({ at: atDist, fn: () => {
      spawnEnt(factory.spawnBarrier(SPAWN_X, a));
      spawnTokensArc(SPAWN_X - 1.72, a, 5, 0.86);
    } });
    spawnQueue.push({ at: atDist + 5.4, fn: () => {
      spawnEnt(factory.spawnCrate(SPAWN_X, b));
      spawnTokensArc(SPAWN_X - 1.7, b, 5, 0.86);
    } });
    spawnQueue.push({ at: atDist + 10.8, fn: () => {
      spawnEnt(factory.spawnBarrel(SPAWN_X, c, rndPick(['pink', 'lime', 'orange'])));
      spawnEnt(factory.spawnBarrel(SPAWN_X + 1.1, a, rndPick(['pink', 'lime', 'orange'])));
    } });
    len = 19;
  } else {
    // cassette slalom + late barrier
    spawnQueue.push({ at: atDist, fn: () => { spawnTokensLine(SPAWN_X - 1.8, a, 4, 0.86, 1.14); } });
    spawnQueue.push({ at: atDist + 4.2, fn: () => { spawnTokensLine(SPAWN_X - 1.8, b, 4, 0.86, 1.14); } });
    spawnQueue.push({ at: atDist + 8.4, fn: () => {
      spawnTokensLine(SPAWN_X - 2.4, c, 4, 0.86, 1.14);
      spawnEnt(factory.spawnBarrier(SPAWN_X + 1.9, c));
    } });
    len = 16;
  }
  return len;
}

function processSpawns() {
  while (spawnQueue.length && spawnQueue[0].at <= G.dist) {
    const item = spawnQueue.shift();
    try { item.fn(); } catch (err) { console.error(err); }
  }
}

/* ---------------------------- SCORE / BABY --------------------------- */
function addScore(pts, label, cls = '') {
  const p = Math.round(pts);
  if (p <= 0) return;
  G.score += p;
  if (label) addFeed(label, '+' + p, cls);
}

function collectToken(e) {
  e.dead = true;
  e.group.visible = false;
  G.tokens += 1;
  G.score += 120;
  G.boost = Math.min(1, G.boost + 0.065);
  sound.pickup();
  fx.sparksBurst(new THREE.Vector3(e.x, e.y, e.z), { count: 9, speed: 2.2, up: 1.4, life: 0.35, size: 0.07 });
  if (G.tokens % 5 === 0) addFeed(`CASSETTES x${G.tokens}`, '', 'pickup');
}

function finishTrick() {
  const tr = G.trick;
  if (!tr) return;
  G.trick = null;
  G.combo += 1;
  const pts = tr.pts * G.combo;
  addScore(pts, tr.name + (G.combo > 1 ? ` · x${G.combo}` : ''), 'trick');
  G.boost = Math.min(1, G.boost + 0.12 + 0.02 * G.combo);
  updateComboUI(true);
  sound.trick();
  if (G.combo > 1) sound.combo(G.combo);
}

function doTrick(type) {
  if (G.state !== 'playing' || G.crash || G.grounded) return;
  const def = TRICKS[type];
  if (!def) return;
  if (G.trick) {
    if (G.trick.p < 0.68) return;
    finishTrick();
  }
  G.trick = { type, name: def.name, pts: def.pts, dur: def.dur, t: 0, p: 0 };
  updateComboUI(false);
}

function bail(kind) {
  if (G.state !== 'playing' || G.crash) return;
  G.trick = null;
  G.combo = 0;
  updateComboUI(false);
  G.lives -= 1;
  updateLivesUI();
  sound.crash();
  addShake(kind === 'explosion' ? 0.95 : 0.55);
  flash(kind === 'explosion' ? [1.0, 0.45, 0.12] : [1.0, 0.14, 0.3], kind === 'explosion' ? 0.42 : 0.3);
  G.guardT = 0.5;
  G.crash = { kind, t: 0, dur: kind === 'explosion' ? 1.15 : 1.0, p: 0 };
  G.grounded = true; G.vy = 0; G.y = 0; G.jumping = false; G.airTime = 0;
  G.vz *= 0.15;
  fx.dustBurst(new THREE.Vector3(PX, 0.25, G.z), {
    count: 16, spread: 0.6, up: 1.6, size: 0.6, grow: 1.9, alpha: 0.45,
    color: [0.55, 0.5, 0.6], life: 0.9,
  });
  addFeed(CRASH_LABELS[kind] || '¡CAÍDA!', '-1 ♥', 'crash');
  if (G.lives <= 0) G.pendingOver = true;
}

function detonate(e, causeCrash) {
  if (e.dead) return;
  e.dead = true;
  e.hit = true;
  e.group.visible = false;
  const theme = e.theme || 'orange';
  const pos = new THREE.Vector3(e.x, 0.62, e.z);
  fx.explode(pos, { scale: 3.15, life: 4.4, theme, count: 2 });
  sound.explosion();
  addShake(1.0);
  flash(theme === 'lime' ? [0.55, 1.0, 0.28] : theme === 'pink' ? [1.0, 0.25, 0.62] : [1.0, 0.5, 0.14], FLASH_MAX);
  addScore(300, 'BOOM!', 'boom');
  G.boost = Math.min(1, G.boost + 0.16);
  // chain-react nearby barrels shortly after
  for (const o of ents) {
    if (o === e || o.dead || o.kind !== 'barrel') continue;
    if (Math.abs(o.x - e.x) < 2.6 && Math.abs(o.z - e.z) < 2.05) {
      chain.push({ t: 0.15 + Math.random() * 0.14, e: o });
    }
  }
  if (causeCrash) bail('explosion');
}

function updateChain(dt) {
  for (let i = chain.length - 1; i >= 0; i--) {
    chain[i].t -= dt;
    if (chain[i].t <= 0) {
      const e = chain[i].e;
      chain.splice(i, 1);
      if (e && !e.dead) detonate(e, false);
    }
  }
}

function obstacleClearH(e) {
  switch (e.kind) {
    case 'barrier': return 0.9;
    case 'crate': return 1.27;
    case 'manhole': return 0.44;
    case 'barrel': return 0.95;
    case 'ped': return 1.42;
    default: return 99;
  }
}

function handleHit(e) {
  if (e.dead) return;
  switch (e.kind) {
    case 'barrel': detonate(e, true); break;
    case 'manhole': e.hit = true; bail('manhole'); break;
    case 'barrier': e.hit = true; bail('barrier'); break;
    case 'crate': e.hit = true; bail('crate'); break;
    default: break;
  }
}

/* --------------------------- INPUT ACTIONS --------------------------- */
function doJump() {
  if (G.state !== 'playing' || G.crash || !G.grounded) return;
  G.grounded = false; G.vy = JUMP_V; G.y = 0.001; G.jumping = true; G.airTime = 0; G.jumpT = 0;
  sound.jump();
  addShake(0.07);
  fx.dustBurst(new THREE.Vector3(PX - 0.35, 0.1, G.z), {
    count: 7, spread: 0.32, up: 0.75, size: 0.38, grow: 1.7, alpha: 0.34,
    color: [0.55, 0.52, 0.64], life: 0.55,
  });
}

function releaseJump() {
  if (G.state === 'playing' && !G.grounded && G.jumping && G.vy > 4.4) { G.vy = 4.4; G.jumping = false; }
}

function readInput() {
  const left = keys.has('KeyA') || keys.has('ArrowLeft') || virtual.left;
  const right = keys.has('KeyD') || keys.has('ArrowRight') || virtual.right;
  const brake = keys.has('KeyS') || keys.has('ArrowDown');
  const boost = keys.has('ShiftLeft') || keys.has('ShiftRight') || virtual.boost;
  const jumpHeld = keys.has('Space') || keys.has('KeyW') || keys.has('ArrowUp') || virtual.jumpHeld;
  return { left, right, brake, boost, jumpHeld };
}

/* ----------------------------- MAIN UPDATE --------------------------- */
function onLand() {
  const airT = G.airTime;
  if (G.trick) {
    if (G.trick.p < 0.7) {
      // landed mid-trick: eaten by the bike
      G.trick = null;
      sound.land();
      bail('trick');
      return;
    }
    finishTrick();
  }
  G.airTime = 0;
  sound.land();
  addShake(0.15);
  fx.dustBurst(new THREE.Vector3(PX, 0.08, G.z), {
    count: 12, spread: 0.52, up: 0.85, size: 0.52, grow: 1.85, alpha: 0.42,
    color: [0.58, 0.55, 0.68], life: 0.7,
  });
  if (G.combo > 0) {
    const bonus = 75 * G.combo;
    addScore(bonus, `COMBO x${G.combo} · LIMPIO`, 'combo');
    G.combo = 0;
    updateComboUI(false);
  } else if (airT > 0.56) {
    addScore(60, 'AIR LIMPIO', 'air');
  }
}

function applyRiderPose(dt, st) {
  rider.update(dt, st);
  let baseY = G.y;
  let rx = G.vz * 0.033;
  let ry = -G.vz * 0.022;
  let rz = 0;
  if (G.crash) {
    const p = G.crash.p, k = G.crash.kind;
    if (k === 'manhole') baseY = -0.82 * Math.sin(p * Math.PI);
    else if (k === 'explosion') baseY = 1.5 * Math.pow(Math.max(0, Math.sin(p * Math.PI)), 0.82);
    else baseY = 0.55 * Math.sin(p * Math.PI);
    if (k === 'explosion') { rx += -Math.sin(p * Math.PI) * 2.4 + p * Math.PI * 2 * 0.45; rz += Math.sin(p * Math.PI) * 1.0; }
    else { rx += Math.sin(p * Math.PI) * 0.5; rz += -Math.sin(p * Math.PI) * 0.35; }
  } else if (!G.grounded) {
    rz = THREE.MathUtils.clamp(G.vy * 0.03, -0.27, 0.3);
    if (G.trick) {
      const p = G.trick.p, type = G.trick.type;
      if (type === 'spin360') ry += p * Math.PI * 2;
      else if (type === 'table') rx += Math.sin(p * Math.PI) * 1.18;
      else if (type === 'nohander') rz += Math.sin(p * Math.PI) * 0.18;
    }
  }
  rider.root.position.set(PX, baseY, G.z);
  rider.root.rotation.set(rx, ry, rz);
}

function updatePlay(dt) {
  G.time += dt;
  G.frameDx = 0;
  const inp = readInput();

  /* --- speed & boost --- */
  const baseTarget = 9.6 + Math.min(3.8, G.dist / 230);
  G.baseSpeed = baseTarget;
  const wantBoost = inp.boost && G.boost > 0.015 && !G.crash && !inp.brake;
  if (wantBoost && !G.boosting) { sound.boost(); addShake(0.12); }
  G.boosting = wantBoost;
  let target = baseTarget * (wantBoost ? 1.58 : 1);
  if (inp.brake) target = 4.4;
  if (G.crash) target = 5.2;
  const rate = target > G.speed ? (wantBoost ? 3.0 : 2.1) : 4.6;
  G.speed += (target - G.speed) * (1 - Math.exp(-rate * dt));
  if (G.speed < 2) G.speed = 2;
  if (G.boosting) G.boost = Math.max(0, G.boost - 0.3 * dt);
  else if (!G.crash) G.boost = Math.min(1, G.boost + 0.05 * dt);
  G.speedK = THREE.MathUtils.clamp((G.speed - 8.5) / 7, 0, 1.2);

  /* --- lateral steering --- */
  let steer = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
  if (G.crash) steer = 0;
  const targetVz = steer * 5.9;
  G.vz += (targetVz - G.vz) * (1 - Math.exp(-(steer !== 0 ? 12 : 9) * dt));
  G.z += G.vz * dt;
  if (G.z < Z_MIN) { G.z = Z_MIN; if (G.vz < 0) G.vz *= -0.25; }
  if (G.z > Z_MAX) { G.z = Z_MAX; if (G.vz > 0) G.vz *= -0.25; }

  if (G.grounded && !G.crash) G.crankAngle += G.speed * (inp.brake ? 0.35 : 0.8) * dt;

  /* --- crash animation --- */
  if (G.crash) {
    G.crash.t += dt;
    G.crash.p = Math.min(1, G.crash.t / G.crash.dur);
    if (G.crash.t >= G.crash.dur) {
      const pendingOver = G.pendingOver;
      G.crash = null; G.pendingOver = false; G.invuln = 1.8;
      G.y = 0; G.vy = 0; G.grounded = true; G.jumping = false; G.airTime = 0;
      if (pendingOver) { endGame(); return; }
    }
  }

  /* --- airborne physics & tricks --- */
  if (!G.crash) {
    if (!G.grounded) {
      G.airTime += dt;
      G.jumpT += dt;
      if (G.jumping && !inp.jumpHeld && G.vy > 4.4) { G.vy = 4.4; G.jumping = false; }
      const g = (G.jumping && G.vy > 0) ? GRAV * 0.84 : GRAV;
      G.vy -= g * dt;
      G.y += G.vy * dt;
      if (G.y <= 0) {
        G.y = 0; G.vy = 0; G.grounded = true; G.jumping = false;
        onLand();
        if (G.state !== 'playing') return;
      }
    }
    if (G.trick) {
      G.trick.t += dt;
      G.trick.p = Math.min(1, G.trick.t / G.trick.dur);
      if (G.trick.p >= 1) finishTrick();
    }
  }
  if (G.invuln > 0) G.invuln = Math.max(0, G.invuln - dt);

  /* --- scroll & spawns --- */
  const dx = G.speed * dt;
  G.frameDx = dx;
  G.dist += dx;
  processSpawns();
  if (G.dist >= G.nextPatternAt) {
    const len = pickPattern(G.nextPatternAt);
    G.nextPatternAt += len + 5 + Math.random() * 3.2;
  }
  if (G.dist >= G.nextRunnerAt) {
    if (spawnRunner()) G.nextRunnerAt += Math.max(22, 44 + Math.random() * 22 - G.dist / 45);
    else G.nextRunnerAt += 4;
  }
  updateChain(dt);

  /* --- entity motion & collisions --- */
  const invuln = G.invuln > 0;
  for (let i = ents.length - 1; i >= 0; i--) {
    const e = ents[i];
    e.x -= dx;
    e.group.position.x = e.x;

    // idle animation
    if (e.kind === 'token') {
      e.group.position.y = e.baseY + Math.sin(G.time * 2.5 + e.phase) * 0.085;
      e.group.rotation.y = G.time * 2.2 + e.phase;
    } else if (e.kind === 'barrel') {
      e.group.position.y = e.baseY + Math.sin(G.time * 2.1 + e.phase) * 0.035;
      e.group.rotation.y += dt * 0.55;
    } else if (e.kind === 'barrier' && e.glow) {
      const k = 1.42 + Math.sin(G.time * 4.2 + e.phase) * 0.22;
      e.glow.scale.set(k, k, 1);
    } else if (e.kind === 'manhole' && e.steam) {
      for (let s = 0; s < e.steam.length; s++) {
        const sp = e.steam[s];
        const ph = G.time * 1.7 + e.phase + s * 1.3;
        const k = 1 + Math.sin(ph) * 0.09;
        sp.scale.set((1.5 + s * 0.25) * k, (1.6 + s * 0.22) * (2 - k), 1);
        sp.position.y = 0.45 + Math.sin(ph * 0.6) * 0.08 + s * 0.04;
      }
    }

    if (e.x < -8.5) {
      if (e.group.parent) e.group.parent.remove(e.group);
      e.group.visible = false;
      ents.splice(i, 1);
      continue;
    }
    if (e.dead) continue;

    if (e.kind === 'token') {
      if (G.crash) continue;
      const dxp = Math.abs(e.x - PX), dzp = Math.abs(e.z - G.z);
      if (dxp < 0.58 && dzp < 0.54) {
        const cy = Math.max(0, G.y) + 1.05;
        if (Math.abs(e.y - cy) < 1.0) collectToken(e);
      }
      continue;
    }

    if (G.crash) continue;
    const dxp = Math.abs(e.x - PX), dzp = Math.abs(e.z - G.z);
    const touching = dxp <= e.colW + 0.34 && dzp <= e.colZ + 0.32;
    if (!touching) {
      if (!e.passed && e.x < PX - 1.5) {
        e.passed = true;
        if (!e.dead) G.score += 15;
      }
      continue;
    }
    if (G.y > obstacleClearH(e)) continue;
    if (invuln) continue;
    handleHit(e);
    if (G.state !== 'playing') return;
  }

  updateRunners(dt, dx);
  if (G.state !== 'playing') return;

  /* --- timers / post fx state --- */
  if (G.shake > 0) G.shake = Math.max(0, G.shake - dt * 2.6);
  if (G.flashT > 0) G.flashT = Math.max(0, G.flashT - dt);
  if (G.guardT > 0) G.guardT = Math.max(0, G.guardT - dt);
  guardEl.classList.toggle('hit', G.guardT > 0);

  /* --- rig --- */
  const st = {
    time: G.time, speed: G.speed, crankAngle: G.crankAngle,
    steerYaw: -G.vz * 0.048, steerVz: G.vz,
    airborne: !G.grounded && !G.crash, vy: G.vy,
    trick: (G.trick && !G.crash) ? { type: G.trick.type, p: G.trick.p } : null,
    crash: G.crash ? G.crash.p : null,
    boost: G.boosting, wheelie: false,
  };
  applyRiderPose(dt, st);
}

/* ------------------------------- CAMERA ------------------------------ */
const _camPosT = new THREE.Vector3(), _camLookT = new THREE.Vector3();
const _focus = new THREE.Vector3();

/** Framing rig: landscape uses the classic 3/4 side view; narrow/portrait
 *  screens pull the camera back and shrink the look-ahead so NIX stays in frame. */
function cameraRig() {
  const a = camera.aspect || 1.6;
  const p = THREE.MathUtils.clamp((1.15 - a) / 0.58, 0, 1);
  return {
    p,
    play: {
      back: THREE.MathUtils.lerp(3.15, 2.65, p),
      camY: THREE.MathUtils.lerp(2.28, 2.18, p),
      camZ: THREE.MathUtils.lerp(6.55, 6.9, p),
      fov: THREE.MathUtils.lerp(44.5, 52, p),
      lookAhead: THREE.MathUtils.lerp(1.65, 0.5, p),
      lookStep: THREE.MathUtils.lerp(0.055, 0.018, p),
      lookY: THREE.MathUtils.lerp(1.0, 1.03, p),
      lookZ: THREE.MathUtils.lerp(-0.42, -0.3, p),
      zLook: THREE.MathUtils.lerp(0.18, 0.1, p),
      zCam: THREE.MathUtils.lerp(0.12, 0.08, p),
      fovBoost: THREE.MathUtils.lerp(6.5, 5.5, p),
    },
    menu: {
      camX: THREE.MathUtils.lerp(-3.3, -3.0, p),
      camZ: THREE.MathUtils.lerp(6.9, 6.6, p),
      lookX: THREE.MathUtils.lerp(1.1, -0.1, p),
      fov: THREE.MathUtils.lerp(42, 50, p),
    },
    over: {
      camX: THREE.MathUtils.lerp(-2.65, -2.35, p),
      camZ: THREE.MathUtils.lerp(5.65, 6.0, p),
      lookX: THREE.MathUtils.lerp(0.72, 0.5, p),
      fov: THREE.MathUtils.lerp(40, 47, p),
    },
  };
}

function updateCamera(dt) {
  const rig = cameraRig();
  let fovT = 46;
  if (G.state === 'menu') {
    G.menuT += dt;
    const s = G.menuT, m = rig.menu;
    _camPosT.set(m.camX + Math.sin(s * 0.23) * 0.45, 2.35 + Math.sin(s * 0.37) * 0.08, m.camZ + Math.sin(s * 0.17) * 0.25);
    _camLookT.set(m.lookX + Math.sin(s * 0.27) * 0.15, 1.06, -0.35);
    fovT = m.fov;
  } else if (G.state === 'gameover') {
    G.overT += dt;
    const s = G.overT, o = rig.over;
    _camPosT.set(o.camX + Math.sin(s * 0.3) * 0.3, 2.08 + Math.sin(s * 0.23) * 0.06, o.camZ);
    _camLookT.set(o.lookX, 0.9, -0.12);
    fovT = o.fov;
  } else {
    const r = rig.play;
    const boostK = G.boosting ? 1 : 0;
    _camPosT.set(PX - r.back - boostK * 0.28, r.camY + Math.max(0, G.y) * 0.13, r.camZ - G.z * r.zCam);
    _camLookT.set(PX + r.lookAhead + (G.speed - 9) * r.lookStep, r.lookY + Math.max(0, G.y) * 0.3, r.lookZ - G.z * r.zLook);
    fovT = r.fov + boostK * r.fovBoost;
  }
  if (G.state !== 'paused') {
    const kp = 1 - Math.exp(-5.5 * dt);
    const kl = 1 - Math.exp(-8 * dt);
    G.camPos.lerp(_camPosT, kp);
    G.camLook.lerp(_camLookT, kl);
    G.camFov += (fovT - G.camFov) * (1 - Math.exp(-5 * dt));
  }
  let sx = 0, sy = 0;
  if (G.shake > 0.001 && G.state !== 'paused') {
    const a = G.shake * G.shake;
    sx = (Math.random() - 0.5) * 0.6 * a;
    sy = (Math.random() - 0.5) * 0.5 * a;
  }
  camera.position.set(G.camPos.x + sx, G.camPos.y + sy, G.camPos.z + sx * 0.35);
  camera.lookAt(G.camLook.x + sx * 0.45, G.camLook.y + sy * 0.45, G.camLook.z);
  if (Math.abs(camera.fov - G.camFov) > 0.01) {
    camera.fov = G.camFov;
    camera.updateProjectionMatrix();
  }
  fx.setViewport(renderer.domElement.height, camera.projectionMatrix.elements[5]);
}

function updatePost(dt) {
  const u = post.uniforms;
  u.uTime.value = G.animTime;
  u.uNear.value = camera.near;
  u.uFar.value = camera.far;
  _focus.set(rider.root.position.x, 1.12 + Math.max(0, G.y), rider.root.position.z);
  const targetFocus = camera.position.distanceTo(_focus);
  u.uFocus.value += (targetFocus - u.uFocus.value) * (1 - Math.exp(-7 * dt));
  u.uStrength.value = softRenderer ? 1.55 : 1.95;
  u.uFocusMin.value = 1.15;
  u.uMaxBlur.value = softRenderer ? 5.8 : 7.8;
  u.uExposure.value = 1.02;
  u.uVignette.value = 1.0;
  const speedTarget = (G.state === 'playing' && G.boosting) ? 1 : 0;
  u.uSpeed.value += (speedTarget - u.uSpeed.value) * (1 - Math.exp(-6 * dt));
  const f = G.flashT > 0 ? Math.pow(G.flashT / FLASH_MAX, 1.45) : 0;
  u.uFlash.value.set(G.flashCol[0], G.flashCol[1], G.flashCol[2], f * 0.9);
}

/* --------------------------- GAME STATE FLOW ------------------------- */
function resetRun() {
  clearEntities();
  clearRunners();
  resetFx();
  keys.clear();
  Object.assign(virtual, { left: false, right: false, boost: false, jumpHeld: false });
  G.time = 0; G.dist = 0; G.score = 0; G.lives = 3; G.tokens = 0; G.combo = 0;
  G.speed = 9.8; G.baseSpeed = 9.8; G.speedK = 0; G.boost = 0.65; G.boosting = false;
  G.z = 0; G.vz = 0; G.y = 0; G.vy = 0; G.grounded = true; G.jumping = false; G.crankAngle = 0;
  G.airTime = 0; G.jumpT = 0; G.trick = null; G.crash = null; G.invuln = 1.0; G.pendingOver = false;
  G.nextPatternAt = 2.5; G.nextRunnerAt = 34;
  G.shake = 0; G.flashT = 0; G.flashCol = [1, 0.4, 0.1]; G.guardT = 0;
  G.frameDx = 0; G.overT = 0; G.newBest = false; G.time = 0;
  guardEl.classList.remove('hit');
  lastScore = -1; lastSpeed = -1; lastBoost = -1; lastDist = -1; lastBoostActive = null;
  rider.root.rotation.set(0, 0, 0);
  rider.root.position.set(PX, 0, 0);
  updateLivesUI();
  updateComboUI(false);
  feedEl.innerHTML = '';
  updateHUD(true);
  // opening cassette arcs so there is something to grab right away
  spawnTokensArc(4.6, 0, 5, 0.82);
  spawnTokensLine(5.3, 1.8, 3, 0.84, 1.14);
}

function resetFx() {
  for (const c of fx.clouds) { c.active = false; c.mesh.visible = false; }
  for (const r of fx.rings) { r.life = 0; r.mesh.visible = false; }
  fx.flashLife = 0; fx.flash.intensity = 0;
  for (let i = 0; i < fx.dustMax; i++) { fx.dLife[i] = 0; fx.dAlpha[i] = 0; fx.dSize[i] = 0; }
  for (let i = 0; i < fx.sparkMax; i++) { fx.sLife[i] = 0; fx.sA[i] = 0; fx.sSize[i] = 0; }
  for (let i = 0; i < fx.debrisMax; i++) { fx.debState[i].life = 0; fx.debris.setMatrixAt(i, fx._zeroM); }
  fx.debris.instanceMatrix.needsUpdate = true;
}

function startGame() {
  sound.ensure();
  if (!G.booted) { G.pendingStart = true; return; }
  G.state = 'playing';
  setOverlay(overlayMenu, false);
  setOverlay(overlayOver, false);
  setOverlay(overlayPause, false);
  hud.classList.remove('hidden');
  touchEl.classList.toggle('show', matchMedia('(pointer: coarse)').matches);
  resetRun();
  updateBestUI();
  sound.start();
  addFeed('¡A RODAR!', 'CATEDRAL VIEJA', 'pickup');
}

function pauseGame() {
  if (G.state !== 'playing') return;
  G.state = 'paused';
  keys.clear();
  Object.assign(virtual, { left: false, right: false, boost: false, jumpHeld: false });
  setOverlay(overlayPause, true);
  touchEl.classList.remove('show');
}

function resumeGame() {
  if (G.state !== 'paused') return;
  G.state = 'playing';
  setOverlay(overlayPause, false);
  touchEl.classList.toggle('show', matchMedia('(pointer: coarse)').matches);
  sound.ensure();
}

function endGame() {
  G.state = 'gameover';
  G.overT = 0;
  G.trick = null; G.combo = 0; G.boosting = false;
  updateComboUI(false);
  const final = Math.floor(G.score);
  const prev = getBest();
  if (final > prev) { setBest(final); G.newBest = true; } else G.newBest = false;
  updateBestUI();
  hud.classList.add('hidden');
  touchEl.classList.remove('show');
  setOverlay(overlayMenu, false);
  setOverlay(overlayPause, false);
  setOverlay(overlayOver, true);
  overScore.textContent = fmt(final);
  overDist.textContent = Math.floor(G.dist) + ' m';
  overTokens.textContent = String(G.tokens);
  overBest.textContent = fmt(getBest());
  overLine.textContent = G.newBest
    ? '¡NUEVA MEJOR MARCA! La plaza recordará a NIX.'
    : 'NIX necesita volver a intentarlo. La catedral sigue esperando.';
  guardEl.classList.remove('hit');
}

function toggleMute() {
  const m = !sound.muted;
  sound.setMuted(m);
  if (G.state === 'playing') addFeed(m ? 'SONIDO OFF' : 'SONIDO ON', '', 'air');
}

/* ------------------------------- EVENTS ------------------------------ */
function bindEvents() {
  $('btn-play').addEventListener('click', () => { sound.ensure(); startGame(); });
  $('btn-resume').addEventListener('click', () => { sound.ensure(); resumeGame(); });
  $('btn-again').addEventListener('click', () => { sound.ensure(); startGame(); });

  window.addEventListener('keydown', (e) => {
    const code = e.code;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) e.preventDefault();
    if (e.repeat) return;
    keys.add(code);
    if (code === 'KeyM') { sound.ensure(); toggleMute(); return; }
    if (G.state === 'menu') {
      if (code === 'Enter' || code === 'Space' || code === 'NumpadEnter') { sound.ensure(); startGame(); }
      return;
    }
    if (G.state === 'gameover') {
      if ((code === 'Enter' || code === 'KeyR' || code === 'Space') && G.overT > 0.55) { sound.ensure(); startGame(); }
      return;
    }
    if (code === 'Escape' || code === 'KeyP') {
      if (G.state === 'playing') pauseGame();
      else if (G.state === 'paused') resumeGame();
      return;
    }
    if (G.state !== 'playing') return;
    switch (code) {
      case 'Space': case 'KeyW': case 'ArrowUp': doJump(); break;
      case 'KeyJ': case 'Digit1': doTrick('nohander'); break;
      case 'KeyK': case 'Digit2': doTrick('barspin'); break;
      case 'KeyL': case 'Digit3': doTrick('spin360'); break;
      case 'KeyI': case 'Digit4': doTrick('table'); break;
      default: break;
    }
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
    if (['Space', 'KeyW', 'ArrowUp'].includes(e.code) && !virtual.jumpHeld) {
      if (!keys.has('Space') && !keys.has('KeyW') && !keys.has('ArrowUp')) releaseJump();
    }
  });

  window.addEventListener('blur', () => {
    keys.clear();
    Object.assign(virtual, { left: false, right: false, boost: false, jumpHeld: false });
    if (G.state === 'playing') pauseGame();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && G.state === 'playing') pauseGame();
  });

  window.addEventListener('resize', onResize);

  // touch controls
  touchEl.querySelectorAll('button').forEach((btn) => {
    const act = btn.dataset.act;
    const trick = btn.dataset.trick;
    const down = (e) => {
      e.preventDefault();
      sound.ensure();
      if (trick) { doTrick(trick); return; }
      if (act === 'left') virtual.left = true;
      else if (act === 'right') virtual.right = true;
      else if (act === 'boost') virtual.boost = true;
      else if (act === 'jump') { virtual.jumpHeld = true; doJump(); }
    };
    const up = (e) => {
      e.preventDefault();
      if (act === 'left') virtual.left = false;
      else if (act === 'right') virtual.right = false;
      else if (act === 'boost') virtual.boost = false;
      else if (act === 'jump') { virtual.jumpHeld = false; releaseJump(); }
    };
    btn.addEventListener('pointerdown', down);
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
    btn.addEventListener('pointerleave', up);
  });
}

function onResize() {
  if (!renderer) return;
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  post.resize(w, h);
  fx.setViewport(renderer.domElement.height, camera.projectionMatrix.elements[5]);
}

/* ------------------------------- BOOT -------------------------------- */
function createEnvMap() {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const geo = new THREE.SphereGeometry(30, 24, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: 'varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vPos;
      void main() {
        vec3 d = normalize(vPos);
        float h = d.y;
        vec3 top = vec3(0.03, 0.05, 0.18);
        vec3 mid = vec3(0.22, 0.12, 0.38);
        vec3 hor = vec3(1.15, 0.44, 0.25);
        vec3 bot = vec3(0.035, 0.03, 0.05);
        vec3 c = mix(hor, mid, smoothstep(0.0, 0.35, h));
        c = mix(c, top, smoothstep(0.3, 0.9, h));
        c = mix(c, bot, smoothstep(0.0, -0.5, h));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  envScene.add(new THREE.Mesh(geo, mat));
  const panel = (color, k, pos, sx, sy) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(sx, sy), new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide,
    }));
    m.position.set(...pos); m.lookAt(0, 0, 0); envScene.add(m);
  };
  panel(0xff8a3c, 4.2, [10, 5, -8], 10, 7);
  panel(0xff3ba6, 1.7, [-9, 4, 6], 4, 5);
  panel(0xb6ff3d, 1.4, [5, 7, 9], 4, 3);
  panel(0x7790ff, 1.6, [-8, 10, -9], 10, 8);
  const env = pmrem.fromScene(envScene, 0.04).texture;
  pmrem.dispose();
  geo.dispose(); mat.dispose();
  return env;
}

async function boot() {
  // make sure the display fonts used inside canvas textures are ready
  try {
    await Promise.race([
      Promise.all([
        document.fonts.load('400 64px Bungee'),
        document.fonts.load('700 20px "Space Grotesk"'),
        document.fonts.load('400 20px "Space Grotesk"'),
      ]),
      new Promise((r) => setTimeout(r, 1500)),
    ]);
    await document.fonts.ready;
  } catch { /* fall back to system fonts in canvas */ }

  // ---- renderer ----
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
  const gl = renderer.getContext();
  let gpuName = '';
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) gpuName = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
  } catch { /* ignore */ }
  softRenderer = !gpuName || /swiftshader|llvmpipe|software|swangle/i.test(gpuName);
  renderer.setPixelRatio(softRenderer ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setClearColor(0x0a0c1a, 1);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = softRenderer ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x15152c, 0.0135);
  camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 320);
  camera.position.copy(G.camPos);
  camera.lookAt(G.camLook);

  scene.environment = createEnvMap();

  // ---- lights ----
  const hemi = new THREE.HemisphereLight(0x8a86ff, 0x2a1c22, 0.9);
  scene.add(hemi);

  const key = new THREE.DirectionalLight(0xdde6ff, 2.35);
  key.position.set(PX - 4.5, 10.5, 7.5);
  key.target.position.set(PX + 0.4, 0.8, 0.0);
  key.castShadow = true;
  key.shadow.mapSize.set(softRenderer ? 1024 : 2048, softRenderer ? 1024 : 2048);
  key.shadow.camera.left = -8.5; key.shadow.camera.right = 8.5;
  key.shadow.camera.top = 7.5; key.shadow.camera.bottom = -4.5;
  key.shadow.camera.near = 1; key.shadow.camera.far = 34;
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.035;
  scene.add(key); scene.add(key.target);

  const rim = new THREE.DirectionalLight(0xff7a45, 1.55);
  rim.position.set(5.5, 5.0, -8.0);
  scene.add(rim);

  const fill = new THREE.DirectionalLight(0xff2d90, 0.45);
  fill.position.set(4, 2.2, 6.5);
  scene.add(fill);

  // ---- procedural PBR textures ----
  const aniso = softRenderer ? 2 : Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const winCache = [], flagCache = [];
  tex = {
    stone: makeStoneTextures(aniso),
    pavers: makePaverTextures(aniso),
    skin: makeSkinTextures(aniso),
    denim: makeDenimTextures(aniso),
    puff: makePuffTexture(),
    glow: makeGlowTexture(),
    spark: makeSparkTexture(),
    window: (v) => { const i = ((v % 3) + 3) % 3; return winCache[i] || (winCache[i] = makeWindowTexture(aniso, i)); },
    flag: (t) => { const i = ((t % 3) + 3) % 3; return flagCache[i] || (flagCache[i] = makeFlagTexture(i, aniso)); },
    teePrint: makeTeePrintTexture(aniso),
    barrelLabel: makeBarrelLabelTexture(aniso),
  };

  // ---- systems ----
  fx = new FxSystem(scene, camera, tex);
  world = createWorld(scene, renderer, tex, fx);
  const mats = createRiderMaterials(tex);
  rider = createRider(mats, tex);
  rider.root.position.set(PX, 0, 0);
  scene.add(rider.root);
  factory = createEntityFactory(scene, tex);
  buildRunners();
  post = new PostFX(renderer, scene, camera);
  updateBestUI();
  updateLivesUI();

  // debug / verification hooks
  window.__NIX__ = {
    G, sound,
    get scene() { return scene; }, get camera() { return camera; }, get renderer() { return renderer; },
    get world() { return world; }, get rider() { return rider; }, get fx() { return fx; },
    get post() { return post; }, get ents() { return ents; }, get runners() { return runners; },
    get gpuName() { return gpuName; }, get soft() { return softRenderer; },
    startGame, pauseGame, resumeGame, endGame, doJump, doTrick, bail,
    debugSpawn: (kind, x, z, arg) => {
      let e;
      if (kind === 'barrel') e = spawnEnt(factory.spawnBarrel(x, z, arg || 'orange'));
      else if (kind === 'barrier') e = spawnEnt(factory.spawnBarrier(x, z));
      else if (kind === 'crate') e = spawnEnt(factory.spawnCrate(x, z));
      else if (kind === 'manhole') e = spawnEnt(factory.spawnManhole(x, z));
      return e;
    },
  };

  bindEvents();
  G.booted = true;
  G.state = 'menu';
  if (G.pendingStart) { G.pendingStart = false; startGame(); }
  requestAnimationFrame(loop);
}

/* -------------------------------- LOOP ------------------------------- */
let lastNow = performance.now();

function loop(now) {
  requestAnimationFrame(loop);
  let dt = (now - lastNow) / 1000;
  lastNow = now;
  if (!(dt > 0)) dt = 1 / 60;
  dt = Math.min(dt, 0.05);
  G.animTime += dt;

  if (G.state === 'menu') {
    G.speed = 2.7;
    const dx = G.speed * dt;
    G.crankAngle += G.speed * 0.9 * dt;
    rider.update(dt, {
      time: G.animTime, speed: G.speed, crankAngle: G.crankAngle,
      steerYaw: 0, steerVz: 0, airborne: false, vy: 0, trick: null, crash: null, boost: false,
    });
    rider.root.position.set(PX + (1 - cameraRig().p) * 2.2, 0, 0);
    rider.root.rotation.set(0, 0, 0);
    updateCamera(dt);
    world.update(dt, dx, G.animTime, camera, 0.12, 0);
    fx.update(dt);
    updatePost(dt);
    post.render(dt);
    return;
  }

  if (G.state === 'playing') {
    updatePlay(dt);
    if (G.state === 'playing') {
      updateCamera(dt);
      world.update(dt, G.frameDx, G.animTime, camera, Math.max(0, G.speedK));
      fx.update(dt);
      updatePost(dt);
      updateHUD();
      post.render(dt);
    } else if (G.state === 'gameover') {
      updateCamera(dt);
      world.update(dt, G.frameDx, G.animTime, camera, 0);
      fx.update(dt);
      updatePost(dt);
      post.render(dt);
    }
    return;
  }

  if (G.state === 'paused') {
    post.render(0);
    return;
  }

  if (G.state === 'gameover') {
    G.speed *= Math.exp(-2.3 * dt);
    if (G.speed < 0.04) G.speed = 0.04;
    const dx = G.speed * dt;
    G.dist += dx;
    for (const e of ents) { e.x -= dx; e.group.position.x = e.x; }
    G.crankAngle += G.speed * 0.45 * dt;
    rider.update(dt, {
      time: G.animTime, speed: G.speed, crankAngle: G.crankAngle,
      steerYaw: 0, steerVz: 0, airborne: false, vy: 0, trick: null, crash: null, boost: false,
    });
    rider.root.position.set(PX, 0, G.z);
    rider.root.rotation.set(0, 0, 0);
    updateCamera(dt);
    world.update(dt, dx, G.animTime, camera, 0);
    fx.update(dt);
    updatePost(dt);
    post.render(dt);
  }
}

try {
  await boot();
} catch (err) {
  console.error(err);
  showFatal(err);
}
