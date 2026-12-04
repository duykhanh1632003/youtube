import { Clapperboard, FolderOpen, LockKeyhole, Plus, Sparkles, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { api } from '../api'
import { Button } from '../components/ui/button'
import type { Project } from '../studioTypes'

const steps = ['Chủ đề', 'Dàn ý', 'Kịch bản', 'Phân cảnh', 'Giọng đọc', 'Xem trước', 'Xuất video']

export function Stepper({ activeIndex = 0 }: { activeIndex?: number }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-6" aria-labelledby="workflow">
      <h2 id="workflow" className="font-semibold">Quy trình sản xuất</h2>
      <ol className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {steps.map((step, index) => (
          <li
            key={step}
            aria-current={index === activeIndex ? 'step' : undefined}
            className={`min-w-0 rounded-xl border p-3 ${index === activeIndex ? 'border-primary/40 bg-primary/5' : 'border-border'}`}
          >
            <span className={`mb-3 flex size-7 items-center justify-center rounded-lg ${index === activeIndex ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}>
              {index === activeIndex ? <Clapperboard size={15} aria-hidden="true" /> : <LockKeyhole size={14} aria-hidden="true" />}
            </span>
            <span className="block text-sm font-medium">{step}</span>
            <span className="mt-1 block text-xs text-muted-foreground">{index === activeIndex ? 'Chưa làm' : 'Đang khóa'}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}

interface Props {
  projects: Project[]
  onReload: () => void
  onOpenWorkspace: (id: string) => void
}

export function ProjectsPage({ projects, onReload, onOpenWorkspace }: Props) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const handleCreateDemo = async () => {
    setBusy(true)
    setErr(null)
    try {
      const proj = await api.createDemoProject()
      onReload()
      onOpenWorkspace(proj.id)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Không tạo được dự án mẫu')
    } finally {
      setBusy(false)
    }
  }

  const handleDelete = async (id: string, title: string) => {
    if (!window.confirm(`Xóa dự án "${title}"?`)) return
    try {
      await api.deleteProject(id)
      onReload()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Không xóa được dự án')
    }
  }

  if (projects.length === 0) {
    return (
      <>
        <section className="rounded-2xl border border-border bg-card p-8 text-center">
          <FolderOpen className="mx-auto mb-4 size-11 rounded-xl bg-primary/10 p-2.5 text-primary" aria-hidden="true" />
          <h2 className="font-semibold">Chưa có dự án</h2>
          <p className="mb-5 mt-2 text-sm text-muted-foreground">Xem các bước chuẩn bị video tiếng Nhật trong Studio.</p>
          <div className="flex flex-wrap justify-center gap-3">
            <Button asChild><a href="#new"><Plus size={16} aria-hidden="true" />Video mới</a></Button>
            <Button variant="outline" disabled={busy} onClick={handleCreateDemo}>
              <Sparkles size={16} aria-hidden="true" />
              {busy ? 'Đang tạo...' : 'Tạo dự án mẫu (ココロの研究室)'}
            </Button>
          </div>
          {err && <p className="mt-3 text-sm text-red-500">{err}</p>}
        </section>
        <Stepper />
      </>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Quản lý các dự án video tiếng Nhật (Hybrid Stickman + Tachie + AI).</p>
        <div className="flex gap-2">
          <Button variant="outline" disabled={busy} onClick={handleCreateDemo}>
            <Sparkles size={15} /> {busy ? 'Đang tạo...' : 'Tạo dự án mẫu'}
          </Button>
          <Button asChild><a href="#new"><Plus size={15} /> Video mới</a></Button>
        </div>
      </div>

      {err && <p className="text-sm text-red-500">{err}</p>}

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {projects.map(p => (
          <article key={p.id} className="flex flex-col justify-between rounded-2xl border border-border bg-card p-5">
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-semibold leading-snug">{p.title}</h2>
                <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-[11px]">{p.aspect}</span>
              </div>
              <p className="text-xs text-muted-foreground" lang="ja">{p.channel_name} · {p.visual_mode} · {p.target_seconds}s</p>
              <p className="line-clamp-2 text-xs text-muted-foreground">{p.topic}</p>
              <div className="flex flex-wrap gap-1.5 pt-1 text-[11px]">
                <span className={`rounded px-1.5 py-0.5 ${p.outline ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-muted text-muted-foreground'}`}>Dàn ý</span>
                <span className={`rounded px-1.5 py-0.5 ${p.script ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-muted text-muted-foreground'}`}>Kịch bản</span>
                <span className={`rounded px-1.5 py-0.5 ${p.storyboard ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-muted text-muted-foreground'}`}>Phân cảnh ({p.storyboard?.scenes.length ?? 0})</span>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
              <Button size="sm" onClick={() => onOpenWorkspace(p.id)}>Mở Studio</Button>
              <Button size="sm" variant="ghost" onClick={() => handleDelete(p.id, p.title)} aria-label={`Xóa ${p.title}`}>
                <Trash2 size={14} />
              </Button>
            </div>
          </article>
        ))}
      </div>
    </div>
  )
}
