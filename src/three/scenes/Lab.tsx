import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { frame } from '../frame'
import { BED_Y, lerp, local, smooth, smoother } from '../timeline'
import { segment } from '@/data/stations'
import { makePart, usePlant } from '../plant'
import { tier } from '../tier'
import { GAS, POUR, VESSELS, fillLevel } from './vessels'

/** Station 02: glassware set on a black table, filled by the streams of Fluid. */

const SEG = 72
const WALL_ROWS = 14
const TOP_ROWS = 12
const FLASK = [[0.05, 0.372], [0.12, 0.36], [0.3, 0.3], [0.55, 0.21], [0.72, 0.14], [1, 0.13]]
const floorOf = (i: number) => (VESSELS[i].kind === 'cylinder' ? 0.068 : 0.018)

/** Inner radius of a vessel at height y (mirrors the Blender profile). */
function innerR(i: number, y: number) {
  const v = VESSELS[i]
  const corner = Math.min(1, Math.max(0, (y - floorOf(i)) / 0.045))
  const round = (Math.sqrt(1 - (1 - corner) * (1 - corner)) - 1) * 0.045
  if (v.kind !== 'flask') return v.r - 0.014 + round
  let k = 0
  while (k < FLASK.length - 2 && y > FLASK[k + 1][0]) k++
  const u = Math.min(1, Math.max(0, (y - FLASK[k][0]) / (FLASK[k + 1][0] - FLASK[k][0])))
  return lerp(FLASK[k][1], FLASK[k + 1][1], u) - 0.016 + round
}

/** Drink inside a vessel: wall, meniscus and a surface that ripples where the stream lands. */
class LiquidFill {
  mesh: THREE.Mesh
  constructor(
    private i: number,
    mat: THREE.Material,
  ) {
    const rows = WALL_ROWS + TOP_ROWS + 1
    const g = new THREE.BufferGeometry()
    for (const k of ['position', 'normal']) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(rows * (SEG + 1) * 3), 3))
    const idx: number[] = []
    for (let r = 0; r < rows - 1; r++)
      for (let s = 0; s < SEG; s++) {
        const a = r * (SEG + 1) + s
        const b = a + SEG + 1
        idx.push(a, b, a + 1, a + 1, b, b + 1)
      }
    g.setIndex(idx)
    this.mesh = new THREE.Mesh(g, mat)
    this.mesh.frustumCulled = false
    this.mesh.userData.noAO = true
  }

  set(level: number, stir: number, time: number) {
    const p = this.mesh.geometry.attributes.position as THREE.BufferAttribute
    const base = floorOf(this.i)
    const top = base + level
    const R = innerR(this.i, top)
    let k = 0
    for (let r = 0; r <= WALL_ROWS + TOP_ROWS; r++) {
      const wall = r <= WALL_ROWS
      const u = wall ? r / WALL_ROWS : (r - WALL_ROWS) / TOP_ROWS
      const h = base + level * u * u
      const rad = wall ? (r === 0 ? 0 : innerR(this.i, h)) : R * (1 - u)
      for (let s = 0; s <= SEG; s++) {
        const a = (s / SEG) * Math.PI * 2
        let y = wall ? h : top
        if (wall) y += r === WALL_ROWS ? 0.008 : 0
        else {
          const x = Math.cos(a) * rad
          const z = Math.sin(a) * rad
          const ripple = Math.sin(rad * 70 - time * 13) * Math.exp(-rad * 5) * 0.011 * stir
          const slosh = (Math.sin(x * 6 + time * 2.1) + Math.cos(z * 7 - time * 1.7)) * 0.0022 * (0.35 + stir)
          y += (ripple + slosh) * Math.min(1, u * 3) + 0.008 * Math.exp(-u * 14) - 0.03 * stir * Math.exp(-((rad / 0.05) ** 2))
        }
        p.setXYZ(k++, Math.cos(a) * rad, y, Math.sin(a) * rad)
      }
    }
    p.needsUpdate = true
    this.mesh.geometry.computeVertexNormals()
  }
}

/** Same drink as Fluid, for closed volumes. */
function drinkMaterial() {
  const m = new THREE.MeshPhysicalMaterial({
    color: '#f2ffca', roughness: 0.04, transmission: tier.low ? 0 : 1, thickness: 0.35, ior: 1.34,
    attenuationColor: new THREE.Color('#8fd016'), attenuationDistance: 0.25,
    emissive: new THREE.Color(0.05, 0.112, 0.002), envMapIntensity: 1.2, side: THREE.DoubleSide,
  })
  if (tier.low) m.color.set('#5c8a10')
  const uTime = { value: 0 }
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = uTime
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vW; uniform float uTime;\n${GAS}`)
      .replace(
        '#include <emissivemap_fragment>',
        `vec3 vd = normalize(vW - cameraPosition);
        totalEmissiveRadiance *= 0.7 + 1.5 * (1.0 - abs(dot(normalize(vViewPosition), normal)));
        totalEmissiveRadiance += vec3(0.62, 0.9, 0.22) * 0.34 * (gas(vW + vd * 0.04, 34.0) + gas(vW + vd * 0.12, 26.0) * 0.7 + gas(vW + vd * 0.22, 19.0) * 0.5);`,
      )
  }
  return { m, uTime }
}

const TABLE = [[0, 0], [1.9, 0], [1.925, -0.01], [1.93, -0.025], [1.93, -0.07], [1.9, -0.085], [0, -0.085]]

export function Lab() {
  const plant = usePlant()
  const group = useRef<THREE.Group>(null)
  const table = useRef<THREE.Mesh>(null)
  const vesselRefs = useRef<THREE.Group[]>([])
  const vessels = useMemo(() => VESSELS.map((_, i) => makePart(plant[`vessel_${i}`])), [plant])
  const drink = useMemo(drinkMaterial, [])
  const fills = useMemo(() => VESSELS.map((_, i) => new LiquidFill(i, drink.m)), [drink])
  const tableGeo = useMemo(() => new THREE.LatheGeometry(TABLE.map(([x, y]) => new THREE.Vector2(x, y)), 192), [])
  useEffect(
    () => () => {
      drink.m.dispose()
      tableGeo.dispose()
      fills.forEach((f) => f.mesh.geometry.dispose())
    },
    [drink, fills, tableGeo],
  )

  useFrame(() => {
    const t = frame.t
    const live = t > 0.2 && t < 0.47
    group.current!.visible = live
    if (!live) return
    const rise = local(t, 'formulacao', 0.0, 0.34)
    const pour = local(t, 'formulacao', 0.08, 0.96)
    const time = frame.reduced ? 2 : frame.time
    drink.uTime.value = time
    table.current!.position.y = lerp(BED_Y - 1.4, BED_Y - 0.002, smoother(segment(rise, 0, 0.6)))
    VESSELS.forEach((v, i) => {
      const g = vesselRefs.current[i]
      // Each piece settles with a trace of overshoot, as if set down by hand.
      const k = segment(rise, 0.1 + i * 0.08, 0.64 + i * 0.08)
      const e = 1 - Math.pow(1 - k, 3) * Math.cos(k * 4)
      g.position.set(v.x, lerp(BED_Y - 1.9, BED_Y, e), v.z)
      g.rotation.y = (1 - e) * 1.4
      const lv = fillLevel(t, i) * v.h
      fills[i].mesh.visible = lv > 0.004
      if (lv <= 0.004) return
      const stir = smooth(segment(pour, POUR[i][0] + 0.08, POUR[i][0] + 0.16)) * (1 - smooth(segment(pour, POUR[i][1] + 0.1, POUR[i][1] + 0.22)))
      fills[i].set(lv, stir, time + i)
    })
  })

  return (
    <group ref={group}>
      <mesh ref={table} geometry={tableGeo} receiveShadow>
        <meshPhysicalMaterial color="#0a0c0b" roughness={0.16} metalness={0.2} clearcoat={1} clearcoatRoughness={0.06} envMapIntensity={0.55} />
      </mesh>
      {VESSELS.map((_, i) => (
        <group key={i} ref={(el) => void (el && (vesselRefs.current[i] = el))}>
          <primitive object={fills[i].mesh} />
          <primitive object={vessels[i]} />
        </group>
      ))}
    </group>
  )
}
