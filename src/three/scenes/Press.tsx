import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { frame } from '../frame'
import { BED_Y, BLANK, S, STRIKES, X_PRESS, local, lerp, smooth, smoother } from '../timeline'
import { segment } from '@/data/stations'
import { makePart, plantDim, plantEnv, usePlant } from '../plant'

/**
 * Station 03 tooling, modelled in Blender. The strip feeds between rolls, the blanking
 * punch cuts the disc (the disc is the journey can itself, at forming value 0), then each
 * strike drives the draw punch while the die ring follows the metal.
 */

/** How far the strip (and the disc riding on it) has travelled; 0 = disc centred on the die. */
export function stripOffset(t: number) {
  const s = local(t, 'formacao')
  const enter = smoother(segment(s, 0.0, BLANK.a))
  const leave = smoother(segment(s, BLANK.b - 0.025, BLANK.b + 0.05))
  return { disc: (1 - enter) * 3.2, strip: (1 - enter) * 3.2 - leave * 6.4 }
}

/** Press stroke: a short lift, a fall that keeps accelerating, a held contact, a slow return. */
function strokeAt(s: number, a: number, b: number) {
  const x = segment(s, a - 0.055, a + 0.008)
  const fall = x < 0.35 ? -0.07 * Math.sin((Math.PI * x) / 0.35) : Math.pow((x - 0.35) / 0.65, 2.6)
  return fall * (1 - smoother(segment(s, b, b + 0.045)))
}

const HITS = [BLANK.a + 0.028, ...STRIKES.map((k) => k.a + 0.008)]
const MIST = 260

/** Coolant thrown off the tool at every strike; runs on time, not on scroll. */
function makeMist() {
  const g = new THREE.BufferGeometry()
  const d = new Float32Array(MIST * 3)
  const q = new Float32Array(MIST)
  for (let i = 0; i < MIST; i++) {
    const a = Math.random() * Math.PI * 2
    const v = 0.5 + Math.random() * 1.5
    d.set([Math.cos(a) * v, 0.25 + Math.random() * 1.3, Math.sin(a) * v], i * 3)
    q[i] = Math.random()
  }
  g.setAttribute('position', new THREE.BufferAttribute(d, 3))
  g.setAttribute('aQ', new THREE.BufferAttribute(q, 1))
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uT: { value: 9 }, uR: { value: 0.6 }, uPx: { value: 1 } },
    vertexShader: /* glsl */ `attribute float aQ; uniform float uT; uniform float uR; uniform float uPx; varying float vA;
      void main(){ float t = uT * (0.8 + aQ * 0.5); vec3 dir = normalize(vec3(position.x, 0.0, position.z));
        vec3 p = dir * uR + position * t * (1.0 - 0.35 * t) + vec3(0.0, -2.6 * t * t, 0.0); p.y = max(p.y, 0.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = (1.2 + aQ * aQ * 5.0) * uPx * 4.0 / -mv.z;
        vA = smoothstep(0.75, 0.1, t) * step(t, 0.9); }`,
    fragmentShader: /* glsl */ `varying float vA; void main(){ vec2 q = gl_PointCoord - 0.5; float d = length(q); if (d > 0.5 || vA < 0.01) discard;
        float rim = smoothstep(0.18, 0.46, d) * smoothstep(0.5, 0.46, d) + smoothstep(0.16, 0.0, length(q + vec2(0.12, 0.12)));
        gl_FragColor = vec4(vec3(0.85, 0.95, 0.9) * rim * vA * 0.8, 1.0); }`,
  })
  const o = new THREE.Points(g, m)
  o.frustumCulled = false
  return { o, g, m }
}

/** Coil strip with the windows left by the discs already cut. */
function makeStrip() {
  const shape = new THREE.Shape()
  shape.moveTo(-2.2, -0.76)
  // end of the coil: only a thin web trails the last disc, so it stays in sight
  shape.lineTo(0.76, -0.76)
  shape.lineTo(0.76, 0.76)
  shape.lineTo(-2.2, 0.76)
  shape.closePath()
  for (const x of [0, -1.4]) {
    const h = new THREE.Path()
    h.absarc(x, 0, 0.642, 0, Math.PI * 2, true)
    shape.holes.push(h)
  }
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.008, bevelEnabled: true, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 2, curveSegments: 96 })
  g.rotateX(-Math.PI / 2)
  const m = new THREE.MeshPhysicalMaterial({ color: '#dfe4e7', metalness: 1, roughness: 0.26 })
  const o = new THREE.Mesh(g, m)
  o.castShadow = o.receiveShadow = true
  return { o, g, m }
}

export function Press() {
  const plant = usePlant()
  const group = useRef<THREE.Group>(null)
  const p = useMemo(
    () => ({
      frame: makePart(plant.press_frame),
      slide: makePart(plant.press_slide),
      blank: makePart(plant.press_blank),
      draw: makePart(plant.press_draw),
      die: makePart(plant.press_die),
      neck: makePart(plant.press_neck),
      rolls: [0, 1, 2, 3].map(() => makePart(plant.press_roll)),
    }),
    [plant],
  )
  const strip = useMemo(makeStrip, [])
  const mist = useMemo(makeMist, [])
  useEffect(() => () => [strip, mist].forEach((x) => (x.g.dispose(), x.m.dispose())), [strip, mist])

  const last = useRef(0)
  useFrame((state) => {
    const t = frame.t
    const s = local(t, 'formacao')
    const live = t > S.formulacao.start + 0.1 && t < S.envase.start + 0.06
    group.current!.visible = live
    if (!live) {
      last.current = s
      return
    }
    const off = stripOffset(t)
    strip.o.position.set(X_PRESS + off.strip, BED_Y + 0.004, 0)
    strip.o.visible = s > 0 && s < BLANK.b + 0.05
    const aside = smooth(segment(s, 0.42, 0.56)) * 0.36
    p.rolls.forEach((r, i) => {
      const top = i % 2
      r.position.set(X_PRESS + (i < 2 ? -1.62 : 1.62), BED_Y + 0.01 + (top ? 0.076 : -0.066) - aside, 0)
      r.rotation.z = (off.strip / 0.07) * (top ? 1 : -1)
    })

    const by = lerp(BED_Y + 2.1, BED_Y + 0.012, strokeAt(s, BLANK.a + 0.02, BLANK.b - 0.03))
    p.blank.position.set(X_PRESS, by, 0)
    p.blank.visible = s < BLANK.b + 0.06

    const wall = wallAt(frame.can.form)
    let dk = 0
    for (const k of STRIKES.slice(0, 4)) {
      const v = strokeAt(s, k.a, k.b)
      if (Math.abs(v) > Math.abs(dk)) dk = v
    }
    const dy = lerp(BED_Y + 2.5, BED_Y + 0.06, dk)
    const pr = Math.max(0.2, wall.r - 0.012)
    p.draw.position.set(X_PRESS, dy, 0)
    p.draw.scale.set(pr, 1, pr)
    p.draw.visible = s > BLANK.b - 0.02 && s < 0.86
    // The slide changes tool while both are raised out of frame.
    p.slide.position.set(X_PRESS, s < BLANK.b + 0.02 ? by + 1.02 : dy + 2.5, 0)

    const dieIn = 1 - smoother(segment(s, BLANK.b, BLANK.b + 0.05))
    const dieOut = smooth(segment(s, 0.82, 0.9)) + smooth(local(t, 'identidade', 0, 0.1))
    p.die.position.set(X_PRESS, BED_Y + Math.max(0.0, wall.h - 0.14) - dieOut * 0.5 + dieIn * 2.6, 0)
    p.die.scale.set(wall.r + 0.01, 1, wall.r + 0.01)
    p.die.visible = s > BLANK.b && dieOut < 0.99

    p.neck.position.set(X_PRESS, lerp(BED_Y + 2.9, BED_Y + 1.36, strokeAt(s, STRIKES[4].a, STRIKES[4].b)), 0)
    p.neck.visible = s > 0.78 && s < 1

    // Contact is an event: it kicks the camera and throws coolant once, whatever the scroll speed.
    const mu = mist.m.uniforms
    for (const h of HITS) {
      if (last.current < h && s >= h && s - last.current < 0.4 && !frame.reduced) {
        frame.impact = 1
        mu.uT.value = 0
        mu.uR.value = wall.r
      }
    }
    last.current = s
    mu.uT.value += frame.dt
    mu.uPx.value = state.viewport.dpr
    mist.o.visible = mu.uT.value < 1.2
    mist.o.position.set(X_PRESS, BED_Y + 0.03, 0)

    const env = frame.mood.env * (1 + frame.mood.metal * 0.35)
    plantEnv(env)
    plantDim(1)
    strip.m.envMapIntensity = env
  })

  return (
    <group ref={group}>
      <primitive object={p.frame} position={[X_PRESS, BED_Y, 0]} />
      <primitive object={p.slide} />
      <primitive object={p.blank} />
      <primitive object={p.draw} />
      <primitive object={p.die} />
      <primitive object={p.neck} />
      {p.rolls.map((r, i) => (
        <primitive key={i} object={r} />
      ))}
      <primitive object={strip.o} />
      <primitive object={mist.o} />
    </group>
  )
}

/** Wall radius and rim height for a forming value (mirrors the lathe without touching it). */
const WALLS = [
  { r: 0.64, h: 0.0 },
  { r: 0.5, h: 0.37 },
  { r: 0.395, h: 0.8 },
  { r: 0.334, h: 1.5 },
  { r: 0.334, h: 1.53 },
  { r: 0.33, h: 1.53 },
]
function wallAt(m: number) {
  const i = Math.max(0, Math.min(4, Math.floor(m)))
  const t = Math.max(0, Math.min(1, m - i))
  return { r: lerp(WALLS[i].r, WALLS[i + 1].r, t), h: lerp(WALLS[i].h, WALLS[i + 1].h, t) }
}
