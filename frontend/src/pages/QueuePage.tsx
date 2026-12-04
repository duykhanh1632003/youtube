import { RefreshCw, XCircle } from 'lucide-react'
import { useEffect } from 'react'
import { api } from '../api'
import { Button } from '../components/ui/button'
import type { JobItem } from '../studioTypes'

interface Props {
  jobs: JobItem[]
  onReload: () => void
  onOpenProject: (projectId: string) => void
}

export function QueuePage({ jobs, onReload, onOpenProject }: Props) {
  useEffect(() => {
    const hasActive = jobs.some(j => j.status === 'queued' || j.status === 'running')
    if (!hasActive) return
    const timer = window.setInterval(onReload, 1500)
    return () => window.clearInterval(timer)
  }, [jobs, onReload])

  if (jobs.length === 0) {
    return (
      <p className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
        Chưa có tác vụ render.
      </p>
    )
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button size="sm" variant="outline" onClick={onReload}><RefreshCw size={14} /> Làm mới</Button>
      </div>
      {jobs.map(j => {
        const pct = j.total_steps > 0 ? Math.min(100, Math.round((j.progress / j.total_steps) * 100)) : 0
        return (
          <div key={j.id} className="space-y-2 rounded-2xl border border-border bg-card p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-mono text-xs text-muted-foreground">{j.id}</span> ·{' '}
                <strong>{j.kind === 'render_shorts' ? 'Xuất Shorts 9:16' : 'Xuất Video 16:9'}</strong>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-full border border-border px-2.5 py-0.5 text-xs">{j.status}</span>
                {(j.status === 'queued' || j.status === 'running') && (
                  <Button size="sm" variant="outline" onClick={() => api.cancelJob(j.id).then(onReload)}>
                    <XCircle size={13} /> Hủy
                  </Button>
                )}
                <Button size="sm" variant="outline" onClick={() => onOpenProject(j.project_id)}>Mở dự án</Button>
              </div>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
              <div className="h-full bg-primary transition-all" style={{ width: `${j.status === 'succeeded' ? 100 : pct}%` }} />
            </div>
            <p className="text-xs text-muted-foreground">{j.message}</p>
            {j.error && <p className="text-xs text-red-500">{j.error}</p>}
          </div>
        )
      })}
    </div>
  )
}
