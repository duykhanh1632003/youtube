import type { Scene } from './types'

export function timeline(scenes: Scene[]) {
  let end = 0
  const spans = scenes.map(scene => {
    const start = end
    end += scene.duration_frames
    return { scene, start, end }
  })
  const total = end
  return {
    spans,
    total,
    locate(frame: number) {
      const span = spans.find(item => frame >= item.start && frame < item.end)
      if (!Number.isInteger(frame) || !span) throw new RangeError('Khung hình ngoài timeline')
      return { scene: span.scene, frame: frame - span.start }
    },
  }
}

export function ratioFrame(ratio: number, duration: number) {
  return Math.round(ratio * (duration - 1))
}
