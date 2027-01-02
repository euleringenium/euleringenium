import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { limbGeo, torsoGeo, handGeo, shoeParts, sphereGeo, mergeParts } from './human.js';

/* ------------------------------------------------------------------ *
 *  NIX — the rider.  A sculpted human figure (not tubes) fused to a
 *  fully articulated BMX with IK legs on the pedals and IK arms on the
 *  bars.  Everything is in root-local space (forward = +X, up = +Y).
 * ------------------------------------------------------------------ */

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
const _q1 = new THREE.Quaternion();

function toNonIndexed(g) { return g.index ? g.toNonIndexed() : g; }

function placed(geo, pos, quat, scl) {
  const g = geo.clone();
  const m = new THREE.Matrix4().compose(pos || new THREE.Vector3(), quat || new THREE.Quaternion(), scl || new THREE.Vector3(1, 1, 1));
  g.applyMatrix4(m);
  return g;
}

function mergeAll(geos) {
  const clean = geos.map(g => { const n = toNonIndexed(g); if (n !== g) g.dispose(); return n; });
  const merged = mergeGeometries(clean, false);
  clean.forEach(g => g.dispose());
  return merged;
}

/** Cylinder between two points (r1 at a, r2 at b). */
function cyl(a, b, r1, r2 = r1, radial = 8) {
  const dir = _v1.copy(b).sub(a); const len = dir.length();
  const geo = new THREE.CylinderGeometry(r2, r1, len, radial, 1, false);
  _q1.setFromUnitVectors(UP, dir.clone().normalize());
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  return placed(geo, mid, _q1);
}

function torusAt(pos, radius, tube, mat, rot = [Math.PI / 2, 0, 0], scl = [1, 1, 1]) {
  const m = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 8, 28), mat);
  m.position.copy(pos); m.rotation.set(rot[0], rot[1], rot[2]); m.scale.set(scl[0], scl[1], scl[2]);
  m.castShadow = true; return m;
}

/** Tapered organic lock for hair (variable radius along a spline). */
function lockGeo(points, rBase, rTip, seg = 14, radial = 6) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(p[0], p[1], p[2])));
  const frames = curve.computeFrenetFrames(seg, false);
  const pos = [], nor = [], uv = [], idx = [];
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    const P = curve.getPointAt(t);
    const N = frames.normals[i], B = frames.binormals[i];
    // root thin, belly fat, tip pointed
    const env = (0.62 + 0.38 * Math.sin(Math.PI * Math.min(1, t * 1.55))) * (1 - t * t * 0.25);
    const r = THREE.MathUtils.lerp(rBase, rTip, Math.pow(t, 0.82)) * env;
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const nx = Math.cos(a) * N.x + Math.sin(a) * B.x;
      const ny = Math.cos(a) * N.y + Math.sin(a) * B.y;
      const nz = Math.cos(a) * N.z + Math.sin(a) * B.z;
      pos.push(P.x + nx * r, P.y + ny * r, P.z + nz * r);
      nor.push(nx, ny, nz);
      uv.push(j / radial, t);
    }
  }
  const ring = radial + 1;
  for (let i = 0; i < seg; i++) for (let j = 0; j < radial; j++) {
    const a = i * ring + j, b = a + ring;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Two-bone IK: returns the elbow/knee position. */
function solveIK(A, T, l1, l2, hint, out) {
  const dir = _v1.copy(T).sub(A);
  let d = dir.length();
  const maxD = l1 + l2 - 0.002, minD = Math.abs(l1 - l2) + 0.002;
  const clamped = Math.min(maxD, Math.max(minD, d));
  dir.multiplyScalar(1 / (d || 1));
  const a = (l1 * l1 - l2 * l2 + clamped * clamped) / (2 * clamped);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  // perpendicular to dir, biased by hint
  const perp = _v2.copy(hint).addScaledVector(dir, -hint.dot(dir));
  if (perp.lengthSq() < 1e-6) perp.set(0, 0, 1).addScaledVector(dir, -dir.z);
  perp.normalize();
  out.copy(A).addScaledVector(dir, a).addScaledVector(perp, h);
  return d;
}

function orientSegment(mesh, a, b, len) {
  _v3.copy(b).sub(a);
  const d = Math.max(0.0001, _v3.length());
  mesh.position.copy(a);
  mesh.quaternion.setFromUnitVectors(DOWN, _v3.multiplyScalar(1 / d));
  // scale Y slightly so a slightly out-of-reach target still connects visually
  mesh.scale.set(1, d / len, 1);
}

export function buildBike(mats) {
  const { frameMat, tireMat, rimMat, blackMat, chromeMat, gripMat, seatMat, accentMat } = mats;
  const bike = new THREE.Group();

  const BB = new THREE.Vector3(-0.04, 0.41, 0);
  const rearAxle = new THREE.Vector3(-0.62, 0.34, 0);
  const frontAxle = new THREE.Vector3(0.64, 0.34, 0);
  const seatCluster = new THREE.Vector3(-0.30, 0.87, 0);
  const headTop = new THREE.Vector3(0.33, 0.97, 0);
  const headBottom = new THREE.Vector3(0.40, 0.72, 0);

  // frame / forks / bars — merged into a single draw call
  const fg = [];
  fg.push(cyl(rearAxle, BB, 0.022, 0.024, 10));
  fg.push(cyl(rearAxle, seatCluster, 0.019, 0.022, 10));
  fg.push(cyl(BB, seatCluster, 0.03, 0.025, 10));
  fg.push(cyl(BB, headBottom, 0.03, 0.028, 10));
  fg.push(cyl(seatCluster, headTop, 0.025, 0.027, 10));
  fg.push(cyl(headBottom, headTop, 0.035, 0.035, 12));
  // rear triangle
  for (const s of [-1, 1]) {
    const z = s * 0.062;
    fg.push(cyl(new THREE.Vector3(BB.x, BB.y, z * 0.7), new THREE.Vector3(rearAxle.x, rearAxle.y, z), 0.015, 0.015, 8));
    fg.push(cyl(new THREE.Vector3(-0.275, 0.78, z * 0.6), new THREE.Vector3(rearAxle.x, rearAxle.y, z), 0.014, 0.014, 8));
    // fork legs
    fg.push(cyl(new THREE.Vector3(headBottom.x, headBottom.y, s * 0.06), new THREE.Vector3(frontAxle.x, frontAxle.y, s * 0.062), 0.021, 0.017, 9));
  }
  // seat post
  fg.push(cyl(seatCluster, new THREE.Vector3(-0.335, 0.965, 0), 0.018, 0.018, 8));
  const frameMesh = new THREE.Mesh(mergeAll(fg), frameMat);
  frameMesh.castShadow = true; frameMesh.receiveShadow = true; bike.add(frameMesh);

  // chainring + chain
  const ring = torusAt(new THREE.Vector3(BB.x, BB.y, 0.085), 0.086, 0.012, chromeMat, [0, 0, 0]);
  bike.add(ring);
  const cg = [];
  cg.push(cyl(new THREE.Vector3(BB.x, BB.y + 0.085, 0.085), new THREE.Vector3(rearAxle.x, rearAxle.y + 0.052, 0.085), 0.006, 0.006, 5));
  cg.push(cyl(new THREE.Vector3(BB.x, BB.y - 0.085, 0.085), new THREE.Vector3(rearAxle.x, rearAxle.y - 0.052, 0.085), 0.006, 0.006, 5));
  const chain = new THREE.Mesh(mergeAll(cg), blackMat); bike.add(chain);

  // saddle
  const saddle = new THREE.Mesh(sphereGeo(1, 16, 10), seatMat);
  saddle.scale.set(0.14, 0.045, 0.085); saddle.position.set(-0.345, 0.985, 0); saddle.castShadow = true; bike.add(saddle);
  const saddleNose = new THREE.Mesh(sphereGeo(1, 12, 8), seatMat);
  saddleNose.scale.set(0.1, 0.036, 0.045); saddleNose.position.set(-0.245, 0.982, 0); saddleNose.castShadow = true; bike.add(saddleNose);
  const saddleStripe = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.012, 0.02), accentMat);
  saddleStripe.position.set(-0.365, 1.023, 0); saddleStripe.rotation.z = -0.12; bike.add(saddleStripe);

  // wheels
  const tireGeo = new THREE.TorusGeometry(0.3, 0.042, 10, 36);
  const rimGeo = new THREE.TorusGeometry(0.262, 0.013, 8, 36);
  const hubGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.13, 12); hubGeo.rotateX(Math.PI / 2);
  const spokeGeos = [];
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const z = i % 2 === 0 ? 0.025 : -0.025;
    const g = new THREE.CylinderGeometry(0.0036, 0.0036, 0.262, 4);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, a));
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(Math.cos(a + Math.PI / 2) * -0.125, Math.sin(a + Math.PI / 2) * -0.125, z), q, new THREE.Vector3(1, 1, 1)));
    spokeGeos.push(g);
  }
  const spokeGeo = mergeAll(spokeGeos);
  const makeWheel = (x) => {
    const w = new THREE.Group(); w.position.set(x, 0.34, 0);
    const tire = new THREE.Mesh(tireGeo, tireMat); tire.castShadow = true; w.add(tire);
    const rim = new THREE.Mesh(rimGeo, rimMat); w.add(rim);
    const hub = new THREE.Mesh(hubGeo, chromeMat); w.add(hub);
    const spokes = new THREE.Mesh(spokeGeo, chromeMat); w.add(spokes);
    // knobby tread blocks
    const knobGeo = [];
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2;
      const g = new THREE.BoxGeometry(0.035, 0.026, 0.075);
      g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(Math.cos(a) * 0.322, Math.sin(a) * 0.322, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, a + Math.PI / 2)), new THREE.Vector3(1, 1, 1)));
      knobGeo.push(g);
    }
    const knobs = new THREE.Mesh(mergeAll(knobGeo), tireMat); w.add(knobs);
    const valve = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.018, 0.02), accentMat);
    valve.position.set(0.24, 0, 0.03); w.add(valve);
    bike.add(w); return w;
  };
  const rearWheel = makeWheel(rearAxle.x);
  const frontWheel = makeWheel(frontAxle.x);

  // pegs
  const pegGeo = [];
  for (const ax of [rearAxle, frontAxle]) for (const s of [-1, 1]) {
    const g = new THREE.CylinderGeometry(0.026, 0.026, 0.13, 10); g.rotateX(Math.PI / 2);
    g.translate(ax.x, ax.y, s * 0.16);
    pegGeo.push(g);
  }
  bike.add(new THREE.Mesh(mergeAll(pegGeo), chromeMat));

  // steering / handlebar group (barspins about the head-tube axis)
  const steerAxis = new THREE.Vector3().subVectors(headTop, headBottom).normalize();
  const barGroup = new THREE.Group();
  barGroup.position.copy(headTop).add(new THREE.Vector3(0.0, 0.055, 0));
  bike.add(barGroup);
  const bg = [];
  bg.push(cyl(new THREE.Vector3(0, -0.055, 0), new THREE.Vector3(0, 0.035, 0), 0.028, 0.028, 10)); // stem
  bg.push(cyl(new THREE.Vector3(-0.025, 0.03, 0), new THREE.Vector3(0, 0.105, 0), 0.018, 0.018, 8));
  bg.push(cyl(new THREE.Vector3(0, 0.105, -0.255), new THREE.Vector3(0, 0.105, 0.255), 0.016, 0.016, 8));
  const barMesh = new THREE.Mesh(mergeAll(bg), frameMat); barMesh.castShadow = true; barGroup.add(barMesh);
  // lime grips
  const gg = [];
  for (const s of [-1, 1]) {
    const g = new THREE.CylinderGeometry(0.028, 0.03, 0.13, 10); g.rotateX(Math.PI / 2); g.translate(0.015, 0.105, s * 0.245);
    gg.push(g);
  }
  const gripsMesh = new THREE.Mesh(mergeAll(gg), gripMat); gripsMesh.castShadow = true; barGroup.add(gripsMesh);
  const gripAnchors = {};
  const gripTargets = {};
  for (const s of [-1, 1]) {
    const a = new THREE.Object3D(); a.position.set(0.022, 0.105, s * 0.255); barGroup.add(a);
    gripAnchors[s < 0 ? 'L' : 'R'] = a;
    const t = new THREE.Mesh(new THREE.TorusGeometry(0.031, 0.006, 6, 14), rimMat);
    t.position.set(0.015, 0.105, s * 0.185); t.rotation.y = Math.PI / 2; barGroup.add(t);
    // reuse as target reference marker (invisible)
    gripTargets[s < 0 ? 'L' : 'R'] = new THREE.Object3D(); gripTargets[s < 0 ? 'L' : 'R'].position.set(0.015, 0.105, s * 0.258); barGroup.add(gripTargets[s < 0 ? 'L' : 'R']);
  }
  const barEnds = [];
  for (const s of [-1, 1]) { const e = new THREE.Mesh(sphereGeo(0.031, 10, 8), blackMat); e.position.set(0.015, 0.105, s * 0.31); barGroup.add(e); barEnds.push(e); }

  // crank set
  const crankGroup = new THREE.Group();
  crankGroup.position.copy(BB);
  bike.add(crankGroup);
  const crankR = 0.155;
  const crankGeos = [];
  const armR = new THREE.BoxGeometry(crankR, 0.028, 0.02); armR.translate(crankR / 2, 0, 0.115);
  const armL = new THREE.BoxGeometry(crankR, 0.028, 0.02); armL.translate(-crankR / 2, 0, -0.115);
  crankGeos.push(armR, armL);
  const axleG = new THREE.CylinderGeometry(0.026, 0.026, 0.25, 10); axleG.rotateX(Math.PI / 2); crankGeos.push(axleG);
  const crankMesh = new THREE.Mesh(mergeAll(crankGeos), chromeMat); crankMesh.castShadow = true; crankGroup.add(crankMesh);
  const pedalGeo = new THREE.BoxGeometry(0.105, 0.026, 0.095);
  const pedalR = new THREE.Mesh(pedalGeo, blackMat); pedalR.position.set(crankR, 0, 0.155); pedalR.castShadow = true; crankGroup.add(pedalR);
  const pedalL = new THREE.Mesh(pedalGeo, blackMat); pedalL.position.set(-crankR, 0, -0.155); pedalL.castShadow = true; crankGroup.add(pedalL);
  // pedal reflectors
  for (const [p, s] of [[pedalR, 1], [pedalL, -1]]) {
    const r = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.03, 0.02), accentMat);
    r.position.set(0, 0, s * 0.045); p.add(r);
  }

  return {
    bike, frameMesh, rearWheel, frontWheel, barGroup, crankGroup, pedalR, pedalL,
    steerAxis, gripAnchors, gripTargets, BB, crankR,
  };
}

export function createRider(mats, textures) {
  const {
    skinMat, sweatMat, pantsMat, shoeMat, soleMat, topMat, topTrimMat, hairBlackMat, hairGreenMat,
    frameMat, tireMat, rimMat, blackMat, chromeMat, gripMat, seatMat, accentMat, eyeWhiteMat, irisMat, lipMat, bandAidMat, scrapeMat,
  } = mats;
  const { teePrint, denim } = textures;

  const root = new THREE.Group();
  const bikeParts = buildBike({ frameMat, tireMat, rimMat, blackMat, chromeMat, gripMat, seatMat, accentMat });
  const bike = bikeParts.bike;
  root.add(bike);

  const rig = new THREE.Group();
  root.add(rig);

  /* --------------------------- TORSO --------------------------- */
  const HIP = new THREE.Vector3(-0.24, 1.07, 0);
  const torso = new THREE.Group();
  torso.position.copy(HIP);
  rig.add(torso);

  const torsoLen = 0.43;
  const skinTorso = new THREE.Mesh(torsoGeo({ len: torsoLen, hipR: 0.132, waistR: 0.103, chestR: 0.15, shoulderR: 0.166, neckR: 0.066, depth: 0.66, radial: 22 }), skinMat);
  skinTorso.castShadow = true; torso.add(skinTorso);
  // cropped ringer tee over a bare midriff
  const shirt = new THREE.Mesh(torsoGeo({ len: 0.372, hipR: 0.13, waistR: 0.114, chestR: 0.154, shoulderR: 0.17, neckR: 0.071, depth: 0.685, radial: 22 }), topMat);
  shirt.position.y = 0.056; shirt.castShadow = true; torso.add(shirt);
  // tee hem band
  const hem = torusAt(new THREE.Vector3(0, 0.062, 0), 0.128, 0.012, topTrimMat, [Math.PI / 2, 0, 0], [0.7, 1, 1]);
  torso.add(hem);
  // ringer collar
  const collar = torusAt(new THREE.Vector3(0.004, 0.422, 0), 0.068, 0.0135, topTrimMat, [Math.PI / 2, 0, 0], [0.82, 1, 1]);
  torso.add(collar);
  // curved chest print (wraps the ribcage instead of a floating billboard)
  const printMat = new THREE.MeshStandardMaterial({ map: teePrint, transparent: true, alphaTest: 0.04, roughness: 0.62, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const printGeo = new THREE.CylinderGeometry(0.156, 0.145, 0.245, 22, 2, true, Math.PI / 2 - 0.72, 1.44);
  printGeo.scale(0.69, 1, 1.0);
  const print = new THREE.Mesh(printGeo, printMat);
  print.position.y = 0.262; torso.add(print);
  // tiny silver necklace + star pendant
  const neckChain = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.004, 5, 22, Math.PI * 1.25), chromeMat);
  neckChain.position.set(0.012, 0.418, 0); neckChain.rotation.set(Math.PI / 2, 0.15, -0.35); torso.add(neckChain);

  // shoulder anchors for IK
  const shoulderAnchors = {};
  for (const s of [-1, 1]) {
    const a = new THREE.Object3D();
    a.position.set(0.0, 0.332, s * 0.166);
    torso.add(a);
    shoulderAnchors[s < 0 ? 'L' : 'R'] = a;
  }

  /* ---------------------------- HEAD ---------------------------- */
  const head = new THREE.Group();
  head.position.set(0.045, 0.455, 0);
  torso.add(head);

  // neck with throat curve
  const neck = new THREE.Mesh(limbGeo(0.11, 0.052, 0.058, 0.004, 0.4, 5, 14), skinMat);
  neck.position.set(-0.012, 0.045, 0); neck.castShadow = true; head.add(neck);

  const headShell = new THREE.Group();
  headShell.position.y = 0.14;
  head.add(headShell);
  const hm = (geo, mat, pos, rot, scl, parent = headShell) => {
    const m = new THREE.Mesh(geo, mat);
    if (pos) m.position.set(pos[0], pos[1], pos[2]);
    if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
    if (scl) m.scale.set(scl[0], scl[1], scl[2]);
    m.castShadow = true; parent.add(m); return m;
  };
  // cranium, jaw, cheeks, chin
  hm(sphereGeo(1, 26, 22), skinMat, [0.002, 0.022, 0], null, [0.11, 0.138, 0.116]);
  hm(sphereGeo(1, 20, 16), skinMat, [0.026, -0.035, 0], null, [0.082, 0.085, 0.092]);
  hm(sphereGeo(1, 16, 12), skinMat, [0.08, -0.066, 0], null, [0.036, 0.033, 0.038]);
  hm(sphereGeo(1, 14, 10), skinMat, [0.068, -0.008, 0.052], null, [0.045, 0.048, 0.042]);
  hm(sphereGeo(1, 14, 10), skinMat, [0.068, -0.008, -0.052], null, [0.045, 0.048, 0.042]);
  // ears
  for (const s of [-1, 1]) {
    hm(sphereGeo(1, 12, 10), skinMat, [-0.004, 0.022, s * 0.112], null, [0.025, 0.038, 0.015]);
    hm(sphereGeo(1, 8, 8), scrapeMat, [-0.004, 0.022, s * 0.121], null, [0.01, 0.018, 0.006]);
  }
  // nose
  hm(sphereGeo(1, 14, 12), skinMat, [0.113, 0.004, 0], [0, 0, -0.28], [0.032, 0.033, 0.024]);
  hm(sphereGeo(1, 12, 10), skinMat, [0.128, -0.008, 0], null, [0.019, 0.016, 0.026]);
  for (const s of [-1, 1]) hm(sphereGeo(1, 8, 6), scrapeMat, [0.12, -0.018, s * 0.016], null, [0.008, 0.006, 0.009]);
  // eyes — grouped so they can blink
  const eyeGroups = [];
  for (const s of [-1, 1]) {
    const eg = new THREE.Group();
    eg.position.set(0.095, 0.04, s * 0.046);
    headShell.add(eg);
    const sc = hm(sphereGeo(1, 16, 12), eyeWhiteMat, [0.006, 0, 0], [0, 0, 0], [0.017, 0.022, 0.027], eg); sc.castShadow = false;
    hm(sphereGeo(1, 14, 12), irisMat, [0.016, -0.001, -s * 0.002], null, [0.011, 0.017, 0.016], eg);
    hm(sphereGeo(1, 10, 10), blackMat, [0.023, -0.001, -s * 0.002], null, [0.005, 0.01, 0.008], eg);
    hm(sphereGeo(1, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }), [0.027, 0.006, 0.003], null, [0.003, 0.0045, 0.0045], eg);
    // upper eyeliner wing + lashes
    const liner = hm(new THREE.CapsuleGeometry(0.0038, 0.04, 3, 6), blackMat, [0.02, 0.019, 0], [Math.PI / 2, 0, 0], [1.2, 1, 0.75], eg);
    liner.rotation.set(Math.PI / 2 + 0.1, s * 0.12, 0);
    const wing = hm(new THREE.CapsuleGeometry(0.003, 0.022, 3, 6), blackMat, [0.017, 0.023, s * 0.026], [Math.PI / 2, 0, 0], [1, 1, 0.7], eg);
    wing.rotation.set(Math.PI / 2 - 0.15, s * 0.35, 0);
    eyeGroups.push(eg);
    // brows
    const brow = hm(new THREE.CapsuleGeometry(0.0065, 0.04, 3, 8), hairBlackMat, [0.101, 0.085, s * 0.048], [Math.PI / 2, s * -0.16, 0], [1, 1, 0.65]);
  }
  // lips — glossy, two-tone
  hm(sphereGeo(1, 14, 10), lipMat, [0.102, -0.055, 0], null, [0.016, 0.010, 0.033]);
  hm(sphereGeo(1, 14, 10), lipMat, [0.1, -0.066, 0], null, [0.015, 0.011, 0.028]);
  hm(new THREE.CapsuleGeometry(0.0028, 0.048, 3, 6), scrapeMat, [0.113, -0.06, 0], [Math.PI / 2, 0, 0], [1, 1, 0.6]);
  // freckles
  const freckleMat = new THREE.MeshBasicMaterial({ color: 0x7b4433, transparent: true, opacity: 0.55 });
  for (let i = 0; i < 9; i++) {
    const s = i % 2 === 0 ? 1 : -1, k = Math.floor(i / 2);
    hm(sphereGeo(0.0034, 6, 5), freckleMat, [0.099 - k * 0.004, -0.002 + (k % 2) * 0.01, s * (0.052 + k * 0.009)], null, [0.5, 1, 1]).castShadow = false;
  }
  // scrape on the camera-side cheek + cross band-aid
  const bandAid = new THREE.Group();
  bandAid.position.set(0.096, -0.012, 0.077); bandAid.rotation.set(0.2, -0.5, 0.55); headShell.add(bandAid);
  const pad = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.062, 0.026), bandAidMat); pad.castShadow = true; bandAid.add(pad);
  const padCenter = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.024, 0.022), new THREE.MeshStandardMaterial({ color: 0xe6cba8, roughness: 0.85 })); padCenter.position.y = -0.005; bandAid.add(padCenter);
  for (let i = 0; i < 3; i++) {
    const sc = hm(new THREE.CapsuleGeometry(0.0022, 0.03 + i * 0.006, 3, 5), scrapeMat, [0.101 + i * 0.002, 0.004 - i * 0.012, 0.068 - i * 0.009], [0.55, -0.4, 0.25 + i * 0.25], [1, 1, 1]);
    sc.castShadow = false;
  }
  hm(sphereGeo(0.011, 8, 8), new THREE.MeshStandardMaterial({ color: 0x7f8f6b, roughness: 0.8 }), [0.092, -0.068, -0.042], null, [0.45, 0.9, 1.3]).castShadow = false;

  // sweat beads: temple, jaw, collarbone
  const sweatGeo = sphereGeo(0.008, 8, 6);
  const sweatSpots = [[0.065, 0.105, 0.092], [0.088, 0.06, 0.088], [0.055, -0.032, 0.084], [0.02, 0.128, -0.06]];
  const sweatBeads = [];
  for (const p of sweatSpots) { const b = hm(sweatGeo, sweatMat, p, null, [1, 1.4, 1]); b.castShadow = false; sweatBeads.push(b); }

  /* ---------------------------- HAIR ---------------------------- */
  const hairRoot = new THREE.Group();
  head.add(hairRoot);
  // base cap + back mass
  hm(new THREE.SphereGeometry(1, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.55), hairBlackMat, [-0.014, 0.17, 0], null, [0.118, 0.132, 0.126], hairRoot).castShadow = false;
  hm(sphereGeo(1, 18, 14), hairBlackMat, [-0.045, 0.115, 0], null, [0.088, 0.128, 0.118], hairRoot);
  hm(sphereGeo(1, 16, 12), hairBlackMat, [-0.058, 0.035, 0.055], null, [0.075, 0.115, 0.062], hairRoot);
  hm(sphereGeo(1, 16, 12), hairBlackMat, [-0.058, 0.035, -0.055], null, [0.075, 0.115, 0.062], hairRoot);

  const addLocks = (parent, list, mat) => {
    const g = mergeAll(list.map(l => lockGeo(l.pts, l.r0, l.r1, l.seg || 12, 6)));
    const m = new THREE.Mesh(g, mat); m.castShadow = true; parent.add(m); return m;
  };
  // Fringe: curtain bangs framing the face — black with acid-green streaks
  const fringeRoot = new THREE.Group(); hairRoot.add(fringeRoot);
  const fringeBlack = [
    // left side, swept outward
    { pts: [[-0.035, 0.245, -0.045], [0.04, 0.255, -0.085], [0.084, 0.205, -0.105], [0.086, 0.14, -0.115], [0.065, 0.09, -0.122]], r0: 0.036, r1: 0.008 },
    { pts: [[0.02, 0.268, -0.02], [0.08, 0.248, -0.06], [0.11, 0.205, -0.078], [0.104, 0.16, -0.086]], r0: 0.03, r1: 0.006 },
    { pts: [[0.03, 0.27, 0.015], [0.1, 0.255, 0.02], [0.125, 0.215, 0.03], [0.116, 0.175, 0.036]], r0: 0.028, r1: 0.006 },
    { pts: [[-0.02, 0.25, 0.04], [0.035, 0.262, 0.078], [0.075, 0.22, 0.105], [0.072, 0.155, 0.118], [0.05, 0.1, 0.126]], r0: 0.036, r1: 0.008 },
  ];
  const fringeGreen = [
    { pts: [[-0.045, 0.235, 0.03], [0.02, 0.248, 0.07], [0.062, 0.2, 0.102], [0.058, 0.13, 0.118], [0.032, 0.06, 0.127]], r0: 0.035, r1: 0.008 },
    { pts: [[0.02, 0.265, -0.01], [0.085, 0.25, -0.012], [0.118, 0.218, -0.002], [0.122, 0.19, 0.005]], r0: 0.024, r1: 0.005 },
    { pts: [[-0.03, 0.245, -0.025], [0.03, 0.262, -0.052], [0.082, 0.225, -0.07], [0.09, 0.17, -0.078]], r0: 0.025, r1: 0.006 },
  ];
  addLocks(fringeRoot, fringeBlack, hairBlackMat);
  addLocks(fringeRoot, fringeGreen, hairGreenMat);

  // Long side locks (animated sway groups)
  const sideL = new THREE.Group(); sideL.position.set(-0.015, 0.035, -0.098); hairRoot.add(sideL);
  const sideR = new THREE.Group(); sideR.position.set(-0.015, 0.035, 0.098); hairRoot.add(sideR);
  const mkSide = (pts) => pts.map((p, i) => ({ ...p, pts: p.pts.map(([x, y, z]) => [x - (-0.015), y - 0.035, z]) }));
  addLocks(sideR, mkSide([
    { pts: [[-0.035, 0.215, 0.1], [0.0, 0.14, 0.126], [0.012, 0.04, 0.135], [0.0, -0.06, 0.128], [-0.02, -0.145, 0.118]], r0: 0.043, r1: 0.012, seg: 14 },
    { pts: [[-0.08, 0.19, 0.112], [-0.09, 0.08, 0.132], [-0.075, -0.03, 0.13], [-0.085, -0.13, 0.12], [-0.105, -0.195, 0.11]], r0: 0.044, r1: 0.011, seg: 14 },
  ]), hairBlackMat);
  addLocks(sideR, mkSide([
    { pts: [[-0.02, 0.22, 0.094], [0.025, 0.13, 0.128], [0.032, 0.03, 0.134], [0.018, -0.055, 0.13], [0.0, -0.125, 0.124]], r0: 0.027, r1: 0.006, seg: 14 },
  ]), hairGreenMat);
  addLocks(sideL, mkSide([
    { pts: [[-0.035, 0.215, -0.1], [0.0, 0.14, -0.126], [0.012, 0.04, -0.135], [0.0, -0.06, -0.128], [-0.02, -0.14, -0.118]], r0: 0.042, r1: 0.012, seg: 14 },
    { pts: [[-0.08, 0.19, -0.112], [-0.09, 0.08, -0.132], [-0.075, -0.03, -0.13], [-0.085, -0.13, -0.12], [-0.105, -0.19, -0.11]], r0: 0.042, r1: 0.011, seg: 14 },
  ]), hairBlackMat);
  addLocks(sideL, mkSide([
    { pts: [[-0.02, 0.22, -0.094], [0.025, 0.13, -0.128], [0.032, 0.03, -0.134], [0.018, -0.055, -0.13], [0.0, -0.12, -0.124]], r0: 0.026, r1: 0.006, seg: 14 },
  ]), hairGreenMat);

  // Back hair — long layered shag reaching the shoulder blades (dynamic)
  const hairBack = new THREE.Group(); hairBack.position.set(-0.07, 0.16, 0); hairRoot.add(hairBack);
  const mkBack = (pts) => pts.map((p, i) => ({ ...p, pts: p.pts.map(([x, y, z]) => [x + 0.07, y - 0.16, z]) }));
  addLocks(hairBack, mkBack([
    { pts: [[-0.03, 0.19, 0.055], [-0.115, 0.13, 0.07], [-0.165, 0.02, 0.075], [-0.165, -0.1, 0.068], [-0.14, -0.21, 0.055], [-0.125, -0.29, 0.045]], r0: 0.05, r1: 0.012, seg: 16 },
    { pts: [[-0.035, 0.19, -0.055], [-0.115, 0.13, -0.07], [-0.165, 0.02, -0.075], [-0.165, -0.1, -0.068], [-0.14, -0.21, -0.055], [-0.125, -0.285, -0.045]], r0: 0.05, r1: 0.012, seg: 16 },
    { pts: [[-0.045, 0.17, 0.015], [-0.13, 0.1, 0.03], [-0.18, -0.01, 0.03], [-0.185, -0.13, 0.026], [-0.16, -0.24, 0.02], [-0.15, -0.33, 0.012]], r0: 0.055, r1: 0.01, seg: 16 },
    { pts: [[-0.04, 0.185, 0.085], [-0.13, 0.11, 0.1], [-0.175, -0.005, 0.1], [-0.168, -0.115, 0.092], [-0.14, -0.19, 0.08]], r0: 0.036, r1: 0.009, seg: 14 },
    { pts: [[-0.04, 0.185, -0.085], [-0.13, 0.11, -0.1], [-0.175, -0.005, -0.1], [-0.168, -0.115, -0.092], [-0.14, -0.19, -0.08]], r0: 0.036, r1: 0.009, seg: 14 },
  ]), hairBlackMat);
  addLocks(hairBack, mkBack([
    { pts: [[-0.04, 0.19, 0.04], [-0.125, 0.12, 0.058], [-0.18, 0.005, 0.062], [-0.188, -0.115, 0.055], [-0.17, -0.22, 0.046], [-0.155, -0.305, 0.038]], r0: 0.027, r1: 0.007, seg: 16 },
    { pts: [[-0.04, 0.19, -0.04], [-0.125, 0.12, -0.058], [-0.18, 0.005, -0.062], [-0.188, -0.115, -0.055], [-0.17, -0.22, -0.046], [-0.155, -0.3, -0.038]], r0: 0.027, r1: 0.007, seg: 16 },
    { pts: [[-0.05, 0.16, 0.0], [-0.14, 0.085, 0.008], [-0.195, -0.03, 0.008], [-0.2, -0.155, 0.008], [-0.185, -0.265, 0.006], [-0.175, -0.34, 0.0]], r0: 0.026, r1: 0.007, seg: 16 },
  ]), hairGreenMat);

  // star clips
  const clipMat = new THREE.MeshStandardMaterial({ color: 0xd7ff5a, metalness: 0.6, roughness: 0.25, emissive: 0x2f4a08, emissiveIntensity: 0.4 });
  for (const [x, y, z, r] of [[0.078, 0.205, 0.098, 0.6], [-0.02, 0.23, -0.104, -0.4], [0.085, 0.195, -0.085, 0.3]]) {
    const clip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.012, 0.012), clipMat);
    clip.position.set(x, y, z); clip.rotation.set(r * 0.5, r, r * 0.6); hairRoot.add(clip);
    const clip2 = clip.clone(); clip2.rotation.set(-r * 0.5, r + 1.57, -r * 0.6); hairRoot.add(clip2);
  }

  /* --------------------------- PELVIS -------------------------- */
  const hipMesh = new THREE.Mesh(sphereGeo(1, 22, 14), pantsMat);
  hipMesh.position.set(-0.235, 1.075, 0); hipMesh.scale.set(0.148, 0.132, 0.185); hipMesh.castShadow = true; rig.add(hipMesh);
  // low-slung belt with studs
  const belt = torusAt(new THREE.Vector3(-0.22, 1.115, 0), 0.153, 0.019, new THREE.MeshStandardMaterial({ color: 0x17181f, roughness: 0.45, metalness: 0.3 }), [Math.PI / 2, 0, 0.13], [0.82, 1, 1]);
  belt.rotation.set(0, 0, 0.13); rig.add(belt);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.052, 0.052), chromeMat); buckle.position.set(-0.083, 1.126, 0.01); buckle.rotation.z = 0.13; rig.add(buckle);

  /* ------------------------ ARMS & LEGS ------------------------ */
  const ARM = { up: 0.275, fore: 0.262 };
  const LEG = { thigh: 0.46, shin: 0.455 };
  const arm = {}, leg = {};
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? -1 : 1;
    // upper arm
    const up = new THREE.Mesh(limbGeo(ARM.up, 0.052, 0.043, 0.011, 0.42, 8, 14), skinMat);
    up.castShadow = true; rig.add(up);
    // tee sleeve cap rides the shoulder
    const cap = new THREE.Mesh(limbGeo(0.13, 0.068, 0.062, 0.008, 0.45, 6, 14), topMat);
    cap.castShadow = true; rig.add(cap);
    const cuff = torusAt(new THREE.Vector3(0, -0.125, 0), 0.062, 0.008, topTrimMat, [Math.PI / 2, 0, 0]);
    cap.add(cuff);
    // forearm
    const fo = new THREE.Mesh(limbGeo(ARM.fore, 0.044, 0.028, 0.009, 0.28, 8, 14), skinMat);
    fo.castShadow = true; rig.add(fo);
    const elbow = new THREE.Mesh(sphereGeo(0.043, 12, 10), skinMat); elbow.castShadow = true; rig.add(elbow);
    // wristband on left, black skater wristband on right
    const band = torusAt(new THREE.Vector3(0, -ARM.fore + 0.048, 0), 0.034, 0.013, side === 'L' ? topTrimMat : blackMat, [Math.PI / 2, 0, 0]);
    fo.add(band);
    // sweat glints on the forearm
    const bead = new THREE.Mesh(sphereGeo(0.0065, 6, 5), sweatMat); bead.position.set(0.03, -0.11, 0.028); fo.add(bead);
    // scrape across the camera-side deltoid (thin red scratches parented to the upper arm)
    const scratches = new THREE.Group(); up.add(scratches);
    if (side === 'R') {
      for (let i = 0; i < 3; i++) {
        const sc = new THREE.Mesh(new THREE.CapsuleGeometry(0.0022, 0.045 + i * 0.01, 3, 5), scrapeMat);
        sc.position.set(0.042 - i * 0.004, -0.1 - i * 0.008, 0.012 + i * 0.01); sc.rotation.z = 0.18 + i * 0.14; sc.castShadow = false; scratches.add(sc);
      }
    }
    const hand = new THREE.Mesh(handGeo(0.98), skinMat); hand.castShadow = true; rig.add(hand);
    arm[side] = { up, cap, fo, elbow, hand };
    // Baggy trouser legs
    const thigh = new THREE.Mesh(limbGeo(LEG.thigh, 0.118, 0.108, 0.024, 0.32, 10, 16), pantsMat);
    thigh.castShadow = true; rig.add(thigh);
    const kneeCap = new THREE.Mesh(sphereGeo(0.107, 14, 12), pantsMat); kneeCap.castShadow = true; rig.add(kneeCap);
    const shin = new THREE.Mesh(limbGeo(LEG.shin, 0.11, 0.096, 0.02, 0.26, 10, 16), pantsMat);
    shin.castShadow = true; rig.add(shin);
    // cargo pocket on the outside of each thigh + strap
    const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.13, 0.034), pantsMat);
    pocket.position.set(-0.012, -0.24, s * 0.105); pocket.rotation.x = s * -0.06; pocket.castShadow = true; thigh.add(pocket);
    const flap = new THREE.Mesh(new THREE.BoxGeometry(0.098, 0.035, 0.04), new THREE.MeshStandardMaterial({ color: 0x23283f, roughness: 0.8 }));
    flap.position.set(-0.012, -0.185, s * 0.107); thigh.add(flap);
    const button = new THREE.Mesh(sphereGeo(0.011, 8, 6), chromeMat); button.position.set(-0.012, -0.19, s * 0.13); thigh.add(button);
    // stacked fabric folds at the cuff (baggy silhouette gathered over the shoe)
    const cuff1 = torusAt(new THREE.Vector3(0, -LEG.shin + 0.055, 0), 0.092, 0.017, pantsMat, [Math.PI / 2, 0, 0]); shin.add(cuff1);
    const cuff2 = torusAt(new THREE.Vector3(0, -LEG.shin + 0.02, 0), 0.086, 0.015, pantsMat, [Math.PI / 2, 0, 0]); shin.add(cuff2);
    // knee rip with scab (right knee, camera side)
    if (side === 'R') {
      const rip = new THREE.Mesh(sphereGeo(1, 10, 8), skinMat); rip.scale.set(0.018, 0.038, 0.062); rip.position.set(0.028, -0.005, 0.094); kneeCap.add(rip);
      const scab = new THREE.Mesh(new THREE.CapsuleGeometry(0.004, 0.03, 3, 5), scrapeMat); scab.position.set(0.046, 0.005, 0.101); scab.rotation.z = 0.25; kneeCap.add(scab);
      const rip2 = new THREE.Mesh(sphereGeo(0.006, 6, 5), scrapeMat); rip2.position.set(0.048, -0.012, 0.112); kneeCap.add(rip2);
    }
    // shoe
    const shoe = new THREE.Group(); rig.add(shoe);
    const shoeKit = shoeParts(1.02);
    const upper = new THREE.Mesh(shoeKit.upper.geo, shoeMat); upper.castShadow = true; shoe.add(upper);
    const sole = new THREE.Mesh(shoeKit.sole.geo, soleMat); sole.castShadow = true; shoe.add(sole);
    const stripe = new THREE.Mesh(shoeKit.stripe.geo, accentMat); shoe.add(stripe);
    // lime laces (small bars over the instep)
    for (let i = 0; i < 3; i++) {
      const lace = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.008, 0.055), accentMat);
      lace.position.set(0.045 + i * 0.022, 0.05 - i * 0.012, 0); lace.rotation.z = -0.2; shoe.add(lace);
    }
    leg[side] = { thigh, kneeCap, shin, shoe };
  }

  // wallet chain (silver, hangs off the right hip)
  const chainPts = [
    [-0.16, 1.12, 0.15], [-0.14, 1.03, 0.172], [-0.11, 0.96, 0.168], [-0.07, 0.94, 0.148], [-0.03, 0.97, 0.128],
  ];
  const chainGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(chainPts.map(p => new THREE.Vector3(p[0], p[1], p[2]))), 18, 0.0065, 6, false);
  const walletChain = new THREE.Mesh(chainGeo, chromeMat); rig.add(walletChain);

  /* ------------------------- POSE UPDATES ----------------------- */
  const anchorsWorld = new THREE.Vector3();
  const gripWorld = new THREE.Vector3();
  const shoulderLocal = {}, gripLocal = {};
  const tmpDir = new THREE.Vector3(), tmpHint = new THREE.Vector3();
  const elbowPos = new THREE.Vector3(), kneePos = new THREE.Vector3(), targetPos = new THREE.Vector3(), anklePos = new THREE.Vector3();
  const hipAnchor = { L: new THREE.Vector3(-0.19, 1.08, -0.1), R: new THREE.Vector3(-0.19, 1.08, 0.1) };
  const hairState = { back: { x: 0, v: 0 }, side: { x: 0, v: 0 } };
  let lastCrank = 0, wheelAngle = 0, currentLean = 0.56, blinkTimer = 0.9, blinkPhase = 0, barCurrent = 0;

  function update(dt, st) {
    const t = st.time || 0;
    const speedK = THREE.MathUtils.clamp((st.speed || 0) / 16, 0, 1.4);
    const air = st.airborne ? 1 : 0;
    const trick = st.trick || null;
    const tp = trick ? trick.p : 0;
    const crash = st.crash ?? null; // 0..1 progress while bailing

    /* torso lean / breathing / pumping */
    const pump = Math.sin((st.crankAngle || 0) * 2) * 0.022 * (1 - air);
    const baseLean = 0.56 + speedK * 0.10 + (st.boost ? 0.08 : 0) - air * 0.05;
    let lean = baseLean + pump;
    let torsoRoll = Math.sin((st.crankAngle || 0)) * 0.05 * (1 - air);
    if (trick && trick.type === 'nohander') lean -= 0.25 * Math.sin(Math.PI * tp);
    if (crash !== null) lean = baseLean + 0.5 * Math.sin(crash * Math.PI);
    currentLean = lean;
    torso.position.set(HIP.x, HIP.y + Math.sin((st.crankAngle || 0) * 2) * 0.011 * (1 - air) + Math.sin(t * 1.7) * 0.004, Math.sin(t * 0.9) * 0.006);
    torso.rotation.set(torsoRoll, st.steerYaw || 0, -lean);

    /* head: keep eyes on the road, subtle look-around and blink */
    head.rotation.set(0, -(st.steerYaw || 0) * 0.8 + Math.sin(t * 0.43) * 0.08, lean * 0.74 - 0.07 + Math.sin(t * 0.6) * 0.025 + (trick && trick.type === 'nohander' ? 0.12 * tp : 0) - air * 0.02);
    head.rotation.x += Math.sin(t * 0.7) * 0.025;
    // blink
    blinkTimer -= dt;
    if (blinkTimer <= 0) { blinkTimer = 2.6 + Math.random() * 2.4; blinkPhase = 0.12; }
    if (blinkPhase > 0) {
      blinkPhase -= dt; const k = blinkPhase > 0 ? 0.12 : 1;
      for (const eg of eyeGroups) eg.scale.y = k;
    } else for (const eg of eyeGroups) eg.scale.y = 1;

    /* hair dynamics: verlet-ish spring driven by speed, bob and steering */
    const wind = speedK * 0.55 + (st.boost ? 0.25 : 0);
    let target = -0.16 - wind * 0.42 - (air ? THREE.MathUtils.clamp(-(st.vy || 0) * 0.045, -0.18, 0.25) : 0);
    if (crash !== null) target = -0.05;
    hairState.back.v += (target - hairState.back.x) * 22 * dt; hairState.back.v *= Math.exp(-5.2 * dt); hairState.back.x += hairState.back.v * dt;
    const hs = hairState.side;
    hs.v += ((st.steerVz || 0) * 0.03 + Math.sin(t * 6.5) * 0.035 * speedK - hs.x) * 26 * dt; hs.v *= Math.exp(-6 * dt); hs.x += hs.v * dt;
    hairBack.rotation.z = hairState.back.x;
    hairBack.rotation.x = Math.sin(t * 3.1) * 0.035 + hs.x * 0.9;
    sideR.rotation.z = hs.x * 0.65 - 0.04 - speedK * 0.07;
    sideR.rotation.x = Math.sin(t * 4.2 + 0.5) * 0.045 + hairState.back.x * 0.2;
    sideL.rotation.z = hs.x * 0.65 - 0.04 - speedK * 0.07;
    sideL.rotation.x = -Math.sin(t * 4.2 + 0.5) * 0.045 + hairState.back.x * 0.2;
    fringeRoot.rotation.z = hairState.back.x * 0.28;
    fringeRoot.rotation.x = Math.sin(t * 3.8) * 0.02;

    /* bike: wheels, crank, pedals, steering */
    const crank = st.crankAngle || 0;
    wheelAngle -= ((st.speed || 0) / 0.34) * dt;
    bikeParts.rearWheel.rotation.z = wheelAngle;
    bikeParts.frontWheel.rotation.z = wheelAngle * 0.97;
    bikeParts.crankGroup.rotation.z = crank;
    bikeParts.pedalR.rotation.z = -crank;
    bikeParts.pedalL.rotation.z = -crank;

    // handlebar: steering wiggle + barspin
    let barAngle = (st.steerVz || 0) * -0.028;
    if (trick && trick.type === 'barspin') barAngle += tp * Math.PI * 2;
    if (crash !== null) barAngle += crash * 2.2;
    barCurrent = barAngle;
    bikeParts.barGroup.quaternion.setFromAxisAngle(bikeParts.steerAxis, barAngle);

    // root matrices must be current before sampling anchors
    torso.updateWorldMatrix(true, true);
    bikeParts.barGroup.updateWorldMatrix(true, true);

    /* legs: IK from hips to pedals */
    const bb = bikeParts.BB, cr = bikeParts.crankR;
    for (const side of ['L', 'R']) {
      const s = side === 'L' ? -1 : 1;
      const ang = s === 7 ? 0 : (s === 1 ? crank : crank + Math.PI);
      // right crank at local +X, left at -X (crankGroup.rotation.z rotates +X toward +Y)
      const px = bb.x + Math.cos(ang) * cr * (s === 1 ? 1 : -1 * -1) * 1; // helper for clarity
      // Pedal positions after crankGroup rotation: local (s*crankR,0,s*0.155) rotated by crank
      const lx = s * cr, ly = 0;
      const pedalX = bb.x + lx * Math.cos(crank) - ly * Math.sin(crank);
      const pedalY = bb.y + lx * Math.sin(crank) + ly * Math.cos(crank);
      // ankle sits a touch behind and above the pedal spindle; shoe sole rests on the pedal
      targetPos.set(pedalX - 0.075, pedalY + 0.086, s * 0.155);
      if (st.wheelie) targetPos.y += Math.sin(t * 5) * 0.01;
      if (crash !== null) {
        targetPos.set(HIP.x + 0.24 + Math.sin(crash * 6 + s) * 0.12, 0.85 + crash * 0.35 + (s > 0 ? 0.12 : -0.03), s * (0.26 + crash * 0.25));
      }
      const hip = hipAnchor[side];
      solveIK(hip, targetPos, LEG.thigh, LEG.shin, tmpHint.set(1, 0.2, s * 0.06), kneePos);
      orientSegment(leg[side].thigh, hip, kneePos, LEG.thigh);
      orientSegment(leg[side].shin, kneePos, targetPos, LEG.shin);
      leg[side].kneeCap.position.copy(kneePos);
      // shoe stays flat on the pedal, toes dip slightly when standing on the downstroke
      leg[side].shoe.position.set(targetPos.x + 0.01, targetPos.y - 0.008, targetPos.z);
      leg[side].shoe.rotation.set(0, 0, -0.06 + Math.sin(ang + 0.4) * 0.12 + (trick ? Math.sin(Math.PI * tp) * 0.16 : 0) + (crash !== null ? crash * 0.5 : 0));
    }

    /* arms: IK from shoulders to grips */
    const noHand = trick && trick.type === 'nohander';
    for (const side of ['L', 'R']) {
      const s = side === 'L' ? -1 : 1;
      // shoulder anchor -> root local
      shoulderAnchors[side].getWorldPosition(anchorsWorld);
      shoulderLocal[side] = (shoulderLocal[side] || new THREE.Vector3()).copy(anchorsWorld);
      // hands stay in root-local space (rig is at origin of root)
      root.worldToLocal(shoulderLocal[side]).applyMatrix4(rig.matrix); // inverse of rig's identity (safe)
      // grip target
      bikeParts.gripTargets[side].getWorldPosition(gripWorld);
      gripLocal[side] = (gripLocal[side] || new THREE.Vector3()).copy(gripWorld);
      root.worldToLocal(gripLocal[side]);
      targetPos.copy(gripLocal[side]);
      if (noHand) {
        const k = Math.sin(Math.PI * Math.min(1, tp * 1.15));
        targetPos.copy(shoulderLocal[side]).add(tmpDir.set(0.04, 0.14, s * 0.44).multiplyScalar(k));
      }
      let hx = 0.35, hy = -0.5, hz = s * 0.82;
      if (noHand) { hx = -0.1; hy = -0.3; hz = s * 0.9; }
      if (crash !== null) {
        targetPos.copy(shoulderLocal[side]).add(tmpDir.set(-0.12 + Math.sin(crash * 7 + s) * 0.15, 0.22 + Math.sin(crash * 5) * 0.1, s * (0.38 + crash * 0.18)));
        hx = -0.2; hy = -0.5; hz = s;
      }
      const A = shoulderLocal[side];
      solveIK(A, targetPos, ARM.up, ARM.fore, tmpHint.set(hx, hy, hz), elbowPos);
      orientSegment(arm[side].up, A, elbowPos, ARM.up);
      orientSegment(arm[side].fo, elbowPos, targetPos, ARM.fore);
      arm[side].elbow.position.copy(elbowPos);
      // tee sleeve follows the upper third of the upper arm
      tmpDir.copy(elbowPos).sub(A).normalize();
      arm[side].cap.position.copy(A).addScaledVector(tmpDir, -0.01);
      arm[side].cap.quaternion.setFromUnitVectors(DOWN, tmpDir);
      arm[side].cap.scale.set(1, 1, 1);
      // hand wraps around the grip (or opens wide on a no-hander / bail)
      const handPos = arm[side].hand.position;
      if (noHand || crash !== null) {
        handPos.copy(targetPos).addScaledVector(tmpDir.copy(elbowPos).sub(targetPos).normalize(), -0.02);
        arm[side].hand.rotation.set(0, 0, 0.25 + s * 0.55);
      } else {
        handPos.set(gripLocal[side].x - 0.03, gripLocal[side].y - 0.013, gripLocal[side].z);
        arm[side].hand.rotation.set(0, 0, Math.PI / 2 + 0.12);
      }
    }
  }

  return { root, bike, rig, torso, head, hairBack, barGroup: bikeParts.barGroup, bikeParts, update, getTorsoLean: () => currentLean };
}

/** PBR-ish materials for Nix and her bike. */
export function createRiderMaterials(textures) {
  const { skin, denim } = textures;
  const skinMat = new THREE.MeshPhysicalMaterial({
    map: skin.map, normalMap: skin.normalMap, roughnessMap: skin.roughnessMap,
    roughness: 0.86, metalness: 0.0, clearcoat: 0.52, clearcoatRoughness: 0.22,
    sheen: 0.35, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xffd7b8),
    normalScale: new THREE.Vector2(0.45, 0.45),
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    map: denim.map.clone(), normalMap: denim.normalMap.clone(), roughnessMap: denim.roughnessMap.clone(),
    roughness: 0.92, color: 0x8f9bd0, normalScale: new THREE.Vector2(1.0, 1.0),
  });
  pantsMat.map.repeat.set(2, 2); pantsMat.normalMap.repeat.set(2, 2); pantsMat.roughnessMap.repeat.set(2, 2);
  pantsMat.map.needsUpdate = true; pantsMat.normalMap.needsUpdate = true; pantsMat.roughnessMap.needsUpdate = true;
  // subtle deep-blue wash for a lived-in skate denim, not black
  pantsMat.color.set(0x9aa6df);
  return {
    skinMat,
    sweatMat: new THREE.MeshPhysicalMaterial({ color: 0xe8fbff, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.72, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 2.2 }),
    pantsMat,
    shoeMat: new THREE.MeshStandardMaterial({ color: 0x191b25, roughness: 0.62 }),
    soleMat: new THREE.MeshStandardMaterial({ color: 0xf1ece2, roughness: 0.72 }),
    topMat: new THREE.MeshStandardMaterial({ color: 0x171922, roughness: 0.8 }),
    topTrimMat: new THREE.MeshStandardMaterial({ color: 0xb6ff3d, roughness: 0.55, emissive: 0x314d08, emissiveIntensity: 0.35 }),
    hairBlackMat: new THREE.MeshPhysicalMaterial({ color: 0x0b0d13, roughness: 0.34, metalness: 0.12, clearcoat: 0.55, clearcoatRoughness: 0.28, sheen: 1, sheenColor: new THREE.Color(0x3a4560), sheenRoughness: 0.4 }),
    hairGreenMat: new THREE.MeshPhysicalMaterial({ color: 0x86ff2f, roughness: 0.33, metalness: 0.06, clearcoat: 0.6, clearcoatRoughness: 0.25, emissive: 0x2a6e08, emissiveIntensity: 0.38, sheen: 1, sheenColor: new THREE.Color(0xd6ff8a), sheenRoughness: 0.35 }),
    frameMat: new THREE.MeshPhysicalMaterial({ color: 0xff2d90, roughness: 0.28, metalness: 0.62, clearcoat: 0.85, clearcoatRoughness: 0.16, envMapIntensity: 1.5 }),
    tireMat: new THREE.MeshStandardMaterial({ color: 0x0c0d11, roughness: 0.86, metalness: 0.05 }),
    rimMat: new THREE.MeshPhysicalMaterial({ color: 0xa8ff32, roughness: 0.24, metalness: 0.84, clearcoat: 0.6, envMapIntensity: 1.4 }),
    blackMat: new THREE.MeshStandardMaterial({ color: 0x0e0f14, roughness: 0.52, metalness: 0.35 }),
    chromeMat: new THREE.MeshPhysicalMaterial({ color: 0xd7dce8, roughness: 0.18, metalness: 0.95, envMapIntensity: 1.6 }),
    gripMat: new THREE.MeshStandardMaterial({ color: 0xb6ff3d, roughness: 0.68, emissive: 0x2e4a08, emissiveIntensity: 0.25 }),
    seatMat: new THREE.MeshStandardMaterial({ color: 0x111219, roughness: 0.55 }),
    accentMat: new THREE.MeshStandardMaterial({ color: 0xb6ff3d, roughness: 0.4, emissive: 0x426b0c, emissiveIntensity: 0.5 }),
    eyeWhiteMat: new THREE.MeshStandardMaterial({ color: 0xf6f1ea, roughness: 0.25 }),
    irisMat: new THREE.MeshPhysicalMaterial({ color: 0x84ff3c, roughness: 0.15, clearcoat: 0.9, emissive: 0x234d09, emissiveIntensity: 0.35 }),
    lipMat: new THREE.MeshPhysicalMaterial({ color: 0xb14a5e, roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.2 }),
    bandAidMat: new THREE.MeshStandardMaterial({ color: 0xd9b790, roughness: 0.86 }),
    scrapeMat: new THREE.MeshStandardMaterial({ color: 0x99413a, roughness: 0.62 }),
  };
}
