// Assembles the city: ground, districts, street furniture, colliders, lamp map.
import * as THREE from 'three';
import { X, Z, EXT, RIVER, BRIDGES, TUNNEL, GARAGE, buildNetwork, toWorld, groundY, roadY, heading } from './layout.js';
import { Mesher, merge } from './mesher.js';
import * as Gd from './ground.js';
import { makeBuilder } from './buildings.js';
import { rng, lerp } from '../core/util.js';
import { std, phys, U } from '../gfx/materials.js';
import * as TX from '../gfx/textures.js';
import { canvas, tex, normalFrom, pixels } from '../gfx/canvas.js';
import { tileFbm } from '../core/util.js';

export const DISTRICT = (x, z) => {
  if (z > RIVER.z0 - 6 && z < RIVER.z1 + 6) return 'Riverside';
  if (z < -290) return Math.abs(x) < 560 ? 'Old Town' : 'Northfield';
  if (x > -500 && x < -200 && z > 140 && z < 400) return 'Parc Central';
  if (x > 0 && z < 400) return 'Financial Quarter';
  if (x > -640 && x <= 0 && z < 400) return 'Grand Boulevards';
  return z >= 400 ? 'Southgate' : 'West End';
};

export function buildCity(quality = 1) {
  const net = buildNetwork(), m = new Mesher(), r = rng(2024), group = new THREE.Group();
  const col = { hulls: [], walls: [], boxes: [], dyn: [] }, lamps = [], spots = { median: [], garage: [], heads: [] };
  const C = {
    hull: (pts, y0, y1) => col.hulls.push({ pts, y0, y1 }),
    wall: (a, b, y0, y1, t) => col.walls.push({ a, b, y0, y1, t }),
    solid: (x, y, z, hx, hy, hz, yaw) => col.boxes.push({ x, y, z, hx, hy, hz, yaw }),
    rail(ax, az, bx, bz, yf, h) {
      const a = toWorld(ax, az), b = toWorld(bx, bz), y0 = yf(ax, az) + h, y1 = yf(bx, bz) + h, L = Math.hypot(b[0] - a[0], b[1] - a[1]), q = [[a[0], y0, a[1]], [b[0], y1, b[1]], [b[0], y1 + 1.05, b[1]], [a[0], y0 + 1.05, a[1]]], u = [[0, 0], [L / 2, 0], [L / 2, 1], [0, 1]];
      m.poly('rail', q, u);
      const yaw = Math.atan2(b[0] - a[0], b[1] - a[1]);
      m.box('kerb', a[0], y0, a[1], 0.3, 1.18, 0.3, yaw);
      this.wall(a, b, Math.min(y0, y1) - 0.6, Math.max(y0, y1) + 1.1, 0.12);
    },
  };

  // --- ground ---------------------------------------------------------------
  const blocks = Gd.makeBlocks(net);
  Gd.buildRoads(m); Gd.buildMarkings(m, net); Gd.buildIslands(m, net, spots); Gd.buildRiver(m, C); Gd.buildTunnel(m, C); Gd.buildGarage(m, C, spots);
  const B = makeBuilder(m, C, r);
  const at = (x, z, dy = Gd.KERB) => { const [a, b] = toWorld(x, z); return [a, groundY(x, z) + dy, b]; };
  const put = (k, x, z, dx = 0, dz = 1, o = {}) => { const p = at(x, z, o.dy); return m.put(k, p[0], p[1], p[2], heading(x, z, dx, dz), o.s ?? 1, o.c); };
  const tree = (x, z, s = 1, k) => { const p = at(x, z); m.put(k || (r() < 0.6 ? 'treeA' : 'treeB'), p[0], p[1] - 0.05, p[2], r() * 6.28, s * r.range(0.85, 1.15)); C.solid(p[0], p[1] + 1.5, p[2], 0.16 * s, 1.6, 0.16 * s, 0); };
  const lamp = (x, z, dx, dz, tall, y = groundY) => { const [a, b] = toWorld(x, z), g = y(x, z) + Gd.KERB, yaw = heading(x, z, dx, dz); m.put(tall ? 'lampTall' : 'lampOld', a, g, b, yaw); C.solid(a, g + 2, b, 0.1, 2.2, 0.1, 0); const k = tall ? 2.6 : 0; lamps.push([a + Math.sin(yaw) * k, g, b + Math.cos(yaw) * k, tall ? 15 : 10.5, tall ? [1, 0.80, 0.55] : [1, 0.68, 0.38], tall ? 1 : 0.85]); };

  // --- districts --------------------------------------------------------------
  const perimeter = (b, o) => {
    const w = b.walk, x0 = b.x0 + w[3], x1 = b.x1 - w[1], z0 = b.z0 + w[0], z1 = b.z1 - w[2], D = o.depth || 13, S = D + 6;
    const pick = () => { const s = r.pick(o.styles), f = r.int(o.fl[0], o.fl[1]); return { style: s, floors: f, ground: r.chance(o.shops) ? 'shops' : s === 'ribbon' || s === 'glass' ? 'lobby' : 'shops', roof: { haus: 'mansard', old: 'tile', brick: 'flat', modern: 'flat', ribbon: 'flat', glass: 'flat', fins: 'flat' }[s], solid: r.chance(0.5) }; };
    const c = b.cs.map((k) => (k.flat ? k.c + 0.6 : 5)), corner = [[x0, z0, 1, 1], [x1, z0, -1, 1], [x1, z1, -1, -1], [x0, z1, 1, -1]];
    corner.forEach(([x, z, sx, sz], i) => { const q = c[i], s = Math.max(S, q + 5); c[i] = s; B.building([[x + sx * q, z], [x + sx * s, z], [x + sx * s, z + sz * s], [x, z + sz * s], [x, z + sz * q]], ['f', 'b', 'b', 'f', 'f'], pick()); });
    const row = (a0, a1, f) => { let a = a0; while (a < a1 - 0.5) { let L = r.range(o.lot[0], o.lot[1]); if (a1 - a - L < o.lot[0]) L = a1 - a; if (L > o.lot[1] * 1.5) L /= 2; const e = Math.min(a1, a + L), g = r.range(0, 1) < (o.gap || 0); if (!g) f(a, e); a = e; } };
    row(x0 + c[0], x1 - c[1], (a, e) => B.building([[a, z0], [e, z0], [e, z0 + D], [a, z0 + D]], ['f', 'p', 'b', 'p'], pick()));
    row(x0 + c[3], x1 - c[2], (a, e) => B.building([[a, z1 - D], [e, z1 - D], [e, z1], [a, z1]], ['b', 'p', 'f', 'p'], pick()));
    row(z0 + c[0], z1 - c[3], (a, e) => B.building([[x0, a], [x0 + D, a], [x0 + D, e], [x0, e]], ['p', 'b', 'p', 'f'], pick()));
    row(z0 + c[1], z1 - c[2], (a, e) => B.building([[x1 - D, a], [x1, a], [x1, e], [x1 - D, e]], ['p', 'f', 'p', 'b'], pick()));
    for (let i = 0; i < 6; i++) tree(r.range(x0 + S + 6, x1 - S - 6), r.range(z0 + S + 6, z1 - S - 6), 1.1);
  };
  const cbd = (b) => {
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, W = b.w, D = b.d, n = W > 125 ? 2 : 1;
    for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) {
      const x = n === 1 ? cx : b.x0 + W * (i ? 0.73 : 0.27), z = b.z0 + D * (j ? 0.73 : 0.27), w = r.range(30, 38), d = r.range(28, Math.min(38, D * 0.36)), fl = r.int(14, 40), style = r.pick(['glass', 'glass', 'fins', 'ribbon', 'glass']);
      const q = [[x - w / 2 - 3, z - d / 2 - 3], [x + w / 2 + 3, z - d / 2 - 3], [x + w / 2 + 3, z + d / 2 + 3], [x - w / 2 - 3, z + d / 2 + 3]];
      const base = B.building(q, ['f', 'f', 'f', 'f'], { style: 'ribbon', floors: r.int(1, 2), ground: 'lobby', roof: 'none' });
      const v = r(), o = { style, y0: base.top, collide: false, fins: style === 'glass' && r.chance(0.5), chamfer: r.pick([0, 0, 0.18, 0.3]) };
      if (v < 0.2) o.setbacks = true; else if (v < 0.35) { o.taper = 0.35; o.fins = false; } else if (v < 0.45) { o.twist = 0.9; o.style = 'glass'; o.fins = false; }
      if (fl > 32) o.mast = r.range(14, 30);
      B.tower(x, z, w, d, fl, o);
    }
    for (let i = 0; i < 14; i++) { const x = r.range(b.x0 + 9, b.x1 - 9); tree(x, cz + r.range(-3, 3), 0.85); }
    for (let i = 0; i < 5; i++) put('bench', b.x0 + 14 + i * (W - 28) / 4, cz - 6, 0, 1);
  };
  const slabs = (b) => { // post-war housing rows on lawns
    const x0 = b.x0 + b.walk[3] + 7, x1 = b.x1 - b.walk[1] - 7;
    for (let z = b.z0 + b.walk[0] + 7; z + 12 < b.z1 - b.walk[2] - 4; z += 33) { const cut = r.range(0.35, 0.65), xm = lerp(x0, x1, cut), f = r.int(4, 7), s = r.pick(['modern', 'modern', 'brick']); for (const [a, e] of [[x0, xm - 5], [xm + 5, x1]]) if (e - a > 16) B.building([[a, z], [e, z], [e, z + 12], [a, z + 12]], ['f', 'f', 'f', 'f'], { style: s, floors: f + r.int(0, 1), ground: null, roof: 'flat', solid: true }); for (let q = 0; q < 6; q++) tree(r.range(x0, x1), z + 22, 1); }
  };
  const pump = (b) => { // filling station on the west half, housing to the east
    const cx = b.x0 + 34, cz = (b.z0 + b.z1) / 2, [wx, wy, wz] = at(cx, cz), yaw = heading(cx, cz, 0, 1);
    m.box('canopy', wx, wy + 5.1, wz, 15, 0.9, 28, yaw, { bottom: true }); m.box('ledRed', wx, wy + 5.35, wz, 15.08, 0.34, 28.08, yaw);
    for (const o of [-8.5, 0, 8.5]) { const [x, y, z] = at(cx, cz + o); m.box('metal', x, y, z, 0.45, 5.2, 0.45, yaw); C.solid(x, y + 2, z, 0.8, 2, 1.6, yaw); m.box('kerb', x, y, z, 1.5, 0.16, 5, yaw); for (const s of [-1.5, 1.5]) { const [px, , pz] = at(cx, cz + o + s); m.box('canopy', px, y + 0.14, pz, 0.75, 1.75, 0.95, yaw); m.box('ledCool', px, y + 1.25, pz, 0.79, 0.36, 0.7, yaw); m.box('ledRed', px, y + 1.75, pz, 0.79, 0.12, 0.99, yaw); } for (const lx of [-4.5, 4.5]) { const [q, , e] = at(cx + lx, cz + o); m.box('ledCool', q, wy + 5.06, e, 0.9, 0.06, 2.2, yaw, { bottom: true }); } }
    lamps.push([wx, wy, wz, 17, [1, 0.97, 0.9], 1.5]); spots.pumps = (spots.pumps || []).concat([[wx, wy, wz]]);
    B.building([[cx + 14, cz - 14], [cx + 24, cz - 14], [cx + 24, cz + 14], [cx + 14, cz + 14]], ['f', 'f', 'f', 'f'], { style: 'ribbon', floors: 0, ground: 'shops', roof: 'flat' });
    B.building([[b.x0 + b.w * 0.68, b.z0 + 10], [b.x1 - 10, b.z0 + 10], [b.x1 - 10, b.z1 - 12], [b.x0 + b.w * 0.68, b.z1 - 12]], ['f', 'f', 'f', 'f'], { style: 'modern', floors: 6, ground: 'shops', roof: 'flat' });
  };
  const carpark = (b) => {
    for (let q = 0; q < 3; q++) { const z = b.z0 + 22 + q * 30; for (let x = b.x0 + 16; x < b.x1 - 15; x += 2.8) for (const s of [1, -1]) if (z + s * 5 < b.z1 - 8) spots.garage.push([x, z + s * 2.6, 0, s, 'surface']); for (let x = b.x0 + 20; x < b.x1 - 16; x += 22) tree(x, z, 0.75); lamp((b.x0 + b.x1) / 2, z, 1, 0, true); }
  };
  const plaza = (b) => { // square above the underground car park, with a column
    const cx = -60, cz = 52, [x, y, z] = at(cx, cz);
    m.box('kerb', x, y - 0.4, z, 9, 0.8, 9); m.box('kerb', x, y + 0.4, z, 7, 0.5, 7); m.box('concrete', x, y + 0.9, z, 3.4, 3.4, 3.4); m.box('kerb', x, y + 4.3, z, 4, 0.5, 4); m.box('concrete', x, y + 4.8, z, 1.7, 19, 1.7); m.box('kerb', x, y + 23.8, z, 2.8, 0.7, 2.8); m.box('gold', x, y + 24.5, z, 0.8, 3.4, 0.8, 0.78); m.box('gold', x, y + 26.5, z, 3.2, 0.5, 0.5, 0.4);
    C.solid(x, y + 5, z, 4.5, 6, 4.5, 0);
    for (let i = 0; i < 9; i++) for (const s of [18, 120]) if (!(b.x0 + 14 + i * 19 > -158 && b.x0 + 14 + i * 19 < -140)) tree(b.x0 + 14 + i * 19, b.z0 + s - 4, 1);
    for (let i = 0; i < 6; i++) { put('bench', -100 + i * 14, 30, 0, 1); put('table', -120 + i * 9, 24, 0, 1); }
    const [px, py, pz] = at(-143.5, 27); m.box('metal', px, py, pz, 0.12, 3.2, 0.12); m.put('sign4', px, py, pz, heading(-143.5, 27, 0, -1)); lamps.push([...at(-149, 24), 9, [0.7, 0.85, 1], 0.9]);
    for (const [a, e] of [[-120, 60], [-20, 60], [-60, 96], [-60, 20]]) lamp(a, e, 0, 1, false);
  };
  const church = (b) => {
    const cx = (b.x0 + b.x1) / 2, z = b.z0 + 48, tw = 11, S = { style: 'fins', roof: 'flat', ground: null, tint: '#f1e2c8' };
    B.building([[cx - 13, z - 34], [cx + 13, z - 34], [cx + 13, z + 34], [cx - 13, z + 34]], ['f', 'f', 'f', 'f'], { ...S, floors: 6, roof: 'tile' });
    B.building([[cx - 26, z - 14], [cx + 26, z - 14], [cx + 26, z + 4], [cx - 26, z + 4]], ['f', 'f', 'f', 'f'], { ...S, floors: 5, roof: 'tile' });
    for (const s of [-1, 1]) { const x = cx + s * 14, e = z + 36, t = B.building([[x - tw / 2, e - tw / 2], [x + tw / 2, e - tw / 2], [x + tw / 2, e + tw / 2], [x - tw / 2, e + tw / 2]], ['f', 'f', 'f', 'f'], { ...S, floors: 12, roof: 'none' }); const P = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, c]) => B.W([x + a * tw / 2, e + c * tw / 2], t.top)), [ax, az] = toWorld(x, e); for (let i = 0; i < 4; i++) m.poly('zinc', [P[(i + 1) % 4], P[i], [ax, t.top + 24, az]], [[0, 0], [2, 0], [1, 5]]); }
    for (let i = 0; i < 10; i++) { tree(b.x0 + 12 + i * (b.w - 24) / 9, b.z1 - 9, 0.95); if (i % 3 === 0) put('bench', b.x0 + 12 + i * (b.w - 24) / 9 + 4, b.z1 - 12, 0, 1); }
  };

  const special = { '4,5': plaza, '4,1': church, '6,8': pump, '1,4': pump, '8,1': pump, '8,8': carpark, '0,6': carpark };
  for (const b of blocks) {
    const f = special[`${b.i},${b.j}`], k = b.kind;
    b.old = b.j >= 0 && b.j <= 2 && b.i >= 2 && b.i <= 6;
    if (k === 'park') {
      const path = (x, z) => { const u = Math.abs(x + 360) , v = Math.abs(z - 268); return (u > 60 && u < 66) || v < 3.2 || Math.abs(Math.hypot(x + 360 + 78 * Math.sign(-360 - x), z - 268) - 34) < 3; };
      const [mx, mw] = [TUNNEL.x, TUNNEL.hw], parts = [{ ...b, x1: mx - mw, sub: null, w: 0, cs: [b.cs[0], { c: 0 }, { c: 0 }, b.cs[3]], walk: [b.walk[0], 0, b.walk[2], 3] }, { ...b, x0: mx + mw, sub: null, cs: [{ c: 0 }, b.cs[1], b.cs[2], { c: 0 }], walk: [b.walk[0], 3, b.walk[2], 0] }];
      for (const q of parts) Gd.buildSlab(m, q, (x, z) => (path(x, z) ? 'pave' : 'grass'));
      for (let i = 0; i < 210; i++) { const x = r.range(b.x0 + 8, b.x1 - 8), z = r.range(b.z0 + 9, b.z1 - 9); if (Math.abs(x + 360) < 11 || path(x, z)) continue; tree(x, z, r.range(0.9, 1.4)); }
      for (let i = 0; i < 12; i++) for (const s of [1, -1]) { const z = b.z0 + 14 + i * 19; lamp(-360 + s * 67, z, s, 0, false); if (i % 2) put('bench', -360 + s * 59, z, s, 0); }
      continue;
    }
    const inner = f === church || k === 'quay' ? 'setts' : f === carpark ? 'asphalt' : f === plaza ? 'setts' : b.old ? 'setts' : (b.i <= 1 || b.i >= 9 || b.j >= 8) && k === 'block' && !f ? 'grass' : 'pave';
    Gd.buildSlab(m, b, inner, f === plaza ? [{ x0: GARAGE.x0, x1: GARAGE.x1, z0: GARAGE.rampZ0, z1: GARAGE.rampZ1 }].map((h) => ({ ...h, z1: 66 })) : []);
    if (k === 'quay') { if (b.w > 40) for (let x = b.x0 + 9; x < b.x1 - 8; x += 13) tree(x, b.j === 3 && b.z0 < -240 ? b.z0 + 1.6 : b.z1 - 1.6, 0.9); continue; }
    if (f) { f(b); continue; }
    if (k === 'belt') {
      const styles = b.j < 3 ? ['old', 'brick'] : b.i >= 5 ? ['ribbon', 'modern', 'brick'] : ['haus', 'brick', 'modern'], h = b.face === 'E' || b.face === 'W', a0 = h ? b.z0 : b.x0, a1 = h ? b.z1 : b.x1;
      let a = a0; while (a < a1 - 1) { let e = Math.min(a1, a + r.range(18, 30)); if (a1 - e < 10) e = a1; const s = r.pick(styles), o = { style: s, floors: r.int(4, 8), ground: 'shops', roof: { haus: 'mansard', old: 'tile' }[s] || 'flat' };
        const p0 = { E: b.x1 - 5 - 14, W: b.x0 + 5, S: b.z1 - 5 - 14, N: b.z0 + 5 }[b.face], p1 = p0 + 14;
        B.building(h ? [[p0, a], [p1, a], [p1, e], [p0, e]] : [[a, p0], [e, p0], [e, p1], [a, p1]], h ? ['p', b.face === 'E' ? 'f' : 'b', 'p', b.face === 'E' ? 'b' : 'f'] : [b.face === 'S' ? 'b' : 'f', 'p', b.face === 'S' ? 'f' : 'b', 'p'], o); a = e; }
      continue;
    }
    if (b.old) perimeter(b, { styles: ['old', 'old', 'old', 'haus'], fl: [2, 4], lot: [10, 18], shops: 0.6, depth: 11 });
    else if (b.i >= 5 && b.i <= 8 && b.j >= 4 && b.j <= 7) (b.i + b.j) % 3 ? cbd(b) : perimeter(b, { styles: ['ribbon', 'glass', 'fins'], fl: [5, 11], lot: [22, 34], shops: 0.4, depth: 16 });
    else if (b.i <= 1 || b.i >= 9 || b.j >= 8) (b.i + b.j) % 2 ? slabs(b) : perimeter(b, { styles: ['modern', 'brick', 'modern'], fl: [3, 6], lot: [18, 28], shops: 0.4, depth: 13 });
    else perimeter(b, { styles: ['haus', 'haus', 'haus', 'brick'], fl: [4, 5], lot: [17, 27], shops: 0.85, depth: 14 });
  }
  // Skyline beyond the belt.
  for (let i = 0; i < 90; i++) { const a = i / 90 * 6.283 + r() * 0.05, d = r.range(1010, 1500), x = Math.cos(a) * d * 1.05, z = Math.sin(a) * d * 0.98; if (Math.abs(z + 230) < 70) continue; B.tower(x, z, r.range(22, 46), r.range(22, 40), r.int(6, r.chance(0.2) ? 30 : 14), { style: r.pick(['ribbon', 'modern', 'brick', 'glass']), y0: -4 }); }

  // --- street furniture along every edge ------------------------------------------
  for (const e of net.edges) {
    const A = e.T.t === 'A', S = e.T.t === 'S', hw = e.T.hw, P = (s, o) => (e.ax ? [s, e.z + o] : [e.x + o, s]), side = (g) => (e.ax ? [0, -g] : [-g, 0]);
    const yf = e.bridge ? (x, z) => roadY(x, z) : groundY;
    for (const g of [1, -1]) {
      const step = A ? 32 : 27, off = g > 0 || A ? 0 : step / 2;
      for (let s = e.s0 + 10 + off; s < e.s1 - 6; s += step) { if (e.tunnel && s > TUNNEL.z0 - 5 && s < TUNNEL.z1 + 5) continue; lamp(...P(s, g * (hw + 0.75)), ...side(g), A, yf); }
      if (e.bridge || e.tunnel) continue;
      if (A) for (let s = e.s0 + 18; s < e.s1 - 8; s += 16) tree(...P(s, g * (hw + 1.5)), 1.05);
      if (S) for (let s = e.s0 + 10.1; s < e.s1 - 8; s += 6.2) if (r() < 0.66) { const [x, z] = P(s, g * 4.62); const d = e.ax ? [g, 0] : [0, -g], [wx, wz] = toWorld(x, z); col.dyn.push({ type: 'car', x: wx, y: groundY(x, z), z: wz, yaw: heading(x, z, ...d) }); }
      for (let s = e.s0 + 24; s < e.s1 - 12; s += A ? 44 : 38) { const [x, z] = P(s, g * (hw + 0.6)), [wx, wz] = toWorld(x, z); col.dyn.push({ type: 'bin', x: wx, y: groundY(x, z) + Gd.KERB, z: wz, yaw: 0 }); }
      const [sx, sz] = P(g > 0 === !!e.ax ? e.s0 + 8 : e.s1 - 8, g * (hw + 0.5)); // sign facing traffic
      const d = e.ax ? [-g, 0] : [0, g], p = at(sx, sz); m.put(A || S ? 'sign0' : 'sign7', p[0], p[1], p[2], heading(sx, sz, ...d)); m.put('post', p[0], p[1], p[2]);
    }
  }
  for (const [x, z] of spots.median) tree(x, z, 0.8, 'treeB');
  // Traffic signals.
  for (const n of net.nodes) for (const a of n.arms) {
    const d = [-a.d[0], -a.d[1]], rt = [-d[1], d[0]], hw = a.e.T.hw, ext = (d[0] ? n.hx : n.hz) + n.cr;
    const x = n.x + a.d[0] * (ext + 0.1) + rt[0] * (hw + 0.7), z = n.z + a.d[1] * (ext + 0.1) + rt[1] * (hw + 0.7), p = at(x, z), yaw = heading(x, z, -d[0], -d[1]);
    if (n.kind === 'signal') {
      const hs = [[0, 2.5, 0]];
      m.put('sigPole', p[0], p[1], p[2], yaw);
      if (a.e.T.t === 'A') { m.put('sigArm', p[0], p[1], p[2], yaw); hs.push([4.6, 5.0, 0]); }
      for (const [o, h] of hs) { const X0 = p[0] - Math.cos(yaw) * -o * -1, Z0 = p[2] - Math.sin(yaw) * o * -1; const hx = p[0] + Math.cos(yaw) * o, hz = p[2] - Math.sin(yaw) * o; void X0; void Z0; m.put('sigHead', hx, p[1] + h, hz, yaw); spots.heads.push({ n, ax: d[0] ? 1 : 0, x: hx + Math.sin(yaw) * 0.13, y: p[1] + h, z: hz + Math.cos(yaw) * 0.13, yaw }); }
      C.solid(p[0], p[1] + 2, p[2], 0.09, 2, 0.09, 0);
    } else if (n.kind === 'yield' || n.kind === 'round') { m.put('post', p[0], p[1], p[2]); m.put(n.kind === 'round' ? 'sign6' : (d[0] ? n.minorZ : n.minorX) || (X[n.i].t === 'N' && Z[n.j].t === 'N') ? 'sign2' : 'sign5', p[0], p[1], p[2], yaw); }
  }

  const flags = Object.fromEntries(['haus', 'old', 'brick', 'modern', 'ribbon', 'glass', 'fins', 'mansard', 'shops', 'lobby'].map((k) => [k, { seed: true }]));
  Object.assign(flags, { asphalt: { cast: false }, paint: { cast: false, order: 2 }, wear: { cast: false, order: 1 }, water: { cast: false }, kerb: { cast: false }, pave: { cast: false }, setts: { cast: false }, grass: { cast: false } });
  const mats = materials(quality), kinds = props(mats);
  const phy = { v: new Float32Array(m.pv), i: new Uint32Array(m.pi) };
  m.build(mats, group, flags);
  m.buildInstances(kinds, group);
  U.uLamp.value = lampMap(lamps);
  return { group, net, col, phy, spots, mats, signals: signals(spots.heads, group), lamps };
}

// --- materials -------------------------------------------------------------------
function materials(q) {
  const S = q > 0.6 ? 1024 : 512, T = TX.groundTextures(S), F = TX.facadeTextures(), n = (v) => new THREE.Vector2(v, v), base = { vertexColors: true, metalness: 1, roughness: 1 };
  const g = (t, o, p) => std({ ...base, ...t, ...o }, p), M = {};
  M.asphalt = g(T.asphalt, { normalScale: n(0.8), color: new THREE.Color(1.7, 1.7, 1.75) }, { road: true });
  M.tunnelRoad = g(T.asphalt, { envMapIntensity: 0.12, emissive: '#ffb36b', emissiveMap: T.asphalt.map, emissiveIntensity: 0.9 }, { key: 'tun' });
  M.garageFloor = std({ vertexColors: true, color: '#8a8d8f', map: T.concrete.map, roughness: 0.35, envMapIntensity: 0.1, emissive: '#dfe9f5', emissiveMap: T.concrete.map, emissiveIntensity: 0.16 }, { key: 'tun' });
  M.kerb = g(T.concrete, { color: '#d6d3cc' }); M.pave = g(T.pave, { normalScale: n(0.9) }); M.setts = g(T.setts); M.grass = g(T.grass, { color: '#9aa588', normalScale: n(1.2) }); M.concrete = g(T.concrete);
  M.tile = g(T.tile); M.zinc = g(T.zinc, { envMapIntensity: 0.8 }); M.plain = g(T.plain, { normalScale: n(0.6) }); M.roof = g(T.concrete, { color: '#8d8b87' }); M.brickP = std({ color: '#8a4d3a', roughness: 0.9, vertexColors: true });
  M.tunnelWall = std({ vertexColors: true, map: T.plain.map, roughness: 0.4, envMapIntensity: 0.12, emissive: '#ffb36b', emissiveMap: T.plain.map, emissiveIntensity: 0.22 }, { key: 'tun' });
  for (const [k, c, w, l] of [['haus', [4, 4], 0.9], ['old', [4, 4], 0.95], ['brick', [4, 4], 0.85], ['modern', [4, 4], 0.75], ['ribbon', [8, 4], 0.25], ['glass', [8, 4], 0.35], ['fins', [16, 4], 0.4], ['mansard', [4, 4], 0.95], ['shops', [8, 1], 0.7, 0.62], ['lobby', [4, 1], 0.45, 0.8]]) M[k] = g(F[k], { normalScale: n(k === 'glass' ? 0.35 : 1), envMapIntensity: k === 'glass' ? 1.35 : 1 }, { facade: { cells: c, warm: w, lit: l } });
  const pt = TX.paintTexture(), dec = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 };
  M.paint = std({ vertexColors: true, map: pt, roughness: 0.6, ...dec }, { road: true, key: 'paint' });
  M.wear = std({ vertexColors: true, map: pt, color: '#050505', opacity: 0.17, roughness: 0.75, ...dec, polygonOffsetFactor: -2 }, { road: true, key: 'paint' });
  const wn = tileFbm(301, 8, 5), wt = tex(normalFrom(pixels(512, 512, (u, v) => { const h = wn(u, v) * 255; return [h, h, h]; })[0], 5));
  M.water = std({ vertexColors: true, color: '#0b1c1f', roughness: 0.07, metalness: 0, normalMap: wt, normalScale: n(0.55), envMapIntensity: 1.1 }); M.water.userData.flow = wt;
  M.rail = std({ vertexColors: true, map: TX.railTexture(), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.45, metalness: 0.5 });
  M.metal = std({ vertexColors: true, color: '#6d7278', roughness: 0.42, metalness: 0.8 }); M.dark = std({ color: '#1b1d20', roughness: 0.5, metalness: 0.5 });
  M.steelW = std({ vertexColors: true, color: '#dfe3e5', roughness: 0.4, metalness: 0.15 }); M.canopy = std({ vertexColors: true, color: '#eceeef', roughness: 0.35 }); M.gold = std({ vertexColors: true, color: '#d9a441', roughness: 0.25, metalness: 1 });
  const [sc, sg] = canvas(64, 64, '#d8b21a'); sg.fillStyle = '#17171a'; for (let i = -2; i < 4; i++) { sg.beginPath(); sg.moveTo(i * 32, 64); sg.lineTo(i * 32 + 16, 64); sg.lineTo(i * 32 + 80, 0); sg.lineTo(i * 32 + 64, 0); sg.fill(); } M.stripe = std({ map: tex(sc, { srgb: true }), roughness: 0.6 });
  const led = (c, k) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k) });
  M.ledWarm = led('#ffb566', 5); M.ledCool = led('#dfeaff', 3.2); M.ledRed = led('#c8161d', 1.6); M.beacon = led('#ff2010', 6);
  M.lampGlow = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const lf = (s, h) => std({ map: TX.leafTexture(s, h), alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.75, color: '#dfe6cf' }, { wind: true });
  M.leafA = lf(5, [84, 112, 40]); M.leafB = lf(9, [116, 118, 38]); M.bark = std({ color: '#6b5f50', roughness: 0.95, normalMap: T.concrete.normalMap });
  M.sign = std({ map: TX.signTexture(), roughness: 0.45, alphaTest: 0.5 }); M.wood = std({ color: '#7a5335', roughness: 0.7 }); M.cloth = std({ color: '#efe9da', roughness: 0.9, side: THREE.DoubleSide });
  return M;
}

function props(M) {
  const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z), cyl = (a, b, h, x = 0, y = 0, z = 0, s = 12) => new THREE.CylinderGeometry(a, b, h, s).translate(x, y + h / 2, z), K = {};
  const tube = (pts, r0, n = 10, s = 6) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), n, r0, s);
  K.lampTall = [{ geo: merge([cyl(0.13, 0.16, 0.9), cyl(0.06, 0.1, 7.6, 0, 0.8), tube([[0, 8.3, 0], [0, 9, 0.35], [0, 9.2, 1.3], [0, 9.2, 2.4]], 0.045), box(0.32, 0.1, 0.8, 0, 9.13, 2.6)]), mat: M.dark }, { geo: box(0.24, 0.03, 0.62, 0, 9.1, 2.6), mat: M.lampGlow, cast: false }];
  K.lampOld = [{ geo: merge([cyl(0.12, 0.17, 0.5), cyl(0.085, 0.1, 0.3, 0, 0.5), cyl(0.045, 0.06, 2.9, 0, 0.8), cyl(0.09, 0.05, 0.12, 0, 3.7), cyl(0.03, 0.2, 0.2, 0, 4.34, 0, 6), cyl(0.012, 0.03, 0.14, 0, 4.54)]), mat: M.dark }, { geo: cyl(0.16, 0.09, 0.5, 0, 3.83, 0, 6), mat: M.lampGlow, cast: false }];
  K.post = [{ geo: cyl(0.03, 0.03, 2.75), mat: M.metal }];
  for (let i = 0; i < 8; i++) { const g = new THREE.PlaneGeometry(0.72, 0.72), uv = g.attributes.uv; for (let k = 0; k < 4; k++) uv.setXY(k, ((i % 4) + uv.getX(k)) / 4, 1 - ((i >> 2) + 1 - uv.getY(k)) / 2); g.translate(0, 2.45, 0.04); const bk = new THREE.CircleGeometry(0.33, 16).rotateY(Math.PI).translate(0, 2.45, 0.03); K['sign' + i] = [{ geo: g, mat: M.sign }, { geo: bk, mat: M.metal }]; }
  K.sigPole = [{ geo: cyl(0.06, 0.075, 3.5), mat: M.dark }]; K.sigArm = [{ geo: merge([cyl(0.075, 0.1, 6), tube([[0, 5.9, 0], [1.2, 6.05, 0], [4.8, 6.1, 0]], 0.05)]), mat: M.dark }];
  const vis = (y) => new THREE.CylinderGeometry(0.115, 0.115, 0.16, 14, 1, true, Math.PI / 2 - 0.2, Math.PI + 0.4).rotateX(Math.PI / 2).translate(0, y, 0.2);
  K.sigHead = [{ geo: merge([box(0.31, 0.98, 0.2, 0, 0, 0.02), vis(0.18), vis(0.49), vis(0.8)]), mat: M.dark }];
  K.bench = [{ geo: merge([0, 1, 2, 3].map((i) => box(1.8, 0.04, 0.09, 0, 0.44, -0.2 + i * 0.12)).concat([0, 1, 2].map((i) => box(1.8, 0.09, 0.03, 0, 0.55 + i * 0.13, -0.27 - i * 0.03)))), mat: M.wood }, { geo: merge([box(0.06, 0.44, 0.5, -0.75), box(0.06, 0.44, 0.5, 0.75)]), mat: M.dark }];
  K.table = [{ geo: merge([cyl(0.4, 0.4, 0.03, 0, 0.72, 0, 20), cyl(0.03, 0.03, 2.4), cyl(0.25, 0.25, 0.03)]), mat: M.metal }, { geo: new THREE.ConeGeometry(1.5, 0.55, 8, 1, true).translate(0, 2.55, 0), mat: M.cloth }];
  const mk = (seed, H, R, n) => { // trunk, limbs, and leaf cards with spherical normals
    const r = rng(seed), wood = [cyl(0.10, 0.19, H * 0.62, 0, 0, 0, 7)], P = [], N = [], uvs = [], cy = H * 0.72;
    for (let i = 0; i < 6; i++) { const a = i / 6 * 6.28 + r(), l = R * 0.75; wood.push(tube([[0, H * 0.42, 0], [Math.cos(a) * l * 0.4, H * 0.58, Math.sin(a) * l * 0.4], [Math.cos(a) * l, H * (0.70 + r() * 0.16), Math.sin(a) * l]], 0.05, 3, 4)); }
    for (let i = 0; i < n; i++) {
      const y = 1 - 2 * (i + 0.5) / n, a = i * 2.39996, s = Math.sqrt(1 - y * y), k = 0.55 + 0.42 * r(), c = new THREE.Vector3(Math.cos(a) * s * R * k, cy + y * H * 0.29 * k, Math.sin(a) * s * R * k), e = new THREE.Euler(r() * 6.3, r() * 6.3, r() * 6.3), z = R * (0.42 + r() * 0.2);
      const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => new THREE.Vector3(u * z, v * z, 0).applyEuler(e).add(c));
      for (const t of [0, 1, 2, 0, 2, 3]) { P.push(q[t].x, q[t].y, q[t].z); const d = q[t].clone().sub(new THREE.Vector3(0, cy - 0.6, 0)).normalize(); N.push(d.x, d.y, d.z); uvs.push([0, 1, 1, 0][t], [0, 0, 1, 1][t]); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); return [merge(wood), g];
  };
  const [w1, l1] = mk(3, 9, 2.7, 60), [w2, l2] = mk(8, 7.4, 2.1, 46);
  K.treeA = [{ geo: w1, mat: M.bark, tile: 300 }, { geo: l1, mat: M.leafA }]; K.treeB = [{ geo: w2, mat: M.bark, tile: 300 }, { geo: l2, mat: M.leafB }];
  return K;
}

function lampMap(lamps) { // RGB = light, A = ground height, sampled by every lit material
  const N = 2048, S = 1840, x0 = -S / 2, d = new Float32Array(N * N * 3), out = new Uint8Array(N * N * 4), px = S / N;
  for (const [x, , z, R, c, k] of lamps) {
    const cx = (x - x0) / px, cz = (z - x0) / px, n = Math.ceil(R / px);
    for (let j = Math.max(0, Math.floor(cz - n)); j <= Math.min(N - 1, cz + n); j++) for (let i = Math.max(0, Math.floor(cx - n)); i <= Math.min(N - 1, cx + n); i++) { const q = Math.hypot(i - cx, j - cz) * px / R; if (q >= 1) continue; const f = (1 - q * q) ** 2 / (1 + q * q * 5) * k * 0.62, o = (j * N + i) * 3; d[o] += c[0] * f; d[o + 1] += c[1] * f; d[o + 2] += c[2] * f; }
  }
  // Ground height on a coarse grid (inverse warp is smooth), interpolated.
  const H = 129, h = new Float32Array(H * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < H; i++) { let x = x0 + S * i / (H - 1), z = x0 + S * j / (H - 1); const wx = x, wz = z; for (let k = 0; k < 4; k++) { const [a, b] = toWorld(x, z); x += wx - a; z += wz - b; } h[j * H + i] = groundY(x, z); }
  for (let j = 0, o = 0; j < N; j++) { const v = j / (N - 1) * (H - 1), b = Math.min(H - 2, v | 0), fv = v - b; for (let i = 0; i < N; i++, o++) { const u = i / (N - 1) * (H - 1), a = Math.min(H - 2, u | 0), fu = u - a, y = lerp(lerp(h[b * H + a], h[b * H + a + 1], fu), lerp(h[(b + 1) * H + a], h[(b + 1) * H + a + 1], fu), fv); for (let k = 0; k < 3; k++) out[o * 4 + k] = Math.min(255, d[o * 3 + k] * 200); out[o * 4 + 3] = (y + 20) / 60 * 255; } }
  const t = new THREE.DataTexture(out, N, N); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  U.uLampRect.value.set(x0, x0, 1 / S, 1 / S);
  return t;
}

// Signal controller: two-phase junctions with amber and all-red.
function signals(heads, parent) {
  const im = new THREE.InstancedMesh(new THREE.CircleGeometry(0.1, 14), new THREE.MeshBasicMaterial(), heads.length * 3), M4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  heads.forEach((h, i) => { for (let k = 0; k < 3; k++) im.setMatrixAt(i * 3 + k, M4.compose(v.set(h.x, h.y + 0.18 + k * 0.31, h.z), q.setFromAxisAngle(up, h.yaw), one)); });
  const on = ['#19ff6a', '#ffae1a', '#ff1a10'].map((c) => new THREE.Color(c).multiplyScalar(5)), off = ['#04160a', '#1a1003', '#1a0403'].map((c) => new THREE.Color(c));
  im.frustumCulled = false; parent.add(im);
  const G = 14, Y = 3, R = 2, T = 2 * (G + Y + R); let last = '';
  const state = (n, ax, t) => { const p = (((t + (n.i * 7 + n.j * 11)) % T) + (ax ? T / 2 : 0)) % T; return p < G ? 0 : p < G + Y ? 1 : 2; };
  return { state, update(t) { const k = Math.floor(t * 2); if (k === last) return; last = k; heads.forEach((h, i) => { const s = state(h.n, h.ax, t); for (let c = 0; c < 3; c++) im.setColorAt(i * 3 + c, s === c ? on[c] : off[c]); }); im.instanceColor.needsUpdate = true; } };
}
void phys; void BRIDGES; void EXT;
