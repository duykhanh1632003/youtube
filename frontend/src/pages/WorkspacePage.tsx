import { Download, Film, FolderOpen, Mic, Play, Plus, Save, Smartphone, Trash2, Upload } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../api'
import { PromptWorkbench } from '../components/PromptWorkbench'
import { ScriptEditor } from '../components/ScriptEditor'
import { StoryboardEditor } from '../components/StoryboardEditor'
import { ThumbnailStudio } from '../components/ThumbnailStudio'
import { Button } from '../components/ui/button'
import { Preview } from '../Preview'
import type { AssetItem, ExportBundle, JobItem, Project, SpeakerProfile, TtsSpeakerOption } from '../studioTypes'

type StepKey = 'topic' | 'outline' | 'script' | 'storyboard' | 'voice' | 'preview' | 'export'

const STEPS: { key: StepKey; label: string }[] = [
  { key: 'topic', label: '1. Chủ đề' },
  { key: 'outline', label: '2. Dàn ý' },
  { key: 'script', label: '3. Kịch bản' },
  { key: 'storyboard', label: '4. Phân cảnh' },
  { key: 'voice', label: '5. Giọng đọc' },
  { key: 'preview', label: '6. Xem trước' },
  { key: 'export', label: '7. Xuất bản' },
]

interface Props {
  projectId: string
  aiMode: 'OFFLINE' | 'GEMINI'
  assets: AssetItem[]
  onAssetsReload: () => void
  onBack: () => void
}

export function WorkspacePage({ projectId, aiMode, assets, onAssetsReload, onBack }: Props) {
  const [project, setProject] = useState<Project | null>(null)
  const [step, setStep] = useState<StepKey>('topic')
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Topic draft
  const [topicForm, setTopicForm] = useState({
    title: '', topic: '', channel_name: '', visual_mode: 'hybrid', aspect: '16:9', target_seconds: 180, source_notes: '',
  })

  // Voice & Reading dict state
  const [voicevoxSpeakers, setVoicevoxSpeakers] = useState<TtsSpeakerOption[]>([])
  const [aivisSpeakers, setAivisSpeakers] = useState<TtsSpeakerOption[]>([])
  const [dictTerm, setDictTerm] = useState('')
  const [dictReading, setDictReading] = useState('')

  // Export & jobs
  const [jobs, setJobs] = useState<JobItem[]>([])
  const [exportsList, setExportsList] = useState<ExportBundle[]>([])
  const [shortsScenes, setShortsScenes] = useState<string[]>([])

  const loadAll = async () => {
    setLoading(true)
    try {
      const [p, j, ex] = await Promise.all([
        api.getProject(projectId),
        api.listJobs(projectId),
        api.listExports(projectId),
      ])
      setProject(p)
      setTopicForm({
        title: p.title,
        topic: p.topic,
        channel_name: p.channel_name,
        visual_mode: p.visual_mode,
        aspect: p.aspect,
        target_seconds: p.target_seconds,
        source_notes: p.source_notes,
      })
      setJobs(j.jobs)
      setExportsList(ex.exports)
      if (p.storyboard?.scenes) {
        setShortsScenes(p.storyboard.scenes.slice(0, 3).map(s => s.scene_id))
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Không tải được dự án')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadAll()
  }, [projectId])

  useEffect(() => {
    const hasActive = jobs.some(j => j.status === 'queued' || j.status === 'running')
    if (!hasActive) return
    const timer = window.setInterval(async () => {
      const [j, ex] = await Promise.all([api.listJobs(projectId), api.listExports(projectId)])
      setJobs(j.jobs)
      setExportsList(ex.exports)
    }, 1500)
    return () => window.clearInterval(timer)
  }, [jobs, projectId])

  const loadTtsOptions = async () => {
    const [vv, av] = await Promise.all([
      api.getSpeakers('voicevox').catch(() => null),
      api.getSpeakers('aivisspeech').catch(() => null),
    ])
    if (vv?.speakers) setVoicevoxSpeakers(vv.speakers)
    if (av?.speakers) setAivisSpeakers(av.speakers)
  }

  useEffect(() => {
    if (step === 'voice') void loadTtsOptions()
  }, [step])

  if (loading) return <p className="text-sm text-muted-foreground">Đang mở dự án...</p>
  if (!project) return <p className="text-sm text-red-500">{err || 'Không tìm thấy dự án.'}</p>

  const updateProjectState = (updated: Project) => {
    setProject(updated)
    setTopicForm({
      title: updated.title,
      topic: updated.topic,
      channel_name: updated.channel_name,
      visual_mode: updated.visual_mode,
      aspect: updated.aspect,
      target_seconds: updated.target_seconds,
      source_notes: updated.source_notes,
    })
  }

  const handleSaveTopic = async () => {
    setBusy(true)
    setErr(null)
    setMsg(null)
    try {
      const updated = await api.updateProject(project.id, topicForm)
      updateProjectState(updated)
      setMsg('Đã lưu thông tin chủ đề.')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi lưu thông tin')
    } finally {
      setBusy(false)
    }
  }

  const updateSpeaker = (idx: number, patch: Partial<SpeakerProfile>) => {
    const next = project.speakers.map((s, i) => (i === idx ? { ...s, ...patch } : s))
    setProject({ ...project, speakers: next })
  }

  const handleSaveVoiceConfig = async () => {
    setBusy(true)
    setErr(null)
    setMsg(null)
    try {
      const updated = await api.updateProject(project.id, {
        speakers: project.speakers,
        reading_dict: project.reading_dict,
        bgm_asset_id: project.bgm_asset_id ?? undefined,
        clear_bgm: !project.bgm_asset_id,
        bgm_volume: project.bgm_volume,
      })
      updateProjectState(updated)
      setMsg('Đã lưu cấu hình giọng đọc, từ điển và BGM.')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi lưu cấu hình')
    } finally {
      setBusy(false)
    }
  }

  const handleGenerateAllTts = async (sceneIds?: string[]) => {
    setBusy(true)
    setErr(null)
    setMsg(null)
    try {
      await api.updateProject(project.id, {
        speakers: project.speakers,
        reading_dict: project.reading_dict,
      })
      const res = await api.generateProjectTts(project.id, sceneIds)
      updateProjectState(res.project)
      setMsg(`Đã tổng hợp giọng đọc cho ${res.processed_scenes} cảnh (Tổng thời lượng: ${res.total_duration_seconds}s).`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi tổng hợp giọng đọc TTS')
    } finally {
      setBusy(false)
    }
  }

  const handleUploadSceneAudio = async (sceneId: string, file: File) => {
    setBusy(true)
    setErr(null)
    setMsg(null)
    try {
      const res = await api.uploadSceneAudio(project.id, sceneId, file)
      updateProjectState(res.project)
      setMsg(`Đã nạp audio thủ công cho ${sceneId} (${(res.duration_ms / 1000).toFixed(2)}s) & đồng bộ lip-sync.`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi upload audio cảnh')
    } finally {
      setBusy(false)
    }
  }

  const handleRender = async (aspect: '16:9' | '9:16') => {
    setBusy(true)
    setErr(null)
    setMsg(null)
    try {
      const opts = aspect === '9:16'
        ? { aspect: '9:16' as const, scene_ids: shortsScenes.length ? shortsScenes : undefined }
        : { aspect: '16:9' as const }
      const job = await api.enqueueRender(project.id, opts)
      setJobs(prev => [job, ...prev])
      setMsg(`Đã xếp hàng tác vụ render ${aspect} (${job.id}).`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Không khởi chạy được render')
    } finally {
      setBusy(false)
    }
  }

  const stepDone: Record<StepKey, boolean> = {
    topic: true,
    outline: Boolean(project.outline),
    script: Boolean(project.script),
    storyboard: Boolean(project.storyboard),
    voice: Boolean(project.storyboard?.scenes.some(s => (s.audio_envelope?.length ?? 0) > 0)),
    preview: Boolean(project.storyboard),
    export: exportsList.length > 0,
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <button type="button" onClick={onBack} className="text-xs text-muted-foreground hover:underline">← Danh sách dự án</button>
          <h2 className="text-xl font-semibold">{project.title}</h2>
        </div>
        <span className="rounded-full border border-border px-3 py-1 text-xs text-muted-foreground" lang="ja">
          {project.channel_name} · {project.aspect} · rev {project.revision}
        </span>
      </div>

      {/* Stepper Tabs */}
      <nav aria-label="Quy trình dự án" className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {STEPS.map(s => (
          <button
            key={s.key}
            type="button"
            onClick={() => { setStep(s.key); setErr(null); setMsg(null) }}
            className={`rounded-xl border px-3 py-2 text-left text-xs transition ${
              step === s.key
                ? 'border-primary bg-primary/10 font-semibold text-primary'
                : stepDone[s.key]
                  ? 'border-emerald-500/40 bg-emerald-500/5 text-foreground hover:bg-muted/50'
                  : 'border-border bg-card text-muted-foreground hover:bg-muted/50'
            }`}
          >
            <div className="truncate">{s.label}</div>
            <div className="mt-0.5 text-[10px] opacity-75">{stepDone[s.key] ? 'Đã có dữ liệu' : 'Chưa làm'}</div>
          </button>
        ))}
      </nav>

      {msg && <p className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">{msg}</p>}
      {err && <p className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-600 dark:text-red-400">{err}</p>}

      {/* STEP 1: TOPIC */}
      {step === 'topic' && (
        <section className="space-y-4 rounded-2xl border border-border bg-card p-6 text-sm">
          <div className="grid gap-4 md:grid-cols-2">
            <label className="space-y-1">
              <span className="font-medium">Tên dự án</span>
              <input type="text" value={topicForm.title} onChange={e => setTopicForm({ ...topicForm, title: e.target.value })}
                className="w-full rounded-lg border border-border bg-background px-3 py-2" />
            </label>
            <label className="space-y-1">
              <span className="font-medium">Tên kênh (JP)</span>
              <input type="text" lang="ja" value={topicForm.channel_name} onChange={e => setTopicForm({ ...topicForm, channel_name: e.target.value })}
                className="w-full rounded-lg border border-border bg-background px-3 py-2" />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="font-medium">Chủ đề / Ý tưởng</span>
            <textarea rows={3} value={topicForm.topic} onChange={e => setTopicForm({ ...topicForm, topic: e.target.value })}
              className="w-full rounded-lg border border-border bg-background px-3 py-2" />
          </label>
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="space-y-1">
              <span className="font-medium">Phong cách hình ảnh</span>
              <select value={topicForm.visual_mode} onChange={e => setTopicForm({ ...topicForm, visual_mode: e.target.value })}
                className="w-full rounded-lg border border-border bg-background px-3 py-2">
                <option value="hybrid">Hybrid (Stickman + Tachie + Ảnh AI)</option>
                <option value="tachie">Tachie 2D</option>
                <option value="stickman">Stickman 2D</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-medium">Khung hình</span>
              <select value={topicForm.aspect} onChange={e => setTopicForm({ ...topicForm, aspect: e.target.value })}
                className="w-full rounded-lg border border-border bg-background px-3 py-2">
                <option value="16:9">16:9 (Video dài)</option>
                <option value="9:16">9:16 (Shorts)</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-medium">Thời lượng mục tiêu (giây)</span>
              <input type="number" min={15} max={1800} value={topicForm.target_seconds}
                onChange={e => setTopicForm({ ...topicForm, target_seconds: Number(e.target.value) || 180 })}
                className="w-full rounded-lg border border-border bg-background px-3 py-2" />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="font-medium">Nguồn tham khảo / Ghi chú dữ liệu thật</span>
            <textarea rows={3} value={topicForm.source_notes} onChange={e => setTopicForm({ ...topicForm, source_notes: e.target.value })}
              className="w-full rounded-lg border border-border bg-background px-3 py-2" />
          </label>
          <div className="flex gap-2">
            <Button disabled={busy} onClick={handleSaveTopic}><Save size={15} /> Lưu chủ đề</Button>
            <Button variant="outline" onClick={() => setStep('outline')}>Sang bước Dàn ý →</Button>
          </div>
        </section>
      )}

      {/* STEP 2: OUTLINE */}
      {step === 'outline' && (
        <div className="space-y-4">
          <PromptWorkbench project={project} stage="outline" title="Sinh Dàn Ý (Outline)" aiMode={aiMode} onProjectUpdate={updateProjectState} />
          {project.outline ? (
            <section className="space-y-3 rounded-2xl border border-border bg-card p-5 text-sm">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold">Dàn ý hiện tại (~{project.outline.estimated_seconds}s)</h3>
                <Button size="sm" variant="outline" onClick={() => setStep('script')}>Sang bước Kịch bản →</Button>
              </div>
              <div className="grid gap-3 rounded-xl bg-muted/40 p-3 md:grid-cols-2">
                <div><span className="text-xs font-semibold">Hook (JP):</span><p lang="ja">{project.outline.hook_ja}</p></div>
                <div><span className="text-xs font-semibold">Hook (VI):</span><p>{project.outline.hook_vi}</p></div>
              </div>
              <div className="space-y-2">
                {project.outline.chapters.map(ch => (
                  <div key={ch.chapter_id} className="rounded-xl border border-border p-3">
                    <div className="flex items-center justify-between font-medium">
                      <span lang="ja">{ch.title_ja} {ch.title_vi && `— ${ch.title_vi}`}</span>
                      <span className="text-xs text-muted-foreground">{ch.estimated_seconds}s</span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground" lang="ja">{ch.summary_ja}</p>
                    {ch.summary_vi && <p className="mt-0.5 text-xs text-muted-foreground">{ch.summary_vi}</p>}
                  </div>
                ))}
              </div>
            </section>
          ) : (
            <p className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
              Chưa có dàn ý. Bấm <strong>Tạo bằng Gemini</strong> hoặc dùng chế độ <strong>Thủ công (Copy/Paste)</strong> ở trên.
            </p>
          )}
        </div>
      )}

      {/* STEP 3: SCRIPT */}
      {step === 'script' && (
        <div className="space-y-4">
          <PromptWorkbench project={project} stage="script" title="Sinh Kịch Bản Song Ngữ (JP | VI)" aiMode={aiMode} onProjectUpdate={updateProjectState} />
          <PromptWorkbench project={project} stage="review" title="AI Duyệt Văn Phong Tiếng Nhật" aiMode={aiMode} onProjectUpdate={updateProjectState} />
          <ScriptEditor project={project} onProjectUpdate={updateProjectState} onGoStoryboard={() => setStep('storyboard')} />
        </div>
      )}

      {/* STEP 4: STORYBOARD */}
      {step === 'storyboard' && (
        <div className="space-y-4">
          <PromptWorkbench project={project} stage="storyboard" title="Sinh Phân Cảnh (Storyboard Hybrid)" aiMode={aiMode} onProjectUpdate={updateProjectState} />
          <StoryboardEditor project={project} assets={assets} onProjectUpdate={updateProjectState} onAssetsReload={onAssetsReload} />
        </div>
      )}

      {/* STEP 5: VOICE & AUDIO */}
      {step === 'voice' && (
        <div className="space-y-4">
          <section className="space-y-4 rounded-2xl border border-border bg-card p-5 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold">Cấu hình Giọng đọc (VOICEVOX / AivisSpeech / Thủ công)</h3>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={loadTtsOptions}>Làm mới danh sách giọng</Button>
                <Button size="sm" disabled={busy} onClick={handleSaveVoiceConfig}><Save size={14} /> Lưu cấu hình</Button>
              </div>
            </div>

            {project.speakers.map((sp, idx) => {
              const list = sp.engine === 'aivisspeech' ? aivisSpeakers : voicevoxSpeakers
              return (
                <div key={sp.id} className="grid gap-3 rounded-xl border border-border p-3 text-xs sm:grid-cols-5">
                  <label className="space-y-1">
                    <span className="font-medium">Nhân vật ({sp.id})</span>
                    <input type="text" value={sp.name} onChange={e => updateSpeaker(idx, { name: e.target.value })}
                      className="w-full rounded border border-border bg-background px-2 py-1.5" />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Nguồn giọng</span>
                    <select value={sp.engine} onChange={e => updateSpeaker(idx, { engine: e.target.value as SpeakerProfile['engine'] })}
                      className="w-full rounded border border-border bg-background px-2 py-1.5">
                      <option value="voicevox">VOICEVOX (Local)</option>
                      <option value="aivisspeech">AivisSpeech (Local)</option>
                      <option value="manual">Tự thu / Upload tay</option>
                    </select>
                  </label>
                  <label className="space-y-1 sm:col-span-2">
                    <span className="font-medium">Chọn giọng / Style ID</span>
                    {list.length > 0 && sp.engine !== 'manual' ? (
                      <select
                        value={sp.style_id}
                        onChange={e => {
                          const found = list.find(x => x.style_id === Number(e.target.value))
                          updateSpeaker(idx, { style_id: Number(e.target.value), speaker_label: found?.label ?? sp.speaker_label })
                        }}
                        className="w-full rounded border border-border bg-background px-2 py-1.5"
                      >
                        {list.map(opt => (
                          <option key={opt.style_id} value={opt.style_id}>{opt.label} (#{opt.style_id})</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="number" min={0}
                        value={sp.style_id}
                        onChange={e => updateSpeaker(idx, { style_id: Number(e.target.value) || 0 })}
                        className="w-full rounded border border-border bg-background px-2 py-1.5"
                      />
                    )}
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Tốc độ ({sp.speed}x)</span>
                    <input type="range" min={0.7} max={1.4} step={0.05} value={sp.speed}
                      onChange={e => updateSpeaker(idx, { speed: Number(e.target.value) })} className="w-full" />
                  </label>
                </div>
              )
            })}

            {/* BGM & Reading Dictionary */}
            <div className="grid gap-4 border-t border-border pt-3 md:grid-cols-2">
              <div className="space-y-2 text-xs">
                <span className="font-semibold">Nhạc nền (BGM - tự động nhỏ lại khi có giọng nói)</span>
                <div className="flex gap-2">
                  <select
                    value={project.bgm_asset_id ?? ''}
                    onChange={e => setProject({ ...project, bgm_asset_id: e.target.value || null })}
                    className="w-full rounded border border-border bg-background px-2 py-1.5 text-sm"
                  >
                    <option value="">-- Tắt nhạc nền --</option>
                    {assets.filter(a => a.kind === 'bgm').map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                  <label className="flex shrink-0 items-center gap-1">
                    Âm lượng:
                    <input type="number" min={0} max={1} step={0.02} value={project.bgm_volume}
                      onChange={e => setProject({ ...project, bgm_volume: Number(e.target.value) })}
                      className="w-16 rounded border border-border bg-background px-1.5 py-1" />
                  </label>
                </div>
              </div>

              <div className="space-y-2 text-xs">
                <span className="font-semibold">Từ điển phát âm (Reading Dictionary · Kanji → Kana)</span>
                <div className="flex gap-2">
                  <input type="text" lang="ja" placeholder="Từ gốc (vd: 模式図)" value={dictTerm} onChange={e => setDictTerm(e.target.value)}
                    className="w-1/2 rounded border border-border bg-background px-2 py-1" />
                  <input type="text" lang="ja" placeholder="Cách đọc (vd: もしきず)" value={dictReading} onChange={e => setDictReading(e.target.value)}
                    className="w-1/2 rounded border border-border bg-background px-2 py-1" />
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      if (!dictTerm.trim() || !dictReading.trim()) return
                      setProject({ ...project, reading_dict: { ...project.reading_dict, [dictTerm.trim()]: dictReading.trim() } })
                      setDictTerm('')
                      setDictReading('')
                    }}
                  >
                    <Plus size={13} />
                  </Button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(project.reading_dict).map(([k, v]) => (
                    <span key={k} className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5" lang="ja">
                      {k} → {v}
                      <button
                        type="button"
                        onClick={() => {
                          const next = { ...project.reading_dict }
                          delete next[k]
                          setProject({ ...project, reading_dict: next })
                        }}
                      ><Trash2 size={11} /></button>
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </section>

          <section className="space-y-3 rounded-2xl border border-border bg-card p-5 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-semibold">Tạo giọng đọc & Đồng bộ thời lượng từng cảnh</h3>
                <p className="text-xs text-muted-foreground">
                  Dùng TTS tự động hoặc tải file ghi âm thủ công (.wav/.mp3/.m4a) cho từng cảnh — app tự căn khung hình & tạo lip-sync.
                </p>
              </div>
              <Button disabled={busy || !project.storyboard} onClick={() => handleGenerateAllTts()}>
                <Mic size={15} /> {busy ? 'Đang xử lý...' : 'Tạo giọng đọc toàn bộ cảnh'}
              </Button>
            </div>

            {project.storyboard?.scenes.map(scene => (
              <div key={scene.scene_id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-3 text-xs">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold">{scene.scene_id}</span>
                    <span className="text-muted-foreground">{(scene.duration_frames / (project.storyboard?.fps ?? 30)).toFixed(2)}s</span>
                    {(scene.audio_envelope?.length ?? 0) > 0 && (
                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-700 dark:text-emerald-300">Đã đồng bộ âm thanh</span>
                    )}
                  </div>
                  <p className="truncate text-muted-foreground" lang="ja">{scene.narration_ja}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {(scene.audio_envelope?.length ?? 0) > 0 && (
                    <audio controls src={`/api/projects/${project.id}/scenes/${scene.scene_id}/audio?rev=${project.revision}`} className="h-8 w-44" />
                  )}
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => handleGenerateAllTts([scene.scene_id])}>
                    <Play size={12} /> TTS cảnh này
                  </Button>
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 hover:bg-muted">
                    <Upload size={12} /> Nạp audio tay
                    <input
                      type="file" accept="audio/*" className="hidden"
                      onChange={e => { const f = e.target.files?.[0]; if (f) void handleUploadSceneAudio(scene.scene_id, f) }}
                    />
                  </label>
                </div>
              </div>
            ))}
          </section>
        </div>
      )}

      {/* STEP 6: PREVIEW */}
      {step === 'preview' && <Preview project={project} assetList={assets} />}

      {/* STEP 7: EXPORT & PUBLISH KIT */}
      {step === 'export' && (
        <div className="space-y-5">
          <PromptWorkbench project={project} stage="seo" title="Sinh Tiêu đề, Mô tả & Thumbnail SEO Nhật" aiMode={aiMode} onProjectUpdate={updateProjectState} />

          {project.seo && (
            <section className="space-y-3 rounded-2xl border border-border bg-card p-5 text-sm">
              <h3 className="font-semibold">Gợi ý SEO YouTube Nhật</h3>
              <ul className="list-disc space-y-1 pl-5" lang="ja">
                {project.seo.titles_ja.map((t, i) => <li key={i}>{t}</li>)}
              </ul>
              <p className="whitespace-pre-line rounded-lg bg-muted/40 p-3 text-xs" lang="ja">{project.seo.description_ja}</p>
            </section>
          )}

          <ThumbnailStudio project={project} assets={assets} onProjectUpdate={updateProjectState} />

          <section className="space-y-4 rounded-2xl border border-border bg-card p-5 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-semibold">Xuất Video Hoàn Chỉnh (H.264 + Audio -14 LUFS + SRT + Credits)</h3>
                <p className="text-xs text-muted-foreground">Sử dụng Scene Cache: chỉ render lại những cảnh bạn vừa sửa.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button disabled={busy || !project.storyboard} onClick={() => handleRender('16:9')}>
                  <Film size={15} /> Xuất Video 16:9 (1080p)
                </Button>
                <Button variant="outline" disabled={busy || !project.storyboard} onClick={() => handleRender('9:16')}>
                  <Smartphone size={15} /> Xuất Shorts 9:16
                </Button>
              </div>
            </div>

            {project.storyboard && (
              <div className="rounded-xl border border-border p-3 text-xs">
                <span className="font-medium">Chọn cảnh cho Shorts 9:16:</span>
                <div className="mt-2 flex flex-wrap gap-2">
                  {project.storyboard.scenes.map(s => (
                    <label key={s.scene_id} className="inline-flex items-center gap-1 rounded border border-border px-2 py-1">
                      <input
                        type="checkbox"
                        checked={shortsScenes.includes(s.scene_id)}
                        onChange={e => {
                          setShortsScenes(prev =>
                            e.target.checked ? [...prev, s.scene_id] : prev.filter(id => id !== s.scene_id),
                          )
                        }}
                      />
                      {s.scene_id}
                    </label>
                  ))}
                </div>
              </div>
            )}

            {jobs.slice(0, 3).map(j => {
              const pct = j.total_steps > 0 ? Math.min(100, Math.round((j.progress / j.total_steps) * 100)) : 0
              return (
                <div key={j.id} className="space-y-1.5 rounded-xl border border-border p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span><strong>{j.kind}</strong> ({j.id}) · {j.status}</span>
                    {(j.status === 'queued' || j.status === 'running') && (
                      <Button size="sm" variant="outline" onClick={() => api.cancelJob(j.id)}>Hủy</Button>
                    )}
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div className="h-full bg-primary transition-all" style={{ width: `${j.status === 'succeeded' ? 100 : pct}%` }} />
                  </div>
                  <p className="text-muted-foreground">{j.message}</p>
                  {j.error && <p className="text-red-500">{j.error}</p>}
                </div>
              )
            })}
          </section>

          {exportsList.length > 0 && (
            <section className="space-y-3 rounded-2xl border border-border bg-card p-5 text-sm">
              <h3 className="font-semibold">Các bản xuất đã hoàn thành (Publish Kit)</h3>
              {exportsList.map(exp => (
                <div key={exp.job_id} className="space-y-2 rounded-xl border border-border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs">
                      <span className="font-mono font-semibold">{exp.job_id}</span>
                      {exp.report?.probe?.video && (
                        <span className="ml-2 text-muted-foreground">
                          {exp.report.probe.video.width}×{exp.report.probe.video.height} · {exp.report.probe.video.duration_sec.toFixed(1)}s · Cache hit: {exp.report.cache_hits ?? 0}
                        </span>
                      )}
                    </div>
                    <Button size="sm" variant="outline" onClick={() => api.openExportFolder(project.id, exp.job_id)}>
                      <FolderOpen size={14} /> Mở thư mục
                    </Button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {exp.files.map(f => (
                      <a
                        key={f.name}
                        href={`/api/projects/${project.id}/exports/${exp.job_id}/${encodeURIComponent(f.name)}`}
                        download={f.name}
                        className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-xs hover:bg-muted"
                      >
                        <Download size={12} /> {f.name} ({(f.size_bytes / 1024).toFixed(0)} KB)
                      </a>
                    ))}
                  </div>
                </div>
              ))}
            </section>
          )}
        </div>
      )}
    </div>
  )
}
