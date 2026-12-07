import { ChevronDown, ChevronUp, Plus, RefreshCw, Rocket, Sparkles, Users, Wand2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { renderAvatarHtml } from '../../../renderer/v2/characters'
import type { Character, RigId } from '../../../renderer/types'
import { api } from '../api'
import { Button } from '../components/ui/button'
import {
  aiModeBadge,
  isAiActive,
  type AiMode,
  type AssetItem,
  type ChannelPreset,
  type CustomCharacter,
  type ProjectIdea,
  type SpeakerProfile,
  type StoryStyle,
} from '../studioTypes'
import { Stepper } from './ProjectsPage'

const STORY_STYLES: { id: StoryStyle; label: string; hint: string }[] = [
  { id: 'science_explainer', label: 'Khoa học giải thích sâu', hint: 'Cơ chế não bộ · Thí nghiệm · Ẩn dụ (kiểu Kurzgesagt)' },
  { id: 'life_psychology', label: 'Tâm lý & Đời sống', hint: 'Nhiều ví dụ あるある · Tin nhắn · Tình huống thật' },
  { id: 'book_framework', label: 'Đúc kết Sách & Tư duy', hint: 'Mô hình hệ thống · Sai vs Đúng · Hành động 2 phút' },
  { id: 'career_finance', label: 'Tài chính & Công sở', hint: 'Số liệu thực chiến · Bài học sự nghiệp Nhật' },
]

const TOPIC_CHIPS = [
  'Tâm lý học & Công sở Nhật',
  'Tài chính cá nhân & Tiết kiệm',
  'Công nghệ & AI thực chiến',
  'Sức khỏe & Giấc ngủ khoa học',
  'Khoa học & Vũ trụ thú vị',
  'Kể chuyện đời sống / Manga',
  'Lịch sử & Bí ẩn Nhật Bản',
  'Kỹ năng giao tiếp & Quan hệ',
  'So sánh sai lầm NG vs OK',
  'Shorts Mẹo vặt 60s (9:16)',
]

interface Props {
  aiMode?: AiMode
  characters?: CustomCharacter[]
  assets?: AssetItem[]
  onCreated: (id: string) => void
}

function MiniAvatarCard({
  character,
  assetUrls,
  roleTag,
  selected,
  onClick,
}: {
  character: CustomCharacter
  assetUrls: Record<string, string>
  roleTag?: string | null
  selected: boolean
  onClick: () => void
}) {
  const cfg = (character.config ?? {}) as Record<string, unknown>
  const accent = String(cfg.accent_color ?? '#F5C518')
  const html = useMemo(() => {
    const mockChar: Character = {
      id: character.id,
      rig_id: character.archetype as RigId,
      x: 0.5,
      y: 0.65,
      scale: 1,
      motion: 'talk',
      accessory: 'none',
      travel: 0,
      emotion: 'happy',
      sprite_asset_id: (cfg.sprite_asset_id as string | null) ?? null,
      avatar_config: { ...cfg, archetype: character.archetype },
    }
    return renderAvatarHtml(mockChar, assetUrls, 18, 12, false, false, 0, accent)
  }, [character, cfg, assetUrls, accent])

  return (
    <button
      type="button"
      onClick={onClick}
      className={`group relative flex w-36 shrink-0 flex-col items-center rounded-xl border p-2 text-left transition ${
        selected
          ? 'border-primary bg-primary/10 ring-2 ring-primary/35'
          : 'border-border bg-background/85 hover:border-primary/40 hover:bg-muted/40'
      }`}
    >
      {roleTag && (
        <span className="absolute right-1.5 top-1.5 z-10 rounded-full bg-primary px-1.5 py-0.5 text-[9px] font-bold text-primary-foreground shadow">
          {roleTag}
        </span>
      )}
      <div className="relative h-24 w-28 overflow-hidden rounded-lg bg-slate-900/85">
        <div
          style={{
            width: '280px',
            height: '380px',
            transform: 'scale(0.30) translate(42px, -30px)',
            transformOrigin: 'top left',
            pointerEvents: 'none',
          }}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </div>
      <p className="mt-1.5 line-clamp-1 w-full text-center text-[11px] font-semibold text-foreground">{character.name}</p>
      <p className="line-clamp-1 w-full text-center text-[10px] text-muted-foreground">
        {String(cfg.persona_bio || character.archetype)}
      </p>
    </button>
  )
}

export function NewProjectPage({ aiMode = 'OFFLINE', characters = [], assets = [], onCreated }: Props) {
  const [presets, setPresets] = useState<ChannelPreset[]>([])
  const [activePresetId, setActivePresetId] = useState<string>('')
  const [selectedNiche, setSelectedNiche] = useState<string>(TOPIC_CHIPS[0])
  const [seedIdea, setSeedIdea] = useState<string>('')
  const [preferredAspect, setPreferredAspect] = useState<'auto' | '16:9' | '9:16'>('auto')
  const [targetMinutes, setTargetMinutes] = useState<number | null>(null)
  const [showApOptions, setShowApOptions] = useState(false)
  const [apQuality, setApQuality] = useState<'draft_720p' | 'standard_1080p' | 'high_1080p'>('standard_1080p')
  const [apVisual, setApVisual] = useState<'web_evidence_hybrid' | 'web_plus_ai' | 'template_only' | 'ai_images'>('web_evidence_hybrid')
  const [apVoice, setApVoice] = useState<'edge_tts' | 'macos_say' | 'project'>('edge_tts')
  const [apIncludeShorts, setApIncludeShorts] = useState(false)
  const [apBusy, setApBusy] = useState(false)
  const [aiBusy, setAiBusy] = useState(false)
  const [aiMsg, setAiMsg] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [topic, setTopic] = useState('')
  const [channelName, setChannelName] = useState('ココロの研究室')
  const [stylePreset, setStylePreset] = useState('psychology_office')
  const [storyStyle, setStoryStyle] = useState<StoryStyle>('science_explainer')
  const [visualMode, setVisualMode] = useState<'hybrid' | 'stickman' | 'tachie'>('hybrid')
  const [rendererMode, setRendererMode] = useState<'v2_template' | 'v1_canvas'>('v2_template')
  const [styleBible, setStyleBible] = useState('Japanese modern flat anime illustration, crisp clean lineart, warm studio lighting, expressive atmosphere, no embedded text')
  const [aspect, setAspect] = useState<'16:9' | '9:16'>('16:9')
  const [targetSeconds, setTargetSeconds] = useState(180)
  const [dialogueMode, setDialogueMode] = useState<'single' | 'duo'>('single')
  const [hostCharId, setHostCharId] = useState<string>('char_vtuber_aoi')
  const [cohostCharId, setCohostCharId] = useState<string>('char_student_hinata')
  const [pickingSlot, setPickingSlot] = useState<'host' | 'cohost'>('host')
  const [sourceNotes, setSourceNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const assetUrls = useMemo(() => {
    const m: Record<string, string> = {}
    for (const a of assets) m[a.id] = `/api/assets/${a.id}/file`
    return m
  }, [assets])

  useEffect(() => {
    if (characters.length > 0) {
      if (!characters.some(c => c.id === hostCharId)) {
        setHostCharId(characters[0].id)
      }
      if (!characters.some(c => c.id === cohostCharId)) {
        const second = characters.find(c => c.id !== characters[0].id) ?? characters[0]
        setCohostCharId(second.id)
      }
    }
  }, [characters, hostCharId, cohostCharId])

  useEffect(() => {
    void api.listChannelPresets().then(r => setPresets(r.presets)).catch(() => { /* ignore */ })
  }, [])

  const applyIdea = (idea: ProjectIdea) => {
    setTitle(idea.title)
    setTopic(idea.topic)
    setChannelName(idea.channel_name)
    setStylePreset(idea.style_preset)
    setVisualMode(idea.visual_mode)
    setRendererMode(idea.renderer_mode)
    setAspect(idea.aspect)
    setTargetSeconds(idea.target_seconds)
    setDialogueMode(idea.dialogue_mode)
    setStyleBible(idea.style_bible)
    setSourceNotes(idea.source_notes || '')
  }

  const handleAiAutofill = async (autoCreate: boolean, bypassCache = false) => {
    const nicheText = selectedNiche.trim() || seedIdea.trim()
    if (!nicheText) {
      setErr('Hãy chọn một chủ đề hoặc nhập từ khóa ý tưởng.')
      return
    }
    setAiBusy(true)
    setErr(null)
    setAiMsg(null)
    try {
      const effectiveAspect = preferredAspect === 'auto'
        ? (nicheText.includes('9:16') || nicheText.toLowerCase().includes('shorts') ? '9:16' : null)
        : preferredAspect
      const res = await api.aiAutofillProject({
        niche: nicheText,
        seed_idea: seedIdea.trim(),
        aspect: effectiveAspect,
        target_seconds: targetMinutes !== null ? Math.max(15, Math.min(3600, Math.round(targetMinutes * 60))) : null,
        story_style: storyStyle,
        preset_id: activePresetId,
        host_character_id: hostCharId || null,
        cohost_character_id: dialogueMode === 'duo' ? (cohostCharId || null) : null,
        auto_create: autoCreate,
        bypass_cache: bypassCache,
      })
      applyIdea(res.idea)
      if (autoCreate && res.project) {
        onCreated(res.project.id)
        return
      }
      setAiMsg(
        `AI (${res.meta.model}) đã tự tạo tên dự án, tên kênh, kịch bản khung & Style Bible — bạn chỉ cần bấm "Tạo dự án & Mở Studio" hoặc chỉnh lại nếu muốn.`,
      )
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'AI chưa thể tạo tự động — kiểm tra CLI/Gemini ở Cài đặt')
    } finally {
      setAiBusy(false)
    }
  }

  const handleStartAutopilot = async () => {
    const nicheText = selectedNiche.trim() || seedIdea.trim()
    if (!nicheText) {
      setErr('Hãy chọn một chủ đề hoặc nhập từ khóa ý tưởng.')
      return
    }
    setApBusy(true)
    setErr(null)
    setAiMsg(null)
    try {
      const effectiveAspect = preferredAspect === 'auto'
        ? (nicheText.includes('9:16') || nicheText.toLowerCase().includes('shorts') ? '9:16' : null)
        : preferredAspect
      const res = await api.startAutopilot({
        niche: nicheText,
        seed_idea: seedIdea.trim(),
        aspect: effectiveAspect,
        target_seconds: targetMinutes !== null ? Math.max(15, Math.min(3600, Math.round(targetMinutes * 60))) : null,
        story_style: storyStyle,
        preset_id: activePresetId,
        host_character_id: hostCharId || null,
        cohost_character_id: dialogueMode === 'duo' ? (cohostCharId || null) : null,
        quality: apQuality,
        visual_strategy: apVisual,
        voice_mode: apVoice,
        include_shorts: apIncludeShorts,
      })
      onCreated(res.project.id)
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Không khởi chạy được Autopilot A → Z')
    } finally {
      setApBusy(false)
    }
  }

  const applyPreset = (p: ChannelPreset) => {
    setActivePresetId(p.id)
    setChannelName(p.channel_name)
    setVisualMode(p.visual_mode)
    setRendererMode(p.renderer_mode)
    setStyleBible(p.style_bible)
    setAspect(p.aspect)
    setDialogueMode(p.speakers.length >= 2 ? 'duo' : 'single')
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim() || !topic.trim()) {
      setErr('Vui lòng nhập Tên dự án và Chủ đề video.')
      return
    }
    setBusy(true)
    setErr(null)
    const speakers: SpeakerProfile[] = [
      {
        id: 'main',
        name: 'ケンジ',
        role: dialogueMode === 'duo' ? 'host' : 'narrator',
        engine: 'edge_tts',
        style_id: 3,
        voice_name: 'ja-JP-KeitaNeural',
        speaker_label: 'Edge Keita (Nam Nhật)',
        speed: 1.0,
        pitch: 0.0,
        intonation: 1.0,
        volume: 1.0,
      },
    ]
    if (dialogueMode === 'duo') {
      speakers.push({
        id: 'assistant',
        name: 'ミサキ',
        role: 'assistant',
        engine: 'edge_tts',
        style_id: 2,
        voice_name: 'ja-JP-NanamiNeural',
        speaker_label: 'Edge Nanami (Nữ Nhật)',
        speed: 1.0,
        pitch: 0.0,
        intonation: 1.0,
        volume: 1.0,
      })
    }

    try {
      const created = await api.createProject({
        title: title.trim(),
        topic: topic.trim(),
        channel_name: channelName.trim() || 'My JP Channel',
        style_preset: stylePreset,
        story_style: storyStyle,
        visual_mode: visualMode,
        renderer_mode: rendererMode,
        style_bible: styleBible,
        aspect,
        target_seconds: targetSeconds,
        source_notes: sourceNotes,
        host_character_id: hostCharId || null,
        cohost_character_id: dialogueMode === 'duo' ? (cohostCharId || null) : null,
        speakers,
      })
      onCreated(created.id)
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Không tạo được dự án')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <Stepper />

      {/* 1-CLICK TOPIC -> FULL PROJECT AUTOFILL */}
      <section className="space-y-4 rounded-2xl border border-primary/35 bg-gradient-to-br from-primary/10 via-card to-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 font-semibold">
              <Wand2 size={17} className="text-primary" /> Chỉ cần chọn chủ đề — AI tự tạo toàn bộ dự án
            </h2>
            <p className="text-xs text-muted-foreground">
              AI ({aiModeBadge(aiMode)}) sẽ tự đặt Tên dự án, Tên kênh Nhật, Ý tưởng Hook, Style Bible, Thời lượng và Giọng đọc cho bạn.
            </p>
          </div>
          {!isAiActive(aiMode) && (
            <a href="#settings" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-700 hover:bg-amber-500/20 dark:text-amber-300">
              Bật CLI Agent / Gemini ở Cài đặt
            </a>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {TOPIC_CHIPS.map(chip => {
            const active = selectedNiche === chip
            return (
              <button
                key={chip}
                type="button"
                onClick={() => setSelectedNiche(chip)}
                className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${active
                  ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                  : 'border-border bg-background hover:bg-muted'
                  }`}
              >
                {chip}
              </button>
            )
          })}
        </div>

        <div className="grid gap-3 md:grid-cols-[1fr_11rem]">
          <input
            type="text"
            value={seedIdea}
            onChange={e => setSeedIdea(e.target.value)}
            placeholder="Hoặc gõ ngách / từ khóa riêng của bạn (tùy chọn, vd: Vì sao người Nhật hay giữ im lặng trên tàu điện?)"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          />
          <select
            value={preferredAspect}
            onChange={e => setPreferredAspect(e.target.value as 'auto' | '16:9' | '9:16')}
            className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
          >
            <option value="auto">Khổ hình: AI tự chọn</option>
            <option value="16:9">16:9 (Video dài)</option>
            <option value="9:16">9:16 (Shorts)</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">Chiều sâu kể chuyện:</span>
          {STORY_STYLES.map(st => {
            const active = storyStyle === st.id
            return (
              <button
                key={st.id}
                type="button"
                title={st.hint}
                onClick={() => setStoryStyle(st.id)}
                className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                  active
                    ? 'border-primary bg-primary/15 text-primary'
                    : 'border-border bg-background hover:bg-muted'
                }`}
              >
                {st.label}
              </button>
            )
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">Thời lượng mục tiêu:</span>
          {([null, 1, 3, 8, 15, 30, 45, 60] as (number | null)[]).map(m => {
            const active = targetMinutes === m
            return (
              <button
                key={m === null ? 'auto' : m}
                type="button"
                onClick={() => {
                  setTargetMinutes(m)
                  if (m !== null) setTargetSeconds(m * 60)
                }}
                className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${active
                  ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                  : 'border-border bg-background hover:bg-muted'
                  }`}
              >
                {m === null ? 'AI tự chọn' : `${m} phút`}
              </button>
            )
          })}
          <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <span>Tùy chỉnh:</span>
            <input
              type="number"
              min={1}
              max={60}
              value={targetMinutes ?? ''}
              placeholder="phút"
              onChange={e => {
                const raw = e.target.value
                if (!raw) {
                  setTargetMinutes(null)
                  return
                }
                const mins = Math.max(1, Math.min(60, Number(raw) || 1))
                setTargetMinutes(mins)
                setTargetSeconds(mins * 60)
              }}
              className="w-16 rounded-lg border border-border bg-background px-2 py-1 text-xs text-foreground"
            />
            <span>phút</span>
          </label>
        </div>

        {/* UPFRONT VISUAL CHARACTER CAST PICKER (2.5D STUDIO ROSTER) */}
        {characters.length > 0 && (
          <div className="space-y-2.5 rounded-xl border border-border/80 bg-background/75 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                  <Users size={14} className="text-primary" /> Chọn Nhân vật Dẫn chuyện (2.5D Studio):
                </span>
                <button
                  type="button"
                  onClick={() => { setDialogueMode('single'); setPickingSlot('host') }}
                  className={`rounded-full border px-2.5 py-0.5 font-medium transition ${
                    dialogueMode === 'single' ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background hover:bg-muted'
                  }`}
                >
                  1 MC Dẫn chính
                </button>
                <button
                  type="button"
                  onClick={() => { setDialogueMode('duo'); setPickingSlot('cohost') }}
                  className={`rounded-full border px-2.5 py-0.5 font-medium transition ${
                    dialogueMode === 'duo' ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background hover:bg-muted'
                  }`}
                >
                  2 Nhân vật Đối thoại (掛け合い)
                </button>
                {dialogueMode === 'duo' && (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-muted px-2 py-0.5 text-[11px]">
                    Đang chọn:
                    <button
                      type="button"
                      onClick={() => setPickingSlot('host')}
                      className={`rounded px-1.5 py-0.5 font-semibold ${pickingSlot === 'host' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}
                    >
                      MC Chính
                    </button>
                    <button
                      type="button"
                      onClick={() => setPickingSlot('cohost')}
                      className={`rounded px-1.5 py-0.5 font-semibold ${pickingSlot === 'cohost' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}
                    >
                      Bạn dẫn
                    </button>
                  </span>
                )}
              </div>
              <a
                href="#characters"
                className="text-xs font-medium text-primary hover:underline"
              >
                + Thiết kế / AI tạo nhân vật riêng →
              </a>
            </div>
            <div className="flex gap-2.5 overflow-x-auto pb-1">
              {characters.map(ch => {
                const isHost = ch.id === hostCharId
                const isCohost = dialogueMode === 'duo' && ch.id === cohostCharId
                const roleTag = isHost && isCohost ? 'MC + Bạn dẫn' : isHost ? 'MC Chính' : isCohost ? 'Bạn dẫn' : null
                return (
                  <MiniAvatarCard
                    key={ch.id}
                    character={ch}
                    assetUrls={assetUrls}
                    roleTag={roleTag}
                    selected={isHost || isCohost}
                    onClick={() => {
                      if (dialogueMode === 'single' || pickingSlot === 'host') {
                        setHostCharId(ch.id)
                        if (dialogueMode === 'duo') setPickingSlot('cohost')
                      } else {
                        setCohostCharId(ch.id)
                      }
                    }}
                  />
                )
              })}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            disabled={apBusy || aiBusy || !isAiActive(aiMode)}
            onClick={() => void handleStartAutopilot()}
            className="shadow-sm"
          >
            <Rocket size={15} /> {apBusy ? 'Đang khởi chạy A → Z...' : 'Autopilot A → Z (1 nút ra Video)'}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={aiBusy || apBusy || !isAiActive(aiMode)}
            onClick={() => void handleAiAutofill(true, false)}
          >
            <Sparkles size={15} /> {aiBusy ? 'AI đang tạo dự án...' : 'AI Tự tạo & Mở Studio luôn'}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={aiBusy || apBusy || !isAiActive(aiMode)}
            onClick={() => void handleAiAutofill(false, false)}
          >
            <Wand2 size={15} /> AI Điền vào Form bên dưới
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={aiBusy || apBusy || !isAiActive(aiMode)}
            onClick={() => void handleAiAutofill(false, true)}
          >
            <RefreshCw size={14} /> Đổi ý tưởng khác
          </Button>
          <button
            type="button"
            onClick={() => setShowApOptions(v => !v)}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            Tùy chọn Autopilot {showApOptions ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
        </div>

        {showApOptions && (
          <div className="grid gap-3 rounded-xl border border-border bg-background/80 p-3 text-xs sm:grid-cols-4">
            <label className="space-y-1">
              <span className="font-medium">Chất lượng xuất video</span>
              <select
                value={apQuality}
                onChange={e => setApQuality(e.target.value as 'draft_720p' | 'standard_1080p' | 'high_1080p')}
                className="w-full rounded-lg border border-border bg-background px-2 py-1.5"
              >
                <option value="standard_1080p">Standard 1080p · 30fps (Chuẩn)</option>
                <option value="draft_720p">Draft Nháp 720p · 24fps (Nhanh)</option>
                <option value="high_1080p">Master 1080p · CRF 17 (Nét cao)</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-medium">Nguồn hình ảnh</span>
              <select
                value={apVisual}
                onChange={e => setApVisual(e.target.value as 'web_evidence_hybrid' | 'web_plus_ai' | 'template_only' | 'ai_images')}
                className="w-full rounded-lg border border-border bg-background px-2 py-1.5"
              >
                <option value="web_evidence_hybrid">Tư liệu Ảnh Ví dụ Thực tế 0đ (An toàn Bản quyền) + Infographic</option>
                <option value="web_plus_ai">Kết hợp Ảnh Tư liệu Thực tế + Ảnh AI Minh họa</option>
                <option value="template_only">Chỉ Template 2D/3D + Nhân vật sống (Offline 0đ)</option>
                <option value="ai_images">Chỉ Ảnh nền AI (Gemini Image)</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-medium">Giọng đọc Nhật</span>
              <select
                value={apVoice}
                onChange={e => setApVoice(e.target.value as 'edge_tts' | 'macos_say' | 'project')}
                className="w-full rounded-lg border border-border bg-background px-2 py-1.5"
              >
                <option value="edge_tts">Edge Neural TTS (Miễn phí, Online)</option>
                <option value="macos_say">macOS Say (Offline 100%)</option>
                <option value="project">Giữ cài đặt mặc định</option>
              </select>
            </label>
            <label className="flex items-center gap-2 pt-5">
              <input
                type="checkbox"
                checked={apIncludeShorts}
                onChange={e => setApIncludeShorts(e.target.checked)}
              />
              <span>Tự cắt thêm 1 clip Shorts 9:16</span>
            </label>
          </div>
        )}

        {aiMsg && <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">{aiMsg}</p>}
      </section>

      {presets.length > 0 && (
        <section className="space-y-3 rounded-2xl border border-border bg-card p-5">
          <div className="flex items-center gap-2">
            <Sparkles size={16} className="text-primary" />
            <h2 className="text-sm font-semibold">Chọn nhanh Format Kênh Nhật chuẩn 1-Click (MulmoScript Style)</h2>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
            {presets.map(p => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p)}
                className={`space-y-1 rounded-xl border p-3 text-left text-xs transition ${activePresetId === p.id ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted/40'
                  }`}
              >
                <span className="inline-block rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary">{p.badge}</span>
                <p className="font-semibold">{p.name}</p>
                <p className="line-clamp-2 text-[11px] text-muted-foreground">{p.description}</p>
              </button>
            ))}
          </div>
        </section>
      )}

      <form onSubmit={handleSubmit} className="space-y-4 rounded-2xl border border-border bg-card p-6">
        <h2 className="font-semibold">Tạo dự án video tiếng Nhật mới</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span className="font-medium">Tên dự án *</span>
            <input type="text" required value={title} onChange={e => setTitle(e.target.value)}
              placeholder="Ví dụ: Tập 01 - Hiệu ứng Zeigarnik nơi công sở"
              className="w-full rounded-lg border border-border bg-background px-3 py-2" />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Tên kênh (hiển thị góc video / thumbnail)</span>
            <input type="text" lang="ja" value={channelName} onChange={e => setChannelName(e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2" />
          </label>
        </div>

        <label className="block space-y-1 text-sm">
          <span className="font-medium">Chủ đề & Ý tưởng chính (tiếng Việt hoặc Nhật) *</span>
          <textarea rows={3} required value={topic} onChange={e => setTopic(e.target.value)}
            placeholder="Ví dụ: Giải thích vì sao nhân viên Nhật hay stress tối Chủ nhật và 3 cách viết ra giấy giúp giảm lo âu..."
            className="w-full rounded-lg border border-border bg-background px-3 py-2" />
        </label>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1 text-sm">
            <span className="font-medium">Engine dựng hình</span>
            <select value={rendererMode} onChange={e => setRendererMode(e.target.value as 'v2_template' | 'v1_canvas')}
              className="w-full rounded-lg border border-border bg-background px-3 py-2">
              <option value="v2_template">v2 Pro Template (Khuyên dùng)</option>
              <option value="v1_canvas">v1 Canvas Stickman</option>
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Phong cách nhân vật</span>
            <select value={visualMode} onChange={e => setVisualMode(e.target.value as 'hybrid' | 'stickman' | 'tachie')}
              className="w-full rounded-lg border border-border bg-background px-3 py-2">
              <option value="hybrid">Hybrid (Stickman + Tachie + Ảnh AI)</option>
              <option value="tachie">Tachie 2D + Ảnh nền</option>
              <option value="stickman">Stickman / Vector</option>
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Định dạng khung hình</span>
            <select value={aspect} onChange={e => setAspect(e.target.value as '16:9' | '9:16')}
              className="w-full rounded-lg border border-border bg-background px-3 py-2">
              <option value="16:9">16:9 (Video dài)</option>
              <option value="9:16">9:16 (Shorts)</option>
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Thời lượng mục tiêu (giây · ≈ {(targetSeconds / 60).toFixed(1)} phút)</span>
            <input type="number" min={15} max={3600} value={targetSeconds} onChange={e => setTargetSeconds(Math.max(15, Math.min(3600, Number(e.target.value) || 180)))}
              className="w-full rounded-lg border border-border bg-background px-3 py-2" />
          </label>
        </div>

        <label className="block space-y-1 text-sm">
          <span className="font-medium">Style Bible (khóa phong cách tranh AI đồng nhất cả video)</span>
          <input type="text" value={styleBible} onChange={e => setStyleBible(e.target.value)}
            className="w-full rounded-lg border border-border bg-background px-3 py-2" />
        </label>

        <div className="grid gap-4 md:grid-cols-3">
          <label className="space-y-1 text-sm">
            <span className="font-medium">Lĩnh vực</span>
            <select value={stylePreset} onChange={e => setStylePreset(e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2">
              <option value="psychology_office">Tâm lý học / Công sở</option>
              <option value="science_weather">Khoa học / Thiên tai</option>
              <option value="storytelling">Kể chuyện / Bài học</option>
              <option value="tech_business">Công nghệ / Kinh doanh</option>
              <option value="custom">Tự do (Linh hoạt)</option>
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Số nhân vật lồng tiếng</span>
            <select value={dialogueMode} onChange={e => setDialogueMode(e.target.value as 'single' | 'duo')}
              className="w-full rounded-lg border border-border bg-background px-3 py-2">
              <option value="single">1 giọng đọc (Narrator)</option>
              <option value="duo">2 nhân vật đối thoại (掛け合い)</option>
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Nguồn tham khảo (tùy chọn)</span>
            <input type="text" value={sourceNotes} onChange={e => setSourceNotes(e.target.value)}
              placeholder="Link bài báo, DOI, số liệu thật..."
              className="w-full rounded-lg border border-border bg-background px-3 py-2" />
          </label>
        </div>

        {err && <p className="text-sm text-red-500">{err}</p>}
        <Button type="submit" disabled={busy}><Plus size={16} /> {busy ? 'Đang tạo...' : 'Tạo dự án & Mở Studio'}</Button>
      </form>
    </div>
  )
}
