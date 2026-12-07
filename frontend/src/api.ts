import type {
  AppSettings,
  AssetItem,
  ChannelPreset,
  CliAgentInfo,
  CliKind,
  CustomCharacter,
  ExportBundle,
  ExtractedScriptResult,
  JobItem,
  KeywordSuggestion,
  NicheVideoItem,
  OriginalityReport,
  OriginalitySceneCheck,
  PexelsVideoItem,
  Project,
  ProjectIdea,
  ResearchReport,
  RewriteResult,
  RewriteSceneItem,
  Stage,
  TopicIdeaSuggestion,
  TtsSpeakerOption,
  WatchlistChannel,
  WebMediaCandidate,
} from './studioTypes'

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  })
  if (!res.ok) {
    let msg = `HTTP ${res.status}`
    try {
      const err = await res.json()
      if (typeof err.detail === 'string') msg = err.detail
      else if (Array.isArray(err.detail)) msg = err.detail.map((e: { loc?: unknown[]; msg?: string }) => `${(e.loc ?? []).join('.')}: ${e.msg}`).join('; ')
    } catch {
      // ignore parse failure
    }
    throw new Error(msg)
  }
  return res.json() as Promise<T>
}

export const api = {
  getSettings: () => apiJson<AppSettings>('/api/settings'),
  patchSettings: (body: Record<string, unknown>) =>
    apiJson<AppSettings>('/api/settings', { method: 'PATCH', body: JSON.stringify(body) }),
  testGemini: () =>
    apiJson<{ ok: boolean; models: string[]; active_model: string; message: string }>('/api/providers/gemini/test', { method: 'POST' }),
  testYoutube: () =>
    apiJson<{ ok: boolean; message: string }>('/api/providers/youtube/test', { method: 'POST' }),
  testComfyui: () =>
    apiJson<{ ok: boolean; message: string; devices?: string[] }>('/api/providers/comfyui/test', { method: 'POST' }),
  listClis: (refresh = false) =>
    apiJson<{ clis: CliAgentInfo[] }>(refresh ? '/api/providers/clis?refresh=true' : '/api/providers/clis'),
  testCli: (cliKind: CliKind) =>
    apiJson<{ ok: boolean; cli: CliKind; path: string; version: string; active_model: string; duration_ms: number; message: string }>(
      `/api/providers/cli/${cliKind}/test`,
      { method: 'POST' },
    ),
  getUsage: () =>
    apiJson<{
      day_utc: string
      today_requests: number
      today_input_tokens: number
      today_output_tokens: number
      total_requests: number
      total_cache_hits: number
    }>('/api/usage'),

  // Research & Competitor Intelligence
  mineKeywords: (seed: string, expandModifiers = true) =>
    apiJson<{ seed: string; count: number; keywords: KeywordSuggestion[] }>('/api/research/keywords', {
      method: 'POST',
      body: JSON.stringify({ seed, expand_modifiers: expandModifiers }),
    }),
  scanNiche: (body: { query: string; max_results?: number; published_days?: number; duration?: string; max_subs?: number | null }) =>
    apiJson<{
      youtube_api_configured: boolean
      query: string
      opportunity_score: number | null
      opportunity_note: string
      keywords: KeywordSuggestion[]
      videos: NicheVideoItem[]
      channels: { channel_id: string; title: string; subscribers: number; avg_channel_views: number; video_count: number }[]
    }>('/api/research/niche-scan', { method: 'POST', body: JSON.stringify(body) }),
  listWatchlist: () => apiJson<{ channels: WatchlistChannel[] }>('/api/research/watchlist'),
  addWatchlist: (channel: string, nicheTag = '', notes = '') =>
    apiJson<WatchlistChannel>('/api/research/watchlist', {
      method: 'POST',
      body: JSON.stringify({ channel, niche_tag: nicheTag, notes }),
    }),
  syncWatchlist: (channelId: string) =>
    apiJson<WatchlistChannel>(`/api/research/watchlist/${encodeURIComponent(channelId)}/sync`, { method: 'POST' }),
  deleteWatchlist: (channelId: string) =>
    apiJson<{ deleted: boolean }>(`/api/research/watchlist/${encodeURIComponent(channelId)}`, { method: 'DELETE' }),
  analyzeVideoXRay: (body: { video: string; transcript_override?: string; comments_override?: string; title_override?: string }) =>
    apiJson<ResearchReport>('/api/research/video-xray', { method: 'POST', body: JSON.stringify(body) }),
  listResearchReports: () => apiJson<{ reports: ResearchReport[] }>('/api/research/reports'),
  deleteResearchReport: (id: string) => apiJson<{ deleted: boolean }>(`/api/research/reports/${id}`, { method: 'DELETE' }),
  reportToProject: (id: string) => apiJson<Project>(`/api/research/reports/${id}/to-project`, { method: 'POST' }),
  extractCompetitorScript: (body: { video: string; transcript_override?: string; allow_audio_fallback?: boolean }) =>
    apiJson<ExtractedScriptResult>('/api/research/extract-script', { method: 'POST', body: JSON.stringify(body) }),
  rewriteOriginalScript: (body: {
    source_title: string
    source_url: string
    source_transcript: string
    source_beats?: unknown[]
    top_comments?: string[]
    strategy: string
    new_angle_note?: string
    target_seconds?: number
  }) => apiJson<RewriteResult>('/api/research/rewrite-original', { method: 'POST', body: JSON.stringify(body) }),
  checkOriginality: (body: { source_transcript: string; scenes: unknown[] }) =>
    apiJson<OriginalityReport>('/api/research/check-originality', { method: 'POST', body: JSON.stringify(body) }),
  rewriteSingleScene: (body: { source_transcript: string; scene: RewriteSceneItem; instruction?: string }) =>
    apiJson<{ scene: RewriteSceneItem; scene_check: OriginalitySceneCheck }>('/api/research/rewrite-scene', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  rewriteToProject: (body: {
    rewrite: RewriteResult['rewrite']
    originality?: OriginalityReport
    source_title: string
    source_url: string
    strategy: string
  }) => apiJson<Project>('/api/research/rewrite-to-project', { method: 'POST', body: JSON.stringify(body) }),

  // Projects
  listProjects: () => apiJson<{ projects: Project[] }>('/api/projects'),
  createProject: (body: Record<string, unknown>) =>
    apiJson<Project>('/api/projects', { method: 'POST', body: JSON.stringify(body) }),
  createDemoProject: () =>
    apiJson<Project>('/api/projects/demo', { method: 'POST' }),
  aiAutofillProject: (body: {
    niche: string
    seed_idea?: string
    aspect?: '16:9' | '9:16' | null
    target_seconds?: number | null
    story_style?: string
    preset_id?: string
    host_character_id?: string | null
    cohost_character_id?: string | null
    character_render_style?: '2d' | '3d' | null
    visual_theme?: string | null
    auto_create?: boolean
    bypass_cache?: boolean
  }) =>
    apiJson<{
      idea: ProjectIdea
      project: Project | null
      meta: { cached: boolean; model: string; input_tokens: number; output_tokens: number }
    }>('/api/projects/ai-autofill', { method: 'POST', body: JSON.stringify(body) }),
  suggestTopicIdeas: (body: {
    niche: string
    story_style?: string
    aspect?: '16:9' | '9:16' | null
    count?: number
    exclude_titles?: string[]
    refresh_nonce?: number
    bypass_cache?: boolean
  }) =>
    apiJson<{
      niche: string
      ideas: TopicIdeaSuggestion[]
      meta: { cached: boolean; model: string; input_tokens: number; output_tokens: number }
    }>('/api/projects/ai-suggest-ideas', { method: 'POST', body: JSON.stringify(body) }),
  startAutopilot: (body: {
    niche: string
    seed_idea?: string
    aspect?: '16:9' | '9:16' | null
    target_seconds?: number | null
    story_style?: string
    preset_id?: string
    host_character_id?: string | null
    cohost_character_id?: string | null
    character_render_style?: '2d' | '3d' | null
    visual_theme?: string | null
    quality?: 'draft_720p' | 'standard_1080p' | 'high_1080p'
    visual_strategy?: 'web_evidence_hybrid' | 'web_plus_ai' | 'template_only' | 'ai_images'
    allow_share_alike?: boolean
    voice_mode?: 'edge_tts' | 'macos_say' | 'project'
    include_shorts?: boolean
    bypass_cache?: boolean
  }) =>
    apiJson<{ project: Project; job: JobItem }>('/api/autopilot/start', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  runProjectAutopilot: (
    projectId: string,
    body?: {
      quality?: 'draft_720p' | 'standard_1080p' | 'high_1080p'
      visual_strategy?: 'web_evidence_hybrid' | 'web_plus_ai' | 'template_only' | 'ai_images'
      allow_share_alike?: boolean
      voice_mode?: 'edge_tts' | 'macos_say' | 'project'
      include_shorts?: boolean
      resume?: boolean
      bypass_cache?: boolean
    },
  ) =>
    apiJson<{ project: Project; job: JobItem }>(`/api/projects/${projectId}/autopilot`, {
      method: 'POST',
      body: JSON.stringify(body ?? {}),
    }),
  getProject: (id: string) => apiJson<Project>(`/api/projects/${id}`),
  updateProject: (id: string, body: Record<string, unknown>) =>
    apiJson<Project>(`/api/projects/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteProject: (id: string) =>
    apiJson<{ deleted: boolean }>(`/api/projects/${id}`, { method: 'DELETE' }),

  buildPrompt: (projectId: string, stage: Stage) =>
    apiJson<{ stage: Stage; prompt: string; schema_example: unknown }>(`/api/projects/${projectId}/prompts/${stage}`, { method: 'POST' }),
  runAiStage: (projectId: string, stage: Stage, extraInstruction = '', bypassCache = false) =>
    apiJson<{
      project: Project
      result: unknown
      meta: { cached: boolean; model: string; input_tokens: number; output_tokens: number }
    }>(`/api/projects/${projectId}/ai/${stage}`, {
      method: 'POST',
      body: JSON.stringify({ extra_instruction: extraInstruction, bypass_cache: bypassCache }),
    }),
  importStage: (projectId: string, stage: Exclude<Stage, 'review'>, payload: string | Record<string, unknown>) =>
    apiJson<{ project: Project; imported: unknown }>(`/api/projects/${projectId}/import`, {
      method: 'POST',
      body: JSON.stringify({ stage, payload }),
    }),
  scriptToStoryboard: (projectId: string) =>
    apiJson<{ project: Project }>(`/api/projects/${projectId}/script-to-storyboard`, { method: 'POST' }),
  runLongformScript: (projectId: string, extraInstruction = '', bypassCache = false) =>
    apiJson<{
      project: Project
      chapters_generated: number
      total_scenes: number
      meta: { cached: boolean; model: string; input_tokens: number; output_tokens: number }
    }>(`/api/projects/${projectId}/ai/longform-script`, {
      method: 'POST',
      body: JSON.stringify({ extra_instruction: extraInstruction, bypass_cache: bypassCache }),
    }),
  runLongformStoryboard: (projectId: string, extraInstruction = '', bypassCache = false) =>
    apiJson<{
      project: Project
      batches: number
      total_scenes: number
      meta: { cached: boolean; model: string; input_tokens: number; output_tokens: number }
    }>(`/api/projects/${projectId}/ai/longform-storyboard`, {
      method: 'POST',
      body: JSON.stringify({ extra_instruction: extraInstruction, bypass_cache: bypassCache }),
    }),
  autoDirectStoryboard: (projectId: string, intensity: 'balanced' | 'cinematic' = 'cinematic') =>
    apiJson<{ project: Project; updated_scenes: number }>(
      `/api/projects/${projectId}/storyboard/auto-direct`,
      {
        method: 'POST',
        body: JSON.stringify({ intensity }),
      },
    ),
  autoEnrichStoryboardMedia: (
    projectId: string,
    body?: { allow_share_alike?: boolean; force_refresh?: boolean; run_director_v3?: boolean; use_ai_queries?: boolean },
  ) =>
    apiJson<{ project: Project; directed_scenes: number; enriched_scenes: number; imported_assets: number }>(
      `/api/projects/${projectId}/storyboard/auto-enrich-media`,
      { method: 'POST', body: JSON.stringify(body ?? {}) },
    ),
  searchWebMedia: (body: { query: string; aspect?: '16:9' | '9:16'; limit?: number; allow_share_alike?: boolean }) =>
    apiJson<{ candidates: WebMediaCandidate[] }>('/api/media/web/search', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  importSceneWebMedia: (
    projectId: string,
    sceneId: string,
    body: WebMediaCandidate & { slot?: 'primary' | 'secondary'; caption_ja?: string; allow_share_alike?: boolean },
  ) =>
    apiJson<{ project: Project; asset: AssetItem; cached: boolean }>(
      `/api/projects/${projectId}/scenes/${sceneId}/import-web-media`,
      { method: 'POST', body: JSON.stringify(body) },
    ),
  runLocalQc: (projectId: string) =>
    apiJson<{ project: Project }>(`/api/projects/${projectId}/qc/local`, { method: 'POST' }),

  // AI Image Generation
  generateSceneImage: (projectId: string, sceneId: string, body?: { prompt_override?: string; kind?: 'background' | 'tachie'; bypass_cache?: boolean }) =>
    apiJson<{ project: Project; asset: AssetItem; cached: boolean; model: string }>(
      `/api/projects/${projectId}/scenes/${sceneId}/generate-image`,
      { method: 'POST', body: JSON.stringify(body ?? {}) },
    ),
  generateAllImages: (projectId: string) =>
    apiJson<{ project: Project; generated: number }>(`/api/projects/${projectId}/generate-images`, { method: 'POST' }),

  // Custom Characters & Presets Studio
  listChannelPresets: () => apiJson<{ presets: ChannelPreset[] }>('/api/presets/channels'),
  listCharacters: () => apiJson<{ characters: CustomCharacter[] }>('/api/characters'),
  saveCharacter: (body: { id?: string; name: string; archetype: CustomCharacter['archetype']; config: Record<string, unknown> }) =>
    apiJson<CustomCharacter>('/api/characters', { method: 'POST', body: JSON.stringify(body) }),
  deleteCharacter: (id: string) => apiJson<{ deleted: boolean }>(`/api/characters/${id}`, { method: 'DELETE' }),
  generateCharacterPortrait: (prompt: string, name = 'AI Character') =>
    apiJson<{ asset: AssetItem; cached: boolean; model: string }>('/api/characters/generate-portrait', {
      method: 'POST',
      body: JSON.stringify({ prompt, name }),
    }),
  aiDesignCharacter: (body: { prompt: string; preferred_archetype?: string; save?: boolean; bypass_cache?: boolean }) =>
    apiJson<{ name: string; archetype: CustomCharacter['archetype']; config: Record<string, unknown>; character: CustomCharacter | null; model: string }>(
      '/api/characters/ai-design',
      { method: 'POST', body: JSON.stringify(body) },
    ),
  aiSvgRigCharacter: (body: { prompt: string; name?: string; save?: boolean; bypass_cache?: boolean }) =>
    apiJson<{ name: string; archetype: CustomCharacter['archetype']; config: Record<string, unknown>; character: CustomCharacter | null; model: string }>(
      '/api/characters/ai-svg-rig',
      { method: 'POST', body: JSON.stringify(body) },
    ),
  aiRefineCharacter: (charId: string, instruction: string) =>
    apiJson<{ character: CustomCharacter; model: string }>(
      `/api/characters/${charId}/ai-refine`,
      { method: 'POST', body: JSON.stringify({ instruction }) },
    ),
  autoCastProject: (projectId: string) =>
    apiJson<{ project_id: string; cast: CustomCharacter[]; model: string }>(
      `/api/projects/${projectId}/auto-cast`,
      { method: 'POST' },
    ),
  applyProjectCast: (
    projectId: string,
    body: {
      host_character_id: string
      cohost_character_id?: string | null
      voice_mode?: 'edge_tts' | 'macos_say'
      render_style?: '2d' | '3d' | null
    },
  ) =>
    apiJson<{ project: Project; host: CustomCharacter; cohost: CustomCharacter | null; updated_scenes: number }>(
      `/api/projects/${projectId}/apply-cast`,
      { method: 'POST', body: JSON.stringify(body) },
    ),

  // AI Video Generation & Pexels B-roll
  generateSceneVideo: (
    projectId: string,
    sceneId: string,
    body: {
      provider: 'veo' | 'kenburns' | 'comfyui' | 'fal_video' | 'fal_lipsync'
      prompt_override?: string
      fal_model?: string
      comfyui_workflow?: string
      use_first_frame?: boolean
      bypass_cache?: boolean
      sync?: boolean
    },
  ) =>
    apiJson<{ mode: 'sync' | 'async'; project?: Project; asset?: AssetItem; cached?: boolean; job?: JobItem }>(
      `/api/projects/${projectId}/scenes/${sceneId}/generate-video`,
      { method: 'POST', body: JSON.stringify(body) },
    ),
  generateBatchVideos: (
    projectId: string,
    body: {
      provider: 'veo' | 'kenburns' | 'comfyui' | 'fal_video' | 'fal_lipsync'
      scene_ids?: string[]
      fal_model?: string
      comfyui_workflow?: string
      use_first_frame?: boolean
      bypass_cache?: boolean
    },
  ) =>
    apiJson<JobItem>(`/api/projects/${projectId}/generate-videos`, { method: 'POST', body: JSON.stringify(body) }),
  searchPexelsVideos: (query: string, aspect: '16:9' | '9:16' = '16:9', perPage = 8) =>
    apiJson<{ videos: PexelsVideoItem[] }>('/api/media/pexels/search', {
      method: 'POST',
      body: JSON.stringify({ query, aspect, per_page: perPage }),
    }),
  importStockVideo: (
    projectId: string,
    sceneId: string,
    body: { download_url: string; title: string; author?: string; pexels_id?: number | string },
  ) =>
    apiJson<{ project: Project; asset: AssetItem }>(
      `/api/projects/${projectId}/scenes/${sceneId}/import-stock-video`,
      { method: 'POST', body: JSON.stringify(body) },
    ),

  // TTS & SFX
  listSfxPresets: () => apiJson<{ presets: { id: string; label: string; duration_ms: number }[] }>('/api/sfx/presets'),
  getSpeakers: (engine: 'voicevox' | 'aivisspeech') =>
    apiJson<{ available: boolean; engine: string; version: string | null; speakers: TtsSpeakerOption[]; message: string }>(
      `/api/tts/speakers?engine=${engine}`,
    ),
  previewTts: async (body: {
    engine: 'edge_tts' | 'voicevox' | 'aivisspeech' | 'gemini_tts' | 'elevenlabs' | 'macos_say'
    style_id?: number
    voice_name?: string
    text_ja: string
    reading_ja?: string | null
    reading_dict?: Record<string, string>
    speed?: number
    pitch?: number
    intonation?: number
    volume?: number
    emotion?: string
    style_prompt?: string
  }): Promise<Blob> => {
    const res = await fetch('/api/tts/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!res.ok) {
      let msg = `HTTP ${res.status}`
      try {
        const err = await res.json()
        msg = err.detail || msg
      } catch { /* ignore */ }
      throw new Error(msg)
    }
    return res.blob()
  },
  generateProjectTts: (projectId: string, sceneIds?: string[]) =>
    apiJson<{ project: Project; processed_scenes: number; total_duration_seconds: number }>(
      `/api/projects/${projectId}/tts/generate`,
      { method: 'POST', body: JSON.stringify({ scene_ids: sceneIds ?? null }) },
    ),
  uploadSceneAudio: async (projectId: string, sceneId: string, file: File | Blob, options?: { filename?: string; denoise?: boolean }) => {
    const fname = options?.filename ?? (file instanceof File ? file.name : `${sceneId}.webm`)
    const params = new URLSearchParams({ filename: fname })
    if (options?.denoise) params.set('denoise', 'true')
    const res = await fetch(`/api/projects/${projectId}/scenes/${sceneId}/audio?${params}`, {
      method: 'POST',
      body: file,
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      throw new Error(err.detail || `HTTP ${res.status}`)
    }
    return res.json() as Promise<{ project: Project; asset_id: string; duration_ms: number }>
  },

  // Assets
  listAssets: (kind?: string) =>
    apiJson<{ assets: AssetItem[] }>(kind ? `/api/assets?kind=${encodeURIComponent(kind)}` : '/api/assets'),
  uploadAsset: async (
    file: File,
    meta: { kind: 'background' | 'tachie' | 'bgm' | 'sfx' | 'video_clip' | 'model_3d'; name: string; credit?: string; license?: string; tags?: string },
  ) => {
    const params = new URLSearchParams({
      kind: meta.kind,
      name: meta.name,
      filename: file.name,
      credit: meta.credit ?? '',
      license: meta.license ?? 'user-owned',
      tags: meta.tags ?? '',
    })
    const res = await fetch(`/api/assets?${params}`, {
      method: 'POST',
      body: file,
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      throw new Error(err.detail || `HTTP ${res.status}`)
    }
    return res.json() as Promise<AssetItem>
  },
  deleteAsset: (id: string) => apiJson<{ deleted: boolean }>(`/api/assets/${id}`, { method: 'DELETE' }),

  // Render & Export
  enqueueRender: (
    projectId: string,
    options?: {
      aspect?: '16:9' | '9:16'
      renderer_mode?: 'v1_canvas' | 'v2_template'
      quality?: 'draft_720p' | 'standard_1080p' | 'high_1080p'
      scene_ids?: string[]
      burn_subtitles?: boolean
    },
  ) =>
    apiJson<JobItem>(`/api/projects/${projectId}/render`, {
      method: 'POST',
      body: JSON.stringify(options ?? {}),
    }),
  renderThumbnail: async (projectId: string, spec: Record<string, unknown>): Promise<Blob> => {
    const res = await fetch(`/api/projects/${projectId}/thumbnail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(spec),
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      throw new Error(err.detail || `HTTP ${res.status}`)
    }
    return res.blob()
  },
  listJobs: (projectId?: string) =>
    apiJson<{ jobs: JobItem[] }>(projectId ? `/api/jobs?project_id=${encodeURIComponent(projectId)}` : '/api/jobs'),
  getJob: (jobId: string) => apiJson<JobItem>(`/api/jobs/${jobId}`),
  cancelJob: (jobId: string) => apiJson<JobItem>(`/api/jobs/${jobId}/cancel`, { method: 'POST' }),
  listExports: (projectId: string) => apiJson<{ exports: ExportBundle[] }>(`/api/projects/${projectId}/exports`),
  openExportFolder: (projectId: string, jobId: string) =>
    apiJson<{ opened: boolean; path: string }>(`/api/projects/${projectId}/exports/${jobId}/open-folder`, { method: 'POST' }),
  generateSceneCode: (
    projectId: string,
    sceneId: string,
    body: { mode: 'html' | 'three'; instruction?: string; bypass_cache?: boolean },
  ) =>
    apiJson<{ project: Project; scene: Record<string, unknown>; summary_vi: string; meta: { cached: boolean; model: string } }>(
      `/api/projects/${projectId}/scenes/${sceneId}/generate-code`,
      { method: 'POST', body: JSON.stringify(body) },
    ),
  materializeRemotionWorkspace: (projectId: string, openFolder = false) =>
    apiJson<{ project_id: string; path: string; files: string[]; commands: Record<string, string> }>(
      `/api/projects/${projectId}/remotion-workspace`,
      { method: 'POST', body: JSON.stringify({ open_folder: openFolder }) },
    ),
}
