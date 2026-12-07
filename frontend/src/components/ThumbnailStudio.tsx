import { Download, Image as ImageIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import { renderThumbnailV2Html } from '../../../renderer/v2/thumbnail'
import type { ThumbnailPreset } from '../../../renderer/types'
import { api } from '../api'
import type { AssetItem, Project } from '../studioTypes'
import { Button } from './ui/button'

const PRESETS: { id: ThumbnailPreset; label: string }[] = [
  { id: 'impact_yellow', label: 'Impact Vàng Đen (Phổ biến nhất)' },
  { id: 'split_vs', label: 'Chia đôi Đỏ/Xanh (So sánh)' },
  { id: 'shock_red', label: 'Shock Đỏ Vàng (Cảnh báo / Bí mật)' },
  { id: 'magazine_clean', label: 'Tạp chí Sáng (Kiến thức sạch)' },
  { id: 'manga_pop', label: 'Manga Pop (Đường tốc độ 集中線)' },
]

interface Props {
  project: Project
  assets: AssetItem[]
  onProjectUpdate: (project: Project) => void
}

export function ThumbnailStudio({ project, assets, onProjectUpdate }: Props) {
  const thumb = project.seo?.thumbnail
  const [preset, setPreset] = useState<ThumbnailPreset>(thumb?.preset ?? 'impact_yellow')
  const [topLine, setTopLine] = useState(thumb?.top_line ?? project.channel_name)
  const [mainLine, setMainLine] = useState(thumb?.main_line ?? 'テーマ解説')
  const [subLine, setSubLine] = useState(thumb?.sub_line ?? '3分でわかる本質')
  const [accentColor, setAccentColor] = useState(thumb?.accent_color ?? project.palette.accent ?? '#F5C518')
  const [bgId, setBgId] = useState<string>(thumb?.background_asset_id ?? '')
  const [charId, setCharId] = useState<string>(thumb?.character_asset_id ?? '')
  const [exporting, setExporting] = useState(false)

  const assetUrls = useMemo(() => {
    const m: Record<string, string> = {}
    for (const a of assets) m[a.id] = `/api/assets/${a.id}/file`
    return m
  }, [assets])

  const previewHtml = useMemo(() => {
    return renderThumbnailV2Html(
      {
        preset,
        top_line: topLine,
        main_line: mainLine,
        sub_line: subLine,
        accent_color: accentColor,
        channel_name: project.channel_name,
        background_asset_id: bgId || null,
        character_asset_id: charId || null,
      },
      assetUrls,
    )
  }, [preset, topLine, mainLine, subLine, accentColor, project.channel_name, bgId, charId, assetUrls])

  const handleSaveAndDownload = async () => {
    setExporting(true)
    try {
      const nextSeo = {
        titles_ja: project.seo?.titles_ja ?? [project.title],
        description_ja: project.seo?.description_ja ?? project.topic,
        tags_ja: project.seo?.tags_ja ?? [],
        thumbnail: {
          preset,
          top_line: topLine,
          main_line: mainLine,
          sub_line: subLine,
          accent_color: accentColor,
          background_asset_id: bgId || null,
          character_asset_id: charId || null,
        },
      }
      const updated = await api.updateProject(project.id, { seo: nextSeo })
      onProjectUpdate(updated)

      const blob = await api.renderThumbnail(project.id, nextSeo.thumbnail)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `thumbnail_${project.id}.png`
      a.click()
      URL.revokeObjectURL(url)
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="space-y-4 rounded-2xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ImageIcon size={18} />
          <h3 className="font-semibold">Thumbnail Studio v2 (1280×720 chuẩn CTR Nhật)</h3>
        </div>
        <Button size="sm" disabled={exporting} onClick={handleSaveAndDownload}>
          <Download size={14} /> {exporting ? 'Đang xuất PNG...' : 'Lưu & Tải thumbnail.png'}
        </Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <div className="relative overflow-hidden rounded-xl border border-border bg-black" style={{ width: '576px', height: '324px', maxWidth: '100%' }}>
          <div
            style={{ width: '1280px', height: '720px', transform: 'scale(0.45)', transformOrigin: 'top left', pointerEvents: 'none' }}
            dangerouslySetInnerHTML={{ __html: previewHtml }}
          />
        </div>
        <div className="space-y-2.5 text-xs">
          <label className="block space-y-1">
            <span className="font-medium">Kiểu Thumbnail (Preset)</span>
            <select value={preset} onChange={e => setPreset(e.target.value as ThumbnailPreset)} className="w-full rounded border border-border bg-background px-2 py-1.5 text-sm">
              {PRESETS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="font-medium">Dòng trên (Top line)</span>
            <input type="text" lang="ja" value={topLine} onChange={e => setTopLine(e.target.value)} className="w-full rounded border border-border bg-background px-2 py-1.5 text-sm" />
          </label>
          <label className="block space-y-1">
            <span className="font-medium">Chữ lớn trung tâm (Main line)</span>
            <input type="text" lang="ja" value={mainLine} onChange={e => setMainLine(e.target.value)} className="w-full rounded border border-border bg-background px-2 py-1.5 text-sm font-bold" />
          </label>
          <label className="block space-y-1">
            <span className="font-medium">Dòng nhấn phía dưới (Sub line)</span>
            <input type="text" lang="ja" value={subLine} onChange={e => setSubLine(e.target.value)} className="w-full rounded border border-border bg-background px-2 py-1.5 text-sm" />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className="font-medium">Ảnh nền</span>
              <select value={bgId} onChange={e => setBgId(e.target.value)} className="w-full rounded border border-border bg-background px-2 py-1.5">
                <option value="">Gradient preset</option>
                {assets.filter(a => a.kind === 'background').map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="font-medium">Nhân vật Tachie</span>
              <select value={charId} onChange={e => setCharId(e.target.value)} className="w-full rounded border border-border bg-background px-2 py-1.5">
                <option value="">Không chèn</option>
                {assets.filter(a => a.kind === 'tachie').map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
          </div>
          <label className="flex items-center gap-2">
            <span className="font-medium">Màu nhấn:</span>
            <input type="color" value={accentColor} onChange={e => setAccentColor(e.target.value)} className="h-7 w-12 rounded border border-border" />
          </label>
        </div>
      </div>
    </div>
  )
}
