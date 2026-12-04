import {
  Activity, Aperture, ChevronRight, Clapperboard, FolderOpen, Layers3, ListVideo,
  LockKeyhole, Plus, Settings,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Preview } from './Preview'
import { Button } from './components/ui/button'

const pages = {
  projects: { title: 'Dự án', icon: FolderOpen },
  new: { title: 'Video mới', icon: Plus },
  assets: { title: 'Tài nguyên', icon: Layers3 },
  preview: { title: 'Xem trước', icon: Clapperboard },
  queue: { title: 'Hàng đợi render', icon: ListVideo },
  settings: { title: 'Cài đặt', icon: Settings },
  health: { title: 'Kiểm tra hệ thống', icon: Activity },
}

type Page = keyof typeof pages
type Theme = 'system' | 'light' | 'dark'
type Health = {
  status: 'ok'
  ai_mode: 'OFFLINE'
  ffmpeg: string | null
  ffprobe: string | null
  ffmpeg_install: string | null
  voicevox: string | null
}
type HealthState = { status: 'loading' | 'error' } | { status: 'ready'; data: Health }

const steps = ['Chủ đề', 'Dàn ý', 'Kịch bản', 'Phân cảnh', 'Giọng đọc', 'Xem trước', 'Xuất video']

function currentPage(): Page {
  const page = window.location.hash.slice(1)
  return Object.hasOwn(pages, page) ? page as Page : 'projects'
}

function Stepper() {
  return (
    <section className="rounded-2xl border border-border bg-card p-6" aria-labelledby="workflow">
      <h2 id="workflow" className="font-semibold">Quy trình sản xuất</h2>
      <ol className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {steps.map((step, index) => (
          <li key={step} aria-current={index === 0 ? 'step' : undefined}
            className={`min-w-0 rounded-xl border p-3 ${index === 0 ? 'border-primary/40 bg-primary/5' : 'border-border'}`}>
            <span className={`mb-3 flex size-7 items-center justify-center rounded-lg ${index === 0 ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}>
              {index === 0 ? <Clapperboard size={15} aria-hidden="true" /> : <LockKeyhole size={14} aria-hidden="true" />}
            </span>
            <span className="block text-sm font-medium">{step}</span>
            <span className="mt-1 block text-xs text-muted-foreground">{index === 0 ? 'Chưa làm' : 'Đang khóa'}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}

function Status({ label, value, tone }: { label: string; value: string; tone: 'good' | 'warn' | 'unknown' | 'error' }) {
  const colors = { good: 'bg-emerald-600', warn: 'bg-amber-500', unknown: 'bg-slate-400', error: 'bg-red-600' }
  return (
    <span className="inline-flex max-w-full items-center gap-2 rounded-full border border-border px-3 py-1 text-xs">
      <span className={`size-2 shrink-0 rounded-full ${colors[tone]}`} aria-hidden="true" />
      <span className="break-words"><strong>{label}</strong> · {value}</span>
    </span>
  )
}

export function App() {
  const [page, setPage] = useState(currentPage)
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem('studio-theme')
    return saved === 'light' || saved === 'dark' ? saved : 'system'
  })
  const [health, setHealth] = useState<HealthState>({ status: 'loading' })
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    const onHashChange = () => setPage(currentPage())
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  useEffect(() => {
    const preference = window.matchMedia('(prefers-color-scheme: dark)')
    const update = () => document.documentElement.classList.toggle(
      'dark', theme === 'dark' || (theme === 'system' && preference.matches),
    )
    update()
    preference.addEventListener('change', update)
    localStorage.setItem('studio-theme', theme)
    return () => preference.removeEventListener('change', update)
  }, [theme])

  useEffect(() => {
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), 10000)
    let active = true
    fetch('/health', { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Health request failed')
        const data: Health = await response.json()
        if (data.status !== 'ok' || data.ai_mode !== 'OFFLINE') throw new Error('Invalid health response')
        if (active) setHealth({ status: 'ready', data })
      })
      .catch(() => { if (active) setHealth({ status: 'error' }) })
      .finally(() => window.clearTimeout(timeout))
    return () => {
      active = false
      window.clearTimeout(timeout)
      controller.abort()
    }
  }, [refresh])

  const data = health.status === 'ready' ? health.data : undefined
  const pendingLabel = health.status === 'error' ? 'Lỗi kết nối' : 'Đang kiểm tra'
  const pendingTone = health.status === 'error' ? 'error' : 'unknown'
  const ffmpegReady = Boolean(data?.ffmpeg && data.ffprobe)

  return (
    <div className="min-h-screen md:grid md:grid-cols-[14rem_minmax(0,1fr)] lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="border-b border-border bg-card px-4 py-5 md:min-h-screen md:border-b-0 md:border-r">
        <a href="#projects" className="mb-7 flex items-center gap-3 rounded-lg px-2 font-semibold">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground">
            <Aperture size={22} aria-hidden="true" />
          </span>
          AI YouTube Studio
        </a>
        <nav aria-label="Điều hướng chính" className="grid grid-cols-2 gap-1.5 md:grid-cols-1">
          {Object.entries(pages).map(([id, { title, icon: Icon }]) => (
            <a key={id} href={`#${id}`} aria-current={id === page ? 'page' : undefined}
              className={`flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium ${id === page ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}>
              <Icon size={17} className="shrink-0" aria-hidden="true" />{title}
            </a>
          ))}
        </nav>
      </aside>
      <div className="min-w-0">
        <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-border bg-card px-5 py-4 lg:px-8">
          <nav aria-label="Đường dẫn" className="flex items-center gap-2 text-sm">
            <a href="#projects" className="text-muted-foreground hover:underline">Studio</a>
            <ChevronRight size={14} aria-hidden="true" />
            <span aria-current="page" className="font-medium">{pages[page].title}</span>
          </nav>
          <a href="#health" aria-label="Xem trạng thái hệ thống" className="flex flex-wrap gap-1.5 rounded-lg">
            <Status label="VOICEVOX" value={data ? data.voicevox ? 'Đã kết nối' : 'Chưa kết nối' : pendingLabel}
              tone={data ? data.voicevox ? 'good' : 'warn' : pendingTone} />
            <Status label="AI" value="Offline" tone="good" />
            <Status label="FFmpeg" value={data ? ffmpegReady ? 'Sẵn sàng' : 'Thiếu công cụ' : pendingLabel}
              tone={data ? ffmpegReady ? 'good' : 'warn' : pendingTone} />
          </a>
        </header>
        <main className="mx-auto max-w-7xl space-y-6 px-5 py-8 lg:px-8">
          <h1 className="text-3xl font-semibold tracking-tight">{pages[page].title}</h1>
          {page === 'projects' && (
            <>
              <section className="rounded-2xl border border-border bg-card p-8 text-center">
                <FolderOpen className="mx-auto mb-4 size-11 rounded-xl bg-primary/10 p-2.5 text-primary" aria-hidden="true" />
                <h2 className="font-semibold">Chưa có dự án</h2>
                <p className="mb-5 mt-2 text-sm text-muted-foreground">Xem các bước chuẩn bị video tiếng Nhật trong Studio.</p>
                <Button asChild><a href="#new"><Plus size={16} aria-hidden="true" />Video mới</a></Button>
              </section>
              <Stepper />
            </>
          )}
          {page === 'new' && (
            <>
              <Stepper />
              <p className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
                Tạo và lưu dự án sẽ khả dụng khi chức năng quản lý dự án được tích hợp.
              </p>
            </>
          )}
          {page === 'assets' && <EmptyState message="Chưa có tài nguyên trong thư viện." />}
          {page === 'preview' && <Preview />}
          {page === 'queue' && <EmptyState message="Chưa có tác vụ render." />}
          {page === 'settings' && (
            <section className="space-y-4 rounded-2xl border border-border bg-card p-6">
              <div className="flex flex-wrap items-center gap-4">
                <label htmlFor="theme" className="font-medium">Giao diện</label>
                <select id="theme" value={theme} onChange={(event) => setTheme(event.target.value as Theme)}
                  className="rounded-lg border border-border bg-background px-3 py-2 text-sm">
                  <option value="system">Theo hệ điều hành</option>
                  <option value="light">Sáng</option>
                  <option value="dark">Tối</option>
                </select>
              </div>
              <p className="text-sm text-muted-foreground">Chế độ AI · Offline</p>
            </section>
          )}
          {page === 'health' && (
            <section className="space-y-4 rounded-2xl border border-border bg-card p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-semibold">Health / Doctor</h2>
                <Button variant="outline" disabled={health.status === 'loading'} onClick={() => {
                  setHealth({ status: 'loading' })
                  setRefresh((value) => value + 1)
                }}>Kiểm tra lại</Button>
              </div>
              {health.status === 'loading' && <p role="status">Đang kiểm tra hệ thống…</p>}
              {health.status === 'error' && <p role="alert">Không kết nối được backend. Hãy chạy lại <code>python -m studio dev</code>, rồi kiểm tra lại.</p>}
              {data && (
                <>
                  <dl className="grid gap-3 text-sm">
                    {[
                      ['Backend', 'Hoạt động'],
                      ['AI', data.ai_mode],
                      ['VOICEVOX', data.voicevox ?? 'Chưa kết nối cổng 50021'],
                      ['FFmpeg', data.ffmpeg ?? 'Thiếu hoặc chưa chạy được'],
                      ['ffprobe', data.ffprobe ?? 'Thiếu hoặc chưa chạy được'],
                    ].map(([label, value]) => (
                      <div key={label} className="grid gap-1 border-b border-border pb-3 sm:grid-cols-[8rem_minmax(0,1fr)]">
                        <dt className="font-medium">{label}</dt>
                        <dd className="break-words text-muted-foreground">{value}</dd>
                      </div>
                    ))}
                  </dl>
                  {data.ffmpeg_install && <p className="text-sm">Cài FFmpeg thủ công bằng <code>{data.ffmpeg_install}</code>, rồi mở lại terminal.</p>}
                </>
              )}
              <p className="text-sm text-muted-foreground">Kiểm tra thêm công cụ local bằng <code>python -m studio doctor</code>.</p>
            </section>
          )}
        </main>
      </div>
    </div>
  )
}

function EmptyState({ message }: { message: string }) {
  return <p className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">{message}</p>
}
