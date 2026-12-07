import { Check, ChevronDown, ChevronUp, Film, Lightbulb, Plus, RefreshCw, Rocket, Sparkles, Users, Wand2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { renderAvatarHtml } from '../../../renderer/v2/characters'
import { VISUAL_THEME_LIST } from '../../../renderer/v2/themes'
import type { Character, CharacterRenderStyle, RigId, VisualThemeId } from '../../../renderer/types'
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
  type TopicIdeaSuggestion,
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

const FEATURED_GENRE_CHIPS: { id: VisualThemeId; label: string }[] = [
  { id: 'auto', label: '🎲 Tự đổi mới mỗi video (Auto 18 thể loại)' },
  { id: 'vintage_16mm_film', label: '🎞️ Vintage Phim nhựa 16mm' },
  { id: 'retro_press_archive', label: '📰 Báo cổ Halftone' },
  { id: 'vhs_90s_analog', label: '📼 Retro VHS 90s' },
  { id: 'ghibli_watercolor_storybook', label: '🎨 Màu nước Storybook' },
  { id: 'noir_detective_cinema', label: '🕵️‍♂️ Noir Điện ảnh' },
  { id: 'ukiyoe_washi_japan', label: '🏯 Washi Nhật Bản' },
  { id: 'blueprint_engineering', label: '📐 Blueprint Kỹ thuật' },
  { id: 'chalkboard_classroom', label: '🖍️ Bảng phấn Cổ điển' },
  { id: 'kurzgesagt_cosmic', label: '🌌 Khoa học Vũ trụ' },
  { id: 'vox_editorial_paper', label: '📊 Vox Editorial' },
]

function MiniAvatarCard({
  character,
  assetUrls,
  renderStyle,
  roleTag,
  selected,
  onClick,
}: {
  character: CustomCharacter
  assetUrls: Record<string, string>
  renderStyle: CharacterRenderStyle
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
      avatar_config: { ...cfg, archetype: character.archetype, render_style: renderStyle },
      framing: 'vtuber_bust',
      render_style: renderStyle,
    }
    return renderAvatarHtml(mockChar, assetUrls, 18, 30, false, false, 0, accent)
  }, [character, cfg, assetUrls, accent, renderStyle])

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
      <div className="relative flex h-24 w-28 items-end justify-center overflow-hidden rounded-lg bg-slate-900/85">
        <div
          style={{
            transform: 'scale(0.31)',
            transformOrigin: 'bottom center',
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
  const [cohostCharId, setCohostCharId] = useState<string>('')
  const [charRenderStyle, setCharRenderStyle] = useState<CharacterRenderStyle>('2d')
  const [selectedVisualTheme, setSelectedVisualTheme] = useState<VisualThemeId>('auto')
  const [pickingSlot, setPickingSlot] = useState<'host' | 'cohost'>('host')
  const [sourceNotes, setSourceNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  // AI 10-Idea Brainstormer per Topic
  const [ideaSuggestions, setIdeaSuggestions] = useState<TopicIdeaSuggestion[]>([])
  const [ideasNicheLabel, setIdeasNicheLabel] = useState<string>('')
  const [selectedIdeaId, setSelectedIdeaId] = useState<string | null>(null)
  const [ideasBusy, setIdeasBusy] = useState(false)
  const [ideasModel, setIdeasModel] = useState<string | null>(null)
  const [ideasErr, setIdeasErr] = useState<string | null>(null)
  const [refreshNonce, setRefreshNonce] = useState(0)
  const ideasCacheRef = useRef<Record<string, { ideas: TopicIdeaSuggestion[]; model: string }>>({})
  const seenTitlesRef = useRef<Record<string, string[]>>({})
  const ideaReqSeqRef = useRef(0)

  const assetUrls = useMemo(() => {
    const m: Record<string, string> = {}
    for (const a of assets) m[a.id] = `/api/assets/${a.id}/file`
    return m
  }, [assets])

  useEffect(() => {
    if (characters.length > 0 && !characters.some(c => c.id === hostCharId)) {
      setHostCharId(characters[0].id)
    }
  }, [characters, hostCharId])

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
    setDialogueMode('single')
    setCohostCharId('')
    setStyleBible(idea.style_bible)
    setSourceNotes(idea.source_notes || '')
  }

  const fetchTopicIdeas = async (nicheValue: string, options?: { refresh?: boolean; styleOverride?: StoryStyle }) => {
    const cleanNiche = nicheValue.trim()
    if (!cleanNiche || !isAiActive(aiMode)) return
    const activeStyle = options?.styleOverride ?? storyStyle
    const isRefresh = Boolean(options?.refresh)
    const cacheKey = `${cleanNiche}::${activeStyle}::${preferredAspect}`

    if (!isRefresh && ideasCacheRef.current[cacheKey]) {
      const hit = ideasCacheRef.current[cacheKey]
      setIdeaSuggestions(hit.ideas)
      setIdeasNicheLabel(cleanNiche)
      setIdeasModel(hit.model)
      setIdeasErr(null)
      setSelectedIdeaId(null)
      return
    }

    const reqId = ++ideaReqSeqRef.current
    setIdeasBusy(true)
    setIdeasErr(null)
    setIdeasNicheLabel(cleanNiche)
    setSelectedIdeaId(null)

    const nextNonce = isRefresh ? refreshNonce + 1 : 0
    if (isRefresh) setRefreshNonce(nextNonce)
    const prevSeen = isRefresh ? (seenTitlesRef.current[cleanNiche] ?? []) : []

    try {
      const effectiveAspect = preferredAspect === 'auto'
        ? (cleanNiche.includes('9:16') || cleanNiche.toLowerCase().includes('shorts') ? '9:16' : null)
        : preferredAspect
      const res = await api.suggestTopicIdeas({
        niche: cleanNiche,
        story_style: activeStyle,
        aspect: effectiveAspect,
        count: 10,
        exclude_titles: prevSeen.slice(-25),
        refresh_nonce: nextNonce,
        bypass_cache: isRefresh,
      })
      if (reqId !== ideaReqSeqRef.current) return
      setIdeaSuggestions(res.ideas)
      setIdeasModel(res.meta.model)
      ideasCacheRef.current[cacheKey] = { ideas: res.ideas, model: res.meta.model }
      const mergedSeen = [...prevSeen, ...res.ideas.map(it => it.title_vi)].slice(-35)
      seenTitlesRef.current[cleanNiche] = mergedSeen
    } catch (e2) {
      if (reqId !== ideaReqSeqRef.current) return
      setIdeasErr(e2 instanceof Error ? e2.message : 'Chưa thể gọi AI gợi ý 10 nội dung — kiểm tra CLI/Gemini ở Cài đặt')
    } finally {
      if (reqId === ideaReqSeqRef.current) setIdeasBusy(false)
    }
  }

  const handlePickNicheChip = (chip: string) => {
    setSelectedNiche(chip)
    setSelectedIdeaId(null)
    if (isAiActive(aiMode)) {
      void fetchTopicIdeas(chip, { refresh: false })
    }
  }

  const handleSelectIdeaCard = (idea: TopicIdeaSuggestion) => {
    setSelectedIdeaId(idea.id)
    const promptVal = (idea.seed_prompt || `${idea.title_vi} — ${idea.hook_vi}`).trim()
    setSeedIdea(promptVal)
    setTitle(idea.title_vi)
    setTopic(`${idea.title_vi}\n${idea.hook_vi}${idea.title_ja ? `\n(JP: ${idea.title_ja})` : ''}`)
    if (targetMinutes === null && idea.estimated_minutes >= 1) {
      setTargetSeconds(idea.estimated_minutes * 60)
    }
    setAiMsg(`Đã chọn ý tưởng "${idea.title_vi}" — bấm "Autopilot A → Z" hoặc "Tạo dự án & Mở Studio" ngay!`)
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
        cohost_character_id: dialogueMode === 'duo' && cohostCharId ? cohostCharId : null,
        character_render_style: charRenderStyle,
        visual_theme: selectedVisualTheme !== 'auto' ? selectedVisualTheme : null,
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

  const handleStartAutopilot = async (seedOverride?: string) => {
    const nicheText = selectedNiche.trim() || (seedOverride ?? seedIdea).trim()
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
        seed_idea: (seedOverride ?? seedIdea).trim(),
        aspect: effectiveAspect,
        target_seconds: targetMinutes !== null ? Math.max(15, Math.min(3600, Math.round(targetMinutes * 60))) : null,
        story_style: storyStyle,
        preset_id: activePresetId,
        host_character_id: hostCharId || null,
        cohost_character_id: dialogueMode === 'duo' && cohostCharId ? cohostCharId : null,
        character_render_style: charRenderStyle,
        visual_theme: selectedVisualTheme !== 'auto' ? selectedVisualTheme : null,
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
    setDialogueMode('single')
    setCohostCharId('')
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
                onClick={() => handlePickNicheChip(chip)}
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

        {/* AI 10 TOPIC IDEAS BRAINSTORMER */}
        <div className="space-y-3 rounded-xl border border-border/80 bg-background/80 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                <Lightbulb size={15} className="text-amber-500" />
                Gợi ý 10 nội dung cuốn hút cho: <span className="text-primary">{ideasNicheLabel || selectedNiche}</span>
              </span>
              {ideasModel && (
                <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                  {ideasModel}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={ideasBusy || !isAiActive(aiMode)}
                onClick={() => void fetchTopicIdeas(selectedNiche, { refresh: ideaSuggestions.length > 0 })}
              >
                <RefreshCw size={13} className={ideasBusy ? 'animate-spin' : ''} />
                {ideasBusy
                  ? 'AI đang nghĩ 10 nội dung...'
                  : ideaSuggestions.length > 0
                    ? 'Làm mới 10 ý tưởng khác'
                    : 'AI Gợi ý 10 nội dung ngay'}
              </Button>
            </div>
          </div>

          {ideasErr && (
            <p className="rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-400">
              {ideasErr}
            </p>
          )}

          {ideasBusy && (
            <div className="grid gap-2 sm:grid-cols-2">
              {Array.from({ length: 10 }, (_, idx) => (
                <div
                  key={idx}
                  className="h-20 animate-pulse rounded-xl border border-border/70 bg-muted/50 p-3"
                />
              ))}
            </div>
          )}

          {!ideasBusy && ideaSuggestions.length === 0 && !ideasErr && (
            <p className="text-xs text-muted-foreground">
              {isAiActive(aiMode)
                ? 'Bấm vào bất kỳ chủ đề nào ở trên (hoặc bấm "AI Gợi ý 10 nội dung ngay") để AI lên ngay 10 ý tưởng video Nhật hút người xem cho bạn chọn.'
                : 'Hãy bật CLI Agent (Claude / AGY / Codex) hoặc Gemini API ở mục Cài đặt để AI tự gợi ý 10 nội dung theo chủ đề.'}
            </p>
          )}

          {!ideasBusy && ideaSuggestions.length > 0 && (
            <div className="grid gap-2.5 sm:grid-cols-2">
              {ideaSuggestions.map((idea, idx) => {
                const isSelected = selectedIdeaId === idea.id
                return (
                  <div
                    key={`${idea.id}-${idx}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleSelectIdeaCard(idea)}
                    onKeyDown={e => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        handleSelectIdeaCard(idea)
                      }
                    }}
                    className={`group flex cursor-pointer flex-col justify-between gap-1.5 rounded-xl border p-3 text-left transition ${
                      isSelected
                        ? 'border-primary bg-primary/10 ring-2 ring-primary/30'
                        : 'border-border bg-card/85 hover:border-primary/45 hover:bg-muted/35'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
                        <div className="flex items-center gap-1.5">
                          <span className={`inline-flex h-5 min-w-5 items-center justify-center rounded-md px-1 font-mono font-bold ${isSelected ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground'}`}>
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-700 dark:text-amber-300">
                            {idea.angle_tag}
                          </span>
                          <span className="text-muted-foreground">~{idea.estimated_minutes}p</span>
                        </div>
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                          CTR {idea.ctr_score}
                        </span>
                      </div>
                      <p className="text-xs font-semibold leading-snug text-foreground">{idea.title_vi}</p>
                      <p className="line-clamp-1 text-[11px] font-medium text-primary/90" lang="ja">{idea.title_ja}</p>
                      {idea.hook_vi && (
                        <p className="line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">{idea.hook_vi}</p>
                      )}
                    </div>

                    {isSelected && (
                      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-primary/20 pt-2">
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary">
                          <Check size={13} /> Đã chọn nội dung này
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          disabled={apBusy || aiBusy || !isAiActive(aiMode)}
                          onClick={e => {
                            e.stopPropagation()
                            void handleStartAutopilot((idea.seed_prompt || idea.title_vi).trim())
                          }}
                          className="h-7 px-2.5 text-[11px]"
                        >
                          <Rocket size={12} /> Chạy Autopilot A → Z ngay
                        </Button>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="grid gap-2.5 md:grid-cols-[1fr_auto_11rem]">
          <input
            type="text"
            value={seedIdea}
            onChange={e => setSeedIdea(e.target.value)}
            placeholder="Hoặc gõ ngách / từ khóa riêng của bạn (tùy chọn, vd: Vì sao người Nhật hay giữ im lặng trên tàu điện?)"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          />
          <Button
            type="button"
            variant="outline"
            disabled={ideasBusy || !isAiActive(aiMode) || !seedIdea.trim()}
            onClick={() => {
              const custom = seedIdea.trim()
              setSelectedNiche(custom)
              void fetchTopicIdeas(custom, { refresh: true })
            }}
            title="Dùng từ khóa bạn vừa gõ để AI gợi ý 10 nội dung riêng"
          >
            <Lightbulb size={14} /> Gợi ý 10 ý từ từ khóa này
          </Button>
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

        {/* 18 VIDEO GENRES & AESTHETIC STYLES (VINTAGE / RETRO / NOIR / WASHI / MODERN) */}
        <div className="space-y-2 rounded-xl border border-border/80 bg-background/75 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
              <Film size={14} className="text-primary" /> Thể loại & Phong cách Thẩm mỹ Video (18 Phong cách):
            </span>
            <select
              value={selectedVisualTheme}
              onChange={e => setSelectedVisualTheme(e.target.value as VisualThemeId)}
              className="rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-medium"
            >
              <option value="auto">🎲 Tự đổi phong cách mới mỗi video (Auto 18 thể loại)</option>
              {VISUAL_THEME_LIST.map(th => (
                <option key={th.id} value={th.id}>{th.label}</option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {FEATURED_GENRE_CHIPS.map(g => (
              <button
                key={g.id}
                type="button"
                onClick={() => setSelectedVisualTheme(g.id)}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                  selectedVisualTheme === g.id
                    ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                    : 'border-border bg-background hover:border-primary/40 hover:bg-muted'
                }`}
              >
                {g.label}
              </button>
            ))}
          </div>
        </div>

        {/* UPFRONT VISUAL CHARACTER CAST PICKER (SINGLE-HOST DEFAULT + 2D / 3D SELECTABLE) */}
        {characters.length > 0 && (
          <div className="space-y-2.5 rounded-xl border border-border/80 bg-background/75 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                  <Users size={14} className="text-primary" /> Nhân vật Dẫn chuyện (Chỉ dùng 1 MC gọn đẹp):
                </span>
                <div className="inline-flex items-center rounded-full border border-primary/40 bg-muted/60 p-0.5">
                  <button
                    type="button"
                    onClick={() => setCharRenderStyle('2d')}
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold transition ${
                      charRenderStyle === '2d' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    🎨 Dạng 2D Anime
                  </button>
                  <button
                    type="button"
                    onClick={() => setCharRenderStyle('3d')}
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold transition ${
                      charRenderStyle === '3d' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    🧊 Dạng 3D Stylized
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => { setDialogueMode('single'); setCohostCharId(''); setPickingSlot('host') }}
                  className={`rounded-full border px-2.5 py-0.5 font-medium transition ${
                    dialogueMode === 'single' ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-border bg-background hover:bg-muted'
                  }`}
                >
                  ✓ Chỉ 1 Nhân vật (Mặc định)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDialogueMode('duo')
                    if (!cohostCharId && characters.length > 1) {
                      const alt = characters.find(c => c.id !== hostCharId)
                      if (alt) setCohostCharId(alt.id)
                    }
                    setPickingSlot('cohost')
                  }}
                  className={`rounded-full border px-2.5 py-0.5 font-medium transition ${
                    dialogueMode === 'duo' ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background text-muted-foreground hover:bg-muted'
                  }`}
                >
                  Tùy chọn 2 Nhân vật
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
                + Thiết kế / AI tạo nhân vật 2D·3D riêng →
              </a>
            </div>
            <div className="flex gap-2.5 overflow-x-auto pb-1">
              {characters.map(ch => {
                const isHost = ch.id === hostCharId
                const isCohost = dialogueMode === 'duo' && ch.id === cohostCharId
                const roleTag = isHost && isCohost ? 'MC + Bạn dẫn' : isHost ? `MC (${charRenderStyle.toUpperCase()})` : isCohost ? 'Bạn dẫn' : null
                return (
                  <MiniAvatarCard
                    key={ch.id}
                    character={ch}
                    assetUrls={assetUrls}
                    renderStyle={charRenderStyle}
                    roleTag={roleTag}
                    selected={isHost || isCohost}
                    onClick={() => {
                      const chCfg = (ch.config ?? {}) as Record<string, unknown>
                      if (chCfg.render_style === '3d') setCharRenderStyle('3d')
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
