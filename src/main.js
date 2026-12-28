import '@fontsource-variable/archivo/wdth.css';
import './ui/style.css';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { clamp, damp, lerp, smooth, wrapAngle } from './core/util.js';
import { Input } from './core/input.js';
import { setAnisotropy } from './gfx/canvas.js';
import { noiseTexture } from './gfx/textures.js';
import { U } from './gfx/materials.js';
import { Sky } from './gfx/sky.js';
import { Post } from './gfx/post.js';
import { buildCity, DISTRICT } from './world/city.js';
import { nearestLane, toPlan } from './world/layout.js';
import { buildPhysics, GROUPS } from './world/physicsWorld.js';
import { loadGlbCar, CONCEPT } from './vehicles/glbCar.js';
import { Vehicle } from './vehicles/physics.js';

const $ = (i) => document.getElementById(i), store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem('fc.' + k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem('fc.' + k, JSON.stringify(v)); } catch { /* private mode */ } } };
const Q = { low: { shadow: 1024, cascades: [22, 90, 340], msaa: 0, ao: false, refl: 0, scale: 0.8, tex: 0.5 }, medium: { shadow: 1536, cascades: [18, 80, 340], msaa: 4, ao: true, refl: 128, scale: 1, tex: 1 }, high: { shadow: 2048, cascades: [16, 75, 340], msaa: 4, ao: true, refl: 256, scale: 1.5, tex: 1 } };
const params = new URLSearchParams(location.search);
const qName = params.get('q') || store.get('quality', 'medium'), q = Q[qName] || Q.medium;
const WEATHER = { sun: { cloud: 0.32, rain: 0, fog: 0 }, cloud: { cloud: 0.86, rain: 0, fog: 0.04 }, rain: { cloud: 1, rain: 1, fog: 0.12 }, fog: { cloud: 0.8, rain: 0, fog: 1 } };
const msg = async (t, p) => { $('loadmsg').textContent = t; $('loadbar').style.width = p * 100 + '%'; await new Promise((r) => setTimeout(r, 20)); };

async function boot() {
  await document.fonts.load('700 20px "Archivo Variable"').catch(() => {});
  const r = new THREE.WebGLRenderer({ canvas: $('view'), antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: params.has('shot') });
  r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.info.autoReset = false;
  setAnisotropy(Math.min(8, r.capabilities.getMaxAnisotropy()));
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(58, 1, 0.12, 2600);
  await msg('Starting physics', 0.08); await RAPIER.init();
  U.uNoise.value = noiseTexture();
  await msg('Building the city', 0.15); const city = buildCity(q.tex); scene.add(city.group);
  await msg('Placing colliders', 0.5); const world = buildPhysics(RAPIER, city);
  await msg('Loading the car', 0.58);
  const car = await loadGlbCar(CONCEPT, (e) => { if (e.total) $('loadbar').style.width = 58 + 25 * e.loaded / e.total + '%'; });
  scene.add(car.root); car.setPaint(store.get('paint', CONCEPT.colors[0]));
  const v = new Vehicle(RAPIER, world, car, GROUPS), sky = new Sky(scene, r, U.uNoise.value, q), post = new Post(r, q), input = new Input();
  await msg('Lighting', 0.88);

  // --- state ------------------------------------------------------------------
  const S = { mode: 'menu', cam: 0, lights: false, auto: true, t: 0, menuA: 0.6, weather: 'sun' };
  const home = nearestLane(city.net, 5, 130), spawn = (n) => { v.place(n.x, n.y, n.z, n.yaw); prev = cur = pose(); cs.init = false; };
  const pose = () => { const t = v.body.translation(), a = v.body.rotation(); return { p: new THREE.Vector3(t.x, t.y, t.z), q: new THREE.Quaternion(a.x, a.y, a.z, a.w) }; };
  const cs = { init: false, pos: new THREE.Vector3(), look: new THREE.Vector3(), yaw: 0, fov: 58, bob: 0, ax: 0, az: 0 };
  let prev, cur, acc = 0; spawn(home); v.health = 1; v.fuel = 1;
  const env = { grip: 1, abs: true, tc: true, esc: true, manual: false };
  const step = (dt) => { prev = pose(); v.step(dt, S.mode === 'drive' ? { ...input.s } : { throttle: 0, brake: 0, steer: 0, hand: 1 }, env); world.step(); cur = pose(); if (cur.p.y < -20) spawn(home); };
  const resetCar = () => { const n = nearestLane(city.net, cur.p.x, cur.p.z, cur.p.y); spawn(n); };

  // --- live reflections on the paint -------------------------------------------
  let cube, cubeCam, face = 0;
  if (q.refl) {
    cube = new THREE.WebGLCubeRenderTarget(q.refl, { type: THREE.HalfFloatType }); cubeCam = new THREE.CubeCamera(0.5, 700, cube); scene.add(cubeCam);
    for (const m of car.materials) if (/^(Paint|Glass|Mirror|Rim)/.test(m.name)) m.envMap = cube.texture;
  }
  const reflect = (all) => {
    if (!cube) return;
    cubeCam.position.copy(car.root.position).y += 0.75; cubeCam.updateMatrixWorld(); if (cubeCam.coordinateSystem !== r.coordinateSystem) { cubeCam.coordinateSystem = r.coordinateSystem; cubeCam.updateCoordinateSystem(); }
    car.root.visible = false; const mip = cube.texture.generateMipmaps; cube.texture.generateMipmaps = false;
    for (let i = 0; i < (all ? 6 : 1); i++) { r.setRenderTarget(cube, face); r.render(scene, cubeCam.children[face]); face = (face + 1) % 6; }
    cube.texture.generateMipmaps = mip; car.root.visible = true; if (all || face === 0) cube.texture.needsPMREMUpdate = true;
  };

  // --- wet-road mirror: the scene seen from below the road surface ---------------
  const blackT = U.uRefl.value, mirror = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }), mCam = new THREE.PerspectiveCamera(), mT = new THREE.Vector3();
  const reflectRoad = () => {
    U.uReflOn.value = 0; U.uRefl.value = blackT; if (!q.refl || sky.wet < 0.03) return;
    const y = car.root.position.y, w = r.domElement.width, h = r.domElement.height, k = q.refl > 128 ? 2 : 3; mirror.setSize(Math.ceil(w / k), Math.ceil(h / k));
    mT.set(0, 0, -1).applyQuaternion(cam.quaternion).add(cam.position); mCam.up.set(0, 1, 0).applyQuaternion(cam.quaternion); mCam.up.y *= -1;
    mCam.position.copy(cam.position).setY(2 * y - cam.position.y); mCam.lookAt(mT.x, 2 * y - mT.y, mT.z); mCam.projectionMatrix.copy(cam.projectionMatrix); mCam.projectionMatrixInverse.copy(cam.projectionMatrixInverse); mCam.updateMatrixWorld();
    const rv = rain.visible; rain.visible = car.contact.visible = false; r.setRenderTarget(mirror); r.clear(); r.render(scene, mCam); rain.visible = rv; car.contact.visible = true;
    U.uRefl.value = mirror.texture; U.uRes.value.set(w, h); U.uReflOn.value = 1;
  };

  // --- cameras --------------------------------------------------------------------
  const R3 = new THREE.Vector3(), X = new THREE.Vector3(), Y = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), e = new THREE.Euler();
  const wallCheck = (from, to) => { R3.subVectors(to, from); const L = R3.length(); R3.divideScalar(L); const h = world.castRay(new RAPIER.Ray(from, R3), L + 0.4, true, undefined, GROUPS.wheelRay); if (h && h.timeOfImpact < L + 0.35) to.copy(from).addScaledVector(R3, Math.max(0.6, h.timeOfImpact - 0.35)); };
  const camera = (dt) => {
    const o = car.root, spd = Math.abs(v.speed), vel = v.body.linvel();
    e.setFromQuaternion(o.quaternion, 'YXZ');
    cs.ax = damp(cs.ax, v.acc.x, 5, dt); cs.az = damp(cs.az, v.acc.z, 5, dt);
    if (S.mode !== 'drive') {
      S.menuA += dt * 0.05; const a = e.y + S.menuA, d = 6.3; X.set(Math.sin(a) * d, 1.25, Math.cos(a) * d).add(o.position); Y.copy(o.position).setY(o.position.y + 0.75); wallCheck(Y, X); cam.position.copy(X); cam.lookAt(Y); cam.translateX(-1.1); cam.fov = 38; cam.updateProjectionMatrix(); cs.init = false; return;
    }
    if (S.cam < 2) {
      const [d, h, lk] = S.cam ? [4.9, 1.45, 0.95] : [6.4, 1.95, 1.05], moving = Math.hypot(vel.x, vel.z) > 4 && v.speed > 0, tgt = moving ? e.y + clamp(wrapAngle(Math.atan2(vel.x, vel.z) - e.y), -0.6, 0.6) * 0.55 : e.y;
      if (!cs.init) { cs.yaw = tgt; cs.d = d; cs.init = true; cs.y = o.position.y; }
      cs.yaw += wrapAngle(tgt - cs.yaw) * (1 - Math.exp(-7 * dt)); cs.d = damp(cs.d, d + clamp(cs.az * 0.055, -0.6, 0.7) + spd * 0.006, 6, dt); cs.y = damp(cs.y, o.position.y, 14, dt);
      Y.set(o.position.x, cs.y + lk, o.position.z); X.set(o.position.x - Math.sin(cs.yaw) * cs.d, cs.y + h, o.position.z - Math.cos(cs.yaw) * cs.d); wallCheck(Y, X);
      const sh = clamp((spd - 38) / 60) * 0.02; X.x += Math.sin(S.t * 31) * sh; X.y += Math.sin(S.t * 43) * sh;
      cam.position.copy(X); cam.lookAt(Y.x + Math.sin(cs.yaw) * 4, Y.y, Y.z + Math.cos(cs.yaw) * 4);
      cs.fov = damp(cs.fov, 55 + clamp(spd / 85) * 20, 4, dt);
    } else {
      const c = S.cam === 2, p = c ? car.eye : new THREE.Vector3(0, 1.12, car.bounds.max.z - 1.55);
      X.copy(p); if (c) { X.x -= clamp(cs.ax * 0.0022, -0.03, 0.03) * -1; X.z -= clamp(cs.az * 0.0025, -0.03, 0.03); }
      cam.position.copy(o.localToWorld(X)); cam.quaternion.copy(o.quaternion); cam.rotateY(Math.PI + v.steer * 0.25); cam.rotateX(c ? -0.07 : -0.05); cs.init = false; cs.fov = damp(cs.fov, (c ? 66 : 62) + clamp(spd / 85) * 8, 4, dt);
    }
    cam.fov = cs.fov; cam.updateProjectionMatrix();
  };

  // --- headlights --------------------------------------------------------------------
  const beam = new THREE.SpotLight('#fff1dc', 0, 95, 0.52, 0.75, 1.3); car.root.add(beam, beam.target); beam.position.set(0, 0.68, car.bounds.max.z + 0.45); beam.target.position.set(0, 0.05, car.bounds.max.z + 18);
  // --- rain ------------------------------------------------------------------------------
  const N = 5000, rp = new Float32Array(N * 6); for (let i = 0; i < N; i++) { const x = Math.random() * 40, y = Math.random() * 20, z = Math.random() * 40; rp.set([x, y, z, x, y, z], i * 6); }
  const rg = new THREE.BufferGeometry(), end = new Float32Array(N * 2).map((_, i) => i & 1); rg.setAttribute('position', new THREE.BufferAttribute(rp, 3)); rg.setAttribute('k', new THREE.BufferAttribute(end, 1));
  const rm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, c: { value: cam.position }, vel: { value: new THREE.Vector3() }, a: { value: 0 }, col: { value: new THREE.Color() } }, vertexShader: 'attribute float k; uniform float t; uniform vec3 c, vel; varying float f; void main(){ vec3 d = vec3( 1.2, -21., .8 ), p = position + d * t; p = mod( p - c + 20., vec3( 40., 20., 40. ) ) - vec3( 20., 10., 20. ) + c; p += ( d - vel * .7 ) * k * .022; f = 1. - k * .7; gl_Position = projectionMatrix * viewMatrix * vec4( p, 1. ); }', fragmentShader: 'uniform float a; uniform vec3 col; varying float f; void main(){ gl_FragColor = vec4( col, a * f ); }' });
  const rain = new THREE.LineSegments(rg, rm); rain.frustumCulled = false; scene.add(rain);

  // --- HUD ----------------------------------------------------------------------------------
  const mc = document.createElement('canvas'), MS = 2048, MK = MS / 1800; mc.width = mc.height = MS; { const g = mc.getContext('2d'); g.fillStyle = 'rgba(14,18,24,.86)'; g.fillRect(0, 0, MS, MS); g.lineCap = 'round'; for (const ed of city.net.edges) { const P = ed.fwd[0].path.p, R = ed.rev[0].path.p.slice().reverse(); g.strokeStyle = ed.T.t === 'A' ? '#f0f2f4' : ed.T.t === 'S' ? '#a3acb7' : '#6b7480'; g.lineWidth = ed.T.t === 'A' ? 17 : ed.T.t === 'S' ? 11 : 7; g.beginPath(); P.forEach((p, i) => { const s = R[Math.min(i, R.length - 1)]; g.lineTo((900 + (p[0] + s[0]) / 2) * MK, (900 + (p[2] + s[2]) / 2) * MK); }); g.stroke(); } }
  const mg = $('map').getContext('2d'), dg = $('dial').getContext('2d'); let hudT = 0;
  const hud = (dt) => {
    if ((hudT += dt) < 0.04) return; hudT = 0;
    $('kmh').textContent = Math.round(Math.abs(v.speed) * 3.6); $('gear').textContent = v.gear === -1 ? 'R' : Math.abs(v.speed) < 0.3 && v.throttle < 0.02 ? 'N' : v.gear;
    const h = sky.time; $('clock').textContent = `${String(h | 0).padStart(2, '0')}:${String((h % 1) * 60 | 0).padStart(2, '0')}`; $('fuel').style.width = v.fuel * 100 + '%'; $('cond').style.width = v.health * 100 + '%';
    const g = dg, a0 = Math.PI * 0.75, a1 = Math.PI * 2.25, max = 9000, A = (n) => a0 + (a1 - a0) * n / max, red = v.p.red; g.clearRect(0, 0, 520, 520); g.lineWidth = 16;
    const arc = (s, t, c) => { g.strokeStyle = c; g.beginPath(); g.arc(260, 260, 226, s, t); g.stroke(); }; arc(a0, a1, 'rgba(8,11,16,.6)'); arc(A(red), a1, 'rgba(255,74,46,.75)'); arc(a0, A(v.rpm), v.rpm > red * 0.94 ? '#ff4a2e' : '#f4f6f8');
    g.fillStyle = '#e6eaee'; g.font = '700 26px "Archivo Variable", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; for (let i = 0; i <= 9; i++) g.fillText(i, 260 + Math.cos(A(i * 1000)) * 192, 260 + Math.sin(A(i * 1000)) * 192);
    if (S.cam === 2) car.setDash?.(Math.abs(v.speed) * 3.6, v.rpm / 9000, v.throttle, v.fuel);
    const p = car.root.position; e.setFromQuaternion(car.root.quaternion, 'YXZ'); mg.save(); mg.clearRect(0, 0, 400, 400); mg.beginPath(); mg.arc(200, 200, 198, 0, 7); mg.clip(); mg.translate(200, 200); mg.rotate(e.y + Math.PI); mg.scale(1.15, 1.15); mg.drawImage(mc, -(900 + p.x) * MK, -(900 + p.z) * MK); mg.restore();
    mg.fillStyle = '#ff4a2e'; mg.beginPath(); mg.moveTo(200, 180); mg.lineTo(214, 216); mg.lineTo(200, 208); mg.lineTo(186, 216); mg.fill();
    $('place').textContent = DISTRICT(...toPlan(p.x, p.z));
  };

  // --- menu --------------------------------------------------------------------------------------
  const setMode = (m) => { S.mode = m; $('menu').hidden = m === 'drive'; $('hud').hidden = m !== 'drive'; $('play').textContent = S.started ? 'Resume' : 'Play'; if (m === 'drive') { S.started = true; document.activeElement?.blur(); } };
  const setWeather = (n, now) => { S.weather = n; $('weather').value = n; if (now) Object.assign(sky.w, WEATHER[n]); };
  $('play').onclick = () => setMode('drive'); $('reset').onclick = () => { resetCar(); setMode('drive'); };
  $('time').oninput = () => { sky.time = +$('time').value % 24; }; $('weather').onchange = () => setWeather($('weather').value);
  $('quality').value = qName; $('quality').onchange = () => { store.set('quality', $('quality').value); location.reload(); };
  for (const c of CONCEPT.colors) { const b = document.createElement('button'); b.style.background = c; b.setAttribute('aria-label', 'Paint ' + c); b.setAttribute('aria-pressed', c === car.color); b.onclick = () => { car.setPaint(c); store.set('paint', c); for (const o of $('paint').children) o.setAttribute('aria-pressed', o === b); }; $('paint').append(b); }
  Object.assign(input.on, { KeyC: () => { S.cam = (S.cam + 1) % 4; }, KeyL: () => { S.lights = !S.lights; S.auto = false; }, KeyR: () => S.mode === 'drive' && resetCar(), Escape: () => setMode(S.mode === 'drive' ? 'pause' : 'drive') });
  setWeather(params.get('w') || 'sun', true); sky.time = +(params.get('t') || 16.2); $('time').value = sky.time;

  // --- loop ---------------------------------------------------------------------------------------
  // Lower the render resolution when the machine cannot keep up, raise it back when it can.
  let ds = 1, slow = 0;
  const adapt = (ms) => { slow = damp(slow, clamp(ms, 4, 100), 1.2, 0.016); const n = slow > 24 && ds > 0.55 ? ds - 0.1 : slow < 13 && ds < 1 ? ds + 0.1 : ds; if (n !== ds) { ds = n; slow = 18; size(); } };
  const size = () => { const w = innerWidth, h = innerHeight; r.setPixelRatio(Math.min(devicePixelRatio, q.scale) * (q.scale < 1 ? q.scale : 1) * ds); r.setSize(w, h, false); cam.aspect = w / h; post.size(r.domElement.width, r.domElement.height); }; addEventListener('resize', size); size();
  const visuals = (dt, k) => {
    const o = car.root; o.position.lerpVectors(prev.p, cur.p, k); o.quaternion.slerpQuaternions(prev.q, cur.q, k); o.updateMatrixWorld();
    v.wheels.forEach((w, i) => { const c = car.wheels[i]; c.pivot.position.y = damp(c.pivot.position.y, w.cy, 40, dt); c.pivot.rotation.y = w.steer || 0; c.spin.rotation.x = w.rot % (Math.PI * 2); });
    car.steering.rotation.z = damp(car.steering.rotation.z, CONCEPT.wheelTrim - v.steer * 5, 20, dt);
    const night = U.uLampOn.value > 0.4 || sky.w.rain > 0.3 || sky.w.fog > 0.5, on = S.auto ? night : S.lights; if (S.auto) S.lights = night; car.setLights(on, S.mode === 'drive' ? Math.max(v.brake, v.hand) : 0); beam.intensity = on ? 420 : 0;
    car.contact.visible = v.wheels.some((w) => w.ground);
  };
  const frame = (dt) => {
    S.t += dt; input.update(dt); const W = WEATHER[S.weather], w = sky.w; for (const n in W) w[n] = damp(w[n], W[n], 0.35, dt);
    if (S.mode === 'drive') sky.time = (sky.time + dt / 120) % 24; else if (document.activeElement !== $('time')) $('time').value = sky.time;
    env.grip = lerp(1, 0.7, sky.wet);
    if (S.mode !== 'pause') { acc = Math.min(acc + dt, 0.1); while (acc >= 1 / 120) { step(1 / 120); acc -= 1 / 120; } }
    visuals(dt, acc * 120); camera(dt); cam.updateMatrixWorld();
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion); f.y = 0; f.normalize().multiplyScalar(9).add(car.root.position); sky.update(dt, f);
    city.signals.update(S.t); city.mats.lampGlow.color.setRGB(1, 0.74, 0.45).multiplyScalar(0.35 + U.uLampOn.value * 7);
    const fl = city.mats.water.userData.flow; fl.offset.set(S.t * 0.012, S.t * 0.02);
    rain.visible = w.rain > 0.02; rm.uniforms.t.value = S.t % 1000; rm.uniforms.a.value = 0.32 * w.rain; rm.uniforms.col.value.copy(scene.fog.color).multiplyScalar(1.6).addScalar(0.08); const lv = v.body.linvel(); rm.uniforms.vel.value.set(lv.x, lv.y, lv.z);
    r.info.reset(); U.uReflOn.value = 0; reflect(S.t < 0.2); reflectRoad(); post.render(scene, cam, { exposure: sky.exposure, t: S.t, blur: S.mode === 'drive' ? smooth(28, 85, Math.abs(v.speed)) * 0.09 : 0 }); hud(dt);
  };
  $('loadbar').style.width = '95%'; frame(1 / 60);
  let last = performance.now(); const loop = (n) => { if (!params.has('shot')) { if (S.mode === 'drive') adapt(n - last); frame(clamp((n - last) / 1000, 0.001, 0.1)); requestAnimationFrame(loop); } last = n; };
  window.__fc = { S, v, sky, car, cam, city, world, r, post, input, env, frame, step, setMode, spawn, resetCar, setWeather, visuals, nearestLane: (x, z) => nearestLane(city.net, x, z), THREE };
  $('menu').hidden = false; $('load').style.opacity = 0; setTimeout(() => $('load').remove(), 650); window.__ready = true; requestAnimationFrame(loop);
}
boot().catch((err) => { console.error(err); $('loadmsg').textContent = 'The game could not start: ' + err.message; });
