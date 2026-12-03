import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { frame } from '../frame'
import { BED_Y, S, X_FILL, X_LID, X_PRESS, X_REVEAL, local, smooth } from '../timeline'
import { segment } from '@/data/stations'
import { dim, makeInstances, makePart, plantDim, plantEnv, plantMaterials, usePlant } from '../plant'
import { canParts } from '../can/parts'
import { buildPrinted } from '../can/textures'
import { tier } from '../tier'
import { valve } from './vessels'

/**
 * Station 05. The journey can rides the front lane (its pose comes from the timeline);
 * two more lanes run behind it without stopping. The filling stream is part of Fluid.
 */

const X0 = X_PRESS + 1.5
const X1 = X_REVEAL + 1.6
const LANES = [-1.15, -2.15]
const GAP = 0.82
const PER_LANE = Math.ceil((X1 + 2 - X0) / GAP)
const PITCH = 0.0762

function makeCrowd() {
  const p = canParts()
  const plain = (g: THREE.BufferGeometry) => {
    const c = g.index ? g.toNonIndexed() : g.clone()
    for (const k of Object.keys(c.attributes)) if (!['position', 'normal', 'uv'].includes(k)) c.deleteAttribute(k)
    return c
  }
  const body = new THREE.MeshPhysicalMaterial({ color: '#ffffff', metalness: 0.62, roughness: 0.26, clearcoat: 0.6, clearcoatRoughness: 0.15 })
  const lid = new THREE.MeshPhysicalMaterial({ color: '#c4c9cd', metalness: 1, roughness: 0.26, side: THREE.DoubleSide })
  const a = new THREE.InstancedMesh(p.body, body, PER_LANE * LANES.length)
  const b = new THREE.InstancedMesh(mergeGeometries([plain(p.lid), plain(p.tab)])!, lid, PER_LANE * LANES.length)
  for (const m of [a, b]) {
    m.frustumCulled = false
    m.receiveShadow = true
    m.castShadow = !tier.low
  }
  return { a, b, body, lid }
}

export function FillLine() {
  const plant = usePlant()
  const gl = useThree((s) => s.gl)
  const group = useRef<THREE.Group>(null)
  const crowd = useMemo(makeCrowd, [])
  const [label, setLabel] = useState<THREE.Texture | null>(null)
  useEffect(() => {
    let t: THREE.Texture | null = null
    let alive = true
    buildPrinted(gl).then((x) => {
      t = x
      if (alive) setLabel(x)
    })
    return () => {
      alive = false
      t?.dispose()
    }
  }, [gl])
  useEffect(() => {
    crowd.body.map = label
    crowd.body.needsUpdate = true
  }, [crowd, label])
  useEffect(
    () => () => {
      crowd.a.dispose()
      crowd.b.geometry.dispose()
      crowd.b.dispose()
      crowd.body.dispose()
      crowd.lid.dispose()
    },
    [crowd],
  )

  const kit = useMemo(() => {
    const at = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z)
    const mods: THREE.Matrix4[] = []
    const fill: THREE.Matrix4[] = []
    const slats: THREE.Matrix4[] = []
    const n = Math.floor((X1 - X0) / PITCH)
    for (const z of [0, ...LANES]) {
      for (let x = X0; x < X1; x++) mods.push(at(x, BED_Y, z))
      for (const d of z ? [-1.64, -0.82, 0, 0.82, 1.64] : [0]) fill.push(at(X_FILL + d, BED_Y, z))
      for (let i = 0; i < n; i++) slats.push(at(X0 + i * PITCH, BED_Y, z))
    }
    return {
      conv: makeInstances(plant.conveyor, mods),
      fill: makeInstances(plant.filler, fill, true),
      slats: makeInstances(plant.chain_slat, slats),
      seamer: makePart(plant.seamer),
      rolls: makePart(plant.seam_rolls),
    }
  }, [plant])

  const jet = useRef<THREE.Mesh>(null)
  const run = useRef(0)
  const d = useMemo(() => new THREE.Object3D(), [])
  useFrame(() => {
    const t = frame.t
    const live = t > S.identidade.start + 0.05 && local(t, 'revelacao') < 0.36 && frame.catalog < 0.5
    group.current!.visible = live
    if (!live) return
    // The lanes behind keep their own clock and lean into the scroll.
    if (!frame.reduced) run.current += frame.dt * 0.34
    const shift = run.current + frame.canPos.x * 0.5
    const total = PER_LANE * GAP
    let i = 0
    LANES.forEach((z, l) => {
      for (let k = 0; k < PER_LANE; k++) {
        const u = k * GAP + shift * (1 - l * 0.22) + l * 0.37
        const x = X0 + ((u % total) + total) % total
        d.position.set(x, BED_Y, z)
        d.rotation.y = Math.PI + Math.sin(k * 12.9 + l) * 0.35
        d.scale.setScalar(1)
        d.updateMatrix()
        crowd.a.setMatrixAt(i, d.matrix)
        // Ends are only on the cans that already passed the seamer.
        if (x < X_LID) {
          d.scale.setScalar(0.0001)
          d.updateMatrix()
        }
        crowd.b.setMatrixAt(i, d.matrix)
        i++
      }
    })
    crowd.a.instanceMatrix.needsUpdate = crowd.b.instanceMatrix.needsUpdate = true
    kit.slats.position.x = frame.canPos.x % PITCH

    if (jet.current) {
      const { fill, flow } = valve(t)
      jet.current.visible = flow > 0.01 && fill < 1
      const top = BED_Y + 1.8
      const len = (0.6 - fill * 0.1) * flow + 0.001
      jet.current.scale.set(1, len, 1)
      jet.current.position.set(X_FILL, top - len / 2, 0)
    }

    // Seaming head: follows the end down, the rolls close in and orbit while it is sealed, then it lifts away.
    const sp = frame.can.lidSpin
    const up = smooth(segment(local(t, 'envase'), 0.73, 0.82))
    const y = BED_Y + 1.555 + (1 - frame.can.lid) * 1.6 + up * 1.5
    kit.seamer.position.set(X_LID, y, 0)
    kit.rolls.position.set(X_LID, y - 0.02, 0)
    kit.rolls.rotation.y = sp * Math.PI * 6
    const close = smooth(segment(sp, 0, 0.2)) * (1 - smooth(segment(sp, 0.85, 1)))
    kit.rolls.scale.set(1.22 - close * 0.22, 1, 1.22 - close * 0.22)

    // The plant goes dark behind the finished can.
    const lit = 1 - smooth(local(t, 'revelacao', 0.02, 0.36))
    plantDim(lit)
    dim(crowd.body, lit)
    dim(crowd.lid, lit)
    const env = frame.mood.env
    plantEnv(env)
    crowd.body.envMapIntensity = crowd.lid.envMapIntensity = env
  })

  return (
    <group ref={group}>
      <primitive object={kit.conv} />
      <primitive object={kit.slats} />
      <primitive object={kit.fill} />
      <primitive object={kit.seamer} />
      <primitive object={kit.rolls} />
      <primitive object={crowd.a} />
      <primitive object={crowd.b} />
      {/* the light tier has no particle fluid: a plain jet stands in for it */}
      {tier.low && (
        <mesh ref={jet}>
          <cylinderGeometry args={[0.024, 0.018, 1, 20, 1, true]} />
          <meshPhysicalMaterial color="#6f9a14" emissive="#1c3a00" roughness={0.08} />
        </mesh>
      )}
      {/* work light over the far lane */}
      <mesh position={[(X0 + X1) / 2, BED_Y + 2.5, -3.1]} material={plantMaterials().lamp}>
        <boxGeometry args={[X1 - X0 - 1, 0.025, 0.06]} />
      </mesh>
    </group>
  )
}
