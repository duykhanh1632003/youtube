import { Film, Music, Trash2, Upload } from 'lucide-react'
import { useState } from 'react'
import { api } from '../api'
import { Button } from '../components/ui/button'
import type { AssetItem } from '../studioTypes'

interface Props {
  assets: AssetItem[]
  onReload: () => void
}

export function AssetsPage({ assets, onReload }: Props) {
  const [kind, setKind] = useState<'background' | 'tachie' | 'video_clip' | 'model_3d' | 'bgm' | 'sfx'>('background')
  const [name, setName] = useState('')
  const [credit, setCredit] = useState('')
  const [license, setLicense] = useState('user-owned')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setBusy(true)
    setErr(null)
    try {
      await api.uploadAsset(file, {
        kind,
        name: name.trim() || file.name.replace(/\.[^.]+$/, ''),
        credit,
        license,
      })
      setName('')
      setCredit('')
      onReload()
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Lỗi tải tài nguyên')
    } finally {
      setBusy(false)
      e.target.value = ''
    }
  }

  const handleDelete = async (id: string) => {
    await api.deleteAsset(id)
    onReload()
  }

  const accept =
    kind === 'background' || kind === 'tachie'
      ? 'image/png,image/jpeg,image/webp'
      : kind === 'video_clip'
        ? 'video/mp4,video/quicktime,video/webm'
        : kind === 'model_3d'
          ? '.glb,.gltf'
          : 'audio/*'

  return (
    <div className="space-y-6">
      <section className="space-y-4 rounded-2xl border border-border bg-card p-6">
        <div>
          <h2 className="font-semibold">Tải lên tài nguyên (Ảnh AI / Nhân vật Tachie / Video Clip B-roll / BGM / SFX)</h2>
          <p className="text-xs text-muted-foreground">
            Tải ảnh nền AI, ảnh PNG nhân vật 2D tách nền (立ち絵), clip MP4 tạo từ Veo/Kling/Runway, nhạc nền BGM hoặc SFX để dùng lại xuyên suốt nhiều video.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1 text-xs">
            <span className="font-medium">Loại tài nguyên</span>
            <select value={kind} onChange={e => setKind(e.target.value as typeof kind)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm">
              <option value="background">Ảnh nền AI (Background)</option>
              <option value="tachie">Nhân vật 2D (Tachie PNG)</option>
              <option value="video_clip">Video Clip B-roll (MP4/MOV)</option>
              <option value="model_3d">Mô hình 3D (.glb / .gltf)</option>
              <option value="bgm">Nhạc nền (BGM)</option>
              <option value="sfx">Hiệu ứng âm thanh (SFX)</option>
            </select>
          </label>
          <label className="space-y-1 text-xs">
            <span className="font-medium">Tên hiển thị</span>
            <input type="text" value={name} onChange={e => setName(e.target.value)}
              placeholder="vd: Office Night, B-roll Tokyo..."
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" />
          </label>
          <label className="space-y-1 text-xs">
            <span className="font-medium">Nguồn / Credit</span>
            <input type="text" value={credit} onChange={e => setCredit(e.target.value)}
              placeholder="vd: DOVA-SYNDROME / AI self-gen"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" />
          </label>
          <label className="space-y-1 text-xs">
            <span className="font-medium">Giấy phép (License)</span>
            <input type="text" value={license} onChange={e => setLicense(e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" />
          </label>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90">
          <Upload size={16} />
          {busy ? 'Đang tải lên...' : 'Chọn file để tải lên'}
          <input type="file" accept={accept} className="hidden" disabled={busy} onChange={handleUpload} />
        </label>
        {err && <p className="text-sm text-red-500">{err}</p>}
      </section>

      {assets.length === 0 ? (
        <p className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
          Chưa có tài nguyên trong thư viện.
        </p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {assets.map(a => (
            <div key={a.id} className="space-y-2 rounded-2xl border border-border bg-card p-4 text-xs">
              {a.kind === 'background' || a.kind === 'tachie' ? (
                <img src={`/api/assets/${a.id}/file`} alt={a.name} className="h-36 w-full rounded-lg bg-muted object-contain" />
              ) : a.kind === 'video_clip' ? (
                <div className="relative h-36 overflow-hidden rounded-lg bg-black">
                  <video controls muted src={`/api/assets/${a.id}/file`} className="h-full w-full object-contain" />
                  <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] text-white">
                    <Film size={11} /> B-roll
                  </span>
                </div>
              ) : (
                <div className="flex h-24 items-center justify-center rounded-lg bg-muted/60">
                  <Music size={24} className="mr-2 text-primary" />
                  <audio controls src={`/api/assets/${a.id}/file`} className="w-56" />
                </div>
              )}
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold">{a.name}</p>
                  <p className="text-muted-foreground">{a.kind} · {(a.size_bytes / 1024).toFixed(1)} KB · {a.license}</p>
                  {a.credit && <p className="text-muted-foreground">Credit: {a.credit}</p>}
                </div>
                <Button size="sm" variant="ghost" onClick={() => handleDelete(a.id)} aria-label={`Xóa ${a.name}`}>
                  <Trash2 size={14} />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
