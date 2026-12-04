import type { Background, Prop } from './types'

type Canvas = CanvasRenderingContext2D
type Painter = (ctx: Canvas, progress: number) => void
export const japaneseFonts = '"Noto Sans JP", "Hiragino Sans", "Yu Gothic", Meiryo, sans-serif'
const ink = '#111111'
const white = '#FFFFFF'
const yellow = '#F5C518'
const gray = '#9A9A9A'
const pale = '#ECECEC'

function box(ctx: Canvas, x: number, y: number, w: number, h: number, fill: string, radius = 12) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, radius)
  ctx.fillStyle = fill
  ctx.fill()
  ctx.strokeStyle = ink
  ctx.lineWidth = 5
  ctx.stroke()
}

function ellipse(ctx: Canvas, x: number, y: number, rx: number, ry: number, fill: string) {
  ctx.beginPath()
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
  ctx.fillStyle = fill
  ctx.fill()
  ctx.strokeStyle = ink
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
  ctx.fillStyle = night ? '#D8D8D8' : pale
  ctx.fillRect(0, 760, 1920, 320)
  box(ctx, 1190, 115, 480, 390, night ? ink : white)
  box(ctx, 1428, 118, 9, 384, gray, 0)
  if (night) ellipse(ctx, 1310, 241, 55, 55, white)
}

const backgrounds: Record<Background, Painter> = {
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

export const assets = { backgrounds, props }
