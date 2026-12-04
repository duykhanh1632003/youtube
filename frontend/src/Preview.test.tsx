// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { Preview } from './Preview'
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
