import { Bot, CheckCircle2, KeyRound, PlugZap, Save, Terminal, Youtube } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../api'
import { Button } from '../components/ui/button'
import { aiModeBadge, type AiMode, type AppSettings, type CliAgentInfo, type CliKind } from '../studioTypes'

const ROLE_LABELS: Record<string, string> = {
  research: 'Phân tích đối thủ (X-Ray)',
  script: 'Viết Dàn ý & Kịch bản',
  storyboard: 'Phân cảnh Storyboard',
  rewrite: 'Chuyển hóa Kịch bản (Anti-Copy)',
  code_scene: 'AI Code-to-Scene (HTML / Three.js)',
}

type Theme = 'system' | 'light' | 'dark'

interface Props {
  theme: Theme
  onThemeChange: (t: Theme) => void
  onSettingsUpdated: () => void
}

export function SettingsPage({ theme, onThemeChange, onSettingsUpdated }: Props) {
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [aiMode, setAiMode] = useState<AiMode>('OFFLINE')
  const [clis, setClis] = useState<CliAgentInfo[]>([])
  const [agyCliPath, setAgyCliPath] = useState('')
  const [agyModel, setAgyModel] = useState('')
  const [agyEffort, setAgyEffort] = useState<'low' | 'medium' | 'high' | 'xhigh' | 'max'>('medium')
  const [claudeCliPath, setClaudeCliPath] = useState('')
  const [claudeModel, setClaudeModel] = useState('')
  const [codexCliPath, setCodexCliPath] = useState('')
  const [codexModel, setCodexModel] = useState('')
  const [customModelInput, setCustomModelInput] = useState<Record<CliKind, boolean>>({
    agy: false,
    claude: false,
    codex: false,
  })
  const [roleOverrides, setRoleOverrides] = useState<Record<string, AiMode>>({})
  const [cliTestResult, setCliTestResult] = useState<{ ok: boolean; cli: CliKind; message: string } | null>(null)
  const [geminiModel, setGeminiModel] = useState('gemini-2.5-flash')
  const [geminiImageModel, setGeminiImageModel] = useState('gemini-2.5-flash-image')
  const [geminiVideoModel, setGeminiVideoModel] = useState('veo-2.0-generate-001')
  const [geminiTtsVoice, setGeminiTtsVoice] = useState('Kore')
  const [geminiKey, setGeminiKey] = useState('')
  const [youtubeKey, setYoutubeKey] = useState('')
  const [pexelsKey, setPexelsKey] = useState('')
  const [comfyUrl, setComfyUrl] = useState('')
  const [comfyWorkflow, setComfyWorkflow] = useState('wan2_i2v')
  const [falKey, setFalKey] = useState('')
  const [falModel, setFalModel] = useState('fal-ai/wan/v2.2-a14b/image-to-video')
  const [comfyTestResult, setComfyTestResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [elevenKey, setElevenKey] = useState('')
  const [elevenVoiceId, setElevenVoiceId] = useState('')
  const [voicevoxUrl, setVoicevoxUrl] = useState('http://127.0.0.1:50021')
  const [aivisUrl, setAivisUrl] = useState('http://127.0.0.1:10101')
  const [maxDaily, setMaxDaily] = useState(200)
  const [renderConcurrency, setRenderConcurrency] = useState(2)
  const [usage, setUsage] = useState<{ today_requests: number; today_input_tokens: number; today_output_tokens: number; total_cache_hits: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string; models?: string[] } | null>(null)
  const [ytTestResult, setYtTestResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [saveMsg, setSaveMsg] = useState<string | null>(null)

  const load = async (refreshClis = false) => {
    try {
      const [s, u, cliRes] = await Promise.all([
        api.getSettings(),
        api.getUsage(),
        api.listClis(refreshClis).catch(() => ({ clis: [] })),
      ])
      setSettings(s)
      setClis(cliRes.clis ?? [])
      setAiMode(s.ai_mode)
      setAgyCliPath(s.agy_cli_path ?? '')
      setAgyModel(s.agy_model ?? '')
      setAgyEffort(s.agy_effort ?? 'medium')
      setClaudeCliPath(s.claude_cli_path ?? '')
      setClaudeModel(s.claude_model ?? '')
      setCodexCliPath(s.codex_cli_path ?? '')
      setCodexModel(s.codex_model ?? '')
      setRoleOverrides(s.cli_role_overrides ?? {})
      setGeminiModel(s.gemini_model)
      setGeminiImageModel(s.gemini_image_model)
      setGeminiVideoModel(s.gemini_video_model ?? 'veo-2.0-generate-001')
      setGeminiTtsVoice(s.gemini_tts_voice)
      setComfyUrl(s.comfyui_url ?? '')
      setComfyWorkflow(s.comfyui_workflow ?? 'wan2_i2v')
      setFalModel(s.fal_video_model ?? 'fal-ai/wan/v2.2-a14b/image-to-video')
      setElevenVoiceId(s.elevenlabs_voice_id)
      setVoicevoxUrl(s.voicevox_url)
      setAivisUrl(s.aivis_url)
      setMaxDaily(s.max_daily_requests)
      setRenderConcurrency(s.render_concurrency)
      setUsage(u)
    } catch { /* ignore when backend offline */ }
  }

  useEffect(() => {
    void load()
  }, [])

  const handleSave = async () => {
    setBusy(true)
    setSaveMsg(null)
    try {
      const patch: Record<string, unknown> = {
        ai_mode: aiMode,
        agy_cli_path: agyCliPath.trim(),
        agy_model: agyModel.trim(),
        agy_effort: agyEffort,
        claude_cli_path: claudeCliPath.trim(),
        claude_model: claudeModel.trim(),
        codex_cli_path: codexCliPath.trim(),
        codex_model: codexModel.trim(),
        cli_role_overrides: roleOverrides,
        gemini_model: geminiModel.trim() || 'gemini-2.5-flash',
        gemini_image_model: geminiImageModel.trim() || 'gemini-2.5-flash-image',
        gemini_video_model: geminiVideoModel.trim() || 'veo-2.0-generate-001',
        gemini_tts_voice: geminiTtsVoice,
        comfyui_url: comfyUrl.trim(),
        comfyui_workflow: comfyWorkflow,
        fal_video_model: falModel,
        elevenlabs_voice_id: elevenVoiceId.trim(),
        voicevox_url: voicevoxUrl.trim(),
        aivis_url: aivisUrl.trim(),
        max_daily_requests: maxDaily,
        render_concurrency: renderConcurrency,
      }
      if (geminiKey.trim()) patch.gemini_api_key = geminiKey.trim()
      if (youtubeKey.trim()) patch.youtube_api_key = youtubeKey.trim()
      if (pexelsKey.trim()) patch.pexels_api_key = pexelsKey.trim()
      if (falKey.trim()) patch.fal_api_key = falKey.trim()
      if (elevenKey.trim()) patch.elevenlabs_api_key = elevenKey.trim()

      const updated = await api.patchSettings(patch)
      setSettings(updated)
      setGeminiKey('')
      setYoutubeKey('')
      setPexelsKey('')
      setFalKey('')
      setElevenKey('')
      setSaveMsg('Đã lưu cài đặt.')
      onSettingsUpdated()
    } finally {
      setBusy(false)
    }
  }

  const handleTestGemini = async () => {
    setBusy(true)
    setTestResult(null)
    try {
      if (geminiKey.trim()) {
        await api.patchSettings({ gemini_api_key: geminiKey.trim(), ai_mode: 'GEMINI', gemini_model: geminiModel })
        setAiMode('GEMINI')
        setGeminiKey('')
      }
      const res = await api.testGemini()
      setTestResult(res)
      onSettingsUpdated()
      await load()
    } catch (e) {
      setTestResult({ ok: false, message: e instanceof Error ? e.message : 'Lỗi kiểm tra' })
    } finally {
      setBusy(false)
    }
  }

  const handleTestYoutube = async () => {
    setBusy(true)
    setYtTestResult(null)
    try {
      if (youtubeKey.trim()) {
        await api.patchSettings({ youtube_api_key: youtubeKey.trim() })
        setYoutubeKey('')
      }
      const res = await api.testYoutube()
      setYtTestResult(res)
      onSettingsUpdated()
      await load()
    } catch (e) {
      setYtTestResult({ ok: false, message: e instanceof Error ? e.message : 'Lỗi kiểm tra YouTube API' })
    } finally {
      setBusy(false)
    }
  }

  const handleTestCli = async (cliKind: CliKind) => {
    setBusy(true)
    setCliTestResult(null)
    try {
      await handleSave()
      const res = await api.testCli(cliKind)
      setCliTestResult({ ok: res.ok, cli: cliKind, message: res.message })
    } catch (e) {
      setCliTestResult({ ok: false, cli: cliKind, message: e instanceof Error ? e.message : 'Lỗi kiểm tra CLI' })
    } finally {
      setBusy(false)
    }
  }

  const fallbackCliModels: Record<CliKind, { id: string; label: string }[]> = {
    agy: [
      { id: '', label: 'Mặc định của agy (tự động)' },
      { id: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)' },
      { id: 'gemini-4-neon-xhigh', label: 'Gemini 4 Neon (XHigh)' },
      { id: 'gemini-4-neon-medium', label: 'Gemini 4 Neon (Medium)' },
      { id: 'gemini-4-neon-low', label: 'Gemini 4 Neon (Low)' },
      { id: 'gemini-4-carbon-medium', label: 'Gemini 4 Carbon (Medium)' },
      { id: 'gemini-4-carbon-high', label: 'Gemini 4 Carbon (High)' },
      { id: 'gemini-4-hydrogen-high', label: 'Gemini 4 Hydrogen (High)' },
      { id: 'gemini-pro-orchestrator-neon', label: 'Orchestrator (Neon)' },
      { id: 'claude-opus-5-5-medium', label: 'Claude Opus 5.5 (Medium)' },
      { id: 'claude-sonnet-5-5-medium', label: 'Claude Sonnet 5.5 (Medium)' },
    ],
    claude: [
      { id: '', label: 'Mặc định của Claude Code' },
      { id: 'opus', label: 'Opus (Alias mới nhất)' },
      { id: 'sonnet', label: 'Sonnet (Alias mới nhất)' },
      { id: 'haiku', label: 'Haiku (Nhanh)' },
    ],
    codex: [
      { id: '', label: 'Mặc định của Codex CLI' },
      { id: 'o3', label: 'o3' },
      { id: 'o4-mini', label: 'o4-mini' },
    ],
  }

  const renderCliModelSelect = (kind: CliKind, value: string, onChange: (next: string) => void) => {
    const rawOptions = clis.find(c => c.id === kind)?.available_models ?? fallbackCliModels[kind]
    const known = new Set(rawOptions.map(o => o.id))
    const isCustomActive = customModelInput[kind] || (value !== '' && !known.has(value))
    return (
      <div className="space-y-1.5">
        <select
          value={isCustomActive ? '__custom__' : value}
          onChange={e => {
            const picked = e.target.value
            if (picked === '__custom__') {
              setCustomModelInput(prev => ({ ...prev, [kind]: true }))
            } else {
              setCustomModelInput(prev => ({ ...prev, [kind]: false }))
              onChange(picked)
            }
          }}
          className="w-full rounded border border-border bg-background px-2 py-1.5 text-xs"
        >
          {rawOptions.map(opt => (
            <option key={opt.id || '__default__'} value={opt.id}>{opt.label}</option>
          ))}
          <option value="__custom__">+ Nhập tên model khác...</option>
        </select>
        {isCustomActive && (
          <input
            type="text"
            value={value}
            onChange={e => onChange(e.target.value)}
            placeholder="Nhập chính xác mã model..."
            className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
          />
        )}
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <section className="space-y-4 rounded-2xl border border-border bg-card p-6">
        <div className="flex flex-wrap items-center gap-4">
          <label htmlFor="theme" className="font-medium">Giao diện</label>
          <select id="theme" value={theme} onChange={(event) => onThemeChange(event.target.value as Theme)}
            className="rounded-lg border border-border bg-background px-3 py-2 text-sm">
            <option value="system">Theo hệ điều hành</option>
            <option value="light">Sáng</option>
            <option value="dark">Tối</option>
          </select>
        </div>
        <p className="text-sm text-muted-foreground">
          Chế độ AI đang chạy · <strong>{aiModeBadge(settings?.effective_ai_mode ?? 'OFFLINE', settings?.gemini_model)}</strong>
        </p>
      </section>

      {/* CLI AGENTS STUDIO (AGY + CLAUDE + CODEX) */}
      <section className="space-y-4 rounded-2xl border border-primary/30 bg-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Terminal size={18} />
            <h2 className="font-semibold">Agent CLI Studio (Antigravity `agy` · Claude Code · Codex — Không tốn API Key)</h2>
          </div>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void load(true)}>Quét lại CLI trên máy</Button>
        </div>

        <div className="grid gap-3 md:grid-cols-3">
          {clis.map(cli => (
            <div key={cli.id} className="space-y-2 rounded-xl border border-border bg-muted/20 p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <strong className="text-sm">{cli.label}</strong>
                <span className={`rounded-full px-2 py-0.5 font-semibold ${cli.installed ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300' : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'}`}>
                  {cli.installed ? 'Đã cài' : 'Chưa có'}
                </span>
              </div>
              <p className="truncate text-muted-foreground">{cli.installed ? `${cli.path}${cli.version ? ` (${cli.version})` : ''}` : cli.install_hint}</p>
              <div className="flex flex-wrap gap-1.5">
                <Button size="sm" variant="outline" disabled={busy} onClick={() => void handleTestCli(cli.id)}>
                  <PlugZap size={13} /> Test {cli.id}
                </Button>
                {cli.installed && aiMode !== cli.mode && (
                  <Button
                    size="sm"
                    onClick={async () => {
                      setAiMode(cli.mode)
                      const updated = await api.patchSettings({ ai_mode: cli.mode })
                      setSettings(updated)
                      onSettingsUpdated()
                      setSaveMsg(`Đã chuyển sang ${cli.label}.`)
                    }}
                  >
                    Dùng ngay
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>

        {cliTestResult && (
          <div className={`rounded-lg border p-3 text-xs ${cliTestResult.ok ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400'}`}>
            <strong>[{cliTestResult.cli}]</strong> {cliTestResult.message}
          </div>
        )}

        <div className="grid gap-3 md:grid-cols-3">
          <div className="space-y-2 rounded-xl border border-border p-3 text-xs">
            <strong className="text-sm">Antigravity (`agy`)</strong>
            <label className="block space-y-1">
              <span>Effort (`--effort`)</span>
              <select value={agyEffort} onChange={e => setAgyEffort(e.target.value as 'low' | 'medium' | 'high' | 'xhigh' | 'max')} className="w-full rounded border border-border bg-background px-2 py-1.5 text-sm">
                {(settings?.available_agy_efforts ?? ['low', 'medium', 'high', 'xhigh', 'max']).map(ef => <option key={ef} value={ef}>{ef}</option>)}
              </select>
            </label>
            <label className="block space-y-1">
              <span>Model (`--model`)</span>
              {renderCliModelSelect('agy', agyModel, setAgyModel)}
            </label>
            <label className="block space-y-1">
              <span>Đường dẫn binary `agy` (tùy chọn)</span>
              <input type="text" value={agyCliPath} onChange={e => setAgyCliPath(e.target.value)} placeholder="/usr/local/bin/agy" className="w-full rounded border border-border bg-background px-2 py-1" />
            </label>
          </div>

          <div className="space-y-2 rounded-xl border border-border p-3 text-xs">
            <strong className="text-sm">Claude Code (`claude`)</strong>
            <label className="block space-y-1">
              <span>Model (`--model`)</span>
              {renderCliModelSelect('claude', claudeModel, setClaudeModel)}
            </label>
            <label className="block space-y-1">
              <span>Đường dẫn binary `claude` (tùy chọn)</span>
              <input type="text" value={claudeCliPath} onChange={e => setClaudeCliPath(e.target.value)} placeholder="claude" className="w-full rounded border border-border bg-background px-2 py-1" />
            </label>
          </div>

          <div className="space-y-2 rounded-xl border border-border p-3 text-xs">
            <strong className="text-sm">Codex CLI (`codex`)</strong>
            <label className="block space-y-1">
              <span>Model (`-m`)</span>
              {renderCliModelSelect('codex', codexModel, setCodexModel)}
            </label>
            <label className="block space-y-1">
              <span>Đường dẫn binary `codex` (tùy chọn)</span>
              <input type="text" value={codexCliPath} onChange={e => setCodexCliPath(e.target.value)} placeholder="codex" className="w-full rounded border border-border bg-background px-2 py-1" />
            </label>
          </div>
        </div>

        {/* Multi-Agent Role Routing */}
        <div className="space-y-2 rounded-xl border border-border bg-muted/20 p-3 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-sm">
            <Bot size={15} /> Multi-Agent Role Routing (Phân công từng CLI cho từng vai trò)
          </div>
          <div className="grid gap-2 md:grid-cols-2 lg:grid-cols-3">
            {(settings?.available_agent_roles ?? Object.keys(ROLE_LABELS)).map(role => (
              <label key={role} className="space-y-1">
                <span>{ROLE_LABELS[role] ?? role}</span>
                <select
                  value={roleOverrides[role] ?? ''}
                  onChange={e => {
                    const val = e.target.value as AiMode | ''
                    setRoleOverrides(prev => {
                      const next = { ...prev }
                      if (!val) delete next[role]
                      else next[role] = val
                      return next
                    })
                  }}
                  className="w-full rounded border border-border bg-background px-2 py-1.5 text-xs"
                >
                  <option value="">Theo Chế độ AI chung ({aiMode})</option>
                  <option value="AGY_CLI">Antigravity CLI (agy)</option>
                  <option value="CLAUDE_CLI">Claude Code CLI (claude)</option>
                  <option value="CODEX_CLI">Codex CLI (codex)</option>
                  <option value="GEMINI">Google Gemini API</option>
                  <option value="OFFLINE">Offline (Thủ công)</option>
                </select>
              </label>
            ))}
          </div>
        </div>
      </section>

      {/* GEMINI */}
      <section className="space-y-4 rounded-2xl border border-border bg-card p-6">
        <div className="flex items-center gap-2">
          <KeyRound size={18} />
          <h2 className="font-semibold">Model AI chung & Google Gemini (Text / Vision / Ảnh / Video / TTS)</h2>
        </div>

        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1 text-sm">
            <span className="font-medium">Chế độ AI chung</span>
            <select value={aiMode} onChange={e => setAiMode(e.target.value as AiMode)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2">
              <option value="OFFLINE">Offline (Copy/Paste Prompt — 0đ)</option>
              <option value="AGY_CLI">Antigravity CLI (agy — 0đ API)</option>
              <option value="CLAUDE_CLI">Claude Code CLI (claude)</option>
              <option value="CODEX_CLI">Codex CLI (codex)</option>
              <option value="GEMINI">Google Gemini API</option>
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Model Gemini (Text / Vision)</span>
            <select value={geminiModel} onChange={e => setGeminiModel(e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2">
              {(testResult?.models?.length ? testResult.models : settings?.available_gemini_models ?? ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash']).map(m => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Model Gemini Tạo Ảnh</span>
            <select value={geminiImageModel} onChange={e => setGeminiImageModel(e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2">
              {(settings?.available_gemini_image_models ?? ['gemini-2.5-flash-image', 'imagen-3.0-generate-002']).map(m => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Model Google Veo (Gen Video AI)</span>
            <select value={geminiVideoModel} onChange={e => setGeminiVideoModel(e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2">
              {(settings?.available_gemini_video_models ?? ['veo-2.0-generate-001', 'veo-3.0-generate-preview', 'veo-3.0-fast-generate-preview']).map(m => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <label className="space-y-1 text-sm md:col-span-2">
            <span className="font-medium">
              GEMINI_API_KEY {settings?.gemini_api_key_configured && <span className="text-emerald-600">(Đã lưu: {settings.gemini_api_key_hint})</span>}
            </span>
            <input
              type="password"
              value={geminiKey}
              onChange={e => setGeminiKey(e.target.value)}
              placeholder={settings?.gemini_api_key_configured ? 'Nhập key mới nếu muốn thay...' : 'AIza...'}
              className="w-full rounded-lg border border-border bg-background px-3 py-2"
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Giới hạn request / ngày</span>
            <input type="number" min={1} max={5000} value={maxDaily} onChange={e => setMaxDaily(Number(e.target.value) || 200)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2" />
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={handleSave}><Save size={15} /> Lưu cài đặt</Button>
          <Button variant="outline" disabled={busy} onClick={handleTestGemini}>
            <PlugZap size={15} /> Kiểm tra kết nối Gemini
          </Button>
          {settings?.gemini_api_key_configured && (
            <Button variant="ghost" disabled={busy} onClick={async () => {
              await api.patchSettings({ clear_gemini_api_key: true, ai_mode: 'OFFLINE' })
              setAiMode('OFFLINE')
              onSettingsUpdated()
              await load()
            }}>Xóa Gemini Key</Button>
          )}
        </div>

        {testResult && (
          <div className={`rounded-lg border p-3 text-sm ${testResult.ok ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400'}`}>
            <p className="flex items-center gap-1.5 font-medium"><CheckCircle2 size={15} /> {testResult.message}</p>
            {testResult.models && testResult.models.length > 0 && (
              <p className="mt-1 text-xs">Models hỗ trợ: {testResult.models.slice(0, 8).join(', ')}</p>
            )}
          </div>
        )}
        {usage && (
          <p className="text-xs text-muted-foreground">
            Hôm nay: {usage.today_requests} request · {usage.today_input_tokens + usage.today_output_tokens} tokens · Tổng cache hit: {usage.total_cache_hits}
          </p>
        )}
      </section>

      {/* YOUTUBE DATA API */}
      <section className="space-y-4 rounded-2xl border border-border bg-card p-6">
        <div className="flex items-center gap-2">
          <Youtube size={18} />
          <h2 className="font-semibold">YouTube Data API v3 (Nghiên cứu Thị trường & Kênh Đối thủ)</h2>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-[16rem] flex-1 space-y-1 text-sm">
            <span className="font-medium">
              YOUTUBE_API_KEY {settings?.youtube_api_key_configured && <span className="text-emerald-600">(Đã lưu: {settings.youtube_api_key_hint})</span>}
            </span>
            <input
              type="password"
              value={youtubeKey}
              onChange={e => setYoutubeKey(e.target.value)}
              placeholder={settings?.youtube_api_key_configured ? 'Nhập key mới nếu muốn thay...' : 'AIza... (miễn phí 10.000 units/ngày trên Google Cloud)'}
              className="w-full rounded-lg border border-border bg-background px-3 py-2"
            />
          </label>
          <Button variant="outline" disabled={busy} onClick={handleTestYoutube}>
            <PlugZap size={15} /> Kiểm tra YouTube API
          </Button>
          {settings?.youtube_api_key_configured && (
            <Button variant="ghost" disabled={busy} onClick={async () => {
              await api.patchSettings({ clear_youtube_api_key: true })
              onSettingsUpdated()
              await load()
            }}>Xóa Key</Button>
          )}
        </div>
        {ytTestResult && (
          <p className={`text-sm ${ytTestResult.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>
            {ytTestResult.message}
          </p>
        )}
      </section>

      {/* PEXELS FREE B-ROLL */}
      <section className="space-y-4 rounded-2xl border border-border bg-card p-6">
        <h2 className="font-semibold">Kho B-roll miễn phí bản quyền (Pexels Video API · 0đ)</h2>
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-[16rem] flex-1 space-y-1 text-sm">
            <span className="font-medium">
              PEXELS_API_KEY {settings?.pexels_api_key_configured && <span className="text-emerald-600">(Đã lưu: {settings.pexels_api_key_hint})</span>}
            </span>
            <input
              type="password"
              value={pexelsKey}
              onChange={e => setPexelsKey(e.target.value)}
              placeholder={settings?.pexels_api_key_configured ? 'Nhập key mới nếu muốn thay...' : 'Miễn phí tại pexels.com/api để tìm video HD trực tiếp trong Storyboard'}
              className="w-full rounded-lg border border-border bg-background px-3 py-2"
            />
          </label>
          <Button size="sm" disabled={busy} onClick={handleSave}><Save size={14} /> Lưu Key</Button>
          {settings?.pexels_api_key_configured && (
            <Button variant="ghost" disabled={busy} onClick={async () => {
              await api.patchSettings({ clear_pexels_api_key: true })
              onSettingsUpdated()
              await load()
            }}>Xóa Key</Button>
          )}
        </div>
      </section>

      {/* COMFYUI REMOTE BRIDGE & FAL.AI VIDEO HUB */}
      <section className="space-y-4 rounded-2xl border border-border bg-card p-6">
        <h2 className="font-semibold">Cầu nối AI Video mở rộng (ComfyUI Wan2.2 / LTX-Video & fal.ai Kling / LivePortrait / MuseTalk)</h2>
        <div className="grid gap-4 md:grid-cols-3">
          <label className="space-y-1 text-sm md:col-span-2">
            <span className="font-medium">COMFYUI_URL (RunPod / Vast.ai / PC có GPU)</span>
            <input
              type="text"
              value={comfyUrl}
              onChange={e => setComfyUrl(e.target.value)}
              placeholder="http://127.0.0.1:8188 hoặc https://xxx-8188.proxy.runpod.net"
              className="w-full rounded-lg border border-border bg-background px-3 py-2"
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Workflow ComfyUI mặc định</span>
            <select value={comfyWorkflow} onChange={e => setComfyWorkflow(e.target.value)} className="w-full rounded-lg border border-border bg-background px-3 py-2">
              <option value="wan2_i2v">Wan 2.1 / 2.2 Image-to-Video</option>
              <option value="wan2_t2v">Wan 2.1 / 2.2 Text-to-Video</option>
              <option value="ltx_video">LTX-Video</option>
              <option value="liveportrait">LivePortrait Talking Head</option>
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" disabled={busy} onClick={async () => {
            setBusy(true)
            try {
              await api.patchSettings({ comfyui_url: comfyUrl.trim(), comfyui_workflow: comfyWorkflow })
              const res = await api.testComfyui()
              setComfyTestResult(res)
            } finally {
              setBusy(false)
            }
          }}><PlugZap size={14} /> Kiểm tra ComfyUI</Button>
          {comfyTestResult && (
            <span className={`text-xs ${comfyTestResult.ok ? 'text-emerald-600' : 'text-red-500'}`}>{comfyTestResult.message}</span>
          )}
        </div>

        <div className="grid gap-4 border-t border-border pt-4 md:grid-cols-3">
          <label className="space-y-1 text-sm md:col-span-2">
            <span className="font-medium">
              FAL_API_KEY {settings?.fal_api_key_configured && <span className="text-emerald-600">(Đã lưu: {settings.fal_api_key_hint})</span>}
            </span>
            <input
              type="password"
              value={falKey}
              onChange={e => setFalKey(e.target.value)}
              placeholder={settings?.fal_api_key_configured ? 'Nhập key mới nếu muốn thay...' : 'Trả tiền lẻ theo clip cho Kling, Wan2.2, LivePortrait, MuseTalk'}
              className="w-full rounded-lg border border-border bg-background px-3 py-2"
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Model fal.ai mặc định</span>
            <select value={falModel} onChange={e => setFalModel(e.target.value)} className="w-full rounded-lg border border-border bg-background px-3 py-2">
              {(settings?.available_fal_video_models ?? ['fal-ai/wan/v2.2-a14b/image-to-video', 'fal-ai/kling-video/v2.1/standard/image-to-video', 'fal-ai/ltx-video', 'fal-ai/live-portrait', 'fal-ai/musetalk']).map(m => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex gap-2">
          <Button size="sm" disabled={busy} onClick={handleSave}><Save size={14} /> Lưu cầu nối Video</Button>
          {settings?.fal_api_key_configured && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={async () => {
              await api.patchSettings({ clear_fal_api_key: true })
              onSettingsUpdated()
              await load()
            }}>Xóa FAL Key</Button>
          )}
        </div>
      </section>

      {/* TTS & RENDER PERFORMANCE */}
      <section className="space-y-4 rounded-2xl border border-border bg-card p-6">
        <h2 className="font-semibold">Lồng tiếng Nhật (Local + Cloud) & Tốc độ Render</h2>
        <div className="grid gap-4 md:grid-cols-3">
          <label className="space-y-1 text-sm">
            <span className="font-medium">VOICEVOX URL</span>
            <input type="text" value={voicevoxUrl} onChange={e => setVoicevoxUrl(e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2" />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">AivisSpeech URL</span>
            <input type="text" value={aivisUrl} onChange={e => setAivisUrl(e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2" />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Giọng Gemini TTS mặc định</span>
            <select value={geminiTtsVoice} onChange={e => setGeminiTtsVoice(e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2">
              {(settings?.available_gemini_tts_voices ?? ['Kore', 'Aoede', 'Puck', 'Charon', 'Fenrir', 'Leda']).map(v => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <label className="space-y-1 text-sm">
            <span className="font-medium">
              ElevenLabs API Key {settings?.elevenlabs_api_key_configured && <span className="text-emerald-600">({settings.elevenlabs_api_key_hint})</span>}
            </span>
            <input type="password" value={elevenKey} onChange={e => setElevenKey(e.target.value)} placeholder="Tùy chọn (opt-in)..."
              className="w-full rounded-lg border border-border bg-background px-3 py-2" />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">ElevenLabs Voice ID</span>
            <input type="text" value={elevenVoiceId} onChange={e => setElevenVoiceId(e.target.value)} placeholder="vd: 21m00Tcm4TlvDq8ikWAM"
              className="w-full rounded-lg border border-border bg-background px-3 py-2" />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Luồng render song song (1–4)</span>
            <input type="number" min={1} max={4} value={renderConcurrency} onChange={e => setRenderConcurrency(Number(e.target.value) || 2)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2" />
          </label>
        </div>
        <Button size="sm" disabled={busy} onClick={handleSave}><Save size={14} /> Lưu tất cả cấu hình</Button>
        {saveMsg && <p className="text-sm text-emerald-600 dark:text-emerald-400">{saveMsg}</p>}
      </section>
    </div>
  )
}
