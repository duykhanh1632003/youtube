import { Plus, Save, ShieldCheck, Trash2, Volume2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { api } from '../api'
import type { Project, ScriptData, ScriptSceneItem } from '../studioTypes'
import { Button } from './ui/button'

interface Props {
  project: Project
  onProjectUpdate: (project: Project) => void
  onGoStoryboard?: () => void
}

export function ScriptEditor({ project, onProjectUpdate, onGoStoryboard }: Props) {
  const [draft, setDraft] = useState<ScriptData>(
    project.script ?? {
      scenes: [
        {
          scene_id: 's001',
          title_ja: '1. 導入',
          narration_ja: 'こんにちは。今日は大切なポイントを見ていきましょう。',
          narration_reading_ja: null,
          narration_vi: 'Xin chào. Hôm nay chúng ta cùng xem một điểm rất quan trọng.',
          dialogue: [],
          visual_note: 'Office scene with main character introducing topic',
          source_ids: [],
        },
      ],
    },
  )
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [playingId, setPlayingId] = useState<string | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  const syncFromProp = (next: ScriptData) => setDraft(next)
  if (project.script && JSON.stringify(project.script) !== JSON.stringify(draft) && !saving) {
    // Keep synced when AI generates new script while editor is open
  }

  const updateScene = (index: number, patch: Partial<ScriptSceneItem>) => {
    setDraft(prev => ({
      scenes: prev.scenes.map((s, i) => (i === index ? { ...s, ...patch } : s)),
    }))
  }

  const addScene = () => {
    const nextNum = draft.scenes.length + 1
    const sid = `s${String(nextNum).padStart(3, '0')}`
    setDraft(prev => ({
      scenes: [
        ...prev.scenes,
        {
          scene_id: sid,
          title_ja: `${nextNum}. シーン`,
          narration_ja: '新しいシーンのナレーションです。',
          narration_reading_ja: null,
          narration_vi: 'Lời thoại cảnh mới.',
          dialogue: [],
          visual_note: '',
          source_ids: [],
        },
      ],
    }))
  }

  const removeScene = (index: number) => {
    if (draft.scenes.length <= 1) return
    setDraft(prev => ({ scenes: prev.scenes.filter((_, i) => i !== index) }))
  }

  const handleSave = async () => {
    setSaving(true)
    setErr(null)
    setMsg(null)
    try {
      const updated = await api.updateProject(project.id, { script: draft })
      onProjectUpdate(updated)
      setMsg('Đã lưu kịch bản.')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi lưu kịch bản')
    } finally {
      setSaving(false)
    }
  }

  const handleBuildStoryboard = async () => {
    setSaving(true)
    setErr(null)
    try {
      await api.updateProject(project.id, { script: draft })
      const res = await api.scriptToStoryboard(project.id)
      onProjectUpdate(res.project)
      setMsg('Đã đồng bộ sang Phân cảnh (Storyboard).')
      onGoStoryboard?.()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Không thể chuyển sang Phân cảnh')
    } finally {
      setSaving(false)
    }
  }

  const handleLocalQc = async () => {
    setErr(null)
    try {
      await api.updateProject(project.id, { script: draft })
      const res = await api.runLocalQc(project.id)
      onProjectUpdate(res.project)
      setMsg('Đã chạy kiểm tra tiếng Nhật cục bộ.')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi kiểm tra QC')
    }
  }

  const handlePreviewVoice = async (key: string, textJa: string, readingJa?: string | null, speakerId?: string) => {
    const sp = project.speakers.find(s => s.id === speakerId) ?? project.speakers[0]
    if (!sp || sp.engine === 'manual') {
      setErr('Nhân vật đang chọn giọng Thủ công — hãy đổi sang VOICEVOX/AivisSpeech hoặc tải file thu âm ở bước Giọng đọc.')
      return
    }
    setPlayingId(key)
    setErr(null)
    try {
      const blob = await api.previewTts({
        engine: sp.engine,
        style_id: sp.style_id,
        voice_name: sp.voice_name,
        text_ja: textJa,
        reading_ja: readingJa,
        reading_dict: project.reading_dict,
        speed: sp.speed,
        pitch: sp.pitch,
        intonation: sp.intonation,
        volume: sp.volume,
      })
      const url = URL.createObjectURL(blob)
      if (audioRef.current) {
        audioRef.current.pause()
      }
      const audio = new Audio(url)
      audioRef.current = audio
      audio.onended = () => {
        setPlayingId(null)
        URL.revokeObjectURL(url)
      }
      await audio.play()
    } catch (e) {
      setPlayingId(null)
      setErr(e instanceof Error ? e.message : 'Lỗi nghe thử giọng')
    }
  }

  const totalJaChars = draft.scenes.reduce((sum, s) => sum + s.narration_ja.length, 0)
  const estSeconds = Math.round(totalJaChars / 5.2)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4">
        <div className="text-sm">
          <strong>{draft.scenes.length} cảnh</strong> · {totalJaChars} ký tự Nhật (~{estSeconds} giây ước tính)
        </div>
        <div className="flex flex-wrap gap-2">
          {project.script && (
            <Button size="sm" variant="outline" onClick={() => syncFromProp(project.script!)}>
              Đồng bộ từ AI mới nhất
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={handleLocalQc}>
            <ShieldCheck size={14} /> Kiểm tra tiếng Nhật
          </Button>
          <Button size="sm" variant="outline" onClick={addScene}>
            <Plus size={14} /> Thêm cảnh
          </Button>
          <Button size="sm" disabled={saving} onClick={handleSave}>
            <Save size={14} /> Lưu kịch bản
          </Button>
          <Button size="sm" variant="outline" disabled={saving} onClick={handleBuildStoryboard}>
            Tạo nhanh Phân cảnh →
          </Button>
        </div>
      </div>

      {msg && <p className="text-sm text-emerald-600 dark:text-emerald-400">{msg}</p>}
      {err && <p className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-600 dark:text-red-400">{err}</p>}

      {project.review && (
        <div className="rounded-2xl border border-border bg-card p-4 text-sm">
          <div className="flex items-center justify-between">
            <strong>Kết quả kiểm tra tiếng Nhật · Điểm {project.review.overall_score}/100</strong>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">{project.review.japanese_naturalness_note}</p>
          {project.review.findings.length > 0 && (
            <ul className="mt-2 space-y-1 text-xs">
              {project.review.findings.map((f, idx) => (
                <li key={idx} className="rounded bg-muted/50 px-2 py-1">
                  <span className="font-semibold">[{f.severity.toUpperCase()}]</span>{' '}
                  {f.scene_id ? `(${f.scene_id}) ` : ''}{f.issue}
                  {f.suggestion ? ` → Gợi ý: ${f.suggestion}` : ''}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="space-y-3">
        {draft.scenes.map((scene, idx) => (
          <div key={scene.scene_id} className="space-y-3 rounded-2xl border border-border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="rounded bg-primary/10 px-2 py-0.5 font-mono text-xs font-semibold text-primary">
                  {scene.scene_id}
                </span>
                <input
                  type="text"
                  value={scene.title_ja}
                  onChange={e => updateScene(idx, { title_ja: e.target.value })}
                  placeholder="Tiêu đề cảnh (JP)"
                  className="rounded border border-border bg-background px-2 py-1 text-sm font-medium"
                  lang="ja"
                />
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={playingId === scene.scene_id}
                  onClick={() => handlePreviewVoice(scene.scene_id, scene.narration_ja, scene.narration_reading_ja)}
                >
                  <Volume2 size={14} />
                  {playingId === scene.scene_id ? 'Đang phát...' : 'Nghe thử'}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => removeScene(idx)} disabled={draft.scenes.length <= 1}>
                  <Trash2 size={14} />
                </Button>
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium">Lời thoại tiếng Nhật (Hiển thị phụ đề)</label>
                <textarea
                  rows={3}
                  lang="ja"
                  value={scene.narration_ja}
                  onChange={e => updateScene(idx, { narration_ja: e.target.value })}
                  className="w-full rounded-lg border border-border bg-background p-2 text-sm"
                />
                <input
                  type="text"
                  lang="ja"
                  value={scene.narration_reading_ja ?? ''}
                  onChange={e => updateScene(idx, { narration_reading_ja: e.target.value || null })}
                  placeholder="Cách đọc cho TTS (tùy chọn, vd sửa kanji/số khó đọc)"
                  className="w-full rounded-lg border border-border bg-background px-2 py-1 text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium">Bản dịch / Ghi chú tiếng Việt (để bạn kiểm duyệt)</label>
                <textarea
                  rows={3}
                  value={scene.narration_vi}
                  onChange={e => updateScene(idx, { narration_vi: e.target.value })}
                  className="w-full rounded-lg border border-border bg-background p-2 text-sm"
                />
                <input
                  type="text"
                  value={scene.visual_note}
                  onChange={e => updateScene(idx, { visual_note: e.target.value })}
                  placeholder="Ghi chú hình ảnh / prompt ảnh nền"
                  className="w-full rounded-lg border border-border bg-background px-2 py-1 text-xs"
                />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
