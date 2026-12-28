// Wheels: grooved tyre, drop-centre rim, sculpted spokes, drilled disc, caliper.
// Built around the X axis (axle), outer face towards +X.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const lathe = (pts, seg = 56) => {
  const g = new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p[0], p[1])), seg);
  g.rotateZ(-Math.PI / 2); // Y axis -> +X axis
  return g;
};

// Swept spoke. Functions of k in 0..1 (hub -> rim).
function spoke({ r0, r1, ang, wid, x, th, n = 10 }, a0) {
  const pos = [], idx = [], S = [[-1, 0], [-0.72, 1], [0.72, 1], [1, 0], [0.8, -1], [-0.8, -1]];
  for (let i = 0; i <= n; i++) {
    const k = i / n, r = r0 + (r1 - r0) * k, a = a0 + ang(k), w = wid(k) / 2, X = x(k), t = th(k) / 2;
    for (const [sx, sy] of S) {
      const b = a + sx * w / r;
      pos.push(X + (sy > 0 ? t * 0.6 : sy < 0 ? -t : 0), Math.cos(b) * r, Math.sin(b) * r);
    }
  }
  const m = S.length;
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
    const p = i * m + j, q = i * m + (j + 1) % m;
    idx.push(p, p + m, q, q, p + m, q + m);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const f = g.toNonIndexed();
  f.computeVertexNormals();
  f.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(f.attributes.position.count * 2), 2));
  return f;
}

const STYLES = {
  y5: (R, x) => spread(5, (a) => [
    { r0: 0.045, r1: R * 0.56, ang: () => a, wid: (k) => 0.062 - 0.012 * k, x: (k) => x(k * 0.56), th: () => 0.045 },
    { r0: R * 0.52, r1: R, ang: (k) => a + 0.30 * k, wid: (k) => 0.036 - 0.004 * k, x: (k) => x(0.52 + 0.48 * k), th: () => 0.036 },
    { r0: R * 0.52, r1: R, ang: (k) => a - 0.30 * k, wid: (k) => 0.036 - 0.004 * k, x: (k) => x(0.52 + 0.48 * k), th: () => 0.036 }]),
  split5: (R, x) => spread(5, (a) => [-1, 1].map((s) => ({ r0: 0.05, r1: R, ang: (k) => a + s * (0.30 - 0.12 * k), wid: (k) => 0.030 + 0.006 * k, x, th: () => 0.040 }))),
  mesh10: (R, x) => spread(10, (a) => [-1, 1].map((s) => ({ r0: 0.055, r1: R, ang: (k) => a + s * 0.17 * k, wid: (k) => 0.024 - 0.003 * k, x, th: () => 0.032 }))),
  twist10: (R, x) => spread(10, (a) => [{ r0: 0.05, r1: R, ang: (k) => a + 0.34 * k * k, wid: (k) => 0.028 + 0.012 * k, x, th: () => 0.036 }]),
  turbine: (R, x) => spread(16, (a) => [{ r0: 0.06, r1: R, ang: (k) => a + 0.42 * k, wid: (k) => 0.020 + 0.030 * k, x, th: (k) => 0.030 - 0.012 * k }]),
  multi7: (R, x) => spread(7, (a) => [-1, 1].map((s) => ({ r0: 0.05, r1: R, ang: (k) => a + s * (0.24 - 0.10 * k), wid: (k) => 0.026, x, th: () => 0.038 }))),
};
const spread = (n, f) => Array.from({ length: n }, (_, i) => f(i / n * Math.PI * 2)).flat();

export function buildWheel(style, rimR, tireR, width) {
  const w = width / 2, s = tireR - rimR;
  // Tyre with four circumferential grooves.
  const prof = [[rimR - 0.012, -w * 0.80], [rimR + 0.006, -w * 0.90], [rimR + s * 0.45, -w * 1.0], [rimR + s * 0.8, -w * 0.965], [tireR - 0.007, -w * 0.86], [tireR - 0.001, -w * 0.74]];
  for (const g of [-0.45, -0.15, 0.15, 0.45]) prof.push([tireR, w * (g - 0.045)], [tireR - 0.007, w * (g - 0.03)], [tireR - 0.007, w * (g + 0.03)], [tireR, w * (g + 0.045)]);
  prof.push(...prof.slice(0, 6).reverse().map(([r, y]) => [r, -y]));
  const tire = lathe(prof, 60);
  const lip = w * 0.86;
  const barrel = lathe([[rimR - 0.03, -lip], [rimR, -lip * 0.98], [rimR - 0.035, -lip * 0.6], [rimR - 0.04, lip * 0.35], [rimR - 0.016, lip * 0.80], [rimR - 0.008, lip * 0.96], [rimR + 0.004, lip * 1.0], [rimR + 0.004, lip * 0.9]], 60);
  const face = (k) => lip * 0.93 - 0.045 * (1 - k) ** 1.4 - 0.004; // concave
  const parts = STYLES[style](rimR - 0.012, face).map((p) => spoke(p, 0));
  const hub = lathe([[0, face(0) + 0.018], [0.03, face(0) + 0.017], [0.034, face(0) + 0.006], [0.072, face(0.1) + 0.004], [0.078, face(0) - 0.05], [0, face(0) - 0.05]], 28).toNonIndexed();
  const nuts = Array.from({ length: 5 }, (_, i) => {
    const g = new THREE.CylinderGeometry(0.009, 0.009, 0.02, 6).toNonIndexed();
    g.rotateZ(-Math.PI / 2);
    g.translate(face(0) + 0.010, Math.cos(i * 1.2566) * 0.052, Math.sin(i * 1.2566) * 0.052);
    return g;
  });
  const rim = mergeGeometries([barrel.toNonIndexed(), ...parts, hub, ...nuts]);
  const dR = rimR * 0.80;
  const disc = lathe([[0.07, 0.012], [dR, 0.014], [dR, -0.014], [0.07, -0.014]], 48);
  // Caliper: an arc-shaped block hugging the rear of the disc.
  const sh = new THREE.Shape();
  sh.absarc(0, 0, dR + 0.022, -0.5, 0.5, false);
  sh.absarc(0, 0, dR * 0.66, 0.44, -0.44, true);
  const cal = new THREE.ExtrudeGeometry(sh, { depth: 0.085, bevelEnabled: true, bevelSize: 0.007, bevelThickness: 0.007, bevelSegments: 2, curveSegments: 10 });
  cal.translate(0, 0, -0.0425);
  cal.rotateY(Math.PI / 2); // extrude axis -> X, arc now points along -Z (rearwards)
  return { tire, rim, disc, cal, discX: lip * 0.15 };
}
