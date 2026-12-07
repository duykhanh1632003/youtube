import { useEffect, useRef, useState } from 'react'
import type { Scene, V2StageRuntime } from '../../../renderer/types'
import { ThreeSceneController, isThreeTemplate } from '../../../renderer/v3_3d/engine'

interface Props {
  scene: Scene
  frame: number
  fps: number
  width: number
  height: number
  runtime: V2StageRuntime
  keepMounted?: boolean
  className?: string
  style?: React.CSSProperties
}

export function ThreeStageCanvas({
  scene,
  frame,
  fps,
  width,
  height,
  runtime,
  keepMounted = false,
  className,
  style,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const ctrlRef = useRef<ThreeSceneController | null>(null)
  const inFlightRef = useRef(false)
  const pendingArgsRef = useRef<{ scene: Scene; frame: number; fps: number; runtime: V2StageRuntime } | null>(null)
  const [contextNonce, setContextNonce] = useState(0)

  const enabled = isThreeTemplate(scene.template, scene.custom_code_mode)
  const shouldMount = enabled || keepMounted

  useEffect(() => {
    const canvas = canvasRef.current
    if (!shouldMount || !canvas) return
    // Guard for non-WebGL test environments (e.g. jsdom)
    if (typeof WebGLRenderingContext === 'undefined') return

    const handleLost = (e: Event) => {
      e.preventDefault()
      inFlightRef.current = false
    }
    const handleRestored = () => {
      setContextNonce(n => n + 1)
    }
    canvas.addEventListener('webglcontextlost', handleLost)
    canvas.addEventListener('webglcontextrestored', handleRestored)

    try {
      const ctrl = new ThreeSceneController(canvas, width, height)
      ctrlRef.current = ctrl
      return () => {
        canvas.removeEventListener('webglcontextlost', handleLost)
        canvas.removeEventListener('webglcontextrestored', handleRestored)
        ctrl.dispose()
        ctrlRef.current = null
        inFlightRef.current = false
        pendingArgsRef.current = null
      }
    } catch {
      canvas.removeEventListener('webglcontextlost', handleLost)
      canvas.removeEventListener('webglcontextrestored', handleRestored)
      return undefined
    }
  }, [shouldMount, width, height])

  useEffect(() => {
    if (!enabled || !ctrlRef.current) return
    pendingArgsRef.current = { scene, frame, fps, runtime }
    if (inFlightRef.current) return

    let active = true
    const flush = async () => {
      inFlightRef.current = true
      try {
        while (active && pendingArgsRef.current && ctrlRef.current) {
          const next = pendingArgsRef.current
          pendingArgsRef.current = null
          await ctrlRef.current.renderFrame(next.scene, next.frame, next.fps, next.runtime)
        }
      } catch {
        // Ignore transient WebGL frame errors during rapid scrubbing
      } finally {
        inFlightRef.current = false
      }
    }
    void flush()
    return () => {
      active = false
    }
  }, [enabled, scene, frame, fps, runtime, contextNonce])

  if (!shouldMount) return null

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      className={className}
      style={{
        display: enabled ? 'block' : 'none',
        position: 'absolute',
        inset: 0,
        width: `${width}px`,
        height: `${height}px`,
        backgroundColor: '#070b16',
        pointerEvents: 'none',
        ...style,
      }}
    />
  )
}
