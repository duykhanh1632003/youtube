import type {
  AppSettings,
  AssetItem,
  ExportBundle,
  JobItem,
  Project,
  Stage,
  TtsSpeakerOption,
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
  getUsage: () =>
    apiJson<{
      day_utc: string
      today_requests: number
      today_input_tokens: number
      today_output_tokens: number
      total_requests: number
      total_cache_hits: number
    }>('/api/usage'),

  listProjects: () => apiJson<{ projects: Project[] }>('/api/projects'),
  createProject: (body: Record<string, unknown>) =>
    apiJson<Project>('/api/projects', { method: 'POST', body: JSON.stringify(body) }),
  createDemoProject: () =>
    apiJson<Project>('/api/projects/demo', { method: 'POST' }),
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
  runLocalQc: (projectId: string) =>
    apiJson<{ project: Project }>(`/api/projects/${projectId}/qc/local`, { method: 'POST' }),

  getSpeakers: (engine: 'voicevox' | 'aivisspeech') =>
    apiJson<{ available: boolean; engine: string; version: string | null; speakers: TtsSpeakerOption[]; message: string }>(
      `/api/tts/speakers?engine=${engine}`,
    ),
  previewTts: async (body: {
    engine: 'voicevox' | 'aivisspeech'
    style_id: number
    text_ja: string
    reading_ja?: string | null
    reading_dict?: Record<string, string>
    speed?: number
    pitch?: number
    intonation?: number
    volume?: number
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
  uploadSceneAudio: async (projectId: string, sceneId: string, file: File) => {
    const params = new URLSearchParams({ filename: file.name })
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

  listAssets: (kind?: string) =>
    apiJson<{ assets: AssetItem[] }>(kind ? `/api/assets?kind=${encodeURIComponent(kind)}` : '/api/assets'),
  uploadAsset: async (
    file: File,
    meta: { kind: 'background' | 'tachie' | 'bgm' | 'sfx'; name: string; credit?: string; license?: string; tags?: string },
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

  enqueueRender: (projectId: string, options?: { aspect?: '16:9' | '9:16'; scene_ids?: string[]; burn_subtitles?: boolean }) =>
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
}
