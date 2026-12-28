// Sun, sky, clouds, image-based light, cascaded shadow lights, and time of day.
import * as THREE from 'three';
import { U } from './materials.js';
import { clamp, lerp, smooth } from '../core/util.js';

const ramp = (keys, e) => { let i = 0; while (i < keys.length - 2 && e > keys[i + 1][0]) i++; const [a, A] = keys[i], [b, B] = keys[i + 1], t = clamp((e - a) / (b - a)); return new THREE.Color(A).lerp(new THREE.Color(B), t); };
const ZEN = [[-0.3, '#02040a'], [-0.1, '#0a1530'], [0.0, '#26406e'], [0.12, '#2c5ea0'], [0.5, '#1b52a6'], [1, '#1b52a6']];
const HOR = [[-0.3, '#070a12'], [-0.1, '#2a2b40'], [-0.01, '#c8794f'], [0.08, '#e2b48a'], [0.25, '#a9c3da'], [1, '#a5c4e0']];
const SUN = [[-0.05, '#ff4a12'], [0.04, '#ff8038'], [0.15, '#ffbe82'], [0.4, '#fff0dc'], [1, '#fff8f0']];

export class Sky {
  constructor(scene, renderer, noise, q) {
    this.scene = scene; this.r = renderer;
    this.u = { zen: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, sunC: { value: new THREE.Color() }, dir: { value: new THREE.Vector3() }, cloud: { value: 0.35 }, night: { value: 0 }, t: { value: 0 }, noise: { value: noise }, disc: { value: 1 }, cloudL: { value: new THREE.Color() }, cloudD: { value: new THREE.Color() } };
    const mat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: true, uniforms: this.u, toneMapped: false,
      vertexShader: 'varying vec3 d; void main(){ d = position; vec4 p = projectionMatrix * mat4( mat3( modelViewMatrix ) ) * vec4( position, 1. ); gl_Position = p.xyww; }',
      fragmentShader: /* glsl */`
      varying vec3 d; uniform vec3 zen, hor, sunC, dir, cloudL, cloudD; uniform float cloud, night, t, disc; uniform sampler2D noise;
      float h( vec3 p ){ p = fract( p * .1031 ); p += dot( p, p.yzx + 33.33 ); return fract( ( p.x + p.y ) * p.z ); }
      float dens( vec2 p ){ float a = texture2D( noise, p * .055 + t * .00035 ).b, b = texture2D( noise, p * .19 - t * .0006 ).r, c = texture2D( noise, p * .61 ).g; float n = a * .58 + b * .28 + c * .14; return smoothstep( 1. - cloud * .82 - .12, 1.18 - cloud * .62, n + .22 ); }
      void main(){
        vec3 v = normalize( d ); float y = max( v.y, 0. ), sd = max( dot( v, dir ), 0. );
        vec3 c = mix( hor, zen, pow( smoothstep( 0., .75, y + .02 ), .62 ) );
        c += sunC * ( .30 * pow( sd, 9. ) * ( 1. - y ) + .5 * pow( sd, 90. ) ) * ( 1. - cloud * .8 );
        if ( night > .01 && v.y > 0. ){ vec3 q = v * 210., g = floor( q ); float s = step( .9975, h( g ) ) * smoothstep( .5, .0, length( fract( q ) - .5 ) ); c += s * night * vec3( .8, .85, 1. ) * smoothstep( 0., .3, v.y ) * ( 1. - cloud ); vec3 m = normalize( vec3( -.45, .55, .5 ) ); float md = dot( v, m ); c += night * ( vec3( .9, .93, 1. ) * smoothstep( .99985, .99992, md ) * 1.6 + vec3( .05, .06, .09 ) * pow( max( md, 0. ), 60. ) ); }
        c += sunC * smoothstep( .99985, .99994, sd ) * 42. * disc;
        if ( v.y > .015 ){
          vec2 p = v.xz / ( v.y + .11 ) * 1.6; float a = dens( p );
          if ( a > .002 ){
            vec2 L = normalize( dir.xz + 1e-4 ) * .16; float s = dens( p + L ) * .6 + dens( p + L * 2.3 ) * .4;
            float lit = exp( -s * 2.1 ) * ( 1. - .35 * a );
            vec3 cc = mix( cloudD, cloudL, lit ) + sunC * pow( sd, 14. ) * .55 * ( 1. - a );
            c = mix( c, cc, a * smoothstep( .015, .16, v.y ) * .96 );
          }
        }
        if ( v.y < 0. ) c = mix( c, hor * .32 , smoothstep( 0., -.12, v.y ) );
        gl_FragColor = vec4( c, 1. );
      }` });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat); this.dome.frustumCulled = false; this.dome.renderOrder = -10; scene.add(this.dome);
    this.envScene = new THREE.Scene(); this.envDome = new THREE.Mesh(this.dome.geometry, mat); this.envDome.scale.setScalar(50); this.envScene.add(this.envDome);
    this.pm = new THREE.PMREMGenerator(renderer);
    scene.fog = new THREE.FogExp2('#a0b0c0', 0.0008);
    this.L = q.cascades.map((ext, i) => { const l = new THREE.DirectionalLight('#fff', 1); l.castShadow = true; const s = l.shadow; s.mapSize.set(q.shadow, q.shadow); s.camera.left = s.camera.bottom = -ext; s.camera.right = s.camera.top = ext; s.camera.near = 1; s.camera.far = 900; s.bias = [-0.00025, -0.0005, -0.0011][i]; s.normalBias = [0.02, 0.06, 0.2][i]; s.radius = [2.2, 1.6, 1.2][i]; s.autoUpdate = false; scene.add(l, l.target); return Object.assign(l, { ext }); });
    this.envAt = -99; this.k = 0; this.time = 17.2; this.w = { cloud: 0.35, rain: 0, fog: 0 }; this.wet = 0;
  }
  update(dt, focus, exposure) {
    const w = this.w, h = this.time, a = (h - 6) / 12 * Math.PI, el = Math.sin(a) * 0.86; this.k++;
    const D = this.u.dir.value.set(Math.cos(a) * 0.95, el, 0.42).normalize(), e = D.y, day = smooth(-0.08, 0.16, e), nt = 1 - smooth(-0.14, 0.03, e), oc = smooth(0.4, 0.86, w.cloud);
    const grey = new THREE.Color('#8d959d').multiplyScalar(0.05 + 0.62 * day);
    this.u.zen.value.copy(ramp(ZEN, e)).lerp(grey, oc * 0.85); this.u.hor.value.copy(ramp(HOR, e)).lerp(grey.clone().multiplyScalar(1.25), oc * 0.9).multiplyScalar(1.1);
    if (nt > 0) this.u.hor.value.lerp(new THREE.Color('#1c1a20'), nt * 0.6); // sky glow over the city
    const sc = ramp(SUN, e); this.u.sunC.value.copy(sc).multiplyScalar(day * (1 - oc * 0.96)); this.u.disc.value = 1 - oc;
    this.u.cloudL.value.copy(sc).multiplyScalar(1.45 * day * (1 - oc * 0.45)).lerp(grey.clone().multiplyScalar(1.45), oc * 0.8); this.u.cloudD.value.copy(this.u.zen.value).lerp(this.u.hor.value, 0.6).multiplyScalar(0.72);
    this.u.cloudL.value.add(new THREE.Color(0.020, 0.024, 0.036).multiplyScalar(nt)); this.u.cloud.value = w.cloud; this.u.night.value = nt; this.u.t.value += dt * 1.4;
    // Moon takes over as the key light at night.
    const moon = e < -0.03, dir = moon ? new THREE.Vector3(-0.45, 0.62, 0.5).normalize() : D.clone().setY(Math.max(D.y, 0.05)).normalize(), I = moon ? 0.16 * nt * (1 - oc * 0.8) : 5.2 * smooth(-0.03, 0.14, e) * (1 - oc);
    this.L.forEach((l, i) => {
      l.color.copy(moon ? new THREE.Color('#9db4e0') : sc); l.intensity = i ? 0 : I;
      const every = [1, 2, 6][i];
      if ((this.k + i) % every && this.L0 && this.L0.dot(dir) > 0.99995 && l.position.distanceTo(l.target.position) > 1 && l.last?.distanceTo(focus) < l.ext * 0.35) return;
      // Snap to texels so shadows do not shimmer while driving.
      const tx = l.ext * 2 / l.shadow.mapSize.x, zx = dir, xx = new THREE.Vector3(0, 1, 0).cross(zx).normalize(), yx = zx.clone().cross(xx), f = focus;
      const p = xx.clone().multiplyScalar(Math.round(f.dot(xx) / tx) * tx).add(yx.multiplyScalar(Math.round(f.dot(yx) / tx) * tx)).add(zx.clone().multiplyScalar(f.dot(zx)));
      l.target.position.copy(p); l.position.copy(p).addScaledVector(dir, 450); l.target.updateMatrixWorld(); l.updateMatrixWorld(); l.shadow.needsUpdate = true; l.last = focus.clone();
    });
    this.L0 = dir.clone();
    this.wet = clamp(this.wet + dt * (w.rain > 0.05 ? 0.09 : -0.022)); U.uWet.value = this.wet; U.uRain.value = w.rain; U.uTime.value += dt;
    U.uLampOn.value = 1 - smooth(-0.02, 0.10, e * (1 - oc * 0.5)); U.uLit.value = U.uLampOn.value * lerp(0.34, 0.14, h < 5 || h > 23.5 ? 1 : 0);
    U.uSunDir.value.copy(D); U.uSunFog.value.copy(sc).multiplyScalar(0.55 * day * (1 - oc));
    this.scene.fog.color.copy(this.u.hor.value).lerp(this.u.zen.value, 0.22).multiplyScalar(0.92); this.scene.fog.density = 0.00062 + w.fog * 0.0065 + w.rain * 0.0011 + oc * 0.0003;
    this.exposure = lerp(1.35, lerp(1.45, 1.0, smooth(0.1, 0.6, e)) * lerp(1, 1.25, oc), day);
    const key = h * 1 + w.cloud * 3 + w.fog * 3; if (Math.abs(key - this.envAt) > 0.09) { this.envAt = key; const o = this.env; this.u.disc.value *= 0.02; this.env = this.pm.fromScene(this.envScene, 0, 0.1, 100); this.u.disc.value = 1 - oc; this.scene.environment = this.env.texture; o?.dispose(); }
    this.scene.environmentIntensity = lerp(4, 2.7, day); void exposure;
  }
}
