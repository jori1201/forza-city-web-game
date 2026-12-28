// HDR pipeline: MSAA scene -> depth ambient occlusion -> bloom -> grade.
import * as THREE from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

const V = 'varying vec2 u; void main(){ u = uv; gl_Position = vec4( position.xy, 0., 1. ); }';
export class Post {
  constructor(r, q) {
    this.r = r; this.q = q; this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.s = new THREE.Scene(); this.quad.frustumCulled = false; this.s.add(this.quad);
    this.main = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: q.msaa, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
    this.aoT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.UnsignedByteType });
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.34, 0.55, 1.15);
    this.ao = new THREE.ShaderMaterial({ depthTest: false, uniforms: { dT: { value: null }, pI: { value: new THREE.Matrix4() }, pM: { value: new THREE.Matrix4() }, res: { value: new THREE.Vector2() } }, vertexShader: V, fragmentShader: /* glsl */`
      varying vec2 u; uniform sampler2D dT; uniform mat4 pI, pM; uniform vec2 res;
      vec3 P( vec2 c ){ vec4 p = pI * vec4( vec3( c, texture2D( dT, c ).x ) * 2. - 1., 1. ); return p.xyz / p.w; }
      void main(){
        float d = texture2D( dT, u ).x; if ( d > .99999 ){ gl_FragColor = vec4( 1. ); return; }
        vec3 p = P( u ); vec2 e = 1. / res; vec3 a = P( u + vec2( e.x, 0. ) ) - p, b = p - P( u - vec2( e.x, 0. ) ), c = P( u + vec2( 0., e.y ) ) - p, f = p - P( u - vec2( 0., e.y ) );
        vec3 n = normalize( cross( abs( a.z ) < abs( b.z ) ? a : b, abs( c.z ) < abs( f.z ) ? c : f ) );
        float R = 1.1, o = 0., s = min( pM[0][0] * R / -p.z * .5, .12 ), j = fract( 52.9829 * fract( dot( gl_FragCoord.xy, vec2( .06711, .00584 ) ) ) );
        for ( int i = 0; i < 12; i ++ ){ float k = ( float( i ) + j ) / 12., t = float( i ) * 2.4 + j * 6.28; vec3 v = P( u + vec2( cos( t ), sin( t ) * res.x / res.y ) * s * k ) - p; float l = length( v ); o += max( 0., dot( n, v / ( l + 1e-4 ) ) - .06 ) * smoothstep( R * 1.6, 0., l ); }
        gl_FragColor = vec4( vec3( clamp( 1. - o / 12. * 2.3, 0., 1. ) ), 1. );
      }` });
    this.fin = new THREE.ShaderMaterial({ depthTest: false, toneMapped: false, uniforms: { T: { value: null }, A: { value: null }, B: { value: null }, dT: { value: null }, res: { value: new THREE.Vector2() }, ex: { value: 1 }, t: { value: 0 }, blur: { value: 0 }, near: { value: 0.1 }, far: { value: 3000 }, aoOn: { value: 1 }, dmg: { value: 0 } }, vertexShader: V, fragmentShader: /* glsl */`
      varying vec2 u; uniform sampler2D T, A, B, dT; uniform vec2 res; uniform float ex, t, blur, near, far, aoOn;
      float lz( float d ){ return near * far / ( far - d * ( far - near ) ); }
      vec3 aces( vec3 v ){ v = mat3( .59719, .076, .0284, .35458, .90834, .13383, .04823, .01566, .83777 ) * v; vec3 a = v * ( v + .0245786 ) - .000090537, b = v * ( .983729 * v + .4329510 ) + .238081; return clamp( mat3( 1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602 ) * ( a / b ), 0., 1. ); }
      void main(){
        vec2 q = u - .5; float z = lz( texture2D( dT, u ).x ), j = fract( 52.98 * fract( dot( gl_FragCoord.xy, vec2( .0671, .00584 ) ) ) );
        vec3 c = texture2D( T, u ).rgb;
        float bl = blur * smoothstep( 7., 26., z ) * smoothstep( .10, .6, length( q ) );
        if ( bl > .001 ){ float w = 1.; for ( int i = 1; i < 7; i ++ ){ vec2 s = u - q * bl * ( float( i ) + j - .5 ) / 7.; float k = step( 6., lz( texture2D( dT, s ).x ) ); c += texture2D( T, s ).rgb * k; w += k; } c /= w; }
        if ( aoOn > .5 ){ float a = 0.; vec2 e = 2. / res; for ( int x = -1; x < 2; x ++ ) for ( int y = -1; y < 2; y ++ ) a += texture2D( A, u + vec2( float( x ), float( y ) ) * e ).r; a /= 9.; c *= mix( 1., a, .8 * exp( -z * .012 ) ); }
        c += texture2D( B, u ).rgb; c *= ex * 1.45;
        c = aces( c );
        float l = dot( c, vec3( .2126, .7152, .0722 ) ); c = mix( vec3( l ), c, 1.12 );
        c = mix( c * vec3( .955, .995, 1.06 ), c * vec3( 1.045, 1.005, .955 ), smoothstep( 0., .75, l ) ); // cool shadows, warm highlights
        c *= 1. - dot( q, q ) * .42;
        c = mix( c * 12.92, 1.055 * pow( max( c, 1e-5 ), vec3( 1. / 2.4 ) ) - .055, step( .0031308, c ) );
        c += ( fract( sin( dot( gl_FragCoord.xy + t * 60., vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) - .5 ) * .018;
        gl_FragColor = vec4( c, 1. );
      }` });
  }
  size(w, h) { this.main.setSize(w, h); this.aoT.setSize(w >> 1, h >> 1); this.bloom.setSize(w, h); this.ao.uniforms.res.value.set(w / 2, h / 2); this.fin.uniforms.res.value.set(w, h); }
  pass(m, t) { this.quad.material = m; this.r.setRenderTarget(t); this.r.render(this.s, this.cam); }
  render(scene, cam, o) {
    const r = this.r; r.setRenderTarget(this.main); r.clear(); r.render(scene, cam); this.info = { calls: r.info.render.calls, tris: r.info.render.triangles };
    const f = this.fin.uniforms; f.aoOn.value = this.q.ao ? 1 : 0;
    if (this.q.ao) { const a = this.ao.uniforms; a.dT.value = this.main.depthTexture; a.pI.value.copy(cam.projectionMatrixInverse); a.pM.value.copy(cam.projectionMatrix); this.pass(this.ao, this.aoT); }
    this.bloomOut();
    f.T.value = this.main.texture; f.A.value = this.aoT.texture; f.dT.value = this.main.depthTexture; f.B.value = this.bloom.renderTargetsHorizontal[0].texture; f.ex.value = o.exposure; f.t.value = o.t % 100; f.blur.value = o.blur; f.near.value = cam.near; f.far.value = cam.far;
    this.pass(this.fin, null);
  }
  bloomOut() { // run the addon's chain without its final additive blend onto the scene
    const b = this.bloom, r = this.r, saved = b.blendMaterial; b.blendMaterial = this.noop ??= new THREE.MeshBasicMaterial({ visible: false }); b.render(r, null, this.main, 0, false); b.blendMaterial = saved;
  }
}
