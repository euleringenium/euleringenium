import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* ------------------------------------------------------------------ *
 *  Human base — anatomical lathe profiles instead of capsule "tubes".
 *  A shaped pelvis, ribcage/shoulder torso, neck, sculpted head, hands
 *  and articulated limbs with muscle bellies are shared by every human.
 * ------------------------------------------------------------------ */

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

export function mergeParts(parts) {
  const geos = [];
  for (const part of parts) {
    const g = part.geo.clone().toNonIndexed();
    const pos = part.pos || [0, 0, 0];
    const rot = part.rot || [0, 0, 0];
    const scl = part.scale || [1, 1, 1];
    _e.set(rot[0], rot[1], rot[2]);
    _q.setFromEuler(_e);
    _p.set(pos[0], pos[1], pos[2]);
    _s.set(scl[0], scl[1], scl[2]);
    _m.compose(_p, _q, _s);
    g.applyMatrix4(_m);
    geos.push(g);
  }
  const merged = mergeGeometries(geos, false);
  geos.forEach(g => g.dispose());
  return merged;
}

/** A limb lathed around Y, extending from y=0 down to y=-length. */
export function limbGeo(length, rTop, rBot, bulge = 0.012, bulgePos = 0.42, rings = 9, radial = 14) {
  const pts = [];
  for (let i = 0; i <= rings; i++) {
    const u = i / rings;               // 0 top -> 1 bottom
    const y = -length + (1 - u) * length;
    let r = THREE.MathUtils.lerp(rTop, rBot, u);
    const belly = Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, u))), 1.15);
    const skew = Math.exp(-Math.pow((u - bulgePos) / 0.26, 2));
    r += bulge * (belly * 0.45 + skew * 0.55);
    pts.push(new THREE.Vector2(Math.max(0.006, r), y));
  }
  return new THREE.LatheGeometry(pts, radial);
}

/** Shaped torso: hips → waist → ribcage → shoulders → trapezius. */
export function torsoGeo({
  len = 0.47, hipR = 0.155, waistR = 0.122, chestR = 0.178,
  shoulderR = 0.205, neckR = 0.075, depth = 0.62, rings = 15, radial = 20,
} = {}) {
  const pts = [];
  const ss = t => t * t * (3 - 2 * t);
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    let r;
    if (t < 0.2) r = THREE.MathUtils.lerp(hipR, waistR, ss(t / 0.2));
    else if (t < 0.58) r = THREE.MathUtils.lerp(waistR, chestR, ss((t - 0.2) / 0.38));
    else if (t < 0.84) r = THREE.MathUtils.lerp(chestR, shoulderR, ss((t - 0.58) / 0.26));
    else r = THREE.MathUtils.lerp(shoulderR, neckR, ss((t - 0.84) / 0.16));
    pts.push(new THREE.Vector2(r, t * len));
  }
  const g = new THREE.LatheGeometry(pts, radial);
  g.scale(depth, 1, 1);
  g.computeVertexNormals();
  return g;
}

export function sphereGeo(r = 1, w = 16, h = 12) {
  return new THREE.SphereGeometry(r, w, h);
}

/** Merged palm + fingers + thumb — reads as a hand, not a stump. */
export function handGeo(scale = 1) {
  const cap = (r, l) => new THREE.CapsuleGeometry(r, l, 3, 6);
  return mergeParts([
    { geo: sphereGeo(1, 12, 10), pos: [0, -0.03, 0], scale: [0.038, 0.048, 0.019] },
    { geo: cap(0.0105, 0.036), pos: [0.002, -0.088, -0.025], rot: [0.09, 0, 0.05] },
    { geo: cap(0.011, 0.042), pos: [0.004, -0.096, -0.007], rot: [0.03, 0, 0.04] },
    { geo: cap(0.0105, 0.038), pos: [0.003, -0.092, 0.011], rot: [-0.04, 0, 0.04] },
    { geo: cap(0.0095, 0.028), pos: [0, -0.08, 0.027], rot: [-0.12, 0, 0.08] },
    { geo: cap(0.012, 0.028), pos: [0.018, -0.045, -0.04], rot: [0.82, 0, 0.5] },
  ]).scale(scale, scale, scale);
}

/** Sneaker built from rounded forms: sole, toe box, heel counter, tongue. */
export function shoeParts(scale = 1) {
  const out = {
    upper: {
      geo: mergeParts([
        { geo: sphereGeo(1, 14, 10), pos: [0.052, -0.018, 0], scale: [0.118, 0.058, 0.052] },
        { geo: sphereGeo(1, 12, 9), pos: [-0.018, 0.012, 0], scale: [0.055, 0.06, 0.05] },
        { geo: sphereGeo(1, 12, 9), pos: [0.035, 0.008, 0], scale: [0.06, 0.046, 0.046] },
      ]).scale(scale, scale, scale),
    },
    sole: {
      geo: mergeParts([
        { geo: new THREE.BoxGeometry(0.24, 0.03, 0.108), pos: [0.045, -0.065, 0] },
        { geo: new THREE.CapsuleGeometry(0.05, 0.13, 3, 8), pos: [0.045, -0.06, 0], rot: [0, 0, Math.PI / 2], scale: [1, 1, 1.06] },
      ]).scale(scale, scale, scale),
    },
    stripe: {
      geo: mergeParts([
        { geo: new THREE.BoxGeometry(0.012, 0.008, 0.108), pos: [0.03, 0.01, 0] },
        { geo: new THREE.BoxGeometry(0.012, 0.008, 0.108), pos: [0.06, -0.006, 0] },
      ]).scale(scale, scale, scale),
    },
  };
  return out;
}

export function createBaseHead({ skinMat, hairMat, eyeMat = new THREE.MeshStandardMaterial({ color: 0x1c130e, roughness: 0.35 }), lipMat, browMat, hairStyle = 'short', hairColor = 0x1a1718, accentMat }) {
  const head = new THREE.Group();
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf2ede8, roughness: 0.35 });
  const add = (geo, mat, pos = [0, 0, 0], rot = [0, 0, 0], scl = [1, 1, 1]) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(pos[0], pos[1], pos[2]);
    m.rotation.set(rot[0], rot[1], rot[2]);
    m.scale.set(scl[0], scl[1], scl[2]);
    m.castShadow = true;
    head.add(m); return m;
  };
  // neck
  add(limbGeo(0.105, 0.054, 0.06, 0.004, 0.4, 4, 12), skinMat, [0, 0.01, 0]);
  // cranium + jaw + chin (sculpted profile, not a single ball)
  add(sphereGeo(1, 24, 20), skinMat, [0.004, 0.155, 0], [0, 0, 0], [0.112, 0.142, 0.118]);
  add(sphereGeo(1, 20, 16), skinMat, [0.03, 0.098, 0], [0, 0, 0], [0.084, 0.085, 0.092]);
  add(sphereGeo(1, 16, 12), skinMat, [0.082, 0.064, 0], [0, 0, 0], [0.04, 0.038, 0.04]);
  // cheekbones
  add(sphereGeo(1, 14, 10), skinMat, [0.07, 0.125, 0.055], [0, 0, 0], [0.045, 0.05, 0.042]);
  add(sphereGeo(1, 14, 10), skinMat, [0.07, 0.125, -0.055], [0, 0, 0], [0.045, 0.05, 0.042]);
  // ears
  add(sphereGeo(1, 12, 10), skinMat, [-0.006, 0.15, 0.116], [0, 0, 0], [0.026, 0.04, 0.016]);
  add(sphereGeo(1, 12, 10), skinMat, [-0.006, 0.15, -0.116], [0, 0, 0], [0.026, 0.04, 0.016]);
  // nose
  add(sphereGeo(1, 12, 10), skinMat, [0.121, 0.125, 0], [0, 0, -0.25], [0.03, 0.032, 0.025]);
  add(sphereGeo(1, 10, 8), skinMat, [0.137, 0.112, 0], [0, 0, 0], [0.017, 0.016, 0.024]);
  // eyes: sclera, iris, pupil, lid line
  for (const s of [-1, 1]) {
    add(sphereGeo(1, 14, 10), whiteMat, [0.102, 0.172, s * 0.045], [0, 0, 0], [0.012, 0.018, 0.024]);
    add(sphereGeo(1, 12, 10), eyeMat, [0.111, 0.172, s * 0.045], [0, 0, 0], [0.009, 0.013, 0.012]);
    add(sphereGeo(1, 8, 8), new THREE.MeshBasicMaterial({ color: 0x080608 }), [0.1185, 0.172, s * 0.045], [0, 0, 0], [0.004, 0.007, 0.006]);
    // brow
    const brow = add(new THREE.CapsuleGeometry(0.007, 0.036, 3, 6), browMat || hairMat, [0.108, 0.212, s * 0.047], [Math.PI / 2, 0, 0], [1, 1, 0.55]);
    brow.rotation.set(Math.PI / 2, s * -0.12, 0);
  }
  // lips
  const lm = lipMat || new THREE.MeshStandardMaterial({ color: 0xa55e5c, roughness: 0.5 });
  add(sphereGeo(1, 12, 8), lm, [0.108, 0.068, 0], [0, 0, 0], [0.014, 0.009, 0.032]);
  add(sphereGeo(1, 12, 8), lm, [0.106, 0.058, 0], [0, 0, 0], [0.013, 0.008, 0.026]);

  // hair
  const capMat = hairMat;
  const cap = add(new THREE.SphereGeometry(1, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.56), capMat, [-0.018, 0.178, 0], [0, 0, 0], [0.119, 0.136, 0.127]);
  cap.castShadow = false;
  // back of head hair
  add(sphereGeo(1, 16, 12), capMat, [-0.048, 0.135, 0], [0, 0, 0], [0.082, 0.115, 0.112]);
  if (hairStyle === 'cap') {
    const capMat2 = accentMat || new THREE.MeshStandardMaterial({ color: 0xcf3b47, roughness: 0.65 });
    add(new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.48), capMat2, [0.0, 0.192, 0], [0, 0, 0], [0.123, 0.124, 0.126]);
    add(new THREE.BoxGeometry(0.125, 0.016, 0.16), capMat2, [0.128, 0.188, 0], [0, 0, -0.1]);
    add(sphereGeo(1, 10, 8), capMat2, [0.005, 0.307, 0], [0, 0, 0], [0.018, 0.014, 0.018]);
  } else if (hairStyle === 'ponytail') {
    const tailMat = hairMat;
    const cap2 = add(new THREE.SphereGeometry(1, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52), tailMat, [-0.018, 0.18, 0], [0, 0, 0], [0.122, 0.137, 0.13]);
    cap2.castShadow = false;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.09, 0.205, 0), new THREE.Vector3(-0.18, 0.19, 0.015),
      new THREE.Vector3(-0.225, 0.10, 0.03), new THREE.Vector3(-0.2, 0.0, 0.035),
      new THREE.Vector3(-0.16, -0.075, 0.02),
    ]);
    const tail = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.038, 8, false), tailMat);
    tail.castShadow = true; head.add(tail);
    add(sphereGeo(1, 10, 8), tailMat, [-0.16, -0.078, 0.02], [0, 0, 0], [0.038, 0.06, 0.036]);
    add(sphereGeo(1, 10, 8), accentMat || tailMat, [-0.105, 0.2, 0], [0, 0, 0], [0.032, 0.032, 0.036]);
  } else if (hairStyle === 'bun') {
    add(sphereGeo(1, 14, 12), hairMat, [-0.05, 0.285, 0], [0, 0, 0], [0.064, 0.06, 0.064]);
    add(sphereGeo(1, 18, 12), hairMat, [-0.02, 0.183, 0], [0, 0, 0], [0.122, 0.135, 0.128]);
  } else if (hairStyle === 'long') {
    const back = add(sphereGeo(1, 18, 12), hairMat, [-0.066, 0.085, 0], [0, 0, 0], [0.075, 0.145, 0.118]);
    back.castShadow = false;
    add(new THREE.CapsuleGeometry(0.038, 0.13, 4, 8), hairMat, [-0.085, 0.01, 0.075], [0.15, 0, 0.08]);
    add(new THREE.CapsuleGeometry(0.036, 0.13, 4, 8), hairMat, [-0.085, 0.008, -0.075], [-0.15, 0, 0.08]);
  } else {
    // short textured crop / fringe
    add(sphereGeo(1, 14, 10), hairMat, [0.035, 0.255, 0.03], [0, 0, -0.25], [0.082, 0.042, 0.075]);
    add(sphereGeo(1, 12, 9), hairMat, [0.02, 0.245, -0.045], [0, 0, -0.2], [0.075, 0.044, 0.06]);
  }
  return head;
}

/* ------------------------------------------------------------------ *
 *  Full rigged human (used for runners, bystanders, crowd).
 * ------------------------------------------------------------------ */
export function createHuman(cfg) {
  const {
    scale = 1,
    skinMat, topMat, pantsMat, shoeMat, soleMat, accentMat,
    hairMat = new THREE.MeshStandardMaterial({ color: 0x1a1618, roughness: 0.55 }),
    eyeMat, lipMat, hairStyle = 'short',
    body = {},
    isJacket = true,
  } = cfg;
  const B = {
    hipY: 0.94, torsoLen: 0.47, shoulderZ: 0.19, hipZ: 0.092,
    upperArmLen: 0.285, foreArmLen: 0.265, thighLen: 0.435, shinLen: 0.42,
    ...body,
  };
  const root = new THREE.Group();
  const pelvis = new THREE.Group();
  pelvis.position.y = B.hipY;
  root.add(pelvis);

  // hips / seat of trousers
  const hipMesh = new THREE.Mesh(sphereGeo(1, 20, 14), pantsMat);
  hipMesh.scale.set(0.128, 0.118, 0.172);
  hipMesh.position.y = 0.005;
  hipMesh.castShadow = true;
  pelvis.add(hipMesh);

  const spine = new THREE.Group();
  spine.position.y = 0.035;
  pelvis.add(spine);

  const torso = new THREE.Mesh(torsoGeo({
    len: B.torsoLen, hipR: 0.152, waistR: 0.12, chestR: 0.176, shoulderR: B.shoulderZ + 0.015, neckR: 0.078, depth: 0.63,
  }), topMat);
  torso.castShadow = true; spine.add(torso);

  // shirt hem / jacket hem ring so the top visibly overlaps the trousers
  const hem = new THREE.Mesh(new THREE.TorusGeometry(0.146, 0.026, 8, 24), topMat);
  hem.rotation.x = Math.PI / 2; hem.scale.set(0.68, 1, 0.9);
  hem.position.y = 0.03; hem.castShadow = true; spine.add(hem);

  if (isJacket) {
    // zip + collar
    const zip = new THREE.Mesh(new THREE.BoxGeometry(0.012, B.torsoLen * 0.8, 0.014), accentMat || soleMat);
    zip.position.set(0.111, B.torsoLen * 0.5, 0); spine.add(zip);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.087, 0.03, 8, 20), accentMat || topMat);
    collar.rotation.x = Math.PI / 2; collar.scale.set(0.78, 1, 1);
    collar.position.y = B.torsoLen - 0.022; collar.castShadow = true; spine.add(collar);
  } else {
    // crew-neck ringer
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.017, 8, 22), accentMat || topMat);
    collar.rotation.x = Math.PI / 2; collar.scale.set(0.8, 1, 1);
    collar.position.y = B.torsoLen - 0.03; spine.add(collar);
  }

  const neck = new THREE.Group();
  neck.position.y = B.torsoLen - 0.012;
  spine.add(neck);
  const head = createBaseHead({ skinMat, hairMat, eyeMat, lipMat, hairStyle, accentMat });
  neck.add(head);

  const shoulders = {}, elbows = {}, wrists = {};
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? -1 : 1;
    const sh = new THREE.Group();
    sh.position.set(0.0, B.torsoLen * 0.79, s * B.shoulderZ);
    sh.rotation.x = s * 0.1;                    // slight natural abduction
    spine.add(sh);
    const sleeveR = isJacket ? 0.068 : 0.06;
    const sleeveLen = isJacket ? B.upperArmLen * 0.94 : Math.min(0.17, B.upperArmLen * 0.62); // tee sleeve ends above elbow
    const sleeve = new THREE.Mesh(limbGeo(sleeveLen, sleeveR + 0.006, sleeveR - 0.002, 0.006, 0.45, 6, 12), topMat);
    sleeve.castShadow = true; sh.add(sleeve);
    // deltoid cap blends sleeve into shoulder
    const delt = new THREE.Mesh(sphereGeo(1, 14, 10), topMat);
    delt.scale.set(0.073, 0.07, 0.075); delt.castShadow = true; sh.add(delt);

    const upperSkin = new THREE.Mesh(limbGeo(B.upperArmLen, 0.053, 0.046, 0.009, 0.42, 7, 12), isJacket ? topMat : skinMat);
    upperSkin.castShadow = true; sh.add(upperSkin);

    const el = new THREE.Group();
    el.position.y = -B.upperArmLen;
    sh.add(el);
    const elbowCap = new THREE.Mesh(sphereGeo(0.05, 12, 10), isJacket ? topMat : skinMat);
    elbowCap.castShadow = true; el.add(elbowCap);
    const fore = new THREE.Mesh(limbGeo(B.foreArmLen, 0.049, 0.031, 0.01, 0.28, 7, 12), isJacket ? topMat : skinMat);
    fore.castShadow = true; el.add(fore);
    const wr = new THREE.Group();
    wr.position.y = -B.foreArmLen;
    el.add(wr);
    const hand = new THREE.Mesh(handGeo(0.92), skinMat);
    hand.castShadow = true; wr.add(hand);
    shoulders[side] = sh; elbows[side] = el; wrists[side] = wr;
  }

  const hips = {}, knees = {}, ankles = {};
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? -1 : 1;
    const hip = new THREE.Group();
    hip.position.set(0, -0.005, s * B.hipZ);
    pelvis.add(hip);
    // trouser thigh with a relaxed fit
    const thighTop = 0.1, thighBot = 0.072;
    const thigh = new THREE.Mesh(limbGeo(B.thighLen, thighTop, thighBot, 0.015, 0.34, 8, 14), pantsMat);
    thigh.castShadow = true; hip.add(thigh);
    const kneeJ = new THREE.Group();
    kneeJ.position.y = -B.thighLen;
    hip.add(kneeJ);
    const kneeCap = new THREE.Mesh(sphereGeo(0.074, 14, 10), pantsMat);
    kneeCap.castShadow = true; kneeJ.add(kneeCap);
    const shin = new THREE.Mesh(limbGeo(B.shinLen, 0.07, 0.052, 0.012, 0.3, 8, 14), pantsMat);
    shin.castShadow = true; kneeJ.add(shin);
    const ank = new THREE.Group();
    ank.position.y = -B.shinLen;
    kneeJ.add(ank);
    const shoe = shoeParts(1);
    const up = new THREE.Mesh(shoe.upper.geo, shoeMat); up.castShadow = true; ank.add(up);
    const so = new THREE.Mesh(shoe.sole.geo, soleMat); so.castShadow = true; ank.add(so);
    if (accentMat) { const st = new THREE.Mesh(shoe.stripe.geo, accentMat); ank.add(st); }
    hips[side] = hip; knees[side] = kneeJ; ankles[side] = ank;
  }

  root.scale.setScalar(scale);
  return {
    root, pelvis, spine, neck, head,
    shoulderL: shoulders.L, shoulderR: shoulders.R,
    elbowL: elbows.L, elbowR: elbows.R,
    hipL: hips.L, hipR: hips.R, kneeL: knees.L, kneeR: knees.R,
    ankleL: ankles.L, ankleR: ankles.R,
    restHipY: B.hipY, body: B,
  };
}

/* ------------------------------------------------------------------ *
 *  Run cycle authored as sampled biomechanical mocap curves.
 *  Each track is 8 keys over a full stride (left contact → right contact).
 *  Sampled with a periodic Catmull-Rom spline every frame.
 * ------------------------------------------------------------------ */
const RUN_TRACKS = {
  hipL:     [0.66, 0.42, 0.08, -0.27, -0.58, -0.42, 0.10, 0.52],
  kneeL:    [-0.22, -0.46, -0.30, -0.24, -0.46, -1.32, -1.62, -0.74],
  ankleL:   [0.10, -0.12, -0.20, -0.10, 0.24, 0.55, 0.15, -0.10],
  armL:     [-0.72, -0.5, -0.06, 0.40, 0.70, 0.50, 0.08, -0.42],
  elbowL:   [1.02, 1.06, 1.16, 1.32, 1.46, 1.36, 1.18, 1.04],
  armR:     [0.72, 0.5, 0.06, -0.40, -0.70, -0.50, -0.08, 0.42],
  elbowR:   [1.46, 1.36, 1.18, 1.04, 1.02, 1.06, 1.16, 1.32],
  bob:      [-0.052, -0.032, 0.022, 0.030, -0.052, -0.032, 0.022, 0.030],
  sway:     [0.028, 0.018, -0.004, -0.022, -0.028, -0.018, 0.004, 0.022],
  twist:    [0.20, 0.12, 0.0, -0.14, -0.20, -0.12, 0.0, 0.14],
  shoulderLift: [0.02, 0.0, -0.02, 0.0, 0.02, 0.0, -0.02, 0.0],
};

/** Periodic Catmull-Rom sample of an 8-key track. */
export function sampleRun(track, phase) {
  const n = 8;
  let p = ((phase % 1) + 1) % 1 * n;
  const i = Math.floor(p), f = p - i;
  const at = k => track[((k % n) + n) % n];
  const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
  return 0.5 * ((2 * p1) + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (-p0 + 3 * p1 - 3 * p2 + p3) * f * f * f);
}

export class MoCapRunner {
  constructor(config = {}) {
    this.rig = createHuman(config);
    this.root = this.rig.root;
    this.phase = config.phase || 0;
    this.cadence = config.cadence || 2.55;
    this.stride = config.stride || 1.0;
    this.style = config.style || 'run';
    this.seed = config.seed || 0;
    this.lean = config.lean ?? 0.2;
    this.arms = config.arms || 'swing';
    this.bounce = 0;
    this.root.userData.isHuman = true;
    this._apply(0);
  }

  /** Advance the sampled mocap clip. `speedFactor` scales tempo (e.g. 0 = idle jog in place). */
  update(dt, speedFactor = 1) {
    this.phase = (this.phase + dt * this.cadence * speedFactor) % 1;
    this._apply(this.phase);
  }

  _apply(ph) {
    const r = this.rig;
    const pL = ph, pR = (ph + 0.5) % 1;
    const stride = this.stride;
    const hipL = sampleRun(RUN_TRACKS.hipL, pL) * stride;
    const hipR = sampleRun(RUN_TRACKS.hipL, pR) * stride;
    const kneeL = sampleRun(RUN_TRACKS.kneeL, pL) * stride;
    const kneeR = sampleRun(RUN_TRACKS.kneeL, pR) * stride;
    // keep the feet from sinking through the ground when the stride is shortened
    const bob = sampleRun(RUN_TRACKS.bob, ph) * stride;
    const sway = sampleRun(RUN_TRACKS.sway, ph) * stride;
    const twist = sampleRun(RUN_TRACKS.twist, ph) * stride;

    r.pelvis.position.y = r.restHipY + bob - 0.012 * (1 - stride);
    r.pelvis.position.z = sway;
    r.pelvis.rotation.z = -this.lean;                        // forward lean
    r.pelvis.rotation.x = sway * 1.4;                        // hip drop over stance leg
    r.pelvis.rotation.y = twist * 0.55;

    r.spine.rotation.y = -twist * 1.3;                       // counter-rotation of shoulders
    r.spine.rotation.z = -0.05 - 0.1 * stride;
    r.spine.rotation.x = -sway * 0.9;

    r.hipL.rotation.z = hipL;
    r.hipR.rotation.z = hipR;
    r.hipL.rotation.x = -0.035; r.hipR.rotation.x = 0.035;
    r.kneeL.rotation.z = kneeL;
    r.kneeR.rotation.z = kneeR;
    r.ankleL.rotation.z = sampleRun(RUN_TRACKS.ankleL, pL) * stride;
    r.ankleR.rotation.z = sampleRun(RUN_TRACKS.ankleL, pR) * stride;

    if (this.arms === 'swing') {
      r.shoulderL.rotation.z = sampleRun(RUN_TRACKS.armL, ph) * stride;
      r.shoulderR.rotation.z = sampleRun(RUN_TRACKS.armR, ph) * stride;
      r.elbowL.rotation.z = sampleRun(RUN_TRACKS.elbowL, ph) * stride + 0.12;
      r.elbowR.rotation.z = sampleRun(RUN_TRACKS.elbowR, ph) * stride + 0.12;
      r.shoulderL.rotation.x = -0.11;
      r.shoulderR.rotation.x = 0.11;
    } else if (this.arms === 'pump') {
      // one arm pumping, the other clutching a bag / cap
      r.shoulderL.rotation.z = sampleRun(RUN_TRACKS.armL, ph) * stride * 0.9;
      r.elbowL.rotation.z = sampleRun(RUN_TRACKS.elbowL, ph) * stride + 0.2;
      r.shoulderR.rotation.z = 0.55 + 0.12 * Math.sin(ph * Math.PI * 4);
      r.elbowR.rotation.z = 1.5;
      r.shoulderL.rotation.x = -0.11; r.shoulderR.rotation.x = 0.2;
    }
    // head stays level and looks ahead
    r.neck.rotation.y = twist * 0.9;
    r.neck.rotation.z = 0.06 + this.lean * 0.55;
    r.neck.rotation.x = -sway * 0.5 + Math.sin(ph * Math.PI * 2) * 0.025;
    this.bounce = bob;
  }
}

export function makeRunnerPalette(THREEref, idx = 0) {
  const palettes = [
    { skin: 0x8d5a3c, jacket: 0xf2b134, accent: 0x17202c, pants: 0x1d5b63, hair: 0x151312, shoes: 0xf4efe4, cap: 0xd83a3a, hairStyle: 'cap' },
    { skin: 0xe2ac86, jacket: 0xd94c8b, accent: 0xffe86b, pants: 0x1b1c28, hair: 0x3a2416, shoes: 0xf5f0e8, cap: 0x1b1c28, hairStyle: 'ponytail' },
    { skin: 0xc58f68, jacket: 0x2fd3a0, accent: 0x0e1720, pants: 0x4a355f, hair: 0xd2d0d4, shoes: 0x151515, cap: 0x14223a, hairStyle: 'short' },
    { skin: 0x70452f, jacket: 0xf0613c, accent: 0xfff1b8, pants: 0x252b3d, hair: 0x101010, shoes: 0xf1ede6, cap: 0xeff0f5, hairStyle: 'bun' },
  ];
  const p = palettes[idx % palettes.length];
  const m = (color, rough = 0.72, metal = 0.0) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
  return {
    skinMat: m(p.skin, 0.55),
    topMat: m(p.jacket, 0.68),
    accentMat: m(p.accent, 0.72),
    pantsMat: m(p.pants, 0.78),
    hairMat: m(p.hair, 0.6),
    shoeMat: m(p.shoes, 0.6),
    soleMat: m(0xf2ede4, 0.75),
    lipMat: m(0x8f4a4d, 0.55),
    eyeMat: m(0x2a1a10, 0.35),
    hairStyle: p.hairStyle,
    scale: 0.96,
    body: idx === 1 ? { shoulderZ: 0.172, hipZ: 0.09, chestR: 0.158 } : {},
  };
}
