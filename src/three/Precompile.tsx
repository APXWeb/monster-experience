import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { frame } from './frame'

/** One stop per distinct look of the journey: each may need programs of its own. */
const STOPS = [0.03, 0.09, 0.16, 0.24, 0.3, 0.385, 0.42, 0.5, 0.6, 0.66, 0.72, 0.745, 0.8, 0.88, 0.94, 0.99]
const nextFrame = () => new Promise((r) => requestAnimationFrame(r))

/**
 * Compiles every program in the scene up front (under the loader curtain), so no
 * station stalls the first time it scrolls into view. Parts hide themselves every
 * frame, so they are briefly forced visible for the compile and then restored.
 */
export function Precompile({ onDone, target }: { onDone: () => void; target: THREE.WebGLRenderTarget | null }) {
  const { gl, scene, camera } = useThree()
  useEffect(() => {
    let alive = true
    const id = window.setTimeout(async () => {
      // Frames keep running during the async compile and re-hide parts, so force
      // visibility again right before each step.
      const forceAll = () => {
        const hidden: THREE.Object3D[] = []
        scene.traverse((o) => {
          if (!o.visible) {
            hidden.push(o)
            o.visible = true
          }
        })
        return hidden
      }
      try {
        // Compile against the composer's buffer: a render target selects different
        // program variants (no tone mapping, linear output) than the canvas would.
        const prev = gl.getRenderTarget()
        gl.setRenderTarget(target)
        let hidden = forceAll()
        await gl.compileAsync(scene, camera)
        hidden.forEach((o) => (o.visible = false))
        // One real render with everything on: allocates shadow and transmission
        // targets and uploads textures now instead of mid-scroll.
        hidden = forceAll()
        gl.setRenderTarget(target)
        gl.render(scene, camera)
        gl.setRenderTarget(prev)
        hidden.forEach((o) => (o.visible = false))
      } catch {
        /* a failed warm-up only costs a later hitch */
      }
      // Play the stations through the real frame loop: screen-space passes and light
      // set-ups that only exist there compile now, still behind the curtain.
      for (const t of STOPS) {
        if (!alive) break
        frame.warm = t
        await nextFrame()
        await nextFrame()
      }
      frame.warm = null
      frame.impact = 0
      await nextFrame()
      await nextFrame()
      if (alive) onDone()
    }, 250)
    return () => {
      alive = false
      frame.warm = null
      window.clearTimeout(id)
    }
  }, [gl, scene, camera, onDone, target])
  return null
}
