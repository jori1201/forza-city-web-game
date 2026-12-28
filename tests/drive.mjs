// Drives the real car in the real city, headless: node dev/play.mjs <out> tests/drive.mjs q=low
export default async ({ page }) => {
  const part = process.env.PART || 'all';
  const r = await page.evaluate((part) => {
    const T0 = performance.now(), ON = (n) => part === 'all' || part === n;
    const f = __fc, v = f.v, R = {}; f.setMode('drive');
    const zero = () => Object.assign(f.input.s, { throttle: 0, brake: 0, steer: 0, hand: 0 }), run = (s, c, each) => { zero(); Object.assign(f.input.s, c); const n = s * 120; for (let i = 0; i < n; i++) { f.step(1 / 120); if (each?.(i / 120) === true) return i / 120; } return null; };
    const kmh = () => v.speed * 3.6, pos = () => ({ ...v.body.translation() }), D = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), yaw = () => { const q = v.body.rotation(); return Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.x * q.x)); };
    // A private flat pad high above the city for repeatable figures.
    const RP = v.R, pad = f.world.createCollider(RP.ColliderDesc.cuboid(3000, 1, 3000).setTranslation(0, 299, 0).setCollisionGroups(((1 << 16) | 0xffff) >>> 0)); f.world.step();
    const start = () => { v.health = 1; v.place(0, 300, -2500, 0); run(1, {}); };
    if (ON('perf')) {
    start(); R.t100 = run(12, { throttle: 1 }, () => kmh() >= 100); R.t200 = R.t100 + run(20, { throttle: 1 }, () => kmh() >= 200); run(24, { throttle: 1 }); R.top = kmh(); R.gearTop = v.gear;
    start(); run(12, { throttle: 1 }, () => kmh() >= 100); let a = pos(); run(8, { brake: 1 }, () => kmh() < 1); R.brake100m = D(a, pos());
    start(); run(1.2, { brake: 1 }); run(2, { brake: 1 }); R.reverse = kmh(); R.revGear = v.gear;
    start(); run(12, { throttle: 1 }, () => kmh() >= 80); let y = yaw(), mg = 0; run(1.5, { steer: 1, throttle: 0.3 }, () => { mg = Math.max(mg, Math.abs(v.acc.x)); }); R.leftYaw = yaw() - y; R.latG = mg / 9.81; 
    start(); run(12, { throttle: 1 }, () => kmh() >= 70); y = yaw(); f.env.esc = true; run(1.3, { steer: 1, hand: 1 }); R.handYaw = yaw() - y;
    for (const g of [1, 0.7]) { f.env.grip = g; start(); run(12, { throttle: 1 }, () => kmh() >= 100); a = pos(); run(12, { brake: 1 }, () => kmh() < 1); R['brakeGrip' + g] = D(a, pos()); } f.env.grip = 1;
    }
    f.world.removeCollider(pad, true); f.world.step();
    // Head-on into a building: must stop, stay upright, take damage.
    const n = f.nearestLane(5, 130); R.crash = [];
    if (ON('perf')) for (const [x, z] of [[5, 130], [-100, -420], [200, 130], [-360, 60]]) {
      const m = f.nearestLane(x, z); let best = null; for (let i = 0; i < 48; i++) { const a = i / 48 * 6.283, h = f.world.castRayAndGetNormal(new RP.Ray({ x: m.x, y: m.y + 0.7, z: m.z }, { x: Math.sin(a), y: 0, z: Math.cos(a) }), 90, true, undefined, ((0xffff << 16) | 1) >>> 0, undefined, v.body); if (h && h.timeOfImpact > 12 && Math.abs(h.normal.y) < 0.1) { const c = -(h.normal.x * Math.sin(a) + h.normal.z * Math.cos(a)); if (!best || c > best.c) best = { a, c, d: h.timeOfImpact }; } }
      v.health = 1; v.place(m.x, m.y, m.z, best.a); let hit = 0, vm = 0; run(6, { throttle: 1 }, () => { vm = Math.max(vm, kmh()); hit = Math.max(hit, v.hit); }); v.hit = 0; const b = v.body.rotation(); R.crash.push({ wall: best.d, moved: D(m, pos()), vmax: vm, after: kmh(), hit, health: v.health, up: 1 - 2 * (b.x * b.x + b.z * b.z), dy: pos().y - m.y });
    }
    if (ON('tour')) {
    const SEC = 900, rnd0 = +(new URLSearchParams(location.search).get('seed') || 7); v.health = 1; let L = n.lane, s = n.s, off = 0, worst = 0, fall = 0, tilt = 1, dist = 0, hits = 0, tun = 0, q = {}, seen = new Set(), last = pos(), rnd = rnd0, path = L.path, isC = false, bad = [];
    const conn = (l) => l.next || l.conns || l.out || []; v.place(n.x, n.y, n.z, n.yaw); R.laneKeys = Object.keys(L).join();
    for (let i = 0; i < SEC * 120; i++) {
      if (i % 4 === 0) {
        const p = pos(); dist += D(p, last); last = p; 
        for (let k = 0; k < 20 && s < path.len; k++) { const e = path.at(s, q); if (Math.hypot(e.x - p.x, e.z - p.z) > Math.max(5, v.speed * 0.42)) break; s += 0.5; }
        if (s >= path.len) { if (isC) { L = L.to; path = L.path; isC = false; } else { const c = conn(L); if (!c.length) { bad.push('dead'); break; } rnd = (rnd * 16807) % 2147483647; L = c[rnd % c.length]; path = L.path; isC = !!L.to; } s = 0; seen.add(f.city.net.lanes.indexOf(L)); }
        const e = path.at(Math.min(s, path.len), q), yw = yaw(), ang = Math.atan2(e.x - p.x, e.z - p.z) - yw, a = Math.atan2(Math.sin(ang), Math.cos(ang)); const err = Math.abs(p.y - e.y); worst = Math.max(worst, err); if (p.y < -12) fall++;
        const want = (isC ? 26 : 62) - Math.min(30, Math.abs(a) * 60), near = path.len - s < 22 && !isC ? 30 : want; zero(); f.input.s.steer = Math.max(-1, Math.min(1, a * 2.4)); const dv = Math.min(want, near) - kmh(); f.input.s.throttle = Math.max(0, Math.min(0.7, dv * 0.12)); f.input.s.brake = kmh() > 3 ? Math.max(0, Math.min(1, -dv * 0.06)) : 0;
        const b = v.body.rotation(); tilt = Math.min(tilt, 1 - 2 * (b.x * b.x + b.z * b.z)); if (v.hit > 0) { hits++; if (bad.length < 6) bad.push([v.hit.toFixed(1), p.x | 0, p.y | 0, p.z | 0].join(' ')); v.hit = 0; }
      }
      f.step(1 / 120); if (!isFinite(v.speed)) { bad.push('NaN'); break; }
    }
    R.tour = { km: dist / 1000, lanes: seen.size, worstY: worst, fall, minUp: tilt, hits, health: v.health, bad };
    }
    R.ms = performance.now() - T0;
    return R;
  }, part);
  console.log(JSON.stringify(r, (k, v) => (typeof v === 'number' ? +v.toFixed(2) : v), 1));
};
