import { assets as catalog, label } from './assets'
import { ratioFrame } from './clock'
import { ease } from './motion'
import { drawRig } from './rig'
import type { Scene } from './types'

export function drawScene(ctx: CanvasRenderingContext2D, scene: Scene, frame: number, fps: number, assets: typeof catalog) {
  const progress = ease(frame / Math.max(1, scene.duration_frames - 1))
  const camera = scene.camera
  const reveal = (ratio: number) => ease((frame - ratioFrame(ratio, scene.duration_frames)) / (fps * .45))
  ctx.save()
  try {
    ctx.setTransform(ctx.canvas.width / 1920, 0, 0, ctx.canvas.height / 1080, 0, 0)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = '#FFFFFF'
    ctx.fillRect(0, 0, 1920, 1080)
    ctx.save()
    if (camera.preset === 'slow_zoom') {
      const zoom = 1 + camera.strength * progress
      ctx.translate(960 * (1 - zoom), 540 * (1 - zoom))
      ctx.scale(zoom, zoom)
    }
    if (camera.preset === 'pan') ctx.translate(1920 * camera.strength * (progress - .5), 0)
    assets.backgrounds[scene.background_id](ctx, progress)
    for (const prop of scene.props) {
      if (frame < ratioFrame(prop.reveal, scene.duration_frames)) continue
      ctx.save()
      ctx.translate(prop.x * 1920, prop.y * 1080)
      ctx.scale(prop.scale, prop.scale)
      assets.props[prop.asset_id](ctx, reveal(prop.reveal))
      ctx.restore()
    }
    for (const character of scene.characters) drawRig(ctx, character, scene, frame, fps)
    ctx.restore()
    for (const text of scene.text) {
      ctx.globalAlpha = reveal(text.reveal)
      label(ctx, text.label, text.x * 1920, text.y * 1080, 58)
    }
  } finally {
    ctx.restore()
  }
}
