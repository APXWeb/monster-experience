import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { frame, LINE_COLORS } from '../frame'
import { FLOOR_Y } from '../timeline'
import { tier } from '../tier'
import { Reflector } from 'three/examples/jsm/objects/Reflector.js'

/**
 * Backdrop, haze, dust and floor. The backdrop is a screen-space quad drawn first:
 * a deep graphite field with a rising glow in the current palette. During the
 * hand-off to the catalog the glow splits into the four line colours.
 */

const bgVert = /* glsl */ `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.9999, 1.0); }
`

const bgFrag = /* glsl */ `
varying vec2 vUv;
uniform vec3 uA; uniform vec3 uB; uniform float uAspect; uniform float uTime; uniform float uHaze; uniform float uDark;
uniform float uSplit; uniform vec3 uL0; uniform vec3 uL1; uniform vec3 uL2; uniform vec3 uL3; uniform vec2 uFocus;
float hash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float glow(vec2 p, vec2 c, vec2 s){ vec2 d = (p - c) / s; return exp(-dot(d, d)); }
void main(){
  vec2 p = vUv; vec2 q = vec2((p.x - 0.5) * uAspect, p.y);
  // a black seamless backdrop with one pool of light behind the subject
  vec3 col = vec3(0.0035, 0.0042, 0.0042);
  vec2 f = vec2((uFocus.x - 0.5) * uAspect, uFocus.y);
  float breathe = 0.96 + 0.04 * sin(uTime * 0.4);
  float g = glow(q, f + vec2(0.06, 0.02), vec2(0.62, 0.66));
  float g2 = glow(q, f + vec2(0.0, -0.1), vec2(1.35, 0.95));
  vec3 tone = mix(vec3(0.62, 0.72, 0.66), mix(uB, uA, 0.6), 0.36);
  col += tone * (g * 0.05 + g2 * 0.022) * uHaze * breathe * (1.0 - uDark * 0.8);
  // split light into the four lines
  if (uSplit > 0.001) {
    float w = uAspect * 0.95;
    vec3 L = vec3(0.0);
    L += uL0 * glow(q, vec2(-w * 0.42, 0.18), vec2(0.18, 0.75));
    L += uL1 * glow(q, vec2(-w * 0.14, 0.18), vec2(0.18, 0.75));
    L += uL2 * glow(q, vec2( w * 0.14, 0.18), vec2(0.18, 0.75));
    L += uL3 * glow(q, vec2( w * 0.42, 0.18), vec2(0.18, 0.75));
    col += L * 0.2 * uSplit;
  }
  // vignette + dither
  float v = smoothstep(1.25, 0.25, length((p - 0.5) * vec2(uAspect * 0.9, 1.15)));
  col *= mix(0.45, 1.0, v) * (1.0 - uDark * 0.45);
  col += (hash(gl_FragCoord.xy + uTime) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}
`

export function Backdrop() {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: bgVert,
        fragmentShader: bgFrag,
        depthWrite: false,
        depthTest: false,
        uniforms: {
          uA: { value: new THREE.Color() },
          uB: { value: new THREE.Color() },
          uAspect: { value: 1 },
          uTime: { value: 0 },
          uHaze: { value: 1 },
          uDark: { value: 0 },
          uSplit: { value: 0 },
          uFocus: { value: new THREE.Vector2(0.62, 0.5) },
          uL0: { value: LINE_COLORS[0] },
          uL1: { value: LINE_COLORS[1] },
          uL2: { value: LINE_COLORS[2] },
          uL3: { value: LINE_COLORS[3] },
        },
      }),
    [],
  )
  const focus = useRef(new THREE.Vector2(0.62, 0.5))
  useFrame((state) => {
    const u = mat.uniforms
    u.uA.value.copy(frame.colorA)
    u.uB.value.copy(frame.colorB)
    u.uAspect.value = state.size.width / state.size.height
    u.uTime.value = frame.reduced ? 0 : frame.time
    u.uHaze.value = frame.mood.haze
    u.uDark.value = frame.mood.dark
    u.uSplit.value = frame.split
    // Glow follows the can on screen.
    const p = frame.canPos.clone()
    p.y += 0.8 * frame.canScale
    p.project(state.camera)
    focus.current.lerp(new THREE.Vector2(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5), 1 - Math.exp(-frame.dt * 4))
    u.uFocus.value.copy(focus.current)
  })
  return (
    <mesh frustumCulled={false} renderOrder={-1000} material={mat} userData={{ noAO: true, noMirror: true }}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  )
}

/** Fine suspended dust lit in the palette; gives every station real parallax. */
export function Dust({ count = 900 }: { count?: number }) {
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry()
    const p = new Float32Array(count * 3)
    const s = new Float32Array(count)
    for (let i = 0; i < count; i++) {
      p[i * 3] = -4 + Math.random() * 24
      p[i * 3 + 1] = -1.1 + Math.random() * 4
      p[i * 3 + 2] = -5 + Math.random() * 8
      s[i] = Math.random()
    }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3))
    g.setAttribute('aSeed', new THREE.BufferAttribute(s, 1))
    return g
  }, [count])
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color() }, uPx: { value: 1 }, uAmt: { value: 1 } },
        vertexShader: /* glsl */ `
          attribute float aSeed; uniform float uTime; uniform float uPx; varying float vA;
          void main(){
            vec3 p = position;
            p.y += mod(uTime * (0.02 + aSeed * 0.05) + aSeed * 4.0, 4.0) - 2.0;
            p.x += sin(uTime * 0.2 + aSeed * 30.0) * 0.08;
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            gl_Position = projectionMatrix * mv;
            float size = (0.6 + aSeed * 1.8) * uPx;
            gl_PointSize = size * (6.0 / -mv.z);
            vA = smoothstep(14.0, 2.0, -mv.z) * smoothstep(0.3, 1.2, -mv.z) * (0.35 + aSeed * 0.65);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor; uniform float uAmt; varying float vA;
          void main(){
            float d = length(gl_PointCoord - 0.5);
            float a = smoothstep(0.5, 0.0, d);
            gl_FragColor = vec4(mix(vec3(1.0), uColor, 0.4) * a * vA * 0.4 * uAmt, 1.0);
          }`,
      }),
    [],
  )
  useFrame((state) => {
    mat.uniforms.uTime.value = frame.reduced ? 0 : frame.time
    mat.uniforms.uColor.value.copy(frame.colorA)
    mat.uniforms.uPx.value = state.viewport.dpr * 2.2
    mat.uniforms.uAmt.value = frame.mood.haze
  })
  return <points geometry={geo} material={mat} frustumCulled={false} />
}

/** Dark satin floor that fades out with distance, so it reads as ground, not as a plane. */
export function Floor() {
  const alpha = useMemo(() => {
    const c = document.createElement('canvas')
    c.width = 512
    c.height = 64
    const g = c.getContext('2d')!
    const grd = g.createLinearGradient(0, 0, 0, 64)
    grd.addColorStop(0, '#000')
    grd.addColorStop(0.35, '#fff')
    grd.addColorStop(0.7, '#fff')
    grd.addColorStop(1, '#000')
    g.fillStyle = grd
    g.fillRect(0, 0, 512, 64)
    const gx = g.createLinearGradient(0, 0, 512, 0)
    gx.addColorStop(0, 'rgba(0,0,0,1)')
    gx.addColorStop(0.08, 'rgba(0,0,0,0)')
    gx.addColorStop(0.92, 'rgba(0,0,0,0)')
    gx.addColorStop(1, 'rgba(0,0,0,1)')
    g.fillStyle = gx
    g.fillRect(0, 0, 512, 64)
    return new THREE.CanvasTexture(c)
  }, [])
  const mat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#0c0f0e',
        metalness: 0.75,
        roughness: 0.42,
        alphaMap: alpha,
        transparent: true,
        envMapIntensity: 0.6,
      }),
    [alpha],
  )
  const mesh = useRef<THREE.Mesh>(null)
  useFrame(() => {
    mat.envMapIntensity = 0.6 * frame.mood.env
    mat.opacity = 1 - frame.catalog
    // Fully faded: drop it, or its depth would still clip the catalog can.
    mesh.current!.visible = mat.opacity > 0.01
    mat.depthWrite = mat.opacity > 0.98
  })
  return (
    <mesh ref={mesh} rotation={[-Math.PI / 2, 0, 0]} position={[7, FLOOR_Y, -1.5]} material={mat} receiveShadow>
      <planeGeometry args={[30, 12]} />
    </mesh>
  )
}

/**
 * Polished floor (high tier): a real mirror of the scene, blurred with distance from
 * the contact and dimmed, so objects sit on something instead of floating in black.
 */
export function MirrorFloor() {
  const mirror = useMemo(() => {
    const m = new Reflector(new THREE.PlaneGeometry(34, 12), {
      textureWidth: 1280,
      textureHeight: 720,
      multisample: 4,
      clipBias: 0.001,
      shader: {
        name: 'SatinFloor',
        uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, uAmt: { value: 1 } },
        vertexShader: /* glsl */ `uniform mat4 textureMatrix; varying vec4 vP; varying vec3 vW;
          void main(){ vP = textureMatrix * vec4(position, 1.0); vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `uniform sampler2D tDiffuse; uniform float uAmt; varying vec4 vP; varying vec3 vW;
          float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
          void main(){
            vec2 uv = vP.xy / vP.w; vec3 c = vec3(0.0); float w = 0.0;
            float a0 = ign(gl_FragCoord.xy) * 6.2831853;
            for (int i = 0; i < 20; i++) {
              float r = sqrt((float(i) + 0.5) / 20.0); float a = a0 + float(i) * 2.399963;
              c += min(texture2D(tDiffuse, uv + vec2(cos(a) * 0.006, sin(a) * 0.02) * r).rgb, vec3(3.0)); w += 1.0;
            }
            vec3 V = normalize(cameraPosition - vW);
            float fres = 0.1 + 0.5 * pow(1.0 - V.y, 4.0);
            float fade = smoothstep(-7.0, -2.0, vW.z) * smoothstep(4.5, 2.0, vW.z);
            gl_FragColor = vec4(c / w * fres * fade * uAmt, 1.0);
          }`,
      },
    })
    m.rotation.x = -Math.PI / 2
    m.position.set(7, FLOOR_Y, -1.5)
    const mat = m.material as THREE.ShaderMaterial
    mat.transparent = true
    mat.blending = THREE.AdditiveBlending
    mat.depthWrite = false
    m.userData.noAO = true
    const render = m.onBeforeRender
    const hidden: THREE.Object3D[] = []
    m.onBeforeRender = function (gl, scene, camera, ...rest) {
      // screen-space layers have no mirror image
      scene.traverse((o) => {
        if (o.userData.noMirror && o.visible) {
          o.visible = false
          hidden.push(o)
        }
      })
      render.call(this, gl, scene, camera, ...rest)
      for (const o of hidden) o.visible = true
      hidden.length = 0
    }
    return m
  }, [])
  useEffect(() => () => mirror.dispose(), [mirror])
  useFrame(() => {
    const k = 1 - frame.catalog
    mirror.visible = k > 0.01
    ;(mirror.material as THREE.ShaderMaterial).uniforms.uAmt.value = k * (1 - frame.mood.dark * 0.3)
  })
  return <primitive object={mirror} />
}

/** Key, rim and fill lights, steered by the mood and the palette. */
export function Lights() {
  const key = useRef<THREE.SpotLight>(null)
  const rim = useRef<THREE.SpotLight>(null)
  const rim2 = useRef<THREE.SpotLight>(null)
  const keyTarget = useMemo(() => new THREE.Object3D(), [])
  const rimTarget = useMemo(() => new THREE.Object3D(), [])
  const cool = useMemo(() => new THREE.Color('#e8f0ff'), [])
  const warm = useMemo(() => new THREE.Color('#ffffff'), [])
  useFrame(() => {
    const p = frame.canPos
    keyTarget.position.set(p.x, p.y + 0.8 * frame.canScale, p.z)
    rimTarget.position.copy(keyTarget.position)
    const k = key.current!
    k.position.set(p.x - 2.6, p.y + 4.2, p.z + 3.2)
    k.intensity = 34 * (0.55 + frame.mood.key * 0.45) * (1 - frame.catalog * 0.35)
    k.color.copy(warm).lerp(cool, frame.mood.cool)
    const r = rim.current!
    // During the reveal the rim light travels across the back of the can.
    const sweep = frame.mood.envRot
    r.position.set(p.x + 2.4 + Math.sin(sweep) * 0.8, p.y + 2.2, p.z - 2.6)
    r.intensity = 5 * frame.mood.rim
    r.color.copy(frame.colorA).lerp(warm, 0.3 + frame.mood.dark * 0.5)
    const r2 = rim2.current!
    r2.position.set(p.x - 2.8, p.y + 1.2, p.z - 2.2)
    r2.intensity = 2.5 * frame.mood.rim
    r2.color.copy(frame.colorA).lerp(warm, 0.55)
  })
  return (
    <>
      <primitive object={keyTarget} />
      <primitive object={rimTarget} />
      <hemisphereLight args={['#c9d6cf', '#050605', 0.18]} />
      <spotLight
        ref={key}
        target={keyTarget}
        angle={0.42}
        penumbra={1}
        decay={2}
        distance={20}
        castShadow
        shadow-mapSize={tier.low ? [1024, 1024] : [4096, 4096]}
        shadow-bias={-0.0002}
        shadow-normalBias={0.02}
      />
      <spotLight ref={rim} target={rimTarget} angle={0.5} penumbra={1} decay={2} distance={14} />
      <spotLight ref={rim2} target={rimTarget} angle={0.5} penumbra={1} decay={2} distance={14} />
    </>
  )
}
