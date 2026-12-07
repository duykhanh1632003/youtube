import { Check, ClipboardCopy, Sparkles, Upload } from 'lucide-react'
import { useState } from 'react'
import { api } from '../api'
import { aiModeBadge, isAiActive, type AiMode, type Project, type Stage } from '../studioTypes'
import { Button } from './ui/button'

interface Props {
  project: Project
  stage: Stage
  title: string
  aiMode: AiMode
  onProjectUpdate: (project: Project) => void
}

export function PromptWorkbench({ project, stage, title, aiMode, onProjectUpdate }: Props) {
  const [busy, setBusy] = useState(false)
  const [manualOpen, setManualOpen] = useState(false)
  const [promptText, setPromptText] = useState('')
  const [jsonInput, setJsonInput] = useState('')
  const [extraNote, setExtraNote] = useState('')
  const [copied, setCopied] = useState(false)
  const [statusMsg, setStatusMsg] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const handleGenerateAi = async (bypassCache = false) => {
    setBusy(true)
    setErrorMsg(null)
    setStatusMsg(null)
    try {
      const res = await api.runAiStage(project.id, stage, extraNote, bypassCache)
      onProjectUpdate(res.project)
      setStatusMsg(
        res.meta.cached
          ? `Đã dùng kết quả cache (${res.meta.model}, 0 token).`
          : `Gemini (${res.meta.model}) tạo xong · ${res.meta.input_tokens} in / ${res.meta.output_tokens} out token.`,
      )
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi gọi Gemini')
    } finally {
      setBusy(false)
    }
  }

  const handleLoadPrompt = async () => {
    setErrorMsg(null)
    try {
      const res = await api.buildPrompt(project.id, stage)
      const full = extraNote.trim()
        ? `${res.prompt}\n--- YÊU CẦU BỔ SUNG ---\n${extraNote.trim()}\n`
        : res.prompt
      setPromptText(full)
      setManualOpen(true)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không tạo được prompt')
    }
  }

  const handleCopyPrompt = async () => {
    if (!promptText) await handleLoadPrompt()
    const target = promptText || ''
    if (!target) return
    await navigator.clipboard.writeText(target)
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }

  const handleImportManual = async () => {
    if (stage === 'review') {
      setErrorMsg('Bước Review dùng Gemini hoặc kiểm tra cục bộ (không import thủ công).')
      return
    }
    setBusy(true)
    setErrorMsg(null)
    setStatusMsg(null)
    try {
      const res = await api.importStage(project.id, stage, jsonInput)
      onProjectUpdate(res.project)
      setStatusMsg('Đã kiểm tra schema và nhập JSON thành công.')
      setJsonInput('')
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'JSON không hợp lệ')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-semibold">{title}</h3>
          <p className="text-xs text-muted-foreground">
            Dùng trực tiếp Gemini API hoặc chuyển sang chế độ thủ công Copy Prompt / Dán JSON miễn phí.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            disabled={busy || !isAiActive(aiMode)}
            onClick={() => handleGenerateAi(false)}
          >
            <Sparkles size={14} />
            {busy ? 'Đang tạo...' : isAiActive(aiMode) ? `Tạo bằng ${aiModeBadge(aiMode)}` : 'Bật CLI hoặc Gemini ở Cài đặt'}
          </Button>
          {isAiActive(aiMode) && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => handleGenerateAi(true)}>
              Tạo lại mới
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => (manualOpen ? setManualOpen(false) : handleLoadPrompt())}>
            {manualOpen ? 'Ẩn thủ công' : 'Thủ công (Copy/Paste)'}
          </Button>
        </div>
      </div>

      <input
        type="text"
        value={extraNote}
        onChange={e => setExtraNote(e.target.value)}
        placeholder="Ghi chú thêm cho AI ở bước này (vd: nhấn mạnh ví dụ thực tế công sở Nhật, giữ giọng nhẹ nhàng...)"
        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
      />

      {statusMsg && <p className="text-xs text-emerald-600 dark:text-emerald-400">{statusMsg}</p>}
      {errorMsg && (
        <div className="space-y-2 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400">
          <p>{errorMsg}</p>
          {!isAiActive(aiMode) && (
            <a href="#settings" className="inline-block underline">Mở Cài đặt để bật CLI Agent (agy/claude/codex) hoặc GEMINI_API_KEY</a>
          )}
        </div>
      )}

      {manualOpen && (
        <div className="grid gap-3 border-t border-border pt-3 lg:grid-cols-2">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium">1. Prompt chuẩn (đã kèm danh sách asset)</span>
              <Button size="sm" variant="outline" onClick={handleCopyPrompt}>
                {copied ? <Check size={13} /> : <ClipboardCopy size={13} />}
                {copied ? 'Đã copy' : 'Copy Prompt'}
              </Button>
            </div>
            <textarea
              readOnly
              rows={8}
              value={promptText}
              className="w-full rounded-lg border border-border bg-muted/40 p-2 font-mono text-xs"
            />
          </div>
          {stage !== 'review' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium">2. Dán JSON kết quả vào đây</span>
                <Button size="sm" disabled={busy || !jsonInput.trim()} onClick={handleImportManual}>
                  <Upload size={13} />
                  Kiểm tra & Nhập JSON
                </Button>
              </div>
              <textarea
                rows={8}
                value={jsonInput}
                onChange={e => setJsonInput(e.target.value)}
                placeholder='Dán JSON (không cần ```json)...'
                className="w-full rounded-lg border border-border bg-background p-2 font-mono text-xs"
              />
            </div>
          )}
        </div>
      )}
    </section>
  )
}
