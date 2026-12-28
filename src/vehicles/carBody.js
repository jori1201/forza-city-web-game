// Sculpted car bodies.
//
// A body is a single lofted skin: nine control points per cross-section, each
// driven by a smooth curve along the length of the car, closed by Coons patches
// for the front and rear fascias. Windows, lamps, intakes and wheel arches are
// cut out of that skin with alpha masks drawn in real-world metres, and a second
// skin set a few centimetres deeper supplies grilles and lamp internals, so every
// opening has true depth.
import * as THREE from 'three';
import { canvas, tex, normalFrom } from '../gfx/canvas.js';
import { smoothCurve, pchip, clamp } from '../core/util.js';

const CURVES = ['W', 'yb', 'yW', 'Ws', 'yS', 'Wb', 'yB', 'Wr', 'yR', 'yC'];
const HALF_X = 1.06, CAP_H = 1.06; // metres covered by the fascia canvases

export function makeSection(spec) {
  const c = {};
  for (const k of CURVES) c[k] = smoothCurve(spec.curves[k], spec.sigma?.[k] ?? 0.05);
  const g = (z, z0, s) => Math.exp(-(((z - z0) / s) ** 2));
  const fl = spec.flare || { f: 0, r: 0, s: 0.42, h: 0 };
  const cache = new Map();
  return (z) => {
    const key = Math.round(z * 2000);
    let e = cache.get(key);
    if (e) return e;
    const f = g(z, spec.zf, fl.s) , r = g(z, spec.zr, fl.s);
    const dW = fl.f * f + fl.r * r, dH = (fl.h || 0) * (f + r);
    const W = c.W(z) + dW, yb = c.yb(z), yW = c.yW(z), yS = c.yS(z) + dH, yC = c.yC(z), yR = c.yR(z);
    const Ws = c.Ws(z) + dW * 0.9, Wr = c.Wr(z);
    const tuck = (spec.tuck ?? 0.035) * (1 - f) * (1 - r);
    const xs = [W - 0.12, W - 0.035 - tuck * 0.4, W - tuck, W, Ws, c.Wb(z), Wr, Wr * 0.56, 0, -Wr * 0.56];
    const ys = [yb, yb + 0.035, (yb + 0.04) * 0.5 + yW * 0.5, yW, yS, c.yB(z), yR, yC - (yC - yR) * 0.24, yC, yC - (yC - yR) * 0.24];
    const fx = pchip(xs.map((v, i) => [i, v])), fy = pchip(ys.map((v, i) => [i, v]));
    e = (t) => {
      let x = fx(t), y = fy(t);
      if (spec.dents && t < 5) for (const d of spec.dents) {
        const q = ((z - d.z) / d.rz) ** 2 + ((y - d.y - (d.slope || 0) * (z - d.z)) / d.ry) ** 2;
        if (q < 6) x -= d.d * Math.exp(-q);
      }
      return [x, y];
    };
    cache.set(key, e);
    return e;
  };
}

// Straight segments with rounded corners. pts: [a, b, radius?]
export function rounded(pts, r = 0.03, closed = true) {
  const out = [], n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    if (!closed && (i === 0 || i === n - 1)) { out.push([p[0], p[1]]); continue; }
    const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n], R = p[2] ?? r;
    const da = Math.hypot(a[0] - p[0], a[1] - p[1]), db = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const ra = Math.min(R, da * 0.48) / da, rb = Math.min(R, db * 0.48) / db;
    const A = [p[0] + (a[0] - p[0]) * ra, p[1] + (a[1] - p[1]) * ra], B = [p[0] + (b[0] - p[0]) * rb, p[1] + (b[1] - p[1]) * rb];
    for (let k = 0; k <= 5; k++) {
      const t = k / 5, u = 1 - t;
      out.push([u * u * A[0] + 2 * u * t * p[0] + t * t * B[0], u * u * A[1] + 2 * u * t * p[1] + t * t * B[1]]);
    }
  }
  return out;
}
const dense = (pts, closed, step = 0.02) => {
  const out = [];
  for (let i = 0; i < pts.length - (closed ? 0 : 1); i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 0; k < n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
  }
  if (!closed) out.push(pts[pts.length - 1]);
  return out;
};

// Bright trim must not pick up the body colour; dark trim is dark either way, and
// leaving it flagged as paint avoids pale halos along anti-aliased panel gaps.
const painted = (c) => (c === '#fff' || !c || parseInt(c.slice(1, 3), 16) < 0x50 ? 255 : 0);

// One paintable surface: a stack of aligned canvases.
class Surface {
  constructor(w, h, map, mirror) {
    this.w = w; this.h = h; this.map = map; this.mirror = mirror;
    this.L = {
      col: canvas(w, h, '#fff')[1], orm: canvas(w, h, 'rgb(255,82,140)')[1], hgt: canvas(w, h, '#808080')[1],
      gls: canvas(w, h)[1], inn: canvas(w, h)[1], emi: canvas(w, h, '#000')[1],
    };
  }
  trace(g, pts, closed, sx) {
    g.beginPath();
    pts.forEach((p, i) => { const q = this.map(p, sx); i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); });
    if (closed) g.closePath();
  }
  each(pts, closed, layer, fn) {
    const g = this.L[layer], d = dense(pts, closed);
    for (const sx of this.mirror ? [1, -1] : [1]) { g.save(); this.trace(g, d, closed, sx); fn(g); g.restore(); }
  }
  fill(pts, { c, rough, metal = 0, h } = {}) {
    if (c) this.each(pts, true, 'col', (g) => { g.globalCompositeOperation = 'source-atop'; g.fillStyle = c; g.fill(); }); // never repaint a cut-out
    if (rough !== undefined) this.each(pts, true, 'orm', (g) => { g.fillStyle = `rgb(${painted(c)},${rough * 255 | 0},${metal * 255 | 0})`; g.fill(); }); // red = takes paint colour
    if (h !== undefined) this.each(pts, true, 'hgt', (g) => { g.fillStyle = `rgb(${h},${h},${h})`; g.filter = 'blur(2px)'; g.fill(); });
    return this;
  }
  line(pts, w = 3, { c = '#080808', closed = false, h = 40, rough = 0.8 } = {}) {
    this.each(pts, closed, 'col', (g) => { g.globalCompositeOperation = 'source-atop'; g.strokeStyle = c; g.lineWidth = w; g.lineJoin = 'round'; g.stroke(); });
    this.each(pts, closed, 'orm', (g) => { g.strokeStyle = `rgb(${painted(c)},${rough * 255 | 0},0)`; g.lineWidth = w; g.stroke(); });
    if (h !== null) this.each(pts, closed, 'hgt', (g) => { g.strokeStyle = `rgb(${h},${h},${h})`; g.lineWidth = w + 1; g.filter = 'blur(1px)'; g.stroke(); });
    return this;
  }
  // Soft crease / swage line: affects normals only.
  crease(pts, w = 14, h = 175) {
    this.each(pts, false, 'hgt', (g) => { g.strokeStyle = `rgb(${h},${h},${h})`; g.lineWidth = w; g.filter = `blur(${w * 0.45}px)`; g.lineCap = 'round'; g.stroke(); });
    return this;
  }
  cut(pts, { inner = '#0b0b0c', pad = 60, frame = 7, frameC = '#0a0a0b' } = {}) {
    if (frame) this.line(pts, frame * 2, { c: frameC, closed: true, h: 70, rough: 0.45 });
    this.each(pts, true, 'col', (g) => { g.globalCompositeOperation = 'destination-out'; g.fill(); });
    if (inner) this.each(pts, true, 'inn', (g) => { g.fillStyle = g.strokeStyle = inner; g.lineWidth = pad; g.lineJoin = 'round'; g.fill(); g.stroke(); });
    return this;
  }
  // green = coverage, red = clear cover (kind 1) instead of tinted glass (kind 0)
  glass(pts, kind = 0) {
    this.each(pts, true, 'gls', (g) => { g.fillStyle = g.strokeStyle = kind ? '#ff0' : '#0f0'; g.lineWidth = 4; g.fill(); g.stroke(); });
    return this;
  }
  mesh(pts, cell = 9) { // honeycomb grille on the inner skin
    this.each(pts, true, 'inn', (g) => {
      g.clip();
      g.fillStyle = '#020202'; g.fillRect(0, 0, this.w, this.h);
      g.strokeStyle = '#3a3b3e'; g.lineWidth = Math.max(1.4, cell * 0.2);
      const s = cell, hh = s * 1.732 / 2;
      const b = this.bounds(pts);
      g.beginPath();
      for (let r = Math.floor(b[1] / hh) - 2; r * hh < b[3] + 20; r++) for (let q = Math.floor(b[0] / (s * 3)) - 1; q * s * 3 < b[2] + 40; q++) {
        const x = q * s * 3 + (r & 1 ? s * 1.5 : 0), y = r * hh;
        g.moveTo(x + s * 0.5, y - hh); g.lineTo(x - s * 0.5, y - hh); g.lineTo(x - s, y); g.lineTo(x - s * 0.5, y + hh);
        g.moveTo(x - s, y); g.lineTo(x - s * 2, y);
      }
      g.stroke();
    });
    return this;
  }
  bounds(pts) {
    let b = [1e9, 1e9, -1e9, -1e9];
    for (const sx of [1, -1]) for (const p of pts) { const q = this.map(p, sx); b = [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[0]), Math.max(b[3], q[1])]; }
    return b;
  }
  inner(pts, c) { this.each(pts, true, 'inn', (g) => { g.fillStyle = c; g.fill(); }); return this; }
  innerLine(pts, w, c, closed = false) { this.each(pts, closed, 'inn', (g) => { g.strokeStyle = c; g.lineWidth = w; g.stroke(); }); return this; }
  glow(pts, w, c, closed = false) { // luminous light guide
    for (const l of ['inn', 'emi']) this.each(pts, closed, l, (g) => { g.strokeStyle = l === 'inn' ? '#c9ced6' : c; g.lineWidth = w; g.lineCap = g.lineJoin = 'round'; g.stroke(); });
    return this;
  }
  glowFill(pts, c, base = '#8d1512') {
    this.each(pts, true, 'inn', (g) => { g.fillStyle = base; g.fill(); });
    this.each(pts, true, 'emi', (g) => { g.fillStyle = c; g.fill(); });
    return this;
  }
  textures() {
    const t = (l, o) => tex(this.L[l].canvas, { repeat: false, ...o });
    return {
      map: t('col', { srgb: true }), orm: t('orm'), normal: tex(normalFrom(this.L.hgt.canvas, 1.6, false), { repeat: false }),
      glass: t('gls'), inner: t('inn', { srgb: true }), emissive: t('emi', { srgb: true }),
    };
  }
}

// Smooth normals across UV seams by averaging coincident vertices.
export function weldNormals(geo) {
  geo.computeVertexNormals();
  const p = geo.attributes.position, n = geo.attributes.normal, m = new Map();
  for (let i = 0; i < p.count; i++) {
    const k = `${Math.round(p.getX(i) * 2e3)},${Math.round(p.getY(i) * 2e3)},${Math.round(p.getZ(i) * 2e3)}`;
    let a = m.get(k);
    if (!a) m.set(k, (a = [0, 0, 0, []]));
    a[0] += n.getX(i); a[1] += n.getY(i); a[2] += n.getZ(i); a[3].push(i);
  }
  for (const a of m.values()) {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    for (const i of a[3]) n.setXYZ(i, a[0] / l, a[1] / l, a[2] / l);
  }
}

export function buildBody(spec, { nu = 150, sub = 6, texW = 2048, plain = false } = {}) {
  const sec = makeSection(spec), { zF, zR } = spec, len = zF - zR;
  const N = 8 * sub, cols = 2 * N + 1;
  // Stations: denser near both ends where the plan shape rounds off.
  const zs = [];
  for (let i = 0; i <= nu; i++) {
    const s = i / nu;
    zs.push(zF - len * (s - 0.32 * Math.sin(2 * Math.PI * s) / (2 * Math.PI)));
  }
  const pos = [], uv = [], idx = [], groups = [];
  const rings = zs.map((z) => {
    const f = sec(z), r = [];
    for (let j = 0; j <= N; j++) r.push(f(j / sub));
    return r;
  });
  zs.forEach((z, i) => {
    for (let j = 0; j < cols; j++) {
      const k = j <= N ? j : 2 * N - j, sx = j <= N ? 1 : -1, p = rings[i][k];
      pos.push(p[0] * sx, p[1], z);
      uv.push((zF - z) / len, k / N);
    }
  });
  const mid = Math.round(nu / 2);
  for (const [a, b] of [[0, mid], [mid, nu]]) {
    const start = idx.length;
    for (let i = a; i < b; i++) for (let j = 0; j < cols - 1; j++) {
      const p = i * cols + j, q = p + cols;
      idx.push(p, q, p + 1, p + 1, q, q + 1);
    }
    groups.push([start, idx.length - start]);
  }
  // Fascias.
  const cap = (row, z0, dir, bulge) => {
    const base = pos.length / 3, h = 4 * sub, ring = [];
    for (let j = 0; j < cols; j++) ring.push([pos[(row * cols + j) * 3], pos[(row * cols + j) * 3 + 1]]);
    const nc = cols - 2 * h, A = ring[0], B = ring[cols - 1], tl = ring[h], tr = ring[cols - 1 - h], Wc = Math.abs(tl[0]);
    for (let r = 0; r <= h; r++) for (let s = 0; s < nc; s++) {
      const R = r / h, T = ring[h + s], S = clamp((tl[0] - T[0]) / (tl[0] - tr[0]));
      const Lq = ring[r], Rq = ring[cols - 1 - r], Bt = [A[0] + (B[0] - A[0]) * S, A[1]];
      const x = (1 - S) * Lq[0] + S * Rq[0] + (1 - R) * Bt[0] + R * T[0] - ((1 - S) * (1 - R) * A[0] + S * (1 - R) * B[0] + (1 - S) * R * tl[0] + S * R * tr[0]);
      const y = (1 - S) * Lq[1] + S * Rq[1] + (1 - R) * Bt[1] + R * T[1] - ((1 - S) * (1 - R) * A[1] + S * (1 - R) * B[1] + (1 - S) * R * tl[1] + S * R * tr[1]);
      const u = Math.abs(2 * S - 1);
      pos.push(x, y, z0 + dir * bulge(u, R, Wc));
      uv.push((x * dir + HALF_X) / (2 * HALF_X), y / CAP_H); // rear is mirrored so lettering reads correctly
    }
    const start = idx.length;
    for (let r = 0; r < h; r++) for (let s = 0; s < nc - 1; s++) {
      const p = base + r * nc + s, q = p + nc;
      if (dir > 0) idx.push(p, q, p + 1, p + 1, q, q + 1); else idx.push(p, p + 1, q, p + 1, q + 1, q);
    }
    groups.push([start, idx.length - start]);
  };
  const bz = (b) => (u, R) => b.d * (1 - u ** (b.p || 2.5)) * (1 - Math.abs(2 * R - 1) ** (b.q || 4)) + (b.shape ? b.shape(u, R) * (1 - u ** 6) : 0);
  cap(0, zF, 1, bz(spec.capF || { d: 0.1 }));
  cap(nu, zR, -1, bz(spec.capR || { d: 0.06 }));

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  weldNormals(geo);
  groups.forEach((g, i) => geo.addGroup(g[0], g[1], i)); // 0 body-front, 1 body-rear, 2 fascia-front, 3 fascia-rear

  // Drawing helpers in metres. Side: [z, y]; top: [z, x]; param: [z, t].
  const tSide = (z, y) => {
    const f = sec(z);
    if (y <= f(0)[1]) return -0.15;
    for (let t = 0.04; t <= 7; t += 0.04) if (f(t)[1] >= y) {
      const a = f(t - 0.04)[1], b = f(t)[1];
      return t - 0.04 * (b - y) / Math.max(1e-6, b - a);
    }
    return 7;
  };
  const tTop = (z, x) => {
    const f = sec(z);
    for (let t = 7.96; t >= 3.2; t -= 0.04) if (f(t)[0] >= Math.abs(x)) {
      const a = f(t + 0.04)[0], b = f(t)[0];
      return t + 0.04 * (b - Math.abs(x)) / Math.max(1e-6, b - a);
    }
    return 3.2;
  };
  const texH = texW / 2;
  const px = (z, t) => [(zF - z) / len * texW, (1 - t / 8) * texH];
  const body = new Surface(texW, texH, (p) => px(p[0], p[1]), false);
  const capMap = (p, sx) => [(p[0] * sx + HALF_X) / (2 * HALF_X) * texW / 2, (1 - p[1] / CAP_H) * texW / 4];
  const front = new Surface(texW / 2, texW / 4, capMap, true), rear = new Surface(texW / 2, texW / 4, capMap, true);
  const side = (pts, closed = true) => dense(pts, closed).map(([z, y]) => [z, tSide(z, y)]);
  const top = (pts, closed = true) => dense(pts, closed).map(([z, x]) => [z, tTop(z, x)]);
  const at = (z, t) => { const p = sec(z)(t); return new THREE.Vector3(p[0], p[1], z); };

  // Wheel arches.
  const arch = (z0, R) => {
    const pts = [];
    for (let a = -1; a <= Math.PI + 1; a += 0.05) pts.push([z0 + Math.cos(a) * R, spec.rT(z0) + Math.sin(a) * R]);
    return pts;
  };
  spec.rT = (z) => (z > 0 ? spec.tire.rf : spec.tire.rr);
  const Rf = spec.tire.rf + spec.archGap, Rr = spec.tire.rr + spec.archGap;
  if (!plain) {
    for (const [z0, R] of [[spec.zf, Rf], [spec.zr, Rr]]) body.cut(side(arch(z0, R)), { inner: null, frame: 0 });
  }
  const archPts = (z0, R) => {
    const pts = [];
    for (let a = -0.4; a <= Math.PI + 0.4; a += 0.08) {
      const z = z0 + Math.cos(a) * R, y = spec.rT(z0) + Math.sin(a) * R, t = tSide(z, y);
      if (t >= 0) pts.push(at(z, t));
    }
    return pts;
  };
  return { geo, sec, at, tSide, tTop, body, front, rear, side, top, archPts, Rf, Rr, archSide: (z0, R) => side(arch(z0, R)) };
}
