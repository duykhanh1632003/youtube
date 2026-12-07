import { Download, Film, FolderOpen, Mic, Play, Plus, Save, Smartphone, Sparkles, Square, Trash2, Upload, Volume2, Wand2, Zap } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { AutopilotPanel } from '../components/AutopilotPanel'
import { PromptWorkbench } from '../components/PromptWorkbench'
import { ScriptEditor } from '../components/ScriptEditor'
import { StoryboardEditor } from '../components/StoryboardEditor'
import { ThumbnailStudio } from '../components/ThumbnailStudio'
import { Button } from '../components/ui/button'
import { Preview } from '../Preview'
import { isAiActive, type AiMode, type AssetItem, type CustomCharacter, type ExportBundle, type JobItem, type Project, type SpeakerProfile, type TtsSpeakerOption } from '../studioTypes'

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

const GEMINI_VOICES = ['Kore', 'Aoede', 'Puck', 'Charon', 'Fenrir', 'Leda']
const EDGE_JA_VOICES = [
  { id: 'ja-JP-KeitaNeural', label: 'Keita (Nam Nhật · Rõ ràng)' },
  { id: 'ja-JP-NanamiNeural', label: 'Nanami (Nữ Nhật · Truyền cảm)' },
  { id: 'ja-JP-DaichiNeural', label: 'Daichi (Nam Nhật · Trầm ấm)' },
  { id: 'ja-JP-ShioriNeural', label: 'Shiori (Nữ Nhật · Nhẹ nhàng)' },
  { id: 'ja-JP-MayuNeural', label: 'Mayu (Nữ Nhật · Trẻ trung)' },
  { id: 'ja-JP-NaokiNeural', label: 'Naoki (Nam Nhật · Tin tức)' },
  { id: 'ja-JP-AoiNeural', label: 'Aoi (Nữ Nhật · Năng động)' },
]
const MACOS_JA_VOICES = [
  { id: 'Kyoko', label: 'Kyoko (Nữ Nhật Offline · macOS)' },
  { id: 'Eddy (Japanese (Japan))', label: 'Eddy (Nam Nhật Offline · macOS)' },
  { id: 'Flo (Japanese (Japan))', label: 'Flo (Nữ Nhật Offline · macOS)' },
  { id: 'Sandy (Japanese (Japan))', label: 'Sandy (Nữ Nhật Offline · macOS)' },
]

interface Props {
  projectId: string
  aiMode: AiMode
  assets: AssetItem[]
  characters?: CustomCharacter[]
  onAssetsReload: () => void
  onBack: () => void
}

export function WorkspacePage({ projectId, aiMode, assets, characters = [], onAssetsReload, onBack }: Props) {
  const [project, setProject] = useState<Project | null>(null)
  const [step, setStep] = useState<StepKey>('topic')
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const [topicForm, setTopicForm] = useState({
    title: '', topic: '', channel_name: '', visual_mode: 'hybrid', renderer_mode: 'v2_template', style_bible: '', aspect: '16:9', target_seconds: 180, source_notes: '',
  })

  const [voicevoxSpeakers, setVoicevoxSpeakers] = useState<TtsSpeakerOption[]>([])
  const [aivisSpeakers, setAivisSpeakers] = useState<TtsSpeakerOption[]>([])
  const [dictTerm, setDictTerm] = useState('')
  const [dictReading, setDictReading] = useState('')

  const [jobs, setJobs] = useState<JobItem[]>([])
  const [exportsList, setExportsList] = useState<ExportBundle[]>([])
  const [shortsScenes, setShortsScenes] = useState<string[]>([])
  const [recordingSceneId, setRecordingSceneId] = useState<string | null>(null)
  const [remotionWs, setRemotionWs] = useState<{ path: string; files: string[]; commands: Record<string, string> } | null>(null)
  const [previewAudioUrl, setPreviewAudioUrl] = useState<string | null>(null)
  const [exportQuality, setExportQuality] = useState<'draft_720p' | 'standard_1080p' | 'high_1080p'>('standard_1080p')
  const [dismissedApJobId, setDismissedApJobId] = useState<string | null>(null)
  const lastApKeyRef = useRef<string>('')
  const recorderRef = useRef<{ rec: MediaRecorder; chunks: Blob[] } | null>(null)
  const lastDoneVideoJobRef = useRef<string | null>(null)

  const syncTopicForm = (p: Project) => {
    setTopicForm({
      title: p.title,
      topic: p.topic,
      channel_name: p.channel_name,
      visual_mode: p.visual_mode,
      renderer_mode: p.renderer_mode ?? 'v2_template',
      style_bible: p.style_bible ?? '',
      aspect: p.aspect,
      target_seconds: p.target_seconds,
      source_notes: p.source_notes,
    })
  }

  const loadAll = async () => {
    setLoading(true)
    try {
      const [p, j, ex] = await Promise.all([
        api.getProject(projectId),
        api.listJobs(projectId),
        api.listExports(projectId),
      ])
      setProject(p)
      syncTopicForm(p)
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
    const finishedVid = jobs.find(j => j.kind === 'scene_video_gen' && j.status === 'succeeded')
    if (finishedVid && finishedVid.id !== lastDoneVideoJobRef.current) {
      lastDoneVideoJobRef.current = finishedVid.id
      void api.getProject(projectId).then(updateProjectState)
      onAssetsReload()
    }
  }, [jobs, projectId])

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

  const latestAutopilotJob = jobs.find(j => j.kind === 'autopilot') ?? null

  useEffect(() => {
    if (!latestAutopilotJob) return
    const key = `${latestAutopilotJob.id}:${latestAutopilotJob.status}:${latestAutopilotJob.progress}`
    if (key !== lastApKeyRef.current) {
      lastApKeyRef.current = key
      void api.getProject(projectId).then(updateProjectState).catch(() => { /* ignore */ })
      if (latestAutopilotJob.status === 'succeeded') {
        void api.listExports(projectId).then(r => setExportsList(r.exports)).catch(() => { /* ignore */ })
      }
    }
  }, [latestAutopilotJob?.id, latestAutopilotJob?.status, latestAutopilotJob?.progress, projectId])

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
    syncTopicForm(updated)
  }

  const handleSaveTopic = async () => {
    setBusy(true)
    setErr(null)
    setMsg(null)
    try {
      const updated = await api.updateProject(project.id, topicForm)
      updateProjectState(updated)
      setMsg('Đã lưu thông tin chủ đề & Style Bible.')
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

  const handleQuickSwitchToEdgeTts = async () => {
    setBusy(true)
    setErr(null)
    setMsg(null)
    try {
      const nextSpeakers: SpeakerProfile[] = project.speakers.map((sp, idx) => {
        const defaultVoice = idx % 2 === 0 ? 'ja-JP-KeitaNeural' : 'ja-JP-NanamiNeural'
        const voiceName = sp.voice_name && EDGE_JA_VOICES.some(v => v.id === sp.voice_name) ? sp.voice_name : defaultVoice
        const found = EDGE_JA_VOICES.find(v => v.id === voiceName)
        return {
          ...sp,
          engine: 'edge_tts',
          voice_name: voiceName,
          speaker_label: `Edge ${found?.label ?? voiceName}`,
        }
      })
      const updated = await api.updateProject(project.id, { speakers: nextSpeakers })
      updateProjectState(updated)
      setMsg('Đã chuyển tất cả nhân vật sang Edge Neural TTS (Miễn phí, không cần VOICEVOX)! Bấm "Tạo Voice Toàn bộ" ngay.')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi chuyển nguồn giọng')
    } finally {
      setBusy(false)
    }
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
        storyboard: project.storyboard ?? undefined,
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

  const handleUploadSceneAudio = async (sceneId: string, file: File | Blob, denoise = false) => {
    setBusy(true)
    setErr(null)
    setMsg(null)
    try {
      const res = await api.uploadSceneAudio(project.id, sceneId, file, {
        filename: file instanceof File ? file.name : `${sceneId}_mic.webm`,
        denoise,
      })
      updateProjectState(res.project)
      setMsg(`Đã nạp audio cho ${sceneId} (${(res.duration_ms / 1000).toFixed(2)}s) & tự căn thời lượng cảnh.`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi upload audio cảnh')
    } finally {
      setBusy(false)
    }
  }

  const handlePreviewSceneVoice = async (sceneId: string) => {
    const scene = project.storyboard?.scenes.find(s => s.scene_id === sceneId)
    if (!scene) return
    const spk = project.speakers[0]
    if (!spk || spk.engine === 'manual') {
      setErr('Đang chọn giọng thủ công; hãy chọn VOICEVOX/AivisSpeech/Gemini TTS hoặc nạp file/thu âm.')
      return
    }
    setBusy(true)
    setErr(null)
    try {
      const blob = await api.previewTts({
        engine: spk.engine,
        style_id: spk.style_id,
        voice_name: spk.voice_name,
        text_ja: scene.narration_ja,
        reading_ja: scene.narration_reading_ja,
        reading_dict: project.reading_dict,
        speed: spk.speed,
        pitch: spk.pitch,
        intonation: spk.intonation,
        volume: spk.volume,
        style_prompt: scene.voice_style_prompt ?? '',
      })
      if (previewAudioUrl) URL.revokeObjectURL(previewAudioUrl)
      const url = URL.createObjectURL(blob)
      setPreviewAudioUrl(url)
      const audio = new Audio(url)
      void audio.play()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi nghe thử giọng')
    } finally {
      setBusy(false)
    }
  }

  const handleToggleMicRecord = async (sceneId: string) => {
    if (recordingSceneId === sceneId && recorderRef.current) {
      recorderRef.current.rec.stop()
      setRecordingSceneId(null)
      return
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErr('Trình duyệt chưa cấp quyền Micro hoặc không hỗ trợ MediaRecorder. Bạn vẫn có thể upload file âm thanh.');
      return
    }
    setErr(null)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const chunks: Blob[] = []
      const rec = new MediaRecorder(stream)
      rec.ondataavailable = ev => { if (ev.data.size > 0) chunks.push(ev.data) }
      rec.onstop = () => {
        stream.getTracks().forEach(t => t.stop())
        const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' })
        void handleUploadSceneAudio(sceneId, blob, true)
      }
      recorderRef.current = { rec, chunks }
      rec.start()
      setRecordingSceneId(sceneId)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Không mở được Micro để thu âm.')
    }
  }

  const handleUpdateSceneStylePrompt = (sceneId: string, stylePrompt: string) => {
    if (!project.storyboard) return
    const nextSb = {
      ...project.storyboard,
      scenes: project.storyboard.scenes.map(sc =>
        sc.scene_id === sceneId ? { ...sc, voice_style_prompt: stylePrompt || null } : sc,
      ),
    }
    setProject({ ...project, storyboard: nextSb })
  }

  const handleLongformScript = async () => {
    setBusy(true)
    setErr(null)
    setMsg(null)
    try {
      const res = await api.runLongformScript(project.id)
      updateProjectState(res.project)
      setMsg(`Long-Form AI (${res.meta.model}) đã viết ${res.total_scenes} cảnh qua ${res.chapters_generated} chương!`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi sinh kịch bản Long-Form')
    } finally {
      setBusy(false)
    }
  }

  const handleLongformStoryboard = async () => {
    setBusy(true)
    setErr(null)
    setMsg(null)
    try {
      const res = await api.runLongformStoryboard(project.id)
      updateProjectState(res.project)
      setMsg(`Long-Form AI (${res.meta.model}) đã dựng ${res.total_scenes} phân cảnh (${res.batches} lượt)!`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi sinh phân cảnh Long-Form')
    } finally {
      setBusy(false)
    }
  }

  const handleAutoDirect = async (intensity: 'balanced' | 'cinematic' = 'cinematic') => {
    setBusy(true)
    setErr(null)
    setMsg(null)
    try {
      const res = await api.autoDirectStoryboard(project.id, intensity)
      updateProjectState(res.project)
      setMsg(`Auto-Direct đã đạo diễn ${res.updated_scenes} cảnh với chuyển cảnh mượt, camera shot & hoạt ảnh nhân vật!`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi Auto-Direct')
    } finally {
      setBusy(false)
    }
  }

  const handleRunAutopilot = async () => {
    setBusy(true)
    setErr(null)
    setMsg(null)
    setDismissedApJobId(null)
    try {
      const res = await api.runProjectAutopilot(project.id, {
        quality: exportQuality,
        visual_strategy: 'web_evidence_hybrid',
        voice_mode: 'edge_tts',
        resume: true,
      })
      updateProjectState(res.project)
      setJobs(prev => [res.job, ...prev.filter(j => j.id !== res.job.id)])
      setMsg('Đã khởi chạy Autopilot A → Z (Smart Resume từ dữ liệu hiện có).')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Không khởi chạy được Autopilot')
    } finally {
      setBusy(false)
    }
  }

  const handleCancelAutopilot = async (jobId: string) => {
    try {
      const updated = await api.cancelJob(jobId)
      setJobs(prev => prev.map(j => (j.id === jobId ? updated : j)))
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Không hủy được Autopilot')
    }
  }

  const handleRender = async (aspect: '16:9' | '9:16') => {
    setBusy(true)
    setErr(null)
    setMsg(null)
    try {
      const opts = aspect === '9:16'
        ? { aspect: '9:16' as const, renderer_mode: project.renderer_mode, quality: exportQuality, scene_ids: shortsScenes.length ? shortsScenes : undefined }
        : { aspect: '16:9' as const, renderer_mode: project.renderer_mode, quality: exportQuality }
      const job = await api.enqueueRender(project.id, opts)
      setJobs(prev => [job, ...prev])
      setMsg(`Đã xếp hàng tác vụ render ${aspect} · ${exportQuality} (${job.id}).`)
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
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-border px-3 py-1 text-xs text-muted-foreground" lang="ja">
            {project.channel_name} · {project.renderer_mode} · {project.aspect} · rev {project.revision}
          </span>
          <Button
            size="sm"
            disabled={busy || !isAiActive(aiMode) || latestAutopilotJob?.status === 'running' || latestAutopilotJob?.status === 'queued'}
            onClick={() => void handleRunAutopilot()}
          >
            <Zap size={14} /> Chạy nốt A → Z
          </Button>
        </div>
      </div>

      {latestAutopilotJob && latestAutopilotJob.id !== dismissedApJobId && (
        <AutopilotPanel
          projectId={project.id}
          job={latestAutopilotJob}
          busy={busy}
          onCancel={id => void handleCancelAutopilot(id)}
          onResume={() => void handleRunAutopilot()}
          onDismiss={() => setDismissedApJobId(latestAutopilotJob.id)}
          onGoExport={() => setStep('export')}
        />
      )}

      <nav aria-label="Quy trình dự án" className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {STEPS.map(s => (
          <button
            key={s.key}
            type="button"
            onClick={() => { setStep(s.key); setErr(null); setMsg(null) }}
            className={`rounded-xl border px-3 py-2 text-left text-xs transition ${step === s.key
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
          <label className="block space-y-1">
            <span className="font-medium">Style Bible (khóa phong cách tranh minh họa AI)</span>
            <input type="text" value={topicForm.style_bible} onChange={e => setTopicForm({ ...topicForm, style_bible: e.target.value })}
              className="w-full rounded-lg border border-border bg-background px-3 py-2" />
          </label>
          <div className="grid gap-4 sm:grid-cols-4">
            <label className="space-y-1">
              <span className="font-medium">Engine dựng hình</span>
              <select value={topicForm.renderer_mode} onChange={e => setTopicForm({ ...topicForm, renderer_mode: e.target.value })}
                className="w-full rounded-lg border border-border bg-background px-3 py-2">
                <option value="v2_template">v2 Pro Template</option>
                <option value="v1_canvas">v1 Canvas Stickman</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-medium">Nhân vật</span>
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
              <span className="font-medium">Thời lượng (giây · ≈ {(topicForm.target_seconds / 60).toFixed(1)}p)</span>
              <input type="number" min={15} max={3600} value={topicForm.target_seconds}
                onChange={e => setTopicForm({ ...topicForm, target_seconds: Math.max(15, Math.min(3600, Number(e.target.value) || 180)) })}
                className="w-full rounded-lg border border-border bg-background px-3 py-2" />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="font-medium">Nguồn tham khảo / Ghi chú phân tích đối thủ</span>
            <textarea rows={3} value={topicForm.source_notes} onChange={e => setTopicForm({ ...topicForm, source_notes: e.target.value })}
              className="w-full rounded-lg border border-border bg-background px-3 py-2" />
          </label>
          <div className="flex gap-2">
            <Button disabled={busy} onClick={handleSaveTopic}><Save size={15} /> Lưu chủ đề</Button>
            <Button variant="outline" onClick={() => setStep('outline')}>Sang bước Dàn ý →</Button>
          </div>
        </section>
      )}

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

      {step === 'script' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-primary/5 p-4 text-sm">
            <div>
              <strong className="flex items-center gap-1.5">
                <Sparkles size={15} className="text-primary" /> Long-Form Chapter Writer (Tới 60 phút · Không cắt xén)
              </strong>
              <p className="text-xs text-muted-foreground">
                AI viết nối tiếp theo từng chương từ Dàn ý hiện tại (mục tiêu {(project.target_seconds / 60).toFixed(1)} phút) và tự ghép hoàn chỉnh.
              </p>
            </div>
            <Button disabled={busy || !isAiActive(aiMode) || !project.outline} onClick={() => void handleLongformScript()}>
              <Sparkles size={14} /> {busy ? 'Đang viết từng chương...' : 'Viết Kịch Bản Dài theo Chương'}
            </Button>
          </div>
          <PromptWorkbench project={project} stage="script" title="Sinh Kịch Bản Song Ngữ (JP | VI)" aiMode={aiMode} onProjectUpdate={updateProjectState} />
          <PromptWorkbench project={project} stage="review" title="AI Duyệt Văn Phong Tiếng Nhật" aiMode={aiMode} onProjectUpdate={updateProjectState} />
          <ScriptEditor project={project} onProjectUpdate={updateProjectState} onGoStoryboard={() => setStep('storyboard')} />
        </div>
      )}

      {step === 'storyboard' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-primary/5 p-4 text-sm">
            <div>
              <strong className="flex items-center gap-1.5">
                <Wand2 size={15} className="text-primary" /> Đạo Diễn Điện Ảnh & Long-Form Storyboard
              </strong>
              <p className="text-xs text-muted-foreground">
                Dựng phân cảnh sâu theo từng chương hoặc dùng Auto-Direct tự động gán chuyển cảnh mượt, góc máy & hành động nhân vật.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" disabled={busy || !isAiActive(aiMode) || !project.script} onClick={() => void handleLongformStoryboard()}>
                <Sparkles size={14} /> Storyboard Dài theo Chương
              </Button>
              <Button disabled={busy || !project.storyboard} onClick={() => void handleAutoDirect('cinematic')}>
                <Wand2 size={14} /> Auto-Direct Điện ảnh
              </Button>
            </div>
          </div>
          <PromptWorkbench project={project} stage="storyboard" title="Sinh Phân Cảnh (Storyboard v2 Template + Image Prompts)" aiMode={aiMode} onProjectUpdate={updateProjectState} />
          <StoryboardEditor
            project={project}
            assets={assets}
            customCharacters={characters}
            onProjectUpdate={updateProjectState}
            onAssetsReload={onAssetsReload}
            onJobsRefresh={() => void api.listJobs(projectId).then(j => setJobs(j.jobs))}
          />
        </div>
      )}

      {step === 'voice' && (
        <div className="space-y-4">
          {project.speakers.some(sp => (sp.engine === 'voicevox' && voicevoxSpeakers.length === 0) || (sp.engine === 'aivisspeech' && aivisSpeakers.length === 0)) && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/40 bg-primary/10 px-4 py-3 text-xs">
              <div>
                <strong>Chưa mở VOICEVOX / AivisSpeech trên máy?</strong>
                <p className="text-muted-foreground">Chuyển ngay sang Edge Neural TTS (giọng Nhật tự nhiên, 0đ, chạy trực tiếp không cần cài app ngoài).</p>
              </div>
              <Button size="sm" disabled={busy} onClick={() => void handleQuickSwitchToEdgeTts()}>
                Chuyển tất cả sang Edge Neural TTS
              </Button>
            </div>
          )}
          <section className="space-y-4 rounded-2xl border border-border bg-card p-5 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold">Cấu hình Giọng đọc (Edge Neural · macOS Offline · VOICEVOX · AivisSpeech · Gemini)</h3>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={loadTtsOptions}>Làm mới giọng Local</Button>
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
                    <select
                      value={sp.engine}
                      onChange={e => {
                        const nextEng = e.target.value as SpeakerProfile['engine']
                        const patch: Partial<SpeakerProfile> = { engine: nextEng }
                        if (nextEng === 'edge_tts' && !EDGE_JA_VOICES.some(v => v.id === sp.voice_name)) {
                          patch.voice_name = idx % 2 === 0 ? 'ja-JP-KeitaNeural' : 'ja-JP-NanamiNeural'
                          patch.speaker_label = idx % 2 === 0 ? 'Edge Keita (Nam Nhật)' : 'Edge Nanami (Nữ Nhật)'
                        } else if (nextEng === 'macos_say' && !MACOS_JA_VOICES.some(v => v.id === sp.voice_name)) {
                          patch.voice_name = 'Kyoko'
                          patch.speaker_label = 'macOS Kyoko'
                        } else if (nextEng === 'gemini_tts' && !GEMINI_VOICES.includes(sp.voice_name ?? '')) {
                          patch.voice_name = 'Kore'
                        }
                        updateSpeaker(idx, patch)
                      }}
                      className="w-full rounded border border-border bg-background px-2 py-1.5"
                    >
                      <option value="edge_tts">Edge Neural TTS (Miễn phí · Không cần App)</option>
                      <option value="macos_say">macOS Offline (Kyoko · Không cần mạng)</option>
                      <option value="voicevox">VOICEVOX (Local)</option>
                      <option value="aivisspeech">AivisSpeech (Local)</option>
                      <option value="gemini_tts">Gemini TTS (Cloud)</option>
                      <option value="elevenlabs">ElevenLabs (Cloud)</option>
                      <option value="manual">Tự thu / Upload tay</option>
                    </select>
                  </label>
                  <label className="space-y-1 sm:col-span-2">
                    <span className="font-medium">Chọn giọng / Voice Name</span>
                    {sp.engine === 'edge_tts' ? (
                      <select
                        value={EDGE_JA_VOICES.some(v => v.id === sp.voice_name) ? sp.voice_name : 'ja-JP-KeitaNeural'}
                        onChange={e => {
                          const found = EDGE_JA_VOICES.find(v => v.id === e.target.value)
                          updateSpeaker(idx, { voice_name: e.target.value, speaker_label: `Edge ${found?.label ?? e.target.value}` })
                        }}
                        className="w-full rounded border border-border bg-background px-2 py-1.5"
                      >
                        {EDGE_JA_VOICES.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}
                      </select>
                    ) : sp.engine === 'macos_say' ? (
                      <select
                        value={MACOS_JA_VOICES.some(v => v.id === sp.voice_name) ? sp.voice_name : 'Kyoko'}
                        onChange={e => updateSpeaker(idx, { voice_name: e.target.value, speaker_label: `macOS ${e.target.value}` })}
                        className="w-full rounded border border-border bg-background px-2 py-1.5"
                      >
                        {MACOS_JA_VOICES.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}
                      </select>
                    ) : sp.engine === 'gemini_tts' ? (
                      <select
                        value={sp.voice_name ?? 'Kore'}
                        onChange={e => updateSpeaker(idx, { voice_name: e.target.value, speaker_label: `Gemini ${e.target.value}` })}
                        className="w-full rounded border border-border bg-background px-2 py-1.5"
                      >
                        {GEMINI_VOICES.map(v => <option key={v} value={v}>Gemini · {v}</option>)}
                      </select>
                    ) : sp.engine === 'elevenlabs' ? (
                      <input
                        type="text"
                        value={sp.voice_name ?? ''}
                        placeholder="ElevenLabs Voice ID..."
                        onChange={e => updateSpeaker(idx, { voice_name: e.target.value })}
                        className="w-full rounded border border-border bg-background px-2 py-1.5"
                      />
                    ) : list.length > 0 && sp.engine !== 'manual' ? (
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
                    size="sm" variant="outline"
                    onClick={() => {
                      if (!dictTerm.trim() || !dictReading.trim()) return
                      setProject({ ...project, reading_dict: { ...project.reading_dict, [dictTerm.trim()]: dictReading.trim() } })
                      setDictTerm('')
                      setDictReading('')
                    }}
                  ><Plus size={13} /></Button>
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
                <h3 className="font-semibold">Tạo giọng đọc & Đồng bộ thời lượng từng cảnh (Audio-First)</h3>
                <p className="text-xs text-muted-foreground">
                  Dùng VOICEVOX / AivisSpeech / Gemini TTS (hỗ trợ sắc thái diễn xuất) hoặc Thu Mic / upload tay (tự khử ồn FFmpeg & căn khung hình từng cảnh).
                </p>
              </div>
              <Button disabled={busy || !project.storyboard} onClick={() => handleGenerateAllTts()}>
                <Mic size={15} /> {busy ? 'Đang xử lý...' : 'Tạo giọng đọc toàn bộ cảnh'}
              </Button>
            </div>

            {project.storyboard?.scenes.map(scene => (
              <div key={scene.scene_id} className="space-y-2 rounded-xl border border-border p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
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
                      <audio controls src={`/api/projects/${project.id}/scenes/${scene.scene_id}/audio?rev=${project.revision}`} className="h-8 w-40" />
                    )}
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => void handlePreviewSceneVoice(scene.scene_id)}>
                      <Volume2 size={12} /> Nghe thử
                    </Button>
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => handleGenerateAllTts([scene.scene_id])}>
                      <Play size={12} /> TTS cảnh
                    </Button>
                    <Button
                      size="sm"
                      variant={recordingSceneId === scene.scene_id ? 'default' : 'outline'}
                      disabled={busy && recordingSceneId !== scene.scene_id}
                      onClick={() => void handleToggleMicRecord(scene.scene_id)}
                    >
                      {recordingSceneId === scene.scene_id ? <><Square size={12} /> Dừng thu</> : <><Mic size={12} /> Thu Mic</>}
                    </Button>
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 hover:bg-muted">
                      <Upload size={12} /> Upload
                      <input
                        type="file" accept="audio/*" className="hidden"
                        onChange={e => { const f = e.target.files?.[0]; if (f) void handleUploadSceneAudio(scene.scene_id, f) }}
                      />
                    </label>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] text-muted-foreground">Sắc thái đọc (Gemini TTS):</span>
                  <input
                    type="text"
                    lang="ja"
                    value={scene.voice_style_prompt ?? ''}
                    onChange={e => handleUpdateSceneStylePrompt(scene.scene_id, e.target.value)}
                    placeholder="vd: 落ち着いた解説口調 / 驚いて興味を引く口調 / ささやくように"
                    className="min-w-[14rem] flex-1 rounded border border-border bg-background px-2 py-1 text-[11px]"
                  />
                </div>
              </div>
            ))}
          </section>
        </div>
      )}

      {step === 'preview' && <Preview project={project} assetList={assets} />}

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
                <h3 className="font-semibold">Xuất Video Hoàn Chỉnh ({project.renderer_mode} · Chuyển cảnh mượt + Auto-SFX + -14 LUFS)</h3>
                <p className="text-xs text-muted-foreground">Render song song đa luồng & Scene Cache.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Chất lượng render"
                  value={exportQuality}
                  onChange={e => setExportQuality(e.target.value as 'draft_720p' | 'standard_1080p' | 'high_1080p')}
                  className="rounded-lg border border-border bg-background px-2.5 py-2 text-xs font-medium"
                >
                  <option value="draft_720p">Draft Nháp 720p · 24fps (Siêu nhanh)</option>
                  <option value="standard_1080p">Standard 1080p · 30fps (YouTube Chuẩn)</option>
                  <option value="high_1080p">Master 1080p · CRF 17 (Nét cao)</option>
                </select>
                <Button disabled={busy || !project.storyboard} onClick={() => handleRender('16:9')}>
                  <Film size={15} /> Xuất Video 16:9
                </Button>
                <Button variant="outline" disabled={busy || !project.storyboard} onClick={() => handleRender('9:16')}>
                  <Smartphone size={15} /> Xuất Shorts 9:16
                </Button>
                <a
                  href={`/api/projects/${project.id}/export-remotion`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-medium hover:bg-muted"
                >
                  <Download size={14} /> Xuất Remotion Studio (.zip)
                </a>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true)
                    setErr(null)
                    try {
                      const ws = await api.materializeRemotionWorkspace(project.id, false)
                      setRemotionWs(ws)
                      setMsg(`Đã tạo workspace Remotion + AGENTS.md tại ${ws.path}`)
                    } catch (e) {
                      setErr(e instanceof Error ? e.message : 'Lỗi tạo Remotion workspace')
                    } finally {
                      setBusy(false)
                    }
                  }}
                >
                  <FolderOpen size={14} /> Tạo Workspace Remotion + AGENTS.md
                </Button>
              </div>
            </div>

            {remotionWs && (
              <div className="space-y-1.5 rounded-xl border border-primary/30 bg-primary/5 p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong>Workspace Remotion (`AGENTS.md` + `CLAUDE.md`) đã sẵn sàng:</strong>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void api.materializeRemotionWorkspace(project.id, true)}
                  >
                    <FolderOpen size={13} /> Mở thư mục
                  </Button>
                </div>
                <p className="font-mono text-[11px] text-muted-foreground">{remotionWs.path}</p>
                <pre className="overflow-x-auto rounded bg-background p-2 font-mono text-[11px]">
                  {`${remotionWs.commands.cd}
${remotionWs.commands.install} && ${remotionWs.commands.studio}
# Hoặc gọi CLI Agent sửa code trực tiếp:
${remotionWs.commands.agy}`}
                </pre>
              </div>
            )}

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
