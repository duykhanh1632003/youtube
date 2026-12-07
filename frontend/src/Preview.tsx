import { useEffect, useMemo, useRef, useState } from 'react'
import { assets } from '../../renderer/assets'
import { timeline } from '../../renderer/clock'
import { drawScene } from '../../renderer/draw'
import { hasNotoSansJP } from '../../renderer/fonts'
import { renderSceneV2Html } from '../../renderer/v2/stage'
import type { Demo } from '../../renderer/types'
import fixture from '../../fixtures/demo_m1.json'
import type { AssetItem, Project } from './studioTypes'
import { ThreeStageCanvas } from './components/ThreeStageCanvas'
import { Button } from './components/ui/button'

const defaultDemo = fixture as Demo

interface PreviewProps {
  project?: Project
  assetList?: AssetItem[]
}

export function Preview({ project, assetList = [] }: PreviewProps = {}) {
  const demo: Demo = project?.storyboard ?? defaultDemo
  const isCustomProject = Boolean(project?.storyboard)
  const isV2 = isCustomProject && (demo.renderer_mode === 'v2_template' || project?.renderer_mode === 'v2_template')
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

  const assetUrlMap = useMemo(() => {
    const map: Record<string, string> = {}
    for (const a of assetList) {
      map[a.id] = `/api/assets/${a.id}/file`
    }
    return map
  }, [assetList])

  useEffect(() => {
    if (!isCustomProject || isV2 || assetList.length === 0) return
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
  }, [isCustomProject, isV2, assetList])

  useEffect(() => {
    if (isV2 || font === undefined) return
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
  }, [frame, font, clock, demo, isCustomProject, isV2, images, project])

  useEffect(() => {
    if (!playing || !isCustomProject || !project || muteAudio) {
      if (audioRef.current) audioRef.current.pause()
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
      void audio.play().catch(() => { /* ignore if scene has no wav */ })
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

  const safeFrame = Math.min(frame, Math.max(0, clock.total - 1))
  const currentLoc = clock.locate(safeFrame)
  const sceneIdx = demo.scenes.findIndex(s => s.scene_id === currentLoc.scene.scene_id)
  const aspect = demo.aspect ?? project?.aspect ?? '16:9'
  const isVertical = isCustomProject && aspect === '9:16'

  const v2Runtime = useMemo(() => ({
    assetUrls: assetUrlMap,
    aspect,
    palette: demo.palette ?? project?.palette ?? { background: '#FFFFFF', ink: '#111111', accent: '#F5C518', muted: '#9A9A9A' },
    channelName: demo.channel_name ?? project?.channel_name ?? '',
    burnSubtitles: demo.burn_subtitles ?? project?.burn_subtitles ?? true,
    showProgressBar: demo.show_progress_bar ?? true,
    sceneIndex: Math.max(0, sceneIdx),
    totalScenes: demo.scenes.length,
  }), [assetUrlMap, aspect, demo, project, sceneIdx])

  const v2Html = useMemo(() => {
    if (!isV2) return ''
    return renderSceneV2Html(currentLoc.scene, currentLoc.frame, demo.fps, v2Runtime)
  }, [isV2, currentLoc.scene, currentLoc.frame, demo.fps, v2Runtime])

  const previewScale = isVertical ? 0.36 : 0.48
  const stageW = isVertical ? 1080 : 1920
  const stageH = isVertical ? 1920 : 1080

  // Live Preview Transition Simulation between scenes
  const trType = currentLoc.scene.transition ?? 'cut'
  const trFrames = Math.max(1, Math.round(((currentLoc.scene.transition_ms ?? 350) / 1000) * demo.fps))
  let trStyle: React.CSSProperties = {}
  let trFlashBg: string | null = null
  let trFlashOpacity = 0
  if (sceneIdx > 0 && trType !== 'cut' && currentLoc.frame < trFrames) {
    const tp = Math.max(0, Math.min(1, currentLoc.frame / trFrames))
    if (trType === 'fade' || trType === 'dissolve') {
      trStyle = { opacity: tp }
    } else if (trType === 'fadeblack' || trType === 'fadewhite') {
      trStyle = { opacity: tp }
      trFlashBg = trType === 'fadewhite' ? '#ffffff' : '#000000'
      trFlashOpacity = Math.max(0, 1 - tp)
    } else if (trType === 'smoothleft' || trType === 'slideleft') {
      trStyle = { transform: `translateX(${((1 - tp) * 100).toFixed(1)}%)` }
    } else if (trType === 'smoothright' || trType === 'slideright') {
      trStyle = { transform: `translateX(${((tp - 1) * 100).toFixed(1)}%)` }
    } else if (trType === 'smoothup' || trType === 'wipeup') {
      trStyle = { clipPath: `inset(${((1 - tp) * 100).toFixed(1)}% 0 0 0)` }
    } else if (trType === 'smoothdown' || trType === 'wipedown') {
      trStyle = { clipPath: `inset(0 0 ${((1 - tp) * 100).toFixed(1)}% 0)` }
    } else if (trType === 'zoomin') {
      trStyle = { transform: `scale(${(0.84 + 0.16 * tp).toFixed(3)})`, opacity: tp }
    } else if (trType === 'circleopen' || trType === 'circlecrop' || trType === 'radial') {
      trStyle = { clipPath: `circle(${Math.round(tp * 75)}% at 50% 50%)` }
    } else {
      trStyle = { clipPath: `inset(0 ${((1 - tp) * 100).toFixed(1)}% 0 0)` }
    }
  }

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
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span>Engine: <strong>{isV2 ? 'v2 Template' : 'v1 Canvas'}</strong></span>
            <span>Cảnh: <strong>{currentLoc.scene.scene_id}</strong> ({trType})</span>
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={muteAudio} onChange={e => setMuteAudio(e.target.checked)} />
              Tắt tiếng preview
            </label>
          </div>
        )}
      </div>

      {isV2 ? (
        <div
          className="relative mx-auto overflow-hidden rounded-xl border border-border bg-black"
          style={{ width: `${Math.round(stageW * previewScale)}px`, height: `${Math.round(stageH * previewScale)}px` }}
        >
          {trFlashBg && (
            <div style={{ position: 'absolute', inset: 0, background: trFlashBg, opacity: trFlashOpacity, zIndex: 20, pointerEvents: 'none' }} />
          )}
          <div
            style={{
              width: `${stageW}px`,
              height: `${stageH}px`,
              transform: `scale(${previewScale})${trStyle.transform ? ` ${trStyle.transform}` : ''}`,
              transformOrigin: 'top left',
              position: 'relative',
              opacity: trStyle.opacity,
              clipPath: trStyle.clipPath,
            }}
          >
            <ThreeStageCanvas
              scene={currentLoc.scene}
              frame={currentLoc.frame}
              fps={demo.fps}
              width={stageW}
              height={stageH}
              runtime={v2Runtime}
              style={{ zIndex: 1 }}
            />
            <div style={{ position: 'relative', zIndex: 2 }} dangerouslySetInnerHTML={{ __html: v2Html }} />
          </div>
        </div>
      ) : (
        <canvas
          ref={canvas}
          width={isVertical ? 405 : 960}
          height={isVertical ? 720 : 540}
          className={`mx-auto block rounded-lg bg-muted ${isVertical ? 'max-h-[34rem] w-auto' : 'h-auto w-full'}`}
          aria-label="Video minh họa tiếng Nhật"
        />
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={toggle} disabled={font === undefined}>{playing ? 'Tạm dừng' : 'Phát'}</Button>
        <Button variant="outline" onClick={() => seek(frame - 1)} disabled={frame === 0}>Lùi 1 khung</Button>
        <Button variant="outline" onClick={() => seek(frame + 1)} disabled={frame >= clock.total - 1}>Tiến 1 khung</Button>
        <output className="text-sm tabular-nums">Khung {frame + 1} / {clock.total} · {(frame / demo.fps).toFixed(2)} s</output>
      </div>

      {isCustomProject && (
        <div className="space-y-2 rounded-xl border border-border bg-background/60 p-3 text-xs">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            <span>Multi-Track Timeline Studio (4 Tracks)</span>
            <span>{(clock.total / demo.fps).toFixed(1)}s · {demo.scenes.length} cảnh</span>
          </div>

          {/* Track 1: Visual / 3D / Video Blocks */}
          <div className="flex h-9 w-full gap-0.5 overflow-hidden rounded-lg border border-border bg-muted/40 p-0.5">
            {clock.spans.map(sp => {
              const pct = Math.max(4, (sp.scene.duration_frames / Math.max(1, clock.total)) * 100)
              const tpl = sp.scene.template ?? 'legacy'
              const is3d = tpl.startsWith('three_') || (tpl === 'custom_code_scene' && sp.scene.custom_code_mode === 'three')
              const hasVid = Boolean(sp.scene.video_asset_id)
              const active = currentLoc.scene.scene_id === sp.scene.scene_id
              return (
                <button
                  key={sp.scene.scene_id}
                  type="button"
                  title={`${sp.scene.scene_id} · ${tpl}`}
                  onClick={() => seek(sp.start)}
                  style={{ width: `${pct}%` }}
                  className={`flex items-center justify-between overflow-hidden rounded px-1.5 text-[10px] font-semibold transition ${
                    active
                      ? 'bg-primary text-primary-foreground'
                      : is3d
                        ? 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-300'
                        : hasVid
                          ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                          : 'bg-card text-foreground hover:bg-muted'
                  }`}
                >
                  <span className="truncate">{sp.scene.scene_id}</span>
                  <span className="ml-1 shrink-0 opacity-75">{is3d ? '3D' : hasVid ? 'VID' : '2D'}</span>
                </button>
              )
            })}
          </div>

          {/* Track 2: Voice Waveform Envelope */}
          <div className="flex h-7 w-full items-end gap-px overflow-hidden rounded border border-border bg-muted/20 px-1 py-0.5" title="Voice Waveform Track">
            {clock.spans.map(sp => {
              const env = sp.scene.audio_envelope ?? []
              const bars = 12
              const step = Math.max(1, Math.floor(env.length / bars))
              const pct = Math.max(4, (sp.scene.duration_frames / Math.max(1, clock.total)) * 100)
              return (
                <div key={`wav-${sp.scene.scene_id}`} style={{ width: `${pct}%` }} className="flex h-full items-end justify-between gap-px px-0.5">
                  {Array.from({ length: bars }, (_, i) => {
                    const amp = env.length > 0 ? (env[Math.min(env.length - 1, i * step)] ?? 0.15) : 0.08
                    return <span key={i} style={{ height: `${Math.max(12, Math.round(amp * 100))}%` }} className="flex-1 rounded-t bg-emerald-500/70" />
                  })}
                </div>
              )
            })}
          </div>

          {/* Track 3 & 4: Kinetic Subtitles + SFX Markers */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span className="truncate">
              <strong>Telop đang hiện:</strong> <span lang="ja">{currentLoc.scene.narration_ja.slice(0, 60)}</span>
            </span>
            <span className="shrink-0">
              <strong>SFX:</strong> {currentLoc.scene.sfx_preset ?? 'none'} · <strong>BGM:</strong> {demo.bgm_asset_id ? 'Bật' : 'Tắt'}
            </span>
          </div>
        </div>
      )}

      <label className="block space-y-2 text-sm">
        <span>Vị trí trên timeline</span>
        <input
          type="range"
          className="block w-full"
          min={0}
          max={Math.max(0, clock.total - 1)}
          value={safeFrame}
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
