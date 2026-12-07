import {
  Activity, Aperture, ChevronRight, Clapperboard, FolderOpen, Layers3, ListVideo,
  Plus, Settings, TrendingUp, Users,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from './api'
import { AssetsPage } from './pages/AssetsPage'
import { CharactersPage } from './pages/CharactersPage'
import { NewProjectPage } from './pages/NewProjectPage'
import { ProjectsPage } from './pages/ProjectsPage'
import { QueuePage } from './pages/QueuePage'
import { ResearchPage } from './pages/ResearchPage'
import { SettingsPage } from './pages/SettingsPage'
import { WorkspacePage } from './pages/WorkspacePage'
import { Preview } from './Preview'
import { Button } from './components/ui/button'
import { aiModeBadge, type AssetItem, type CustomCharacter, type Health, type JobItem, type Project } from './studioTypes'

const pages = {
  projects: { title: 'Dự án', icon: FolderOpen },
  research: { title: 'Nghiên cứu & Đối thủ', icon: TrendingUp },
  new: { title: 'Video mới', icon: Plus },
  characters: { title: 'Nhân vật (Avatar)', icon: Users },
  assets: { title: 'Tài nguyên', icon: Layers3 },
  preview: { title: 'Xem trước', icon: Clapperboard },
  queue: { title: 'Hàng đợi render', icon: ListVideo },
  settings: { title: 'Cài đặt', icon: Settings },
  health: { title: 'Kiểm tra hệ thống', icon: Activity },
}

type Page = keyof typeof pages
type Theme = 'system' | 'light' | 'dark'
type HealthState = { status: 'loading' | 'error' } | { status: 'ready'; data: Health }

function parseHash(): { page: Page; workspaceId: string | null } {
  const raw = window.location.hash.slice(1)
  if (raw.startsWith('workspace/')) {
    const id = raw.slice('workspace/'.length).trim()
    if (id) return { page: 'projects', workspaceId: id }
  }
  const page = Object.hasOwn(pages, raw) ? raw as Page : 'projects'
  return { page, workspaceId: null }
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
  const [route, setRoute] = useState(parseHash)
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem('studio-theme')
    return saved === 'light' || saved === 'dark' ? saved : 'system'
  })
  const [health, setHealth] = useState<HealthState>({ status: 'loading' })
  const [refresh, setRefresh] = useState(0)
  const [projects, setProjects] = useState<Project[]>([])
  const [assets, setAssets] = useState<AssetItem[]>([])
  const [jobs, setJobs] = useState<JobItem[]>([])
  const [characters, setCharacters] = useState<CustomCharacter[]>([])

  const navigate = (hash: string) => {
    window.location.hash = hash
  }

  useEffect(() => {
    const onHashChange = () => setRoute(parseHash())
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
        if (data.status !== 'ok' || !['OFFLINE', 'GEMINI', 'AGY_CLI', 'CLAUDE_CLI', 'CODEX_CLI'].includes(data.ai_mode)) {
          throw new Error('Invalid health response')
        }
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

  const loadWorkspaceData = () => {
    void api.listProjects().then(r => setProjects(r.projects)).catch(() => { /* ignore when backend offline */ })
    void api.listAssets().then(r => setAssets(r.assets)).catch(() => { /* ignore */ })
    void api.listJobs().then(r => setJobs(r.jobs)).catch(() => { /* ignore */ })
    void api.listCharacters().then(r => setCharacters(r.characters)).catch(() => { /* ignore */ })
  }

  useEffect(() => {
    loadWorkspaceData()
  }, [refresh])

  const data = health.status === 'ready' ? health.data : undefined
  const pendingLabel = health.status === 'error' ? 'Lỗi kết nối' : 'Đang kiểm tra'
  const pendingTone = health.status === 'error' ? 'error' : 'unknown'
  const ffmpegReady = Boolean(data?.ffmpeg && data.ffprobe)
  const aiLabel = data ? aiModeBadge(data.ai_mode, data.gemini_model) : 'Offline'
  const activePageTitle = route.workspaceId ? 'Studio Dự án' : pages[route.page].title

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
          {Object.entries(pages).map(([id, { title, icon: Icon }]) => {
            const active = !route.workspaceId && id === route.page
            return (
              <a
                key={id}
                href={`#${id}`}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium ${active ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}
              >
                <Icon size={17} className="shrink-0" aria-hidden="true" />{title}
              </a>
            )
          })}
        </nav>
      </aside>
      <div className="min-w-0">
        <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-border bg-card px-5 py-4 lg:px-8">
          <nav aria-label="Đường dẫn" className="flex items-center gap-2 text-sm">
            <a href="#projects" className="text-muted-foreground hover:underline">Studio</a>
            <ChevronRight size={14} aria-hidden="true" />
            <span aria-current="page" className="font-medium">{activePageTitle}</span>
          </nav>
          <a href="#health" aria-label="Xem trạng thái hệ thống" className="flex flex-wrap gap-1.5 rounded-lg">
            <Status
              label="TTS"
              value={data ? (data.voicevox ? 'VOICEVOX OK' : data.aivisspeech ? 'AivisSpeech OK' : data.edge_tts ? 'Edge Neural' : 'Chưa kết nối') : pendingLabel}
              tone={data ? (data.voicevox || data.aivisspeech || data.edge_tts ? 'good' : 'warn') : pendingTone}
            />
            <Status label="AI" value={aiLabel} tone="good" />
            <Status
              label="FFmpeg"
              value={data ? (ffmpegReady ? 'Sẵn sàng' : 'Thiếu công cụ') : pendingLabel}
              tone={data ? (ffmpegReady ? 'good' : 'warn') : pendingTone}
            />
          </a>
        </header>
        <main className="mx-auto max-w-7xl space-y-6 px-5 py-8 lg:px-8">
          <h1 className="text-3xl font-semibold tracking-tight">{activePageTitle}</h1>

          {route.workspaceId ? (
            <WorkspacePage
              projectId={route.workspaceId}
              aiMode={data?.ai_mode ?? 'OFFLINE'}
              assets={assets}
              characters={characters}
              onAssetsReload={() => { void api.listAssets().then(r => setAssets(r.assets)) }}
              onBack={() => { loadWorkspaceData(); navigate('projects') }}
            />
          ) : (
            <>
              {route.page === 'projects' && (
                <ProjectsPage
                  projects={projects}
                  onReload={loadWorkspaceData}
                  onOpenWorkspace={id => navigate(`workspace/${id}`)}
                />
              )}
              {route.page === 'research' && (
                <ResearchPage
                  aiMode={data?.ai_mode ?? 'OFFLINE'}
                  onOpenProject={id => { loadWorkspaceData(); navigate(`workspace/${id}`) }}
                />
              )}
              {route.page === 'new' && (
                <NewProjectPage
                  aiMode={data?.ai_mode ?? 'OFFLINE'}
                  characters={characters}
                  assets={assets}
                  onCreated={id => { loadWorkspaceData(); navigate(`workspace/${id}`) }}
                />
              )}
              {route.page === 'characters' && (
                <CharactersPage
                  characters={characters}
                  assets={assets}
                  aiMode={data?.ai_mode ?? 'OFFLINE'}
                  onReload={loadWorkspaceData}
                />
              )}
              {route.page === 'assets' && (
                <AssetsPage assets={assets} onReload={loadWorkspaceData} />
              )}
              {route.page === 'preview' && <Preview />}
              {route.page === 'queue' && (
                <QueuePage
                  jobs={jobs}
                  onReload={() => { void api.listJobs().then(r => setJobs(r.jobs)) }}
                  onOpenProject={id => navigate(`workspace/${id}`)}
                />
              )}
              {route.page === 'settings' && (
                <SettingsPage
                  theme={theme}
                  onThemeChange={setTheme}
                  onSettingsUpdated={() => setRefresh(v => v + 1)}
                />
              )}
              {route.page === 'health' && (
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
                          ['AI', data.ai_mode === 'GEMINI' ? `GEMINI (${data.gemini_model})` : data.ai_mode],
                          ['CLI Agents', data.cli_agents?.map(c => `${c.id}: ${c.installed ? 'Sẵn sàng' : 'Chưa cài'}`).join(' · ') || 'Chưa kiểm tra'],
                          ['YouTube API', data.youtube_configured ? 'Đã cấu hình' : 'Chưa gắn key'],
                          ['Edge Neural TTS', data.edge_tts ? 'Sẵn sàng (Miễn phí · 7 giọng Nhật)' : 'Chưa cài edge-tts'],
                          ['VOICEVOX', data.voicevox ?? 'Chưa kết nối cổng 50021'],
                          ['AivisSpeech', data.aivisspeech ?? 'Chưa kết nối cổng 10101'],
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
            </>
          )}
        </main>
      </div>
    </div>
  )
}
