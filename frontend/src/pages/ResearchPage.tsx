import { CheckCircle2, Eye, FileText, Flame, Plus, RefreshCw, Search, ShieldCheck, Sparkles, Trash2, TrendingUp } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../api'
import { Button } from '../components/ui/button'
import {
  aiModeBadge,
  isAiActive,
  type AiMode,
  type ExtractedScriptResult,
  type KeywordSuggestion,
  NicheVideoItem,
  OriginalityReport,
  ResearchReport,
  RewriteResult,
  WatchlistChannel,
} from '../studioTypes'

interface Props {
  aiMode: AiMode
  onOpenProject: (projectId: string) => void
}

const STRATEGIES = [
  { id: 'dialogue_duo', label: 'Đối thoại 2 nhân vật Nhật (掛け合い)' },
  { id: 'ng_ok_contrast', label: 'Tương phản sai lầm ❌ NG vs ⭕ OK' },
  { id: 'deep_dive_gaps', label: 'Đào sâu câu hỏi Comment khán giả bỏ ngỏ' },
  { id: 'story_reframe', label: 'Đổi bối cảnh & Ví dụ mới 100%' },
  { id: 'shorts_60s', label: 'Cắt gọn thành Shorts 45–60s (9:16)' },
]

export function ResearchPage({ aiMode, onOpenProject }: Props) {
  const [tab, setTab] = useState<'niche' | 'watchlist' | 'xray' | 'rewrite'>('niche')

  // Niche & Keywords
  const [seed, setSeed] = useState('心理学 仕事 ストレス')
  const [maxSubs, setMaxSubs] = useState<string>('50000')
  const [publishedDays, setPublishedDays] = useState<number>(180)
  const [durationFilter, setDurationFilter] = useState<string>('any')
  const [scanning, setScanning] = useState(false)
  const [keywords, setKeywords] = useState<KeywordSuggestion[]>([])
  const [videos, setVideos] = useState<NicheVideoItem[]>([])
  const [channels, setChannels] = useState<{ channel_id: string; title: string; subscribers: number; avg_channel_views: number; video_count: number }[]>([])
  const [oppScore, setOppScore] = useState<number | null>(null)
  const [oppNote, setOppNote] = useState<string | null>(null)
  const [ytConfigured, setYtConfigured] = useState<boolean>(true)

  // Watchlist
  const [watchlist, setWatchlist] = useState<WatchlistChannel[]>([])
  const [newChannel, setNewChannel] = useState('')
  const [newNicheTag, setNewNicheTag] = useState('')

  // Video X-Ray
  const [xrayUrl, setXrayUrl] = useState('')
  const [xrayTitle, setXrayTitle] = useState('')
  const [xrayTranscript, setXrayTranscript] = useState('')
  const [xrayComments, setXrayComments] = useState('')
  const [reports, setReports] = useState<ResearchReport[]>([])
  const [activeReport, setActiveReport] = useState<ResearchReport | null>(null)

  // Competitor Script Extract & Anti-Copyright Rewrite
  const [rewriteUrl, setRewriteUrl] = useState('')
  const [manualTranscript, setManualTranscript] = useState('')
  const [allowAudioFallback, setAllowAudioFallback] = useState(true)
  const [extracted, setExtracted] = useState<ExtractedScriptResult | null>(null)
  const [strategy, setStrategy] = useState('dialogue_duo')
  const [angleNote, setAngleNote] = useState('')
  const [rewriteTargetSec, setRewriteTargetSec] = useState(180)
  const [rewriteData, setRewriteData] = useState<RewriteResult | null>(null)
  const [originality, setOriginality] = useState<OriginalityReport | null>(null)
  const [sceneRewriteBusy, setSceneRewriteBusy] = useState<string | null>(null)

  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  const loadSaved = async () => {
    try {
      const [wl, reps] = await Promise.all([api.listWatchlist(), api.listResearchReports()])
      setWatchlist(wl.channels)
      setReports(reps.reports)
      if (!activeReport && reps.reports.length > 0) setActiveReport(reps.reports[0])
    } catch { /* ignore */ }
  }

  useEffect(() => {
    void loadSaved()
  }, [])

  const handleMineKeywordsOnly = async () => {
    setScanning(true)
    setErr(null)
    try {
      const res = await api.mineKeywords(seed, true)
      setKeywords(res.keywords)
      setMsg(`Đã đào được ${res.count} từ khóa YouTube Nhật từ "${res.seed}".`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi đào từ khóa')
    } finally {
      setScanning(false)
    }
  }

  const handleScanNiche = async (qOverride?: string) => {
    const q = (qOverride ?? seed).trim()
    if (!q) return
    setScanning(true)
    setErr(null)
    setMsg(null)
    try {
      const res = await api.scanNiche({
        query: q,
        max_results: 20,
        published_days: publishedDays,
        duration: durationFilter,
        max_subs: maxSubs.trim() ? Number(maxSubs) : null,
      })
      setKeywords(res.keywords)
      setVideos(res.videos)
      setChannels(res.channels)
      setOppScore(res.opportunity_score)
      setOppNote(res.opportunity_note)
      setYtConfigured(res.youtube_api_configured)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi quét thị trường')
    } finally {
      setScanning(false)
    }
  }

  const handleAddWatchlist = async () => {
    if (!newChannel.trim()) return
    setBusy(true)
    setErr(null)
    try {
      await api.addWatchlist(newChannel.trim(), newNicheTag.trim())
      setNewChannel('')
      setNewNicheTag('')
      await loadSaved()
      setMsg('Đã thêm & đồng bộ kênh đối thủ vào Watchlist.')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi thêm kênh')
    } finally {
      setBusy(false)
    }
  }

  const handleAnalyzeXRay = async (urlOverride?: string) => {
    const target = (urlOverride ?? xrayUrl).trim()
    if (!target) {
      setErr('Vui lòng nhập link hoặc ID video YouTube đối thủ.')
      return
    }
    setBusy(true)
    setErr(null)
    setMsg(null)
    setTab('xray')
    setXrayUrl(target)
    try {
      const rep = await api.analyzeVideoXRay({
        video: target,
        title_override: xrayTitle,
        transcript_override: xrayTranscript,
        comments_override: xrayComments,
      })
      setActiveReport(rep)
      await loadSaved()
      setMsg('Đã phân tích xong video đối thủ bằng Gemini + Vision!')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi phân tích video')
    } finally {
      setBusy(false)
    }
  }

  const handleToProject = async (reportId: string) => {
    setBusy(true)
    setErr(null)
    try {
      const proj = await api.reportToProject(reportId)
      onOpenProject(proj.id)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Không tạo được dự án')
    } finally {
      setBusy(false)
    }
  }

  const handleExtractScript = async (urlOverride?: string, transcriptInit?: string) => {
    const target = (urlOverride ?? rewriteUrl).trim()
    if (!target) {
      setErr('Vui lòng nhập link hoặc ID video YouTube đối thủ.')
      return
    }
    setTab('rewrite')
    setRewriteUrl(target)
    if (transcriptInit !== undefined) setManualTranscript(transcriptInit)
    setBusy(true)
    setErr(null)
    setMsg(null)
    try {
      const res = await api.extractCompetitorScript({
        video: target,
        transcript_override: (transcriptInit ?? manualTranscript).trim(),
        allow_audio_fallback: allowAudioFallback,
      })
      setExtracted(res)
      setRewriteData(null)
      setOriginality(null)
      setMsg(
        res.segments.length > 0
          ? `Đã tách ${res.segments.length} đoạn thoại (nguồn: ${res.transcript_source}) và chia thành ${res.deconstruction.beats.length} Beat.`
          : 'Không tìm thấy phụ đề tự động trên video này. Hãy dán transcript vào ô thủ công rồi bấm Tách lại.',
      )
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi tách script đối thủ')
    } finally {
      setBusy(false)
    }
  }

  const handleRewriteOriginal = async () => {
    if (!extracted?.transcript_text.trim()) {
      setErr('Cần tách được transcript đối thủ (hoặc dán thủ công) trước khi chuyển hóa.')
      return
    }
    setBusy(true)
    setErr(null)
    setMsg(null)
    try {
      const res = await api.rewriteOriginalScript({
        source_title: extracted.video.title,
        source_url: extracted.video.url,
        source_transcript: extracted.transcript_text,
        source_beats: extracted.deconstruction.beats,
        top_comments: extracted.video.top_comments,
        strategy,
        new_angle_note: angleNote,
        target_seconds: rewriteTargetSec,
      })
      setRewriteData(res)
      setOriginality(res.originality)
      setMsg(`Đã chuyển hóa kịch bản nguyên bản (${res.rewrite.scenes.length} cảnh) · Originality ${res.originality.originality_score}%.`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi chuyển hóa kịch bản')
    } finally {
      setBusy(false)
    }
  }

  const handleRecheckOriginality = async () => {
    if (!rewriteData || !extracted) return
    setBusy(true)
    try {
      const rep = await api.checkOriginality({
        source_transcript: extracted.transcript_text,
        scenes: rewriteData.rewrite.scenes,
      })
      setOriginality(rep)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi kiểm tra trùng lặp')
    } finally {
      setBusy(false)
    }
  }

  const handleRewriteSingleScene = async (idx: number) => {
    if (!rewriteData || !extracted) return
    const targetScene = rewriteData.rewrite.scenes[idx]
    setSceneRewriteBusy(targetScene.scene_id)
    setErr(null)
    try {
      const res = await api.rewriteSingleScene({
        source_transcript: extracted.transcript_text,
        scene: targetScene,
      })
      const nextScenes = rewriteData.rewrite.scenes.map((sc, i) => (i === idx ? res.scene : sc))
      const nextRewrite = { ...rewriteData, rewrite: { ...rewriteData.rewrite, scenes: nextScenes } }
      setRewriteData(nextRewrite)
      const rep = await api.checkOriginality({
        source_transcript: extracted.transcript_text,
        scenes: nextScenes,
      })
      setOriginality(rep)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi viết lại cảnh')
    } finally {
      setSceneRewriteBusy(null)
    }
  }

  const handleRewriteToProject = async () => {
    if (!rewriteData) return
    setBusy(true)
    setErr(null)
    try {
      const proj = await api.rewriteToProject({
        rewrite: rewriteData.rewrite,
        originality: originality ?? rewriteData.originality,
        source_title: rewriteData.source_title,
        source_url: rewriteData.source_url,
        strategy: rewriteData.strategy,
      })
      onOpenProject(proj.id)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Không tạo được dự án từ kịch bản mới')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={tab === 'niche' ? 'default' : 'outline'} onClick={() => setTab('niche')}>
          <Search size={14} /> Đào Key & Săn Video Đột phá
        </Button>
        <Button size="sm" variant={tab === 'watchlist' ? 'default' : 'outline'} onClick={() => setTab('watchlist')}>
          <TrendingUp size={14} /> Kênh Đối thủ ({watchlist.length})
        </Button>
        <Button size="sm" variant={tab === 'xray' ? 'default' : 'outline'} onClick={() => setTab('xray')}>
          <Eye size={14} /> Mổ xẻ Video Đối thủ ({reports.length})
        </Button>
        <Button size="sm" variant={tab === 'rewrite' ? 'default' : 'outline'} onClick={() => setTab('rewrite')}>
          <FileText size={14} /> Tách Script & Viết lại (Chống Bản quyền)
        </Button>
      </div>

      {msg && <p className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">{msg}</p>}
      {err && <p className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-600 dark:text-red-400">{err}</p>}

      {/* TAB 1: NICHE & OUTLIER HUNTER */}
      {tab === 'niche' && (
        <div className="space-y-4">
          <section className="space-y-4 rounded-2xl border border-border bg-card p-5 text-sm">
            <div className="grid gap-3 md:grid-cols-[1fr_auto_auto]">
              <input
                type="text"
                lang="ja"
                value={seed}
                onChange={e => setSeed(e.target.value)}
                placeholder="Nhập từ khóa / chủ đề Nhật (vd: 心理学 仕事, 眠れない 理由, 副業 始め方)..."
                className="rounded-lg border border-border bg-background px-3 py-2"
              />
              <Button disabled={scanning} onClick={() => handleScanNiche()}>
                <Flame size={15} /> {scanning ? 'Đang quét...' : 'Quét Key & Đối thủ'}
              </Button>
              <Button variant="outline" disabled={scanning} onClick={handleMineKeywordsOnly}>
                Đào Suggest (0 API Key)
              </Button>
            </div>

            <div className="grid gap-3 text-xs sm:grid-cols-3">
              <label className="space-y-1">
                <span className="font-medium">Giới hạn Sub kênh (lọc kênh nhỏ dễ thắng)</span>
                <select value={maxSubs} onChange={e => setMaxSubs(e.target.value)} className="w-full rounded border border-border bg-background px-2 py-1.5">
                  <option value="">Tất cả quy mô kênh</option>
                  <option value="10000">Kênh siêu nhỏ (&le; 10.000 sub)</option>
                  <option value="50000">Kênh nhỏ (&le; 50.000 sub)</option>
                  <option value="200000">Kênh vừa (&le; 200.000 sub)</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-medium">Đăng trong khoảng</span>
                <select value={publishedDays} onChange={e => setPublishedDays(Number(e.target.value))} className="w-full rounded border border-border bg-background px-2 py-1.5">
                  <option value={30}>30 ngày gần nhất</option>
                  <option value={90}>3 tháng gần nhất</option>
                  <option value={180}>6 tháng gần nhất</option>
                  <option value={365}>1 năm gần nhất</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-medium">Độ dài video</span>
                <select value={durationFilter} onChange={e => setDurationFilter(e.target.value)} className="w-full rounded border border-border bg-background px-2 py-1.5">
                  <option value="any">Tất cả (Long + Shorts)</option>
                  <option value="medium">4 – 20 phút (Chuẩn YouTube Nhật)</option>
                  <option value="long">Trên 20 phút</option>
                  <option value="short">Dưới 4 phút</option>
                </select>
              </label>
            </div>

            {oppNote && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 p-3 text-xs">
                <span>{oppNote}</span>
                {oppScore !== null && (
                  <span className="rounded-full bg-primary px-3 py-1 font-semibold text-primary-foreground">
                    Opportunity: {oppScore}/100
                  </span>
                )}
              </div>
            )}
            {!ytConfigured && (
              <p className="text-xs text-amber-600 dark:text-amber-400">
                Mẹo: Vào <a href="#settings" className="underline">Cài đặt</a> nhập <code>YOUTUBE_API_KEY</code> (miễn phí trên Google Cloud) để mở khóa quét view/sub/Outlier Score của video đối thủ.
              </p>
            )}
          </section>

          {keywords.length > 0 && (
            <section className="space-y-2 rounded-2xl border border-border bg-card p-5">
              <h3 className="text-sm font-semibold">Từ khóa YouTube Nhật người xem đang tìm ({keywords.length})</h3>
              <div className="flex flex-wrap gap-2">
                {keywords.map(k => (
                  <button
                    key={k.keyword}
                    type="button"
                    onClick={() => { setSeed(k.keyword); void handleScanNiche(k.keyword) }}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1 text-xs hover:border-primary"
                    lang="ja"
                  >
                    <span>{k.keyword}</span>
                    <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">{k.demand_score}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {videos.length > 0 && (
            <section className="space-y-3 rounded-2xl border border-border bg-card p-5">
              <h3 className="text-sm font-semibold">Video Đột phá (Outlier Hunter · {videos.length} video)</h3>
              <div className="grid gap-3 md:grid-cols-2">
                {videos.map(v => (
                  <article key={v.video_id} className="flex gap-3 rounded-xl border border-border p-3 text-xs">
                    <img src={v.thumbnail_url} alt={v.title} className="h-24 w-40 shrink-0 rounded-lg bg-muted object-cover" />
                    <div className="min-w-0 flex-1 space-y-1">
                      <a href={v.url} target="_blank" rel="noreferrer" className="line-clamp-2 font-semibold hover:underline" lang="ja">
                        {v.title}
                      </a>
                      <p className="text-muted-foreground" lang="ja">{v.channel_title} · {v.subscribers.toLocaleString()} sub</p>
                      <div className="flex flex-wrap gap-1.5">
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-semibold text-amber-700 dark:text-amber-300">
                          Outlier {v.outlier_score}x
                        </span>
                        <span className="rounded bg-muted px-1.5 py-0.5">{v.views.toLocaleString()} views</span>
                        <span className="rounded bg-muted px-1.5 py-0.5">{Math.round(v.velocity_per_day).toLocaleString()}/ngày</span>
                        {v.is_small_channel_hit && (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">Kênh nhỏ nổ view</span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        <Button size="sm" variant="outline" onClick={() => void handleAnalyzeXRay(v.url)}>
                          <Eye size={12} /> Mổ xẻ X-Ray
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => void handleExtractScript(v.url)}>
                          <FileText size={12} /> Tách Script & Viết lại →
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => { setNewChannel(v.channel_id); setTab('watchlist') }}>
                          + Theo dõi kênh
                        </Button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}

          {channels.length > 0 && (
            <section className="space-y-2 rounded-2xl border border-border bg-card p-5 text-xs">
              <h3 className="text-sm font-semibold">Kênh nổi bật trong chủ đề</h3>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {channels.slice(0, 9).map(ch => (
                  <div key={ch.channel_id} className="flex items-center justify-between gap-2 rounded-xl border border-border p-2.5">
                    <div className="min-w-0">
                      <p className="truncate font-semibold" lang="ja">{ch.title}</p>
                      <p className="text-muted-foreground">{ch.subscribers.toLocaleString()} sub · TB {ch.avg_channel_views.toLocaleString()} view</p>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => void api.addWatchlist(ch.channel_id, seed).then(loadSaved)}>
                      <Plus size={12} />
                    </Button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* TAB 2: WATCHLIST */}
      {tab === 'watchlist' && (
        <div className="space-y-4">
          <section className="flex flex-wrap gap-2 rounded-2xl border border-border bg-card p-4 text-sm">
            <input
              type="text"
              value={newChannel}
              onChange={e => setNewChannel(e.target.value)}
              placeholder="Nhập @handle, link kênh hoặc Channel ID (UC...)..."
              className="min-w-[16rem] flex-1 rounded-lg border border-border bg-background px-3 py-2"
            />
            <input
              type="text"
              value={newNicheTag}
              onChange={e => setNewNicheTag(e.target.value)}
              placeholder="Nhãn chủ đề (vd: Tâm lý)"
              className="w-44 rounded-lg border border-border bg-background px-3 py-2"
            />
            <Button disabled={busy} onClick={handleAddWatchlist}>
              <Plus size={15} /> Thêm & Đồng bộ kênh
            </Button>
          </section>

          {watchlist.length === 0 ? (
            <p className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
              Chưa có kênh đối thủ nào trong Watchlist.
            </p>
          ) : (
            <div className="space-y-4">
              {watchlist.map(ch => (
                <div key={ch.channel_id} className="space-y-3 rounded-2xl border border-border bg-card p-5 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      {ch.thumbnail_url && <img src={ch.thumbnail_url} alt={ch.title} className="size-12 rounded-full bg-muted object-cover" />}
                      <div>
                        <h3 className="font-semibold" lang="ja">{ch.title} {ch.handle && <span className="text-xs text-muted-foreground">{ch.handle}</span>}</h3>
                        <p className="text-xs text-muted-foreground">
                          {ch.subscribers.toLocaleString()} sub · Trung vị {ch.median_views.toLocaleString()} view/video · {ch.niche_tag || 'Chung'}
                        </p>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" onClick={() => void api.syncWatchlist(ch.channel_id).then(loadSaved)}>
                        <RefreshCw size={13} /> Cập nhật
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => void api.deleteWatchlist(ch.channel_id).then(loadSaved)}>
                        <Trash2 size={13} />
                      </Button>
                    </div>
                  </div>
                  {ch.top_videos.length > 0 && (
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {ch.top_videos.slice(0, 6).map(tv => (
                        <div key={tv.video_id} className="flex items-center justify-between gap-2 rounded-lg border border-border p-2 text-xs">
                          <div className="min-w-0">
                            <p className="truncate font-medium" lang="ja">{tv.title}</p>
                            <p className="text-muted-foreground">{tv.views.toLocaleString()} views · Outlier {tv.outlier_score}x</p>
                          </div>
                          <Button size="sm" variant="outline" onClick={() => void handleAnalyzeXRay(tv.video_id)}>X-Ray</Button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: VIDEO X-RAY */}
      {tab === 'xray' && (
        <div className="space-y-4">
          <section className="space-y-3 rounded-2xl border border-border bg-card p-5 text-sm">
            <h3 className="font-semibold">Mổ xẻ Video Đối thủ bằng Gemini + Vision</h3>
            <div className="grid gap-3 md:grid-cols-2">
              <input
                type="text"
                value={xrayUrl}
                onChange={e => setXrayUrl(e.target.value)}
                placeholder="Dán link YouTube hoặc Video ID (11 ký tự)..."
                className="rounded-lg border border-border bg-background px-3 py-2"
              />
              <input
                type="text"
                value={xrayTitle}
                onChange={e => setXrayTitle(e.target.value)}
                placeholder="Tiêu đề (tùy chọn nếu không dùng YouTube API key)"
                className="rounded-lg border border-border bg-background px-3 py-2"
              />
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <textarea
                rows={3}
                value={xrayTranscript}
                onChange={e => setXrayTranscript(e.target.value)}
                placeholder="Dán thêm Transcript / Kịch bản đối thủ (tùy chọn — app tự thử lấy timedtext JP nếu trống)"
                className="rounded-lg border border-border bg-background p-2 text-xs"
              />
              <textarea
                rows={3}
                value={xrayComments}
                onChange={e => setXrayComments(e.target.value)}
                placeholder="Dán thêm bình luận của khán giả Nhật (tùy chọn)"
                className="rounded-lg border border-border bg-background p-2 text-xs"
              />
            </div>
            <Button disabled={busy || !isAiActive(aiMode)} onClick={() => void handleAnalyzeXRay()}>
              <Sparkles size={15} /> {busy ? 'Đang mổ xẻ...' : isAiActive(aiMode) ? `Phân tích Video X-Ray (${aiModeBadge(aiMode)})` : 'Cần bật CLI hoặc Gemini ở Cài đặt'}
            </Button>
          </section>

          {activeReport && (
            <section className="space-y-4 rounded-2xl border border-border bg-card p-5 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
                <div>
                  <h3 className="font-semibold" lang="ja">{activeReport.payload.video.title || activeReport.query}</h3>
                  <p className="text-xs text-muted-foreground">
                    {activeReport.payload.video.channel_title} · Model: {activeReport.payload.meta.model}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void handleExtractScript(activeReport.payload.video.url, activeReport.payload.video.transcript)}
                  >
                    <FileText size={14} /> Tách Script & Chuyển hóa (Chống Bản quyền)
                  </Button>
                  <Button disabled={busy} onClick={() => void handleToProject(activeReport.id)}>
                    <Plus size={15} /> Tạo dự án mới từ phân tích này →
                  </Button>
                </div>
              </div>

              <p className="rounded-xl bg-muted/40 p-3 text-sm">{activeReport.payload.analysis.summary_vi}</p>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2 rounded-xl border border-border p-3 text-xs">
                  <strong className="text-sm">Công thức Hook 30s đầu</strong>
                  <p><strong>Kỹ thuật:</strong> {activeReport.payload.analysis.hook_analysis?.first_30s_technique}</p>
                  <p><strong>Tâm lý:</strong> {activeReport.payload.analysis.hook_analysis?.psychological_trigger}</p>
                  <p lang="ja"><strong>Mẫu câu Nhật:</strong> {activeReport.payload.analysis.hook_analysis?.hook_jp_pattern}</p>
                </div>
                <div className="space-y-2 rounded-xl border border-border p-3 text-xs">
                  <strong className="text-sm">Title & Thumbnail CTR</strong>
                  <p><strong>Công thức Title:</strong> {activeReport.payload.analysis.title_thumbnail_breakdown?.title_formula}</p>
                  <p><strong>Điểm hút Thumbnail:</strong> {activeReport.payload.analysis.title_thumbnail_breakdown?.thumbnail_visual_elements}</p>
                  <p className="text-emerald-600 dark:text-emerald-400"><strong>Cách làm tốt hơn:</strong> {activeReport.payload.analysis.title_thumbnail_breakdown?.how_to_beat_it}</p>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-1.5 rounded-xl border border-border p-3 text-xs">
                  <strong className="text-sm">Khoảng trống từ Comment khán giả Nhật</strong>
                  <ul className="list-disc space-y-1 pl-4">
                    {(activeReport.payload.analysis.audience_insights?.unanswered_questions_gaps ?? []).map((g, i) => (
                      <li key={i}>{g}</li>
                    ))}
                  </ul>
                </div>
                <div className="space-y-1.5 rounded-xl border border-primary/40 bg-primary/5 p-3 text-xs">
                  <strong className="text-sm">Đề xuất góc làm Video Nguyên Bản</strong>
                  <p><strong>Chủ đề:</strong> {activeReport.payload.analysis.original_angle_proposal?.recommended_topic_vi}</p>
                  <p lang="ja"><strong>Title gợi ý:</strong> {activeReport.payload.analysis.original_angle_proposal?.recommended_title_ja}</p>
                  <p lang="ja"><strong>Hook gợi ý:</strong> {activeReport.payload.analysis.original_angle_proposal?.hook_idea_ja}</p>
                </div>
              </div>
            </section>
          )}
        </div>
      )}

      {/* TAB 4: COMPETITOR SCRIPT EXTRACTOR & ANTI-COPYRIGHT REWRITE */}
      {tab === 'rewrite' && (
        <div className="space-y-4">
          <section className="space-y-3 rounded-2xl border border-border bg-card p-5 text-sm">
            <div>
              <h3 className="font-semibold">Bước 1: Dán Link Đối thủ → Tách Script & Giải phẫu Beat</h3>
              <p className="text-xs text-muted-foreground">
                Tự động lấy phụ đề tiếng Nhật (yt-dlp + TimedText), tự fallback nghe audio bằng Gemini nếu video tắt phụ đề, rồi chia theo từng nhịp giữ chân.
              </p>
            </div>
            <div className="grid gap-3 md:grid-cols-[1fr_auto]">
              <input
                type="text"
                value={rewriteUrl}
                onChange={e => setRewriteUrl(e.target.value)}
                placeholder="Dán link YouTube đối thủ (watch?v=..., youtu.be/..., shorts/...) hoặc Video ID..."
                className="rounded-lg border border-border bg-background px-3 py-2"
              />
              <Button disabled={busy} onClick={() => void handleExtractScript()}>
                <FileText size={15} /> {busy ? 'Đang tách script...' : 'Tách Script Đối thủ'}
              </Button>
            </div>
            <div className="grid gap-3 md:grid-cols-[1fr_auto] items-start">
              <textarea
                rows={2}
                value={manualTranscript}
                onChange={e => setManualTranscript(e.target.value)}
                placeholder="Tùy chọn: dán transcript/VTT/SRT thủ công nếu bạn đã copy sẵn..."
                className="rounded-lg border border-border bg-background p-2 text-xs"
              />
              <label className="inline-flex items-center gap-2 text-xs pt-2">
                <input
                  type="checkbox"
                  checked={allowAudioFallback}
                  onChange={e => setAllowAudioFallback(e.target.checked)}
                />
                Cho phép Gemini nghe Audio nếu thiếu phụ đề
              </label>
            </div>
          </section>

          {extracted && (
            <section className="space-y-4 rounded-2xl border border-border bg-card p-5 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                <div>
                  <h3 className="font-semibold" lang="ja">{extracted.video.title || extracted.video.video_id}</h3>
                  <p className="text-xs text-muted-foreground">
                    {extracted.video.channel_title} · Nguồn transcript: <strong>{extracted.transcript_source}</strong> · {extracted.segments.length} câu thoại
                  </p>
                </div>
                <span className="rounded-full bg-muted px-3 py-1 text-xs">
                  {extracted.deconstruction.beats.length} Beat đã tách
                </span>
              </div>
              <p className="rounded-xl bg-muted/40 p-3 text-xs">{extracted.deconstruction.summary_vi}</p>

              {/* Step 2 Controls */}
              <div className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-4">
                <h4 className="font-semibold text-sm">Bước 2: Chuyển hóa sang Kịch bản Nguyên bản (Không dính bản quyền / Reused Content)</h4>
                <div className="grid gap-3 md:grid-cols-3 text-xs">
                  <label className="space-y-1">
                    <span className="font-medium">Chiến lược biến đổi cấu trúc</span>
                    <select
                      value={strategy}
                      onChange={e => setStrategy(e.target.value)}
                      className="w-full rounded-lg border border-border bg-background px-2.5 py-2 text-sm"
                    >
                      {STRATEGIES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Thời lượng mục tiêu (giây)</span>
                    <input
                      type="number"
                      min={45}
                      max={900}
                      value={rewriteTargetSec}
                      onChange={e => setRewriteTargetSec(Number(e.target.value) || 180)}
                      className="w-full rounded-lg border border-border bg-background px-2.5 py-2 text-sm"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Góc nhìn / Điểm nhấn riêng của bạn</span>
                    <input
                      type="text"
                      value={angleNote}
                      onChange={e => setAngleNote(e.target.value)}
                      placeholder="vd: Lấy ví dụ công sở Nhật hiện đại, nhấn mạnh giải pháp thực tế..."
                      className="w-full rounded-lg border border-border bg-background px-2.5 py-2 text-sm"
                    />
                  </label>
                </div>
                <Button disabled={busy || !isAiActive(aiMode)} onClick={handleRewriteOriginal}>
                  <Sparkles size={15} /> {busy ? 'Đang chuyển hóa...' : isAiActive(aiMode) ? `Chuyển hóa Kịch bản Nguyên bản (${aiModeBadge(aiMode)})` : 'Cần bật CLI hoặc Gemini ở Cài đặt'}
                </Button>
              </div>

              {/* Side-by-side Competitor Beats vs Original Scenes */}
              <div className="grid gap-4 lg:grid-cols-2">
                {/* Left Column: Competitor Beats */}
                <div className="space-y-2.5 rounded-xl border border-border p-3">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Kịch bản Đối thủ (Tham khảo nhịp & lỗ hổng)
                  </h4>
                  <div className="max-h-[42rem] space-y-2.5 overflow-y-auto pr-1">
                    {extracted.deconstruction.beats.map(beat => (
                      <div key={beat.beat_id} className="space-y-1 rounded-lg border border-border bg-background p-2.5 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-semibold text-primary">{beat.beat_id} · {beat.role}</span>
                          <span className="text-muted-foreground">{beat.time_range}</span>
                        </div>
                        <p className="font-medium">{beat.summary_vi}</p>
                        {beat.retention_technique && (
                          <p className="text-[11px] text-amber-600 dark:text-amber-400">Giữ chân: {beat.retention_technique}</p>
                        )}
                        <p className="line-clamp-3 text-[11px] text-muted-foreground" lang="ja">{beat.original_ja}</p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Right Column: Original Rewritten Scenes + Originality Guard */}
                <div className="space-y-3 rounded-xl border border-border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Kịch bản Nguyên bản của bạn
                    </h4>
                    {originality && (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          originality.passed
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        <ShieldCheck size={13} /> Originality {originality.originality_score}%
                        {originality.high_risk_count > 0 ? ` (${originality.high_risk_count} cảnh cần viết lại)` : ' · An toàn'}
                      </span>
                    )}
                  </div>

                  {!rewriteData ? (
                    <p className="p-6 text-center text-xs text-muted-foreground">
                      Chọn chiến lược và bấm "Chuyển hóa Kịch bản Nguyên bản (AI)" để sinh kịch bản mới 100% kèm phân cảnh & prompt video.
                    </p>
                  ) : (
                    <>
                      <div className="space-y-1 rounded-lg bg-muted/40 p-2.5 text-xs">
                        <p className="font-semibold" lang="ja">{rewriteData.rewrite.title_ja}</p>
                        <p>{rewriteData.rewrite.angle_summary_vi}</p>
                      </div>

                      <div className="max-h-[34rem] space-y-2.5 overflow-y-auto pr-1">
                        {rewriteData.rewrite.scenes.map((sc, sIdx) => {
                          const chk = originality?.scenes.find(c => c.scene_id === sc.scene_id)
                          const badgeCls =
                            chk?.risk === 'high_risk'
                              ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                              : chk?.risk === 'review'
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          return (
                            <div key={sc.scene_id} className="space-y-1.5 rounded-lg border border-border bg-background p-2.5 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-mono font-semibold">{sc.scene_id} · {sc.recommended_template} · {sc.recommended_visual_source}</span>
                                <div className="flex items-center gap-1.5">
                                  {chk && (
                                    <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${badgeCls}`}>
                                      Trùng {chk.similarity_pct}%
                                    </span>
                                  )}
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={sceneRewriteBusy === sc.scene_id}
                                    onClick={() => void handleRewriteSingleScene(sIdx)}
                                  >
                                    {sceneRewriteBusy === sc.scene_id ? 'Đang viết...' : 'Viết lại cảnh'}
                                  </Button>
                                </div>
                              </div>
                              <textarea
                                rows={2}
                                lang="ja"
                                value={sc.narration_ja}
                                onChange={e => {
                                  const next = rewriteData.rewrite.scenes.map((item, i) =>
                                    i === sIdx ? { ...item, narration_ja: e.target.value } : item,
                                  )
                                  setRewriteData({ ...rewriteData, rewrite: { ...rewriteData.rewrite, scenes: next } })
                                }}
                                className="w-full rounded border border-border bg-card p-1.5 text-xs"
                              />
                              <p className="text-[11px] text-muted-foreground">{sc.narration_vi}</p>
                              {chk?.longest_shared_snippet && (
                                <p className="text-[11px] text-red-500">Cụm trùng cần sửa: "{chk.longest_shared_snippet}"</p>
                              )}
                            </div>
                          )
                        })}
                      </div>

                      {originality && (
                        <div className="space-y-1 rounded-lg border border-border p-2.5 text-[11px]">
                          {originality.copyright_checklist.map(item => (
                            <div key={item.id} className="flex items-start gap-1.5">
                              <CheckCircle2 size={13} className={item.status === 'pass' ? 'mt-0.5 shrink-0 text-emerald-500' : 'mt-0.5 shrink-0 text-amber-500'} />
                              <span><strong>{item.label}:</strong> {item.detail}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-wrap gap-2 pt-1">
                        <Button size="sm" variant="outline" disabled={busy} onClick={handleRecheckOriginality}>
                          <ShieldCheck size={14} /> Kiểm tra lại bản quyền
                        </Button>
                        <Button disabled={busy} onClick={handleRewriteToProject}>
                          <Plus size={15} /> Tạo Dự án từ Kịch bản Nguyên bản →
                        </Button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  )
}
