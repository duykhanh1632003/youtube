import { animate } from './motion'
import type { Character, Emotion, Scene } from './types'

function drawFaceFeatures(
  ctx: CanvasRenderingContext2D,
  emotion: Emotion,
  blink: boolean,
  mouthOpen: boolean,
  mouthAmp: number | undefined,
  hasGlasses: boolean,
) {
  ctx.fillStyle = '#111111'
  ctx.strokeStyle = '#111111'
  ctx.lineWidth = 5

  for (const side of [-1, 1] as const) {
    const x = side === -1 ? -16 : 20
    if (emotion === 'happy' && !blink) {
      ctx.beginPath()
      ctx.arc(x, -67, 7, Math.PI, 0)
      ctx.stroke()
    } else {
      ctx.beginPath()
      ctx.ellipse(x, -69, 5, blink ? 1 : 7, 0, 0, Math.PI * 2)
      ctx.fill()
    }

    // Eyebrows per emotion
    ctx.beginPath()
    if (emotion === 'worried') {
      ctx.moveTo(x - 9, side === -1 ? -81 : -88)
      ctx.lineTo(x + 9, side === -1 ? -88 : -81)
    } else if (emotion === 'angry' || emotion === 'serious') {
      ctx.moveTo(x - 9, side === -1 ? -89 : -81)
      ctx.lineTo(x + 9, side === -1 ? -81 : -89)
    } else if (emotion === 'surprised') {
      ctx.moveTo(x - 9, -91)
      ctx.lineTo(x + 9, -91)
    } else {
      ctx.moveTo(x - 8, -84)
      ctx.lineTo(x + 8, -87)
    }
    ctx.stroke()

    if (hasGlasses) {
      ctx.beginPath()
      ctx.ellipse(x, -69, 13, 12, 0, 0, Math.PI * 2)
      ctx.stroke()
    }
  }

  // Mouth with optional continuous WAV amplitude or boolean mouthOpen
  const openRatio = mouthAmp !== undefined ? Math.min(1, Math.max(0, mouthAmp)) : (mouthOpen ? 0.75 : 0)
  if (emotion === 'happy' && openRatio < 0.2) {
    ctx.beginPath()
    ctx.arc(4, -50, 11, 0.15 * Math.PI, 0.85 * Math.PI)
    ctx.stroke()
  } else {
    const rx = 7 + openRatio * 4
    const ry = 2 + openRatio * 10
    ctx.beginPath()
    ctx.ellipse(5, -46, rx, ry, 0, 0, Math.PI * 2)
    ctx.fill()
  }
}

export function drawRig(
  ctx: CanvasRenderingContext2D,
  character: Character,
  scene: Scene,
  frame: number,
  fps: number,
  options?: {
    virtualW?: number
    virtualH?: number
    mouthAmplitude?: number
    isSpeaking?: boolean
    dimmed?: boolean
  },
) {
  const { pose, blink, mouthOpen, offset } = animate(character, scene, frame, fps)
  const vw = options?.virtualW ?? 1920
  const vh = options?.virtualH ?? 1080
  const emotion = character.emotion ?? 'neutral'
  const facing = character.facing === 'left' ? -1 : 1

  const branch = (x: number, y: number, angle: number, draw: () => void) => {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(angle)
    draw()
    ctx.restore()
  }
  const line = (x: number, y: number) => {
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(x, y)
    ctx.stroke()
  }
  const oval = (x: number, y: number, rx: number, ry: number, fill = false) => {
    ctx.beginPath()
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
    if (fill) ctx.fill()
    else ctx.stroke()
  }

  ctx.save()
  if (options?.dimmed) ctx.globalAlpha *= 0.78
  branch((character.x + offset) * vw, character.y * vh, pose.root ?? 0, () => {
    ctx.scale(character.scale * facing, character.scale)
    ctx.lineWidth = 12
    ctx.strokeStyle = ctx.fillStyle = '#111111'
    ctx.lineCap = 'round'
    for (const side of ['left', 'right'] as const) {
      branch(side === 'left' ? -12 : 12, 0, pose[`${side}Hip`] ?? 0, () => {
        line(0, 91)
        branch(0, 91, pose[`${side}Knee`] ?? 0, () => {
          line(0, 82)
          branch(0, 82, 0, () => line(19, 0))
        })
      })
    }
    branch(0, 0, pose.torso ?? 0, () => {
      line(0, -133)
      for (const side of ['left', 'right'] as const) {
        branch(side === 'left' ? -5 : 5, -111,
          (side === 'left' ? .24 : -.24) + (pose[`${side}Shoulder`] ?? 0), () => {
            line(0, 68)
            branch(0, 68, pose[`${side}Elbow`] ?? 0, () => {
              line(0, 61)
              oval(0, 61, 7, 7, true)
            })
          })
      }
      if (character.accessory === 'tie') {
        ctx.fillStyle = '#F5C518'
        ctx.fillRect(-9, -105, 18, 57)
        ctx.fillStyle = '#111111'
      }
      branch(0, -133, pose.neck ?? 0, () => {
        line(0, -18)
        ctx.fillStyle = '#FFFFFF'
        oval(0, -65, 55, 53, true)
        oval(0, -65, 55, 53)
        const amp = options?.isSpeaking === false ? 0 : options?.mouthAmplitude
        drawFaceFeatures(ctx, emotion, blink, mouthOpen || Boolean(options?.isSpeaking && (amp ?? 0) > 0.15), amp, character.accessory === 'glasses')
        if (character.accessory === 'hair') oval(0, -116, 27, 8, true)
      })
    })
  })
  ctx.restore()
}

export function drawTachie(
  ctx: CanvasRenderingContext2D,
  character: Character,
  scene: Scene,
  frame: number,
  fps: number,
  sprite: HTMLImageElement | undefined,
  options?: {
    virtualW?: number
    virtualH?: number
    mouthAmplitude?: number
    isSpeaking?: boolean
    dimmed?: boolean
  },
) {
  const { offset } = animate(character, scene, frame, fps)
  const vw = options?.virtualW ?? 1920
  const vh = options?.virtualH ?? 1080
  const facing = character.facing === 'left' ? -1 : 1
  const breathe = Math.sin((frame / Math.max(1, fps)) * Math.PI * 1.4) * 4
  const speakBounce = options?.isSpeaking ? Math.abs(options?.mouthAmplitude ?? 0.35) * 14 : 0

  ctx.save()
  if (options?.dimmed) ctx.globalAlpha *= 0.72
  ctx.translate((character.x + offset) * vw, character.y * vh + breathe - speakBounce)
  ctx.scale(character.scale * facing, character.scale)

  if (sprite && sprite.naturalWidth > 0) {
    const targetH = 540
    const targetW = targetH * (sprite.naturalWidth / Math.max(1, sprite.naturalHeight))
    ctx.drawImage(sprite, -targetW / 2, -targetH * 0.75, targetW, targetH)
  } else {
    // Clean stylized 2D Tachie placeholder silhouette if no PNG sprite was uploaded yet
    ctx.fillStyle = '#FFFFFF'
    ctx.strokeStyle = '#111111'
    ctx.lineWidth = 6
    ctx.beginPath()
    ctx.roundRect(-130, -340, 260, 420, 32)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#F5C518'
    ctx.beginPath()
    ctx.arc(0, -210, 74, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#111111'
    ctx.font = '700 28px "Noto Sans JP", sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(character.label || '立ち絵', 0, -40)
  }
  ctx.restore()
}
