// Collects static geometry into per-material, per-tile batches (one draw call
// each, frustum-culled) plus one shared triangle soup for the physics ground.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const TILE = 240;
class Batch {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.s = []; this.i = []; }
}
export class Mesher {
  constructor() { this.b = new Map(); this.pv = []; this.pi = []; this.inst = new Map(); }
  batch(mat, p) {
    const k = `${mat}|${Math.floor(p[0] / TILE)}|${Math.floor(p[2] / TILE)}`;
    let b = this.b.get(k);
    if (!b) this.b.set(k, (b = new Batch()));
    return b;
  }
  // Convex polygon, counter-clockwise seen from its visible side.
  poly(mat, pts, uvs, { col = [1, 1, 1], seed = 0, phys = false, up = false, anchor } = {}) {
    if (pts.length < 3) return;
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < pts.length; i++) { // Newell
      const a = pts[i], b = pts[(i + 1) % pts.length];
      nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    if (!isFinite(nx + ny + nz)) throw new Error('Bad polygon in ' + mat + ': ' + JSON.stringify(pts));
    const l = Math.hypot(nx, ny, nz) || 1;
    if (up && ny < 0) { pts = pts.slice().reverse(); uvs = uvs && uvs.slice().reverse(); nx = -nx; ny = -ny; nz = -nz; }
    nx /= l; ny /= l; nz /= l;
    if (mat) {
      const b = this.batch(mat, anchor || pts[0]), o = b.p.length / 3;
      pts.forEach((p, i) => {
        b.p.push(p[0], p[1], p[2]); b.n.push(nx, ny, nz); b.c.push(col[0], col[1], col[2]); b.s.push(seed);
        if (uvs) b.u.push(uvs[i][0], uvs[i][1]); else b.u.push(p[0] / 4, p[2] / 4);
      });
      for (let i = 1; i < pts.length - 1; i++) b.i.push(o, o + i, o + i + 1);
    }
    if (phys) {
      const o = this.pv.length / 3;
      for (const p of pts) this.pv.push(p[0], p[1], p[2]);
      for (let i = 1; i < pts.length - 1; i++) this.pi.push(o, o + i, o + i + 1);
    }
  }
  // Axis-aligned-in-local-frame box at a world position.
  box(mat, x, y, z, w, h, d, yaw = 0, o = {}) {
    const c = Math.cos(yaw), s = Math.sin(yaw), P = (a, b, e) => [x + a * c + e * s, y + b, z - a * s + e * c];
    const X = w / 2, Z = d / 2, k = o.uv ?? 0.25;
    const f = (a, b, e, g, U, V) => this.poly(mat, [a, b, e, g], [[0, 0], [U * k, 0], [U * k, V * k], [0, V * k]], { ...o, anchor: [x, y, z] });
    f(P(-X, 0, Z), P(X, 0, Z), P(X, h, Z), P(-X, h, Z), w, h);
    f(P(X, 0, -Z), P(-X, 0, -Z), P(-X, h, -Z), P(X, h, -Z), w, h);
    f(P(X, 0, Z), P(X, 0, -Z), P(X, h, -Z), P(X, h, Z), d, h);
    f(P(-X, 0, -Z), P(-X, 0, Z), P(-X, h, Z), P(-X, h, -Z), d, h);
    f(P(-X, h, Z), P(X, h, Z), P(X, h, -Z), P(-X, h, -Z), w, d);
    if (o.bottom) f(P(-X, 0, -Z), P(X, 0, -Z), P(X, 0, Z), P(-X, 0, Z), w, d);
  }
  put(kind, x, y, z, yaw = 0, scale = 1, color = null) {
    let a = this.inst.get(kind);
    if (!a) this.inst.set(kind, (a = []));
    a.push({ x, y, z, yaw, scale, color });
    return a.length - 1;
  }
  build(mats, parent, flags = {}) {
    for (const [k, b] of this.b) {
      const m = k.split('|')[0];
      if (!mats[m]) throw new Error('No material: ' + m);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(b.u, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(b.c, 3));
      if (flags[m]?.seed) g.setAttribute('aSeed', new THREE.Float32BufferAttribute(b.s, 1));
      g.setIndex(b.i);
      const o = new THREE.Mesh(g, mats[m]), f = flags[m] || {};
      o.castShadow = f.cast ?? true; o.receiveShadow = true;
      o.layers.mask = f.layers ?? 1;
      if (f.order) o.renderOrder = f.order;
      o.matrixAutoUpdate = false;
      parent.add(o);
    }
    this.b.clear();
  }
  // kinds: name -> [{geo, mat, cast, layers}], split into spatial tiles for culling.
  buildInstances(kinds, parent, tile = 420) {
    const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), M = new THREE.Matrix4(), v = new THREE.Vector3(), s = new THREE.Vector3(), C = new THREE.Color();
    const out = {};
    for (const [k, list] of this.inst) {
      if (!kinds[k]) throw new Error('No instance kind: ' + k);
      const tiles = new Map();
      list.forEach((e, i) => { const t = kinds[k][0].tile ?? tile, id = `${Math.floor(e.x / t)}|${Math.floor(e.z / t)}`; if (!tiles.has(id)) tiles.set(id, []); tiles.get(id).push(i); });
      out[k] = list.map(() => []);
      for (const ids of tiles.values()) for (const part of kinds[k]) {
        const im = new THREE.InstancedMesh(part.geo, part.mat, ids.length);
        ids.forEach((id, n) => {
          const e = list[id];
          M.compose(v.set(e.x, e.y, e.z), q.setFromAxisAngle(up, e.yaw), Array.isArray(e.scale) ? s.set(...e.scale) : s.setScalar(e.scale));
          im.setMatrixAt(n, M);
          if (part.tint) im.setColorAt(n, C.set(e.color || '#fff'));
          out[k][id].push([im, n]);
        });
        im.castShadow = part.cast ?? true; im.receiveShadow = true;
        im.layers.mask = part.layers ?? 1;
        im.computeBoundingSphere();
        im.matrixAutoUpdate = false;
        parent.add(im);
      }
    }
    return out;
  }
}
export const merge = (list) => mergeGeometries(list.map((g) => { g = g.index ? g.toNonIndexed() : g; for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(a)) g.deleteAttribute(a); return g; }));
