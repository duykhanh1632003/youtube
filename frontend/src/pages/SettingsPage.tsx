import { CheckCircle2, KeyRound, PlugZap, Save } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../api'
import { Button } from '../components/ui/button'
import type { AppSettings } from '../studioTypes'

type Theme = 'system' | 'light' | 'dark'

interface Props {
  theme: Theme
  onThemeChange: (t: Theme) => void
  onSettingsUpdated: () => void
}

export function SettingsPage({ theme, onThemeChange, onSettingsUpdated }: Props) {
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [aiMode, setAiMode] = useState<'OFFLINE' | 'GEMINI'>('OFFLINE')
  const [geminiModel, setGeminiModel] = useState('gemini-2.5-flash')
  const [geminiKey, setGeminiKey] = useState('')
  const [voicevoxUrl, setVoicevoxUrl] = useState('http://127.0.0.1:50021')
  const [aivisUrl, setAivisUrl] = useState('http://127.0.0.1:10101')
  const [maxDaily, setMaxDaily] = useState(200)
  const [usage, setUsage] = useState<{ today_requests: number; today_input_tokens: number; today_output_tokens: number; total_cache_hits: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string; models?: string[] } | null>(null)
  const [saveMsg, setSaveMsg] = useState<string | null>(null)

  const load = async () => {
    try {
      const [s, u] = await Promise.all([api.getSettings(), api.getUsage()])
      setSettings(s)
      setAiMode(s.ai_mode)
      setGeminiModel(s.gemini_model)
      setVoicevoxUrl(s.voicevox_url)
      setAivisUrl(s.aivis_url)
      setMaxDaily(s.max_daily_requests)
      setUsage(u)
    } catch {
      // Backend might be offline in unit tests
    }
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
        gemini_model: geminiModel.trim() || 'gemini-2.5-flash',
        voicevox_url: voicevoxUrl.trim(),
        aivis_url: aivisUrl.trim(),
        max_daily_requests: maxDaily,
      }
      if (geminiKey.trim()) {
        patch.gemini_api_key = geminiKey.trim()
      }
      const updated = await api.patchSettings(patch)
      setSettings(updated)
      setGeminiKey('')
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

  const handleClearKey = async () => {
    setBusy(true)
    try {
      const updated = await api.patchSettings({ clear_gemini_api_key: true, ai_mode: 'OFFLINE' })
      setSettings(updated)
      setAiMode('OFFLINE')
      onSettingsUpdated()
    } finally {
      setBusy(false)
    }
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
        <p className="text-sm text-muted-foreground">Chế độ AI · {settings?.effective_ai_mode === 'GEMINI' ? `Gemini (${settings.gemini_model})` : 'Offline'}</p>
      </section>

      <section className="space-y-4 rounded-2xl border border-border bg-card p-6">
        <div className="flex items-center gap-2">
          <KeyRound size={18} />
          <h2 className="font-semibold">Cấu hình Model AI (Google Gemini)</h2>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span className="font-medium">Chế độ AI</span>
            <select value={aiMode} onChange={e => setAiMode(e.target.value as 'OFFLINE' | 'GEMINI')}
              className="w-full rounded-lg border border-border bg-background px-3 py-2">
              <option value="OFFLINE">Offline (Chỉ Copy/Paste Prompt — 0đ)</option>
              <option value="GEMINI">Google Gemini API (Tạo trực tiếp trong app)</option>
            </select>
          </label>

          <label className="space-y-1 text-sm">
            <span className="font-medium">Model Gemini</span>
            <select value={geminiModel} onChange={e => setGeminiModel(e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2">
              {(testResult?.models?.length ? testResult.models : settings?.available_gemini_models ?? ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash']).map(m => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <label className="space-y-1 text-sm">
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
            <span className="font-medium">Giới hạn request / ngày (chống tốn quota)</span>
            <input
              type="number" min={1} max={5000}
              value={maxDaily}
              onChange={e => setMaxDaily(Number(e.target.value) || 200)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2"
            />
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={handleSave}><Save size={15} /> Lưu cài đặt</Button>
          <Button variant="outline" disabled={busy} onClick={handleTestGemini}>
            <PlugZap size={15} /> Kiểm tra kết nối Gemini
          </Button>
          {settings?.gemini_api_key_configured && (
            <Button variant="ghost" disabled={busy} onClick={handleClearKey}>Xóa API Key</Button>
          )}
        </div>

        {saveMsg && <p className="text-sm text-emerald-600 dark:text-emerald-400">{saveMsg}</p>}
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

      <section className="space-y-4 rounded-2xl border border-border bg-card p-6">
        <h2 className="font-semibold">Engine Lồng Tiếng Nhật Local (TTS)</h2>
        <div className="grid gap-4 md:grid-cols-2">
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
        </div>
        <Button size="sm" disabled={busy} onClick={handleSave}><Save size={14} /> Lưu cấu hình TTS</Button>
      </section>
    </div>
  )
}
