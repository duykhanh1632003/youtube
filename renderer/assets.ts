import type { Background, ChartData, Palette, Prop } from './types'

type Canvas = CanvasRenderingContext2D
type Painter = (ctx: Canvas, progress: number) => void
export const japaneseFonts = '"Noto Sans JP", "Hiragino Sans", "Yu Gothic", Meiryo, sans-serif'
const ink = '#111111'
const white = '#FFFFFF'
const yellow = '#F5C518'
const gray = '#9A9A9A'
const pale = '#ECECEC'

function box(ctx: Canvas, x: number, y: number, w: number, h: number, fill: string, radius = 12, stroke = ink) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, radius)
  ctx.fillStyle = fill
  ctx.fill()
  ctx.strokeStyle = stroke
  ctx.lineWidth = 5
  ctx.stroke()
}

function ellipse(ctx: Canvas, x: number, y: number, rx: number, ry: number, fill: string, stroke = ink) {
  ctx.beginPath()
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
  ctx.fillStyle = fill
  ctx.fill()
  ctx.strokeStyle = stroke
  ctx.lineWidth = 5
  ctx.stroke()
}

export function label(ctx: Canvas, text: string, x: number, y: number, size: number, color = ink) {
  ctx.font = `700 ${size}px ${japaneseFonts}`
  ctx.fillStyle = color
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x, y)
}

function room(ctx: Canvas, night: boolean) {
  if (night) {
    ctx.fillStyle = '#1E2538'
    ctx.fillRect(0, 0, 1920, 760)
    ctx.fillStyle = '#141928'
    ctx.fillRect(0, 760, 1920, 320)
    box(ctx, 1190, 115, 480, 390, '#0B1020', 12, '#3D4866')
    box(ctx, 1428, 118, 9, 384, '#3D4866', 0, '#3D4866')
    ellipse(ctx, 1310, 241, 55, 55, '#FCEB99', '#FCEB99')
    return
  }
  ctx.fillStyle = pale
  ctx.fillRect(0, 760, 1920, 320)
  box(ctx, 1190, 115, 480, 390, white)
  box(ctx, 1428, 118, 9, 384, gray, 0)
}

const backgrounds: Partial<Record<Background, Painter>> = {
  bedroom_night: ctx => room(ctx, true),
  office: ctx => {
    room(ctx, false)
    box(ctx, 140, 625, 450, 105, white)
    box(ctx, 1470, 650, 330, 96, white)
  },
  whiteboard: ctx => box(ctx, 130, 135, 1660, 795, white, 32),
  meeting: ctx => {
    room(ctx, false)
    box(ctx, 340, 690, 1170, 168, gray, 75)
  },
  train: ctx => {
    for (const x of [140, 725, 1310]) box(ctx, x, 190, 470, 440, pale)
    box(ctx, 85, 745, 1750, 165, gray)
  },
  izakaya: ctx => {
    box(ctx, 120, 170, 1680, 670, pale)
    for (const x of [400, 960, 1520]) ellipse(ctx, x, 345, 80, 100, white)
    box(ctx, 270, 742, 1380, 105, gray)
  },
}

const props: Record<Prop, Painter> = {
  bed: ctx => {
    box(ctx, -330, -120, 35, 210, gray)
    box(ctx, -330, -28, 650, 100, white)
    box(ctx, -302, -58, 160, 49, white)
    box(ctx, -270, 70, 25, 68, gray)
    box(ctx, 245, 70, 25, 68, gray)
  },
  alarm_clock: ctx => {
    box(ctx, -117, -54, 233, 108, ink)
    label(ctx, '23:00', -89, 3, 61, yellow)
  },
  thought_bubble: ctx => {
    ellipse(ctx, 0, 0, 505, 325, white)
    box(ctx, 142, -208, 178, 131, pale)
    box(ctx, 230, -208, 5, 131, gray, 0)
    box(ctx, 114, 99, 289, 40, gray)
    box(ctx, 139, 140, 16, 51, gray)
    box(ctx, 352, 140, 16, 51, gray)
    ellipse(ctx, -380, 244, 48, 38, white)
    ellipse(ctx, -448, 310, 23, 20, white)
  },
  laptop: ctx => {
    box(ctx, -103, -83, 206, 123, pale)
    box(ctx, -125, 38, 250, 20, gray)
  },
  phone: ctx => box(ctx, -40, -75, 80, 150, pale),
  documents: ctx => {
    box(ctx, -65, -82, 130, 165, white)
    for (const y of [-39, 0, 39]) box(ctx, -35, y, 70, 3, gray, 0)
  },
  coffee: ctx => {
    ellipse(ctx, 66, 0, 30, 26, white)
    box(ctx, -59, -56, 120, 116, white)
    ellipse(ctx, 0, -54, 60, 16, gray)
  },
  brain: ctx => {
    ellipse(ctx, -120, -15, 145, 145, pale)
    ellipse(ctx, 120, -15, 145, 145, pale)
    for (const side of [-1, 1]) {
      ellipse(ctx, side * 133, -34, 59, 52, white)
      ellipse(ctx, side * 92, 52, 45, 31, white)
    }
  },
  bulb: (ctx, progress) => {
    if (progress > .45) {
      for (let ray = 0; ray < 8; ray++) {
        ctx.save()
        ctx.rotate(ray * Math.PI / 4)
        box(ctx, -6, -155, 12, 36, yellow)
        ctx.restore()
      }
    }
    box(ctx, -32, 33, 64, 65, gray)
    ellipse(ctx, 0, 0, 75, 75, progress > .45 ? yellow : white)
  },
  question: ctx => label(ctx, '?', -40, 0, 138),
  arrow: ctx => label(ctx, '→', -65, 0, 130),
  chart: (ctx, progress) => {
    box(ctx, -245, 158, 490, 5, ink, 0)
    const bars = [{ x: -177, height: 180, text: 'A', color: gray },
      { x: 58, height: 310, text: 'B', color: yellow }]
    for (const bar of bars) {
      const height = Math.max(1, bar.height * progress)
      box(ctx, bar.x, 155 - height, 119, height, bar.color, 3)
      label(ctx, bar.text, bar.x + 42, 210, 51)
    }
  },
  experiment: ctx => {
    box(ctx, -110, -48, 220, 96, yellow)
    label(ctx, '実験', -60, 0, 59)
  },
}

export function drawImageCover(
  ctx: Canvas,
  img: HTMLImageElement,
  w: number,
  h: number,
  dim = 0,
) {
  const iw = img.naturalWidth || img.width || w
  const ih = img.naturalHeight || img.height || h
  const scale = Math.max(w / iw, h / ih)
  const dw = iw * scale
  const dh = ih * scale
  const dx = (w - dw) / 2
  const dy = (h - dh) / 2
  ctx.drawImage(img, dx, dy, dw, dh)
  if (dim > 0) {
    ctx.fillStyle = `rgba(10, 14, 24, ${Math.min(0.85, Math.max(0, dim))})`
    ctx.fillRect(0, 0, w, h)
  }
}

export function drawDynamicChart(
  ctx: Canvas,
  chartData: ChartData,
  progress: number,
  x: number,
  y: number,
  w: number,
  h: number,
  palette?: Palette,
) {
  const pal = palette ?? { background: white, ink, accent: yellow, muted: gray }
  ctx.save()
  ctx.translate(x, y)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.94)'
  ctx.strokeStyle = pal.ink
  ctx.lineWidth = 4
  ctx.beginPath()
  ctx.roundRect(0, 0, w, h, 24)
  ctx.fill()
  ctx.stroke()

  if (chartData.title) {
    ctx.font = `700 34px ${japaneseFonts}`
    ctx.fillStyle = pal.ink
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    ctx.fillText(chartData.title, w / 2, 26)
  }

  const bars = chartData.bars
  const maxVal = Math.max(1, ...bars.map(b => b.value))
  const padX = 56
  const topPad = chartData.title ? 96 : 48
  const bottomPad = 76
  const plotH = h - topPad - bottomPad
  const plotW = w - padX * 2
  const slotW = plotW / Math.max(1, bars.length)
  const barW = Math.min(120, slotW * 0.56)

  // Baseline
  ctx.strokeStyle = pal.ink
  ctx.lineWidth = 4
  ctx.beginPath()
  ctx.moveTo(padX, topPad + plotH)
  ctx.lineTo(w - padX, topPad + plotH)
  ctx.stroke()

  bars.forEach((bar, index) => {
    const cx = padX + slotW * index + slotW / 2
    const targetH = (bar.value / maxVal) * (plotH - 34)
    const curH = Math.max(4, targetH * progress)
    const bx = cx - barW / 2
    const by = topPad + plotH - curH

    ctx.fillStyle = bar.highlight ? pal.accent : pal.muted
    ctx.strokeStyle = pal.ink
    ctx.lineWidth = 3.5
    ctx.beginPath()
    ctx.roundRect(bx, by, barW, curH, [10, 10, 0, 0])
    ctx.fill()
    ctx.stroke()

    ctx.font = `700 28px ${japaneseFonts}`
    ctx.fillStyle = pal.ink
    ctx.textAlign = 'center'
    ctx.textBaseline = 'bottom'
    ctx.fillText(`${Math.round(bar.value * progress)}`, cx, by - 8)

    ctx.font = `700 25px ${japaneseFonts}`
    ctx.textBaseline = 'top'
    ctx.fillText(bar.label, cx, topPad + plotH + 14, slotW - 10)
  })
  ctx.restore()
}

export function drawChapterBadge(
  ctx: Canvas,
  title: string | null | undefined,
  channelName: string | null | undefined,
  palette?: Palette,
) {
  if (!title && !channelName) return
  const pal = palette ?? { background: white, ink, accent: yellow, muted: gray }
  ctx.save()
  const x = 44
  const y = 36
  let cursorX = x

  if (channelName) {
    ctx.font = `700 24px ${japaneseFonts}`
    const cw = ctx.measureText(channelName).width + 32
    ctx.fillStyle = pal.ink
    ctx.beginPath()
    ctx.roundRect(cursorX, y, cw, 46, 10)
    ctx.fill()
    ctx.fillStyle = pal.accent
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(channelName, cursorX + 16, y + 23)
    cursorX += cw + 12
  }

  if (title) {
    ctx.font = `700 26px ${japaneseFonts}`
    const tw = Math.min(820, ctx.measureText(title).width + 38)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)'
    ctx.strokeStyle = pal.ink
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.roundRect(cursorX, y, tw, 46, 10)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = pal.accent
    ctx.fillRect(cursorX + 6, y + 8, 8, 30)
    ctx.fillStyle = pal.ink
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(title, cursorX + 24, y + 23, tw - 34)
  }
  ctx.restore()
}

export function drawJapaneseTelop(
  ctx: Canvas,
  text: string,
  canvasW: number,
  canvasH: number,
  style: 'classic' | 'tv_jp' | 'minimal' = 'tv_jp',
  palette?: Palette,
) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean).slice(0, 2)
  if (!lines.length) return
  const pal = palette ?? { background: white, ink, accent: yellow, muted: gray }

  ctx.save()
  const fontSize = canvasW < canvasH ? 46 : 48
  const lineH = fontSize * 1.32
  ctx.font = `800 ${fontSize}px ${japaneseFonts}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  const maxLineW = Math.max(...lines.map(l => ctx.measureText(l).width))
  const padX = 40
  const padY = 20
  const boxW = Math.min(canvasW - 96, maxLineW + padX * 2)
  const boxH = lines.length * lineH + padY * 2
  const boxX = (canvasW - boxW) / 2
  const bottomMargin = canvasW < canvasH ? 150 : 44
  const boxY = canvasH - bottomMargin - boxH

  if (style === 'tv_jp') {
    ctx.fillStyle = 'rgba(14, 18, 28, 0.84)'
    ctx.strokeStyle = pal.accent
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.roundRect(boxX, boxY, boxW, boxH, 16)
    ctx.fill()
    ctx.stroke()
  } else if (style === 'classic') {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.72)'
    ctx.beginPath()
    ctx.roundRect(boxX, boxY, boxW, boxH, 12)
    ctx.fill()
  }

  lines.forEach((line, idx) => {
    const ty = boxY + padY + lineH * idx + lineH / 2
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#0B0F19'
    ctx.lineWidth = style === 'minimal' ? 10 : 7
    ctx.strokeText(line, canvasW / 2, ty, boxW - 28)
    ctx.fillStyle = '#FFFFFF'
    ctx.fillText(line, canvasW / 2, ty, boxW - 28)
  })
  ctx.restore()
}

export const assets = { backgrounds, props }
