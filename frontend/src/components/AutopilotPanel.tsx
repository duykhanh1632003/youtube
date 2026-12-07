import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Download,
  ExternalLink,
  Loader2,
  Play,
  Rocket,
  SkipForward,
  Square,
  X,
  XCircle,
} from 'lucide-react'
import type { AutopilotStep, JobItem } from '../studioTypes'
import { Button } from './ui/button'

interface Props {
  projectId: string
  job: JobItem
  busy?: boolean
  onCancel: (jobId: string) => void
  onResume: () => void
  onDismiss?: () => void
  onGoExport?: () => void
}

function StepIcon({ status }: { status: AutopilotStep['status'] }) {
  if (status === 'succeeded') return <CheckCircle2 size={15} className="shrink-0 text-emerald-500" />
  if (status === 'running') return <Loader2 size={15} className="shrink-0 animate-spin text-primary" />
  if (status === 'warning') return <AlertTriangle size={15} className="shrink-0 text-amber-500" />
  if (status === 'skipped') return <SkipForward size={15} className="shrink-0 text-slate-400" />
  if (status === 'failed') return <XCircle size={15} className="shrink-0 text-red-500" />
  return <Circle size={15} className="shrink-0 text-muted-foreground/50" />
}

export function AutopilotPanel({
  projectId,
  job,
  busy = false,
  onCancel,
  onResume,
  onDismiss,
  onGoExport,
}: Props) {
  const res = job.result ?? {}
  const steps = res.steps ?? []
  const warnings = res.warnings ?? []
  const exportJobId = res.export_job_id
  const shortsJobId = res.shorts_export_job_id
  const total = Math.max(1, job.total_steps || steps.length || 9)
  const pct = Math.min(100, Math.round((job.progress / total) * 100))
  const isActive = job.status === 'queued' || job.status === 'running'
  const canResume = job.status === 'failed' || job.status === 'cancelled'

  const statusTone =
    job.status === 'succeeded'
      ? 'border-emerald-500/40 bg-emerald-500/5'
      : job.status === 'failed'
        ? 'border-red-500/40 bg-red-500/5'
        : job.status === 'cancelled'
          ? 'border-amber-500/40 bg-amber-500/5'
          : 'border-primary/40 bg-primary/5'

  return (
    <section className={`space-y-4 rounded-2xl border p-5 text-sm ${statusTone}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 font-semibold">
            <Rocket size={16} className="text-primary" />
            <span>Autopilot A → Z ({job.progress}/{total})</span>
            <span className="rounded-full border border-border bg-background px-2 py-0.5 text-[11px] font-medium uppercase">
              {job.status}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">{job.message}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isActive && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => onCancel(job.id)}
              className="border-red-500/40 text-red-600 hover:bg-red-500/10 dark:text-red-400"
            >
              <Square size={13} /> Dừng Autopilot
            </Button>
          )}
          {canResume && (
            <Button size="sm" disabled={busy} onClick={onResume}>
              <Play size={13} /> Chạy tiếp từ bước lỗi
            </Button>
          )}
          {job.status === 'succeeded' && onGoExport && (
            <Button size="sm" variant="outline" onClick={onGoExport}>
              <ExternalLink size={13} /> Mở tab Xuất bản
            </Button>
          )}
          {!isActive && onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Đóng bảng Autopilot"
              className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X size={15} />
            </button>
          )}
        </div>
      </div>

      {/* Progress Bar */}
      <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
        <div
          className={`h-full transition-all duration-300 ${
            job.status === 'failed'
              ? 'bg-red-500'
              : job.status === 'succeeded'
                ? 'bg-emerald-500'
                : 'bg-primary'
          }`}
          style={{ width: `${job.status === 'succeeded' ? 100 : pct}%` }}
        />
      </div>

      {/* 9-step Live Checklist */}
      {steps.length > 0 && (
        <div className="grid gap-2 md:grid-cols-3">
          {steps.map(st => (
            <div
              key={st.id}
              className={`flex items-start gap-2 rounded-xl border bg-background/80 p-2.5 text-xs ${
                st.status === 'running'
                  ? 'border-primary/60 shadow-sm'
                  : st.status === 'failed'
                    ? 'border-red-500/40'
                    : 'border-border'
              }`}
            >
              <div className="mt-0.5">
                <StepIcon status={st.status} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1 font-medium">
                  <span className="truncate">{st.label}</span>
                  {st.duration_ms > 0 && (
                    <span className="shrink-0 text-[10px] text-muted-foreground">
                      {(st.duration_ms / 1000).toFixed(1)}s
                    </span>
                  )}
                </div>
                {st.detail && <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{st.detail}</p>}
              </div>
            </div>
          ))}
        </div>
      )}

      {job.error && (
        <p className="rounded-lg border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-700 dark:text-red-300">
          Chi tiết lỗi: {job.error}
        </p>
      )}

      {warnings.length > 0 && (
        <div className="space-y-1 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
          <strong>Lưu ý tự động xử lý:</strong>
          <ul className="list-disc space-y-0.5 pl-4">
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Finished Result Card */}
      {job.status === 'succeeded' && exportJobId && (
        <div className="grid gap-4 rounded-xl border border-emerald-500/30 bg-background p-4 md:grid-cols-[1fr_16rem]">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-sm text-emerald-700 dark:text-emerald-300">
                Video hoàn chỉnh & Bộ Publish Kit
              </strong>
              <div className="flex flex-wrap gap-2 text-xs">
                <a
                  href={`/api/projects/${projectId}/exports/${exportJobId}/video.mp4`}
                  download
                  className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 font-medium text-primary-foreground"
                >
                  <Download size={12} /> Tải video.mp4
                </a>
                {shortsJobId && (
                  <a
                    href={`/api/projects/${projectId}/exports/${shortsJobId}/video.mp4`}
                    download
                    className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 font-medium hover:bg-muted"
                  >
                    <Download size={12} /> Shorts 9:16
                  </a>
                )}
                <a
                  href={`/api/projects/${projectId}/exports/${exportJobId}/subtitles.ja.srt`}
                  download
                  className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 hover:bg-muted"
                >
                  .srt
                </a>
                <a
                  href={`/api/projects/${projectId}/exports/${exportJobId}/chapters.txt`}
                  download
                  className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 hover:bg-muted"
                >
                  chapters.txt
                </a>
                <a
                  href={`/api/projects/${projectId}/exports/${exportJobId}/description.ja.txt`}
                  download
                  className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 hover:bg-muted"
                >
                  description.ja.txt
                </a>
              </div>
            </div>
            <video
              controls
              preload="metadata"
              src={`/api/projects/${projectId}/exports/${exportJobId}/video.mp4`}
              className="aspect-video w-full rounded-lg bg-black"
            />
          </div>
          <div className="space-y-2">
            <span className="text-xs font-medium text-muted-foreground">Thumbnail 1280×720</span>
            <img
              src={`/api/projects/${projectId}/exports/${exportJobId}/thumbnail.png`}
              alt="Thumbnail"
              className="aspect-video w-full rounded-lg border border-border object-cover"
            />
          </div>
        </div>
      )}
    </section>
  )
}
