import { Plus, Save, Sparkles, Trash2, Upload, Users } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { renderAvatarHtml } from '../../../renderer/v2/characters'
import type { Character, Emotion, RigId } from '../../../renderer/types'
import { api } from '../api'
import { Button } from '../components/ui/button'
import type { AiMode, AssetItem, CustomCharacter } from '../studioTypes'

interface Props {
  characters: CustomCharacter[]
  assets: AssetItem[]
  aiMode: AiMode
  onReload: () => void
}

const ARCHETYPES: { id: CustomCharacter['archetype']; label: string }[] = [
  { id: 'anime_chibi', label: 'Anime Chibi Nhật' },
  { id: 'mascot_cat', label: 'Mascot Thú cưng (Mèo / Shiba / Gấu / Cú)' },
  { id: 'business_flat', label: 'Flat Modern / Chuyên gia (Kiểu Vox)' },
  { id: 'cyber_bot', label: '3D Cyber Bot / AI Host' },
  { id: 'tachie_v1', label: 'Tự tạo từ Ảnh PNG / AI Gen Tachie' },
  { id: 'stickman_v1', label: 'Stickman Vector Cổ điển' },
]

export function CharactersPage({ characters, assets, aiMode, onReload }: Props) {
  const [selectedId, setSelectedId] = useState<string>('')
  const [name, setName] = useState('Nhân vật mới')
  const [archetype, setArchetype] = useState<CustomCharacter['archetype']>('anime_chibi')
  const [hairStyle, setHairStyle] = useState('bob')
  const [hairColor, setHairColor] = useState('#1E293B')
  const [skinColor, setSkinColor] = useState('#FFE4D1')
  const [outfitColor, setOutfitColor] = useState('#F5C518')
  const [accentColor, setAccentColor] = useState('#EF4444')
  const [eyeColor, setEyeColor] = useState('#3B82F6')
  const [accessory, setAccessory] = useState<'none' | 'glasses' | 'tie' | 'bowtie' | 'ribbon' | 'headphones' | 'hat'>('ribbon')
  const [species, setSpecies] = useState('cat')
  const [spriteId, setSpriteId] = useState<string | null>(null)
  const [blinkId, setBlinkId] = useState<string | null>(null)
  const [mouthId, setMouthId] = useState<string | null>(null)

  const [aiPrompt, setAiPrompt] = useState('Cute Japanese anime female host wearing yellow blazer and glasses, expressive friendly smile')
  const [testSpeak, setTestSpeak] = useState(true)
  const [previewEmotion, setPreviewEmotion] = useState<Emotion>('happy')
  const [frameTick, setFrameTick] = useState(0)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    const t = window.setInterval(() => setFrameTick(v => v + 1), 85)
    return () => window.clearInterval(t)
  }, [])

  const loadCharacterIntoForm = (c: CustomCharacter) => {
    const cfg = (c.config ?? {}) as Record<string, string | undefined>
    setSelectedId(c.id)
    setName(c.name)
    setArchetype(c.archetype)
    setHairStyle(cfg.hair_style ?? 'bob')
    setHairColor(cfg.hair_color ?? '#1E293B')
    setSkinColor(cfg.skin_color ?? '#FFE4D1')
    setOutfitColor(cfg.outfit_color ?? '#3B82F6')
    setAccentColor(cfg.accent_color ?? '#F5C518')
    setEyeColor(cfg.eye_color ?? '#3B82F6')
    setAccessory((cfg.accessory as typeof accessory) ?? 'none')
    setSpecies(cfg.species ?? 'cat')
    setSpriteId(cfg.sprite_asset_id ?? null)
    setBlinkId(cfg.blink_asset_id ?? null)
    setMouthId(cfg.mouth_open_asset_id ?? null)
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
      motion: 'talk',
      accessory: accessory as Character['accessory'],
      travel: 0,
      emotion: previewEmotion,
      sprite_asset_id: spriteId,
      blink_asset_id: blinkId,
      mouth_open_asset_id: mouthId,
      avatar_config: {
        archetype,
        hair_style: hairStyle,
        hair_color: hairColor,
        skin_color: skinColor,
        outfit_color: outfitColor,
        accent_color: accentColor,
        eye_color: eyeColor,
        accessory,
        species,
      },
    }
    const amp = testSpeak ? (0.3 + 0.6 * Math.abs(Math.sin(frameTick * 0.6))) : 0
    return renderAvatarHtml(mockChar, assetUrls, frameTick, 12, testSpeak, false, amp, accentColor)
  }, [archetype, hairStyle, hairColor, skinColor, outfitColor, accentColor, eyeColor, accessory, species, spriteId, blinkId, mouthId, previewEmotion, testSpeak, frameTick, assetUrls])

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
          hair_style: hairStyle,
          hair_color: hairColor,
          skin_color: skinColor,
          outfit_color: outfitColor,
          accent_color: accentColor,
          eye_color: eyeColor,
          accessory,
          species,
          sprite_asset_id: spriteId,
          blink_asset_id: blinkId,
          mouth_open_asset_id: mouthId,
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
            <div className="flex h-80 items-end justify-center overflow-hidden rounded-2xl border border-border bg-gradient-to-b from-slate-900 to-slate-800 p-4">
              <div style={{ transform: 'scale(0.68)', transformOrigin: 'bottom center' }} dangerouslySetInnerHTML={{ __html: previewHtml }} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={testSpeak} onChange={e => setTestSpeak(e.target.checked)} />
                Test khẩu hình nói
              </label>
              <select
                value={previewEmotion}
                onChange={e => setPreviewEmotion(e.target.value as Emotion)}
                className="rounded border border-border bg-background px-2 py-1"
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
                        <option value="bob">Bob (Ngắn Nhật)</option>
                        <option value="short">Tóc ngắn gọn</option>
                        <option value="long">Tóc dài</option>
                        <option value="ponytail">Đuôi ngựa (Ponytail)</option>
                        <option value="spiky">Tóc nhọn cá tính</option>
                        <option value="none">Không tóc</option>
                      </select>
                    </label>
                  )}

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
