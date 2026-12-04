import { useEffect, useRef, useState } from 'react'
import { assets } from '../../renderer/assets'
import { timeline } from '../../renderer/clock'
import { drawScene } from '../../renderer/draw'
import { hasNotoSansJP } from '../../renderer/fonts'
import type { Demo } from '../../renderer/types'
import fixture from '../../fixtures/demo_m1.json'
import { Button } from './components/ui/button'

const demo = fixture as Demo
const clock = timeline(demo.scenes)

export function Preview() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [frame, setFrame] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [font, setFont] = useState<boolean>()
  const startFrame = useRef(0)

  useEffect(() => {
    let active = true
    hasNotoSansJP().then(available => { if (active) setFont(available) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (font === undefined) return
    const ctx = canvas.current?.getContext('2d')
    const current = clock.locate(frame)
    if (ctx) drawScene(ctx, current.scene, current.frame, demo.fps, assets)
  }, [frame, font])

  useEffect(() => {
    if (!playing) return
    let animation: number
    const started = performance.now()
    const tick = (now: number) => {
      const next = Math.min(clock.total - 1, startFrame.current + Math.floor((now - started) * demo.fps / 1000))
      setFrame(next)
      if (next === clock.total - 1) setPlaying(false)
      else animation = requestAnimationFrame(tick)
    }
    animation = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(animation)
  }, [playing])

  const seek = (next: number) => {
    setPlaying(false)
    setFrame(Math.max(0, Math.min(clock.total - 1, next)))
  }

  const toggle = () => {
    if (font === undefined) return
    startFrame.current = frame === clock.total - 1 ? 0 : frame
    setPlaying(!playing)
  }

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-6"
      tabIndex={0} aria-label="Trình xem video" onKeyDown={event => {
        if (event.target !== event.currentTarget) return
        if (event.key === ' ') {
          event.preventDefault()
          toggle()
        }
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault()
          seek(frame + (event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? demo.fps : 1))
        }
      }}>
      <h2 className="font-semibold" lang="ja">ココロの研究室</h2>
      <canvas ref={canvas} width={960} height={540} className="block h-auto w-full rounded-lg bg-muted"
        aria-label="Video minh họa tiếng Nhật" />
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={toggle} disabled={font === undefined}>{playing ? 'Tạm dừng' : 'Phát'}</Button>
        <Button variant="outline" onClick={() => seek(frame - 1)} disabled={frame === 0}>Lùi 1 khung</Button>
        <Button variant="outline" onClick={() => seek(frame + 1)} disabled={frame === clock.total - 1}>Tiến 1 khung</Button>
        <output className="text-sm tabular-nums">Khung {frame + 1} / {clock.total} · {(frame / demo.fps).toFixed(2)} s</output>
      </div>
      <label className="block space-y-2 text-sm">
        <span>Vị trí trên timeline</span>
        <input type="range" className="block w-full" min={0} max={clock.total - 1} value={frame}
          onChange={event => seek(event.currentTarget.valueAsNumber)} />
      </label>
      <p className="text-sm text-muted-foreground">Khi chọn trình xem, dùng Space để phát hoặc dừng, ← / → để tua từng khung, Shift + ← / → để tua một giây.</p>
      {font === false && <p role="status" className="text-sm text-muted-foreground">Không tìm thấy Noto Sans JP. Đang dùng font tiếng Nhật của hệ thống.</p>}
    </section>
  )
}
