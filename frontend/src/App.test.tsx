// @vitest-environment jsdom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { App } from './App'

let container: HTMLElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('matchMedia', () => ({
    matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }))
  localStorage.clear()
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  document.documentElement.classList.remove('dark')
  vi.unstubAllGlobals()
})

test('hiển thị khung dự án và khóa các bước sau Chủ đề', async () => {
  window.history.replaceState(null, '', '#projects')
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Backend unavailable')))
  await act(async () => root.render(<App />))

  expect(container.querySelector('h1')?.textContent).toBe('Dự án')
  expect(container.querySelectorAll('ol li')).toHaveLength(7)
  expect(container.querySelector('[aria-current="step"]')?.textContent).toContain('Chủ đề')
  expect(container.querySelectorAll('ol li:not([aria-current])')).toHaveLength(6)
})

test('trang hệ thống báo offline và hướng dẫn khi thiếu FFmpeg', async () => {
  window.history.replaceState(null, '', '#health')
  localStorage.setItem('studio-theme', 'dark')
  const fetchHealth = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      status: 'ok', ai_mode: 'OFFLINE', ffmpeg: null, ffprobe: null,
      voicevox: null, ffmpeg_install: 'brew install ffmpeg',
    }),
  })
  vi.stubGlobal('fetch', fetchHealth)
  await act(async () => root.render(<App />))

  expect(fetchHealth).toHaveBeenCalledWith('/health', expect.any(Object))
  expect(container.textContent).toContain('OFFLINE')
  expect(container.textContent).toContain('brew install ffmpeg')
  expect(document.documentElement.classList.contains('dark')).toBe(true)
})
