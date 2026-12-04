import { Plus } from 'lucide-react'
import { useState } from 'react'
import { api } from '../api'
import { Button } from '../components/ui/button'
import type { SpeakerProfile } from '../studioTypes'
import { Stepper } from './ProjectsPage'

interface Props {
  onCreated: (id: string) => void
}

export function NewProjectPage({ onCreated }: Props) {
  const [title, setTitle] = useState('')
  const [topic, setTopic] = useState('')
  const [channelName, setChannelName] = useState('ココロの研究室')
  const [stylePreset, setStylePreset] = useState('psychology_office')
  const [visualMode, setVisualMode] = useState<'hybrid' | 'stickman' | 'tachie'>('hybrid')
  const [aspect, setAspect] = useState<'16:9' | '9:16'>('16:9')
  const [targetSeconds, setTargetSeconds] = useState(180)
  const [dialogueMode, setDialogueMode] = useState<'single' | 'duo'>('single')
  const [sourceNotes, setSourceNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim() || !topic.trim()) {
      setErr('Vui lòng nhập Tên dự án và Chủ đề video.')
      return
    }
    setBusy(true)
    setErr(null)
    const speakers: SpeakerProfile[] = [
      {
        id: 'main',
        name: 'ケンジ',
        role: dialogueMode === 'duo' ? 'host' : 'narrator',
        engine: 'voicevox',
        style_id: 3,
        speaker_label: 'ずんだもん (ノーマル)',
        speed: 1.0,
        pitch: 0.0,
        intonation: 1.0,
        volume: 1.0,
      },
    ]
    if (dialogueMode === 'duo') {
      speakers.push({
        id: 'assistant',
        name: 'ミサキ',
        role: 'assistant',
        engine: 'voicevox',
        style_id: 2,
        speaker_label: '四国めたん (ノーマル)',
        speed: 1.0,
        pitch: 0.0,
        intonation: 1.0,
        volume: 1.0,
      })
    }

    try {
      const created = await api.createProject({
        title: title.trim(),
        topic: topic.trim(),
        channel_name: channelName.trim() || 'My JP Channel',
        style_preset: stylePreset,
        visual_mode: visualMode,
        aspect,
        target_seconds: targetSeconds,
        source_notes: sourceNotes,
        speakers,
      })
      onCreated(created.id)
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Không tạo được dự án')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <Stepper />
      <form onSubmit={handleSubmit} className="space-y-4 rounded-2xl border border-border bg-card p-6">
        <h2 className="font-semibold">Tạo dự án video tiếng Nhật mới</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span className="font-medium">Tên dự án (quản lý nội bộ) *</span>
            <input type="text" required value={title} onChange={e => setTitle(e.target.value)}
              placeholder="Ví dụ: Tập 01 - Hiệu ứng Zeigarnik nơi công sở"
              className="w-full rounded-lg border border-border bg-background px-3 py-2" />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Tên kênh (hiển thị góc video / thumbnail)</span>
            <input type="text" lang="ja" value={channelName} onChange={e => setChannelName(e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2" />
          </label>
        </div>

        <label className="block space-y-1 text-sm">
          <span className="font-medium">Chủ đề & Ý tưởng chính (nhập tiếng Việt hoặc tiếng Nhật) *</span>
          <textarea rows={3} required value={topic} onChange={e => setTopic(e.target.value)}
            placeholder="Ví dụ: Giải thích vì sao nhân viên Nhật hay stress tối Chủ nhật và 3 cách viết ra giấy giúp giảm lo âu..."
            className="w-full rounded-lg border border-border bg-background px-3 py-2" />
        </label>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1 text-sm">
            <span className="font-medium">Lĩnh vực / Phong cách</span>
            <select value={stylePreset} onChange={e => setStylePreset(e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2">
              <option value="psychology_office">Tâm lý học / Công sở</option>
              <option value="science_weather">Khoa học / Thiên tai</option>
              <option value="storytelling">Kể chuyện / Bài học</option>
              <option value="tech_business">Công nghệ / Kinh doanh</option>
              <option value="custom">Tự do (Linh hoạt)</option>
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Phong cách hình ảnh</span>
            <select value={visualMode} onChange={e => setVisualMode(e.target.value as 'hybrid' | 'stickman' | 'tachie')}
              className="w-full rounded-lg border border-border bg-background px-3 py-2">
              <option value="hybrid">Hybrid (Stickman + Tachie + Ảnh AI)</option>
              <option value="tachie">Tachie (Nhân vật 2D + Ảnh nền)</option>
              <option value="stickman">Stickman 2D thuần</option>
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Định dạng khung hình</span>
            <select value={aspect} onChange={e => setAspect(e.target.value as '16:9' | '9:16')}
              className="w-full rounded-lg border border-border bg-background px-3 py-2">
              <option value="16:9">16:9 (Video dài YouTube)</option>
              <option value="9:16">9:16 (YouTube Shorts)</option>
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Thời lượng mục tiêu (giây)</span>
            <input type="number" min={15} max={1800} value={targetSeconds} onChange={e => setTargetSeconds(Number(e.target.value) || 180)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2" />
          </label>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span className="font-medium">Số nhân vật lồng tiếng</span>
            <select value={dialogueMode} onChange={e => setDialogueMode(e.target.value as 'single' | 'duo')}
              className="w-full rounded-lg border border-border bg-background px-3 py-2">
              <option value="single">1 giọng đọc (Narrator)</option>
              <option value="duo">2 nhân vật đối thoại (掛け合い · giữ chân tốt hơn)</option>
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Tài liệu nguồn / Ghi chú tham khảo (tùy chọn)</span>
            <input type="text" value={sourceNotes} onChange={e => setSourceNotes(e.target.value)}
              placeholder="Link bài báo, DOI, số liệu thật để AI không bịa..."
              className="w-full rounded-lg border border-border bg-background px-3 py-2" />
          </label>
        </div>

        {err && <p className="text-sm text-red-500">{err}</p>}
        <Button type="submit" disabled={busy}><Plus size={16} /> {busy ? 'Đang tạo...' : 'Tạo dự án & Mở Studio'}</Button>
      </form>
    </div>
  )
}
