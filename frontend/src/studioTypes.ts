import type { Demo, DialogueLine, Palette } from '../../renderer/types'

export type Stage = 'outline' | 'script' | 'storyboard' | 'review' | 'seo'

export interface Health {
  status: 'ok'
  ai_mode: 'OFFLINE' | 'GEMINI'
  gemini_configured?: boolean
  gemini_model?: string
  ffmpeg: string | null
  ffprobe: string | null
  ffmpeg_install: string | null
  voicevox: string | null
  aivisspeech?: string | null
}

export interface AppSettings {
  ai_mode: 'OFFLINE' | 'GEMINI'
  effective_ai_mode: 'OFFLINE' | 'GEMINI'
  gemini_model: string
  gemini_api_key_configured: boolean
  gemini_api_key_hint: string | null
  free_cloud_enabled: boolean
  voicevox_url: string
  aivis_url: string
  default_tts_engine: 'voicevox' | 'aivisspeech' | 'manual'
  max_daily_requests: number
  available_gemini_models: string[]
}

export interface SpeakerProfile {
  id: string
  name: string
  role: 'host' | 'assistant' | 'narrator'
  engine: 'voicevox' | 'aivisspeech' | 'manual'
  style_id: number
  speaker_label: string
  speed: number
  pitch: number
  intonation: number
  volume: number
  default_sprite_asset_id?: string | null
}

export interface OutlineChapter {
  chapter_id: string
  title_ja: string
  title_vi: string
  summary_ja: string
  summary_vi: string
  estimated_seconds: number
}

export interface OutlineData {
  hook_ja: string
  hook_vi: string
  chapters: OutlineChapter[]
  takeaways_ja: string[]
  claims_to_verify: string[]
  estimated_seconds: number
}

export interface ScriptSceneItem {
  scene_id: string
  title_ja: string
  narration_ja: string
  narration_reading_ja?: string | null
  narration_vi: string
  dialogue: DialogueLine[]
  visual_note: string
  source_ids: string[]
}

export interface ScriptData {
  scenes: ScriptSceneItem[]
}

export interface ReviewFinding {
  severity: 'info' | 'warning' | 'error'
  scene_id?: string | null
  issue: string
  suggestion: string
}

export interface ReviewData {
  overall_score: number
  japanese_naturalness_note: string
  findings: ReviewFinding[]
}

export interface SeoData {
  titles_ja: string[]
  description_ja: string
  tags_ja: string[]
  thumbnail: {
    top_line: string
    main_line: string
    sub_line: string
    background_asset_id?: string | null
    character_asset_id?: string | null
    accent_color: string
  }
}

export interface Project {
  id: string
  title: string
  topic: string
  channel_name: string
  style_preset: string
  visual_mode: 'stickman' | 'tachie' | 'hybrid'
  aspect: '16:9' | '9:16'
  target_seconds: number
  source_notes: string
  palette: Palette
  speakers: SpeakerProfile[]
  reading_dict: Record<string, string>
  outline: OutlineData | null
  script: ScriptData | null
  storyboard: Demo | null
  review: ReviewData | null
  seo: SeoData | null
  bgm_asset_id?: string | null
  bgm_volume: number
  burn_subtitles: boolean
  revision: number
  created_at: string
  updated_at: string
}

export interface AssetItem {
  id: string
  kind: 'background' | 'tachie' | 'bgm' | 'sfx' | 'voice_manual'
  name: string
  filename: string
  mime_type: string
  size_bytes: number
  duration_ms?: number | null
  credit: string
  license: string
  tags: string[]
  created_at: string
}

export interface JobItem {
  id: string
  project_id: string
  kind: string
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'
  progress: number
  total_steps: number
  message: string
  result?: {
    export_dir?: string
    aspect?: string
    cache_hits?: number
    total_scenes?: number
    files?: string[]
  } | null
  error?: string | null
  created_at: string
  updated_at: string
}

export interface ExportBundle {
  job_id: string
  files: { name: string; size_bytes: number }[]
  report?: {
    aspect?: string
    cache_hits?: number
    scenes_rendered?: number
    probe?: {
      video?: { width: number; height: number; fps: number; frames: number; duration_sec: number }
      size_bytes?: number
    }
  } | null
}

export interface TtsSpeakerOption {
  engine: 'voicevox' | 'aivisspeech'
  style_id: number
  speaker_name: string
  style_name: string
  label: string
  credit_text: string
}
