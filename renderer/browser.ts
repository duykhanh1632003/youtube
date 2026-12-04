import { assets } from './assets'
import { timeline } from './clock'
import { drawScene, drawThumbnail } from './draw'
import { hasNotoSansJP } from './fonts'
import type { Demo, RenderRuntime, ThumbnailSpec } from './types'

declare global {
  interface Window {
    fixture: Demo
    assetUrls?: Record<string, string>
    thumbSpec?: ThumbnailSpec
    drawFrame: (frame: number) => void
    drawThumb: () => void
    notoSansJP: boolean
  }
}

async function preloadImages(urls: Record<string, string> | undefined): Promise<Record<string, HTMLImageElement>> {
  const loaded: Record<string, HTMLImageElement> = {}
  if (!urls) return loaded
  await Promise.all(
    Object.entries(urls).map(async ([id, url]) => {
      try {
        const img = new Image()
        img.src = url
        await img.decode()
        loaded[id] = img
      } catch {
        // Ignore single broken asset and allow fallback rendering
      }
    }),
  )
  return loaded
}

const canvas = document.querySelector('canvas')!
const ctx = canvas.getContext('2d', { willReadFrequently: true })!
window.notoSansJP = await hasNotoSansJP()
const images = await preloadImages(window.assetUrls)

if (window.thumbSpec) {
  window.drawThumb = () => {
    drawThumbnail(ctx, window.thumbSpec!, images)
  }
} else {
  const clock = timeline(window.fixture.scenes)
  const useExtendedRuntime = Boolean(
    Object.keys(images).length > 0
    || window.fixture.aspect === '9:16'
    || window.fixture.channel_name
    || window.fixture.palette
    || window.fixture.scenes.some(s =>
      s.title_ja || s.chart_data || (s.subtitle_lines && s.subtitle_lines.length > 0) || (s.audio_envelope && s.audio_envelope.length > 0),
    ),
  )

  window.drawFrame = frame => {
    const current = clock.locate(frame)
    if (!useExtendedRuntime) {
      drawScene(ctx, current.scene, current.frame, window.fixture.fps, assets)
      return
    }
    const runtime: RenderRuntime = {
      images,
      aspect: window.fixture.aspect ?? '16:9',
      palette: window.fixture.palette ?? undefined,
      channelName: window.fixture.channel_name ?? null,
      burnSubtitles: window.fixture.burn_subtitles ?? true,
    }
    drawScene(ctx, current.scene, current.frame, window.fixture.fps, assets, runtime)
  }
}
