export type Motion =
  | 'idle' | 'walk' | 'wave' | 'point' | 'talk' | 'think' | 'lie' | 'sit' | 'surprise' | 'look_up' | 'blink'
  | 'nod' | 'shake_head' | 'jump_cheer' | 'point_board' | 'think_pose' | 'shock_recoil' | 'bow_jp' | 'angry_stomp'
export type CharacterEntrance = 'none' | 'slide_left' | 'slide_right' | 'pop_bounce' | 'drop_in' | 'zoom_in' | 'fade_rise' | 'walk_in'
export type CharacterExit = 'none' | 'fade_out' | 'slide_left' | 'slide_right' | 'pop_out'
export type CharacterAura = 'none' | 'sweat' | 'bulb' | 'sparkle' | 'anger' | 'question' | 'heart'
export type CameraShot = 'auto' | 'wide' | 'medium' | 'closeup_left' | 'closeup_right' | 'kenburns_drift' | 'impact_punch' | 'spotlight_speaker'
export type Emotion = 'neutral' | 'happy' | 'worried' | 'angry' | 'surprised' | 'thinking' | 'serious'
export type Background =
  | 'bedroom_night' | 'office' | 'whiteboard' | 'meeting' | 'train' | 'izakaya'
  | 'cafe_rain' | 'home_living' | 'kitchen_morning' | 'konbini_night' | 'city_crosswalk' | 'park_sunset'
  | 'gym_health' | 'science_lab' | 'brain_cosmos' | 'hospital_clinic' | 'university_lecture'
  | 'library_study' | 'space_cosmos' | 'micro_biology' | 'tech_datacenter' | 'finance_grid'
  | 'history_archive' | 'debate_stage'
export type Prop = 'bed' | 'alarm_clock' | 'thought_bubble' | 'laptop' | 'phone' | 'documents' | 'coffee' | 'brain' | 'bulb' | 'question' | 'arrow' | 'chart' | 'experiment'

export type TemplateId =
  | 'legacy_canvas'
  | 'hook_impact'
  | 'chapter_title'
  | 'illustrated_story'
  | 'dialogue_duo'
  | 'comparison_ng_ok'
  | 'bullet_reveal'
  | 'big_stat_counter'
  | 'manga_panels'
  | 'quote_study'
  | 'broll_cinematic'
  | 'three_bar_chart'
  | 'three_floating_cards'
  | 'three_brain_network'
  | 'three_data_globe'
  | 'three_kinetic_stage'
  | 'three_glb_showcase'
  | 'custom_code_scene'
  | 'case_story_spotlight'
  | 'mechanism_flow'
  | 'experiment_versus'
  | 'timeline_journey'
  | 'phone_chat_sim'
  | 'scale_meter_gauge'
  | 'anatomy_hotspot'
  | 'documentary_evidence_card'
  | 'visual_example_split'
  | 'multi_example_grid'
  | 'study_paper_cutout'
  | 'photo_story_fullbleed'
  | 'widescreen_map_journey'
  | 'cinematic_chapter_bumper'
  | 'panoramic_data_dashboard'
  | 'split_versus_arena'
  | 'quote_cinematic_portrait'
  | 'step_roadmap_horizontal'

export type CharacterPresence = 'auto' | 'stage_host' | 'mini_pip' | 'visual_only'
export type CharacterFraming = 'auto' | 'vtuber_bust' | 'full_body'
export type CharacterRenderStyle = '2d' | '3d'
export type TelopStyle = 'classic' | 'tv_jp' | 'minimal' | 'editorial_bar' | 'cinema_clean' | 'glass_pill'
export type VisualThemeId =
  | 'auto'
  | 'vox_editorial_paper'
  | 'kurzgesagt_cosmic'
  | 'nhk_documentary_slate'
  | 'tokyo_pop_variety'
  | 'cyber_matrix_neon'
  | 'warm_cafe_sketchbook'
  | 'medical_clean_mint'
  | 'historical_parchment'
  | 'wallstreet_emerald'
  | 'minimal_nordic_glass'
  | 'vintage_16mm_film'
  | 'retro_press_archive'
  | 'vhs_90s_analog'
  | 'ghibli_watercolor_storybook'
  | 'noir_detective_cinema'
  | 'ukiyoe_washi_japan'
  | 'blueprint_engineering'
  | 'chalkboard_classroom'

export type StingerType =
  | 'none'
  | 'auto'
  | 'diagonal_shutter'
  | 'radar_iris'
  | 'split_panels'
  | 'tape_flash'
  | 'neon_scanline'
  | 'page_turn_glide'
  | 'zoom_portal'
  | 'chapter_curtain'

export type SceneIntent =
  | 'auto'
  | 'hook'
  | 'everyday_case'
  | 'mechanism'
  | 'experiment'
  | 'mistake_vs_fix'
  | 'timeline'
  | 'chat_example'
  | 'summary_action'

export type CustomCodeMode = 'html' | 'three'

export type TransitionType =
  | 'cut'
  | 'fade' | 'fadeblack' | 'fadewhite' | 'dissolve'
  | 'smoothleft' | 'smoothright' | 'smoothup' | 'smoothdown'
  | 'slideleft' | 'slideright'
  | 'wipeleft' | 'wiperight' | 'wipeup' | 'wipedown'
  | 'zoomin' | 'circleopen' | 'circlecrop' | 'radial' | 'diagtl' | 'pixelize' | 'hlslice'
  | 'hblur' | 'coverleft' | 'coverright' | 'revealleft' | 'revealright'
  | 'vertopen' | 'horzopen' | 'squeezeh' | 'squeezev' | 'hlwind' | 'hrwind' | 'fadegrays' | 'rectcrop'
export type FxTag = 'shuchusen' | 'sparkle' | 'rain' | 'bokeh' | 'shake' | 'vignette'
export type ReactionBadge = 'none' | 'bang' | 'question' | 'bulb' | 'sweat' | 'fire'
export type SfxPreset = 'none' | 'pop' | 'whoosh' | 'chime' | 'impact' | 'buzzer' | 'sparkle'
export type ThumbnailPreset = 'impact_yellow' | 'split_vs' | 'magazine_clean' | 'shock_red' | 'manga_pop'
export type VisualSource = 'v2_template' | 'ai_image_motion' | 'ai_video' | 'stock_broll' | 'manual_clip'
export type CameraMotionPreset = 'auto' | 'zoom_in' | 'zoom_out' | 'pan_left' | 'pan_right' | 'dolly_cinematic' | 'static'
export type VideoFitMode = 'slow_fit' | 'pingpong' | 'loop' | 'trim'

export interface Placement {
  id: string
  x: number
  y: number
  scale: number
}

export type RigId =
  | 'stickman_v1'
  | 'tachie_v1'
  | 'anime_chibi'
  | 'vtuber_anime'
  | 'sensei_scholar'
  | 'mascot_cat'
  | 'business_flat'
  | 'cyber_bot'
  | 'custom_avatar'
  | 'ai_svg_rig'

export interface Character extends Placement {
  rig_id: RigId
  motion: Motion
  accessory: 'none' | 'tie' | 'glasses' | 'hair' | 'headphones' | 'hat' | 'ribbon' | 'bowtie'
  travel: number
  emotion?: Emotion
  sprite_asset_id?: string | null
  blink_asset_id?: string | null
  mouth_open_asset_id?: string | null
  expression_sprites?: Record<string, string> | null
  custom_character_id?: string | null
  avatar_config?: Record<string, unknown> | null
  speaker_id?: string | null
  facing?: 'right' | 'left'
  label?: string | null
  enter_motion?: CharacterEntrance
  exit_motion?: CharacterExit
  aura?: CharacterAura
  framing?: CharacterFraming
  render_style?: CharacterRenderStyle | null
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
  voice_style_prompt?: string | null
  speed?: number | null
  pitch?: number | null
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
  telop_style?: TelopStyle
  chart_data?: ChartData | null
  sfx_asset_id?: string | null
  audio_asset_id?: string | null
  pause_after_ms?: number
  subtitle_lines?: SubtitleCue[]
  audio_envelope?: number[]
  image_prompt?: string | null
  template?: TemplateId
  transition?: TransitionType
  transition_ms?: number
  fx?: FxTag[]
  reaction_badge?: ReactionBadge
  video_asset_id?: string | null
  sfx_preset?: SfxPreset
  template_data?: Record<string, unknown> | null
  beats?: Record<string, unknown>[]
  visual_source?: VisualSource
  video_prompt?: string | null
  camera_motion?: CameraMotionPreset
  video_fit_mode?: VideoFitMode
  reference_image_asset_id?: string | null
  video_takes?: string[]
  voice_style_prompt?: string | null
  kinetic_telop?: boolean
  keyword_highlights?: string[]
  model_asset_id?: string | null
  three_config?: Record<string, unknown> | null
  custom_code_mode?: CustomCodeMode
  custom_code?: string | null
  camera_shot?: CameraShot
  bgm_asset_id?: string | null
  scene_intent?: SceneIntent
  evidence_asset_id?: string | null
  secondary_asset_ids?: string[]
  evidence_caption_ja?: string | null
  evidence_credit?: string | null
  media_query_en?: string | null
  secondary_media_queries_en?: string[]
  character_presence?: CharacterPresence
  transition_stinger?: StingerType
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
  renderer_mode?: 'v1_canvas' | 'v2_template'
  style_bible?: string
  auto_sfx?: boolean
  show_progress_bar?: boolean
  visual_theme?: VisualThemeId
  variant_seed?: number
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

export interface V2StageRuntime {
  assetUrls: Record<string, string>
  aspect: '16:9' | '9:16'
  palette: Palette
  channelName: string
  burnSubtitles: boolean
  showProgressBar: boolean
  sceneIndex: number
  totalScenes: number
  sceneTitles?: string[]
  transparent?: boolean
  visualTheme?: VisualThemeId
  variantSeed?: number
}

export interface ThumbnailSpec {
  preset?: ThumbnailPreset
  top_line: string
  main_line: string
  sub_line: string
  accent_color?: string
  channel_name?: string | null
  background_asset_id?: string | null
  character_asset_id?: string | null
}
