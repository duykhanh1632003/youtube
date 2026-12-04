import { useEffect, useMemo, useRef, useState } from 'react'
import { assets } from '../../renderer/assets'
import { timeline } from '../../renderer/clock'
import { drawScene } from '../../renderer/draw'
import { hasNotoSansJP } from '../../renderer/fonts'
import type { Demo } from '../../renderer/types'
import fixture from '../../fixtures/demo_m1.json'
import type { AssetItem, Project } from './studioTypes'
import { Button } from './components/ui/button'

const defaultDemo = fixture as Demo

interface PreviewProps {
  project?: Project
  assetList?: AssetItem[]
}

export function Preview({ project, assetList = [] }: PreviewProps = {}) {
  const demo: Demo = project?.storyboard ?? defaultDemo
  const isCustomProject = Boolean(project?.storyboard)
  const clock = useMemo(() => timeline(demo.scenes), [demo])

  const canvas = useRef<HTMLCanvasElement>(null)
  const [frame, setFrame] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [font, setFont] = useState<boolean>()
  const [images, setImages] = useState<Record<string, HTMLImageElement>>({})
  const [muteAudio, setMuteAudio] = useState(false)
  const startFrame = useRef(0)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const lastAudioSceneRef = useRef<string | null>(null)

  useEffect(() => {
    setFrame(0)
    setPlaying(false)
  }, [project?.id, project?.revision])

  useEffect(() => {
    let active = true
    hasNotoSansJP().then(available => { if (active) setFont(available) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!isCustomProject || assetList.length === 0) return
    let active = true
    const imgs = assetList.filter(a => a.kind === 'background' || a.kind === 'tachie')
    Promise.all(
      imgs.map(
        a =>
          new Promise<[string, HTMLImageElement] | null>(resolve => {
            const img = new Image()
            img.onload = () => resolve([a.id, img])
            img.onerror = () => resolve(null)
            img.src = `/api/assets/${a.id}/file`
          }),
      ),
    ).then(entries => {
      if (!active) return
      const next: Record<string, HTMLImageElement> = {}
      for (const e of entries) if (e) next[e[0]] = e[1]
      setImages(next)
    })
    return () => { active = false }
  }, [isCustomProject, assetList])

  useEffect(() => {
    if (font === undefined) return
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    const safeFrame = Math.min(frame, Math.max(0, clock.total - 1))
    const current = clock.locate(safeFrame)

    if (!isCustomProject) {
      drawScene(ctx, current.scene, current.frame, demo.fps, assets)
      return
    }

    drawScene(ctx, current.scene, current.frame, demo.fps, assets, {
      images,
      aspect: demo.aspect ?? project?.aspect ?? '16:9',
      palette: demo.palette ?? project?.palette,
      channelName: demo.channel_name ?? project?.channel_name,
      burnSubtitles: demo.burn_subtitles ?? project?.burn_subtitles ?? true,
    })
  }, [frame, font, clock, demo, isCustomProject, images, project])

  // Sync scene audio when playing custom project
  useEffect(() => {
    if (!playing || !isCustomProject || !project || muteAudio) {
      if (audioRef.current) {
        audioRef.current.pause()
      }
      lastAudioSceneRef.current = null
      return
    }
    const safeFrame = Math.min(frame, Math.max(0, clock.total - 1))
    const current = clock.locate(safeFrame)
    if (lastAudioSceneRef.current !== current.scene.scene_id) {
      lastAudioSceneRef.current = current.scene.scene_id
      if (audioRef.current) audioRef.current.pause()
      const audio = new Audio(`/api/projects/${project.id}/scenes/${current.scene.scene_id}/audio?rev=${project.revision}`)
      audio.currentTime = current.frame / demo.fps
      audioRef.current = audio
      void audio.play().catch(() => { /* ignore if scene has no generated wav yet */ })
    }
  }, [playing, frame, isCustomProject, project, muteAudio, clock, demo.fps])

  useEffect(() => {
    return () => {
      if (audioRef.current) audioRef.current.pause()
    }
  }, [])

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
  }, [playing, clock.total, demo.fps])

  const seek = (next: number) => {
    setPlaying(false)
    lastAudioSceneRef.current = null
    setFrame(Math.max(0, Math.min(clock.total - 1, next)))
  }

  const toggle = () => {
    if (font === undefined) return
    startFrame.current = frame >= clock.total - 1 ? 0 : frame
    lastAudioSceneRef.current = null
    setPlaying(!playing)
  }

  const isVertical = isCustomProject && (demo.aspect ?? project?.aspect) === '9:16'
  const currentLoc = clock.locate(Math.min(frame, Math.max(0, clock.total - 1)))

  return (
    <section
      className="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-6"
      tabIndex={0}
      aria-label="Trình xem video"
      onKeyDown={event => {
        if (event.target !== event.currentTarget) return
        if (event.key === ' ') {
          event.preventDefault()
          toggle()
        }
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault()
          seek(frame + (event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? demo.fps : 1))
        }
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold" lang="ja">{project?.channel_name || 'ココロの研究室'}</h2>
        {isCustomProject && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>Cảnh: <strong>{currentLoc.scene.scene_id}</strong></span>
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={muteAudio} onChange={e => setMuteAudio(e.target.checked)} />
              Tắt tiếng preview
            </label>
          </div>
        )}
      </div>

      <canvas
        ref={canvas}
        width={isVertical ? 405 : 960}
        height={isVertical ? 720 : 540}
        className={`mx-auto block rounded-lg bg-muted ${isVertical ? 'max-h-[34rem] w-auto' : 'h-auto w-full'}`}
        aria-label="Video minh họa tiếng Nhật"
      />

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={toggle} disabled={font === undefined}>{playing ? 'Tạm dừng' : 'Phát'}</Button>
        <Button variant="outline" onClick={() => seek(frame - 1)} disabled={frame === 0}>Lùi 1 khung</Button>
        <Button variant="outline" onClick={() => seek(frame + 1)} disabled={frame >= clock.total - 1}>Tiến 1 khung</Button>
        <output className="text-sm tabular-nums">Khung {frame + 1} / {clock.total} · {(frame / demo.fps).toFixed(2)} s</output>
      </div>

      {isCustomProject && (
        <div className="flex flex-wrap gap-1.5">
          {clock.spans.map(sp => (
            <button
              key={sp.scene.scene_id}
              type="button"
              onClick={() => seek(sp.start)}
              className={`rounded border px-2 py-0.5 text-xs ${currentLoc.scene.scene_id === sp.scene.scene_id ? 'border-primary bg-primary/10 font-semibold text-primary' : 'border-border text-muted-foreground hover:bg-muted'}`}
            >
              {sp.scene.scene_id}
            </button>
          ))}
        </div>
      )}

      <label className="block space-y-2 text-sm">
        <span>Vị trí trên timeline</span>
        <input
          type="range"
          className="block w-full"
          min={0}
          max={Math.max(0, clock.total - 1)}
          value={Math.min(frame, Math.max(0, clock.total - 1))}
          onChange={event => seek(event.currentTarget.valueAsNumber)}
        />
      </label>

      <p className="text-sm text-muted-foreground">
        Khi chọn trình xem, dùng Space để phát hoặc dừng, ← / → để tua từng khung, Shift + ← / → để tua một giây.
      </p>
      {font === false && (
        <p role="status" className="text-sm text-muted-foreground">
          Không tìm thấy Noto Sans JP. Đang dùng font tiếng Nhật của hệ thống.
        </p>
      )}
    </section>
  )
}
