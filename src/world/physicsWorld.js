// Static colliders for the whole city. Rapier refreshes its scene query tree on
// every step, so thousands of loose colliders are slow: everything is baked into
// two triangle meshes instead (drivable ground, and obstacles).
export const grp = (member, filter) => ((member << 16) | filter) >>> 0;
export const GROUPS = { stat: grp(1, 0xffff), car: grp(2, 0xffff), wheelRay: grp(0xffff, 1) };
export function buildPhysics(R, city) {
  const w = new R.World({ x: 0, y: -9.81, z: 0 }); w.timestep = 1 / 120;
  const D = R.ColliderDesc, V = [], I = [];
  const prism = (pts, y0, y1) => { // outward-facing vertical prism
    let A = 0; pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; A += p[0] * q[1] - q[0] * p[1]; });
    if (A > 0) pts = pts.slice().reverse();
    const o = V.length / 3, n = pts.length; for (const [x, z] of pts) V.push(x, y0, z, x, y1, z);
    for (let i = 0; i < n; i++) { const a = o + i * 2, b = o + ((i + 1) % n) * 2; I.push(a, b, b + 1, a, b + 1, a + 1); }
    for (let i = 1; i < n - 1; i++) I.push(o + 1, o + i * 2 + 1, o + i * 2 + 3, o, o + i * 2 + 2, o + i * 2);
  };
  const box = (x, z, hx, hz, yaw, y0, y1) => { const c = Math.cos(yaw), s = Math.sin(yaw); prism([[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([a, b]) => [x + a * c + b * s, z - a * s + b * c]), y0, y1); };
  for (const h of city.col.hulls) prism(h.pts, h.y0, h.y1);
  for (const q of city.col.walls) { const dx = q.b[0] - q.a[0], dz = q.b[1] - q.a[1]; box((q.a[0] + q.b[0]) / 2, (q.a[1] + q.b[1]) / 2, q.t, Math.hypot(dx, dz) / 2, Math.atan2(dx, dz), q.y0, q.y1); }
  for (const b of city.col.boxes) box(b.x, b.z, b.hx, b.hz, b.yaw, b.y - b.hy, b.y + b.hy);
  w.createCollider(D.trimesh(city.phy.v, city.phy.i).setFriction(0.6).setCollisionGroups(GROUPS.stat));
  w.createCollider(D.trimesh(new Float32Array(V), new Uint32Array(I), R.TriMeshFlags?.FIX_INTERNAL_EDGES).setFriction(0.2).setCollisionGroups(GROUPS.stat));
  w.step();
  return w;
}
