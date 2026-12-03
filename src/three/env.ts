import * as THREE from 'three'

/**
 * Studio environment for reflections, baked once into a PMREM cube.
 * A black room with soft-edged light boxes. Every panel fades toward its border, so
 * curved metal and liquid carry long gradients instead of hard white bars.
 */
export function buildEnvironment(renderer: THREE.WebGLRenderer, size = 512) {
  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#020303')

  /** Soft box: brightest along its core, feathered by `fx`/`fy` (0 = hard edge, 1 = full falloff). */
  const panel = (w: number, h: number, color: string, intensity: number, pos: [number, number, number], look: [number, number, number] = [0, 0, 0], fx = 0.9, fy = 0.7) => {
    const m = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { c: { value: new THREE.Color(color).multiplyScalar(intensity) }, f: { value: new THREE.Vector2(fx, fy) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 vUv; uniform vec3 c; uniform vec2 f;
        void main(){ vec2 d = abs(vUv - 0.5) * 2.0; vec2 e = 1.0 - smoothstep(1.0 - f, vec2(1.0), d); gl_FragColor = vec4(c * e.x * e.y, 1.0); }`,
    })
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m)
    mesh.position.set(...pos)
    mesh.lookAt(...look)
    scene.add(mesh)
  }

  panel(12, 5, '#ffffff', 5, [0, 8, 2.5]) // overhead key
  panel(3.4, 15, '#ffffff', 7, [-9, 1.5, 3.2], [0, 1, 0], 1, 0.5) // long left strip
  panel(0.7, 14, '#ffffff', 9, [-6.6, 1.5, 7.4], [0, 1, 0], 0.6, 0.4) // thin accent beside it
  panel(2.4, 15, '#eaf2ff', 5, [9.5, 1.5, 1.2], [0, 1, 0], 1, 0.5) // right strip
  panel(14, 7, '#e6ecea', 0.5, [2, 3, 12], [0, 1, 0], 1, 1) // faint front fill
  panel(26, 6, '#dfe8e4', 0.7, [0, 0.8, -12], [0, 2, 0], 1, 1) // low wall behind the set
  panel(10, 2.4, '#8fe03a', 0.55, [-5, -4.5, -7], [0, 0, 0], 1, 1) // the line's colour, from below

  const pmrem = new THREE.PMREMGenerator(renderer)
  const rt = pmrem.fromScene(scene, 0.012, 0.1, 100, { size })
  pmrem.dispose()
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (mesh.isMesh) {
      mesh.geometry.dispose()
      ;(mesh.material as THREE.Material).dispose()
    }
  })
  return rt
}
