import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { frame } from '../frame'
import { BED_Y, X_FILL, local } from '../timeline'
import { CAN_R } from '../can/profiles'
import { GAS, VESSELS, fillLevel, POUR, valve } from './vessels'

/**
 * The liquid of stations 01, 02 and 05 as one continuous fluid (high tier).
 *
 * Tens of thousands of particles are placed in the vertex shader as a pure function of
 * the scroll (plus idle time), splatted as spheres into a depth buffer, smoothed into a
 * single surface and shaded as a physical, refracting material. Particles leave the can
 * exactly where and when its wall dissolves: both use the same noise.
 */

const N_BODY = 9000
const N_RING = 9000
const N_STREAM = 7000
const N_LOOSE = 700
const N_FILL = 2600
const COUNT = N_BODY + N_RING + N_STREAM + N_LOOSE + N_FILL

const simVert = /* glsl */ `
precision highp float;
attribute vec4 aSeed; attribute float aKind; attribute vec3 aDir;
uniform mat4 uCan; uniform float uO; uniform float uPour; uniform float uTime; uniform float uH; uniform float uFlow;
uniform vec4 uVessel[5]; uniform float uSurf[5]; uniform vec2 uWin[5]; uniform vec3 uNozzle; uniform float uFillTop;
varying float vR; varying vec3 vC;
float hash31(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p){
  vec3 i = floor(p); vec3 f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(hash31(i),hash31(i+vec3(1,0,0)),f.x), mix(hash31(i+vec3(0,1,0)),hash31(i+vec3(1,1,0)),f.x), f.y),
    mix(mix(hash31(i+vec3(0,0,1)),hash31(i+vec3(1,0,1)),f.x), mix(hash31(i+vec3(0,1,1)),hash31(i+vec3(1,1,1)),f.x), f.y), f.z);
}
float fbm(vec3 p){ float a = 0.5, s = 0.0; for(int i=0;i<4;i++){ s += a*vnoise(p); p *= 2.03; a *= 0.5; } return s; }
vec3 rotY(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(c*p.x + s*p.z, p.y, c*p.z - s*p.x); }
vec3 rotX(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(p.x, c*p.y - s*p.z, s*p.y + c*p.z); }
vec3 rotZ(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(c*p.x - s*p.y, s*p.x + c*p.y, p.z); }
float ss(float a, float b, float x){ return smoothstep(a, b, x); }

const float BODY_R = 0.4;
vec3 bodyCentre(){ return vec3(0.0, mix(0.04, 0.84, ss(0.0, 0.2, uPour)), 0.0); }

void main(){
  float r = 0.0; vec3 p = vec3(0.0);
  if (aKind < 2.5) {
    // --- leaves the can wall as the wall there dissolves
    // the wall maps onto the target without tangling: the body closes like a bag, each ribbon unwinds as a helix
    float ca = atan(aDir.z, aDir.x), ch = aDir.y * 0.5 + 0.5;
    if (aKind > 0.5 && aKind < 1.5) { ca = aSeed.y * 12.5663706 + step(0.5, aSeed.w) * 3.14159 + aDir.x * 0.5; ch = aSeed.y; }
    else if (aKind > 1.5) ch = aSeed.x;
    vec3 cd = vec3(cos(ca), 0.0, sin(ca));
    float hy = 0.03 + ch * 1.5;
    float cr = ${CAN_R.toFixed(3)} * (1.0 - 0.16 * smoothstep(1.38, 1.52, hy)) * (0.78 + 0.22 * smoothstep(0.0, 0.1, hy));
    vec3 onCan = vec3(cd.x * cr, hy, cd.z * cr);
    float dn = fbm(onCan * 5.5 + vec3(0.0, onCan.y * 1.5, 0.0));
    float y = clamp(dn / 1.15, 0.0, 1.0);
    float rel = (0.5 - sin(asin(1.0 - 2.0 * y) / 3.0)) * 0.4;
    // first the wall turns to liquid where it stands, then the liquid can unwinds, top first
    float born = clamp((uO - rel) / 0.05, 0.0, 1.0);
    float k = clamp((uO - 0.2 - 0.2 * (1.0 - ch) - (aKind > 1.5 ? 0.06 * aSeed.w : 0.0)) / 0.42, 0.0, 1.0);
    float sag = ss(0.0, 0.3, uO - rel);
    vec3 from = (uCan * vec4(onCan, 1.0)).xyz;
    vec3 nrm = normalize((uCan * vec4(cd, 0.0)).xyz);

    // --- where it is heading
    float gather = ss(0.62, 1.0, uO);
    float empty = ss(0.12, 0.8, uPour);
    vec3 to; float size;
    if (aKind < 0.5) {
      // the body: a breathing sphere that keeps its volume as the rings join it
      float R = BODY_R * mix(0.78, 1.0, gather) * pow(max(1.0 - empty, 0.0), 0.3333);
      vec3 q = rotY(aDir, uTime * 0.12);
      float w = 0.16 * (vnoise(q * 1.5 + uTime * 0.33) - 0.5) + 0.05 * (vnoise(q * 4.0 - uTime * 0.5) - 0.5);
      // it stretches as it is drawn up and starts to pour
      float st = ss(0.0, 0.16, uPour) * (1.0 - ss(0.16, 0.3, uPour));
      to = q * R * (1.0 + w * 2.0) * vec3(1.0 - st * 0.16, 1.0 + st * 0.34, 1.0 - st * 0.16) + bodyCentre();
      size = mix(0.045, 0.03, empty) * step(empty, 0.985);
    } else if (aKind < 1.5) {
      // two ribbons of liquid in orbit; they spiral into the body
      float id = step(0.5, aSeed.w);
      float a = aSeed.y * 6.2831853 + (uTime * 0.16 + uO * 2.6) * (id < 0.5 ? 1.0 : -0.8);
      float ph = aSeed.y * 6.2831853;
      float R = mix(id < 0.5 ? 0.8 : 1.02, 0.2, gather) + 0.05 * sin(ph * 3.0 + uTime * 0.4);
      // ribbon section swells and thins along its length, down to separate beads
      float sw = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(ph * (id < 0.5 ? 2.0 : 3.0) + id * 2.0 + uTime * 0.25), 1.3);
      vec2 td = normalize(aDir.xy + 1e-4); vec3 tube = vec3(cos(a) * td.x, td.y, sin(a) * td.x) * 0.05 * sw;
      to = vec3(cos(a) * R, 0.06 * sin(ph * 2.0 + uTime * 0.5), sin(a) * R) + tube;
      to = id < 0.5 ? rotZ(rotX(to, 0.42), 0.3) : rotZ(rotX(to, -0.5), -0.42);
      to += bodyCentre();
      size = 0.034 * (0.4 + 0.6 * sw) * (1.0 - ss(0.94, 1.0, gather));
    } else {
      // loose drops that never quite settle
      float a = aSeed.y * 6.2831853 + uTime * 0.07 + uO * 1.6;
      float R = 0.62 + aSeed.z * 0.75;
      to = vec3(cos(a) * R, (aSeed.x - 0.5) * 1.5 + 0.05 * sin(uTime * 0.6 + aSeed.w * 20.0), sin(a) * R);
      to = mix(to, bodyCentre(), ss(0.1 + aSeed.w * 0.5, 0.7 + aSeed.w * 0.3, gather));
      size = (0.008 + pow(aSeed.w, 5.0) * 0.034) * (1.0 - ss(0.75, 1.0, gather));
    }
    // --- the road there: peels off the wall, is caught by the swirl, settles
    float e = k * k * (3.0 - 2.0 * k);
    float rip = vnoise(vec3(onCan.x * 5.0, onCan.y * 3.4 + uTime * 0.5, onCan.z * 5.0)) - 0.35;
    vec3 peel = from + nrm * (0.02 + sag * 0.07 * rip + 0.2 * ss(0.0, 0.7, k)) + vec3(0.0, 0.1 * k, 0.0);
    vec3 swirl = rotY(to - vec3(0.0, to.y, 0.0), -1.7 * (1.0 - e)) + vec3(0.0, to.y, 0.0);
    p = mix(peel, swirl, ss(0.16, 1.0, e));
    float mid = sin(3.14159 * k);
    p += (vec3(vnoise(from * 1.7 + 3.0 + e), vnoise(from * 1.7 + 17.0 + e), vnoise(from * 1.7 + 41.0 + e)) - 0.5) * (aKind > 1.5 ? 0.7 : 0.2) * mid;
    r = mix(aKind > 1.5 ? 0.0 : 0.034, size, ss(0.0, 0.6, k)) * born;
    if (aKind > 1.5) r = size * ss(0.02, 0.2, k);
  } else if (aKind < 3.5) {
    // --- poured streams, one per vessel: up and over the rim, then straight down
    int i = int(aSeed.w * 4.999);
    vec4 v = uVessel[i]; vec2 w = uWin[i];
    float u = fract(aSeed.y - uTime * -0.22);
    float head = clamp((uPour - w.x) / 0.14, 0.0, 1.0), tail = clamp((uPour - w.y) / 0.14, 0.0, 1.0);
    if (u < head && u >= tail) {
      vec3 c = bodyCentre(); vec3 d = normalize(vec3(v.x, 0.0, v.z) + vec3(1e-4, 0.0, 0.0));
      float isMain = step(length(v.xz), 0.01);
      vec3 s = c + mix(d * 0.3 + vec3(0.0, -0.06, 0.0), vec3(0.0, -0.26, 0.0), isMain) * pow(max(1.0 - ss(0.12, 0.8, uPour), 0.02), 0.3333);
      float rim = v.y + 0.1;
      float cut = mix(0.56, 0.02, isMain);
      vec3 end = vec3(v.x, uSurf[i], v.z);
      if (u < cut) {
        float q = u / cut;
        p = mix(s, vec3(v.x, rim, v.z), vec3(q, q * q, q));
        p.y += 0.34 * 4.0 * q * (1.0 - q) * length(v.xz) * 0.5;
      } else {
        float q = (u - cut) / (1.0 - cut);
        vec3 a = mix(vec3(v.x, rim, v.z), s, isMain);
        p = vec3(v.x, mix(a.y, end.y, q * (0.55 + 0.45 * q)), v.z);
      }
      float thin = mix(0.034, 0.02, u) * mix(1.0, 1.35, isMain) * min(1.0, v.w * 6.0);
      p += aDir * thin * 0.42 * (1.0 + 0.12 * sin(u * 16.0 - uTime * 4.0 + float(i)));
      r = thin * 0.95 * ss(0.0, 0.04, head - u) * ss(0.0, 0.03, u - tail + 0.03);
    }
  } else {
    // --- station 05: the filling valve
    float u = fract(aSeed.y + uTime * 1.1);
    float top = uNozzle.y, bot = uFillTop;
    if (uFlow > 0.002 && u < uFlow * 1.02) {
      float a = aSeed.x * 6.2831853;
      float y = mix(top, bot, u * (0.6 + 0.4 * u));
      float rad = mix(0.027, 0.017, u) * (1.0 + 0.1 * sin(u * 24.0 - uTime * 16.0));
      p = vec3(uNozzle.x + cos(a) * rad * aSeed.z, y, uNozzle.z + sin(a) * rad * aSeed.z);
      r = 0.016;
    }
  }
  vC = (viewMatrix * vec4(p, 1.0)).xyz; vR = r;
  gl_Position = r > 0.0004 ? projectionMatrix * vec4(vC, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
  gl_PointSize = r > 0.0004 ? max(1.0, 2.0 * r * projectionMatrix[1][1] * uH * 0.5 / -vC.z) : 0.0;
}`

const depthFrag = /* glsl */ `
precision highp float; varying float vR; varying vec3 vC; uniform mat4 projectionMatrix;
void main(){
  vec2 q = gl_PointCoord * 2.0 - 1.0; float d = dot(q, q); if (d > 1.0) discard;
  float z = vC.z + vR * sqrt(1.0 - d);
  vec4 c = projectionMatrix * vec4(vC.xy, z, 1.0);
  gl_FragDepth = c.z / c.w * 0.5 + 0.5;
  gl_FragColor = vec4(-z, 0.0, 0.0, 1.0);
}`
const thickFrag = /* glsl */ `
precision highp float; varying float vR;
void main(){
  vec2 q = gl_PointCoord * 2.0 - 1.0; float d = dot(q, q); if (d > 1.0) discard;
  gl_FragColor = vec4(2.0 * vR * sqrt(1.0 - d), 0.0, 0.0, 1.0);
}`
const quadVert = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`
/** Narrow-range filter: merges neighbouring spheres into one skin without bridging separate drops. */
const blurFrag = /* glsl */ `
precision highp float; varying vec2 vUv; uniform sampler2D tD; uniform vec2 uDir; uniform float uK;
void main(){
  float z = texture2D(tD, vUv).r; if (z <= 0.0) { gl_FragColor = vec4(0.0); return; }
  float px = clamp(uK * 0.05 / z, 1.0, 64.0); float st = px / 15.0;
  float s = z, w = 1.0;
  for (int i = 1; i <= 15; i++) {
    float f = float(i) * st; float g = exp(-pow(float(i) / 15.0, 2.0) * 3.2);
    vec2 o = uDir * f;
    float a = texture2D(tD, vUv + o).r, b = texture2D(tD, vUv - o).r;
    float wa = a > 0.0 ? g * (1.0 - smoothstep(0.03, 0.11, abs(a - z))) : 0.0, wb = b > 0.0 ? g * (1.0 - smoothstep(0.03, 0.11, abs(b - z))) : 0.0;
    // symmetric pairs keep silhouettes from being dragged inwards
    float m = min(wa, wb); s += (a + b) * m; w += 2.0 * m;
  }
  gl_FragColor = vec4(s / w, 0.0, 0.0, 1.0);
}`

const chunk = THREE.ShaderChunk as Record<string, string>

function surfaceMaterial(u: Record<string, { value: unknown }>) {
  const m = new THREE.MeshPhysicalMaterial({
    color: '#f4ffd0', roughness: 0.05, metalness: 0, transmission: 1, thickness: 0.3, ior: 1.36,
    attenuationColor: new THREE.Color('#8fd016'), attenuationDistance: 0.2, envMapIntensity: 1.5, specularIntensity: 1,
  })
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u)
    s.vertexShader = s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n gl_Position = vec4(position.xy, 0.0, 1.0);')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D tSkin; uniform sampler2D tThick; uniform vec2 uPx; uniform mat4 uViewInv; uniform mat4 uProj; uniform float uGlow;
        vec3 lPos(vec2 uv, float z){ vec2 n = uv * 2.0 - 1.0; return vec3((n.x + uProj[2][0]) * z / uProj[0][0], (n.y + uProj[2][1]) * z / uProj[1][1], -z); }
        vec3 lView; vec3 lWorld; float lThick; float lCov; uniform float uTime;
${GAS}`)
      .replace('#include <clipping_planes_fragment>', `
        vec2 fUv = gl_FragCoord.xy * uPx; float fz = texture2D(tSkin, fUv).r; if (fz <= 0.0) discard;
        lCov = 0.0;
        for (int i = -2; i <= 2; i++) for (int j = -2; j <= 2; j++) lCov += step(1e-4, texture2D(tSkin, fUv + vec2(float(i), float(j)) * uPx).r);
        lCov = smoothstep(0.42, 0.74, lCov / 25.0); if (lCov < 0.02) discard;
        lThick = texture2D(tThick, fUv).r;
        vec3 lp = lPos(fUv, fz);
        float zr = texture2D(tSkin, fUv + vec2(uPx.x, 0.0)).r, zl = texture2D(tSkin, fUv - vec2(uPx.x, 0.0)).r;
        float zu = texture2D(tSkin, fUv + vec2(0.0, uPx.y)).r, zd = texture2D(tSkin, fUv - vec2(0.0, uPx.y)).r;
        vec3 dxp = lPos(fUv + vec2(uPx.x, 0.0), zr) - lp, dxm = lp - lPos(fUv - vec2(uPx.x, 0.0), zl);
        vec3 dyp = lPos(fUv + vec2(0.0, uPx.y), zu) - lp, dym = lp - lPos(fUv - vec2(0.0, uPx.y), zd);
        vec3 ddx = (zl <= 0.0 || (zr > 0.0 && abs(dxp.z) < abs(dxm.z))) ? dxp : dxm;
        vec3 ddy = (zd <= 0.0 || (zu > 0.0 && abs(dyp.z) < abs(dym.z))) ? dyp : dym;
        vec3 fN = normalize(cross(ddx, ddy));
        // the outermost pixels have no neighbour to measure: without this they sparkle
        fN = normalize(mix(normalize(-lp), fN, 0.25 + 0.75 * smoothstep(0.3, 0.95, lCov)));
        lView = -lp; lWorld = (uViewInv * vec4(lp, 1.0)).xyz;
        vec4 fc = uProj * vec4(lp, 1.0); gl_FragDepth = fc.z / fc.w * 0.5 + 0.5;`)
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = fN; vec3 nonPerturbedNormal = vec3(0.0, 0.0, 1.0);')
      .replace('#include <lights_fragment_begin>', chunk.lights_fragment_begin.replaceAll('vViewPosition', 'lView'))
      .replace('#include <transmission_fragment>', chunk.transmission_fragment
        .replaceAll('vWorldPosition', 'lWorld')
        .replace('material.thickness = thickness;', 'material.thickness = clamp(lThick * 0.12, 0.015, 0.42);')
        + `
        {
          vec3 eye = normalize(lView);
          vec3 absorb = exp(-vec3(1.7, 0.3, 8.0) * lThick);
          // the studio seen through the drop: a lens, so it arrives inverted and bright
          vec3 rr = refract(-eye, normal, 0.735); rr = normalize(rr - normal * 0.35);
          vec3 wr = (uViewInv * vec4(rr, 0.0)).xyz;
          #ifdef ENVMAP_TYPE_CUBE_UV
            totalDiffuse += textureCubeUV(envMap, envMapRotation * wr, 0.12).rgb * absorb * 0.9 * smoothstep(0.012, 0.07, lThick);
          #endif
          float body = 1.0 - exp(-lThick * 1.6);
          totalDiffuse += vec3(0.17, 0.36, 0.006) * uGlow * body * (0.3 + 0.7 * smoothstep(-0.7, 1.0, normal.y)) * (0.42 + 0.58 * pow(1.0 - saturate(dot(normal, eye)), 1.1));
          float g = gas(lWorld + wr * 0.05, 34.0) + gas(lWorld + wr * 0.13, 27.0) * 0.7 + gas(lWorld + wr * 0.24, 19.0) * 0.45;
          totalDiffuse += vec3(0.62, 0.9, 0.22) * g * 0.42 * smoothstep(0.03, 0.12, lThick);
          totalDiffuse += vec3(0.42, 0.60, 0.06) * uGlow * 0.4 * pow(1.0 - saturate(dot(normal, eye)), 3.0);
        }`)
    s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>
      gl_FragColor.a = lCov;`)
  }
  m.alphaToCoverage = true
  m.customProgramCacheKey = () => 'fluid-skin'
  return m
}

export function Fluid() {
  const { gl, camera, size, viewport } = useThree()
  const sys = useMemo(() => {
    const g = new THREE.BufferGeometry()
    const pos = new Float32Array(COUNT * 3), seed = new Float32Array(COUNT * 4), kind = new Float32Array(COUNT), dir = new Float32Array(COUNT * 3)
    let s = 11
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
    for (let i = 0; i < COUNT; i++) {
      const k = i < N_BODY ? 0 : i < N_BODY + N_RING ? 1 : i < N_BODY + N_RING + N_LOOSE ? 2 : i < N_BODY + N_RING + N_LOOSE + N_STREAM ? 3 : 4
      kind[i] = k
      seed.set([rnd(), rnd(), rnd(), rnd()], i * 4)
      // body: even coverage of the sphere; everything else: random directions
      const y = k === 0 ? 1 - (2 * (i + 0.5)) / N_BODY : rnd() * 2 - 1
      const a = k === 0 ? i * 2.399963 : rnd() * Math.PI * 2
      const q = Math.sqrt(1 - y * y)
      dir.set([Math.cos(a) * q, y, Math.sin(a) * q], i * 3)
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4))
    g.setAttribute('aKind', new THREE.BufferAttribute(kind, 1))
    g.setAttribute('aDir', new THREE.BufferAttribute(dir, 3))
    const sim = {
      uCan: { value: new THREE.Matrix4() }, uO: { value: 0 }, uPour: { value: 0 }, uTime: { value: 0 }, uH: { value: 1 }, uFlow: { value: 0 },
      uVessel: { value: VESSELS.map((v) => new THREE.Vector4(v.x, BED_Y + v.h, v.z, v.r)) },
      uSurf: { value: VESSELS.map(() => 0) }, uWin: { value: POUR.map(([a, b]) => new THREE.Vector2(a, b)) },
      uNozzle: { value: new THREE.Vector3(X_FILL, BED_Y + 1.8, 0) }, uFillTop: { value: BED_Y + 0.2 },
    }
    const depth = new THREE.ShaderMaterial({ vertexShader: simVert, fragmentShader: depthFrag, uniforms: sim, blending: THREE.NoBlending })
    const thick = new THREE.ShaderMaterial({ vertexShader: simVert, fragmentShader: thickFrag, uniforms: sim, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, depthTest: false, depthWrite: false })
    const pts = new THREE.Points(g, depth)
    pts.frustumCulled = false
    const scene = new THREE.Scene()
    scene.add(pts)
    const f = { type: THREE.FloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false } as const
    const a = new THREE.WebGLRenderTarget(4, 4, f)
    const b = new THREE.WebGLRenderTarget(4, 4, { ...f, depthBuffer: false })
    const t = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, format: THREE.RedFormat, depthBuffer: false })
    const blur = new THREE.ShaderMaterial({ vertexShader: quadVert, fragmentShader: blurFrag, uniforms: { tD: { value: null }, uDir: { value: new THREE.Vector2() }, uK: { value: 1 } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending })
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), blur)
    quad.frustumCulled = false
    const qs = new THREE.Scene()
    qs.add(quad)
    const skin = { tSkin: { value: a.texture as THREE.Texture }, tThick: { value: t.texture }, uPx: { value: new THREE.Vector2() }, uViewInv: { value: new THREE.Matrix4() }, uProj: { value: new THREE.Matrix4() }, uGlow: { value: 1 }, uTime: sim.uTime }
    const mat = surfaceMaterial(skin)
    const mesh = new THREE.Mesh(quad.geometry, mat)
    mesh.frustumCulled = false
    mesh.userData.noAO = mesh.userData.noMirror = true
    return { g, sim, depth, thick, pts, scene, a, b, t, blur, qs, skin, mat, mesh }
  }, [])

  useEffect(() => {
    const w = Math.round(size.width * viewport.dpr), h = Math.round(size.height * viewport.dpr)
    sys.a.setSize(w, h); sys.b.setSize(w, h); sys.t.setSize(w >> 1, h >> 1)
    sys.skin.uPx.value.set(1 / w, 1 / h)
  }, [sys, size, viewport.dpr])
  useEffect(() => () => { for (const o of [sys.g, sys.depth, sys.thick, sys.a, sys.b, sys.t, sys.blur, sys.mat, sys.mesh.geometry]) o.dispose() }, [sys])

  const can = useMemo(() => new THREE.Object3D(), [])
  const col = useMemo(() => new THREE.Color(), [])
  useFrame(() => {
    const t = frame.t
    const { fill, flow } = valve(t)
    const live = (t > 0.062 && t < 0.37) || (fill > 0 && fill < 1)
    sys.mesh.visible = live
    if (!live) return
    const u = sys.sim
    can.position.copy(frame.canPos); can.rotation.copy(frame.canRot); can.scale.setScalar(frame.canScale); can.updateMatrix()
    u.uCan.value.copy(can.matrix)
    u.uO.value = t < 0.4 ? local(t, 'origem') : 0
    u.uPour.value = t < 0.4 ? local(t, 'formulacao', 0.08, 0.96) : 1
    u.uTime.value = frame.reduced ? 3 : frame.time
    u.uFlow.value = t > 0.4 ? flow : 0
    u.uFillTop.value = BED_Y + 0.2 + fill * 1.1
    VESSELS.forEach((v, i) => (u.uSurf.value[i] = BED_Y + 0.02 + v.h * fillLevel(t, i)))
    const w = sys.a.width, h = sys.a.height
    const prev = gl.getRenderTarget()
    const alpha = gl.getClearAlpha(); gl.getClearColor(col)
    gl.setClearColor(0x000000, 0)
    u.uH.value = h
    sys.pts.material = sys.depth
    gl.setRenderTarget(sys.a); gl.clear(); gl.render(sys.scene, camera)
    u.uH.value = sys.t.height
    sys.pts.material = sys.thick
    gl.setRenderTarget(sys.t); gl.clear(); gl.render(sys.scene, camera)
    const b = sys.blur.uniforms
    b.uK.value = ((camera as THREE.PerspectiveCamera).projectionMatrix.elements[5] * h) / 2
    for (let i = 0; i < 3; i++) {
      const sc = i === 2 ? 0.4 : 1
      b.tD.value = sys.a.texture; b.uDir.value.set(sc / w, 0); gl.setRenderTarget(sys.b); gl.render(sys.qs, camera)
      b.tD.value = sys.b.texture; b.uDir.value.set(0, sc / h); gl.setRenderTarget(sys.a); gl.render(sys.qs, camera)
    }
    gl.setRenderTarget(prev); gl.setClearColor(col, alpha)
    sys.skin.uViewInv.value.copy(camera.matrixWorld)
    sys.skin.uProj.value.copy(camera.projectionMatrix)
    sys.mat.envMapIntensity = 1.4 * frame.mood.env
  })
  return <primitive object={sys.mesh} />
}
