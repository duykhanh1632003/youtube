import { ArrowDown, ArrowUp, Check, ClipboardCopy, Plus, Save, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { assets as catalog } from '../../../renderer/assets'
import { drawScene } from '../../../renderer/draw'
import type { Background, Character, Demo, Emotion, Motion, Prop, Scene } from '../../../renderer/types'
import { api } from '../api'
import type { AssetItem, Project } from '../studioTypes'
import { Button } from './ui/button'

const BACKGROUNDS: Background[] = ['bedroom_night', 'office', 'whiteboard', 'meeting', 'train', 'izakaya']
const MOTIONS: Motion[] = ['idle', 'walk', 'wave', 'point', 'talk', 'think', 'lie', 'sit', 'surprise', 'look_up', 'blink']
const EMOTIONS: Emotion[] = ['neutral', 'happy', 'worried', 'angry', 'surprised', 'thinking', 'serious']
const PROPS: Prop[] = ['bed', 'alarm_clock', 'thought_bubble', 'laptop', 'phone', 'documents', 'coffee', 'brain', 'bulb', 'question', 'arrow', 'chart', 'experiment']

interface Props {
  project: Project
  assets: AssetItem[]
  onProjectUpdate: (project: Project) => void
  onAssetsReload: () => void
}

function SceneThumb({ scene, demo, imageMap }: { scene: Scene; demo: Demo; imageMap: Record<string, HTMLImageElement> }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    drawScene(ctx, scene, Math.floor(scene.duration_frames / 2), demo.fps, catalog, {
      images: imageMap,
      aspect: demo.aspect ?? '16:9',
      palette: demo.palette ?? undefined,
      channelName: demo.channel_name ?? null,
      burnSubtitles: demo.burn_subtitles ?? true,
    })
  }, [scene, demo, imageMap])
  return <canvas ref={ref} width={320} height={180} className="w-full rounded-lg border border-border bg-muted" />
}

export function StoryboardEditor({ project, assets, onProjectUpdate, onAssetsReload }: Props) {
  const [storyboard, setStoryboard] = useState<Demo>(
    project.storyboard ?? {
      schema_version: 1,
      fps: 30,
      aspect: project.aspect,
      channel_name: project.channel_name,
      palette: project.palette,
      burn_subtitles: project.burn_subtitles,
      scenes: [
        {
          scene_id: 's001',
          duration_frames: 150,
          title_ja: '1. シーン',
          narration_ja: 'サンプルテキストです。',
          narration_vi: 'Cảnh mẫu.',
          background_id: 'office',
          background_dim: 0.1,
          visual_style: project.visual_mode,
          telop_style: 'tv_jp',
          characters: [
            { id: 'main', rig_id: 'stickman_v1', x: 0.3, y: 0.66, scale: 0.95, motion: 'talk', accessory: 'hair', travel: 0, emotion: 'neutral', facing: 'right' },
          ],
          props: [],
          events: [],
          camera: { preset: 'slow_zoom', strength: 0.06 },
          text: [],
          pause_after_ms: 400,
        },
      ],
    },
  )
  const [selectedIdx, setSelectedIdx] = useState(0)
  const [saving, setSaving] = useState(false)
  const [copiedPrompt, setCopiedPrompt] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [imageMap, setImageMap] = useState<Record<string, HTMLImageElement>>({})

  useEffect(() => {
    if (project.storyboard) setStoryboard(project.storyboard)
  }, [project.storyboard])

  useEffect(() => {
    let active = true
    const imgs = assets.filter(a => a.kind === 'background' || a.kind === 'tachie')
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
      setImageMap(next)
    })
    return () => { active = false }
  }, [assets])

  const scenes = storyboard.scenes
  const activeScene = scenes[Math.min(selectedIdx, Math.max(0, scenes.length - 1))]

  const updateActive = (patch: Partial<Scene>) => {
    setStoryboard(prev => ({
      ...prev,
      scenes: prev.scenes.map((s, idx) => (idx === selectedIdx ? { ...s, ...patch } : s)),
    }))
  }

  const moveScene = (dir: -1 | 1) => {
    const target = selectedIdx + dir
    if (target < 0 || target >= scenes.length) return
    const next = [...scenes]
    ;[next[selectedIdx], next[target]] = [next[target], next[selectedIdx]]
    setStoryboard(prev => ({ ...prev, scenes: next }))
    setSelectedIdx(target)
  }

  const addScene = () => {
    const num = scenes.length + 1
    const nextScene: Scene = {
      scene_id: `s${String(num).padStart(3, '0')}`,
      duration_frames: 150,
      title_ja: `${num}. シーン`,
      narration_ja: '新しいシーンの説明です。',
      narration_vi: 'Mô tả cảnh mới.',
      background_id: 'whiteboard',
      background_dim: 0.1,
      visual_style: project.visual_mode,
      telop_style: 'tv_jp',
      characters: [{ id: 'main', rig_id: 'stickman_v1', x: 0.3, y: 0.66, scale: 0.95, motion: 'talk', accessory: 'hair', travel: 0, emotion: 'neutral', facing: 'right' }],
      props: [],
      events: [],
      camera: { preset: 'static', strength: 0 },
      text: [],
      pause_after_ms: 400,
    }
    setStoryboard(prev => ({ ...prev, scenes: [...prev.scenes, nextScene] }))
    setSelectedIdx(scenes.length)
  }

  const removeActive = () => {
    if (scenes.length <= 1) return
    setStoryboard(prev => ({ ...prev, scenes: prev.scenes.filter((_, i) => i !== selectedIdx) }))
    setSelectedIdx(Math.max(0, selectedIdx - 1))
  }

  const handleSave = async () => {
    setSaving(true)
    setErr(null)
    setMsg(null)
    try {
      const updated = await api.updateProject(project.id, { storyboard })
      onProjectUpdate(updated)
      setMsg('Đã lưu phân cảnh (Storyboard).')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi lưu phân cảnh')
    } finally {
      setSaving(false)
    }
  }

  const handleQuickUploadBg = async (file: File) => {
    setErr(null)
    try {
      const uploaded = await api.uploadAsset(file, { kind: 'background', name: `${activeScene.scene_id} BG` })
      onAssetsReload()
      updateActive({ background_asset_id: uploaded.id })
      setMsg(`Đã gán ảnh nền "${uploaded.name}" cho ${activeScene.scene_id}.`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi tải ảnh nền')
    }
  }

  const bgAssets = assets.filter(a => a.kind === 'background')
  const tachieAssets = assets.filter(a => a.kind === 'tachie')
  const sfxAssets = assets.filter(a => a.kind === 'sfx')

  const updateChar = (cIdx: number, patch: Partial<Character>) => {
    const nextChars = activeScene.characters.map((c, idx) => (idx === cIdx ? { ...c, ...patch } : c))
    updateActive({ characters: nextChars })
  }

  const addChar = () => {
    const id = activeScene.characters.some(c => c.id === 'sub') ? `char_${activeScene.characters.length + 1}` : 'sub'
    updateActive({
      characters: [
        ...activeScene.characters,
        { id, rig_id: 'stickman_v1', x: 0.72, y: 0.66, scale: 0.95, motion: 'idle', accessory: 'tie', travel: 0, emotion: 'neutral', facing: 'left' },
      ],
    })
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <strong>{scenes.length} cảnh</strong>
          <label className="flex items-center gap-2 text-xs">
            Tỷ lệ:
            <select
              value={storyboard.aspect ?? '16:9'}
              onChange={e => setStoryboard(prev => ({ ...prev, aspect: e.target.value as '16:9' | '9:16' }))}
              className="rounded border border-border bg-background px-2 py-1"
            >
              <option value="16:9">16:9 (YouTube ngang)</option>
              <option value="9:16">9:16 (YouTube Shorts)</option>
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-xs">
            <input
              type="checkbox"
              checked={storyboard.burn_subtitles ?? true}
              onChange={e => setStoryboard(prev => ({ ...prev, burn_subtitles: e.target.checked }))}
            />
            Chèn phụ đề Nhật lên video
          </label>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={addScene}><Plus size={14} /> Thêm cảnh</Button>
          <Button size="sm" disabled={saving} onClick={handleSave}><Save size={14} /> Lưu Storyboard</Button>
        </div>
      </div>

      {msg && <p className="text-sm text-emerald-600 dark:text-emerald-400">{msg}</p>}
      {err && <p className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-600 dark:text-red-400">{err}</p>}

      <div className="grid gap-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
        {/* Scene cards list */}
        <div className="max-h-[42rem] space-y-2.5 overflow-y-auto pr-1">
          {scenes.map((scene, idx) => (
            <button
              key={scene.scene_id}
              type="button"
              onClick={() => setSelectedIdx(idx)}
              className={`w-full space-y-2 rounded-xl border p-2.5 text-left transition ${idx === selectedIdx ? 'border-primary bg-primary/5' : 'border-border bg-card hover:bg-muted/40'}`}
            >
              <SceneThumb scene={scene} demo={storyboard} imageMap={imageMap} />
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono font-semibold">{scene.scene_id}</span>
                <span className="text-muted-foreground">{(scene.duration_frames / storyboard.fps).toFixed(1)}s</span>
              </div>
              <p className="line-clamp-2 text-xs text-muted-foreground" lang="ja">{scene.narration_ja}</p>
            </button>
          ))}
        </div>

        {/* Active scene inspector */}
        {activeScene && (
          <div className="space-y-4 rounded-2xl border border-border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <span className="rounded bg-primary/10 px-2 py-0.5 font-mono text-sm font-semibold text-primary">
                  {activeScene.scene_id}
                </span>
                <input
                  type="text"
                  value={activeScene.title_ja ?? ''}
                  onChange={e => updateActive({ title_ja: e.target.value || null })}
                  placeholder="Tiêu đề góc trên (JP)"
                  className="rounded border border-border bg-background px-2 py-1 text-sm"
                  lang="ja"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <Button size="sm" variant="outline" onClick={() => moveScene(-1)} disabled={selectedIdx === 0}><ArrowUp size={14} /></Button>
                <Button size="sm" variant="outline" onClick={() => moveScene(1)} disabled={selectedIdx === scenes.length - 1}><ArrowDown size={14} /></Button>
                <Button size="sm" variant="ghost" onClick={removeActive} disabled={scenes.length <= 1}><Trash2 size={14} /></Button>
              </div>
            </div>

            {/* Background + AI Image */}
            <div className="grid gap-3 md:grid-cols-2">
              <label className="block space-y-1 text-xs">
                <span className="font-medium">Nền vẽ sẵn (Procedural)</span>
                <select
                  value={activeScene.background_id}
                  onChange={e => updateActive({ background_id: e.target.value as Background })}
                  className="w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm"
                >
                  {BACKGROUNDS.map(b => <option key={b} value={b}>{b}</option>)}
                </select>
              </label>

              <div className="space-y-1 text-xs">
                <span className="font-medium">Ảnh nền AI / Upload (ưu tiên đè lên nền vẽ)</span>
                <div className="flex gap-2">
                  <select
                    value={activeScene.background_asset_id ?? ''}
                    onChange={e => updateActive({ background_asset_id: e.target.value || null })}
                    className="w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm"
                  >
                    <option value="">-- Dùng nền vẽ sẵn --</option>
                    {bgAssets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                  <label className="inline-flex cursor-pointer items-center rounded-lg border border-border px-2.5 py-1 text-xs hover:bg-muted">
                    Tải ảnh
                    <input type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void handleQuickUploadBg(f) }} />
                  </label>
                </div>
              </div>
            </div>

            {activeScene.image_prompt !== undefined && (
              <div className="flex items-center gap-2 rounded-lg bg-muted/40 p-2 text-xs">
                <span className="shrink-0 font-medium">Prompt ảnh nền:</span>
                <input
                  type="text"
                  value={activeScene.image_prompt ?? ''}
                  onChange={e => updateActive({ image_prompt: e.target.value })}
                  className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1"
                />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    await navigator.clipboard.writeText(activeScene.image_prompt ?? '')
                    setCopiedPrompt(true)
                    setTimeout(() => setCopiedPrompt(false), 1500)
                  }}
                >
                  {copiedPrompt ? <Check size={13} /> : <ClipboardCopy size={13} />}
                </Button>
              </div>
            )}

            {/* Camera, Telop, Dim, Duration */}
            <div className="grid gap-3 sm:grid-cols-4">
              <label className="space-y-1 text-xs">
                <span className="font-medium">Camera</span>
                <select
                  value={activeScene.camera.preset}
                  onChange={e => updateActive({ camera: { ...activeScene.camera, preset: e.target.value as 'static' | 'slow_zoom' | 'pan' } })}
                  className="w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm"
                >
                  <option value="static">Đứng yên</option>
                  <option value="slow_zoom">Zoom chậm</option>
                  <option value="pan">Lia ngang (Pan)</option>
                </select>
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-medium">Kiểu Telop Nhật</span>
                <select
                  value={activeScene.telop_style ?? 'tv_jp'}
                  onChange={e => updateActive({ telop_style: e.target.value as 'tv_jp' | 'classic' | 'minimal' })}
                  className="w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm"
                >
                  <option value="tv_jp">TV Nhật (Khung viền vàng)</option>
                  <option value="classic">Phụ đề nền tối</option>
                  <option value="minimal">Chữ viền nổi</option>
                </select>
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-medium">Làm tối nền ({Math.round((activeScene.background_dim ?? 0) * 100)}%)</span>
                <input
                  type="range" min={0} max={0.8} step={0.05}
                  value={activeScene.background_dim ?? 0}
                  onChange={e => updateActive({ background_dim: Number(e.target.value) })}
                  className="w-full"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-medium">Thời lượng (frames)</span>
                <input
                  type="number" min={30} max={18000}
                  value={activeScene.duration_frames}
                  onChange={e => updateActive({ duration_frames: Math.max(30, Number(e.target.value) || 150) })}
                  className="w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm"
                />
              </label>
            </div>

            {/* Characters (Hybrid Stickman + Tachie) */}
            <div className="space-y-2 border-t border-border pt-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Nhân vật (Stickman & Tachie)</span>
                <Button size="sm" variant="outline" onClick={addChar}><Plus size={13} /> Thêm nhân vật</Button>
              </div>
              {activeScene.characters.map((ch, cIdx) => (
                <div key={ch.id} className="grid gap-2 rounded-xl border border-border p-2.5 text-xs sm:grid-cols-4">
                  <div>
                    <span className="text-muted-foreground">Kiểu vẽ ({ch.id})</span>
                    <select
                      value={ch.rig_id}
                      onChange={e => updateChar(cIdx, { rig_id: e.target.value as 'stickman_v1' | 'tachie_v1' })}
                      className="mt-0.5 w-full rounded border border-border bg-background px-2 py-1"
                    >
                      <option value="stickman_v1">Stickman 2D</option>
                      <option value="tachie_v1">Tachie (立ち絵 PNG)</option>
                    </select>
                  </div>
                  {ch.rig_id === 'tachie_v1' ? (
                    <div>
                      <span className="text-muted-foreground">Ảnh Tachie</span>
                      <select
                        value={ch.sprite_asset_id ?? ''}
                        onChange={e => updateChar(cIdx, { sprite_asset_id: e.target.value || null })}
                        className="mt-0.5 w-full rounded border border-border bg-background px-2 py-1"
                      >
                        <option value="">-- Placeholder --</option>
                        {tachieAssets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                      </select>
                    </div>
                  ) : (
                    <div>
                      <span className="text-muted-foreground">Chuyển động</span>
                      <select
                        value={ch.motion}
                        onChange={e => updateChar(cIdx, { motion: e.target.value as Motion })}
                        className="mt-0.5 w-full rounded border border-border bg-background px-2 py-1"
                      >
                        {MOTIONS.map(m => <option key={m} value={m}>{m}</option>)}
                      </select>
                    </div>
                  )}
                  <div>
                    <span className="text-muted-foreground">Biểu cảm / Hướng</span>
                    <div className="mt-0.5 flex gap-1">
                      <select
                        value={ch.emotion ?? 'neutral'}
                        onChange={e => updateChar(cIdx, { emotion: e.target.value as Emotion })}
                        className="w-full rounded border border-border bg-background px-1.5 py-1"
                      >
                        {EMOTIONS.map(em => <option key={em} value={em}>{em}</option>)}
                      </select>
                      <select
                        value={ch.facing ?? 'right'}
                        onChange={e => updateChar(cIdx, { facing: e.target.value as 'right' | 'left' })}
                        className="rounded border border-border bg-background px-1.5 py-1"
                      >
                        <option value="right">→</option>
                        <option value="left">←</option>
                      </select>
                    </div>
                  </div>
                  <div className="flex items-end gap-1">
                    <label className="w-full">
                      <span className="text-muted-foreground">Vị trí X</span>
                      <input
                        type="number" min={0.05} max={0.95} step={0.05}
                        value={ch.x}
                        onChange={e => updateChar(cIdx, { x: Number(e.target.value) })}
                        className="mt-0.5 w-full rounded border border-border bg-background px-2 py-1"
                      />
                    </label>
                    <Button
                      size="sm" variant="ghost"
                      onClick={() => updateActive({ characters: activeScene.characters.filter((_, i) => i !== cIdx) })}
                    >
                      <Trash2 size={13} />
                    </Button>
                  </div>
                </div>
              ))}
            </div>

            {/* Props & SFX quick row */}
            <div className="grid gap-3 border-t border-border pt-3 sm:grid-cols-2">
              <div className="space-y-1 text-xs">
                <span className="font-medium">Đạo cụ (Props: {activeScene.props.length})</span>
                <div className="flex flex-wrap gap-1">
                  {activeScene.props.map((p, pIdx) => (
                    <span key={p.id} className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5">
                      {p.asset_id}
                      <button
                        type="button"
                        onClick={() => updateActive({ props: activeScene.props.filter((_, i) => i !== pIdx) })}
                        className="text-muted-foreground hover:text-red-500"
                      >×</button>
                    </span>
                  ))}
                  <select
                    value=""
                    onChange={e => {
                      const asset_id = e.target.value as Prop
                      if (!asset_id) return
                      updateActive({
                        props: [...activeScene.props, { id: `${asset_id}_${Date.now() % 1000}`, asset_id, x: 0.7, y: 0.55, scale: 1, reveal: 0.1 }],
                      })
                    }}
                    className="rounded border border-border bg-background px-2 py-0.5"
                  >
                    <option value="">+ Thêm prop</option>
                    {PROPS.map(p => <option key={p} value={p}>{p}</option>)}
                  </select>
                </div>
              </div>
              <label className="space-y-1 text-xs">
                <span className="font-medium">Hiệu ứng âm thanh (SFX)</span>
                <select
                  value={activeScene.sfx_asset_id ?? ''}
                  onChange={e => updateActive({ sfx_asset_id: e.target.value || null })}
                  className="w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm"
                >
                  <option value="">-- Không có SFX --</option>
                  {sfxAssets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </label>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
