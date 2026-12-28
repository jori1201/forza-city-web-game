// Cockpit: lofted dashboard, binnacle, live instrument cluster, steering wheel,
// centre console, bucket seats, door cards and rear-view mirror.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { canvas, tex, pixels, normalFrom } from '../gfx/canvas.js';
import { std, phys } from '../gfx/materials.js';
import { tileFbm } from '../core/util.js';

let grain, weave;
function shared() {
  if (grain) return;
  const n = tileFbm(5, 32, 3);
  grain = tex(normalFrom(pixels(256, 256, (u, v) => { const h = 255 * n(u, v); return [h, h, h]; })[0], 5));
  grain.repeat.set(6, 6);
  const [c, g] = canvas(32, 32, '#0c0d0f');
  g.fillStyle = '#26282c'; g.fillRect(0, 0, 16, 16); g.fillRect(16, 16, 16, 16);
  weave = tex(c, { srgb: true });
  weave.repeat.set(40, 40);
}

export function buildInterior(spec, b) {
  shared();
  const G = new THREE.Group(), s = spec.seat, eye = new THREE.Vector3(s.x, s.y, s.z);
  const leather = std({ color: spec.cabin.trim, roughness: 0.72, normalMap: grain, normalScale: new THREE.Vector2(0.5, 0.5) }, { key: 'in' });
  const soft = std({ color: '#17181b', roughness: 0.92, normalMap: grain, normalScale: new THREE.Vector2(0.9, 0.9) }, { key: 'in' });
  const carbon = phys({ map: weave, roughness: 0.45, clearcoat: 1, clearcoatRoughness: 0.08 });
  const metal = std({ color: '#9a9da2', roughness: 0.32, metalness: 1 });
  const accent = std({ color: spec.cabin.accent, roughness: 0.6 });
  const add = (g, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, parent = G) => {
    const o = new THREE.Mesh(g, m);
    o.position.set(x, y, z); o.rotation.set(rx, ry, rz);
    parent.add(o);
    return o;
  };
  const box = (w, h, d, r = 0.02) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.1, h / 2.1, d / 2.1));

  const cowlZ = spec.cowl, cy = (z) => b.sec(z)(8)[1];
  const topY = Math.min(cy(cowlZ) - 0.045, s.y - 0.20), wall = b.sec(0)(5)[0] - 0.045;
  const dashZ = s.z + 0.62; // rear edge of the dash
  // Dash: profile swept across the car, dipping slightly at the edges.
  {
    const prof = [[cowlZ - 0.02, topY - 0.10], [cowlZ - 0.04, topY - 0.015], [cowlZ - 0.16, topY], [dashZ + 0.10, topY + 0.004], [dashZ + 0.02, topY - 0.012], [dashZ - 0.012, topY - 0.05], [dashZ + 0.02, topY - 0.11], [dashZ + 0.10, topY - 0.17], [dashZ + 0.16, topY - 0.30], [dashZ + 0.25, topY - 0.48]];
    const n = 28, pos = [], uv = [], idx = [];
    for (let i = 0; i <= n; i++) {
      const u = i / n * 2 - 1, x = u * wall, drop = Math.abs(u) ** 4 * 0.03, curve = Math.abs(u) ** 3 * 0.07;
      prof.forEach(([z, y], j) => { pos.push(x, y - drop, z - (j < 3 ? Math.abs(u) ** 2.5 * 0.20 : curve * 0.3)); uv.push(i / n * 3, j / 4); });
    }
    const m = prof.length;
    for (let i = 0; i < n; i++) for (let j = 0; j < m - 1; j++) { const p = i * m + j, q = p + m; idx.push(p, p + 1, q, q, p + 1, q + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    soft.side = THREE.DoubleSide;
    add(g, soft);
    add(box(wall * 1.02, 0.012, 0.016, 0.005), accent, -wall * 0.46, topY - 0.052, dashZ - 0.010);
    add(box(wall * 0.86, 0.055, 0.02, 0.01), carbon, -wall * 0.5, topY - 0.088, dashZ + 0.002, 0.5);
  }
  // Air vents.
  for (const x of [-0.14, 0.06, s.x + 0.24, -s.x - 0.16]) if (Math.abs(x) < wall - 0.05) {
    add(new THREE.TorusGeometry(0.036, 0.006, 8, 24), metal, x, topY - 0.085, dashZ - 0.004, 0.35);
    for (let i = -1; i <= 1; i++) add(box(0.062, 0.005, 0.02, 0.002), soft, x, topY - 0.085 + i * 0.018, dashZ + 0.002);
  }
  // Binnacle and cluster.
  const clY = topY - 0.044, clZ = dashZ - 0.045;
  {
    const hoodG = new THREE.CylinderGeometry(0.175, 0.182, 0.15, 30, 1, true, Math.PI / 2, Math.PI);
    hoodG.rotateX(Math.PI / 2); hoodG.scale(1, 0.56, 1);
    const hs = soft.clone(); hs.onBeforeCompile = soft.onBeforeCompile; hs.customProgramCacheKey = soft.customProgramCacheKey;
    add(hoodG, hs, s.x, clY - 0.005, clZ + 0.02, -0.12);
  }
  const [cc, cg] = canvas(768, 384, '#000');
  const clusterTex = tex(cc, { srgb: true, repeat: false });
  const scr = add(new THREE.PlaneGeometry(0.29, 0.145), new THREE.MeshBasicMaterial({ map: clusterTex, toneMapped: false }), s.x, clY + 0.004, clZ + 0.035, 0.22, Math.PI, 0);
  scr.material.color.setScalar(1.3);
  add(box(0.31, 0.16, 0.02, 0.015), soft, s.x, clY + 0.004, clZ + 0.052, -0.22);
  // Centre console with display.
  const [dc, dg] = canvas(512, 320, '#05070a');
  dg.fillStyle = '#e8ebef'; dg.font = '600 40px "Archivo Variable", Arial'; dg.fillText(spec.name, 30, 62);
  dg.fillStyle = '#7f8791'; dg.font = '500 24px "Archivo Variable", Arial'; dg.fillText(spec.tag, 30, 98);
  dg.strokeStyle = '#2b313a'; dg.lineWidth = 5; for (let i = 0; i < 7; i++) { dg.beginPath(); dg.moveTo(20 + i * 80, 130); dg.lineTo(60 + i * 60, 310); dg.stroke(); dg.beginPath(); dg.moveTo(0, 140 + i * 30); dg.lineTo(512, 126 + i * 34); dg.stroke(); }
  dg.strokeStyle = spec.cabin.accent; dg.lineWidth = 9; dg.beginPath(); dg.moveTo(250, 310); dg.lineTo(262, 220); dg.lineTo(390, 200); dg.lineTo(420, 130); dg.stroke();
  const tilt = 0.42;
  add(box(0.23, 0.30, 0.03, 0.02), carbon, 0, topY - 0.24, dashZ + 0.075, -tilt);
  add(new THREE.PlaneGeometry(0.19, 0.12), new THREE.MeshBasicMaterial({ map: tex(dc, { srgb: true, repeat: false }), toneMapped: false }), 0, topY - 0.185, dashZ + 0.035, tilt, Math.PI, 0);
  for (let i = 0; i < 5; i++) add(new THREE.CylinderGeometry(0.012, 0.012, 0.014, 14), metal, -0.07 + i * 0.035, topY - 0.29, dashZ + 0.078, Math.PI / 2 - tilt);
  const floorY = 0.20;
  add(box(0.22, 0.24, 1.15, 0.04), leather, 0, floorY + 0.12, s.z + 0.10);
  add(box(0.15, 0.02, 0.6, 0.008), carbon, 0, floorY + 0.245, s.z + 0.12);
  add(new THREE.CylinderGeometry(0.02, 0.026, 0.05, 18), metal, 0, floorY + 0.28, s.z + 0.22);
  add(box(wall * 2, 0.02, 2.0, 0.005), soft, 0, floorY, s.z + 0.4);
  add(box(wall * 2, 0.62, 0.05, 0.02), soft, 0, floorY + 0.30, s.z - 0.42);
  // Door cards.
  for (const sx of [1, -1]) {
    add(box(0.04, 0.46, 1.25, 0.02), leather, sx * (wall + 0.012), floorY + 0.30, s.z + 0.22);
    add(box(0.075, 0.05, 0.62, 0.02), soft, sx * (wall - 0.02), floorY + 0.38, s.z + 0.12);
    add(box(0.02, 0.012, 0.5, 0.004), accent, sx * (wall - 0.012), floorY + 0.47, s.z + 0.2);
    add(box(0.02, 0.022, 0.13, 0.008), metal, sx * (wall - 0.03), floorY + 0.44, s.z + 0.33);
  }
  // Seats.
  for (const sx of [1, -1]) {
    const S = new THREE.Group();
    S.position.set(sx * s.x, floorY + 0.09, s.z);
    add(box(0.36, 0.11, 0.48, 0.05), leather, 0, 0.02, 0.10, -0.08, 0, 0, S);
    add(box(0.09, 0.14, 0.46, 0.04), leather, 0.19, 0.06, 0.10, 0, 0, -0.2, S);
    add(box(0.09, 0.14, 0.46, 0.04), leather, -0.19, 0.06, 0.10, 0, 0, 0.2, S);
    add(box(0.35, 0.52, 0.10, 0.05), leather, 0, 0.32, -0.19, -0.28, 0, 0, S);
    add(box(0.09, 0.46, 0.15, 0.04), leather, 0.185, 0.30, -0.15, -0.28, 0, 0, S);
    add(box(0.09, 0.46, 0.15, 0.04), leather, -0.185, 0.30, -0.15, -0.28, 0, 0, S);
    add(box(0.24, 0.16, 0.08, 0.04), leather, 0, 0.60, -0.29, -0.2, 0, 0, S);
    add(box(0.05, 0.50, 0.105, 0.02), accent, 0, 0.32, -0.187, -0.28, 0, 0, S);
    G.add(S);
  }
  // Steering wheel: flat-bottomed rim, three spokes, paddles.
  const col = new THREE.Group();
  col.position.set(s.x, topY - 0.072, s.z + 0.39);
  col.rotation.x = 0.36;
  const wheel = new THREE.Group();
  const pts = Array.from({ length: 48 }, (_, i) => { const a = i / 48 * Math.PI * 2; return new THREE.Vector3(Math.cos(a) * 0.178, Math.max(-0.142, Math.sin(a) * 0.17), 0); });
  add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 90, 0.0155, 12, true), soft, 0, 0, 0, 0, 0, 0, wheel);
  add(box(0.012, 0.034, 0.034, 0.005), accent, 0, 0.17, 0, 0, 0, Math.PI / 2, wheel);
  add(box(0.13, 0.095, 0.045, 0.022), leather, 0, -0.005, 0.004, 0, 0, 0, wheel);
  add(new THREE.CylinderGeometry(0.024, 0.024, 0.008, 26), metal, 0, 0, -0.022, Math.PI / 2, 0, 0, wheel);
  for (const sx of [1, -1]) {
    add(box(0.115, 0.032, 0.016, 0.007), carbon, sx * 0.112, 0.006, 0, 0, 0, sx * 0.08, wheel);
    add(box(0.032, 0.02, 0.010, 0.004), metal, sx * 0.082, 0.006, -0.014, 0, 0, 0, wheel);
    add(box(0.036, 0.115, 0.007, 0.003), metal, sx * 0.135, 0.028, 0.042, 0, 0, -sx * 0.12, col);
  }
  add(box(0.036, 0.11, 0.014, 0.007), carbon, 0, -0.092, 0, 0, 0, 0, wheel);
  add(new THREE.CylinderGeometry(0.03, 0.04, 0.20, 18), soft, 0, 0, 0.11, Math.PI / 2, 0, 0, col);
  col.add(wheel);
  G.add(col);
  // Rear-view mirror.
  const hz = s.z + 0.44, my = Math.min(cy(hz) - 0.085, s.y + 0.09);
  add(box(0.20, 0.055, 0.02, 0.012), soft, 0, my, hz);
  add(new THREE.PlaneGeometry(0.185, 0.044), phys({ color: '#aab4bd', metalness: 1, roughness: 0.02 }), 0, my, hz - 0.0115, 0, Math.PI + 0.35 * 0, 0);
  add(new THREE.CylinderGeometry(0.006, 0.006, 0.09, 8), soft, 0, my + 0.05, hz + 0.02);
  G.traverse((o) => { if (o.isMesh) { o.receiveShadow = true; o.castShadow = false; } });

  // Live cluster.
  let last = '';
  const draw = (d) => {
    const key = `${Math.round(d.rpm / 40)}|${d.gear}|${Math.round(d.kmh)}|${d.lights}|${Math.round(d.fuel * 20)}`;
    if (key === last) return;
    last = key;
    const g = cg, cx = 384, cy2 = 214, red = spec.perf.red, max = Math.ceil(red / 1000) * 1000 + 500, A0 = Math.PI * 0.82, A1 = Math.PI * 2.18;
    const an = (r) => A0 + (A1 - A0) * Math.min(1, r / max);
    g.fillStyle = '#020304'; g.fillRect(0, 0, 768, 384);
    g.lineWidth = 16; g.strokeStyle = '#1a1e24'; g.beginPath(); g.arc(cx, cy2, 150, A0, A1); g.stroke();
    g.strokeStyle = '#8c1512'; g.beginPath(); g.arc(cx, cy2, 150, an(red * 0.95), A1); g.stroke();
    g.strokeStyle = d.rpm > red * 0.93 ? '#ff3b28' : '#f2f4f7'; g.beginPath(); g.arc(cx, cy2, 150, A0, an(d.rpm)); g.stroke();
    g.fillStyle = '#c9ced5'; g.font = '600 24px "Archivo Variable", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let k = 0; k * 1000 <= max; k++) { const a = an(k * 1000); g.fillText(k, cx + Math.cos(a) * 184, cy2 + Math.sin(a) * 178); }
    g.fillStyle = '#fff'; g.font = '700 128px "Archivo Variable", Arial'; g.fillText(d.gear, cx, cy2 - 14);
    g.font = '600 46px "Archivo Variable", Arial'; g.fillText(Math.round(d.kmh), cx, cy2 + 76);
    g.font = '500 18px "Archivo Variable", Arial'; g.fillStyle = '#8b939d'; g.fillText('km/h', cx, cy2 + 108);
    g.textAlign = 'left'; g.fillText('FUEL', 40, 300); g.fillStyle = '#1a1e24'; g.fillRect(40, 314, 120, 10); g.fillStyle = d.fuel < 0.15 ? '#ff6a2b' : '#dfe3e8'; g.fillRect(40, 314, 120 * d.fuel, 10);
    g.fillStyle = d.lights ? '#4fd18b' : '#2a2f36'; g.font = '600 22px "Archivo Variable", Arial'; g.fillText('LIGHTS', 640, 318);
    clusterTex.needsUpdate = true;
  };
  draw({ rpm: 0, gear: 'N', kmh: 0, lights: false, fuel: 1 });
  return { group: G, steering: wheel, eye, draw };
}
