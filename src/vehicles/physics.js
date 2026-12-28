// Vehicle dynamics on a Rapier rigid body: ray-cast suspension with anti-roll
// bars, combined-slip tyres, a geared drivetrain with clutch, aero, ABS/TC.
import { clamp, lerp, damp, pchip } from '../core/util.js';

const G = 9.81;
const qv = (q, x, y, z) => { // rotate vector by quaternion
  const tx = 2 * (q.y * z - q.z * y), ty = 2 * (q.z * x - q.x * z), tz = 2 * (q.x * y - q.y * x);
  return { x: x + q.w * tx + q.y * tz - q.z * ty, y: y + q.w * ty + q.z * tx - q.x * tz, z: z + q.w * tz + q.x * ty - q.y * tx };
};
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const norm = (a) => { const l = Math.hypot(a.x, a.y, a.z) || 1; return { x: a.x / l, y: a.y / l, z: a.z / l }; };
// Normalised tyre curve: linear build-up, peak at slip 1, gentle fall-off when sliding.
const tyre = (s) => (s < 1 ? s * (1.9 - 1.3 * s * s + 0.4 * s ** 4) / 1.0 : 0.80 + 0.20 * Math.exp(-(s - 1) * 0.9));

export class Vehicle {
  constructor(RAPIER, world, car, groups) {
    this.R = RAPIER; this.world = world; this.car = car; this.groups = groups;
    const p = (this.p = car.spec.perf), w = car.wheels, zf = w[0].z, zr = w[2].z, wb = (this.wb = zf - zr), b = car.bounds;
    const L = b.max.z - b.min.z, Wd = Math.abs(w[0].x) * 2 + 0.24, m = p.mass;
    this.com = { x: 0, y: p.cg, z: zr + wb * p.bias };
    const I = { x: m / 12 * (1.3 + L * L) * 0.92, y: m / 12 * (Wd * Wd + L * L) * 0.92, z: m * 0.36 };
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setAdditionalMassProperties(m, this.com, I, { x: 0, y: 0, z: 0, w: 1 }).setCcdEnabled(true).setCanSleep(false).setAngularDamping(0.05));
    const zc = (b.max.z + b.min.z) / 2, col = (hx, hy, hz, y, z) => world.createCollider(RAPIER.ColliderDesc.roundCuboid(hx - 0.06, hy - 0.06, hz - 0.06, 0.06).setTranslation(0, y, z).setDensity(0).setFriction(0.25).setRestitution(0.12).setCollisionGroups(groups.car), this.body);
    this.cols = [col(Wd / 2, 0.25, L / 2 - 0.03, 0.47, zc), col(Wd * 0.36, 0.22, L * 0.27, 0.95, zc - 0.15)];
    this.torque = pchip(p.torque);
    this.wheels = w.map((q) => {
      const share = (q.axle ? 1 - p.bias : p.bias) * m / 2, om = 2 * Math.PI * (q.axle ? 2.35 : 2.2);
      return { ...q, k: share * om * om, c: 2 * share * om * 0.42, st: G / (om * om), om: 0, rot: 0, y0: q.y, cy: q.y, comp: 0, load: share * G, slip: 0, side: 0, ground: false, steer: 0 };
    });
    this.reset0();
  }
  reset0() { Object.assign(this, { gear: 1, rpm: this.p.idle, steer: 0, shiftT: 0, boost: 0, speed: 0, throttle: 0, brake: 0, hand: 0, revT: 0, health: 1, fuel: this.fuel ?? 1, lastV: null, hit: 0, slipMax: 0, acc: { x: 0, z: 0 }, dist: 0 }); }
  place(x, y, z, yaw) {
    const b = this.body;
    b.setTranslation({ x, y: y + 0.03, z }, true); b.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
    b.setLinvel({ x: 0, y: 0, z: 0 }, true); b.setAngvel({ x: 0, y: 0, z: 0 }, true);
    for (const w of this.wheels) { w.om = 0; w.comp = w.st; w.cy = w.y0; }
    const h = this.health; this.reset0(); this.health = h;
  }

  step(dt, input, env) {
    const b = this.body, p = this.p, q = b.rotation(), t = b.translation(), v = b.linvel(), av = b.angvel(), m = p.mass;
    const up = qv(q, 0, 1, 0), fw = qv(q, 0, 0, 1), rt = qv(q, -1, 0, 0), cl = qv(q, this.com.x, this.com.y, this.com.z), cg = { x: t.x + cl.x, y: t.y + cl.y, z: t.z + cl.z };
    const vf = dot(v, fw), spd = Math.hypot(v.x, v.y, v.z);
    this.speed = vf;
    // Impacts show up as velocity jumps no tyre could produce.
    if (this.lastV) { const d = Math.hypot(v.x - this.lastV.x, (v.y - this.lastV.y) * 0.5, v.z - this.lastV.z); if (d > 0.9) { this.hit = Math.max(this.hit, d); if (d > 2) this.health = Math.max(0.05, this.health - (d - 2) * 0.014); } }
    // Driver: S brakes, then selects reverse once stopped.
    let th = input.throttle, br = input.brake;
    const rev = this.gear === -1;
    if (!rev && br > 0.1 && th < 0.1 && vf < 0.6) { this.revT += dt; if (this.revT > 0.18) { this.gear = -1; this.revT = 0; } } else if (rev && th > 0.1 && vf > -0.8) this.gear = 1; else this.revT = 0;
    if (this.gear === -1) [th, br] = [br, th];
    if (this.fuel <= 0) th = 0;
    this.throttle = th; this.brake = br; this.hand = input.hand;

    // Speed-sensitive steering: full lock when parking, about peak slip at speed.
    const mu = p.grip * env.grip, av2 = Math.max(1, Math.abs(vf));
    const maxS = Math.min(p.steer, Math.atan(this.wb * mu * G / (av2 * av2)) + 0.115), target = input.steer * maxS;
    const rate = (Math.abs(input.steer) < 0.05 || input.steer * this.steer < 0 ? 5.2 : 3.0) * lerp(1, 0.55, clamp(spd / 70)) * (input.analog ? 2 : 1);
    this.steer += clamp(target - this.steer, -rate * dt * p.steer * 1.6, rate * dt * p.steer * 1.6);

    // Suspension.
    const W = this.wheels, filt = this.groups.wheelRay;
    for (const w of W) {
      const top = w.r + 0.36, o = qv(q, w.x, top, w.z), O = { x: t.x + o.x, y: t.y + o.y, z: t.z + o.z }, max = top + 0.13;
      const hit = this.world.castRayAndGetNormal(new this.R.Ray(O, { x: -up.x, y: -up.y, z: -up.z }), max, true, undefined, filt, undefined, b);
      const pc = w.comp;
      if (hit && dot(hit.normal, up) > 0.35) {
        const d = hit.timeOfImpact; w.ground = true; w.n = hit.normal;
        w.cy = clamp(top - d + w.r, w.y0 - 0.13, w.y0 + 0.11);
        w.comp = w.st + (top - d + w.r - w.y0);
        w.pt = { x: O.x - up.x * d, y: O.y - up.y * d, z: O.z - up.z * d };
      } else { w.ground = false; w.cy = Math.max(w.y0 - 0.12, w.cy - dt * 1.5); w.comp = 0; w.load = 0; }
      w.cv = clamp((w.comp - pc) / dt, -3, 3);
    }
    let Fx = 0, Fy = 0, Fz = 0, Tx = 0, Ty = 0, Tz = 0;
    const apply = (f, at) => { Fx += f.x; Fy += f.y; Fz += f.z; const r = { x: at.x - cg.x, y: at.y - cg.y, z: at.z - cg.z }, c = cross(r, f); Tx += c.x; Ty += c.y; Tz += c.z; };
    for (let a = 0; a < 4; a += 2) {
      const l = W[a], r = W[a + 1], arb = (l.comp - r.comp) * l.k * (a ? 0.55 : 0.75);
      for (const [w, s] of [[l, 1], [r, -1]]) if (w.ground) { const stop = Math.max(0, w.comp - w.st - 0.075) * w.k * 6; w.load = clamp(w.k * w.comp + w.c * w.cv + arb * s + stop, 0, m * G * 1.6); }
    }

    // Drivetrain.
    const drv = W.filter((w) => p.drive === 'AWD' || w.axle === 1), sh = (w) => (p.drive === 'AWD' ? (w.axle ? 1 - p.split : p.split) / 2 : 0.5);
    let om = 0; for (const w of drv) om += w.om * sh(w);
    const ratio = (this.gear === -1 ? -p.reverse : p.gears[this.gear - 1]) * p.final, wr = Math.abs(om * ratio) * 9.549;
    this.shiftT = Math.max(0, this.shiftT - dt);
    const launch = lerp(p.idle, Math.min(4200, p.red * 0.55), th), rpmT = Math.max(p.idle, wr, wr < launch && this.gear !== 0 ? launch * (th > 0.05 ? 1 : 0) : 0);
    this.rpm = Math.min(p.red * 1.02, damp(this.rpm, rpmT, 18, dt));
    this.boost = damp(this.boost, th, th > this.boost ? lerp(12, 2.4, p.turbo) : 6, dt);
    let Te = 0;
    if (this.shiftT <= 0 && wr < p.red) Te = this.torque(this.rpm) * p.nm * th * lerp(1, this.boost, p.turbo * 0.7) * (0.55 + 0.45 * this.health) * 0.92;
    if (th < 0.05 && wr > p.idle * 1.3) Te = -p.nm * 0.085 * (wr / p.red + 0.3) * Math.sign(om * ratio);
    if (env.tc && th > 0) { let s = 0; for (const w of drv) s = Math.max(s, w.kap * Math.sign(ratio)); Te *= clamp(1 - (s - 0.13) * 5, 0.12, 1); }
    if (this.gear > 0 && this.shiftT <= 0) {
      const up1 = this.gear < p.gears.length, spun = drv.some((w) => (w.kap || 0) > 0.35);
      if (input.shift) { if (input.shift > 0 && up1) this.shift(1); else if (input.shift < 0 && this.gear > 1 && wr * p.gears[this.gear - 2] / p.gears[this.gear - 1] < p.red) this.shift(-1); } else if (!env.manual) {
        const upAt = p.red * lerp(0.52, 0.965, th), dn = this.gear > 1 ? wr * p.gears[this.gear - 2] / p.gears[this.gear - 1] : 9e9;
        if (up1 && wr > upAt && !spun && input.throttle >= 0) this.shift(1); else if (dn < p.red * lerp(0.34, 0.72, Math.max(th, br * 0.8))) this.shift(-1);
      } else if (this.gear > 1 && wr < p.idle * 1.05) this.shift(-1);
    }
    this.fuel = Math.max(0, this.fuel - (0.00002 + 0.00042 * th * this.rpm / p.red) * dt);

    // Tyres. Wheel spin is integrated in short sub-steps because it is stiff.
    const inertia = 1.5 + (drv.length === 4 ? 0.10 : 0.2) * ratio * ratio * 0.04;
    this.slipMax = 0;
    for (const w of W) {
      const isD = drv.includes(w), st = w.axle ? 0 : this.steer * (1 + 0.06 * Math.sign(this.steer) * w.sx * Math.min(1, Math.abs(this.steer) * 2)), mate = W[w.axle * 2 + (w.sx > 0 ? 1 : 0)];
      w.steer = st;
      let Tdrv = isD ? Te * ratio * sh(w) - clamp((w.om - mate.om) * 55, -650, 650) : 0;
      let Tb = br * p.brake * m * G * w.r * (w.axle ? 0.19 : 0.31);
      if (env.abs && Math.abs(vf) > 3 && (w.kap || 0) * Math.sign(vf) < -0.12) Tb *= 0.25;
      if (w.axle) Tb += this.hand * m * G * w.r * 0.55;
      if (!w.ground) { w.om += Tdrv / inertia * dt; w.om -= clamp(w.om, -Tb / 1.5 * dt - 0.02, Tb / 1.5 * dt + 0.02); w.kap = 0; w.slip = 0; w.rot += w.om * dt; continue; }
      const s = Math.sin(st), c = Math.cos(st), hd = { x: fw.x * c - rt.x * s, y: fw.y * c - rt.y * s, z: fw.z * c - rt.z * s }, n = w.n;
      const sd = norm(cross(hd, n)), f = norm(cross(n, sd));
      const r = { x: w.pt.x - cg.x, y: w.pt.y - cg.y, z: w.pt.z - cg.z }, wv = cross(av, r), V = { x: v.x + wv.x, y: v.y + wv.y, z: v.z + wv.z };
      const vx = dot(V, f), vy = dot(V, sd), N = w.load, ref = Math.max(Math.abs(vx), 2.2);
      const MU = mu * (w.axle ? 1.03 : 1) * (1 - 0.05 * clamp((N / (m * G / 4)) - 1, -1, 1.5)), kp = 0.10, ap = 0.135;
      let fx = 0, fy = 0;
      const sub = 6, h = dt / sub;
      for (let i = 0; i < sub; i++) {
        const kap = clamp((w.om * w.r - vx) / ref, -3, 3), al = Math.atan(vy / ref), sx = kap / kp, sy = al / ap, rho = Math.hypot(sx, sy) || 1e-6, F = MU * N * tyre(rho) / rho;
        const x = F * sx, y = -F * sy; fx += x / sub; fy += y / sub; w.kap = kap; w.alpha = al; w.rho = rho;
        w.om += (Tdrv - x * w.r) / inertia * h;
        const d = Tb / inertia * h; w.om = Math.abs(w.om) <= d ? 0 : w.om - Math.sign(w.om) * d;
      }
      const mw = N / G, lim = mw * Math.abs(vy) / dt * 0.45; fy = clamp(fy, -lim - 1, lim + 1); // never push past rest
      if (Math.abs(vx) < 2.2) { const lx = mw * Math.abs(w.om * w.r - vx) / dt * 0.45; fx = clamp(fx, -lx - 1, lx + 1); }
      fx -= clamp(vx, -1, 1) * N * 0.013; // rolling resistance
      w.slip = clamp((w.rho - 0.95) * 0.7, 0, 1.6) * (Math.hypot(vx, vy) > 1.5 || Math.abs(w.om * w.r) > 3 ? 1 : 0);
      this.slipMax = Math.max(this.slipMax, w.slip);
      apply({ x: n.x * N + f.x * fx + sd.x * fy, y: n.y * N + f.y * fx + sd.y * fy, z: n.z * N + f.z * fx + sd.z * fy }, { x: w.pt.x + up.x * 0.03, y: w.pt.y + up.y * 0.03, z: w.pt.z + up.z * 0.03 });
      w.rot += w.om * dt;
    }
    // Aero.
    const kd = 0.6 * p.cda * spd, dn = 0.6 * p.down * vf * vf; Fx -= v.x * kd + up.x * dn; Fy -= v.y * kd + up.y * dn; Fz -= v.z * kd + up.z * dn;
    if (env.esc) { const y = dot(av, up), want = vf * Math.tan(this.steer) / this.wb, e = clamp(want, -mu * G / av2, mu * G / av2) - y, g = clamp(spd / 12) * (1 - this.hand); Ty += e * m * 1.1 * g * up.y; }
    if (th < 0.05 && br < 0.05 && spd < 0.25) { Fx -= v.x * m * 12; Fz -= v.z * m * 12; } // settle at rest
    b.applyImpulse({ x: Fx * dt, y: Fy * dt, z: Fz * dt }, true);
    b.applyTorqueImpulse({ x: Tx * dt, y: Ty * dt, z: Tz * dt }, true);
    this.lastV = { x: v.x + Fx / m * dt, y: v.y + (Fy / m - G) * dt, z: v.z + Fz / m * dt };
    this.acc = { x: (Fx * rt.x + Fz * rt.z) / m, z: (Fx * fw.x + Fz * fw.z) / m };
    this.dist += Math.abs(vf) * dt;
  }
  shift(d) { this.gear += d; this.shiftT = this.p.shift; this.shifted = d; }
}
