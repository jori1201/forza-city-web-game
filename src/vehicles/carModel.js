// Assembles a complete drivable-quality car: skin, glass, lamps, aero, wheels, cabin.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { buildBody } from './carBody.js';
import { buildWheel } from './wheels.js';
import { buildInterior } from './interior.js';
import { std, phys } from '../gfx/materials.js';
import { canvas, tex } from '../gfx/canvas.js';

let shadowTex;
function blob() {
  if (shadowTex) return shadowTex;
  const [c, g] = canvas(128, 256);
  g.filter = 'blur(13px)'; g.fillStyle = '#000'; g.beginPath(); g.roundRect(24, 26, 80, 204, 22); g.fill();
  return (shadowTex = tex(c, { repeat: false }));
}

export function buildCar(spec, { quality = 1 } = {}) {
  const s = { ...spec, zF: spec.curves.W[0][0], zR: spec.curves.W.at(-1)[0] };
  const b = buildBody(s, { nu: quality > 0.6 ? 170 : 110, sub: quality > 0.6 ? 7 : 5, texW: quality > 0.6 ? 4096 : 2048 });
  // Fine details are authored in 2048-wide pixels; scale strokes for larger skins.
  const k = quality > 0.6 ? 2 : 1;
  if (k !== 1) for (const S of [b.body, b.front, b.rear]) for (const m of ['line', 'crease', 'glow', 'innerLine']) {
    const f = S[m].bind(S);
    S[m] = (p, w, ...r) => f(p, w * k, ...r);
  }
  spec.detail(b);

  const root = new THREE.Group(), T = { body: b.body.textures(), front: b.front.textures(), rear: b.rear.textures() };
  const paint = {};
  for (const n of ['body', 'front', 'rear']) {
    paint[n] = phys({
      map: T[n].map, roughnessMap: T[n].orm, metalnessMap: T[n].orm, normalMap: T[n].normal, normalScale: new THREE.Vector2(0.7, 0.7),
      metalness: 1, roughness: 1, clearcoat: 1, clearcoatRoughness: 0.025, alphaTest: 0.5, envMapIntensity: 1.15,
    }, { paint: true });
  }
  const skin = new THREE.Mesh(b.geo, [paint.body, paint.body, paint.front, paint.rear]);
  skin.castShadow = skin.receiveShadow = true;
  root.add(skin);

  // Inner skin: grilles and lamp housings, 45 mm behind the surface.
  const offset = (d) => {
    const g = b.geo.clone(), p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) - n.getX(i) * d, p.getY(i) - n.getY(i) * d, p.getZ(i) - n.getZ(i) * d);
    return g;
  };
  const inn = (t) => std({ map: t.inner, emissiveMap: t.emissive, emissive: '#ffffff', emissiveIntensity: 0, roughness: 0.42, metalness: 0.35, alphaTest: 0.5 });
  const I = { bf: inn(T.body), br: inn(T.body), f: inn(T.front), r: inn(T.rear) };
  root.add(new THREE.Mesh(offset(0.045), [I.bf, I.br, I.f, I.r]));
  // Headliner: the inside of the shell.
  const lin = std({ color: '#141416', roughness: 0.95, alphaMap: null, map: T.body.map, alphaTest: 0.5, side: THREE.BackSide });
  lin.color.set('#1b1b1e');
  const none = new THREE.MeshBasicMaterial({ visible: false });
  root.add(new THREE.Mesh(offset(0.012), [lin, lin, none, none]));
  // Glass.
  const gl = (t) => phys({ color: '#05080a', roughness: 0.02, metalness: 0, alphaMap: t.glass, alphaTest: 0.02, transparent: true, opacity: 0.52, envMapIntensity: 1.3, specularIntensity: 1, ior: 1.6, depthWrite: false }, { glass: true });
  const gb = gl(T.body);
  const glass = new THREE.Mesh(offset(0.003), [gb, gb, gl(T.front), gl(T.rear)]);
  glass.renderOrder = 5;
  root.add(glass);

  // --- solid parts, merged per material -------------------------------------
  const parts = { paint: [], black: [], chrome: [], mirror: [] };
  const push = (m, g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    g = g.index ? g.toNonIndexed() : g;
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
    for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(a)) g.deleteAttribute(a);
    parts[m].push(g);
  };
  const box = (w, h, d, r = 0.01) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
  const X = spec.extras, Wc = b.sec(s.zF)(4)[0], WcR = b.sec(s.zR)(4)[0];
  const planZ = (x, front) => { // outline of the nose / tail in plan
    x = Math.abs(x);
    const wc = front ? Wc : WcR, c = front ? spec.capF : spec.capR, z0 = front ? s.zF : s.zR, dir = front ? 1 : -1;
    if (x <= wc) return z0 + dir * c.d * 0.75 * (1 - (x / wc) ** (c.p || 2.5));
    for (let d = 0; d < 1; d += 0.01) if (b.sec(z0 - dir * d)(3)[0] >= x) return z0 - dir * d;
    return z0 - dir * 0.5;
  };
  const plan = (w, back, off, front) => {
    const sh = new THREE.Shape(), n = 28, dir = front ? 1 : -1;
    for (let i = 0; i <= n; i++) { const x = -w + 2 * w * i / n, z = planZ(x, front) + dir * off; i ? sh.lineTo(x, -z) : sh.moveTo(x, -z); }
    sh.lineTo(w, -(planZ(w, front) - dir * back)); sh.lineTo(-w, -(planZ(-w, front) - dir * back));
    return sh;
  };
  const slab = (sh, h, y) => { const g = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.004, bevelSegments: 1, curveSegments: 4 }); g.rotateX(-Math.PI / 2); g.translate(0, y, 0); return g; };
  push('black', slab(plan(X.splitter.w, 0.28, 0.018, true), 0.014, X.splitter.y));
  push('black', slab(plan(0.64, 0.30, -0.10, false), 0.012, X.diffuser.y));
  for (let i = 0; i < X.diffuser.fins; i++) {
    const x = (i / (X.diffuser.fins - 1) * 2 - 1) * 0.56;
    push('black', box(0.01, 0.075, 0.30, 0.004), x, X.diffuser.y - 0.025, s.zR + 0.19, -0.2);
  }
  for (const sx of [1, -1]) {
    push('black', box(0.05, 0.045, (spec.zf - spec.zr) - b.Rf - b.Rr - 0.05, 0.015), sx * (X.skirt - 0.05), 0.135, (spec.zf + spec.zr) / 2 + (b.Rr - b.Rf) / 2);
    // Door mirrors.
    const m = X.mirror, sg = new THREE.SphereGeometry(1, 26, 18);
    sg.scale(0.105, 0.062, 0.085);
    { const p = sg.attributes.position; for (let i = 0; i < p.count; i++) if (p.getZ(i) < -0.028) p.setZ(i, -0.028); sg.computeVertexNormals(); }
    push('paint', sg, sx * (m.x + 0.07), m.y, m.z, 0, sx * 0.14);
    const mg = new THREE.SphereGeometry(1, 22, 8); mg.scale(0.090, 0.050, 0.003);
    push('mirror', mg, sx * (m.x + 0.073), m.y, m.z - 0.029, 0, sx * 0.14);
    push('black', box(0.17, 0.020, 0.05, 0.008), sx * (m.x - 0.045), m.y - 0.062, m.z + 0.01, 0, 0, sx * 0.30);
    // Exhausts.
    for (const [x, y, r, stretch] of X.exhaust) {
      const pr = [[r, 0], [r, 0.10], [r * 0.92, 0.105], [r * 0.86, 0.10], [r * 0.84, 0]].map((p) => new THREE.Vector2(...p));
      const g = new THREE.LatheGeometry(pr, 30); g.scale(stretch, 1, 1); g.rotateX(-Math.PI / 2);
      push('chrome', g, sx * x, y, planZ(x, false) + 0.055);
      const d = new THREE.CircleGeometry(r * 0.85, 24); d.scale(stretch, 1, 1); d.rotateY(Math.PI);
      push('black', d, sx * x, y, planZ(x, false) + 0.03);
    }
  }
  const sp = X.spoiler;
  if (sp.type === 'lip') {
    const sh = new THREE.Shape(); sh.moveTo(0.10, -0.035); sh.quadraticCurveTo(0, 0, -0.075, 0.03); sh.lineTo(-0.078, 0.018); sh.quadraticCurveTo(0, -0.02, 0.10, -0.045);
    const g = new THREE.ExtrudeGeometry(sh, { depth: sp.w * 2, bevelEnabled: false, steps: 24, curveSegments: 8 });
    g.rotateY(-Math.PI / 2); g.translate(sp.w, 0, 0);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const u = Math.abs(p.getX(i)) / sp.w; p.setZ(i, p.getZ(i) + u * u * 0.10); p.setY(i, p.getY(i) - u ** 3 * 0.05); }
    g.computeVertexNormals();
    push('paint', g, 0, sp.y, sp.z);
  } else {
    const sh = new THREE.Shape(); sh.moveTo(0.13, -0.006); sh.quadraticCurveTo(0.12, 0.012, 0.06, 0.014); sh.quadraticCurveTo(-0.04, 0.014, -0.13, 0.026); sh.lineTo(-0.13, 0.020); sh.quadraticCurveTo(-0.02, -0.012, 0.13, -0.006);
    const g = new THREE.ExtrudeGeometry(sh, { depth: sp.w * 2, bevelEnabled: false, steps: 24, curveSegments: 8 });
    g.rotateY(-Math.PI / 2); g.translate(sp.w, 0, 0);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const u = Math.abs(p.getX(i)) / sp.w; p.setZ(i, p.getZ(i) + u * u * 0.09); p.setY(i, p.getY(i) - u ** 4 * 0.02); }
    g.computeVertexNormals();
    push('paint', g, 0, sp.y, sp.z);
    for (const sx of [1, -1]) {
      push('black', box(0.018, sp.y - sp.base + 0.05, 0.10, 0.006), sx * sp.w * 0.55, (sp.y + sp.base) / 2 - 0.015, sp.z + 0.04, 0.25);
      push('paint', box(0.012, 0.05, 0.25, 0.005), sx * sp.w, sp.y - 0.018, sp.z + 0.09);
    }
  }
  // Arch lips following the actual skin, and dark liners behind them.
  for (const sx of [1, -1]) for (const [z0, R, rT] of [[spec.zf, b.Rf, spec.tire.rf], [spec.zr, b.Rr, spec.tire.rr]]) {
    const pts = b.archPts(z0, R).map((p) => new THREE.Vector3(p.x * sx - sx * 0.004, p.y, p.z));
    push('paint', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.008, 6, false));
    const xo = pts[Math.floor(pts.length / 2)].x, L = 0.42;
    const g = new THREE.CylinderGeometry(R + 0.012, R + 0.012, L, 40, 1, true, 0, Math.PI * 2);
    g.rotateZ(Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) < -rT + 0.14) p.setY(i, -rT + 0.14);
    push('black', g, xo - sx * (L / 2 + 0.03), rT, z0);
    const d = new THREE.CircleGeometry(R + 0.012, 30); d.rotateY(sx * Math.PI / 2);
    { const q = d.attributes.position; for (let i = 0; i < q.count; i++) if (q.getY(i) < -rT + 0.14) q.setY(i, -rT + 0.14); }
    push('black', d, xo - sx * (L + 0.02), rT, z0);
  }
  // Wipers, floor pan, projector lenses.
  {
    const z = spec.cowl + 0.07;
    for (const x of [0.42, -0.12]) push('black', box(0.52, 0.010, 0.014, 0.004), x - 0.05, b.sec(z)(7.2)[1] + 0.012, z + 0.01, 0, 0.10, 0.02);
    const sh = new THREE.Shape(), n = 30, ed = [];
    for (let i = 0; i <= n; i++) { const zz = s.zF - 0.05 - (s.zF - s.zR - 0.1) * i / n; ed.push([b.sec(zz)(0.3)[0] - 0.03, zz]); }
    // Pinch the pan around the wheels so tyres are not swallowed by it.
    for (const e of ed) if (Math.abs(e[1] - spec.zf) < b.Rf + 0.05 || Math.abs(e[1] - spec.zr) < b.Rr + 0.05) e[0] = 0.55;
    ed.forEach((e, i) => (i ? sh.lineTo(e[0], -e[1]) : sh.moveTo(e[0], -e[1])));
    ed.slice().reverse().forEach((e) => sh.lineTo(-e[0], -e[1]));
    push('black', slab(sh, 0.02, 0.125));
  }
  const M = {
    paint: phys({ metalness: 0.55, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.025, envMapIntensity: 1.15 }),
    black: std({ color: '#0b0b0d', roughness: 0.55, metalness: 0.1, side: THREE.DoubleSide }),
    chrome: std({ color: '#8f9194', roughness: 0.18, metalness: 1 }),
    mirror: std({ color: '#c3ccd4', roughness: 0.02, metalness: 1 }),
  };
  for (const n of Object.keys(parts)) {
    const m = new THREE.Mesh(mergeGeometries(parts[n]), M[n]);
    m.castShadow = true; m.receiveShadow = true;
    root.add(m);
  }

  // --- wheels ---------------------------------------------------------------
  const W = spec.wheel, tr = spec.tire;
  const rimM = std({ color: W.color, roughness: 0.28, metalness: 0.9 }), tireM = std({ color: '#121213', roughness: 0.88 });
  const discM = std({ color: '#8b8d90', roughness: 0.35, metalness: 1 }), calM = phys({ color: W.caliper, roughness: 0.35, clearcoat: 0.6 });
  const gf = buildWheel(W.style, W.r, tr.rf, tr.wf), gr = buildWheel(W.style, W.rR, tr.rr, tr.wr);
  const wheels = [];
  for (const [z, G, w, r, axle] of [[spec.zf, gf, tr.wf, tr.rf, 0], [spec.zr, gr, tr.wr, tr.rr, 1]]) for (const sx of [1, -1]) {
    const pivot = new THREE.Group(), flip = new THREE.Group(), spin = new THREE.Group();
    const x = sx * (b.sec(z)(3)[0] - w / 2 - 0.022);
    pivot.position.set(x, r, z);
    flip.rotation.y = sx > 0 ? 0 : Math.PI;
    for (const [g, m] of [[G.tire, tireM], [G.rim, rimM]]) { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; spin.add(o); }
    const disc = new THREE.Mesh(G.disc, discM); disc.position.x = G.discX; spin.add(disc);
    const cal = new THREE.Mesh(G.cal, calM); cal.position.x = G.discX; cal.rotation.x = sx > 0 ? 0 : Math.PI;
    flip.add(spin, cal); pivot.add(flip); root.add(pivot);
    wheels.push({ pivot, spin, x, y: r, z, r, w, axle, sx, dir: sx > 0 ? 1 : -1 });
  }

  const cabin = buildInterior(spec, b);
  root.add(cabin.group);

  const contact = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 5.6), new THREE.MeshBasicMaterial({ map: blob(), transparent: true, opacity: 0.72, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6, fog: false }));
  contact.rotation.x = -Math.PI / 2; contact.position.y = 0.02; contact.renderOrder = 1;
  root.add(contact);

  const st = { on: false, brake: 0, rev: 0 };
  const car = {
    spec, root, wheels, cabin, contact, skin, glass, body: b,
    setPaint(hex) { for (const m of [paint.body, paint.front, paint.rear, M.paint]) m.color.set(hex); car.color = hex; },
    setLights(on, brake = 0) {
      st.on = on; st.brake = brake;
      I.bf.emissiveIntensity = I.f.emissiveIntensity = on ? 9 : 1.1; // daytime running lights stay on
      I.r.emissiveIntensity = I.br.emissiveIntensity = brake > 0.05 ? 11 : on ? 2.6 : 0.25;
    },
    headlamp: new THREE.Vector3(b.sec(s.zF - 0.3)(4)[0] - 0.05, b.sec(s.zF - 0.3)(4)[1], s.zF),
    dispose() {
      root.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); for (const m of [].concat(o.material)) { for (const v of Object.values(m)) if (v?.isTexture && v !== shadowTex && !v.isRenderTargetTexture) v.dispose(); m.dispose(); } } });
    },
  };
  car.setPaint(spec.colors[0]);
  car.setLights(false);
  return car;
}
