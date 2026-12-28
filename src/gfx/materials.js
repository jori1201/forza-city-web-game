// Shared material behaviour. Every lit material passes through `patch`, which
// adds: street-lamp light sampled from a city-wide light map, sun-tinted height
// fog, wet-road shading with screen-space planar reflections, and per-window
// night lighting for facades. Cascaded shadows are installed globally.
import * as THREE from 'three';

const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
black.needsUpdate = true;

export const U = {
  uLamp: { value: black }, uLampOn: { value: 0 }, uLampRect: { value: new THREE.Vector4(0, 0, 1, 1) },
  uNoise: { value: black }, uTime: { value: 0 }, uWet: { value: 0 }, uRain: { value: 0 },
  uRefl: { value: black }, uReflOn: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunFog: { value: new THREE.Color(0, 0, 0) },
  uLit: { value: 0 }, uFogH: { value: 0.012 }, uShade: { value: 1 },
};

// --- cascaded shadow maps ---------------------------------------------------
// Three concentric cascades around the player. The first cascade whose map
// contains the fragment wins; light is applied once, from light 0.
{
  const src = THREE.ShaderChunk.lights_fragment_begin;
  const a = src.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )');
  const b = src.indexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 )');
  if (a < 0 || b < 0) throw new Error('three.js light chunk layout changed');
  THREE.ShaderChunk.lights_fragment_begin = src.slice(0, a) + /* glsl */`
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
  DirectionalLight directionalLight;
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
    DirectionalLightShadow directionalLightShadow;
    float csmShadow = 1.0; bool csmHit = false; vec3 csmC;
    #pragma unroll_loop_start
    for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
      csmC = vDirectionalShadowCoord[ i ].xyz / vDirectionalShadowCoord[ i ].w;
      if ( ! csmHit && receiveShadow && csmC.x > 0.012 && csmC.x < 0.988 && csmC.y > 0.012 && csmC.y < 0.988 && csmC.z < 1.0 ) {
        directionalLightShadow = directionalLightShadows[ i ];
        csmShadow = getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] );
        csmHit = true;
      }
    }
    #pragma unroll_loop_end
    directionalLight = directionalLights[ 0 ];
    getDirectionalLightInfo( directionalLight, directLight );
    directLight.color *= csmShadow;
    RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  #else
    #pragma unroll_loop_start
    for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
      directionalLight = directionalLights[ i ];
      getDirectionalLightInfo( directionalLight, directLight );
      RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
    }
    #pragma unroll_loop_end
  #endif
#endif
` + src.slice(b);
}

const VERT_P = 'varying vec3 vWp;\n#ifdef FACADE\nattribute float aSeed; flat varying float vSeed;\n#endif\n';
const VERT = /* glsl */`
  vec4 wpP = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    wpP = instanceMatrix * wpP;
  #endif
  vWp = ( modelMatrix * wpP ).xyz;
  #ifdef FACADE
    vSeed = aSeed;
  #endif
`;
const FRAG_P = /* glsl */`
varying vec3 vWp;
uniform sampler2D uLamp, uNoise, uRefl; uniform vec4 uLampRect; uniform vec2 uRes;
uniform float uLampOn, uTime, uWet, uRain, uReflOn, uLit, uFogH, uShade; uniform vec3 uSunDir, uSunFog;
#ifdef FACADE
  flat varying float vSeed;
  uniform vec2 uCells;
#endif
float h21( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
float gWet = 0.0, gPud = 0.0;
`;
const ROAD_COL = /* glsl */`
  {
    float n1 = texture2D( uNoise, vWp.xz * 0.011 ).r, n2 = texture2D( uNoise, vWp.xz * 0.047 ).g, n3 = texture2D( uNoise, vWp.xz * 0.0031 ).r;
    diffuseColor.rgb *= 0.72 + 0.34 * n1 + 0.24 * n3;
    gWet = uWet;
    gPud = smoothstep( 0.60, 0.72, n1 * 0.6 + n2 * 0.4 + uWet * 0.13 - 0.02 ) * smoothstep( 0.25, 0.9, uWet );
    diffuseColor.rgb *= mix( 1.0, 0.5, gWet * 0.9 );
  }
`;
const ROAD_ROUGH = /* glsl */`
  roughnessFactor = mix( roughnessFactor, 0.34, gWet * 0.85 );
  roughnessFactor = mix( roughnessFactor, 0.05, gPud );
`;
const ROAD_NORM = /* glsl */`
  {
    vec3 upV = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
    normal = normalize( mix( normal, upV, gPud * 0.96 + gWet * 0.25 * ( 1.0 - gPud ) ) );
    if ( uRain > 0.01 ) {
      vec2 rp = vec2( 0.0 );
      for ( int k = 0; k < 2; k ++ ) {
        vec2 q = vWp.xz * ( 2.6 + float( k ) * 1.3 ) + float( k ) * 7.3, c = floor( q ), f = fract( q ) - 0.5;
        float ph = h21( c ), t = fract( uTime * 1.5 + ph ), d = length( f + ( vec2( h21( c + 3.1 ), h21( c + 9.7 ) ) - 0.5 ) * 0.5 );
        rp += f / max( d, 0.02 ) * sin( ( d - t * 0.5 ) * 42.0 ) * smoothstep( 0.09, 0.0, abs( d - t * 0.5 ) ) * ( 1.0 - t );
      }
      rp *= uRain * 0.16 * ( 0.35 + 0.65 * gPud ) * smoothstep( 45.0, 8.0, length( vViewPosition ) );
      normal = normalize( normal + ( viewMatrix * vec4( rp.x, 0.0, rp.y, 0.0 ) ).xyz );
    }
  }
`;
const ROAD_REFL = /* glsl */`
  if ( uReflOn > 0.5 && gWet > 0.02 ) {
    vec3 wn = inverseTransformDirection( normal, viewMatrix );
    float dist = length( vViewPosition );
    vec2 suv = vec2( 1.0 - gl_FragCoord.x / uRes.x, gl_FragCoord.y / uRes.y ) + wn.xz * vec2( 0.16, 0.10 ) / ( 1.0 + dist * 0.035 );
    float spread = mix( 0.045, 0.004, gPud ) * ( 0.4 + 0.6 * h21( gl_FragCoord.xy * 0.37 ) );
    vec3 rc = texture2D( uRefl, suv ).rgb * 0.36 + texture2D( uRefl, suv + vec2( 0.0, spread ) ).rgb * 0.26 + texture2D( uRefl, suv - vec2( 0.0, spread * 0.8 ) ).rgb * 0.22 + texture2D( uRefl, suv + vec2( 0.0, spread * 2.1 ) ).rgb * 0.16;
    float nv = saturate( dot( normal, normalize( vViewPosition ) ) );
    float F = 0.035 + 0.965 * pow( 1.0 - nv, 5.0 );
    float m = gWet * mix( 0.62, 1.0, gPud );
    outgoingLight = outgoingLight - reflectedLight.indirectSpecular * m + min( rc, vec3( 14.0 ) ) * F * m * mix( 0.8, 1.0, gPud );
  }
`;
const FACADE_EMI = /* glsl */`
  {
    float wm = texture2D( roughnessMap, vRoughnessMapUv ).r;
    vec2 cell = floor( vRoughnessMapUv * uCells + 0.001 );
    float r1 = h21( cell + vSeed * 17.0 ), r2 = h21( cell * 1.7 + vSeed * 5.0 + 3.0 ), r3 = h21( vec2( floor( cell.y ), vSeed * 9.0 ) );
    float on = step( r1, uLit * ( 0.45 + 0.75 * r3 ) + FLIT * uLampOn );
    vec2 f = fract( vRoughnessMapUv * uCells );
    vec3 wc = mix( vec3( 1.0, 0.62, 0.30 ), vec3( 0.86, 0.92, 1.0 ), step( FACADE, r2 ) );
    totalEmissiveRadiance += wc * wm * on * ( 0.35 + 0.65 * r2 ) * ( 0.55 + 0.45 * f.y ) * 0.8 * step( 0.001, uLampOn );
  }
`;
const FACADE_REFL = /* glsl */`
  {
    vec3 wn = inverseTransformDirection( normal, viewMatrix );
    vec3 rd = reflect( normalize( vWp - cameraPosition ), wn );
    float open = smoothstep( -0.05, 0.42, rd.y + ( vWp.y - 26.0 ) * 0.012 );
    outgoingLight -= reflectedLight.indirectSpecular * ( 1.0 - open ) * 0.72;
  }
`;
const LAMPS = /* glsl */`
  if ( uLampOn > 0.001 ) {
    vec4 lm = texture2D( uLamp, ( vWp.xz - uLampRect.xy ) * uLampRect.zw );
    float hh = max( 0.0, vWp.y - ( lm.a * 60.0 - 20.0 ) );
    float up = inverseTransformDirection( normal, viewMatrix ).y;
    outgoingLight += diffuseColor.rgb * lm.rgb * uLampOn * 5.0 * exp( -hh * 0.16 ) * ( 0.55 + 0.45 * up ) * LAMPK;
  }
`;
const FOG = /* glsl */`
#ifdef USE_FOG
  {
    vec3 rv = vWp - cameraPosition; float fd = length( rv );
    float hf = mix( 1.0, saturate( ( 1.0 - exp( -max( vWp.y, 0.0 ) * uFogH ) ) / max( vWp.y * uFogH, 1e-3 ) ), 0.85 );
    float ff = 1.0 - exp( -fogDensity * fogDensity * fd * fd * hf * hf );
    float sg = pow( max( dot( rv / fd, uSunDir ), 0.0 ), 6.0 );
    gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor + uSunFog * sg, ff );
  }
#endif
`;

export function patch(mat, o = {}) {
  const defs = [];
  if (o.road) defs.push('ROAD');
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    if (o.facade) s.uniforms.uCells = { value: new THREE.Vector2(...o.facade.cells) };
    const fd = o.facade ? `#define FACADE ${(o.facade.warm ?? 0.8).toFixed(3)}\n#define FLIT ${(o.facade.lit ?? 0).toFixed(3)}\n` : '';
    s.vertexShader = fd + s.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_P)
      .replace('#include <project_vertex>', '#include <project_vertex>\n' + VERT);
    let f = fd + `#define LAMPK ${(o.lamp ?? 1).toFixed(3)}\n` + s.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG_P);
    if (o.road) f = f.replace('#include <color_fragment>', '#include <color_fragment>\n' + ROAD_COL)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + ROAD_ROUGH)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + ROAD_NORM);
    if (o.paint) f = f.replace('#include <map_fragment>', `
      vec4 txl = texture2D( map, vMapUv );
      diffuseColor = vec4( txl.rgb * mix( vec3( 1.0 ), diffuse, texture2D( roughnessMap, vRoughnessMapUv ).r ), txl.a );`);
    if (o.facade) f = f.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + FACADE_EMI);
    if (o.wind) s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', `#include <begin_vertex>
      { vec3 o = instanceMatrix[3].xyz; float a = uTime * 1.3 + o.x * 0.7 + o.z * 0.4; float k = max( position.y - 2.0, 0.0 ) * 0.012;
        transformed.x += sin( a + position.y ) * k; transformed.z += cos( a * 0.83 + position.x * 2.0 ) * k; }`);
    f = f.replace('#include <opaque_fragment>', (o.road ? ROAD_REFL : '') + (o.facade ? FACADE_REFL : '') + (o.lamp === 0 ? '' : LAMPS)
      + (o.glass ? /* glsl */`
      { vec3 sp = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
        #ifdef USE_CLEARCOAT
          sp += clearcoatSpecularDirect + clearcoatSpecularIndirect;
        #endif
        float cl = texture2D( alphaMap, vAlphaMapUv ).r;
        diffuseColor.a = clamp( mix( opacity, 0.06, cl ) + dot( sp, vec3( 0.35 ) ), 0.0, 0.97 ); }` : '')
      + '\n#include <opaque_fragment>').replace('#include <fog_fragment>', FOG);
    s.fragmentShader = f;
    o.after?.(s);
  };
  const key = JSON.stringify([!!o.road, o.facade?.warm, o.facade?.lit, o.facade?.cells, !!o.facade, !!o.glass, !!o.wind, !!o.paint, o.lamp ?? 1, o.key]);
  mat.customProgramCacheKey = () => key;
  return mat;
}

export const std = (p, o) => patch(new THREE.MeshStandardMaterial(p), o);
export const phys = (p, o) => patch(new THREE.MeshPhysicalMaterial(p), o);
