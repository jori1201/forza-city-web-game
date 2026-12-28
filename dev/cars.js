import '@fontsource-variable/archivo/wdth.css';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildCar } from '../src/vehicles/carModel.js';
import { CARS, carById } from '../src/vehicles/specs.js';
await document.fonts.load('700 20px "Archivo Variable"');
const q = new URLSearchParams(location.search);
const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
r.setSize(innerWidth, innerHeight); r.toneMapping = THREE.ACESFilmicToneMapping; r.shadowMap.enabled = true; document.body.append(r.domElement);
const sc = new THREE.Scene(); sc.background = new THREE.Color('#8b9299');
sc.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.02).texture; sc.environmentIntensity = 0.8;
const l = new THREE.DirectionalLight('#fff', 3); l.position.set(3, 6, 4); l.castShadow = true; l.shadow.camera.left = l.shadow.camera.bottom = -4; l.shadow.camera.right = l.shadow.camera.top = 4; l.shadow.mapSize.set(2048, 2048); l.shadow.bias = -0.0005; sc.add(l);
const fl = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ color: '#55585c', roughness: .6 })); fl.rotation.x = -Math.PI / 2; fl.receiveShadow = true; sc.add(fl);
const car = buildCar(carById(q.get('car') || 'saetta')); car.setLights(q.has('lights'), q.has('lights') ? 1 : 0); sc.add(car.root);
if (q.get('color')) car.setPaint('#' + q.get('color'));
const views = { front34: [3.6, 1.35, 4.6], rear34: [3.6, 1.5, -4.6], side: [7, .9, 0], front: [0, .9, 7], rear: [0, .9, -7], top: [0.01, 8, 0], face: [1.4, .9, 3.6], tail: [1.4, 1.1, -3.6] };
window.shot = (v) => {
  if (v === 'cockpit') { const c = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, .05, 100); const e = car.cabin.eye; c.position.copy(e); c.lookAt(e.x, e.y - .12, e.z + 2); r.render(sc, c); return; }
  const c = new THREE.PerspectiveCamera(v.length > 5 ? 32 : 24, innerWidth / innerHeight, .1, 100); c.position.set(...views[v]); c.lookAt(0, v === 'top' ? 0 : .55, 0); r.render(sc, c);
};
shot('front34'); window.info = r.info; window.ready = true;
