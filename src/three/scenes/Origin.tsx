import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { MarchingCubes } from 'three/examples/jsm/objects/MarchingCubes.js'
import { frame } from '../frame'
import { local, smooth, smoother, lerp, BED_Y } from '../timeline'
import { CAN_R } from '../can/profiles'
import { segment } from '@/data/stations'
import { VESSELS } from './vessels'

/**
 * Stations 01 and 02. The hero can dissolves into droplets that gather into a
 * liquid body and three ordered orbits; then glass vessels rise around it and the
 * liquid is distributed into them while measuring rings draw themselves.
 */

export const liquidMaterial = (rich: boolean) =>
  new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#c6f04a'),
    roughness: 0.04,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.02,
    transmission: rich ? 0.82 : 0,
    thickness: 0.6,
    ior: 1.34,
    attenuationColor: new THREE.Color('#6fae12'),
    attenuationDistance: 0.6,
    emissive: new THREE.Color('#3a6a06'),
    emissiveIntensity: rich ? 0.25 : 0.55,
    transparent: !rich,
    opacity: rich ? 1 : 0.92,
  })

const RING_ORBITS = [
  { r: 0.95, tilt: [0.35, 0, 0.2] },
  { r: 1.28, tilt: [-0.5, 0, -0.35] },
  { r: 1.62, tilt: [1.2, 0, 0.1] },
]

interface Drop {
  from: THREE.Vector3
  ctrl: THREE.Vector3
  orbit: number
  phase: number
  emit: number
  size: number
  vessel: number
  intoBlob: boolean
}

const hash = (n: number) => {
  const x = Math.sin(n * 127.1) * 43758.5453
  return x - Math.floor(x)
}

export function Droplets({ count = 700, rich = true }: { count?: number; rich?: boolean }) {
  const mesh = useRef<THREE.InstancedMesh>(null)
  const mat = useMemo(() => liquidMaterial(rich), [rich])
  const geo = useMemo(() => new THREE.IcosahedronGeometry(1, 2), [])
  const drops = useMemo<Drop[]>(() => {
    const list: Drop[] = []
    for (let i = 0; i < count; i++) {
      // Sampled on the hero can's surface in its settled pose (base at y = -0.78).
      const a = hash(i + 1) * Math.PI * 2
      const y = 0.12 + hash(i + 7) * 1.32
      const from = new THREE.Vector3(Math.sin(a) * CAN_R, y - 0.78, Math.cos(a) * CAN_R)
      const out = new THREE.Vector3(Math.sin(a), 0, Math.cos(a))
      const ctrl = from.clone().addScaledVector(out, 0.5 + hash(i + 3) * 0.7).add(new THREE.Vector3(0, (hash(i + 9) - 0.4) * 0.8, 0))
      list.push({
        from,
        ctrl,
        orbit: i % 3,
        phase: (i / count) * Math.PI * 2 * 7 + hash(i + 11) * 0.2,
        emit: hash(i + 13) * 0.75,
        size: 0.012 + Math.pow(hash(i + 17), 3) * 0.05,
        vessel: 1 + (i % 4),
        intoBlob: hash(i + 19) < 0.28,
      })
    }
    return list
  }, [count])

  const dummy = useMemo(() => new THREE.Object3D(), [])
  const v = useMemo(() => ({ a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), e: new THREE.Euler() }), [])

  useEffect(() => () => {
    geo.dispose()
    mat.dispose()
  }, [geo, mat])

  useFrame(() => {
    const m = mesh.current
    if (!m) return
    const t = frame.t
    const live = t > 0.06 && t < 0.4
    m.visible = live
    if (!live) return
    const dis = frame.can.dissolve
    const gather = local(t, 'origem', 0.15, 0.7)
    const pour = local(t, 'formulacao', 0.3, 0.78)
    const time = frame.reduced ? 0 : frame.time
    const spin = time * 0.12 + local(t, 'origem') * 1.4
    for (let i = 0; i < drops.length; i++) {
      const d = drops[i]
      // Leave the surface as the surface there dissolves.
      const k = smoother(segment(dis * 1.25 + gather * 0.6, d.emit, d.emit + 0.55))
      // Ordered target: an orbit slot, or the liquid body.
      const o = RING_ORBITS[d.orbit]
      const ang = d.phase + spin * (d.orbit % 2 ? -1 : 1)
      if (d.intoBlob) v.b.set(Math.cos(ang) * 0.18, Math.sin(ang * 1.3) * 0.18, Math.sin(ang) * 0.18)
      else {
        v.b.set(Math.cos(ang) * o.r, 0, Math.sin(ang) * o.r)
        v.e.set(o.tilt[0], o.tilt[1], o.tilt[2])
        v.b.applyEuler(v.e)
      }
      // Quadratic bezier from surface through the outward control point.
      const u = k
      v.a.copy(d.from).multiplyScalar((1 - u) * (1 - u))
      v.a.addScaledVector(d.ctrl, 2 * (1 - u) * u)
      v.a.addScaledVector(v.b, u * u)
      let s = d.size * (0.35 + k * 0.65)
      if (d.intoBlob) s *= 1 - smooth(segment(gather, 0.5, 1))
      // Station 02: drops stream into the side vessels and vanish into the liquid.
      if (pour > 0 && !d.intoBlob) {
        const ves = VESSELS[d.vessel]
        const pk = smoother(segment(pour, (d.phase % 1) * 0.4, (d.phase % 1) * 0.4 + 0.6))
        v.c.set(ves.x, BED_Y + ves.h * 0.55, ves.z)
        v.a.lerp(v.c, pk)
        s *= 1 - smooth(segment(pk, 0.7, 1))
      }
      dummy.position.copy(v.a)
      dummy.scale.setScalar(Math.max(0.0001, s))
      dummy.updateMatrix()
      m.setMatrixAt(i, dummy.matrix)
    }
    m.instanceMatrix.needsUpdate = true
  })

  return <instancedMesh ref={mesh} args={[geo, mat, count]} frustumCulled={false} castShadow />
}

/** The liquid body: metaballs that gather, breathe, then sink into the main vessel. */
export function LiquidBody({ resolution = 44, rich = true }: { resolution?: number; rich?: boolean }) {
  const mat = useMemo(() => liquidMaterial(rich), [rich])
  const mc = useMemo(() => {
    const m = new MarchingCubes(resolution, mat, false, false, 60000)
    m.isolation = 60
    return m
  }, [resolution, mat])
  useEffect(() => () => {
    mc.geometry.dispose()
    mat.dispose()
  }, [mc, mat])

  useFrame(() => {
    const t = frame.t
    const grow = smooth(local(t, 'origem', 0.18, 0.7))
    const sink = smoother(local(t, 'formulacao', 0.25, 0.75))
    const live = t > 0.07 && t < 0.38 && grow > 0.001
    mc.visible = live
    if (!live) return
    const time = frame.reduced ? 0 : frame.time
    const vol = grow * (1 - sink * 0.55)
    const size = lerp(0.95, 0.55, sink)
    mc.scale.setScalar(size)
    mc.position.set(0, lerp(0.02, BED_Y + 0.42, sink), 0)
    mc.reset()
    const n = 7
    for (let i = 0; i < n; i++) {
      const ph = i * 1.7
      const amp = 0.17 * (1 - sink * 0.7)
      const x = 0.5 + Math.sin(time * 0.53 + ph) * amp * Math.cos(time * 0.21 + i)
      const y = 0.5 + Math.cos(time * 0.41 + ph * 1.3) * amp
      const z = 0.5 + Math.sin(time * 0.37 + ph * 0.7) * amp
      mc.addBall(x, y, z, 0.42 * vol + 0.0001, 12)
    }
    mc.update()
  })
  return <primitive object={mc} castShadow />
}
