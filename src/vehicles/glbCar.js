// Turns an artist-made GLB into a drivable car: finds wheels, calipers, steering
// wheel and lamps by node name, re-centres them on their real axles, and merges
// everything static by material so ~218 draw calls become a couple of dozen.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patch, phys } from '../gfx/materials.js';
import { canvas, tex, anisotropy } from '../gfx/canvas.js';

export const CONCEPT = {
  id: 'concept', name: 'Concept C', tag: 'Twin-turbo V8, all-wheel drive', url: 'models/concept.glb', plate: '0044 CNC',
  widthScale: 0.86, wheelTrim: -0.23, // the steering wheel is exported slightly turned
  colors: ['#8e0b12', '#0d2f6e', '#b9bdc2', '#0c0d0f', '#c65a08', '#0f4a33'],
  perf: { hp: 710, nm: 780, mass: 1560, drive: 'AWD', split: 0.38, top: 330, z100: 2.9, idle: 900, red: 8200, turbo: 0.45, gears: [3.13, 2.19, 1.63, 1.29, 1.03, 0.84, 0.69], final: 4.1, reverse: 2.9, cda: 0.70, down: 1.1, grip: 1.45, bias: 0.44, brake: 1.32, steer: 0.60, shift: 0.08, cg: 0.42, torque: [[900, 0.42], [2200, 0.8], [3200, 1], [6000, 0.98], [7400, 0.88], [8200, 0.74]] },
  sound: { cyl: 8, base: 1, rasp: 0.6, deep: 0.6, turbo: 0.45 },
};

const minorAxis = (g, a, b) => { // direction of least spread in the a-b plane
  const p = g.attributes.position, A = 'getX getY getZ'.split(' '), n = p.count;
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { ma += p[A[a]](i); mb += p[A[b]](i); }
  ma /= n; mb /= n;
  let aa = 0, bb = 0, ab = 0;
  for (let i = 0; i < n; i++) { const u = p[A[a]](i) - ma, v = p[A[b]](i) - mb; aa += u * u; bb += v * v; ab += u * v; }
  return 0.5 * Math.atan2(2 * ab, aa - bb) + Math.PI / 2; // angle of the minor axis from a towards b
};
const keep = ['position', 'normal', 'uv'];

export async function loadGlbCar(spec, onProgress) {
  const gltf = await new GLTFLoader().loadAsync(spec.url, onProgress);
  gltf.scene.updateMatrixWorld(true);
  const stat = new Map(), hubs = {}, steer = [];
  const add = (map, mat, g) => { const k = mat.uuid; if (!map.has(k)) map.set(k, { mat, list: [] }); map.get(k).list.push(g); };
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const chain = [];
    for (let p = o; p; p = p.parent) chain.push(p.name);
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    for (const a of Object.keys(g.attributes)) if (!keep.includes(a)) g.deleteAttribute(a);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    const names = chain.join('/'), w = /Wheel(Front|Rear)([LR])/.exec(names);
    if (w) {
      const h = (hubs[w[1][0] + w[2]] ??= { spin: new Map(), fixed: new Map(), tire: null });
      if (/BrakePad/.test(names)) add(h.fixed, o.material, g);
      else { add(h.spin, o.material, g); if (/^Tire/.test(o.material.name)) (h.tire ??= []).push(g); }
    } else if (/SteeringWheel|SteeringEmblem/.test(names)) steer.push({ g, mat: o.material });
    else add(stat, o.material, g);
  });

  // Axle positions come straight from the tyres.
  const box = new THREE.Box3(), raw = {};
  for (const [k, h] of Object.entries(hubs)) {
    const t = mergeGeometries(h.tire.map((g) => g.clone()));
    let a = minorAxis(t, 0, 2); // the front wheels are exported part-turned: straighten them
    while (a > Math.PI / 2) a -= Math.PI; while (a < -Math.PI / 2) a += Math.PI;
    t.computeBoundingBox();
    const c = t.boundingBox.getCenter(new THREE.Vector3());
    t.translate(-c.x, -c.y, -c.z).applyMatrix4(new THREE.Matrix4().makeRotationY(a)); t.computeBoundingBox();
    const s = t.boundingBox.getSize(new THREE.Vector3());
    raw[k] = { c, a, r: s.y / 2, w: s.x };
  }
  const zMid = (raw.FL.c.z + raw.RL.c.z) / 2, xMid = (raw.FL.c.x + raw.FR.c.x) / 2, y0 = Math.min(raw.FL.c.y - raw.FL.r, raw.RL.c.y - raw.RL.r), sx = spec.widthScale;
  const norm = (g) => { g.translate(-xMid, -y0, -zMid); g.scale(sx, 1, 1); return g; };

  // --- materials ------------------------------------------------------------
  const done = new Map(), M = { paint: [], head: [], brake: [], turn: [] };
  const [pc, pg] = canvas(512, 128, '#eceded');
  pg.fillStyle = '#1c3f94'; pg.fillRect(0, 0, 52, 128); pg.fillStyle = '#16171a'; pg.font = '700 84px "Archivo Variable", Arial'; pg.textAlign = 'center'; pg.textBaseline = 'middle'; pg.fillText(spec.plate, 280, 68);
  const plateTex = tex(pc, { srgb: true, repeat: false }); plateTex.flipY = false;
  const conv = (m) => {
    if (done.has(m)) return done.get(m);
    let q = m, n = m.name;
    if (/^Glass/.test(n)) {
      const [c, g] = canvas(4, 4, '#0f0'); void g;
      q = phys({ color: '#05080a', roughness: 0.02, transparent: true, opacity: 0.30, alphaMap: tex(c), envMapIntensity: 1.3, ior: 1.55, depthWrite: false, side: THREE.FrontSide }, { glass: true });
    } else {
      for (const t of ['map', 'normalMap', 'roughnessMap', 'metalnessMap']) if (q[t]) q[t].anisotropy = anisotropy;
      if (/^Paint 1/.test(n)) { q.clearcoat = 1; q.clearcoatRoughness = 0.03; q.envMapIntensity = 1.2; M.paint.push(q); }
      if (/^Tireside/.test(n)) q.map = null, q.color.set('#141415'); // drop the third-party logo
      if (/^License/.test(n)) q = new THREE.MeshStandardMaterial({ color: '#0c0c0d', roughness: 0.6 });
      if (/^Headlight/.test(n)) M.head.push(q);
      if (/^Brakelight/.test(n)) M.brake.push(q);
      if (/^Signallight/.test(n)) M.turn.push(q);
      if (/^Dashboard/.test(n) && q.emissiveMap) { // live instruments drawn into the model's own display artwork
        const im = q.emissiveMap.image, [c, g] = canvas(1024, 256), t = q.emissiveMap.clone(); t.image = c; t.needsUpdate = true; q.emissiveMap = t; let old = '';
        const bar = (x, w, v) => { g.fillStyle = '#000'; g.fillRect(x - 2, 34, w + 4, 170); for (let i = 0; i < 10; i++) { const y = 187 - i * 16.8; g.fillStyle = g.strokeStyle = '#fff'; g.lineWidth = 2.5; if (i < Math.round(v * 10)) g.fillRect(x, y, w, 14.5); else g.strokeRect(x + 1.5, y + 1, w - 3, 12.5); } };
        M.dash = (kmh, rpm, thr, fuel) => { const k = [Math.round(kmh), Math.round(rpm * 10), Math.round(thr * 10), Math.round(fuel * 10)].join(); if (k === old) return; old = k; g.drawImage(im, 0, 0, 1024, 256); bar(188, 34, fuel); bar(260, 63, rpm); bar(364, 32, thr); g.fillStyle = '#000'; g.fillRect(470, 36, 250, 162); g.fillStyle = '#fff'; g.font = '700 170px "Archivo Variable", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(Math.round(kmh), 597, 124); t.needsUpdate = true; };
        M.dash(0, 0.1, 0, 1);
      }
      patch(q, { key: 'glb', lamp: 0.28 });
    }
    q.name = n;
    done.set(m, q);
    return q;
  };
  const meshes = (map, parent, prep, cast = true) => { for (const { mat, list } of map.values()) {
    const g = mergeGeometries(list); prep(g);
    const o = new THREE.Mesh(g, conv(mat)); o.name = mat.name; o.castShadow = cast && !/^Glass/.test(mat.name); o.receiveShadow = true; if (/^Glass/.test(mat.name)) o.renderOrder = 5; parent.add(o);
  } };

  const root = new THREE.Group();
  meshes(stat, root, norm);
  const wheels = [];
  for (const [k, h] of [['FL', 0], ['FR', 0], ['RL', 1], ['RR', 1]].map(([k, a]) => [k, { ...hubs[k], axle: a }])) {
    const { c, a, r, w } = raw[k], pivot = new THREE.Group(), spin = new THREE.Group();
    const loc = (g) => { g.translate(-c.x, -c.y, -c.z); g.rotateY(a); g.scale(sx, 1, 1); };
    const x = (c.x - xMid) * sx, z = c.z - zMid;
    pivot.position.set(x, r, z);
    meshes(h.spin, spin, loc); meshes(h.fixed, pivot, loc);
    pivot.add(spin); root.add(pivot);
    wheels.push({ pivot, spin, x, y: r, z, r, w: w * sx, axle: h.axle, sx: Math.sign(x), dir: 1 });
  }
  // Steering wheel turns about its own column.
  const all = mergeGeometries(steer.map((s) => s.g.clone())); norm(all);
  const col = new THREE.Group(), wheel = new THREE.Group(), ang = minorAxis(all, 2, 1);
  all.computeBoundingBox();
  const sc = all.boundingBox.getCenter(new THREE.Vector3());
  col.position.copy(sc); col.rotation.x = -ang + (Math.cos(ang) < 0 ? Math.PI : 0);
  for (const s of steer) { norm(s.g); s.g.translate(-sc.x, -sc.y, -sc.z); s.g.applyMatrix4(new THREE.Matrix4().makeRotationX(-col.rotation.x)); const o = new THREE.Mesh(s.g, conv(s.mat)); o.receiveShadow = true; wheel.add(o); }
  col.add(wheel); root.add(col);

  box.setFromObject(root);
  const pl = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.115), patch(new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.4 }), { key: 'glb' }));
  plateTex.flipY = true;
  for (const m of stat.values()) if (m.mat.name === 'License') { const g = mergeGeometries(m.list); norm(g); g.computeBoundingBox(); const b = g.boundingBox; pl.position.set(0, (b.min.y + b.max.y) / 2, b.min.z - 0.012); pl.rotation.y = Math.PI; root.add(pl); }

  // Soft contact shadow.
  const [bc, bg] = canvas(128, 256); bg.filter = 'blur(13px)'; bg.fillStyle = '#000'; bg.beginPath(); bg.roundRect(24, 26, 80, 204, 22); bg.fill();
  const contact = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 5.6), new THREE.MeshBasicMaterial({ map: tex(bc, { repeat: false }), transparent: true, opacity: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6, fog: false }));
  contact.rotation.x = -Math.PI / 2; contact.position.y = 0.02; contact.renderOrder = 1; root.add(contact);

  const car = {
    spec, root, wheels, contact, setDash: M.dash, steering: wheel, bounds: box, materials: [...done.values()],
    eye: new THREE.Vector3(sc.x, sc.y + 0.26, sc.z - 0.46),
    setPaint(hex) { M.paint.forEach((m) => m.color.set(hex)); car.color = hex; },
    setLights(on, brake = 0, turn = 0) {
      M.head.forEach((m) => { m.emissiveIntensity = on ? 9 : 1.4; });
      M.brake.forEach((m) => { m.emissiveIntensity = brake > 0.05 ? 12 : on ? 3 : 0.4; });
      M.turn.forEach((m) => { m.emissiveIntensity = turn ? 8 : 0.15; });
    },
  };
  car.setPaint(spec.colors[0]); car.setLights(false);
  return car;
}
