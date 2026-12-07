// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { Preview } from './Preview'
import type { Project } from './studioTypes'
import { drawScene } from '../../renderer/draw'

vi.mock('../../renderer/draw', () => ({ drawScene: vi.fn() }))
vi.mock('../../renderer/fonts', () => ({ hasNotoSansJP: async () => false }))

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('seeks by frame and jumps across scene boundaries', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const context = {} as CanvasRenderingContext2D
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context)
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  try {
    await act(async () => root.render(<Preview />))
    expect(host.querySelector('[role=status]')?.textContent).toContain('Noto Sans JP')
    const player = host.querySelector('section')!
    for (let second = 0; second < 6; second++) {
      await act(async () => {
        player.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true }))
      })
    }
    expect(drawScene).toHaveBeenLastCalledWith(context, expect.objectContaining({ scene_id: 's002' }), 0, 30, expect.anything())
    await act(async () => {
      player.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    })
    expect(drawScene).toHaveBeenLastCalledWith(context, expect.objectContaining({ scene_id: 's001' }), 179, 30, expect.anything())
    expect(host.querySelector('output')?.textContent).toContain('180 / 900')
  } finally {
    await act(async () => root.unmount())
    host.remove()
  }
})

it('does not crash with negative frame when rAF timestamp precedes performance.now()', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const context = {} as CanvasRenderingContext2D
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context)
  vi.spyOn(performance, 'now').mockReturnValue(100)

  let pendingTick: FrameRequestCallback | null = null
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    pendingTick = cb
    return 1
  })
  vi.stubGlobal('cancelAnimationFrame', () => {
    pendingTick = null
  })

  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  try {
    await act(async () => root.render(<Preview />))
    const playBtn = Array.from(host.querySelectorAll('button')).find(b => b.textContent?.includes('Phát'))!
    await act(async () => {
      playBtn.click()
    })
    expect(pendingTick).not.toBeNull()
    await act(async () => {
      pendingTick!(95)
    })
    expect(host.querySelector('output')?.textContent).toContain('Khung 1 / 900')
    expect(drawScene).toHaveBeenLastCalledWith(context, expect.objectContaining({ scene_id: 's001' }), 0, 30, expect.anything())
  } finally {
    await act(async () => root.unmount())
    host.remove()
  }
})

it('keeps v2 scene visible at frame 0 when paused on a transition boundary', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const v2Project: Project = {
    id: 'proj_v2_test',
    revision: 1,
    title: 'V2 Transition Test',
    topic: 'Test',
    channel_name: 'Test Studio',
    style_preset: 'psychology_office',
    story_style: 'balanced',
    visual_mode: 'hybrid',
    renderer_mode: 'v2_template',
    style_bible: '',
    aspect: '16:9',
    target_seconds: 12,
    source_notes: '',
    reading_dict: {},
    palette: { background: '#FFFFFF', ink: '#111111', accent: '#F5C518', muted: '#9A9A9A' },
    speakers: [],
    burn_subtitles: true,
    bgm_asset_id: null,
    bgm_volume: 0.14,
    outline: null,
    script: null,
    review: null,
    seo: null,
    storyboard: {
      schema_version: 1,
      fps: 30,
      renderer_mode: 'v2_template',
      aspect: '16:9',
      scenes: [
        {
          scene_id: 's001',
          duration_frames: 60,
          background_id: 'office',
          narration_ja: '最初のシーン',
          text: [],
          props: [],
          subtitle_lines: [],
          characters: [],
          events: [],
          camera: { preset: 'static', strength: 0 },
          template: 'hook_impact',
          transition: 'cut',
        },
        {
          scene_id: 's002',
          duration_frames: 60,
          background_id: 'whiteboard',
          narration_ja: '二番目のシーン',
          text: [],
          props: [],
          subtitle_lines: [],
          characters: [],
          events: [],
          camera: { preset: 'static', strength: 0 },
          template: 'illustrated_story',
          transition: 'circleopen',
          transition_ms: 420,
        },
      ],
    },
    created_at: '2026-12-07T00:00:00Z',
    updated_at: '2026-12-07T00:00:00Z',
  }

  try {
    await act(async () => root.render(<Preview project={v2Project} assetList={[]} />))
    const s002Btn = Array.from(host.querySelectorAll('button')).find(b => b.textContent?.includes('s002'))!
    await act(async () => {
      s002Btn.click()
    })
    const incoming = host.querySelector('[data-preview-incoming="true"]') as HTMLElement | null
    expect(incoming).not.toBeNull()
    expect(incoming!.style.opacity).not.toBe('0')
    expect(incoming!.style.clipPath).not.toContain('circle(0%')
    expect(host.textContent).toContain('二番目のシーン')
  } finally {
    await act(async () => root.unmount())
    host.remove()
  }
})
