// Building generator. Footprints are convex polygons in plan space with a role
// per edge: 'f' street front, 'b' rear, 'p' shared party wall.
import { toWorld, groundY } from './layout.js';
import { KERB } from './ground.js';
import { lerp } from '../core/util.js';

const BAY = { haus: 3.1, old: 3.0, brick: 3.4, modern: 3.4, ribbon: 3.6, glass: 3.2, fins: 3.6, mansard: 3.1 };
const FLOOR = { haus: 3.3, old: 3.05, brick: 3.2, modern: 3.1, ribbon: 3.7, glass: 3.9, fins: 3.8, mansard: 3.2 };
const PAL = {
  haus: ['#fff6e4', '#f6ecd8', '#efe2cb', '#fffaf0', '#e9dcc6', '#f3e4cf'],
  old: ['#f2c98a', '#e8a878', '#f0dcae', '#e7b7a0', '#f7ead0', '#d99a72', '#ecd08e', '#d8c7b4', '#efc0a4'],
  brick: ['#ffffff', '#ffe8d8', '#e8d0c4', '#fff4ec'], modern: ['#ffffff', '#f3efe6', '#e6e8ea', '#efe3d2', '#d9d5cd'],
  ribbon: ['#ffffff', '#e4e9ec', '#f2ead9', '#cfd6da'], glass: ['#ffffff', '#cfe0ea', '#e6f0ee', '#b9c9d6'], fins: ['#ffffff', '#f3e3cd', '#d8d2ca', '#c9b9a6'],
};
export const rgb = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255].map((v) => (v / 255) ** 2.2); };

export function insetPoly(poly, d) { // offset each edge inwards by d[i]
  const n = poly.length, L = [];
  let A = 0;
  for (let i = 0; i < n; i++) { const a = poly[i], b = poly[(i + 1) % n]; A += a[0] * b[1] - b[0] * a[1]; }
  const sg = A > 0 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l * sg, nz = (b[0] - a[0]) / l * sg, q = Array.isArray(d) ? d[i] : d;
    L.push([a[0] + nx * q, a[1] + nz * q, b[0] - a[0], b[1] - a[1]]);
  }
  return poly.map((p, i) => {
    const u = L[(i + n - 1) % n], v = L[i], det = u[2] * v[3] - u[3] * v[2];
    if (Math.abs(det) < 1e-6) return [v[0], v[1]];
    const t = ((v[0] - u[0]) * v[3] - (v[1] - u[1]) * v[2]) / det;
    return [u[0] + u[2] * t, u[1] + u[3] * t];
  });
}

export function makeBuilder(m, C, r) {
  const W = (p, y) => { const [a, b] = toWorld(p[0], p[1]); return [a, y, b]; };
  // Wall from plan point a to b, viewed from outside with a on the left.
  const wall = (mat, a, b, y0, y1, uv, o) => m.poly(mat, [W(a, y0), W(b, y0), W(b, y1), W(a, y1)], [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]], o);
  const orient = (poly, edges) => { // make order so that each edge runs left -> right seen from outside
    let A = 0;
    poly.forEach((a, i) => { const b = poly[(i + 1) % poly.length]; A += a[0] * b[1] - b[0] * a[1]; });
    if (A < 0) return [poly, edges];
    const n = poly.length, P = poly.slice().reverse();
    return [P, P.map((_, i) => edges[(2 * n - 2 - i) % n])];
  };
  const flat = (mat, poly, y, o, s = 4) => { const q = poly.map((p) => W(p, y)); m.poly(mat, q, q.map((p) => [p[0] / s, p[2] / s]), { up: true, ...o }); };
  const ledge = (poly, edges, y, h, d, mat, o) => {
    const off = insetPoly(poly, edges.map((e) => (e === 'f' ? -d : 0)));
    poly.forEach((a, i) => {
      if (edges[i] !== 'f') return;
      const j = (i + 1) % poly.length, b = poly[j], c = off[i], e = off[j], L = Math.hypot(b[0] - a[0], b[1] - a[1]) / 4;
      m.poly(mat, [W(c, y), W(e, y), W(e, y + h), W(c, y + h)], [[0, 0], [L, 0], [L, h / 4], [0, h / 4]], o);
      m.poly(mat, [W(c, y + h), W(e, y + h), W(b, y + h), W(a, y + h)], [[0, 0], [L, 0], [L, 0.1], [0, 0.1]], o);
      m.poly(mat, [W(a, y), W(b, y), W(e, y), W(c, y)], [[0, 0], [L, 0], [L, 0.1], [0, 0.1]], o);
      const pi = (i + poly.length - 1) % poly.length;
      if (edges[pi] !== 'f') m.poly(mat, [W(a, y), W(c, y), W(c, y + h), W(a, y + h)], [[0, 0], [0.1, 0], [0.1, 0.1], [0, 0.1]], o);
      if (edges[j] !== 'f') m.poly(mat, [W(e, y), W(b, y), W(b, y + h), W(e, y + h)], [[0, 0], [0.1, 0], [0.1, 0.1], [0, 0.1]], o);
    });
  };

  function building(poly0, edges0, o) {
    const [poly, edges] = orient(poly0, edges0), n = poly.length, seed = r() * 97 | 0;
    const gs = poly.map((p) => groundY(p[0], p[1])), g0 = Math.min(...gs) - 0.4, base = Math.max(...gs) + KERB + 0.02;
    const col = rgb(o.tint || r.pick(PAL[o.style])), op = { col, seed }, F = FLOOR[o.style], B = BAY[o.style];
    const gh = o.ground ? (o.ground === 'lobby' ? 5.2 : 4.2) : 0, yf = base + gh, top = yf + o.floors * F, vo = r.int(0, 3);
    for (let i = 0; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = edges[i];
      if (L < 0.3) continue;
      wall('concrete', a, b, g0, base, [0, 0, L / 4, (base - g0) / 4], { col: [0.55, 0.53, 0.5] });
      if (k === 'p') { wall('plain', a, b, base, top, [0, 0, L / 5, (top - base) / 5], op); continue; }
      if (gh) {
        if (k === 'f') { const c = Math.max(1, Math.round(L / (o.ground === 'lobby' ? 5 : 4.4))), u = r.int(0, 7), t = o.ground === 'lobby' ? 4 : 8; wall(o.ground, a, b, base, yf, [u / t, 0, (u + c) / t, 1], { col: [1, 1, 1], seed }); }
        else wall('plain', a, b, base, yf, [0, 0, L / 5, gh / 5], op);
      }
      const bays = Math.max(1, Math.round(L / B)), u = r.int(0, 3);
      wall(o.style, a, b, yf, top, [u / 4, vo / 4, (u + bays) / 4, (vo + o.floors) / 4], op);
      // Balconies.
      if (k === 'f' && L > 6) {
        const nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L, sx = -nx, sz = -nz; // outward normal in plan
        const bal = (t0, t1, y, d, solid) => {
          const p = [lerp(a[0], b[0], t0), lerp(a[1], b[1], t0)], q = [lerp(a[0], b[0], t1), lerp(a[1], b[1], t1)], P = [p[0] + sx * d, p[1] + sz * d], Q = [q[0] + sx * d, q[1] + sz * d], w = (t1 - t0) * L;
          const s = 0.16, mat = solid ? 'plain' : 'rail', h = solid ? 0.95 : 1.0, uv = [[0, 0], [w / 2, 0], [w / 2, 1], [0, 1]], e = [[0, 0], [d / 2, 0], [d / 2, 1], [0, 1]];
          m.poly('concrete', [W(P, y - s), W(Q, y - s), W(Q, y), W(P, y)], [[0, 0], [w / 4, 0], [w / 4, 0.04], [0, 0.04]], op);
          m.poly('concrete', [W(P, y), W(Q, y), W(q, y), W(p, y)], null, op); m.poly('concrete', [W(p, y - s), W(q, y - s), W(Q, y - s), W(P, y - s)], null, op);
          m.poly(mat, [W(P, y), W(Q, y), W(Q, y + h), W(P, y + h)], uv, op); m.poly(mat, [W(p, y), W(P, y), W(P, y + h), W(p, y + h)], e, op); m.poly(mat, [W(Q, y), W(q, y), W(q, y + h), W(Q, y + h)], e, op);
        };
        if (o.style === 'haus') { for (const f of [1, o.floors - 1]) if (f < o.floors && f > 0) bal(0.02, 0.98, yf + f * F + 0.1, 0.7, false); }
        else if (o.style === 'modern') { for (let q = 0; q < bays; q++) if ((q + u) % 2 === 0) for (let f = 0; f < o.floors; f++) bal((q + 0.04) / bays, (q + 0.80) / bays, yf + f * F + 0.28, 1.25, o.solid); }
        else if (o.style === 'old' && r.chance(0.6)) for (let q = 0; q < bays; q++) if (r.chance(0.4)) bal((q + 0.16) / bays, (q + 0.84) / bays, yf + r.int(0, o.floors - 1) * F + 0.42, 0.55, false);
      }
    }
    const trim = { col: col.map((c) => c * 0.96) };
    if (gh && o.style !== 'glass') ledge(poly, edges, yf - 0.05, 0.28, 0.24, 'plain', trim);
    let ry = top;
    const flatRoof = (P, y, park = 0.9) => {
      flat('roof', P, y);
      const I = insetPoly(P, 0.28);
      P.forEach((a, i) => { const j = (i + 1) % P.length; if (edges[i] === 'p') return; m.poly('plain', [W(a, y), W(P[j], y), W(P[j], y + park), W(a, y + park)], [[0, 0], [2, 0], [2, 0.2], [0, 0.2]], trim); m.poly('plain', [W(I[j], y), W(I[i], y), W(I[i], y + park), W(I[j], y + park)], [[0, 0], [2, 0], [2, 0.2], [0, 0.2]], trim); m.poly('plain', [W(a, y + park), W(P[j], y + park), W(I[j], y + park), W(I[i], y + park)], null, trim); });
    };
    const cx = poly.reduce((a, p) => a + p[0], 0) / n, cz = poly.reduce((a, p) => a + p[1], 0) / n;
    if (o.roof === 'mansard') {
      ledge(poly, edges, top - 0.1, 0.45, 0.5, 'plain', trim); ry = top + 0.35;
      const I = insetPoly(poly, edges.map((e) => (e === 'p' ? 0 : 1.15)));
      poly.forEach((a, i) => { const j = (i + 1) % n, b = poly[j], L = Math.hypot(b[0] - a[0], b[1] - a[1]), bays = Math.max(1, Math.round(L / 3.1)); m.poly(edges[i] === 'p' ? 'plain' : 'mansard', [W(a, ry), W(b, ry), W(I[j], ry + 3.3), W(I[i], ry + 3.3)], [[0, 0], [bays / 4, 0], [bays / 4, 0.25], [0, 0.25]], { col: [1, 1, 1], seed }); });
      flat('zinc', I, ry + 3.3); ry += 3.3;
    } else if (o.roof === 'tile') {
      ledge(poly, edges, top - 0.05, 0.22, 0.6, 'plain', trim); ry = top + 0.17;
      const E = insetPoly(poly, edges.map((e) => (e === 'f' ? -0.6 : 0))), hs = Math.min(...[0, 1].map((k) => Math.max(...poly.map((p) => p[k])) - Math.min(...poly.map((p) => p[k])))) / 2, d = hs * 0.94, I = insetPoly(poly, edges.map((e) => (e === 'p' ? 0 : d)));
      E.forEach((a, i) => { const j = (i + 1) % n, b = E[j], L = Math.hypot(b[0] - a[0], b[1] - a[1]); m.poly(edges[i] === 'p' ? 'plain' : 'tile', [W(a, ry), W(b, ry), W(I[j], ry + d * 0.5), W(I[i], ry + d * 0.5)], [[0, 0], [L / 4, 0], [L / 4, d / 4], [0, d / 4]], edges[i] === 'p' ? op : { col: [1, 1, 1].map((c) => c * (0.8 + (seed % 9) * 0.03)) }); });
      flat('tile', I, ry + d * 0.5); ry += d * 0.35;
    } else flatRoof(poly, top);
    if (o.roof !== 'none') { // roofscape
      const [wx, wz] = toWorld(cx, cz), yaw = r() * 0.3;
      if (o.roof === 'flat') for (let q = 0; q < 2 + (o.floors > 9 ? 3 : 0); q++) m.box(q ? 'metal' : 'plain', wx + r.range(-3.5, 3.5), top, wz + r.range(-3.5, 3.5), r.range(1.6, 4), r.range(1.2, 2.8), r.range(1.6, 3.5), yaw);
      else for (let q = 0; q < 2; q++) { const x = wx + r.range(-4, 4), z = wz + r.range(-3, 3); m.box(o.roof === 'tile' ? 'brickP' : 'plain', x, ry - 1.2, z, 0.7, 2.9, 1.5, yaw); for (const s of [-0.35, 0.35]) m.box('tile', x + Math.sin(yaw) * s, ry + 1.7, z + Math.cos(yaw) * s, 0.24, 0.45, 0.24, yaw); }
    }
    C.hull(poly.map((p) => toWorld(p[0], p[1])), g0, ry);
    return { base, top, ry, cx, cz };
  }

  // Slab-and-core tower with optional setbacks, twist or taper.
  function tower(cx, cz, w, d, floors, o) {
    const shape = (k, tw, ch) => { // rectangle or chamfered rectangle
      const X = w / 2 * k, Z = d / 2 * k, c = Math.min(X, Z) * ch, P = ch ? [[-X + c, -Z], [X - c, -Z], [X, -Z + c], [X, Z - c], [X - c, Z], [-X + c, Z], [-X, Z - c], [-X, -Z + c]] : [[-X, -Z], [X, -Z], [X, Z], [-X, Z]];
      const s = Math.sin(tw), q = Math.cos(tw); return P.map(([a, b]) => [cx + a * q - b * s, cz + a * s + b * q]);
    };
    const F = FLOOR[o.style], B = BAY[o.style], seed = r() * 97 | 0, col = rgb(o.tint || r.pick(PAL[o.style])), base = groundY(cx, cz) + KERB, y0 = o.y0 ?? base, ch = o.chamfer || 0;
    const segs = o.twist || o.taper ? Math.ceil(floors / 2) : o.setbacks ? 3 : 1, per = floors / segs, uo = r.int(0, 3);
    let y = y0;
    const kAt = (t) => (o.setbacks ? [1, 0.8, 0.6][Math.min(2, Math.floor(t * 3 + 1e-6))] : 1 - (o.taper || 0) * t);
    for (let s = 0; s < segs; s++) {
      const t0 = s / segs, t1 = (s + 1) / segs;
      const f0 = Math.round(s * per), f1 = Math.round((s + 1) * per), y1 = y0 + f1 * F;
      let [A] = [shape(kAt(t0), (o.twist || 0) * t0, ch)], Bp = shape(o.setbacks ? kAt(t0) : kAt(t1), (o.twist || 0) * (o.setbacks ? t0 : t1), ch);
      [A] = orient(A, A.map(() => 'f')); [Bp] = orient(Bp, Bp.map(() => 'f'));
      const n = A.length;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, L = Math.hypot(A[j][0] - A[i][0], A[j][1] - A[i][1]), b = Math.max(1, Math.round((o.twist || o.taper ? w * (i % 2 ? d / w : 1) : L) / B));
        m.poly(o.style, [W(A[i], y), W(A[j], y), W(Bp[j], y1), W(Bp[i], y1)], [[uo / 4, f0 / 4], [(uo + b) / 4, f0 / 4], [(uo + b) / 4, f1 / 4], [uo / 4, f1 / 4]], { col, seed });
      }
      if (o.twist) { ledge(A, A.map(() => 'f'), y - 0.1, 0.35, 0.55, 'plain', {}); }
      if (o.setbacks || s === segs - 1) flat('roof', Bp, y1);
      if (o.setbacks && s < segs - 1) ledge(A, A.map(() => 'f'), y1 - 0.4, 0.9, 0.15, 'plain', { col });
      y = y1;
      if (o.fins && !o.twist) for (let i = 0; i < n; i++) { const a = A[i], b = A[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.floor(L / 6.4)); for (let q = 0; q <= k; q++) { const [wx, wz] = toWorld(lerp(a[0], b[0], q / k), lerp(a[1], b[1], q / k)); m.box('metal', wx, y0 + f0 * F, wz, 0.32, y1 - y0 - f0 * F + (s === segs - 1 ? 4 : 0), 0.7, Math.atan2(b[0] - a[0], b[1] - a[1]) + Math.PI / 2); } }
    }
    const kt = o.setbacks ? 0.6 : 1 - (o.taper || 0), [wx, wz] = toWorld(cx, cz), tw = -(o.twist || 0);
    m.box('metal', wx, y, wz, w * kt * 0.5, 5, d * kt * 0.5, tw); m.box('ledCool', wx, y + 4.7, wz, w * kt * 0.51, 0.25, d * kt * 0.51, tw);
    if (o.mast) { m.box('metal', wx, y + 5, wz, 0.9, o.mast * 0.55, 0.9); m.box('metal', wx, y + 5 + o.mast * 0.55, wz, 0.4, o.mast * 0.45, 0.4); m.box('beacon', wx, y + 5 + o.mast, wz, 0.7, 0.7, 0.7); }
    if (o.y0 === undefined || o.collide) C.hull(shape(1, 0, ch).map((p) => toWorld(p[0], p[1])), base - 1, y);
    return y;
  }
  return { building, tower, wall, flat, ledge, W, orient };
}
