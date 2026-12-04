import { assets } from './assets'
import { timeline } from './clock'
import { drawScene } from './draw'
import { hasNotoSansJP } from './fonts'
import type { Demo } from './types'

declare global {
  interface Window {
    fixture: Demo
    drawFrame: (frame: number) => void
    notoSansJP: boolean
  }
}

const canvas = document.querySelector('canvas')!
const ctx = canvas.getContext('2d', { willReadFrequently: true })!
const clock = timeline(window.fixture.scenes)
window.notoSansJP = await hasNotoSansJP()
window.drawFrame = frame => {
  const current = clock.locate(frame)
  drawScene(ctx, current.scene, current.frame, window.fixture.fps, assets)
}
