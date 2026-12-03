import { useLoader } from '@react-three/fiber'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { assetUrl } from '@/data/products'

/** Machinery and glassware modelled in Blender (tools/blender/build_plant.py). */

const PLANT_URL = assetUrl('models/plant.glb')
const setup = (l: unknown) => void (l as GLTFLoader).setMeshoptDecoder(MeshoptDecoder)

export interface Piece {
  geometry: THREE.BufferGeometry
  material: string
}
let cache: Record<string, Piece[]> | null = null

/** Undo quantisation so parts can be scaled, merged and instanced freely. */
function bake(mesh: THREE.Mesh) {
  const out = new THREE.BufferGeometry()
  for (const k of ['position', 'normal']) {
    const a = mesh.geometry.attributes[k] as THREE.BufferAttribute
    const f = new Float32Array(a.count * 3)
    for (let i = 0; i < a.count; i++) f.set([a.getX(i), a.getY(i), a.getZ(i)], i * 3)
    out.setAttribute(k, new THREE.BufferAttribute(f, 3))
  }
  out.setIndex(mesh.geometry.index)
  out.applyMatrix4(mesh.matrixWorld)
  return out
}

export function usePlant() {
  const gltf = useLoader(GLTFLoader, PLANT_URL, setup) as unknown as { scene: THREE.Group }
  if (!cache) {
    const c: Record<string, Piece[]> = {}
    gltf.scene.updateMatrixWorld(true)
    gltf.scene.children.forEach((n) => {
      c[n.name] = []
      n.traverse((o) => {
        const m = o as THREE.Mesh
        if (m.isMesh) c[n.name].push({ geometry: bake(m), material: (m.material as THREE.Material).name })
      })
    })
    cache = c
  }
  return cache
}
useLoader.preload(GLTFLoader, PLANT_URL, setup)

/** Machined finish: fine directional grain in object space, broken up by faint wear. */
function grain(m: THREE.MeshPhysicalMaterial, amt: number) {
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vO; varying vec3 vON;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvO = position; vON = normal;')
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vO; varying vec3 vON;
        float gh(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
        float gn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(gh(i), gh(i+vec2(1,0)), f.x), mix(gh(i+vec2(0,1)), gh(i+vec2(1,1)), f.x), f.y); }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        vec3 an = abs(normalize(vON)); vec2 gp = an.y > 0.7 ? vO.xz : an.x > 0.7 ? vO.zy : vO.xy;
        float gr = gn(gp * vec2(6.0, 420.0)) * 0.6 + gn(gp * vec2(14.0, 900.0)) * 0.4 - 0.5;
        float wear = gn(gp * 7.0) * 0.5 + gn(gp * 23.0) * 0.5 - 0.5;
        gr *= 1.0 - smoothstep(0.25, 1.0, fwidth(gp.y * 420.0));
        roughnessFactor = clamp(roughnessFactor + gr * ${amt.toFixed(3)} + wear * ${(amt * 0.14).toFixed(3)}, 0.04, 1.0);`,
      )
  }
  m.customProgramCacheKey = () => `grain-${amt}`
  return m
}

let mats: Record<string, THREE.Material> | null = null
export function plantMaterials() {
  return (mats ??= {
    steel: grain(new THREE.MeshPhysicalMaterial({ color: '#b4b9bd', metalness: 1, roughness: 0.34 }), 0.3),
    polished: grain(new THREE.MeshPhysicalMaterial({ color: '#d3d7da', metalness: 1, roughness: 0.13 }), 0.07),
    paint: grain(new THREE.MeshPhysicalMaterial({ color: '#262b2c', metalness: 0.15, roughness: 0.38, clearcoat: 0.35, clearcoatRoughness: 0.3 }), 0.08),
    dark: grain(new THREE.MeshPhysicalMaterial({ color: '#4a4f52', metalness: 1, roughness: 0.42 }), 0.22),
    rubber: new THREE.MeshStandardMaterial({ color: '#0b0c0c', roughness: 0.55 }),
    lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color('#eef6ea').multiplyScalar(1.6) }),
    mark: new THREE.MeshBasicMaterial({ color: '#dfe9e2', transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }),
    // Glass over the scene: only what it reflects is added to the image.
    glass: new THREE.MeshPhysicalMaterial({
      color: '#000000', roughness: 0.02, metalness: 0, ior: 1.52, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.5,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }),
  })
}

/** The machinery follows the mood of the station it is in. */
export function plantEnv(env: number) {
  env *= 1.5
  for (const k of ['steel', 'polished', 'dark', 'paint']) (plantMaterials()[k] as THREE.MeshPhysicalMaterial).envMapIntensity = env
}

/** Takes a material to black: base colour, coat and reflections together. */
export function dim(m: THREE.MeshPhysicalMaterial, k: number) {
  const base = (m.userData.base ??= { c: m.color.clone(), coat: m.clearcoat })
  m.color.copy(base.c).multiplyScalar(k)
  m.clearcoat = Math.max(0.001, base.coat * k)
  m.specularIntensity = k
}
export function plantDim(k: number) {
  for (const n of ['steel', 'polished', 'dark', 'paint']) dim(plantMaterials()[n] as THREE.MeshPhysicalMaterial, k)
  ;(plantMaterials().lamp as THREE.MeshBasicMaterial).color.set('#eef6ea').multiplyScalar(1.6 * k)
}

/** Group of meshes for a part, sharing the plant materials. */
export function makePart(pieces: Piece[]) {
  const g = new THREE.Group()
  for (const p of pieces) {
    const mesh = new THREE.Mesh(p.geometry, plantMaterials()[p.material])
    const solid = p.material !== 'glass' && p.material !== 'mark'
    mesh.castShadow = mesh.receiveShadow = solid
    if (!solid) {
      mesh.userData.noAO = true
      mesh.renderOrder = 3
    }
    g.add(mesh)
  }
  return g
}

/** The same part repeated at fixed places. */
export function makeInstances(pieces: Piece[], at: THREE.Matrix4[], shadow = false) {
  const g = new THREE.Group()
  for (const p of pieces) {
    const mesh = new THREE.InstancedMesh(p.geometry, plantMaterials()[p.material], at.length)
    at.forEach((x, i) => mesh.setMatrixAt(i, x))
    mesh.castShadow = shadow
    mesh.receiveShadow = true
    mesh.frustumCulled = false
    g.add(mesh)
  }
  return g
}
