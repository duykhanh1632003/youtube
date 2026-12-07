import type { Demo, DialogueLine, Palette, ThumbnailPreset } from '../../renderer/types'

export type Stage = 'outline' | 'script' | 'storyboard' | 'review' | 'seo'
export type AiMode = 'OFFLINE' | 'GEMINI' | 'AGY_CLI' | 'CLAUDE_CLI' | 'CODEX_CLI'
export type CliKind = 'agy' | 'claude' | 'codex'

export function isAiActive(mode: AiMode): boolean {
  return mode !== 'OFFLINE'
}

export function aiModeBadge(mode: AiMode, model?: string): string {
  if (mode === 'AGY_CLI') return `Antigravity CLI${model ? ` (${model})` : ''}`
  if (mode === 'CLAUDE_CLI') return `Claude CLI${model ? ` (${model})` : ''}`
  if (mode === 'CODEX_CLI') return `Codex CLI${model ? ` (${model})` : ''}`
  if (mode === 'GEMINI') return `Gemini${model ? ` (${model})` : ''}`
  return 'Offline'
}

export interface CliAgentInfo {
  id: CliKind
  mode: AiMode
  label: string
  installed: boolean
  path: string
  version: string
  configured_model: string
  available_models?: { id: string; label: string }[]
  effort?: string | null
  install_hint: string
}

export interface Health {
  status: 'ok'
  ai_mode: AiMode
  gemini_configured?: boolean
  gemini_model?: string
  cli_agents?: { id: CliKind; installed: boolean }[]
  youtube_configured?: boolean
  ffmpeg: string | null
  ffprobe: string | null
  ffmpeg_install: string | null
  voicevox: string | null
  aivisspeech?: string | null
  edge_tts?: boolean
}

export interface AppSettings {
  ai_mode: AiMode
  effective_ai_mode: AiMode
  gemini_model: string
  gemini_api_key_configured: boolean
  gemini_api_key_hint: string | null
  agy_cli_path?: string
  agy_model?: string
  agy_effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max'
  claude_cli_path?: string
  claude_model?: string
  codex_cli_path?: string
  codex_model?: string
  cli_role_overrides?: Record<string, AiMode>
  available_agent_roles?: string[]
  available_agy_efforts?: string[]
  gemini_image_model: string
  gemini_video_model?: string
  gemini_tts_model: string
  gemini_tts_voice: string
  youtube_api_key_configured: boolean
  youtube_api_key_hint: string | null
  pexels_api_key_configured?: boolean
  pexels_api_key_hint?: string | null
  comfyui_url?: string
  comfyui_workflow?: string
  fal_api_key_configured?: boolean
  fal_api_key_hint?: string | null
  fal_video_model?: string
  elevenlabs_api_key_configured: boolean
  elevenlabs_api_key_hint: string | null
  elevenlabs_voice_id: string
  free_cloud_enabled: boolean
  voicevox_url: string
  aivis_url: string
  default_tts_engine: 'edge_tts' | 'voicevox' | 'aivisspeech' | 'gemini_tts' | 'elevenlabs' | 'macos_say' | 'manual'
  max_daily_requests: number
  render_concurrency: number
  available_gemini_models: string[]
  available_gemini_image_models: string[]
  available_gemini_video_models?: string[]
  available_gemini_tts_voices: string[]
  available_fal_video_models?: string[]
}

export interface SpeakerProfile {
  id: string
  name: string
  role: 'host' | 'assistant' | 'narrator'
  engine: 'edge_tts' | 'voicevox' | 'aivisspeech' | 'gemini_tts' | 'elevenlabs' | 'macos_say' | 'manual'
  style_id: number
  voice_name?: string
  speaker_label: string
  speed: number
  pitch: number
  intonation: number
  volume: number
  default_sprite_asset_id?: string | null
  custom_character_id?: string | null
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
    preset?: ThumbnailPreset
    top_line: string
    main_line: string
    sub_line: string
    background_asset_id?: string | null
    character_asset_id?: string | null
    accent_color: string
  }
}

export type StoryStyle = 'science_explainer' | 'life_psychology' | 'book_framework' | 'career_finance' | 'balanced'

export interface Project {
  id: string
  title: string
  topic: string
  channel_name: string
  style_preset: string
  story_style?: StoryStyle
  visual_mode: 'stickman' | 'tachie' | 'hybrid'
  renderer_mode: 'v1_canvas' | 'v2_template'
  style_bible: string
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
  kind: 'background' | 'tachie' | 'bgm' | 'sfx' | 'voice_manual' | 'video_clip' | 'model_3d'
  name: string
  filename: string
  mime_type: string
  size_bytes: number
  duration_ms?: number | null
  credit: string
  license: string
  source_url?: string
  license_url?: string
  author?: string
  attribution_required?: boolean
  tags: string[]
  created_at: string
}

export interface WebMediaCandidate {
  provider: 'wikimedia' | 'openverse' | 'pexels'
  source_id: string
  title: string
  thumbnail_url: string
  download_url: string
  page_url: string
  author: string
  license_code: string
  license_url: string
  attribution_required: boolean
  attribution_badge: string
  width: number
  height: number
  mime_type: string
}

export interface AutopilotStep {
  id: string
  label: string
  status: 'pending' | 'running' | 'succeeded' | 'warning' | 'skipped' | 'failed'
  detail: string
  duration_ms: number
}

export interface AutopilotResult {
  project_id?: string
  steps?: AutopilotStep[]
  warnings?: string[]
  config?: {
    quality?: 'draft_720p' | 'standard_1080p' | 'high_1080p'
    visual_strategy?: 'web_evidence_hybrid' | 'web_plus_ai' | 'template_only' | 'ai_images'
    voice_mode?: 'edge_tts' | 'macos_say' | 'project'
    include_shorts?: boolean
  }
  export_job_id?: string
  shorts_export_job_id?: string
  export_dir?: string
  aspect?: string
  renderer_mode?: string
  cache_hits?: number
  total_scenes?: number
  files?: string[]
  probe?: {
    video?: { width: number; height: number; fps: number; frames: number; duration_sec: number }
    size_bytes?: number
  }
}

export interface JobItem {
  id: string
  project_id: string
  kind: string
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'
  progress: number
  total_steps: number
  message: string
  result?: AutopilotResult | null
  error?: string | null
  created_at: string
  updated_at: string
}

export interface ExportBundle {
  job_id: string
  files: { name: string; size_bytes: number }[]
  report?: {
    aspect?: string
    renderer_mode?: string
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

export interface KeywordSuggestion {
  keyword: string
  intent: string
  source_query: string
  demand_score: number
}

export interface NicheVideoItem {
  video_id: string
  url: string
  title: string
  channel_id: string
  channel_title: string
  subscribers: number
  published_at: string
  age_days: number
  duration_sec: number
  views: number
  likes: number
  comments: number
  velocity_per_day: number
  outlier_score: number
  views_per_sub: number
  thumbnail_url: string
  is_small_channel_hit: boolean
}

export interface WatchlistChannel {
  channel_id: string
  title: string
  handle: string
  thumbnail_url: string
  subscribers: number
  total_views: number
  video_count: number
  avg_views: number
  median_views: number
  niche_tag: string
  notes: string
  top_videos: {
    video_id: string
    title: string
    views: number
    published_at: string
    duration_sec: number
    thumbnail_url: string
    outlier_score: number
  }[]
  last_synced_at: string
}

export interface ResearchReport {
  id: string
  kind: string
  query: string
  source_id: string
  payload: {
    video: {
      video_id: string
      url: string
      title: string
      channel_title: string
      views: number
      likes: number
      duration_sec: number
      thumbnail_url: string
      top_comments: string[]
      transcript: string
    }
    analysis: {
      summary_vi: string
      hook_analysis: Record<string, string>
      pacing_blueprint: { segment: string; purpose: string; visual_style_note: string }[]
      title_thumbnail_breakdown: Record<string, string>
      audience_insights: { what_viewers_loved?: string[]; unanswered_questions_gaps?: string[] }
      original_angle_proposal: { recommended_topic_vi?: string; recommended_title_ja?: string; hook_idea_ja?: string; differentiation_points?: string[] }
    }
    meta: { cached: boolean; model: string }
  }
  created_at: string
}

export interface TranscriptSegment {
  start_sec: number
  end_sec: number
  text: string
}

export interface CompetitorBeat {
  beat_id: string
  time_range: string
  role: string
  original_ja: string
  summary_vi: string
  retention_technique: string
  weakness_or_gap: string
}

export interface ExtractedScriptResult {
  video: {
    video_id: string
    url: string
    title: string
    channel_title: string
    views: number
    likes: number
    duration_sec: number
    thumbnail_url: string
    top_comments: string[]
    transcript: string
  }
  transcript_source: 'manual_override' | 'yt_dlp_subs' | 'timedtext' | 'gemini_audio' | 'none'
  segments: TranscriptSegment[]
  transcript_text: string
  deconstruction: {
    summary_vi: string
    hook_pattern: string
    beats: CompetitorBeat[]
  }
}

export interface OriginalitySceneCheck {
  scene_id: string
  similarity_pct: number
  longest_shared_chars: number
  longest_shared_snippet: string
  risk: 'safe' | 'review' | 'high_risk'
}

export interface OriginalityReport {
  originality_score: number
  passed: boolean
  high_risk_count: number
  review_count: number
  scenes: OriginalitySceneCheck[]
  copyright_checklist: { id: string; status: 'pass' | 'warn'; label: string; detail: string }[]
}

export interface RewriteSceneItem {
  scene_id: string
  beat_ref?: string
  title_ja: string
  narration_ja: string
  narration_reading_ja?: string | null
  narration_vi: string
  dialogue: DialogueLine[]
  visual_note: string
  image_prompt: string
  video_prompt: string
  recommended_visual_source: 'v2_template' | 'ai_image_motion' | 'ai_video'
  recommended_template: string
  voice_style_prompt: string
}

export interface RewriteResult {
  rewrite: {
    title_ja: string
    topic_vi: string
    angle_summary_vi: string
    differentiation_points: string[]
    scenes: RewriteSceneItem[]
  }
  originality: OriginalityReport
  source_title: string
  source_url: string
  strategy: string
  meta: { cached: boolean; model: string }
}

export interface PexelsVideoItem {
  pexels_id: number | string
  duration_sec: number
  thumbnail_url: string
  author: string
  page_url: string
  download_url: string
  width: number
  height: number
}

export interface CustomCharacter {
  id: string
  name: string
  archetype:
    | 'vtuber_anime'
    | 'sensei_scholar'
    | 'anime_chibi'
    | 'mascot_cat'
    | 'business_flat'
    | 'cyber_bot'
    | 'stickman_v1'
    | 'tachie_v1'
    | 'ai_svg_rig'
  config: Record<string, unknown>
  created_at: string
  updated_at: string
}

export interface ChannelPreset {
  id: string
  name: string
  badge: string
  description: string
  aspect: '16:9' | '9:16'
  visual_mode: 'hybrid' | 'stickman' | 'tachie'
  renderer_mode: 'v2_template' | 'v1_canvas'
  default_template: string
  recommended_rig_id: string
  channel_name: string
  style_bible: string
  palette: Palette
  speakers: SpeakerProfile[]
}

export interface ProjectIdea {
  title: string
  topic: string
  channel_name: string
  style_preset: 'psychology_office' | 'science_weather' | 'storytelling' | 'tech_business' | 'custom'
  story_style?: StoryStyle
  visual_mode: 'hybrid' | 'stickman' | 'tachie'
  renderer_mode: 'v2_template' | 'v1_canvas'
  aspect: '16:9' | '9:16'
  target_seconds: number
  dialogue_mode: 'single' | 'duo'
  style_bible: string
  source_notes: string
}

export interface TopicIdeaSuggestion {
  id: string
  title_vi: string
  title_ja: string
  hook_vi: string
  angle_tag: string
  seed_prompt: string
  estimated_minutes: number
  ctr_score: number
}
