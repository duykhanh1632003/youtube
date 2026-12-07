import { useEffect, useRef } from 'react'
import type { Scene, V2StageRuntime } from '../../../renderer/types'
import { ThreeSceneController, isThreeTemplate } from '../../../renderer/v3_3d/engine'

interface Props {
  scene: Scene
  frame: number
  fps: number
  width: number
  height: number
  runtime: V2StageRuntime
  className?: string
  style?: React.CSSProperties
}

export function ThreeStageCanvas({ scene, frame, fps, width, height, runtime, className, style }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const ctrlRef = useRef<ThreeSceneController | null>(null)

  const enabled = isThreeTemplate(scene.template, scene.custom_code_mode)

  useEffect(() => {
    if (!enabled || !canvasRef.current) return
    // Guard for non-WebGL test environments (e.g. jsdom)
    if (typeof WebGLRenderingContext === 'undefined') return
    try {
      const ctrl = new ThreeSceneController(canvasRef.current, width, height)
      ctrlRef.current = ctrl
      return () => {
        ctrl.dispose()
        ctrlRef.current = null
      }
    } catch {
      return undefined
    }
  }, [enabled, width, height])

  useEffect(() => {
    if (!enabled || !ctrlRef.current) return
    void ctrlRef.current.renderFrame(scene, frame, fps, runtime)
  }, [enabled, scene, frame, fps, runtime])

  if (!enabled) return null

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      className={className}
      style={{
        position: 'absolute',
        inset: 0,
        width: `${width}px`,
        height: `${height}px`,
        pointerEvents: 'none',
        ...style,
      }}
    />
  )
}
