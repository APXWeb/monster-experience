import { segment } from '@/data/stations'
import { local, smooth, smoother } from '../timeline'

/** Vessel layout around the origin: x, z, radius, height, kind. */
export const VESSELS = [
  { x: 0, z: 0, r: 0.42, h: 1.05, kind: 'beaker' as const },
  { x: -1.15, z: -0.45, r: 0.2, h: 1.42, kind: 'cylinder' as const },
  { x: 1.2, z: -0.3, r: 0.38, h: 1.0, kind: 'flask' as const },
  { x: -0.7, z: 0.5, r: 0.23, h: 0.62, kind: 'beaker' as const },
  { x: 0.8, z: 0.58, r: 0.15, h: 1.1, kind: 'cylinder' as const },
]

/** When each vessel's stream opens and closes, along the pour (0..1). */
export const POUR: [number, number][] = [[0.24, 0.74], [0.3, 0.7], [0.34, 0.76], [0.4, 0.68], [0.44, 0.8]]
const TOP = [0.6, 0.5, 0.42, 0.55, 0.58]

/** Liquid height in a vessel as a fraction of its own height; follows its stream. */
export function fillLevel(t: number, i: number) {
  const p = local(t, 'formulacao', 0.08, 0.96)
  return smoother(segment(p, POUR[i][0] + 0.1, POUR[i][1] + 0.14)) * TOP[i]
}

/** GLSL: carbonation inside the drink (needs `uniform float uTime`). */
export const GAS = /* glsl */ `
        float h13(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
        // carbonation: tiny bright shells on a rising lattice, sampled along the refracted ray
        float gas(vec3 p, float n){
          p = p * n; p.y -= uTime * 0.5 * sqrt(n) * 0.3; vec3 i = floor(p); float h = h13(i);
          vec3 c = vec3(h, fract(h * 17.3), fract(h * 71.7)) * 0.5 + 0.25; float r = 0.07 + 0.15 * fract(h * 131.0);
          float d = length(p - i - c) / r; return step(0.45, h) * smoothstep(1.0, 0.8, d) * (0.25 + 0.75 * smoothstep(0.55, 0.95, d));
        }`

/** Filling valve at station 05: how full the can is and how open the valve is. */
export function valve(t: number) {
  const fill = local(t, 'envase', 0.2, 0.44)
  const flow = fill < 0.5 ? smooth(Math.min(1, fill / 0.2)) : 1 - smooth(Math.min(1, Math.max(0, (fill - 0.78) / 0.2)))
  return { fill, flow }
}
