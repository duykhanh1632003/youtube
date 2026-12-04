import { Download, Image as ImageIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { drawThumbnail } from '../../../renderer/draw'
import { api } from '../api'
import type { AssetItem, Project } from '../studioTypes'
import { Button } from './ui/button'

interface Props {
  project: Project
  assets: AssetItem[]
  onProjectUpdate: (project: Project) => void
}

export function ThumbnailStudio({ project, assets, onProjectUpdate }: Props) {
  const thumb = project.seo?.thumbnail
  const [topLine, setTopLine] = useState(thumb?.top_line ?? project.channel_name)
  const [mainLine, setMainLine] = useState(thumb?.main_line ?? 'テーマ解説')
  const [subLine, setSubLine] = useState(thumb?.sub_line ?? '3分でわかる本質')
  const [accentColor, setAccentColor] = useState(thumb?.accent_color ?? project.palette.accent ?? '#F5C518')
  const [bgId, setBgId] = useState<string>(thumb?.background_asset_id ?? '')
  const [charId, setCharId] = useState<string>(thumb?.character_asset_id ?? '')
  const [images, setImages] = useState<Record<string, HTMLImageElement>>({})
  const [exporting, setExporting] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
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
      const map: Record<string, HTMLImageElement> = {}
      for (const e of entries) if (e) map[e[0]] = e[1]
      setImages(map)
    })
  }, [assets])

  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d')
    if (!ctx) return
    drawThumbnail(ctx, {
      top_line: topLine,
      main_line: mainLine,
      sub_line: subLine,
      accent_color: accentColor,
      channel_name: project.channel_name,
      background_asset_id: bgId || null,
      character_asset_id: charId || null,
    }, images)
  }, [topLine, mainLine, subLine, accentColor, bgId, charId, project.channel_name, images])

  const handleSaveAndDownload = async () => {
    setExporting(true)
    try {
      const nextSeo = {
        titles_ja: project.seo?.titles_ja ?? [project.title],
        description_ja: project.seo?.description_ja ?? project.topic,
        tags_ja: project.seo?.tags_ja ?? [],
        thumbnail: {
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
          <h3 className="font-semibold">Thumbnail Studio (1280×720 chuẩn YouTube Nhật)</h3>
        </div>
        <Button size="sm" disabled={exporting} onClick={handleSaveAndDownload}>
          <Download size={14} /> {exporting ? 'Đang xuất PNG...' : 'Lưu & Tải thumbnail.png'}
        </Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <canvas ref={canvasRef} width={640} height={360} className="w-full rounded-xl border border-border bg-muted" />
        <div className="space-y-2.5 text-xs">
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
                <option value="">Gradient tối</option>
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
