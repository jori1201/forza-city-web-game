// Streets, kerbs, sidewalks, markings, river, bridges, the park underpass and
// the drivable underground car park.
import { X, Z, EXT, RIVER, BRIDGES, TUNNEL, GARAGE, ROUNDABOUTS, toWorld, groundY, roadY, heading } from './layout.js';
import { lerp } from '../core/util.js';

export const KERB = 0.12;
const W = (x, z, y) => { const [a, b] = toWorld(x, z); return [a, y, b]; };
export const gw = (x, z, dy = 0) => W(x, z, groundY(x, z) + dy);
const rw = (x, z, dy = 0) => W(x, z, roadY(x, z) + dy);
const range = (a, b, step) => { const n = Math.max(1, Math.ceil((b - a) / step)); return Array.from({ length: n + 1 }, (_, i) => lerp(a, b, i / n)); };

function lines(bounds, step) { // sorted unique coordinates, subdivided
  const s = [...new Set(bounds.map((v) => Math.round(v * 100) / 100))].sort((a, b) => a - b), o = [s[0]];
  for (let i = 1; i < s.length; i++) o.push(...range(s[i - 1], s[i], step).slice(1));
  return o;
}

// --- blocks -----------------------------------------------------------------
export function makeBlocks(net) {
  const blocks = [], seg = (a, i) => [a[i].p + a[i].hw, a[i + 1].p - a[i + 1].hw];
  const corner = (i, j) => { const n = net.node(i, j); return n ? (n.rb ? { c: n.rb.ch, flat: true } : { c: n.cr - 0.5 }) : { c: 0 }; };
  const add = (b) => { b.w = b.x1 - b.x0; b.d = b.z1 - b.z0; blocks.push(b); };
  for (let i = 0; i < X.length - 1; i++) for (let j = 0; j < Z.length - 1; j++) {
    let [x0, x1] = seg(X, i), [z0, z1] = seg(Z, j);
    if (j === 3) { // river: two quayside promenades
      add({ i, j, kind: 'quay', x0, x1, z0, z1: RIVER.z0, cs: [corner(i, 3), corner(i + 1, 3), { c: 0 }, { c: 0 }], walk: [5, 0, 0, 0] });
      add({ i, j, kind: 'quay', x0, x1, z0: RIVER.z1, z1, cs: [{ c: 0 }, { c: 0 }, corner(i + 1, 4), corner(i, 4)], walk: [0, 0, 5, 0] });
      continue;
    }
    if (i >= 2 && i <= 3 && j >= 6 && j <= 7) {
      if (j === 7) continue;
      z1 = seg(Z, 7)[1];
      add({ i, j, kind: 'park', x0, x1, z0, z1, cs: [corner(i, 6), corner(i + 1, 6), corner(i + 1, 8), corner(i, 8)], walk: [Z[6].walk, 3, 5, 3] });
      continue;
    }
    add({ i, j, kind: 'block', x0, x1, z0, z1, cs: [corner(i, j), corner(i + 1, j), corner(i + 1, j + 1), corner(i, j + 1)], walk: [Z[j].walk, X[i + 1].walk, Z[j + 1].walk, X[i].walk] });
  }
  const none = [{ c: 0 }, { c: 0 }, { c: 0 }, { c: 0 }], hx = 780 + 10.5, hz = 700 + 10.5;
  for (let j = 0; j < Z.length - 1; j++) {
    const spans = j === 3 ? [[Z[3].p, RIVER.z0], [RIVER.z1, Z[4].p]] : [[Z[j].p, Z[j + 1].p]];
    for (const [a, b] of spans) {
      add({ i: -1, j, kind: j === 3 ? 'quay' : 'belt', x0: -EXT, x1: -hx, z0: a, z1: b, cs: none, walk: [0, 5, 0, 0], face: 'E' });
      add({ i: 10, j, kind: j === 3 ? 'quay' : 'belt', x0: hx, x1: EXT, z0: a, z1: b, cs: none, walk: [0, 0, 0, 5], face: 'W' });
    }
  }
  for (let i = -1; i < X.length; i++) {
    const x0 = i < 0 ? -EXT : X[i].p, x1 = i === X.length - 1 ? EXT : X[i + 1].p;
    add({ i, j: -1, kind: 'belt', x0, x1, z0: -EXT + 70, z1: -hz, cs: none, walk: [0, 0, 5, 0], face: 'S' });
    add({ i, j: 10, kind: 'belt', x0, x1, z0: hz, z1: EXT - 70, cs: none, walk: [5, 0, 0, 0], face: 'N' });
  }
  return blocks;
}

// Outline (clockwise from NW in plan) with rounded or chamfered corners, offset inwards by per-side distances.
export function outline(b, off, extra = 0) {
  const [n, e, s, w] = off, x0 = b.x0 + w, x1 = b.x1 - e, z0 = b.z0 + n, z1 = b.z1 - s, pts = [];
  const C = [[x0, z0, 0, 1, 1, 0], [x1, z0, -1, 0, 0, 1], [x1, z1, 0, -1, -1, 0], [x0, z1, 1, 0, 0, -1]];
  C.forEach(([x, z, ax, az, bx, bz], i) => {
    const c = b.cs[i], r = c.c ? Math.max(0.01, c.flat ? c.c + extra : c.c + extra) : 0;
    if (!r) { pts.push([x, z]); return; }
    const n2 = c.flat ? 1 : 6;
    for (let k = 0; k <= n2; k++) {
      const t = k / n2;
      if (c.flat) pts.push([x + (ax * (1 - t) + bx * t) * r, z + (az * (1 - t) + bz * t) * r]);
      else { const a = t * Math.PI / 2, q = r * (1 - Math.sin(a)), p = r * (1 - Math.cos(a)); pts.push([x + ax * q + bx * p, z + az * q + bz * p]); }
    }
  });
  // Every offset of a block shares one subdivision so the rings stitch together.
  const len = (i) => { const p = pts[i], q = pts[(i + 1) % pts.length]; return Math.hypot(q[0] - p[0], q[1] - p[1]); };
  b.sub = b.sub || pts.map((_, i) => Math.max(1, Math.ceil(len(i) / 9)));
  const out = [];
  pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length], m = b.sub[i]; for (let k = 0; k < m; k++) out.push([lerp(p[0], q[0], k / m), lerp(p[1], q[1], k / m)]); });
  return out;
}
function clip(poly, conv) { // Sutherland-Hodgman against a clockwise (plan) convex polygon
  let out = poly;
  for (let i = 0; i < conv.length && out.length; i++) {
    const a = conv[i], b = conv[(i + 1) % conv.length], ex = b[0] - a[0], ez = b[1] - a[1];
    const side = (p) => ex * (p[1] - a[1]) - ez * (p[0] - a[0]);
    const inp = out; out = [];
    for (let k = 0; k < inp.length; k++) {
      const p = inp[k], q = inp[(k + 1) % inp.length], sp = side(p), sq = side(q);
      if (sp >= -1e-6) out.push(p);
      if ((sp > 0 && sq < 0) || (sp < 0 && sq > 0)) { const t = sp / (sp - sq); out.push([lerp(p[0], q[0], t), lerp(p[1], q[1], t)]); }
    }
  }
  return out;
}

export function buildSlab(m, b, inner, holes = []) {
  const o0 = outline(b, [0, 0, 0, 0]), o1 = outline(b, [0.28, 0.28, 0.28, 0.28].map((v, k) => (b.walk[k] || b.kind === 'park' ? v : 0)), -0.1), o2 = outline(b, b.walk, b.cs.some((c) => c.flat) ? 0.5 : -1);
  const n = o0.length, uv = (p) => [p[0] / 3.2, p[2] / 3.2];
  const same = o1.length === n && o2.length === n;
  const A = o0, B = same ? o1 : o0, C = same ? o2 : o0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, a = A[i], a2 = A[j], c = B[i], c2 = B[j], d = C[i], d2 = C[j];
    const f = [gw(a2[0], a2[1], -0.05), gw(a[0], a[1], -0.05), gw(c[0] * 0.3 + a[0] * 0.7, c[1] * 0.3 + a[1] * 0.7, KERB), gw(c2[0] * 0.3 + a2[0] * 0.7, c2[1] * 0.3 + a2[1] * 0.7, KERB)];
    const L = Math.hypot(a[0] - a2[0], a[1] - a2[1]);
    m.poly('kerb', f, [[0, 0], [L / 2, 0], [L / 2, 0.1], [0, 0.1]], { phys: true, up: true });
    m.poly('kerb', [gw(...a, KERB), gw(...a2, KERB), gw(...c2, KERB), gw(...c, KERB)], null, { up: true, phys: true });
    const q = [gw(...c, KERB), gw(...c2, KERB), gw(...d2, KERB), gw(...d, KERB)];
    m.poly(b.kind === 'old' ? 'setts' : 'pave', q, q.map(uv), { up: true, phys: true });
  }
  if (!inner) return;
  const x0 = Math.min(...C.map((p) => p[0])), x1 = Math.max(...C.map((p) => p[0])), z0 = Math.min(...C.map((p) => p[1])), z1 = Math.max(...C.map((p) => p[1]));
  const xs = lines([x0, x1, ...holes.flatMap((h) => [h.x0, h.x1]).filter((v) => v > x0 && v < x1)], 10), zs = lines([z0, z1, ...holes.flatMap((h) => [h.z0, h.z1]).filter((v) => v > z0 && v < z1)], 10);
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < zs.length - 1; j++) {
    const cx = (xs[i] + xs[i + 1]) / 2, cz = (zs[j] + zs[j + 1]) / 2;
    if (holes.some((h) => cx > h.x0 && cx < h.x1 && cz > h.z0 && cz < h.z1)) continue;
    const c = clip([[xs[i], zs[j]], [xs[i + 1], zs[j]], [xs[i + 1], zs[j + 1]], [xs[i], zs[j + 1]]], C);
    const mat = typeof inner === 'function' ? inner(cx, cz) : inner, q = c.map((p) => gw(p[0], p[1], KERB - 0.004));
    if (q.length > 2) m.poly(mat, q, q.map(mat === 'grass' ? (p) => [p[0] / 5, p[2] / 5] : uv), { up: true, phys: true });
  }
}

// --- carriageway --------------------------------------------------------------
export function buildRoads(m) {
  const T = TUNNEL, R = 13;
  const bx = [-790.5, 790.5], bz = [-710.5, 710.5, RIVER.z0, RIVER.z1, T.z0, T.z1, T.roof0, T.roof1, T.z0 + T.ramp * 0.2, T.z1 - T.ramp * 0.2];
  for (const l of X) bx.push(l.p - l.hw, l.p + l.hw, l.p - l.hw - R, l.p + l.hw + R);
  for (const l of Z) bz.push(l.p - l.hw, l.p + l.hw, l.p - l.hw - R, l.p + l.hw + R);
  const xs = lines(bx.filter((v) => Math.abs(v) <= 790.5), 9), zs = lines(bz.filter((v) => Math.abs(v) <= 710.5), 9);
  const near = (arr, v, r) => arr.some((l) => Math.abs(v - l.p) < l.hw + r);
  const big = Object.entries(ROUNDABOUTS).map(([k, r]) => { const [i, j] = k.split(',').map(Number); return [X[i].p, Z[j].p, r.r + 4]; });
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < zs.length - 1; j++) {
    const cx = (xs[i] + xs[i + 1]) / 2, cz = (zs[j] + zs[j + 1]) / 2;
    let mat = 'asphalt';
    if (cz > RIVER.z0 && cz < RIVER.z1) { if (!BRIDGES.some((k) => Math.abs(cx - X[k].p) < X[k].hw)) continue; }
    else if (cx > -494 && cx < -211 && cz > 146 && cz < 389 && !near([X[2], X[4]], cx, 0.1)) {
      const inT = Math.abs(cx - T.x) < T.hw;
      if (!inT && Math.min(cx + 494.3, -210.5 - cx, cz - 145.7, 389.5 - cz) > R - 0.1 && Math.abs(cx - T.x) > T.hw + (cz < T.z0 || cz > T.z1 ? 0 : 0)) continue;
      if (!inT && cz > T.z0 && cz < T.z1 && Math.abs(cx - T.x) < 20) continue;
      if (inT && cz > T.roof0 && cz < T.roof1) mat = 'tunnelRoad';
    } else if (!near(X, cx, R - 0.1) && !near(Z, cz, R - 0.1) && !big.some((b) => Math.hypot(cx - b[0], cz - b[1]) < b[2])) continue;
    const c = [[xs[i], zs[j]], [xs[i + 1], zs[j]], [xs[i + 1], zs[j + 1]], [xs[i], zs[j + 1]]];
    const q = c.map((p) => { // keep the sheet flat beyond the tunnel's edges
      const [a, b] = toWorld(p[0], p[1]);
      return [a, mat === 'tunnelRoad' || Math.abs(cx - T.x) < T.hw ? roadY(p[0], p[1]) : cz > RIVER.z0 && cz < RIVER.z1 ? roadY(p[0], p[1]) : groundY(p[0], p[1]), b];
    });
    m.poly(mat, q, q.map((p) => [p[0] / 5, p[2] / 5]), { up: true, phys: true });
  }
}

// --- markings -------------------------------------------------------------------
export function buildMarkings(m, net) {
  const H = 0.014;
  // Strip in edge-local coordinates: s along the edge, o across it.
  const strip = (e, s0, s1, o0, o1, mat = 'paint', col) => {
    for (const [a, b] of range(Math.min(s0, s1), Math.max(s0, s1), 6).map((v, i, A) => [v, A[i + 1]]).slice(0, -1)) {
      const P = (s, o) => (e.ax ? rw(s, e.z + o, H) : rw(e.x + o, s, H));
      const q = [P(a, o0), P(b, o0), P(b, o1), P(a, o1)];
      m.poly(mat, q, q.map((p) => [p[0] / 2.5, p[2] / 2.5]), { up: true, col });
    }
  };
  const dashed = (e, s0, s1, o, w, on, off) => { for (let s = s0; s < s1 - on; s += on + off) strip(e, s, s + on, o - w / 2, o + w / 2); };
  const arrow = (e, s, o, dir, kinds) => {
    // Glyph drawn in local metres: +f = travel direction, +r = driver's right.
    const P = (f, r) => { const S = s + dir * f, O = e.ax ? o + dir * r : o - dir * r; return e.ax ? rw(S, e.z + O, H) : rw(e.x + O, S, H); };
    const put = (pts) => { const q = pts.map(([f, r]) => P(f, r)); m.poly('paint', q, q.map((p) => [p[0] / 2.5, p[2] / 2.5]), { up: true }); };
    put([[-2.2, -0.09], [-2.2, 0.09], [0.6, 0.09], [0.6, -0.09]]);
    if (kinds.includes('S')) { put([[0.6, -0.09], [0.6, 0.09], [1.6, 0.09], [1.6, -0.09]]); put([[1.5, -0.42], [1.5, 0.42], [3, 0]]); }
    for (const [k, g] of [['L', -1], ['R', 1]]) if (kinds.includes(k)) { put([[0.1, 0], [0.35, 0], [1.05, 0.62 * g], [0.82, 0.72 * g]]); put([[1.35, 0.35 * g], [0.45, 1.05 * g], [1.5, 1.3 * g]]); }
  };
  for (const e of net.edges) {
    const T = e.T, hw = T.hw, a = e.s0, b = e.s1, A = T.t === 'A';
    // Darkened wheel tracks.
    for (const L of [...e.fwd, ...e.rev]) { const o = e.ax ? L.d[0] * T.lanes[L.k] : -L.d[1] * T.lanes[L.k]; for (const k of [-0.78, 0.78]) strip(e, a - 2, b + 2, o + k - 0.28, o + k + 0.28, 'wear'); }
    if (A) {
      for (const s of [1, -1]) { dashed(e, a + 6, b - 6, s * 4.9, 0.13, 3, 5); strip(e, a + 5, b - 5, s * 8.5 - 0.07, s * 8.5 + 0.07); strip(e, a + 4.6, a + 8, s * 1.45 - 0.07, s * 1.45 + 0.07); }
      if (e.bridge) for (const s of [-0.15, 0.15]) strip(e, a + 5, b - 5, s - 0.06, s + 0.06);
    } else if (T.t === 'S') {
      if (e.tunnel) for (const s of [-0.15, 0.15]) strip(e, a + 5, b - 5, s - 0.06, s + 0.06); else dashed(e, a + 6, b - 6, 0, 0.12, 2, 3);
      strip(e, a + 4.4, a + 12, -0.06, 0.06); strip(e, b - 12, b - 4.4, -0.06, 0.06);
      for (const s of [1, -1]) { strip(e, a + 7, b - 7, s * 3.45 - 0.05, s * 3.45 + 0.05); if (!e.bridge && !e.tunnel) for (let q = a + 7; q < b - 7; q += 6.2) strip(e, q - 0.05, q + 0.05, Math.min(s * 3.45, s * 5.6), Math.max(s * 3.45, s * 5.6)); }
    } else dashed(e, a + 6, b - 6, 0, 0.1, 1.5, 3.5);
    // Crossings, stop / yield lines and lane arrows at both ends.
    for (const [node, s, dir] of [[e.b, b, 1], [e.a, a, -1]]) {
      for (let o = -hw + 0.35; o < hw - 0.3; o += 1.0) if (!(A && Math.abs(o + 0.25) < 0)) strip(e, s - dir * 0.5, s - dir * 3.6, o, o + 0.5);
      const Ls = dir > 0 ? e.fwd : e.rev;
      const sgn = e.ax ? dir : -dir, i0 = A ? 1.4 : 0.1, i1 = A ? 8.5 : T.t === 'S' ? 3.45 : 3.2;
      const lo = Math.min(sgn * i0, sgn * i1), hi = Math.max(sgn * i0, sgn * i1), sl = s - dir * 4.45;
      if (node.kind === 'round') for (let o = lo; o < hi - 0.3; o += 0.8) strip(e, sl - 0.2, sl + 0.2, o, o + 0.45);
      else if (node.kind !== 'bend') strip(e, sl - 0.18, sl + 0.18, lo, hi);
      if (T.t !== 'N' && node.kind === 'signal') for (const L of Ls) arrow(e, s - dir * 13, sgn * T.lanes[L.k], dir, [...new Set(L.next.map((c) => c.turn))].join(''));
    }
  }
}

// --- medians and roundabout islands ------------------------------------------------
export function buildIslands(m, net, spots) {
  for (const e of net.edges) {
    if (e.T.t !== 'A' || e.bridge) continue;
    const s = range(e.s0 + 8, e.s1 - 8, 8), w = 1.05, P = (a, o, h) => (e.ax ? gw(a, e.z + o, h) : gw(e.x + o, a, h));
    for (let i = 0; i < s.length - 1; i++) {
      for (const g of [1, -1]) {
        m.poly('kerb', [P(s[i], g * w, -0.03), P(s[i + 1], g * w, -0.03), P(s[i + 1], g * (w - 0.08), KERB + 0.03), P(s[i], g * (w - 0.08), KERB + 0.03)], null, { up: true, phys: true });
        m.poly('kerb', [P(s[i], g * (w - 0.08), KERB + 0.03), P(s[i + 1], g * (w - 0.08), KERB + 0.03), P(s[i + 1], g * (w - 0.3), KERB + 0.03), P(s[i], g * (w - 0.3), KERB + 0.03)], null, { up: true, phys: true });
      }
      const q = [P(s[i], -w + 0.3, KERB + 0.02), P(s[i + 1], -w + 0.3, KERB + 0.02), P(s[i + 1], w - 0.3, KERB + 0.02), P(s[i], w - 0.3, KERB + 0.02)];
      m.poly('grass', q, q.map((p) => [p[0] / 5, p[2] / 5]), { up: true, phys: true });
    }
    for (const [k, d] of [[0, -1], [s.length - 1, 1]]) m.poly('kerb', [P(s[k], -w, -0.03), P(s[k], w, -0.03), P(s[k] + d * -0.1, w - 0.1, KERB + 0.03), P(s[k] + d * -0.1, -w + 0.1, KERB + 0.03)], null, { up: true, phys: true });
    for (let a = e.s0 + 16; a < e.s1 - 14; a += 15) spots.median.push(e.ax ? [a, e.z] : [e.x, a]);
  }
  for (const n of net.nodes) if (n.rb) {
    const r = n.rb.island, N = 36, P = (a, q, h) => gw(n.x + Math.cos(a) * q, n.z + Math.sin(a) * q, h);
    for (let i = 0; i < N; i++) {
      const a = i / N * 6.28318, b = (i + 1) / N * 6.28318;
      const ring = (r0, h0, r1, h1, mat) => { const q = [P(a, r0, h0), P(b, r0, h0), P(b, r1, h1), P(a, r1, h1)]; m.poly(mat, q, q.map((p) => [p[0] / 3.2, p[2] / 3.2]), { up: true, phys: true }); };
      ring(r, -0.04, r - 0.1, 0.16, 'kerb'); ring(r - 0.1, 0.16, r - 0.45, 0.16, 'kerb'); ring(r - 0.45, 0.15, r - 2.4, 0.2, 'setts'); ring(r - 2.4, 0.2, 0.01, 0.85, 'grass');
    }
  }
}

// --- river, bridges -------------------------------------------------------------------
export function buildRiver(m, C) {
  const xs = range(-EXT - 500, EXT + 500, 14), wy = RIVER.y;
  for (let i = 0; i < xs.length - 1; i++) {
    const a = xs[i], b = xs[i + 1], q = [W(a, RIVER.z0 - 1, wy), W(b, RIVER.z0 - 1, wy), W(b, RIVER.z1 + 1, wy), W(a, RIVER.z1 + 1, wy)];
    m.poly('water', q, q.map((p) => [p[0] / 22, p[2] / 22]), { up: true });
    for (const [z, f] of [[RIVER.z0, 1], [RIVER.z1, -1]]) {
      const t = [W(a, z, wy - 1), W(b, z, wy - 1), W(b, z, groundY(b, z) + KERB), W(a, z, groundY(a, z) + KERB)];
      const u = [[a / 4, 0], [b / 4, 0], [b / 4, 1.6], [a / 4, 1.6]];
      m.poly('concrete', f > 0 ? t : t.slice().reverse(), f > 0 ? u : u.slice().reverse());
      const onBridge = BRIDGES.some((k) => { const c = (a + b) / 2; return Math.abs(c - X[k].p) < X[k].hw + 4.5 + (b - a) / 2 - 1; });
      if (Math.abs(a) < EXT && !onBridge) C.rail(a, z - f * 0.35, b, z - f * 0.35, groundY, KERB);
    }
  }
  for (const k of BRIDGES) {
    const x = X[k].p, hw = X[k].hw, ow = hw + 4.5, zs = range(RIVER.z0, RIVER.z1, 6), big = k === 5;
    for (let i = 0; i < zs.length - 1; i++) {
      const a = zs[i], b = zs[i + 1], P = (o, z, h) => W(x + o, z, roadY(x, z) + h);
      for (const s of [1, -1]) {
        const uv = (q) => q.map((p) => [p[0] / 3.2, p[2] / 3.2]);
        let q = [P(s * hw, a, -0.05), P(s * hw, b, -0.05), P(s * (hw + 0.08), b, KERB), P(s * (hw + 0.08), a, KERB)]; m.poly('kerb', q, null, { up: true, phys: true });
        q = [P(s * (hw + 0.08), a, KERB), P(s * (hw + 0.08), b, KERB), P(s * ow, b, KERB), P(s * ow, a, KERB)]; m.poly('pave', q, uv(q), { up: true, phys: true });
        // Arched stone or steel flank.
        const arch = (z) => { const t = (z - RIVER.z0) / (RIVER.z1 - RIVER.z0), n = big ? 1 : 3, f = (t * n) % 1; return big ? 1.1 : 0.9 + 3.6 * (1 - Math.sqrt(Math.max(0, 1 - (2 * f - 1) ** 2))); };
        const e0 = P(s * ow, a, KERB), e1 = P(s * ow, b, KERB), f0 = P(s * ow, a, -arch(a + 0.01)), f1 = P(s * ow, b, -arch(b - 0.01));
        const t = s > 0 ? [f1, f0, e0, e1] : [f0, f1, e1, e0], L = (b - a) / 4;
        m.poly(big ? 'steelW' : 'concrete', t, [[0, 0], [L, 0], [L, 0.6], [0, 0.6]]);
        C.rail(x + s * (ow - 0.25), a, x + s * (ow - 0.25), b, (_, z) => roadY(x, z), KERB);
      }
      m.poly('concrete', [P(-ow, a, -1.05), P(ow, a, -1.05), P(ow, b, -1.05), P(-ow, b, -1.05)], [[0, 0], [6, 0], [6, 1.5], [0, 1.5]]);
    }
    const L = RIVER.z1 - RIVER.z0;
    for (const t of big ? [0.03, 0.97] : [1 / 3, 2 / 3]) { const z = RIVER.z0 + L * t, [wx, wz] = toWorld(x, z); m.box('concrete', wx, RIVER.y - 1, wz, ow * 2 - 0.6, 5.4 - (big ? 0.6 : 0), 2.4, heading(x, z, 0, 1)); }
    if (big) { // steel tied arches over the grand bridge
      for (const s of [1, -1]) {
        const N = 24, o = x + s * (hw + 0.75), y = (t) => 17 * 4 * t * (1 - t);
        for (let i = 0; i < N; i++) {
          const t0 = i / N, t1 = (i + 1) / N, z0 = lerp(RIVER.z0, RIVER.z1, t0), z1 = lerp(RIVER.z0, RIVER.z1, t1), g = roadY(x, z0);
          const A = (z, t, dx, dy) => W(o + dx, z, roadY(x, z) + y(t) + dy), w = 0.42, h = 0.62;
          const v = [[-w, -h], [w, -h], [w, h], [-w, h]], p = v.map((c) => A(z0, t0, ...c)), q = v.map((c) => A(z1, t1, ...c));
          for (let j = 0; j < 4; j++) { const n = (j + 1) % 4; m.poly('steelW', [p[n], p[j], q[j], q[n]], [[0, 0], [1, 0], [1, 1], [0, 1]]); }
          if (i > 0 && i % 2 === 0) { const [a, b] = toWorld(o, z0); m.box('steelW', a, g, b, 0.11, y(t0), 0.11); C.solid(a, g + 1, b, 0.3, 1.2, 0.3, 0); }
          if (i > 5 && i < 19 && i % 3 === 0 && s > 0) { const [a, b] = toWorld(x, z0); m.box('steelW', a, g + y(t0), b, (hw + 0.75) * 2, 0.4, 0.4, heading(x, z0, 0, 1), { bottom: true }); }
        }
      }
    }
  }
}

// --- park underpass -----------------------------------------------------------------------
export function buildTunnel(m, C, lights) {
  const T = TUNNEL, zs = [...new Set([...range(T.z0, T.roof0, 6), ...range(T.roof0, T.roof1, 8), ...range(T.roof1, T.z1, 6)])];
  for (let i = 0; i < zs.length - 1; i++) {
    const a = zs[i], b = zs[i + 1], cov = a >= T.roof0 - 0.1 && b <= T.roof1 + 0.1;
    for (const s of [1, -1]) {
      const x = T.x + s * T.hw, top = (z) => (cov ? groundY(x, z) - 0.75 : groundY(x, z) + KERB);
      const q = [W(x, a, roadY(x, a) - 0.1), W(x, b, roadY(x, b) - 0.1), W(x, b, top(b)), W(x, a, top(a))], u = [[a / 4, 0], [b / 4, 0], [b / 4, (top(b) - roadY(x, b)) / 4], [a / 4, (top(a) - roadY(x, a)) / 4]];
      m.poly(cov ? 'tunnelWall' : 'concrete', s > 0 ? q : q.slice().reverse(), s > 0 ? u : u.slice().reverse());
      // Low safety kerb and wall collider.
      const [w0, w1] = [toWorld(x + s * 0.25, a), toWorld(x + s * 0.25, b)];
      C.wall(w0, w1, Math.min(roadY(x, a), roadY(x, b)) - 1, groundY(x, a) + 0.1, 0.25);
      if (!cov) C.rail(x + s * 0.3, a, x + s * 0.3, b, groundY, KERB);
      if (cov) { const e = T.x + s * 5.45, p = (o, z, h) => W(e + o, z, roadY(e, z) + h); m.poly('ledWarm', s > 0 ? [p(0, a, 3.2), p(0, b, 3.2), p(0, b, 3.42), p(0, a, 3.42)] : [p(0, b, 3.2), p(0, a, 3.2), p(0, a, 3.42), p(0, b, 3.42)]); }
    }
    if (cov) {
      const P = (x, z, h) => W(x, z, groundY(x, z) + h), l = T.x - T.hw, r = T.x + T.hw;
      m.poly('tunnelWall', [P(l, a, -0.75), P(r, a, -0.75), P(r, b, -0.75), P(l, b, -0.75)], [[0, a / 4], [3, a / 4], [3, b / 4], [0, b / 4]]);
      const q = [P(l, a, KERB), P(r, a, KERB), P(r, b, KERB), P(l, b, KERB)];
      m.poly('grass', q, q.map((p) => [p[0] / 5, p[2] / 5]), { up: true, phys: true });
    }
  }
  for (const [z, f] of [[T.roof0, -1], [T.roof1, 1]]) {
    const l = T.x - T.hw, r = T.x + T.hw, P = (x, h) => W(x, z, groundY(x, z) + h), q = [P(l, -0.76), P(r, -0.76), P(r, 0.75), P(l, 0.75)];
    m.poly('concrete', f > 0 ? q : q.slice().reverse(), f > 0 ? [[0, 0], [3, 0], [3, 0.4], [0, 0.4]] : [[0, 0.4], [3, 0.4], [3, 0], [0, 0]]);
    const [cx, cz] = toWorld(T.x, z - f * 0.15); m.box('concrete', cx, groundY(T.x, z) + KERB, cz, T.hw * 2, 0.64, 0.3, heading(T.x, z, 0, 1));
  }
  void lights;
}

// --- drivable underground car park -----------------------------------------------------------
export function buildGarage(m, C, spots) {
  const G = GARAGE, H = G.hall, x0 = G.x0, x1 = G.x1, dep = (z) => G.depth * Math.min(1, Math.max(0, (z - G.rampZ0) / (G.rampZ1 - G.rampZ0)));
  const fl = (x, z) => groundY(x, z) + KERB - dep(z), cov0 = 66, ceil = -0.75;
  const zs = range(G.rampZ0, G.rampZ1, 6.5);
  for (let i = 0; i < zs.length - 1; i++) {
    const a = zs[i], b = zs[i + 1], P = (x, z, y) => W(x, z, y), cov = a >= cov0 - 0.1;
    const q = [P(x0, a, fl(x0, a)), P(x1, a, fl(x1, a)), P(x1, b, fl(x1, b)), P(x0, b, fl(x0, b))];
    m.poly('garageFloor', q, q.map((p) => [p[0] / 4, p[2] / 4]), { up: true, phys: true });
    for (const s of [1, -1]) {
      const x = s > 0 ? x1 : x0, t = (z) => groundY(x, z) + (cov ? ceil : KERB), w = [P(x, a, fl(x, a) - 0.1), P(x, b, fl(x, b) - 0.1), P(x, b, t(b)), P(x, a, t(a))], u = [[a / 4, 0], [b / 4, 0], [b / 4, 0.8], [a / 4, 0.8]];
      m.poly('concrete', s > 0 ? w : w.slice().reverse(), s > 0 ? u : u.slice().reverse());
      C.wall(toWorld(x + s * 0.2, a), toWorld(x + s * 0.2, b), fl(x, b) - 0.5, groundY(x, a) + 0.1, 0.2);
      if (!cov) C.rail(x + s * 0.25, a, x + s * 0.25, b, groundY, KERB);
    }
    if (cov) { const q2 = [x0, x1, x1, x0].map((x, k) => P(x, k < 2 ? a : b, groundY(x, k < 2 ? a : b) + ceil)); m.poly('concrete', q2); }
  }
  C.rail(x0 - 0.3, cov0, x1 + 0.3, cov0, groundY, KERB);
  { const P = (x, h) => W(x, cov0, groundY(x, cov0) + h); m.poly('concrete', [P(x1, -0.76), P(x0, -0.76), P(x0, KERB), P(x1, KERB)]); }
  const xs = range(H.x0, H.x1, 9.2), hz = range(H.z0, H.z1, 9.5);
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < hz.length - 1; j++) {
    const c = [[xs[i], hz[j]], [xs[i + 1], hz[j]], [xs[i + 1], hz[j + 1]], [xs[i], hz[j + 1]]];
    const f = c.map(([x, z]) => W(x, z, groundY(x, z) + KERB - G.depth)), t = c.map(([x, z]) => W(x, z, groundY(x, z) + ceil));
    m.poly('garageFloor', f, f.map((p) => [p[0] / 4, p[2] / 4]), { up: true, phys: true });
    m.poly('concrete', t, t.map((p) => [p[0] / 4, p[2] / 4]));
    if (i && j) { const [wx, wz] = toWorld(xs[i], hz[j]), y = groundY(xs[i], hz[j]) + KERB - G.depth; m.box('concrete', wx, y, wz, 0.55, G.depth - 0.8, 0.55); m.box('stripe', wx, y, wz, 0.58, 1.1, 0.58, 0, { uv: 0.9 }); C.solid(wx, y + 1.5, wz, 0.28, 1.6, 0.28, 0); }
    const [lx, lz] = toWorld((xs[i] + xs[i + 1]) / 2, (hz[j] + hz[j + 1]) / 2); m.box('ledCool', lx, groundY(xs[i], hz[j]) + ceil - 0.16, lz, 3.4, 0.08, 0.16, 0, { bottom: true });
  }
  const wall = (ax, az, bx, bz) => {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 9);
    for (let i = 0; i < n; i++) {
      const a = [lerp(ax, bx, i / n), lerp(az, bz, i / n)], b = [lerp(ax, bx, (i + 1) / n), lerp(az, bz, (i + 1) / n)], y = (p, h) => W(p[0], p[1], groundY(p[0], p[1]) + h);
      m.poly('concrete', [y(a, KERB - G.depth), y(b, KERB - G.depth), y(b, ceil), y(a, ceil)], [[0, 0], [2.3, 0], [2.3, 1], [0, 1]]);
      C.wall(toWorld(...a), toWorld(...b), groundY(...a) - G.depth - 0.5, groundY(...a) - 0.8, 0.12);
    }
  };
  wall(H.x0, H.z1, H.x0, H.z0); wall(H.x1, H.z0, H.x1, H.z1); wall(H.x1, H.z1, H.x0, H.z1); wall(x1, H.z0, H.x1, H.z0);
  // Bays along the north and south walls.
  const line = (ax, az, bx, bz) => { const w = 0.06, dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz), px = -dz / L * w, pz = dx / L * w, y = (x, z) => W(x, z, groundY(x, z) + KERB - G.depth + 0.012), q = [y(ax + px, az + pz), y(bx + px, bz + pz), y(bx - px, bz - pz), y(ax - px, az - pz)]; m.poly('paint', q, q.map((p) => [p[0] / 2.5, p[2] / 2.5]), { up: true }); };
  for (let x = H.x0 + 3; x < H.x1 - 2; x += 2.9) { line(x, H.z1 - 5.4, x, H.z1 - 0.3); if (x > x1 + 2) line(x, H.z0 + 0.3, x, H.z0 + 5.4); if (x < H.x1 - 5) { spots.garage.push([x + 1.45, H.z1 - 2.9, 0, 1]); if (x > x1 + 2) spots.garage.push([x + 1.45, H.z0 + 2.9, 0, -1]); } }
}
