// Procedural surface library: ground materials and architectural facades.
// Each entry yields albedo, normal and ORM (R = window mask, G = roughness, B = metalness).
import * as THREE from 'three';
import { canvas, tex, pixels, normalFrom } from './canvas.js';
import { rng, tileFbm, tileNoise, clamp, lerp } from '../core/util.js';

const grey = (v) => [v, v, v];
const set = (col, hgt, str, rough, metal = 0) => ({
  map: tex(col, { srgb: true }), normalMap: tex(normalFrom(hgt, str)),
  roughnessMap: tex(rough instanceof HTMLCanvasElement ? rough : canvas(4, 4, `rgb(0,${rough * 255 | 0},${metal * 255 | 0})`)[0]),
});

export function noiseTexture() {
  const a = tileFbm(1, 8, 5), b = tileFbm(2, 8, 5), c = tileFbm(3, 4, 6);
  const st = (v) => clamp((v - 0.5) * 2.1 + 0.5) * 255;
  return tex(pixels(256, 256, (u, v) => [st(a(u, v)), st(b(u, v)), st(c(u, v))])[0]);
}

export function groundTextures(S = 1024) {
  const T = {};
  { // asphalt: aggregate, binder variation, hairline cracks
    const r = rng(11), n1 = tileFbm(12, 8, 5), n2 = tileNoise(13, 256), n3 = tileNoise(14, 400), n4 = tileFbm(15, 6, 4);
    const [c, g] = pixels(S, S, (u, v) => {
      const s = n2(u, v) * 0.5 + n3(u, v) * 0.5, b = 60 + (n1(u, v) - 0.5) * 34 + (s - 0.5) * 62 + (r() - 0.5) * 16;
      return [b * 1.0, b * 1.0, b * 1.015];
    });
    const [h, hg] = pixels(S, S, (u, v) => grey(clamp(n2(u, v) * 0.55 + n3(u, v) * 0.45) * 200 + n4(u, v) * 30));
    for (let i = 0; i < 9; i++) {
      let x = r() * S, y = r() * S, a = r() * 6.3;
      for (const q of [g, hg]) { q.lineCap = 'round'; }
      for (let k = 0; k < 60; k++) {
        a += (r() - 0.5) * 0.9;
        const X = x + Math.cos(a) * 9, Y = y + Math.sin(a) * 9;
        for (const [q, cc] of [[g, 'rgba(18,18,19,.55)'], [hg, 'rgba(0,0,0,.6)']]) { q.strokeStyle = cc; q.lineWidth = 1 + r() * 1.3; q.beginPath(); q.moveTo(x, y); q.lineTo(X, Y); q.stroke(); }
        x = X; y = Y;
      }
    }
    const [o] = pixels(S / 2, S / 2, (u, v) => [0, 205 + (n1(u, v) - 0.5) * 60, 0]);
    T.asphalt = set(c, h, 2.6, o);
  }
  { // sidewalk: large sawn slabs with darker joints
    const r = rng(21), n = tileFbm(22, 8, 5), n2 = tileNoise(23, 256), W = 6, H = 12;
    const tone = Array.from({ length: W * H }, () => (r() - 0.5) * 22);
    const cell = (u, v) => { const row = Math.floor(v * H), uu = (u * W + (row & 1) * 0.5) % W, col = Math.floor(uu); return [row * W + col, uu - col, v * H - row]; };
    const j = (f, w) => Math.min(f, 1 - f) < w;
    const [c] = pixels(S, S, (u, v) => { const [i, a, b] = cell(u, v), e = j(a, 0.012) || j(b, 0.024), k = e ? 84 : 146 + tone[i] + (n(u, v) - 0.5) * 50 + (n2(u, v) - 0.5) * 22; return [k * 1.01, k * 0.985, k * 0.94]; });
    const [h] = pixels(S, S, (u, v) => { const [i, a, b] = cell(u, v), e = j(a, 0.012) || j(b, 0.024); return grey(e ? 60 : 180 + tone[i] * 0.4 + n2(u, v) * 26); });
    T.pave = set(c, h, 2.2, 0.82);
  }
  { // setts for the old town and plazas
    const r = rng(31), n = tileFbm(32, 8, 5), N = 20;
    const tone = Array.from({ length: N * N }, () => (r() - 0.5) * 44);
    const f = (u, v) => { const row = Math.floor(v * N), uu = (u * N + (row & 1) * 0.5) % N, col = Math.floor(uu), a = uu - col, b = v * N - row; return [row * N + col, clamp(Math.min(a, 1 - a, b, 1 - b) * 7)]; };
    const [c] = pixels(S / 2, S / 2, (u, v) => { const [i, e] = f(u, v), k = lerp(58, 122 + tone[i] + (n(u, v) - 0.5) * 40, clamp(e * 1.6)); return [k * 1.02, k * 0.98, k * 0.93]; });
    const [h] = pixels(S / 2, S / 2, (u, v) => grey(f(u, v)[1] ** 0.5 * 220));
    T.setts = set(c, h, 2.4, 0.78);
  }
  { // lawn
    const n = tileFbm(41, 6, 6), n2 = tileNoise(42, 256), n3 = tileNoise(43, 128);
    const [c] = pixels(S / 2, S / 2, (u, v) => { const k = n(u, v), s = n2(u, v) * 0.6 + n3(u, v) * 0.4; return [40 + k * 34 + s * 26, 62 + k * 38 + s * 36, 22 + k * 14 + s * 12]; });
    const [h] = pixels(S / 2, S / 2, (u, v) => grey((n2(u, v) * 0.6 + n3(u, v) * 0.4) * 255));
    T.grass = set(c, h, 2.5, 0.95);
  }
  { // concrete with formwork joints
    const n = tileFbm(51, 6, 6), n2 = tileNoise(52, 200);
    const [c, g] = pixels(S / 2, S / 2, (u, v) => { const k = 138 + (n(u, v) - 0.5) * 70 + (n2(u, v) - 0.5) * 18; return [k, k * 0.985, k * 0.955]; });
    const [h, hg] = pixels(S / 2, S / 2, (u, v) => grey(180 + n2(u, v) * 30));
    for (const [q, cc] of [[g, 'rgba(60,58,54,.55)'], [hg, '#444']]) { q.strokeStyle = cc; q.lineWidth = 2; for (const p of [1, S / 4]) { q.beginPath(); q.moveTo(0, p); q.lineTo(S / 2, p); q.moveTo(p, 0); q.lineTo(p, S / 2); q.stroke(); } }
    T.concrete = set(c, h, 1.6, 0.85);
  }
  { // clay pantiles
    const r = rng(61), N = 16, M = 12, n = tileFbm(62, 8, 5), tone = Array.from({ length: N * M }, () => r());
    const f = (u, v) => { const a = (u * N) % 1, b = (v * M) % 1; return [Math.floor(v * M) * N + Math.floor(u * N), Math.sin(a * Math.PI) ** 0.7, b]; };
    const [c] = pixels(S / 2, S / 2, (u, v) => { const [i, a, b] = f(u, v), t = tone[i], k = (0.45 + 0.55 * a) * (0.72 + 0.28 * b) * (0.8 + 0.4 * n(u, v)); return [(158 + t * 38) * k, (84 + t * 26) * k, (56 + t * 16) * k]; });
    const [h] = pixels(S / 2, S / 2, (u, v) => { const [, a, b] = f(u, v); return grey(a * 190 * (0.55 + 0.45 * b) + 20); });
    T.tile = set(c, h, 3, 0.85);
  }
  { // standing-seam zinc
    const n = tileFbm(71, 6, 5);
    const [c] = pixels(S / 4, S / 4, (u, v) => { const e = (u * 8) % 1 < 0.05, k = (e ? 82 : 112) + (n(u, v) - 0.5) * 40; return [k * 0.93, k * 0.98, k * 1.04]; });
    const [h] = pixels(S / 4, S / 4, (u) => grey((u * 8) % 1 < 0.08 ? 230 : 120));
    T.zinc = set(c, h, 2, 0.48, 0.6);
  }
  { // plain render, also used for party walls
    const n = tileFbm(81, 6, 6), n2 = tileNoise(82, 220);
    const [c] = pixels(S / 2, S / 2, (u, v) => { const k = 205 + (n(u, v) - 0.5) * 60 + (n2(u, v) - 0.5) * 14; return [k, k * 0.985, k * 0.95]; });
    const [h] = pixels(S / 2, S / 2, (u, v) => grey(150 + n2(u, v) * 60));
    T.plain = set(c, h, 1.2, 0.9);
  }
  return T;
}

// --- facades ----------------------------------------------------------------
class Painter {
  constructor(w, h, base, rough = 0.85) {
    this.w = w; this.h = h;
    [this.c, this.g] = canvas(w, h, base);
    [this.hc, this.hg] = canvas(w, h, '#808080');
    [this.oc, this.og] = canvas(w, h, `rgb(0,${rough * 255 | 0},0)`);
  }
  r(x, y, w, h, { c, z, rough, metal = 0, win = 0 } = {}) {
    if (c) { this.g.fillStyle = c; this.g.fillRect(x, y, w, h); }
    if (z !== undefined) { this.hg.fillStyle = `rgb(${z},${z},${z})`; this.hg.fillRect(x, y, w, h); }
    if (rough !== undefined) { this.og.fillStyle = `rgb(${win * 255 | 0},${rough * 255 | 0},${metal * 255 | 0})`; this.og.fillRect(x, y, w, h); }
    return this;
  }
  glass(x, y, w, h, tone = 1, z = 30) {
    const g = this.g.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, `rgb(${22 * tone | 0},${28 * tone | 0},${34 * tone | 0})`); g.addColorStop(1, `rgb(${34 * tone | 0},${40 * tone | 0},${46 * tone | 0})`);
    this.r(x, y, w, h, { c: g, z, rough: 0.06, win: 1 });
  }
  shade(x, y, w, h, a = 0.35) { const g = this.g.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(1, 'rgba(0,0,0,0)'); this.g.fillStyle = g; this.g.fillRect(x, y, w, h); }
  weather(seed, amt = 26) { // soot and streaks
    const n = tileFbm(seed, 6, 5), im = this.g.getImageData(0, 0, this.w, this.h), d = im.data;
    const st = tileNoise(seed + 5, 64);
    for (let y = 0, i = 0; y < this.h; y++) for (let x = 0; x < this.w; x++, i += 4) {
      const u = x / this.w, v = y / this.h, k = (n(u, v) - 0.5) * amt * 2 + (st(u, v * 0.08) - 0.5) * amt * 0.7;
      d[i] += k; d[i + 1] += k; d[i + 2] += k;
    }
    this.g.putImageData(im, 0, 0);
  }
  done(str = 2) { return { map: tex(this.c, { srgb: true }), normalMap: tex(normalFrom(this.hc, str)), roughnessMap: tex(this.oc) }; }
}

function framedWindow(p, x, y, w, h, { frame = '#e6e3da', fw = 5, mull = 1, trans = 0.28, r, curtain = 0.4 }) {
  p.r(x - 2, y - 2, w + 4, h + 4, { c: '#24211d', z: 40, rough: 0.8 });
  p.glass(x, y, w, h, 0.8 + r() * 0.5);
  if (r() < curtain) { p.g.fillStyle = `rgba(214,206,190,${0.25 + r() * 0.35})`; const cw = w * (0.18 + r() * 0.2); p.g.fillRect(x, y, cw, h); p.g.fillRect(x + w - cw, y, cw, h); }
  const o = { c: frame, z: 96, rough: 0.55 };
  p.r(x, y, w, fw, o).r(x, y + h - fw, w, fw, o).r(x, y, fw, h, o).r(x + w - fw, y, fw, h, o);
  for (let i = 1; i <= mull; i++) p.r(x + w * i / (mull + 1) - fw / 2, y, fw, h, o);
  if (trans) p.r(x, y + h * trans, w, fw, o);
  p.shade(x, y, w, h * 0.3, 0.5);
}

export function facadeTextures(S = 1024) {
  const k = S / 1024, F = {}, C = 256;
  const make = (seed, base, rough, fn, weather, str = 2.2) => {
    const p = new Painter(1024, 1024, base, rough), r = rng(seed);
    fn(p, r);
    p.weather(seed, weather);
    void k;
    return p.done(str);
  };
  const cells = (fn) => { for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) fn(i * C, j * C, i, j); };

  F.haus = make(101, '#d9ceb6', 0.86, (p, r) => {
    for (let y = 0; y < 1024; y += 32) { p.r(0, y, 1024, 2, { c: '#b5a88e', z: 95 }); for (let x = (y / 32) & 1 ? 32 : 0; x < 1024; x += 64) p.r(x, y, 2, 32, { c: '#b9ad95', z: 95 }); }
    cells((x, y) => {
      p.r(x, y + 238, 256, 18, { c: '#e6dcc6', z: 190 }); p.shade(x, y, 256, 16, 0.4); // string course
      p.r(x + 62, y + 30, 132, 198, { c: '#e3d9c4', z: 165 });
      p.r(x + 54, y + 18, 148, 16, { c: '#eadfc9', z: 215 }); p.shade(x + 58, y + 34, 140, 10, 0.4);
      framedWindow(p, x + 78, y + 44, 100, 184, { r, mull: 1, trans: 0.24, fw: 6 });
      for (let i = 0; i < 15; i++) p.r(x + 74 + i * 7.6, y + 176, 2.5, 52, { c: '#15161a', z: 200, rough: 0.5 });
      p.r(x + 70, y + 172, 116, 5, { c: '#15161a', z: 220, rough: 0.5 }); p.r(x + 70, y + 226, 116, 6, { c: '#cfc4ad', z: 220 });
    });
  }, 15);
  F.old = make(102, '#e4dccd', 0.92, (p, r) => cells((x, y) => {
    p.r(x + 82, y + 46, 92, 148, { c: '#cfc5b2', z: 160 });
    framedWindow(p, x + 92, y + 56, 72, 130, { r, frame: '#d8d2c4', fw: 5, trans: 0, curtain: 0.6 });
    const sc = '#4a5a52';
    for (const sx of [x + 38, x + 176]) { p.r(sx, y + 52, 42, 138, { c: sc, z: 185, rough: 0.7 }); for (let i = 0; i < 19; i++) p.r(sx + 5, y + 58 + i * 6.8, 32, 2.4, { c: '#33403a', z: 120 }); p.g.fillStyle = 'rgba(0,0,0,.25)'; p.g.fillRect(sx + 42, y + 56, 4, 136); }
    p.r(x + 76, y + 194, 104, 10, { c: '#c4b9a4', z: 220 }); p.shade(x + 78, y + 204, 100, 12, 0.3);
    if (r() < 0.35) { p.r(x + 86, y + 178, 84, 16, { c: '#7a4a33', z: 235 }); for (let i = 0; i < 26; i++) { p.g.fillStyle = r() < 0.4 ? '#b8323c' : '#3f6a2c'; p.g.beginPath(); p.g.arc(x + 88 + r() * 80, y + 168 + r() * 14, 5, 0, 7); p.g.fill(); } }
  }), 24);
  F.brick = make(103, '#8d4f3c', 0.9, (p, r) => {
    for (let y = 0, q = 0; y < 1024; y += 10.24, q++) for (let x = q & 1 ? -12 : 0; x < 1024; x += 25.6) { const t = r() * 34 - 17; p.r(x + 1, y + 1, 23.6, 8.2, { c: `rgb(${138 + t},${76 + t * 0.7},${58 + t * 0.6})`, z: 150 + r() * 24 }); }
    cells((x, y) => {
      p.r(x + 58, y + 34, 140, 18, { c: '#d9d2c3', z: 200 }); p.r(x + 60, y + 206, 136, 12, { c: '#d9d2c3', z: 215 });
      framedWindow(p, x + 70, y + 52, 116, 154, { r, frame: '#efece4', fw: 6, mull: 2, trans: 0.5 });
      if (y === 0) p.r(0, 0, 1024, 14, { c: '#cfc7b6', z: 200 });
    });
  }, 14);
  F.modern = make(104, '#e7e5df', 0.8, (p, r) => cells((x, y, i) => {
    p.r(x, y + 236, 256, 20, { c: '#c9c6bf', z: 170 });
    if (i & 1) p.r(x + 196, y + 24, 60, 212, { c: '#8a6a4b', z: 145, rough: 0.7 });
    if (i & 1) for (let q = 0; q < 6; q++) p.r(x + 196 + q * 10, y + 24, 1.5, 212, { c: '#5d452f', z: 90 });
    framedWindow(p, x + 24, y + 28, 168, 200, { r, frame: '#33363a', fw: 5, mull: 2, trans: 0, curtain: 0.5 });
  }), 12);
  F.ribbon = make(105, '#b9bcbd', 0.5, (p, r) => cells((x, y) => {
    p.r(x, y, 256, 92, { c: '#c3c5c4', z: 170, rough: 0.55, metal: 0.1 }); p.r(x, y + 88, 256, 5, { c: '#7d8082', z: 215, rough: 0.4 }); p.r(x + 126, y, 3, 90, { c: '#85888a', z: 80 });
    for (let q = 0; q < 2; q++) p.glass(x + q * 128 + 3, y + 94, 122, 158, 0.75 + r() * 0.5, 60);
    for (let q = 0; q < 2; q++) if (r() < 0.3) p.r(x + q * 128 + 3, y + 94, 122, 40 + r() * 50, { c: 'rgba(190,188,180,.6)' });
    for (let q = 0; q < 2; q++) p.r(x + q * 128 - 2, y + 92, 5, 164, { c: '#4c5054', z: 180, rough: 0.35, metal: 0.8 });
    p.shade(x, y + 93, 256, 26, 0.55);
  }), 9);
  F.glass = make(106, '#1d252b', 0.1, (p, r) => cells((x, y) => {
    for (let q = 0; q < 2; q++) {
      p.glass(x + q * 128, y, 128, 256, 0.9 + r() * 0.6, 120 + r() * 14);
      p.r(x + q * 128, y + 200, 128, 56, { c: `rgb(${30 + r() * 10},${42 + r() * 10},${50 + r() * 10})`, rough: 0.12, metal: 0.2, win: 0 });
      p.r(x + q * 128 - 2, y, 4, 256, { c: '#7f878d', z: 215, rough: 0.35, metal: 0.9 });
    }
    p.r(x, y + 197, 256, 4, { c: '#7f878d', z: 205, rough: 0.35, metal: 0.9 }); p.r(x, y + 253, 256, 3, { c: '#5f676d', z: 200, rough: 0.35, metal: 0.9 });
  }), 3, 1.2);
  F.fins = make(107, '#a59a89', 0.8, (p, r) => cells((x, y) => {
    for (let q = 0; q < 4; q++) {
      p.glass(x + q * 64 + 20, y + 8, 40, 238, 0.7 + r() * 0.5, 30);
      p.r(x + q * 64 + 20, y + 120, 40, 14, { c: '#3b3a37', z: 70, rough: 0.5 });
      p.g.fillStyle = 'rgba(0,0,0,.45)'; p.g.fillRect(x + q * 64 + 20, y, 9, 256);
      p.r(x + q * 64, y, 20, 256, { c: '#b3a895', z: 220 });
    }
    p.r(x, y + 246, 256, 10, { c: '#968b7a', z: 150 });
  }), 12);
  F.mansard = make(108, '#59626b', 0.5, (p, r) => {
    for (let x = 0; x < 1024; x += 32) p.r(x, 0, 3, 1024, { c: '#48515a', z: 180 });
    cells((x, y) => {
      p.r(x + 66, y + 30, 124, 210, { c: '#d6cdb9', z: 215, rough: 0.8 }); p.r(x + 56, y + 16, 144, 20, { c: '#6a747d', z: 245 });
      framedWindow(p, x + 84, y + 54, 88, 170, { r, fw: 6, mull: 1, trans: 0.3 });
      p.g.fillStyle = 'rgba(0,0,0,.35)'; p.g.fillRect(x + 190, y + 40, 8, 200);
    });
  }, 14);
  // Ground floors: eight bays per tile.
  {
    const p = new Painter(2048, 340, '#cabfa8', 0.8), r = rng(120);
    const S2 = [['CAFFÈ AURORA', '#5a1f1c', '#f3e6cf'], ['LIBRERIA', '#1f3a2e', '#e9dfc4'], ['FARMACIA', '#f0f1ee', '#1c7a46'], ['P', '#1d55a8', '#fff'], ['ATELIER NOVE', '#141518', '#e8e4da'], ['PANIFICIO', '#c99a4a', '#2b1a0c'], ['OTTICA', '#dfe3e6', '#1a2a3c'], ['BAR CENTRALE', '#22384f', '#f4f0e6']];
    S2.forEach(([n, bg, fg], i) => {
      const x = i * 256;
      p.r(x, 0, 18, 340, { c: '#bfb39b', z: 215 }); p.r(x + 238, 0, 18, 340, { c: '#bfb39b', z: 215 }); p.r(x, 0, 256, 12, { c: '#d8cdb6', z: 230 });
      if (n === 'P') {
        p.r(x + 26, 70, 204, 270, { c: '#070708', z: 10, rough: 0.9 });
        const g = p.g.createLinearGradient(0, 90, 0, 340); g.addColorStop(0, '#0a0a0b'); g.addColorStop(1, '#3a3732'); p.r(x + 34, 78, 188, 262, { c: g });
        for (let q = 0; q < 10; q++) p.r(x + 34, 78 + q * 9, 188, 2, { c: '#1f2022', z: 40 });
        p.r(x + 26, 62, 204, 14, { c: '#d9b01c', z: 220 }); for (let q = 0; q < 10; q++) p.r(x + 30 + q * 20, 62, 10, 14, { c: '#17171a' });
        p.r(x + 98, 14, 60, 46, { c: bg, z: 230, rough: 0.4, win: 1 }); p.g.fillStyle = '#fff'; p.g.font = '700 42px Arial'; p.g.textAlign = 'center'; p.g.fillText('P', x + 128, 53);
        return;
      }
      p.r(x + 22, 22, 212, 46, { c: bg, z: 235, rough: 0.5 });
      p.g.fillStyle = fg; p.g.textAlign = 'center'; p.g.textBaseline = 'middle'; p.g.font = `600 ${n.length > 9 ? 23 : 29}px "Archivo Variable", Arial`; p.g.fillText(n, x + 128, 46);
      p.r(x + 24, 72, 208, 268, { c: '#1c1b1a', z: 60, rough: 0.5 });
      for (const [a, w] of [[28, 132], [164, 64]]) {
        p.glass(x + a, 76, w, a > 100 ? 258 : 214, 1.5, 40);
        const g = p.g.createLinearGradient(0, 90, 0, 320); g.addColorStop(0, 'rgba(150,120,80,.25)'); g.addColorStop(1, 'rgba(90,70,45,.35)'); p.g.fillStyle = g; p.g.fillRect(x + a, 76, w, 214);
      }
      for (let q = 0; q < 14; q++) { p.g.fillStyle = `hsl(${r() * 360},${20 + r() * 30}%,${25 + r() * 35}%)`; const h = 16 + r() * 46; p.g.fillRect(x + 32 + r() * 112, 286 - h - (r() < 0.4 ? 70 : 0), 8 + r() * 16, h); }
      p.r(x + 28, 214, 132, 4, { c: '#5b4a36' }); p.r(x + 24, 290, 138, 50, { c: bg, z: 170, rough: 0.6 });
      p.r(x + 216, 190, 5, 44, { c: '#c9ccd0', z: 220, rough: 0.2, metal: 1 }); p.shade(x + 24, 70, 208, 40, 0.6);
    });
    p.weather(120, 8);
    F.shops = p.done(2);
  }
  { // office / tower lobbies
    const p = new Painter(1024, 512, '#8f8a82', 0.4), r = rng(121);
    for (let i = 0; i < 4; i++) { const x = i * 256; p.glass(x + 26, 40, 230, 472, 1.4, 40); p.r(x, 0, 28, 512, { c: '#9b958b', z: 230, rough: 0.35 }); p.r(x + 140, 40, 4, 472, { c: '#6d7276', z: 190, rough: 0.3, metal: 0.9 }); p.r(x + 28, 190, 228, 4, { c: '#6d7276', z: 190, rough: 0.3, metal: 0.9 }); const g = p.g.createLinearGradient(0, 200, 0, 512); g.addColorStop(0, 'rgba(120,110,90,0)'); g.addColorStop(1, 'rgba(150,130,100,.35)'); p.g.fillStyle = g; p.g.fillRect(x + 28, 200, 228, 312); }
    p.r(0, 0, 1024, 40, { c: '#a49e94', z: 225, rough: 0.4 }); void r;
    p.weather(121, 5);
    F.lobby = p.done(2);
  }
  return F;
}

export function paintTexture() { // worn thermoplastic road paint
  const n = tileFbm(91, 16, 5), n2 = tileNoise(92, 200);
  const [c] = pixels(512, 512, (u, v) => { const w = n(u, v) * 0.6 + n2(u, v) * 0.4, k = 205 + (n2(u, v) - 0.5) * 40; return [k, k, k * 0.97, clamp((w - 0.30) * 7) * 235]; });
  return tex(c, { srgb: true });
}

export function leafTexture(seed = 1, hue = [70, 98, 34]) {
  const [c, g] = canvas(512, 512), r = rng(seed);
  for (let i = 0; i < 640; i++) {
    const a = r() * 6.283, d = Math.sqrt(r()) * 205, x = 256 + Math.cos(a) * d, y = 256 + Math.sin(a) * d, s = 13 + r() * 13, k = 0.62 + r() * 0.75;
    g.save(); g.translate(x, y); g.rotate(r() * 6.283);
    g.fillStyle = `rgb(${hue[0] * k | 0},${hue[1] * k | 0},${hue[2] * k | 0})`;
    g.beginPath(); g.moveTo(0, -s); g.quadraticCurveTo(s * 0.85, -s * 0.2, 0, s); g.quadraticCurveTo(-s * 0.85, -s * 0.2, 0, -s); g.fill();
    g.strokeStyle = `rgba(20,30,8,.35)`; g.lineWidth = 1; g.beginPath(); g.moveTo(0, -s); g.lineTo(0, s); g.stroke();
    g.restore();
  }
  const t = tex(c, { srgb: true, repeat: false });
  return t;
}

export function railTexture() {
  const [c, g] = canvas(256, 128);
  g.strokeStyle = g.fillStyle = '#141518'; g.fillRect(0, 2, 256, 9); g.fillRect(0, 112, 256, 9);
  for (let x = 4; x < 256; x += 16) g.fillRect(x, 6, 4, 112);
  g.lineWidth = 3; for (let x = 0; x < 256; x += 64) { g.beginPath(); g.arc(x + 32, 64, 16, 0, 7); g.stroke(); }
  return tex(c, { srgb: true });
}

export const SIGNS = ['50', 'yield', 'stop', 'noentry', 'parking', 'cross', 'round', '30'];
export function signTexture() {
  const [c, g] = canvas(1024, 512);
  const at = (i, f) => { g.save(); g.translate((i % 4) * 256 + 128, (i >> 2) * 256 + 128); f(); g.restore(); };
  const disc = (r, col) => { g.fillStyle = col; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); };
  const txt = (s, px, col, y = 6) => { g.fillStyle = col; g.font = `700 ${px}px "Archivo Variable", Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, 0, y); };
  const lim = (n) => () => { disc(120, '#b8141b'); disc(92, '#f4f4f2'); txt(n, 112, '#121214'); };
  at(0, lim('50')); at(7, lim('30'));
  at(1, () => { for (const [s, col] of [[1, '#b8141b'], [0.62, '#f4f4f2']]) { g.fillStyle = col; g.beginPath(); g.moveTo(-122 * s, -84 * s - 8); g.lineTo(122 * s, -84 * s - 8); g.lineTo(0, 118 * s - 8); g.fill(); } });
  at(2, () => { g.fillStyle = '#b8141b'; g.beginPath(); for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + i * Math.PI / 4; g.lineTo(Math.cos(a) * 124, Math.sin(a) * 124); } g.fill(); txt('STOP', 74, '#fff'); });
  at(3, () => { disc(120, '#b8141b'); g.fillStyle = '#fff'; g.fillRect(-82, -20, 164, 40); });
  at(4, () => { g.fillStyle = '#1d55a8'; g.beginPath(); g.roundRect(-116, -116, 232, 232, 18); g.fill(); txt('P', 170, '#fff', 12); });
  at(5, () => { g.fillStyle = '#1d55a8'; g.beginPath(); g.roundRect(-116, -116, 232, 232, 18); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -96); g.lineTo(98, 84); g.lineTo(-98, 84); g.fill(); g.fillStyle = '#111'; g.beginPath(); g.arc(4, -36, 13, 0, 7); g.fill(); g.lineWidth = 13; g.lineCap = 'round'; g.strokeStyle = '#111'; g.beginPath(); g.moveTo(2, -16); g.lineTo(-4, 24); g.lineTo(-26, 66); g.moveTo(-4, 24); g.lineTo(22, 66); g.moveTo(-26, 8); g.lineTo(2, -10); g.lineTo(28, 8); g.stroke(); });
  at(6, () => { disc(120, '#1d55a8'); g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineWidth = 17; for (let i = 0; i < 3; i++) { g.save(); g.rotate(i * 2.0944); g.beginPath(); g.arc(0, 0, 62, 0.35, 1.75); g.stroke(); g.beginPath(); g.moveTo(74, 6); g.lineTo(34, 22); g.lineTo(66, 46); g.fill(); g.restore(); } });
  return tex(c, { srgb: true, repeat: false });
}

export function panelTexture(lines) { // blue direction panel
  const [c, g] = canvas(512, 256, '#1b4a94');
  g.strokeStyle = '#fff'; g.lineWidth = 6; g.beginPath(); g.roundRect(9, 9, 494, 238, 16); g.stroke();
  g.fillStyle = '#fff'; g.font = '600 50px "Archivo Variable", Arial'; g.textBaseline = 'middle';
  lines.forEach(([a, t], i) => { const y = 76 + i * 104; g.fillText(t, 118, y); g.save(); g.translate(64, y); g.rotate(a); g.beginPath(); g.moveTo(0, -32); g.lineTo(24, -4); g.lineTo(8, -4); g.lineTo(8, 32); g.lineTo(-8, 32); g.lineTo(-8, -4); g.lineTo(-24, -4); g.fill(); g.restore(); });
  return tex(c, { srgb: true, repeat: false });
}
void THREE;
