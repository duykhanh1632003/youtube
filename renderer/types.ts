export type Motion = 'idle' | 'walk' | 'wave' | 'point' | 'talk' | 'think' | 'lie' | 'sit' | 'surprise' | 'look_up' | 'blink'
export type Emotion = 'neutral' | 'happy' | 'worried' | 'angry' | 'surprised' | 'thinking' | 'serious'
export type Background = 'bedroom_night' | 'office' | 'whiteboard' | 'meeting' | 'train' | 'izakaya'
export type Prop = 'bed' | 'alarm_clock' | 'thought_bubble' | 'laptop' | 'phone' | 'documents' | 'coffee' | 'brain' | 'bulb' | 'question' | 'arrow' | 'chart' | 'experiment'

export interface Placement {
  id: string
  x: number
  y: number
  scale: number
}

export interface Character extends Placement {
  rig_id: 'stickman_v1' | 'tachie_v1'
  motion: Motion
  accessory: 'none' | 'tie' | 'glasses' | 'hair'
  travel: number
  emotion?: Emotion
  sprite_asset_id?: string | null
  speaker_id?: string | null
  facing?: 'right' | 'left'
  label?: string | null
}

export interface DialogueLine {
  id: string
  speaker_id: string
  text_ja: string
  reading_ja?: string | null
  text_vi?: string | null
  emotion?: Emotion
  pause_ms?: number
  audio_asset_id?: string | null
  duration_ms?: number | null
}

export interface SubtitleCue {
  start_frame: number
  end_frame: number
  text_ja: string
  speaker_id?: string | null
}

export interface ChartBar {
  label: string
  value: number
  highlight?: boolean
}

export interface ChartData {
  title?: string | null
  bars: ChartBar[]
}

export interface Palette {
  background: string
  ink: string
  accent: string
  muted: string
}

export interface Scene {
  scene_id: string
  duration_frames: number
  narration_ja: string
  background_id: Background
  characters: Character[]
  props: (Placement & { asset_id: Prop; reveal: number })[]
  events: { target: string; action: Motion; at_ratio: number }[]
  camera: { preset: 'static' | 'slow_zoom' | 'pan'; strength: number }
  text: { label: string; x: number; y: number; reveal: number }[]
  title_ja?: string | null
  narration_vi?: string | null
  narration_reading_ja?: string | null
  dialogue?: DialogueLine[]
  background_asset_id?: string | null
  background_dim?: number
  visual_style?: 'stickman' | 'tachie' | 'hybrid'
  telop_style?: 'classic' | 'tv_jp' | 'minimal'
  chart_data?: ChartData | null
  sfx_asset_id?: string | null
  audio_asset_id?: string | null
  pause_after_ms?: number
  subtitle_lines?: SubtitleCue[]
  audio_envelope?: number[]
  image_prompt?: string | null
}

export interface Demo {
  schema_version: 1
  fps: number
  scenes: Scene[]
  aspect?: '16:9' | '9:16'
  palette?: Palette | null
  channel_name?: string | null
  bgm_asset_id?: string | null
  bgm_volume?: number
  burn_subtitles?: boolean
}

export interface RenderRuntime {
  images?: Record<string, HTMLImageElement>
  aspect?: '16:9' | '9:16'
  palette?: Palette
  channelName?: string | null
  burnSubtitles?: boolean
  subtitleText?: string | null
  activeSpeakerId?: string | null
  mouthAmplitude?: number
}

export interface ThumbnailSpec {
  top_line: string
  main_line: string
  sub_line: string
  accent_color?: string
  channel_name?: string | null
  background_asset_id?: string | null
  character_asset_id?: string | null
}
