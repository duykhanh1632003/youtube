import {
  assets as catalog,
  drawChapterBadge,
  drawDynamicChart,
  drawImageCover,
  drawJapaneseTelop,
  japaneseFonts,
  label,
} from './assets'
import { ratioFrame } from './clock'
import { ease } from './motion'
import { drawRig, drawTachie } from './rig'
import type { RenderRuntime, Scene, ThumbnailSpec } from './types'

export function drawScene(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  frame: number,
  fps: number,
  assets: typeof catalog,
  runtime?: RenderRuntime,
) {
  const isVertical = runtime?.aspect === '9:16'
  const vw = isVertical ? 1080 : 1920
  const vh = isVertical ? 1920 : 1080
  const progress = ease(frame / Math.max(1, scene.duration_frames - 1))
  const camera = scene.camera
  const reveal = (ratio: number) => ease((frame - ratioFrame(ratio, scene.duration_frames)) / (fps * .45))
  const palette = runtime?.palette ?? { background: '#FFFFFF', ink: '#111111', accent: '#F5C518', muted: '#9A9A9A' }

  ctx.save()
  try {
    ctx.setTransform(ctx.canvas.width / vw, 0, 0, ctx.canvas.height / vh, 0, 0)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = palette.background
    ctx.fillRect(0, 0, vw, vh)

    ctx.save()
    if (camera.preset === 'slow_zoom') {
      const zoom = 1 + camera.strength * progress
      ctx.translate((vw / 2) * (1 - zoom), (vh / 2) * (1 - zoom))
      ctx.scale(zoom, zoom)
    }
    if (camera.preset === 'pan') ctx.translate(vw * camera.strength * (progress - .5), 0)

    const bgImg = scene.background_asset_id ? runtime?.images?.[scene.background_asset_id] : undefined
    if (bgImg && bgImg.naturalWidth > 0) {
      drawImageCover(ctx, bgImg, vw, vh, scene.background_dim ?? 0.12)
    } else {
      if (isVertical) {
        ctx.save()
        ctx.scale(vw / 1920, vh / 1080)
        ;(assets.backgrounds[scene.background_id] ?? assets.backgrounds.office!)(ctx, progress)
        ctx.restore()
      } else {
        ;(assets.backgrounds[scene.background_id] ?? assets.backgrounds.office!)(ctx, progress)
      }
      if ((scene.background_dim ?? 0) > 0) {
        ctx.fillStyle = `rgba(10, 14, 24, ${scene.background_dim})`
        ctx.fillRect(0, 0, vw, vh)
      }
    }

    for (const prop of scene.props) {
      if (frame < ratioFrame(prop.reveal, scene.duration_frames)) continue
      ctx.save()
      ctx.translate(prop.x * vw, prop.y * vh)
      ctx.scale(prop.scale, prop.scale)
      assets.props[prop.asset_id](ctx, reveal(prop.reveal))
      ctx.restore()
    }

    if (scene.chart_data) {
      const chartW = isVertical ? 880 : 720
      const chartH = isVertical ? 460 : 440
      const chartX = isVertical ? (vw - chartW) / 2 : 1020
      const chartY = isVertical ? 280 : 280
      drawDynamicChart(ctx, scene.chart_data, Math.min(1, progress * 1.6), chartX, chartY, chartW, chartH, palette)
    }

    // Active subtitle cue & active speaker resolution
    const activeCue = scene.subtitle_lines?.find(c => frame >= c.start_frame && frame < c.end_frame)
    const activeSpeakerId = runtime?.activeSpeakerId ?? activeCue?.speaker_id ?? null
    const envVal = scene.audio_envelope?.[frame]
    const mouthAmplitude = runtime?.mouthAmplitude ?? envVal

    for (const character of scene.characters) {
      const charSpeaker = character.speaker_id ?? character.id
      const hasMulti = scene.characters.length > 1 && Boolean(activeSpeakerId)
      const isSpeaking = activeSpeakerId ? charSpeaker === activeSpeakerId : undefined
      const dimmed = hasMulti && isSpeaking === false
      const opts = { virtualW: vw, virtualH: vh, mouthAmplitude, isSpeaking, dimmed }

      if (character.rig_id === 'tachie_v1') {
        const sprite = character.sprite_asset_id ? runtime?.images?.[character.sprite_asset_id] : undefined
        drawTachie(ctx, character, scene, frame, fps, sprite, opts)
      } else {
        drawRig(ctx, character, scene, frame, fps, opts)
      }
    }
    ctx.restore()

    for (const text of scene.text) {
      ctx.save()
      ctx.globalAlpha = reveal(text.reveal)
      label(ctx, text.label, text.x * vw, text.y * vh, isVertical ? 48 : 58, palette.ink)
      ctx.restore()
    }

    if (runtime) {
      if (scene.title_ja || runtime.channelName) {
        drawChapterBadge(ctx, scene.title_ja, runtime.channelName, palette)
      }
      const subText = runtime.subtitleText ?? activeCue?.text_ja
      if (runtime.burnSubtitles !== false && subText) {
        drawJapaneseTelop(ctx, subText, vw, vh, scene.telop_style ?? 'tv_jp', palette)
      }
    }
  } finally {
    ctx.restore()
  }
}

export function drawThumbnail(
  ctx: CanvasRenderingContext2D,
  spec: ThumbnailSpec,
  images?: Record<string, HTMLImageElement>,
) {
  const w = 1280
  const h = 720
  const accent = spec.accent_color || '#F5C518'
  ctx.save()
  ctx.setTransform(ctx.canvas.width / w, 0, 0, ctx.canvas.height / h, 0, 0)

  const bg = spec.background_asset_id ? images?.[spec.background_asset_id] : undefined
  if (bg && bg.naturalWidth > 0) {
    drawImageCover(ctx, bg, w, h, 0.35)
  } else {
    const grad = ctx.createLinearGradient(0, 0, w, h)
    grad.addColorStop(0, '#131A2B')
    grad.addColorStop(1, '#222D46')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, w, h)
  }

  // Left dramatic gradient scrim for high Japanese text readability
  const scrim = ctx.createLinearGradient(0, 0, w * 0.72, 0)
  scrim.addColorStop(0, 'rgba(8, 12, 22, 0.88)')
  scrim.addColorStop(1, 'rgba(8, 12, 22, 0.1)')
  ctx.fillStyle = scrim
  ctx.fillRect(0, 0, w, h)

  // Character sprite on right if provided
  const ch = spec.character_asset_id ? images?.[spec.character_asset_id] : undefined
  if (ch && ch.naturalWidth > 0) {
    const targetH = 660
    const targetW = targetH * (ch.naturalWidth / Math.max(1, ch.naturalHeight))
    ctx.drawImage(ch, w - targetW - 40, h - targetH + 20, targetW, targetH)
  }

  // Channel pill
  if (spec.channel_name) {
    ctx.font = `800 28px ${japaneseFonts}`
    const pw = ctx.measureText(spec.channel_name).width + 44
    ctx.fillStyle = accent
    ctx.beginPath()
    ctx.roundRect(54, 46, pw, 54, 12)
    ctx.fill()
    ctx.fillStyle = '#111111'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(spec.channel_name, 76, 73)
  }

  // Top line
  if (spec.top_line) {
    ctx.font = `800 54px ${japaneseFonts}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#090D16'
    ctx.lineWidth = 12
    ctx.strokeText(spec.top_line, 56, 200, 860)
    ctx.fillStyle = '#FFFFFF'
    ctx.fillText(spec.top_line, 56, 200, 860)
  }

  // Main giant impact line
  if (spec.main_line) {
    ctx.font = `900 104px ${japaneseFonts}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#090D16'
    ctx.lineWidth = 20
    ctx.strokeText(spec.main_line, 52, 345, 920)
    ctx.fillStyle = accent
    ctx.fillText(spec.main_line, 52, 345, 920)
  }

  // Sub line badge
  if (spec.sub_line) {
    ctx.font = `800 44px ${japaneseFonts}`
    const sw = Math.min(860, ctx.measureText(spec.sub_line).width + 54)
    ctx.fillStyle = '#FFFFFF'
    ctx.beginPath()
    ctx.roundRect(54, 470, sw, 82, 16)
    ctx.fill()
    ctx.fillStyle = '#111111'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(spec.sub_line, 80, 511, sw - 48)
  }

  ctx.restore()
}
