import * as THREE from 'three';

/* ------------------------------------------------------------------ *
 *  Procedural PBR texture kit — no external image dependencies.
 *  Every surface gets albedo + roughness + a computed tangent normal map.
 * ------------------------------------------------------------------ */

export function makeRng(seed = 1337) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  // most canvases are read back for normal/roughness generation
  c.getContext('2d', { willReadFrequently: true });
  return c;
}

function toTexture(canvas, { srgb = false, repeat = [1, 1], aniso = 4, wrap = true } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (wrap) {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat[0], repeat[1]);
  }
  tex.anisotropy = aniso;
  tex.needsUpdate = true;
  return tex;
}

function addGrain(ctx, w, h, rnd, amount = 14, count = null) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const n = count ?? Math.floor(w * h / 8);
  for (let i = 0; i < n; i++) {
    const x = Math.floor(rnd() * w), y = Math.floor(rnd() * h);
    const k = (y * w + x) * 4;
    const g = (rnd() - 0.5) * amount;
    d[k] = clamp(d[k] + g, 0, 255);
    d[k + 1] = clamp(d[k + 1] + g, 0, 255);
    d[k + 2] = clamp(d[k + 2] + g, 0, 255);
  }
  ctx.putImageData(img, 0, 0);
}

/** Sobel a grayscale height canvas into a tangent-space normal map. */
function normalFromHeight(heightCanvas, strength = 2.0) {
  const w = heightCanvas.width, h = heightCanvas.height;
  const src = heightCanvas.getContext('2d').getImageData(0, 0, w, h).data;
  const out = makeCanvas(w, h);
  const octx = out.getContext('2d');
  const dst = octx.createImageData(w, h);
  const H = (x, y) => src[((((y % h) + h) % h) * w + (((x % w) + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (H(x + 1, y - 1) + 2 * H(x + 1, y) + H(x + 1, y + 1)) - (H(x - 1, y - 1) + 2 * H(x - 1, y) + H(x - 1, y + 1));
      const dy = (H(x - 1, y + 1) + 2 * H(x, y + 1) + H(x + 1, y + 1)) - (H(x - 1, y - 1) + 2 * H(x, y - 1) + H(x + 1, y - 1));
      let nx = -dx * strength, ny = dy * strength, nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len; ny /= len; nz /= len;
      const k = (y * w + x) * 4;
      dst.data[k] = (nx * 0.5 + 0.5) * 255;
      dst.data[k + 1] = (ny * 0.5 + 0.5) * 255;
      dst.data[k + 2] = (nz * 0.5 + 0.5) * 255;
      dst.data[k + 3] = 255;
    }
  }
  octx.putImageData(dst, 0, 0);
  return out;
}

function roundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/* ------------------------------- STONE ------------------------------ */
export function makeStoneTextures(aniso = 4) {
  const S = 512;
  const rnd = makeRng(9041);
  const col = makeCanvas(S, S), hgt = makeCanvas(S, S), rgh = makeCanvas(S, S);
  const cc = col.getContext('2d'), hc = hgt.getContext('2d'), rc = rgh.getContext('2d');

  // Mortar beds
  cc.fillStyle = '#15171d'; cc.fillRect(0, 0, S, S);
  hc.fillStyle = '#242424'; hc.fillRect(0, 0, S, S);
  rc.fillStyle = '#e8e8e8'; rc.fillRect(0, 0, S, S);

  const rows = [84, 88, 82, 90, 84, 84];
  let y = 0;
  for (let r = 0; r < rows.length; r++) {
    const rh = rows[r];
    const n = r % 2 === 0 ? 4 : 5;
    const bw = S / n;
    const offset = (r % 2 === 0 ? 0 : bw * 0.5) + (rnd() - 0.5) * 10;
    for (let pass = -1; pass <= 1; pass++) {
      for (let i = 0; i < n; i++) {
        const seed = r * 31 + i * 17 + 3;
        const br = makeRng(seed);
        const bx = i * bw + offset + pass * S;
        if (bx > S + 4 || bx + bw < -4) continue;
        const x = bx + 3, w = bw - 6, yy = y + 3, h = rh - 6;
        const hue = 214 + br() * 22;
        const sat = 7 + br() * 8;
        const lum = 30 + br() * 15;
        const base = `hsl(${hue} ${sat}% ${lum}%)`;
        // rounded ashlar block
        cc.fillStyle = base;
        roundedRect(cc, x, yy, w, h, 3); cc.fill();
        const g = cc.createLinearGradient(x, yy, x + w * 0.6, yy + h);
        g.addColorStop(0, 'rgba(230,235,255,0.16)');
        g.addColorStop(0.45, 'rgba(255,255,255,0)');
        g.addColorStop(1, 'rgba(0,0,0,0.32)');
        cc.fillStyle = g; cc.fillRect(x, yy, w, h);
        // top-left bevel highlight
        cc.fillStyle = 'rgba(220,230,255,0.22)';
        cc.fillRect(x + 3, yy + 2, w - 8, 2);
        cc.fillStyle = 'rgba(0,0,0,0.38)';
        cc.fillRect(x + 3, yy + h - 4, w - 6, 3);

        // height + rough
        const hv = 168 + Math.floor(br() * 46);
        hc.fillStyle = `rgb(${hv},${hv},${hv})`;
        roundedRect(hc, x, yy, w, h, 3); hc.fill();
        hc.fillStyle = 'rgba(255,255,255,0.25)'; hc.fillRect(x + 4, yy + 2, w - 8, 2);
        hc.fillStyle = 'rgba(0,0,0,0.35)'; hc.fillRect(x + 4, yy + h - 4, w - 8, 3);
        const rv = 168 + Math.floor(br() * 42);
        rc.fillStyle = `rgb(${rv},${rv},${rv})`;
        roundedRect(rc, x, yy, w, h, 3); rc.fill();

        // pits & chips
        for (let p = 0; p < 18; p++) {
          const px = x + 3 + br() * (w - 6), py = yy + 3 + br() * (h - 6);
          const pr = 0.6 + br() * 2.6;
          cc.fillStyle = br() > 0.5 ? 'rgba(15,17,24,0.34)' : 'rgba(210,220,240,0.13)';
          cc.beginPath(); cc.arc(px, py, pr, 0, 7); cc.fill();
          hc.fillStyle = br() > 0.5 ? 'rgba(0,0,0,0.22)' : 'rgba(255,255,255,0.15)';
          hc.beginPath(); hc.arc(px, py, pr, 0, 7); hc.fill();
        }
        // occasional chipped corner
        if (br() > 0.62) {
          cc.fillStyle = '#15171d';
          cc.beginPath();
          const cx = br() > 0.5 ? x : x + w, cy = yy;
          cc.moveTo(cx, cy); cc.lineTo(cx + (cx === x ? 15 : -15), cy); cc.lineTo(cx, cy + 12 + br() * 8); cc.fill();
        }
        // hairline crack
        if (br() > 0.7) {
          cc.strokeStyle = 'rgba(8,9,13,0.72)'; cc.lineWidth = 1.2;
          let cx = x + 8 + br() * (w - 20), cy = yy + 6;
          cc.beginPath(); cc.moveTo(cx, cy);
          for (let k = 0; k < 5; k++) { cx += (br() - 0.5) * 16; cy += 7 + br() * 8; cc.lineTo(cx, cy); }
          cc.stroke();
          hc.strokeStyle = 'rgba(30,30,30,0.8)'; hc.lineWidth = 1.3; hc.stroke();
        }
      }
    }
    y += rh;
  }

  // damp moss / grime gathering in the joints
  for (let i = 0; i < 46; i++) {
    const mx = rnd() * S, my = rnd() * S;
    const rad = 10 + rnd() * 30;
    const grd = cc.createRadialGradient(mx, my, 1, mx, my, rad);
    const green = rnd() > 0.45;
    grd.addColorStop(0, green ? 'rgba(74,102,58,0.42)' : 'rgba(14,16,23,0.42)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    cc.fillStyle = grd; cc.fillRect(mx - rad, my - rad, rad * 2, rad * 2);
    const rg = rc.createRadialGradient(mx, my, 1, mx, my, rad);
    rg.addColorStop(0, green ? 'rgba(70,70,70,0.7)' : 'rgba(120,120,120,0.45)');
    rg.addColorStop(1, 'rgba(120,120,120,0)');
    rc.fillStyle = rg; rc.fillRect(mx - rad, my - rad, rad * 2, rad * 2);
  }
  addGrain(cc, S, S, rnd, 24, 24000);
  addGrain(hc, S, S, rnd, 32, 22000);

  return {
    map: toTexture(col, { srgb: true, aniso }),
    roughnessMap: toTexture(rgh, { aniso }),
    normalMap: toTexture(normalFromHeight(hgt, 2.7), { aniso }),
  };
}

/* ------------------------------ PAVERS ------------------------------ */
export function makePaverTextures(aniso = 4) {
  const S = 512, rnd = makeRng(5521);
  const col = makeCanvas(S, S), hgt = makeCanvas(S, S), rgh = makeCanvas(S, S);
  const cc = col.getContext('2d'), hc = hgt.getContext('2d'), rc = rgh.getContext('2d');
  cc.fillStyle = '#10131b'; cc.fillRect(0, 0, S, S);
  hc.fillStyle = '#202020'; hc.fillRect(0, 0, S, S);
  rc.fillStyle = '#d0d0d0'; rc.fillRect(0, 0, S, S);

  const n = 4, tw = S / n;
  for (let r = 0; r < n; r++) {
    for (let pass = -1; pass <= 2; pass++) {
      for (let i = 0; i < n; i++) {
        const br = makeRng(r * 77 + i * 31 + 9);
        const bx = i * tw + (r % 2) * tw * 0.5 + pass * S;
        if (bx > S + 4 || bx + tw < -4) continue;
        const x = bx + 3, y = r * tw + 3, w = tw - 6, h = tw - 6;
        const lit = br();
        let hue = 215 + br() * 22, sat = 8 + br() * 8, lum = 23 + lit * 14;
        if (br() > 0.78) { hue = 28 + br() * 14; sat = 12; lum += 5; }
        cc.fillStyle = `hsl(${hue} ${sat}% ${lum}%)`;
        roundedRect(cc, x, y, w, h, 4); cc.fill();
        const g = cc.createLinearGradient(x, y, x + w, y + h);
        g.addColorStop(0, 'rgba(190,205,255,0.13)');
        g.addColorStop(0.5, 'rgba(255,255,255,0)');
        g.addColorStop(1, 'rgba(0,0,0,0.30)');
        cc.fillStyle = g; cc.fillRect(x, y, w, h);
        cc.fillStyle = 'rgba(225,235,255,0.18)'; cc.fillRect(x + 4, y + 2, w - 8, 2);
        cc.fillStyle = 'rgba(0,0,0,0.42)'; cc.fillRect(x + 4, y + h - 4, w - 8, 3);

        const hv = 158 + Math.floor(br() * 48);
        hc.fillStyle = `rgb(${hv},${hv},${hv})`; roundedRect(hc, x, y, w, h, 4); hc.fill();
        const wet = br();
        const rv = wet > 0.6 ? 64 + br() * 42 : 140 + br() * 55;
        rc.fillStyle = `rgb(${rv},${rv},${rv})`; roundedRect(rc, x, y, w, h, 4); rc.fill();

        // pitted, rain-worn stone
        for (let p = 0; p < 12; p++) {
          const px = x + 4 + br() * (w - 8), py = y + 4 + br() * (h - 8);
          const pr = 0.5 + br() * 3.2;
          cc.fillStyle = br() > 0.5 ? 'rgba(8,10,16,0.30)' : 'rgba(200,215,255,0.10)';
          cc.beginPath(); cc.arc(px, py, pr, 0, 7); cc.fill();
          hc.fillStyle = 'rgba(0,0,0,0.18)'; hc.beginPath(); hc.arc(px, py, pr, 0, 7); hc.fill();
        }
        // crack
        if (br() > 0.62) {
          cc.strokeStyle = 'rgba(6,8,12,0.62)'; cc.lineWidth = 1.3;
          let px = x + br() * w, py = y + 4;
          cc.beginPath(); cc.moveTo(px, py);
          for (let k = 0; k < 5; k++) { px += (br() - 0.5) * 22; py += 11 + br() * 8; cc.lineTo(px, py); }
          cc.stroke();
          hc.strokeStyle = 'rgba(20,20,20,0.7)'; hc.lineWidth = 1.4; hc.stroke();
        }
      }
    }
  }
  // glistening wet patches
  for (let i = 0; i < 18; i++) {
    const x = rnd() * S, y = rnd() * S, r = 18 + rnd() * 42;
    const gr = cc.createRadialGradient(x, y, 1, x, y, r);
    gr.addColorStop(0, 'rgba(10,20,40,0.30)'); gr.addColorStop(1, 'rgba(10,20,40,0)');
    cc.fillStyle = gr; cc.fillRect(x - r, y - r, r * 2, r * 2);
    const rr = rc.createRadialGradient(x, y, 1, x, y, r);
    rr.addColorStop(0, 'rgba(42,42,42,0.85)'); rr.addColorStop(1, 'rgba(42,42,42,0)');
    rc.fillStyle = rr; rc.fillRect(x - r, y - r, r * 2, r * 2);
  }
  addGrain(cc, S, S, rnd, 18, 26000);
  addGrain(hc, S, S, rnd, 26, 20000);
  return {
    map: toTexture(col, { srgb: true, aniso }),
    roughnessMap: toTexture(rgh, { aniso }),
    normalMap: toTexture(normalFromHeight(hgt, 2.1), { aniso }),
  };
}

/* -------------------------------- SKIN ------------------------------ */
export function makeSkinTextures(aniso = 4) {
  const S = 256, rnd = makeRng(4711);
  const col = makeCanvas(S, S), hgt = makeCanvas(S, S), rgh = makeCanvas(S, S);
  const cc = col.getContext('2d'), hc = hgt.getContext('2d'), rc = rgh.getContext('2d');
  cc.fillStyle = '#d59a78'; cc.fillRect(0, 0, S, S);
  hc.fillStyle = '#808080'; hc.fillRect(0, 0, S, S);
  rc.fillStyle = '#707070'; rc.fillRect(0, 0, S, S);

  // warm blush clouds
  for (let i = 0; i < 26; i++) {
    const x = rnd() * S, y = rnd() * S, r = 14 + rnd() * 34;
    const g = cc.createRadialGradient(x, y, 1, x, y, r);
    const warm = rnd() > 0.4;
    g.addColorStop(0, warm ? 'rgba(210,86,74,0.16)' : 'rgba(255,208,166,0.15)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    cc.fillStyle = g; cc.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // freckles and pores
  for (let i = 0; i < 190; i++) {
    const x = rnd() * S, y = rnd() * S, r = 0.4 + rnd() * 1.1;
    cc.fillStyle = 'rgba(112,58,42,0.25)';
    cc.beginPath(); cc.arc(x, y, r, 0, 7); cc.fill();
    hc.fillStyle = 'rgba(0,0,0,0.25)';
    hc.beginPath(); hc.arc(x, y, r, 0, 7); hc.fill();
  }
  // sweat-beaded low-roughness patches (clearcoat glints do the rest)
  for (let i = 0; i < 18; i++) {
    const x = rnd() * S, y = rnd() * S, r = 12 + rnd() * 30;
    const g = rc.createRadialGradient(x, y, 1, x, y, r);
    g.addColorStop(0, 'rgba(34,34,34,0.9)'); g.addColorStop(1, 'rgba(112,112,112,0)');
    rc.fillStyle = g; rc.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // faint dirt smudges
  for (let i = 0; i < 8; i++) {
    const x = rnd() * S, y = rnd() * S, r = 8 + rnd() * 20;
    const g = cc.createRadialGradient(x, y, 1, x, y, r);
    g.addColorStop(0, 'rgba(74,56,48,0.18)'); g.addColorStop(1, 'rgba(74,56,48,0)');
    cc.fillStyle = g; cc.fillRect(x - r, y - r, r * 2, r * 2);
  }
  addGrain(cc, S, S, rnd, 8, 9000);
  addGrain(hc, S, S, rnd, 20, 7000);
  return {
    map: toTexture(col, { srgb: true, aniso }),
    roughnessMap: toTexture(rgh, { aniso }),
    normalMap: toTexture(normalFromHeight(hgt, 0.75), { aniso }),
  };
}

/* ------------------------------- DENIM ------------------------------ */
export function makeDenimTextures(aniso = 4) {
  const S = 256, rnd = makeRng(808);
  const col = makeCanvas(S, S), hgt = makeCanvas(S, S), rgh = makeCanvas(S, S);
  const cc = col.getContext('2d'), hc = hgt.getContext('2d'), rc = rgh.getContext('2d');
  cc.fillStyle = '#2c3352'; cc.fillRect(0, 0, S, S);
  hc.fillStyle = '#808080'; hc.fillRect(0, 0, S, S);
  rc.fillStyle = '#c8c8c8'; rc.fillRect(0, 0, S, S);
  // diagonal twill weave
  for (let i = -S; i < S * 2; i += 4) {
    cc.strokeStyle = i % 8 === 0 ? 'rgba(180,194,235,0.16)' : 'rgba(5,8,20,0.20)';
    cc.lineWidth = 1.4;
    cc.beginPath(); cc.moveTo(i, 0); cc.lineTo(i + S, S); cc.stroke();
    hc.strokeStyle = i % 8 === 0 ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.35)';
    hc.lineWidth = 1.4;
    hc.beginPath(); hc.moveTo(i, 0); hc.lineTo(i + S, S); hc.stroke();
  }
  for (let i = 0; i < 30; i++) {
    const x = rnd() * S, y = rnd() * S, r = 10 + rnd() * 36;
    const g = cc.createRadialGradient(x, y, 1, x, y, r);
    g.addColorStop(0, rnd() > 0.5 ? 'rgba(125,140,185,0.26)' : 'rgba(6,10,26,0.28)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    cc.fillStyle = g; cc.fillRect(x - r, y - r, r * 2, r * 2);
  }
  addGrain(cc, S, S, rnd, 22, 12000);
  return {
    map: toTexture(col, { srgb: true, aniso }),
    roughnessMap: toTexture(rgh, { aniso }),
    normalMap: toTexture(normalFromHeight(hgt, 1.1), { aniso }),
  };
}

/* --------------------------- EMISSIVE / SPRITES ---------------------- */
export function makePuffTexture() {
  const S = 128, c = makeCanvas(S, S), ctx = c.getContext('2d'), rnd = makeRng(733);
  ctx.clearRect(0, 0, S, S);
  for (let i = 0; i < 16; i++) {
    const x = S / 2 + (rnd() - 0.5) * 44, y = S / 2 + (rnd() - 0.5) * 44, r = 18 + rnd() * 26;
    const g = ctx.createRadialGradient(x, y, 1, x, y, r);
    g.addColorStop(0, `rgba(255,255,255,${0.22 + rnd() * 0.15})`);
    g.addColorStop(0.6, 'rgba(255,255,255,0.08)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  }
  // fade the edges hard so points never show square borders
  const img = ctx.getImageData(0, 0, S, S); const d = img.data;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (x - S / 2) / (S / 2), dy = (y - S / 2) / (S / 2);
    const f = clamp(1 - Math.hypot(dx, dy), 0, 1);
    d[(y * S + x) * 4 + 3] *= f * f;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function makeGlowTexture() {
  const S = 128, c = makeCanvas(S, S), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.22, 'rgba(255,255,255,0.6)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.16)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function makeSparkTexture() {
  const S = 64, c = makeCanvas(S, S), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,220,150,0.9)');
  g.addColorStop(0.6, 'rgba(255,120,40,0.3)');
  g.addColorStop(1, 'rgba(255,80,20,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/* -------------------------- STAINED GLASS --------------------------- */
export function makeWindowTexture(aniso = 4, variant = 0) {
  const W = 256, H = 512, c = makeCanvas(W, H), ctx = c.getContext('2d'), rnd = makeRng(300 + variant * 51);
  const palettes = [
    ['#ffb455', '#ff8738', '#ffd88a', '#b352d9', '#ffcf70'],
    ['#ff9350', '#ffcb70', '#e0663d', '#7e6cff', '#ffe0a0'],
    ['#ffc46b', '#ff9a45', '#ff7f7f', '#65b7d9', '#ffe6ae'],
  ][variant % 3];
  ctx.fillStyle = '#120d19'; ctx.fillRect(0, 0, W, H);
  // leaded glass panes
  const cols = 4, rows = 8, pw = W / cols, ph = H / rows;
  for (let r = 0; r < rows; r++) for (let cc = 0; cc < cols; cc++) {
    ctx.fillStyle = palettes[Math.floor(rnd() * palettes.length)];
    ctx.fillRect(cc * pw + 4, r * ph + 4, pw - 8, ph - 8);
    const g = ctx.createRadialGradient(W / 2, H * 0.42, 10, W / 2, H * 0.42, 260);
    g.addColorStop(0, 'rgba(255,255,255,0.28)'); g.addColorStop(0.6, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(cc * pw + 4, r * ph + 4, pw - 8, ph - 8);
  }
  // gothic tracery
  ctx.strokeStyle = '#0b0910'; ctx.lineWidth = 8;
  ctx.beginPath(); ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2, H); ctx.stroke();
  for (let r = 1; r < rows; r++) { ctx.beginPath(); ctx.moveTo(0, r * ph); ctx.lineTo(W, r * ph); ctx.stroke(); }
  ctx.lineWidth = 14;
  ctx.beginPath(); ctx.arc(W / 2, H * 0.3, W * 0.3, 0, Math.PI * 2); ctx.stroke();
  // grime gradient toward bottom
  const grime = ctx.createLinearGradient(0, H * 0.55, 0, H);
  grime.addColorStop(0, 'rgba(0,0,0,0)'); grime.addColorStop(1, 'rgba(10,6,15,0.55)');
  ctx.fillStyle = grime; ctx.fillRect(0, 0, W, H);
  return toTexture(c, { srgb: true, aniso, wrap: false });
}

/* ----------------------------- FLAG ART ----------------------------- */
export function makeFlagTexture(theme = 0, aniso = 4) {
  const W = 768, H = 448, c = makeCanvas(W, H), ctx = c.getContext('2d'), rnd = makeRng(120 + theme * 13);
  const schemes = [
    { bg: '#b6ff3d', ink: '#0c1015', alt: '#ff2d87', text: 'GRIND' },
    { bg: '#ff2f92', ink: '#0c1015', alt: '#b6ff3d', text: 'NIX' },
    { bg: '#1b2040', ink: '#b6ff3d', alt: '#ff2f92', text: 'PLAZA' },
  ];
  const s = schemes[theme % schemes.length];
  ctx.fillStyle = s.bg; ctx.fillRect(0, 0, W, H);
  // diagonal racing bands
  ctx.save(); ctx.translate(W * 0.5, H * 0.5); ctx.rotate(-0.42);
  ctx.fillStyle = s.ink; ctx.fillRect(-W, -H * 0.11, W * 2, H * 0.12);
  ctx.fillStyle = s.alt; ctx.fillRect(-W, H * 0.11, W * 2, H * 0.055);
  ctx.restore();
  // oversized y2k star
  ctx.save(); ctx.translate(W * 0.74, H * 0.42); ctx.rotate(0.2);
  ctx.fillStyle = s.alt; ctx.strokeStyle = s.ink; ctx.lineWidth = 10;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 100 : 43, a = -Math.PI / 2 + i * Math.PI / 5;
    ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
  // wordmark
  ctx.save(); ctx.translate(42, H * 0.57);
  ctx.font = '400 108px Bungee, sans-serif'; ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round'; ctx.lineWidth = 18; ctx.strokeStyle = s.ink; ctx.strokeText(s.text, 0, 0);
  ctx.fillStyle = theme === 2 ? '#f4f1e8' : s.ink; ctx.fillText(s.text, 0, 0);
  ctx.font = '700 30px "Space Grotesk", sans-serif'; ctx.fillStyle = s.ink;
  ctx.fillText('BMX CREW · 2004', 8, 92);
  ctx.restore();
  // grunge
  for (let i = 0; i < 500; i++) {
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(0,0,0,0.10)' : 'rgba(255,255,255,0.08)';
    ctx.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 5, 1 + rnd() * 2);
  }
  // fabric seams + stitched edge
  ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 3;
  ctx.strokeRect(8, 8, W - 16, H - 16);
  ctx.setLineDash([12, 8]); ctx.strokeStyle = 'rgba(255,255,255,0.34)'; ctx.lineWidth = 2;
  ctx.strokeRect(17, 17, W - 34, H - 34);
  return toTexture(c, { srgb: true, aniso, wrap: false });
}

/* ---------------------------- TEE PRINT ----------------------------- */
export function makeTeePrintTexture(aniso = 4) {
  const S = 512, c = makeCanvas(S, S), ctx = c.getContext('2d');
  ctx.clearRect(0, 0, S, S);
  // y2k tribal flames behind
  ctx.save(); ctx.translate(S / 2, S / 2 + 4);
  const flame = (rot, len, col) => {
    ctx.save(); ctx.rotate(rot);
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.moveTo(-28, 20);
    ctx.bezierCurveTo(-90, -40, -20, -130, 0, -len);
    ctx.bezierCurveTo(24, -80, 92, -60, 30, 20);
    ctx.bezierCurveTo(20, 64, -18, 64, -28, 20); ctx.fill();
    ctx.restore();
  };
  flame(-2.3, 185, '#ff2d87'); flame(2.3, 185, '#ff2d87');
  flame(-1.95, 150, '#b6ff3d'); flame(1.95, 150, '#b6ff3d');
  ctx.restore();
  // star emblem
  ctx.save(); ctx.translate(S / 2, S / 2 + 2);
  ctx.fillStyle = '#0c1015'; ctx.strokeStyle = '#f6f2e8'; ctx.lineWidth = 12;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 170 : 74, a = -Math.PI / 2 + i * Math.PI / 5;
    ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#b6ff3d';
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 132 : 58, a = -Math.PI / 2 + i * Math.PI / 5;
    ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath(); ctx.fill();
  ctx.font = '400 64px Bungee, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 14; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0c1015'; ctx.strokeText('RIOT', 0, 136);
  ctx.fillStyle = '#f6f2e8'; ctx.fillText('RIOT', 0, 136);
  ctx.font = '700 32px "Space Grotesk", sans-serif';
  ctx.lineWidth = 8; ctx.strokeText('NIX · 13', 0, -118); ctx.fillStyle = '#ff2d87'; ctx.fillText('NIX · 13', 0, -118);
  ctx.restore();
  return toTexture(c, { srgb: true, aniso, wrap: false });
}

export function makeBarrelLabelTexture(aniso = 4) {
  const W = 512, H = 256, c = makeCanvas(W, H), ctx = c.getContext('2d');
  ctx.fillStyle = '#ffcc1f'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#12141c';
  for (let i = -H; i < W + H; i += 64) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 28, 0); ctx.lineTo(i + 28 - H, H); ctx.lineTo(i - H, H); ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = '#ff2d87'; ctx.fillRect(0, H * 0.33, W, H * 0.34);
  ctx.font = '400 82px Bungee, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 14; ctx.lineJoin = 'round'; ctx.strokeStyle = '#12141c'; ctx.strokeText('BOOM!', W / 2, H / 2 + 4);
  ctx.fillStyle = '#f6f2e8'; ctx.fillText('BOOM!', W / 2, H / 2 + 4);
  return toTexture(c, { srgb: true, aniso, wrap: false });
}
