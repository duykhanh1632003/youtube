import { MessageSquarePlus, Plus, Save, Sparkles, Trash2, Upload, Users, Wand2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { renderAvatarHtml } from '../../../renderer/v2/characters'
import type { Character, CharacterFraming, CharacterRenderStyle, Emotion, Motion, RigId } from '../../../renderer/types'
import { api } from '../api'
import { Button } from '../components/ui/button'
import { aiModeBadge, isAiActive, type AiMode, type AssetItem, type CustomCharacter } from '../studioTypes'

interface Props {
  characters: CustomCharacter[]
  assets: AssetItem[]
  aiMode: AiMode
  onReload: () => void
}

const ARCHETYPES: { id: CustomCharacter['archetype']; label: string }[] = [
  { id: 'vtuber_anime', label: '✨ Anime VTuber 2.5D Cel-Shaded (Studio Mới · Khuyên dùng)' },
  { id: 'sensei_scholar', label: '🎓 Giáo sư / Bác sĩ / Chuyên gia Trí thức 2.5D' },
  { id: 'anime_chibi', label: 'Anime Chibi Nhật 2.5D' },
  { id: 'mascot_cat', label: 'Mascot Thú cưng 2.5D (Mèo / Shiba / Gấu / Cú)' },
  { id: 'business_flat', label: 'Editorial Host / Chuyên gia (Kiểu Vox / Kurzgesagt)' },
  { id: 'cyber_bot', label: '3D Cyber Bot / Hologram AI Host' },
  { id: 'ai_svg_rig', label: 'AI Vector SVG Độc bản (Có khớp cử động)' },
  { id: 'tachie_v1', label: 'Tự tạo từ Ảnh PNG / Multi-Expression' },
  { id: 'stickman_v1', label: 'Stickman Vector Cổ điển' },
]
const OUTFIT_STYLES = [
  { id: 'blazer', label: 'Blazer MC / Academy' },
  { id: 'lab_coat', label: 'Áo Blouse Khoa học / Bác sĩ' },
  { id: 'cardigan', label: 'Áo Cardigan Đời sống Ấm áp' },
  { id: 'suit', label: 'Vest Công sở / Chuyên gia' },
  { id: 'hoodie', label: 'Hoodie Tech / Coder' },
  { id: 'seifuku', label: 'Đồng phục Học sinh Nhật' },
  { id: 'kimono', label: 'Kimono / Hakama Lịch sử' },
  { id: 'casual', label: 'Áo thường ngày' },
  { id: 'apron', label: 'Tạp dề Đời sống' },
  { id: 'astronaut', label: 'Phi hành gia Khoa học' },
  { id: 'detective', label: 'Áo Thám tử' },
]
const HAND_PROPS = [
  { id: 'none', label: 'Tay không' },
  { id: 'pointer', label: 'Que chỉ bảng' },
  { id: 'flask', label: 'Ống nghiệm Lab' },
  { id: 'coffee', label: 'Ly cà phê nóng' },
  { id: 'magnifier', label: 'Kính lúp điều tra' },
  { id: 'book', label: 'Quyển sách' },
  { id: 'clipboard', label: 'Bảng kẹp hồ sơ' },
  { id: 'mic', label: 'Micro thu âm' },
  { id: 'tablet', label: 'Máy tính bảng' },
  { id: 'phone', label: 'Smartphone' },
  { id: 'stopwatch', label: 'Đồng hồ bấm giờ' },
]

export function CharactersPage({ characters, assets, aiMode, onReload }: Props) {
  const [selectedId, setSelectedId] = useState<string>('')
  const [name, setName] = useState('Nhân vật mới')
  const [archetype, setArchetype] = useState<CustomCharacter['archetype']>('vtuber_anime')
  const [renderStyle, setRenderStyle] = useState<CharacterRenderStyle>('2d')
  const [hairStyle, setHairStyle] = useState('bob')
  const [hairColor, setHairColor] = useState('#1E293B')
  const [skinColor, setSkinColor] = useState('#FFE4D1')
  const [outfitStyle, setOutfitStyle] = useState('blazer')
  const [outfitColor, setOutfitColor] = useState('#F5C518')
  const [accentColor, setAccentColor] = useState('#EF4444')
  const [eyeColor, setEyeColor] = useState('#3B82F6')
  const [eyeStyle, setEyeStyle] = useState<'anime' | 'round'>('anime')
  const [facialDetail, setFacialDetail] = useState('blush')
  const [accessory, setAccessory] = useState<'none' | 'glasses' | 'tie' | 'bowtie' | 'ribbon' | 'headphones' | 'hat'>('ribbon')
  const [handProp, setHandProp] = useState('pointer')
  const [species, setSpecies] = useState('cat')
  const [recommendedVoice, setRecommendedVoice] = useState('ja-JP-KeitaNeural')
  const [personaBio, setPersonaBio] = useState('')
  const [speechStyle, setSpeechStyle] = useState('')
  const [catchphraseJa, setCatchphraseJa] = useState('')
  const [customSvgParts, setCustomSvgParts] = useState<Record<string, string> | undefined>(undefined)
  const [spriteId, setSpriteId] = useState<string | null>(null)
  const [blinkId, setBlinkId] = useState<string | null>(null)
  const [mouthId, setMouthId] = useState<string | null>(null)
  const [exprSprites, setExprSprites] = useState<Record<string, string>>({})

  const [aiPrompt, setAiPrompt] = useState('Giáo sư thần kinh học Nhật Bản 45 tuổi hiền hậu, tóc gọn, mặc áo blouse lab trắng, đeo kính tròn, cầm ống nghiệm')
  const [refineText, setRefineText] = useState('')
  const [testSpeak, setTestSpeak] = useState(true)
  const [previewEmotion, setPreviewEmotion] = useState<Emotion>('happy')
  const [previewMotion, setPreviewMotion] = useState<Motion>('talk')
  const [previewFraming, setPreviewFraming] = useState<CharacterFraming>('vtuber_bust')
  const [frameTick, setFrameTick] = useState(0)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    const t = window.setInterval(() => setFrameTick(v => v + 1), 33)
    return () => window.clearInterval(t)
  }, [])

  const applyConfigToForm = (cfgRaw: Record<string, unknown>, charArchetype: CustomCharacter['archetype'], charName?: string, charId?: string) => {
    const cfg = (cfgRaw ?? {}) as Record<string, unknown>
    if (charId !== undefined) setSelectedId(charId)
    if (charName !== undefined) setName(charName)
    setArchetype(charArchetype)
    setRenderStyle(cfg.render_style === '3d' ? '3d' : '2d')
    setHairStyle(String(cfg.hair_style ?? 'bob'))
    setHairColor(String(cfg.hair_color ?? '#1E293B'))
    setSkinColor(String(cfg.skin_color ?? '#FFE4D1'))
    setOutfitStyle(String(cfg.outfit_style ?? 'blazer'))
    setOutfitColor(String(cfg.outfit_color ?? '#3B82F6'))
    setAccentColor(String(cfg.accent_color ?? '#F5C518'))
    setEyeColor(String(cfg.eye_color ?? '#3B82F6'))
    setEyeStyle(cfg.eye_style === 'round' ? 'round' : 'anime')
    setFacialDetail(String(cfg.facial_detail ?? 'blush'))
    setAccessory((String(cfg.accessory ?? 'none')) as typeof accessory)
    setHandProp(String(cfg.hand_prop ?? 'none'))
    setSpecies(String(cfg.species ?? 'cat'))
    setRecommendedVoice(String(cfg.recommended_voice ?? 'ja-JP-KeitaNeural'))
    setPersonaBio(String(cfg.persona_bio ?? ''))
    setSpeechStyle(String(cfg.speech_style ?? ''))
    setCatchphraseJa(String(cfg.catchphrase_ja ?? ''))
    setCustomSvgParts((cfg.custom_svg_parts as Record<string, string> | undefined) ?? undefined)
    setSpriteId((cfg.sprite_asset_id as string | null) ?? null)
    setBlinkId((cfg.blink_asset_id as string | null) ?? null)
    setMouthId((cfg.mouth_open_asset_id as string | null) ?? null)
    setExprSprites((cfg.expression_sprites as Record<string, string> | undefined) ?? {})
  }

  const loadCharacterIntoForm = (c: CustomCharacter) => {
    applyConfigToForm((c.config ?? {}) as Record<string, unknown>, c.archetype, c.name, c.id)
  }

  useEffect(() => {
    if (!selectedId && characters.length > 0) {
      loadCharacterIntoForm(characters[0])
    }
  }, [characters, selectedId])

  const assetUrls = useMemo(() => {
    const m: Record<string, string> = {}
    for (const a of assets) m[a.id] = `/api/assets/${a.id}/file`
    return m
  }, [assets])

  const previewHtml = useMemo(() => {
    const mockChar: Character = {
      id: 'preview',
      rig_id: archetype as RigId,
      x: 0.5,
      y: 0.6,
      scale: 0.9,
      motion: previewMotion,
      accessory: accessory as Character['accessory'],
      travel: 0,
      emotion: previewEmotion,
      framing: previewFraming,
      render_style: renderStyle,
      sprite_asset_id: spriteId,
      blink_asset_id: blinkId,
      mouth_open_asset_id: mouthId,
      expression_sprites: exprSprites,
      avatar_config: {
        archetype,
        render_style: renderStyle,
        hair_style: hairStyle,
        hair_color: hairColor,
        skin_color: skinColor,
        outfit_style: outfitStyle,
        outfit_color: outfitColor,
        accent_color: accentColor,
        eye_color: eyeColor,
        eye_style: eyeStyle,
        facial_detail: facialDetail,
        accessory,
        hand_prop: handProp,
        species,
        custom_svg_parts: customSvgParts,
      },
    }
    const demoPhrase = 'こんにちは！今日は脳と心の不思議な仕組みを楽しく解説しますね！'
    const amp = testSpeak ? (0.28 + 0.52 * (0.5 + 0.5 * Math.sin(frameTick * 0.24))) : 0
    const phraseProg = (frameTick % 120) / 120
    return renderAvatarHtml(mockChar, assetUrls, frameTick, 30, testSpeak, false, amp, accentColor, 150, demoPhrase, undefined, phraseProg)
  }, [archetype, renderStyle, hairStyle, hairColor, skinColor, outfitStyle, outfitColor, accentColor, eyeColor, eyeStyle, facialDetail, accessory, handProp, species, customSvgParts, spriteId, blinkId, mouthId, exprSprites, previewEmotion, previewMotion, previewFraming, testSpeak, frameTick, assetUrls])

  const handleSave = async (asNew = false) => {
    if (!name.trim()) return
    setBusy(true)
    setErr(null)
    setMsg(null)
    try {
      const saved = await api.saveCharacter({
        id: asNew ? undefined : (selectedId || undefined),
        name: asNew ? `${name.trim()} (Copy)` : name.trim(),
        archetype,
        config: {
          archetype,
          render_style: renderStyle,
          hair_style: hairStyle,
          hair_color: hairColor,
          skin_color: skinColor,
          outfit_style: outfitStyle,
          outfit_color: outfitColor,
          accent_color: accentColor,
          eye_color: eyeColor,
          eye_style: eyeStyle,
          facial_detail: facialDetail,
          accessory,
          hand_prop: handProp,
          species,
          recommended_voice: recommendedVoice,
          persona_bio: personaBio,
          speech_style: speechStyle,
          catchphrase_ja: catchphraseJa,
          custom_svg_parts: customSvgParts,
          sprite_asset_id: spriteId,
          blink_asset_id: blinkId,
          mouth_open_asset_id: mouthId,
          expression_sprites: exprSprites,
        },
      })
      setSelectedId(saved.id)
      onReload()
      setMsg(`Đã lưu nhân vật "${saved.name}". Giờ bạn có thể chọn nhân vật này trong mọi cảnh ở Storyboard!`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi lưu nhân vật')
    } finally {
      setBusy(false)
    }
  }

  const handleUploadSprite = async (slot: 'base' | 'blink' | 'mouth', file: File) => {
    setErr(null)
    try {
      const uploaded = await api.uploadAsset(file, { kind: 'tachie', name: `${name} (${slot})` })
      onReload()
      if (slot === 'base') {
        setSpriteId(uploaded.id)
        setArchetype('tachie_v1')
      } else if (slot === 'blink') {
        setBlinkId(uploaded.id)
      } else {
        setMouthId(uploaded.id)
      }
      setMsg(`Đã nạp ảnh ${slot} "${uploaded.name}".`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi tải ảnh nhân vật')
    }
  }

  const handleAiPortrait = async () => {
    setBusy(true)
    setErr(null)
    setMsg(null)
    try {
      const res = await api.generateCharacterPortrait(aiPrompt, `${name} AI Portrait`)
      onReload()
      setSpriteId(res.asset.id)
      setArchetype('tachie_v1')
      setMsg(`Gemini (${res.model}) đã tạo chân dung nhân vật mới!`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi tạo chân dung AI')
    } finally {
      setBusy(false)
    }
  }

  const handleAiDesign = async (svgMode: boolean) => {
    if (!aiPrompt.trim()) return
    setBusy(true)
    setErr(null)
    setMsg(null)
    try {
      if (svgMode) {
        const res = await api.aiSvgRigCharacter({ prompt: aiPrompt, save: true })
        onReload()
        if (res.character) {
          loadCharacterIntoForm(res.character)
        } else {
          applyConfigToForm(res.config, res.archetype, res.name)
        }
        setMsg(`AI (${res.model}) đã tự vẽ nhân vật SVG độc bản "${res.name}" kèm khớp cử động & nhép miệng!`)
      } else {
        const res = await api.aiDesignCharacter({ prompt: aiPrompt, save: true })
        onReload()
        if (res.character) {
          loadCharacterIntoForm(res.character)
        } else {
          applyConfigToForm(res.config, res.archetype, res.name)
        }
        setMsg(`AI (${res.model}) đã thiết kế nhân vật "${res.name}" + trang phục + đạo cụ + tính cách!`)
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi AI thiết kế nhân vật')
    } finally {
      setBusy(false)
    }
  }

  const handleAiRefine = async () => {
    if (!selectedId || !refineText.trim()) return
    setBusy(true)
    setErr(null)
    setMsg(null)
    try {
      const res = await api.aiRefineCharacter(selectedId, refineText)
      onReload()
      loadCharacterIntoForm(res.character)
      setRefineText('')
      setMsg(`AI (${res.model}) đã cập nhật ngoại hình & tính cách cho "${res.character.name}"!`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi AI chỉnh sửa nhân vật')
    } finally {
      setBusy(false)
    }
  }

  const tachieAssets = assets.filter(a => a.kind === 'tachie')

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-5">
        <div>
          <h2 className="flex items-center gap-2 font-semibold">
            <Users size={18} /> Thư viện Nhân vật Đa phong cách & Tạo Avatar Riêng
          </h2>
          <p className="text-xs text-muted-foreground">
            Thoải mái chọn Anime Chibi, Mascot Mèo/Shiba, Chuyên gia Flat, 3D Cyber Bot, hoặc tự tạo nhân vật từ ảnh PNG (nháy mắt + cử động miệng Living 2.5D) / AI Gemini.
          </p>
        </div>
        <Button
          size="sm"
          onClick={() => {
            setSelectedId('')
            setName('Nhân vật mới')
            setArchetype('anime_chibi')
            setSpriteId(null)
          }}
        >
          <Plus size={14} /> Tạo nhân vật mới
        </Button>
      </div>

      {msg && <p className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">{msg}</p>}
      {err && <p className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-600 dark:text-red-400">{err}</p>}

      <div className="grid gap-5 lg:grid-cols-[17rem_minmax(0,1fr)]">
        {/* Saved Characters Roster */}
        <div className="space-y-2 rounded-2xl border border-border bg-card p-3">
          <h3 className="px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Danh sách nhân vật ({characters.length})</h3>
          {characters.map(c => (
            <div
              key={c.id}
              className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 text-xs ${selectedId === c.id ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted/40'}`}
            >
              <button type="button" onClick={() => loadCharacterIntoForm(c)} className="min-w-0 flex-1 text-left">
                <p className="truncate font-semibold" lang="ja">{c.name}</p>
                <p className="text-[11px] text-muted-foreground">{c.archetype}</p>
              </button>
              <Button
                size="sm"
                variant="ghost"
                onClick={async () => {
                  await api.deleteCharacter(c.id)
                  if (selectedId === c.id) setSelectedId('')
                  onReload()
                }}
              >
                <Trash2 size={13} />
              </Button>
            </div>
          ))}
        </div>

        {/* Live Preview + Builder */}
        <div className="grid gap-5 md:grid-cols-[18rem_minmax(0,1fr)] rounded-2xl border border-border bg-card p-5">
          {/* Animated Live Preview */}
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-primary/30 bg-primary/5 p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setRenderStyle('2d')}
                className={`rounded-lg py-1.5 transition ${renderStyle === '2d' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
              >
                🎨 Dạng 2D Anime
              </button>
              <button
                type="button"
                onClick={() => setRenderStyle('3d')}
                className={`rounded-lg py-1.5 transition ${renderStyle === '3d' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
              >
                🧊 Dạng 3D Stylized
              </button>
            </div>
            <div className="flex h-80 items-end justify-center overflow-hidden rounded-2xl border border-border bg-gradient-to-b from-slate-900 to-slate-800 px-3 pt-3 pb-0">
              <div style={{ transform: previewFraming === 'vtuber_bust' ? 'scale(0.84)' : 'scale(0.68)', transformOrigin: 'bottom center' }} dangerouslySetInnerHTML={{ __html: previewHtml }} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={testSpeak} onChange={e => setTestSpeak(e.target.checked)} />
                Lip-Sync AIUEO
              </label>
              <select
                value={previewFraming}
                onChange={e => setPreviewFraming(e.target.value as CharacterFraming)}
                className="rounded border border-border bg-background px-1.5 py-1"
              >
                <option value="vtuber_bust">Bán thân VTuber (Sắc nét)</option>
                <option value="full_body">Toàn thân IK</option>
              </select>
              <select
                value={previewMotion}
                onChange={e => setPreviewMotion(e.target.value as Motion)}
                className="rounded border border-border bg-background px-1.5 py-1"
              >
                <option value="talk">talk</option>
                <option value="walk">walk</option>
                <option value="point_board">point_board</option>
                <option value="jump_cheer">jump_cheer</option>
                <option value="think_pose">think_pose</option>
                <option value="bow_jp">bow_jp</option>
                <option value="angry_stomp">angry_stomp</option>
              </select>
              <select
                value={previewEmotion}
                onChange={e => setPreviewEmotion(e.target.value as Emotion)}
                className="rounded border border-border bg-background px-1.5 py-1"
              >
                <option value="happy">happy</option>
                <option value="neutral">neutral</option>
                <option value="thinking">thinking</option>
                <option value="surprised">surprised</option>
                <option value="worried">worried</option>
                <option value="angry">angry</option>
              </select>
            </div>
          </div>

          {/* Customization Form */}
          <div className="space-y-4 text-xs">
            {/* AI CHARACTER DESIGNER 2.0 (Works with Claude CLI / AGY CLI / Codex / Gemini) */}
            <div className="space-y-2 rounded-xl border border-primary/35 bg-primary/5 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="flex items-center gap-1.5 text-xs">
                  <Wand2 size={14} className="text-primary" /> AI Thiết kế Nhân vật & Persona ({aiModeBadge(aiMode)})
                </strong>
              </div>
              <textarea
                rows={2}
                value={aiPrompt}
                onChange={e => setAiPrompt(e.target.value)}
                placeholder="Mô tả tự nhiên: vd Giáo sư thần kinh học 50 tuổi mặc áo blouse, đeo kính tròn, cầm ống nghiệm..."
                className="w-full rounded-lg border border-border bg-background p-2 text-xs"
              />
              <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled={busy || !isAiActive(aiMode)} onClick={() => void handleAiDesign(false)}>
                  <Sparkles size={13} /> AI Thiết kế Modular + Persona
                </Button>
                <Button size="sm" variant="outline" disabled={busy || !isAiActive(aiMode)} onClick={() => void handleAiDesign(true)}>
                  <Wand2 size={13} /> AI Tự Vẽ SVG Độc bản (Có khớp cử động)
                </Button>
              </div>
              {selectedId && (
                <div className="flex flex-wrap gap-2 border-t border-border/60 pt-2">
                  <input
                    type="text"
                    value={refineText}
                    onChange={e => setRefineText(e.target.value)}
                    placeholder="Yêu cầu AI sửa nhân vật này (vd: đổi sang áo blouse trắng + cầm sách)..."
                    className="min-w-0 flex-1 rounded-lg border border-border bg-background px-2.5 py-1.5"
                  />
                  <Button size="sm" variant="outline" disabled={busy || !isAiActive(aiMode) || !refineText.trim()} onClick={() => void handleAiRefine()}>
                    <MessageSquarePlus size={13} /> AI Sửa theo ý
                  </Button>
                </div>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="font-medium">Tên nhân vật *</span>
                <input type="text" lang="ja" value={name} onChange={e => setName(e.target.value)} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" />
              </label>
              <label className="space-y-1">
                <span className="font-medium">Kiểu hình khối (Archetype)</span>
                <select value={archetype} onChange={e => setArchetype(e.target.value as CustomCharacter['archetype'])} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm">
                  {ARCHETYPES.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
                </select>
              </label>
            </div>

            {archetype !== 'tachie_v1' ? (
              <>
                <div className="grid gap-3 sm:grid-cols-3">
                  {archetype === 'mascot_cat' ? (
                    <label className="space-y-1">
                      <span className="font-medium">Loài Mascot</span>
                      <select value={species} onChange={e => setSpecies(e.target.value)} className="w-full rounded border border-border bg-background px-2 py-1.5">
                        <option value="cat">Mèo (Cat)</option>
                        <option value="shiba">Chó Shiba</option>
                        <option value="bear">Gấu (Bear)</option>
                        <option value="owl">Cú thông thái (Owl)</option>
                      </select>
                    </label>
                  ) : (
                    <label className="space-y-1">
                      <span className="font-medium">Kiểu tóc</span>
                      <select value={hairStyle} onChange={e => setHairStyle(e.target.value)} className="w-full rounded border border-border bg-background px-2 py-1.5">
                        <option value="bob">Bob (Tóc ngắn Nhật chuẩn)</option>
                        <option value="wavy_lob">Wavy Lob (Ngang vai thanh lịch)</option>
                        <option value="long">Long Hime (Tóc dài mượt)</option>
                        <option value="twintails">Twintails (Buộc 2 bên thần tượng)</option>
                        <option value="ponytail">Ponytail (Đuôi ngựa năng động)</option>
                        <option value="parted_sensei">Parted Sensei (Rẽ ngôi trí thức)</option>
                        <option value="short">Short Clean (Tóc ngắn gọn)</option>
                        <option value="spiky">Spiky Shonen (Tóc nhọn cá tính)</option>
                        <option value="none">Không tóc</option>
                      </select>
                    </label>
                  )}

                  <label className="space-y-1">
                    <span className="font-medium">Trang phục</span>
                    <select value={outfitStyle} onChange={e => setOutfitStyle(e.target.value)} className="w-full rounded border border-border bg-background px-2 py-1.5">
                      {OUTFIT_STYLES.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Đạo cụ cầm tay</span>
                    <select value={handProp} onChange={e => setHandProp(e.target.value)} className="w-full rounded border border-border bg-background px-2 py-1.5">
                      {HAND_PROPS.map(hp => <option key={hp.id} value={hp.id}>{hp.label}</option>)}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Phụ kiện</span>
                    <select value={accessory} onChange={e => setAccessory(e.target.value as typeof accessory)} className="w-full rounded border border-border bg-background px-2 py-1.5">
                      <option value="none">Không</option>
                      <option value="glasses">Kính tri thức</option>
                      <option value="headphones">Tai nghe Gaming/Studio</option>
                      <option value="ribbon">Nơ tóc</option>
                      <option value="tie">Cà vạt</option>
                      <option value="bowtie">Nơ cổ</option>
                      <option value="hat">Mũ</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Chi tiết mặt / Kiểu mắt</span>
                    <div className="flex gap-1">
                      <select value={facialDetail} onChange={e => setFacialDetail(e.target.value)} className="w-1/2 rounded border border-border bg-background px-1.5 py-1.5">
                        <option value="blush">Má hồng</option>
                        <option value="freckles">Tàn nhang</option>
                        <option value="beard">Râu quai nón</option>
                        <option value="mustache">Ria mép</option>
                        <option value="none">Trơn</option>
                      </select>
                      <select value={eyeStyle} onChange={e => setEyeStyle(e.target.value as 'anime' | 'round')} className="w-1/2 rounded border border-border bg-background px-1.5 py-1.5">
                        <option value="anime">Mắt Anime</option>
                        <option value="round">Mắt Tròn</option>
                      </select>
                    </div>
                  </label>
                </div>

                <div className="grid gap-3 rounded-xl border border-border bg-muted/20 p-3 sm:grid-cols-3">
                  <label className="space-y-1 sm:col-span-2">
                    <span className="font-medium">Hồ sơ tính cách & Vai trò (Persona gửi AI viết thoại)</span>
                    <input type="text" value={personaBio} onChange={e => setPersonaBio(e.target.value)} placeholder="vd: Chuyên gia tâm lý thực tế, hay đưa ví dụ công sở dễ hiểu" className="w-full rounded border border-border bg-background px-2 py-1" />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Câu cửa miệng (JP)</span>
                    <input type="text" lang="ja" value={catchphraseJa} onChange={e => setCatchphraseJa(e.target.value)} placeholder="vd: 実はこれ、脳のクセなんです！" className="w-full rounded border border-border bg-background px-2 py-1" />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                  <label className="space-y-1"><span>Màu tóc/lông</span><input type="color" value={hairColor} onChange={e => setHairColor(e.target.value)} className="h-9 w-full rounded border border-border" /></label>
                  <label className="space-y-1"><span>Màu da</span><input type="color" value={skinColor} onChange={e => setSkinColor(e.target.value)} className="h-9 w-full rounded border border-border" /></label>
                  <label className="space-y-1"><span>Màu áo</span><input type="color" value={outfitColor} onChange={e => setOutfitColor(e.target.value)} className="h-9 w-full rounded border border-border" /></label>
                  <label className="space-y-1"><span>Màu nhấn</span><input type="color" value={accentColor} onChange={e => setAccentColor(e.target.value)} className="h-9 w-full rounded border border-border" /></label>
                  <label className="space-y-1"><span>Màu mắt</span><input type="color" value={eyeColor} onChange={e => setEyeColor(e.target.value)} className="h-9 w-full rounded border border-border" /></label>
                </div>
              </>
            ) : (
              <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-3">
                <p className="font-medium">Ảnh Nhân vật Living 2.5D (Hỗ trợ 3 lớp: Chuẩn + Nhắm mắt + Mở miệng)</p>
                <div className="grid gap-2 sm:grid-cols-3">
                  <div>
                    <span className="text-[11px] text-muted-foreground">Ảnh gốc *</span>
                    <select value={spriteId ?? ''} onChange={e => setSpriteId(e.target.value || null)} className="mt-0.5 w-full rounded border border-border bg-background px-2 py-1">
                      <option value="">-- Chọn ảnh --</option>
                      {tachieAssets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </select>
                    <label className="mt-1 inline-flex cursor-pointer items-center gap-1 rounded border border-border bg-background px-2 py-1 hover:bg-muted">
                      <Upload size={11} /> Upload ảnh chính
                      <input type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void handleUploadSprite('base', f) }} />
                    </label>
                  </div>
                  <div>
                    <span className="text-[11px] text-muted-foreground">Ảnh nhắm mắt (tùy chọn)</span>
                    <select value={blinkId ?? ''} onChange={e => setBlinkId(e.target.value || null)} className="mt-0.5 w-full rounded border border-border bg-background px-2 py-1">
                      <option value="">-- Không --</option>
                      {tachieAssets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </select>
                    <label className="mt-1 inline-flex cursor-pointer items-center gap-1 rounded border border-border bg-background px-2 py-1 hover:bg-muted">
                      <Upload size={11} /> Upload Blink
                      <input type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void handleUploadSprite('blink', f) }} />
                    </label>
                  </div>
                  <div>
                    <span className="text-[11px] text-muted-foreground">Ảnh mở miệng (tùy chọn)</span>
                    <select value={mouthId ?? ''} onChange={e => setMouthId(e.target.value || null)} className="mt-0.5 w-full rounded border border-border bg-background px-2 py-1">
                      <option value="">-- Không --</option>
                      {tachieAssets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </select>
                    <label className="mt-1 inline-flex cursor-pointer items-center gap-1 rounded border border-border bg-background px-2 py-1 hover:bg-muted">
                      <Upload size={11} /> Upload Mouth
                      <input type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void handleUploadSprite('mouth', f) }} />
                    </label>
                  </div>
                </div>

                <div className="grid gap-2 border-t border-border pt-2 sm:grid-cols-4">
                  {(['happy', 'surprised', 'worried', 'thinking'] as const).map(em => (
                    <label key={em} className="space-y-0.5">
                      <span className="text-[11px] text-muted-foreground">Ảnh {em}</span>
                      <select
                        value={exprSprites[em] ?? ''}
                        onChange={e => setExprSprites(prev => ({ ...prev, [em]: e.target.value }))}
                        className="w-full rounded border border-border bg-background px-1.5 py-1 text-[11px]"
                      >
                        <option value="">-- Mặc định --</option>
                        {tachieAssets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                      </select>
                    </label>
                  ))}
                </div>

                <div className="flex flex-wrap gap-2 border-t border-border pt-2">
                  <input
                    type="text"
                    value={aiPrompt}
                    onChange={e => setAiPrompt(e.target.value)}
                    placeholder="Mô tả nhân vật để Gemini vẽ..."
                    className="min-w-0 flex-1 rounded border border-border bg-background px-2.5 py-1.5"
                  />
                  <Button size="sm" disabled={busy || aiMode !== 'GEMINI'} onClick={handleAiPortrait}>
                    <Sparkles size={13} /> Vẽ bằng Gemini Image
                  </Button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-2">
              <Button disabled={busy} onClick={() => void handleSave(false)}>
                <Save size={14} /> Lưu nhân vật
              </Button>
              {selectedId && (
                <Button variant="outline" disabled={busy} onClick={() => void handleSave(true)}>
                  <Plus size={14} /> Lưu thành bản mới
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
