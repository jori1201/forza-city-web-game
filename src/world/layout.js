// City plan. Streets are authored on an irregular orthogonal grid in "plan
// space" and then bent by a smooth warp, so avenues curve gently and blocks are
// never perfect rectangles. Everything (geometry, colliders, AI lanes, minimap)
// goes through the same `toWorld` + `roadY` functions, which keeps it aligned.
import { smooth, clamp, lerp } from '../core/util.js';

export const TYPES = {
  A: { hw: 10.5, walk: 6, lanes: [3.15, 6.65], speed: 17, median: 1.4 },
  S: { hw: 5.7, walk: 4, lanes: [1.75], speed: 13, park: true },
  N: { hw: 3.4, walk: 2.6, lanes: [1.65], speed: 8.5 },
};
export const X = [[-780, 'A'], [-640, 'N'], [-500, 'S'], [-360, 'S'], [-200, 'A'], [0, 'A'], [190, 'S'], [340, 'A'], [480, 'S'], [620, 'N'], [780, 'A']].map(([p, t]) => ({ p, t, ...TYPES[t] }));
export const Z = [[-700, 'A'], [-570, 'N'], [-430, 'S'], [-290, 'A'], [-170, 'A'], [0, 'A'], [140, 'S'], [270, 'S'], [400, 'A'], [540, 'S'], [700, 'A']].map(([p, t]) => ({ p, t, ...TYPES[t] }));
export const EXT = 860; // edge of the built-up belt

export const RIVER = { z0: -290 + 10.5 + 5, z1: -170 - 10.5 - 5, y: -5.2 };
export const BRIDGES = [0, 3, 5, 7, 10];
export const TUNNEL = { x: -360, hw: 5.7, z0: 152, z1: 388, ramp: 66, depth: 6.4, roof0: 214, roof1: 326 };
export const PARK = { x0: -500, x1: -200, z0: 140, z1: 400 };
export const ROUNDABOUTS = { '5,5': { r: 27, island: 14, lane: [18.2, 23.6], ch: 17 }, '7,8': { r: 27, island: 14, lane: [18.2, 23.6], ch: 17 }, '3,1': { r: 16, island: 7.5, lane: [11.6], ch: 11 }, '4,8': { r: 27, island: 14, lane: [18.2, 23.6], ch: 17 } };
export const GARAGE = { x0: -152, x1: -146, rampZ0: 28, rampZ1: 80, depth: 4.6, hall: { x0: -152, x1: -60, z0: 80, z1: 118 } };

// --- warp and terrain -------------------------------------------------------
export const toWorld = (x, z) => [
  x + 30 * Math.sin(z / 230 + 0.6) + 9 * Math.sin(z / 97 + 2),
  z + 26 * Math.sin(x / 250 + 1.1) + 8 * Math.sin(x / 113),
];
export function toPlan(wx, wz) {
  let x = wx, z = wz;
  for (let i = 0; i < 5; i++) { const [a, b] = toWorld(x, z); x += wx - a; z += wz - b; }
  return [x, z];
}
export function heading(x, z, dx, dz) { // plan direction -> world yaw (forward = +Z)
  const [ax, az] = toWorld(x - dx, z - dz), [bx, bz] = toWorld(x + dx, z + dz);
  return Math.atan2(bx - ax, bz - az);
}
export function groundY(x, z) {
  const rf = smooth(75, 230, Math.abs(z + 230));
  const hills = 2.4 * Math.sin(x / 190 + 0.7) * Math.cos(z / 230) + 1.7 * Math.sin(z / 150 + x / 300);
  const north = 13 * smooth(-400, -740, z) * (0.7 + 0.3 * Math.cos(x / 350));
  return rf * hills + north;
}
export const tunnelDip = (z) => {
  const T = TUNNEL;
  const f = (d) => { // rounded linear ramp
    const t = clamp(d / T.ramp), e = 0.16;
    return t < e ? t * t / (2 * e) : t > 1 - e ? (1 - e) - (1 - t) ** 2 / (2 * e) : t - e / 2;
  };
  return T.depth / 0.84 * Math.min(f(z - T.z0), f(T.z1 - z));
};
export function roadY(x, z) {
  const g = groundY(x, z);
  if (Math.abs(x - TUNNEL.x) < 8 && z > TUNNEL.z0 && z < TUNNEL.z1) return g - tunnelDip(z);
  if (z > RIVER.z0 && z < RIVER.z1) return g + 1.7 * Math.sin(Math.PI * (z - RIVER.z0) / (RIVER.z1 - RIVER.z0)) ** 2;
  return g;
}

// --- graph ------------------------------------------------------------------
const nx = X.length, nz = Z.length;
export const removed = (i, j) => i === 3 && j === 7;
export const hEdge = (i, j) => i >= 0 && i < nx - 1 && j >= 0 && j < nz && !(j === 7 && (i === 2 || i === 3));
export const vEdge = (i, j) => i >= 0 && i < nx && j >= 0 && j < nz - 1 && !(j === 3 && !BRIDGES.includes(i));

const curve = (P, n) => { // cubic Bezier samples
  const o = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    o.push([0, 1].map((k) => u * u * u * P[0][k] + 3 * u * u * t * P[1][k] + 3 * u * t * t * P[2][k] + t * t * t * P[3][k]));
  }
  return o;
};

export class Path { // arc-length parameterised world-space polyline
  constructor(plan) {
    this.p = plan.map(([x, z]) => { const [a, b] = toWorld(x, z); return [a, roadY(x, z), b]; });
    this.s = [0];
    for (let i = 1; i < this.p.length; i++) this.s[i] = this.s[i - 1] + Math.hypot(this.p[i][0] - this.p[i - 1][0], this.p[i][2] - this.p[i - 1][2]);
    this.len = this.s.at(-1);
  }
  at(s, out = {}) {
    const S = this.s, P = this.p;
    s = clamp(s, 0, this.len);
    let a = 0, b = S.length - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (S[m] <= s) a = m; else b = m; }
    const t = (s - S[a]) / Math.max(1e-6, S[b] - S[a]), p = P[a], q = P[b];
    out.x = lerp(p[0], q[0], t); out.y = lerp(p[1], q[1], t); out.z = lerp(p[2], q[2], t);
    out.yaw = Math.atan2(q[0] - p[0], q[2] - p[2]);
    out.pitch = Math.atan2(q[1] - p[1], S[b] - S[a]);
    return out;
  }
}

export function buildNetwork() {
  const nodes = new Map(), edges = [], lanes = [];
  const key = (i, j) => `${i},${j}`;
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) if (!removed(i, j)) {
    const rb = ROUNDABOUTS[key(i, j)];
    const minor = X[i].t === 'N' || Z[j].t === 'N';
    const n = { i, j, x: X[i].p, z: Z[j].p, hx: X[i].hw, hz: Z[j].hw, rb, cr: rb ? rb.ch + 1 : minor ? 4.5 : 7, arms: [], in: [], out: [], kind: rb ? 'round' : 'signal', conns: [] };
    n.minorX = X[i].t === 'N' && Z[j].t !== 'N'; // the N-S street must yield
    n.minorZ = Z[j].t === 'N' && X[i].t !== 'N';
    nodes.set(key(i, j), n);
  }
  const addEdge = (a, b, ax, line) => {
    const e = { a, b, ax, T: line, x: ax ? 0 : line.p, z: ax ? line.p : 0, id: edges.length };
    e.s0 = ax ? a.x + a.hx + a.cr : a.z + a.hz + a.cr;
    e.s1 = ax ? b.x - b.hx - b.cr : b.z - b.hz - b.cr;
    e.bridge = !ax && a.j === 3 && b.j === 4;
    e.tunnel = !ax && a.i === 3 && a.j === 6;
    edges.push(e);
    a.arms.push({ e, d: ax ? [1, 0] : [0, 1] });
    b.arms.push({ e, d: ax ? [-1, 0] : [0, -1] });
  };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx - 1; i++) if (hEdge(i, j)) {
    if (removed(i, j) || removed(i + 1, j)) continue;
    addEdge(nodes.get(key(i, j)), nodes.get(key(i + 1, j)), 1, Z[j]);
  }
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz - 1; j++) if (vEdge(i, j)) {
    if (removed(i, j)) continue;
    const jj = removed(i, j + 1) ? j + 2 : j + 1;
    addEdge(nodes.get(key(i, j)), nodes.get(key(i, jj)), 0, X[i]);
  }
  for (const n of nodes.values()) {
    if (n.kind === 'signal' && (n.arms.length < 3 || (n.minorX || n.minorZ) || (X[n.i].t === 'N' && Z[n.j].t === 'N'))) n.kind = n.arms.length < 3 ? 'bend' : 'yield';
  }
  // Lanes: stop line to exit line, right-hand traffic.
  const SB = 4.8; // stop line distance beyond the corner radius (room for the crossing)
  for (const e of edges) for (const dir of [1, -1]) {
    const from = dir > 0 ? e.a : e.b, to = dir > 0 ? e.b : e.a, d = e.ax ? [dir, 0] : [0, dir], r = [-d[1], d[0]];
    const s0 = dir > 0 ? e.s0 + SB : e.s1 - SB, s1 = dir > 0 ? e.s1 - SB : e.s0 + SB;
    e.T.lanes.forEach((o, k) => {
      const pts = [], n = Math.max(2, Math.ceil(Math.abs(s1 - s0) / 5));
      for (let q = 0; q <= n; q++) { const s = lerp(s0, s1, q / n); pts.push(e.ax ? [s, e.z + r[1] * o] : [e.x + r[0] * o, s]); }
      const L = { id: lanes.length, e, dir, d, k, n: e.T.lanes.length, from, to, plan: pts, path: new Path(pts), speed: e.T.speed, next: [], cars: [] };
      lanes.push(L); e[dir > 0 ? 'fwd' : 'rev'] = (e[dir > 0 ? 'fwd' : 'rev'] || []).concat(L);
      from.out.push(L); to.in.push(L);
    });
  }
  // Connectors through each node.
  for (const n of nodes.values()) {
    for (const A of n.in) for (const B of n.out) {
      if (A.e === B.e) continue; // no U-turns
      const cross = A.d[0] * B.d[1] - A.d[1] * B.d[0]; // >0 = right turn (x east, z south)
      const turn = cross > 0.5 ? 'R' : cross < -0.5 ? 'L' : 'S';
      if (n.arms.length === 2) { if (A.k !== B.k) continue; } else if (!n.rb) {
        if (turn === 'R' && !(A.k === A.n - 1 && B.k === B.n - 1)) continue;
        if (turn === 'L' && !(A.k === 0 && B.k === 0)) continue;
        if (turn === 'S' && B.k !== Math.min(A.k, B.n - 1)) continue;
        if (turn === 'S' && A.n < B.n && A.k !== B.k) continue;
      } else if (turn === 'L' ? A.k !== 0 || B.k !== 0 : turn === 'R' ? A.k !== A.n - 1 || B.k !== B.n - 1 : B.k !== Math.min(A.k, B.n - 1)) continue;
      const p = A.plan.at(-1), q = B.plan[0];
      let pts;
      if (n.rb) {
        const inner = n.rb.lane.length > 1 && turn !== 'R' && A.k === 0;
        const r = n.rb.lane[inner ? 0 : n.rb.lane.length - 1];
        const a0 = Math.atan2(-(p[1] - n.z), p[0] - n.x), lag = r > 15 ? 0.62 : 0.72;
        let a1 = Math.atan2(-(q[1] - n.z), q[0] - n.x);
        while (a1 <= a0 + 0.05) a1 += Math.PI * 2;
        const R = Math.hypot(p[0] - n.x, p[1] - n.z);
        const arc = [], s = a0 + lag, t = Math.max(s + 0.02, a1 - lag), m = Math.max(1, Math.ceil((t - s) / 0.16));
        for (let k = 0; k <= m; k++) { const a = lerp(s, t, k / m); arc.push([n.x + Math.cos(a) * r, n.z - Math.sin(a) * r]); }
        const h = R * 0.36, T = (a) => [-Math.sin(a), -Math.cos(a)];
        const ta = T(s), tb = T(t);
        pts = [...curve([p, [p[0] + A.d[0] * h, p[1] + A.d[1] * h], [arc[0][0] - ta[0] * h * 0.6, arc[0][1] - ta[1] * h * 0.6], arc[0]], 8), ...arc.slice(1, -1),
          ...curve([arc.at(-1), [arc.at(-1)[0] + tb[0] * h * 0.6, arc.at(-1)[1] + tb[1] * h * 0.6], [q[0] - B.d[0] * h, q[1] - B.d[1] * h], q], 8)];
      } else {
        const D = Math.hypot(q[0] - p[0], q[1] - p[1]), h = turn === 'S' ? D / 3 : D * 0.5;
        pts = curve([p, [p[0] + A.d[0] * h, p[1] + A.d[1] * h], [q[0] - B.d[0] * h, q[1] - B.d[1] * h], q], turn === 'S' ? 6 : 12);
      }
      const c = { from: A, to: B, node: n, turn, path: new Path(pts), cars: [], conflicts: new Set(), speed: n.rb ? 7.5 : turn === 'S' ? A.speed : turn === 'L' ? 6.5 : 5.2 };
      A.next.push(c); n.conns.push(c);
    }
    // Which movements cross each other?
    const C = n.conns;
    for (let a = 0; a < C.length; a++) for (let b = a + 1; b < C.length; b++) {
      if (C[a].from === C[b].from) continue;
      let hit = C[a].to === C[b].to;
      const P = C[a].path, Q = C[b].path;
      for (let s = 0; s <= P.len && !hit; s += 1.5) { const u = P.at(s); for (let t = 0; t <= Q.len; t += 1.5) { const v = Q.at(t); if (Math.abs(u.x - v.x) < 2.3 && Math.abs(u.z - v.z) < 2.3) { hit = true; break; } } }
      if (hit) { C[a].conflicts.add(C[b]); C[b].conflicts.add(C[a]); }
    }
  }
  for (const L of lanes) if (!L.next.length) L.dead = true;
  return { nodes: [...nodes.values()], node: (i, j) => nodes.get(key(i, j)), edges, lanes };
}

// Nearest drivable lane to a world position; used by reset and spawning.
export function nearestLane(net, wx, wz, y) {
  let best = null, bd = 1e9;
  const q = {};
  for (const L of net.lanes) {
    const P = L.path.p, m = P[P.length >> 1];
    if (Math.abs(m[0] - wx) + Math.abs(m[2] - wz) > 420) continue;
    for (let i = 0; i < P.length; i++) {
      const d = (P[i][0] - wx) ** 2 + (P[i][2] - wz) ** 2 + (y === undefined ? 0 : ((P[i][1] - y) * 3) ** 2);
      if (d < bd) { bd = d; best = { lane: L, s: L.path.s[i] }; }
    }
  }
  return best && { ...best, ...best.lane.path.at(best.s, q), dist: Math.sqrt(bd) };
}
