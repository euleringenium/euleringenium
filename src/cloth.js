import * as THREE from 'three';

/* ------------------------------------------------------------------ *
 *  Verlet cloth — a real particle-grid flag simulation.
 *  Structural + shear + bend distance constraints, per-triangle wind
 *  pressure, turbulence and hoist pins.  No baked flipbook, no cards.
 * ------------------------------------------------------------------ */
export class ClothFlag {
  constructor(scene, {
    cols = 15, rows = 9, width = 2.5, height = 1.45,
    position = new THREE.Vector3(), material,
    seed = 1, wind = [3.2, 0.2, 2.4], gravity = -5.2, stiffness = 0.92,
  } = {}) {
    this.cols = cols; this.rows = rows; this.w = width; this.h = height;
    this.n = cols * rows;
    this.pos = new Float32Array(this.n * 3);
    this.prev = new Float32Array(this.n * 3);
    this.norm = new Float32Array(this.n * 3);
    this.pinned = new Uint8Array(this.n);
    this.wind = new THREE.Vector3(wind[0], wind[1], wind[2]);
    this.gravity = gravity;
    this.stiffness = stiffness;
    this.seed = seed;
    this.acc = 0; this.simTime = seed * 3.1;
    this.dxGrid = width / (cols - 1);
    this.dyGrid = height / (rows - 1);

    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      this.pos[i * 3] = this.prev[i * 3] = c * this.dxGrid;
      this.pos[i * 3 + 1] = this.prev[i * 3 + 1] = -r * this.dyGrid;
      this.pos[i * 3 + 2] = this.prev[i * 3 + 2] = Math.sin(c * 0.7 + r * 0.4) * 0.015;
      if (c === 0) this.pinned[i] = 1;
      this.norm[i * 3 + 2] = 1;
    }

    // constraint list: [a, b, rest, stiffness]
    const cons = [];
    const diag = Math.hypot(this.dxGrid, this.dyGrid);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (c < cols - 1) cons.push(i, i + 1, this.dxGrid, 1.0);
      if (r < rows - 1) cons.push(i, i + cols, this.dyGrid, 1.0);
      if (c < cols - 1 && r < rows - 1) {
        cons.push(i, i + cols + 1, diag, 0.68);
        cons.push(i + 1, i + cols, diag, 0.68);
      }
      if (c < cols - 2) cons.push(i, i + 2, this.dxGrid * 2, 0.22);
      if (r < rows - 2) cons.push(i, i + cols * 2, this.dyGrid * 2, 0.22);
    }
    this.cons = new Float32Array(cons);
    this.consCount = cons.length / 4;

    // geometry
    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.normAttr = new THREE.BufferAttribute(this.norm, 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('normal', this.normAttr);
    const uv = new Float32Array(this.n * 2);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      uv[i * 2] = c / (cols - 1); uv[i * 2 + 1] = 1 - r / (rows - 1);
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const idx = [];
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c, b = a + 1, d = a + cols, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
    geo.setIndex(idx);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(width * 0.5, -height * 0.5, 0), width + height);
    this.mesh = new THREE.Mesh(geo, material);
    this.group = new THREE.Group();
    this.group.position.copy(position);
    this.group.add(this.mesh);
    this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    scene.add(this.group);
    this.geo = geo;
    this.updateNormals();
  }

  step(dt) {
    const { pos, prev, norm, cols, rows, pinned, wind, gravity } = this;
    this.simTime += dt;
    const t = this.simTime, sd = this.seed;
    // gusting local wind, stronger when the sail faces it
    const gust = 0.72 + 0.34 * Math.sin(t * 1.55 + sd) + 0.2 * Math.sin(t * 3.9 + sd * 2.1);
    const wx = wind.x * gust + Math.sin(t * 5.3 + sd) * 0.9;
    const wy = wind.y * gust + Math.sin(t * 4.1 + sd * 1.3) * 0.65;
    const wz = wind.z * (0.85 + 0.3 * Math.sin(t * 2.2 + sd * 0.7));
    const dt2 = dt * dt;
    const damp = 0.986;

    const nrm = (r, c, k) => {
      const cl = c > 0 ? c - 1 : c, cr = c < cols - 1 ? c + 1 : c;
      const rt = r > 0 ? r - 1 : r, rb = r < rows - 1 ? r + 1 : r;
      const a = (rt * cols + cl) * 3, b = (rt * cols + cr) * 3, d = (rb * cols + cl) * 3, e = (rb * cols + cr) * 3;
      const ux = norm[b] - norm[a], uy = norm[b + 1] - norm[a + 1], uz = norm[b + 2] - norm[a + 2];
      const vx = norm[d] - norm[e], vy = norm[d + 1] - norm[e + 1], vz = norm[d + 2] - norm[e + 2];
      // use positions for a more stable wind normal: (right vector) x (down vector)
      const rx = pos[b] - pos[a], ry = pos[b + 1] - pos[a + 1], rz = pos[b + 2] - pos[a + 2];
      const dx = pos[d] - pos[a], dy = pos[d + 1] - pos[a + 1], dz = pos[d + 2] - pos[a + 2];
      let nx = ry * dz - rz * dy, ny = rz * dx - rx * dz, nz = rx * dy - ry * dx;
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      return k === 0 ? nx : k === 1 ? ny : nz;
    };

    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (pinned[i]) continue;
      const i3 = i * 3;
      const nx = nrm(r, c, 0), ny = nrm(r, c, 1), nz = nrm(r, c, 2);
      // cloth normal should roughly face +Z; wind pushes along normal plus a drag term
      const face = Math.abs(nz) * 0.85 + 0.35;
      const fold = Math.abs(Math.sin(c * 0.9 + r * 0.55 + t * 2.7 + sd)) * 0.55 + 0.4;
      const ax = (wx * face + nx * 0.9 * gust + Math.sin(t * 7 + i) * 0.35) * fold;
      const ay = (gravity + wy * face * 0.35 + ny * 0.4) * fold;
      const az = (wz * face + nz * 1.0 * gust + Math.cos(t * 6.2 + i * 1.7) * 0.55) * fold;
      const vx = (pos[i3] - prev[i3]) * damp, vy = (pos[i3 + 1] - prev[i3 + 1]) * damp, vz = (pos[i3 + 2] - prev[i3 + 2]) * damp;
      prev[i3] = pos[i3]; prev[i3 + 1] = pos[i3 + 1]; prev[i3 + 2] = pos[i3 + 2];
      pos[i3] += vx + ax * dt2;
      pos[i3 + 1] += vy + ay * dt2;
      pos[i3 + 2] += vz + az * dt2;
    }

    // distance constraints (Gauss–Seidel)
    const con = this.cons, cnt = this.consCount;
    for (let it = 0; it < 6; it++) {
      for (let k = 0; k < cnt; k++) {
        const k4 = k * 4;
        const a = con[k4] | 0, b = con[k4 + 1] | 0, rest = con[k4 + 2], stiff = con[k4 + 3] * this.stiffness;
        const a3 = a * 3, b3 = b * 3;
        let dx = pos[b3] - pos[a3], dy = pos[b3 + 1] - pos[a3 + 1], dz = pos[b3 + 2] - pos[a3 + 2];
        const d = Math.hypot(dx, dy, dz) || 1e-6;
        const diff = ((d - rest) / d) * stiff;
        const pa = pinned[a], pb = pinned[b];
        if (pa && pb) continue;
        if (pa) {
          pos[b3] -= dx * diff; pos[b3 + 1] -= dy * diff; pos[b3 + 2] -= dz * diff;
        } else if (pb) {
          pos[a3] += dx * diff; pos[a3 + 1] += dy * diff; pos[a3 + 2] += dz * diff;
        } else {
          dx *= diff * 0.5; dy *= diff * 0.5; dz *= diff * 0.5;
          pos[a3] += dx; pos[a3 + 1] += dy; pos[a3 + 2] += dz;
          pos[b3] -= dx; pos[b3 + 1] -= dy; pos[b3 + 2] -= dz;
        }
      }
      // keep pinned hoist edge on the pole & prevent the cloth passing through the wall
      for (let r = 0; r < rows; r++) {
        const i = (r * cols) * 3;
        pos[i] = 0; pos[i + 1] = -r * this.dyGrid; pos[i + 2] = 0;
      }
      for (let i = 0; i < this.n; i++) {
        const i3 = i * 3;
        if (pos[i3 + 2] < -0.06) pos[i3 + 2] = -0.06;
      }
    }
    this.updateNormals();
  }

  updateNormals() {
    const { pos, cols, rows, n, norm } = this;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const cl = c > 0 ? c - 1 : c, cr = c < cols - 1 ? c + 1 : c;
      const rt = r > 0 ? r - 1 : r, rb = r < rows - 1 ? r + 1 : r;
      const l = (r * cols + cl) * 3, rr = (r * cols + cr) * 3, u = (rt * cols + c) * 3, d = (rb * cols + c) * 3;
      const rx = pos[rr] - pos[l], ry = pos[rr + 1] - pos[l + 1], rz = pos[rr + 2] - pos[l + 2];
      const dx = pos[d] - pos[u], dy = pos[d + 1] - pos[u + 1], dz = pos[d + 2] - pos[u + 2];
      // horizontal tangent × downward tangent → outward (+Z) normal for flat cloth
      let nx = ry * dz - rz * dy, ny = rz * dx - rx * dz, nz = rx * dy - ry * dx;
      if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
      const len = Math.hypot(nx, ny, nz) || 1;
      const i3 = (r * cols + c) * 3;
      norm[i3] = nx / len; norm[i3 + 1] = ny / len; norm[i3 + 2] = nz / len;
    }
    this.posAttr.needsUpdate = true;
    this.normAttr.needsUpdate = true;
  }

  update(dt) {
    this.acc += Math.min(dt, 0.06);
    const step = 1 / 60;
    let n = 0;
    while (this.acc >= step && n < 3) { this.step(step); this.acc -= step; n++; }
    if (n === 0) { this.posAttr.needsUpdate = false; this.normAttr.needsUpdate = false; }
  }
}
