import type { Palette, Scene, TemplateId, V2StageRuntime } from '../types'
import { easeOutBack, easeOutCubic, escapeHtml, progressInRange, spring } from './easing'
import { isDarkEnvironment, renderEnvironmentSvg } from './environments'
import {
  JP_FONT_STACK,
  renderChapterHeaderHtml,
  renderCharacterSpriteHtml,
  renderParticlesSvg,
  renderProgressBarHtml,
  renderReactionBadgeHtml,
  renderShuchusenSvg,
  renderTelopHtml,
} from './fx'
import { renderV2IconSvg } from './icons'
import { renderTransitionStingerHtml } from './stingers'
import { renderGenreAtmosphereOverlayHtml, resolveVisualTheme } from './themes'

function isThreeBacked(scene: Scene): boolean {
  const tpl = scene.template ?? ''
  return tpl.startsWith('three_') || (tpl === 'custom_code_scene' && scene.custom_code_mode === 'three')
}

const FORBIDDEN_CUSTOM_CODE_PATTERNS: RegExp[] = [
  /\bfetch\s*\(/i,
  /\bXMLHttpRequest\b/i,
  /\bWebSocket\b/i,
  /\bwindow\s*\.\s*location/i,
  /\bdocument\s*\.\s*cookie/i,
  /\blocalStorage\b/i,
  /\bsessionStorage\b/i,
  /\bindexedDB\b/i,
  /\beval\s*\(/i,
  /\bnew\s+Function\b/i,
  /\bimport\s*\(/i,
  /<\s*script\b/i,
  /\bonerror\s*=/i,
  /\bonload\s*=/i,
  /javascript\s*:/i,
  /\brequire\s*\(/i,
  /\bprocess\s*\./i,
]

function hasForbiddenCustomCode(code: string): string | null {
  for (const pat of FORBIDDEN_CUSTOM_CODE_PATTERNS) {
    if (pat.test(code)) return pat.source
  }
  return null
}

function normalizeCustomBody(rawCode: string): string {
  const trimmed = rawCode.trim().replace(/^export\s+default\s+/, '')
  if (/^(?:async\s+)?(?:function\b|\(?\s*ctx\s*\)?\s*=>)/.test(trimmed)) {
    return `const __fn = (${trimmed}); return __fn(ctx);`
  }
  return trimmed
}

function interpolateHelper(
  value: number,
  inputRange: [number, number],
  outputRange: [number, number],
): number {
  const [inMin, inMax] = inputRange
  const [outMin, outMax] = outputRange
  if (inMax === inMin) return outMin
  const clamped = Math.max(inMin, Math.min(inMax, value))
  const t = (clamped - inMin) / (inMax - inMin)
  return outMin + t * (outMax - outMin)
}

function renderCustomHtmlBody(
  scene: Scene,
  frame: number,
  fps: number,
  runtime: V2StageRuntime,
  w: number,
  h: number,
): string {
  const code = (scene.custom_code ?? '').trim()
  if (!code) {
    return `
      <div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; background:#0F172A; color:#E2E8F0;">
        <div style="border:2px dashed #38BDF8; border-radius:20px; padding:32px 44px; text-align:center;">
          <div style="font-size:28px; font-weight:900; color:#F5C518;">CUSTOM CODE SCENE</div>
          <div style="margin-top:10px; font-size:22px;">Chưa có custom_code — dùng AI Code-to-Scene hoặc dán code JS để hiển thị.</div>
        </div>
      </div>
    `
  }
  const blocked = hasForbiddenCustomCode(code)
  if (blocked) {
    return `<div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; background:#1E1B2E; color:#FCA5A5; font-size:26px; font-weight:800; padding:40px;">Blocked unsafe code pattern in sandbox: ${escapeHtml(blocked)}</div>`
  }
  const progress = frame / Math.max(1, scene.duration_frames - 1)
  const ctx = {
    frame,
    fps,
    progress,
    w,
    h,
    scene,
    pal: runtime.palette,
    spring,
    interpolate: interpolateHelper,
    easeOutCubic,
    easeOutBack,
    escapeHtml,
    progressInRange,
  }
  try {
    const executor = new Function('ctx', `const { frame, fps, progress, w, h, scene, pal, spring, interpolate, easeOutCubic, easeOutBack, escapeHtml, progressInRange } = ctx;\n${normalizeCustomBody(code)}`)
    const result = executor(ctx)
    return typeof result === 'string' ? result : String(result ?? '')
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return `<div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; background:#18181B; color:#FCD34D; font-size:24px; font-weight:800; padding:48px;">Custom Code Runtime Error: ${escapeHtml(msg)}</div>`
  }
}

function getActiveCue(scene: Scene, frame: number) {
  return scene.subtitle_lines?.find(c => frame >= c.start_frame && frame < c.end_frame)
}

function renderBackgroundLayer(scene: Scene, runtime: V2StageRuntime, frame: number, fps: number, _w: number, _h: number): string {
  if ((runtime.transparent && scene.video_asset_id) || isThreeBacked(scene)) {
    return ''
  }
  const progress = frame / Math.max(1, scene.duration_frames - 1)
  const bgUrl = scene.background_asset_id ? runtime.assetUrls[scene.background_asset_id] : undefined
  const zoom = scene.camera?.preset === 'slow_zoom' ? 1 + (scene.camera.strength || 0.06) * progress : 1.03
  const panX = scene.camera?.preset === 'pan' ? (progress - 0.5) * 60 : 0
  const dim = Math.min(0.85, Math.max(0.08, scene.background_dim ?? 0.25))

  if (bgUrl) {
    return `
      <div style="position:absolute; inset:0; overflow:hidden;">
        <img src="${escapeHtml(bgUrl)}" style="
          width:100%; height:100%; object-fit:cover;
          transform: translateX(${panX.toFixed(1)}px) scale(${zoom.toFixed(3)});
          transform-origin:center;
        "/>
        <div style="position:absolute; inset:0; background:rgba(10,15,28,${dim});"></div>
      </div>
    `
  }

  const theme = resolveVisualTheme(runtime.visualTheme, `${runtime.channelName}:${runtime.variantSeed ?? 0}`)
  const envSeed = (runtime.variantSeed ?? 0) + theme.envVariant

  return `
    <div style="position:absolute; inset:0; overflow:hidden;">
      <div style="
        position:absolute; inset:0;
        transform: translateX(${panX.toFixed(1)}px) scale(${zoom.toFixed(3)});
        transform-origin:center;
      ">
        ${renderEnvironmentSvg(scene.background_id, frame, fps, runtime.palette.accent, envSeed, theme.secondaryAccent)}
      </div>
      ${dim > 0.2 ? `<div style="position:absolute; inset:0; background:rgba(10,15,28,${(dim - 0.14).toFixed(2)});"></div>` : ''}
    </div>
  `
}

function isDarkBackdrop(scene: Scene, runtime: V2StageRuntime): boolean {
  if (isThreeBacked(scene) || (scene.template ?? '') === 'custom_code_scene') return true
  if (
    scene.template === 'photo_story_fullbleed'
    || scene.template === 'widescreen_map_journey'
    || scene.template === 'cinematic_chapter_bumper'
    || scene.template === 'panoramic_data_dashboard'
    || scene.template === 'split_versus_arena'
    || scene.template === 'quote_cinematic_portrait'
  ) {
    return true
  }
  if (scene.background_asset_id && runtime.assetUrls[scene.background_asset_id]) return true
  if (scene.video_asset_id && runtime.transparent) return true
  return isDarkEnvironment(scene.background_id)
    || scene.template === 'hook_impact' || scene.template === 'chapter_title'
}

export function renderTemplateBody(
  scene: Scene,
  frame: number,
  fps: number,
  runtime: V2StageRuntime,
  w: number,
  h: number,
): string {
  const tpl: TemplateId = scene.template ?? 'illustrated_story'
  const theme = resolveVisualTheme(runtime.visualTheme, `${runtime.channelName}:${runtime.variantSeed ?? 0}`)
  const envSeed = (runtime.variantSeed ?? 0) + theme.envVariant
  const pal: Palette = runtime.palette
  const td = (scene.template_data ?? {}) as Record<string, unknown>
  const isVert = w < h
  const dark = isDarkBackdrop(scene, runtime)
  const activeCue = getActiveCue(scene, frame)
  const activeSpeakerId = activeCue?.speaker_id ?? null
  const mouthAmp = scene.audio_envelope?.[frame] ?? (Math.sin(frame * 0.45) > 0 ? 0.6 : 0.1)

  const char0 = scene.characters[0]
  const char1 = scene.characters[1]
  const presence = scene.character_presence ?? 'auto'
  const hasStageChar = Boolean(char0) && presence !== 'visual_only' && presence !== 'mini_pip'
  const totalFramesSafe = Math.max(1, scene.duration_frames - 1)
  const sceneProg = frame / totalFramesSafe

  // Resolve intra-scene visual beat (0, 1, 2) synced with subtitle_lines cues or time thirds
  const cues = scene.subtitle_lines ?? []
  const cueIdx = cues.findIndex(c => frame >= c.start_frame && frame < c.end_frame)
  const beatIdx = cues.length >= 2 && cueIdx >= 0
    ? Math.min(2, Math.floor((cueIdx / Math.max(1, cues.length - 1)) * 2.99))
    : Math.min(2, Math.floor(sceneProg * 3))

  // Resolve embedded web/documentary evidence URLs & credit badge
  const primaryEvidenceId = scene.evidence_asset_id || (typeof td.evidence_asset_id === 'string' ? td.evidence_asset_id : null)
  const evidenceUrl = primaryEvidenceId
    ? runtime.assetUrls[primaryEvidenceId]
    : (scene.background_asset_id ? runtime.assetUrls[scene.background_asset_id] : undefined)
  const secondaryUrls = (scene.secondary_asset_ids ?? [])
    .map(id => runtime.assetUrls[id])
    .filter((u): u is string => Boolean(u))
  const evidenceCredit = String(scene.evidence_credit ?? td.evidence_credit ?? '').trim()
  const evidenceCaption = String(scene.evidence_caption_ja ?? td.evidence_caption_ja ?? scene.title_ja ?? '').trim()

  const renderCreditPill = (credit = evidenceCredit) => {
    if (!credit) return ''
    return `<div style="position:absolute; right:12px; bottom:12px; background:rgba(15,23,42,0.84); color:#F1F5F9; border:1px solid rgba(255,255,255,0.24); border-radius:8px; padding:4px 10px; font-size:14px; font-weight:700; max-width:90%; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; z-index:4;">📷 ${escapeHtml(credit)}</div>`
  }

  const renderEvidenceVisualBox = (url: string | undefined, heightPx: number, zoomBase = 1.03, panDir = 1, credit = '') => {
    const kbScale = zoomBase + 0.09 * sceneProg
    const kbPanX = (sceneProg - 0.5) * 22 * panDir
    if (url) {
      return `
        <div style="position:relative; width:100%; height:${heightPx}px; overflow:hidden; background:#0F172A;">
          <img src="${escapeHtml(url)}" style="width:100%; height:100%; object-fit:cover; transform:translateX(${kbPanX.toFixed(1)}px) scale(${kbScale.toFixed(3)}); transform-origin:center center;" />
          <div style="position:absolute; inset:0; box-shadow:inset 0 -48px 54px rgba(15,23,42,0.42);"></div>
          ${renderCreditPill(credit)}
        </div>
      `
    }
    return `
      <div style="position:relative; width:100%; height:${heightPx}px; overflow:hidden; background:#0F172A;">
        <div style="position:absolute; inset:0; transform:scale(${kbScale.toFixed(3)}); transform-origin:center;">
          ${renderEnvironmentSvg(scene.background_id, frame, fps, pal.accent, envSeed, theme.secondaryAccent)}
        </div>
      </div>
    `
  }

  const renderRawChar = (ch = char0) => {
    if (!ch) return ''
    const spkId = ch.speaker_id ?? ch.id
    const speaking = activeSpeakerId ? spkId === activeSpeakerId : true
    const dimmed = scene.characters.length > 1 && Boolean(activeSpeakerId) && !speaking

    let resolvedMotion = ch.motion
    let latestEventFrame = -1
    for (const ev of scene.events ?? []) {
      if (ev.target === ch.id && ev.action !== 'blink') {
        const ef = Math.floor(ev.at_ratio * Math.max(0, scene.duration_frames - 1))
        if (ef <= frame && ef >= latestEventFrame) {
          latestEventFrame = ef
          resolvedMotion = ev.action
        }
      }
    }
    let resolvedEmotion = ch.emotion
    if (activeSpeakerId && spkId === activeSpeakerId && scene.dialogue?.length) {
      const dlgMatch = scene.dialogue.find(d => d.speaker_id === spkId && activeCue?.text_ja && d.text_ja.includes(activeCue.text_ja.slice(0, 6)))
      if (dlgMatch?.emotion) resolvedEmotion = dlgMatch.emotion
    }

    const hydratedChar = (resolvedMotion !== ch.motion || resolvedEmotion !== ch.emotion)
      ? { ...ch, motion: resolvedMotion, emotion: resolvedEmotion }
      : ch
    const cueStart = activeCue?.start_frame ?? 0
    const cueEnd = activeCue?.end_frame ?? scene.duration_frames
    const phraseProg = Math.max(0, Math.min(0.999, (frame - cueStart) / Math.max(1, cueEnd - cueStart)))
    const speechTxt = activeCue?.text_ja ?? scene.narration_ja ?? ''
    return renderCharacterSpriteHtml(
      hydratedChar,
      runtime.assetUrls,
      frame,
      fps,
      speaking,
      dimmed,
      mouthAmp,
      pal.accent,
      scene.duration_frames,
      speechTxt,
      scene.audio_envelope,
      phraseProg,
    )
  }

  const renderChar = (ch = char0) => {
    if (!ch || presence === 'visual_only' || presence === 'mini_pip') return ''
    return renderRawChar(ch)
  }

  const renderMiniPipOverlay = () => {
    if (
      presence !== 'mini_pip'
      || !char0
      || tpl === 'photo_story_fullbleed'
      || tpl === 'chapter_title'
      || tpl === 'cinematic_chapter_bumper'
    ) {
      return ''
    }
    return `
      <div style="position:absolute; right:${isVert ? 26 : 36}px; bottom:${isVert ? 250 : 162}px; width:${isVert ? 162 : 196}px; height:${isVert ? 162 : 196}px; border-radius:999px; background:radial-gradient(circle at 50% 35%, #1E293B, #090D1A); border:4.5px solid ${pal.accent}; box-shadow:0 18px 40px rgba(0,0,0,0.52); overflow:hidden; z-index:14; pointer-events:none;">
        <div style="position:absolute; left:50%; top:4px; transform:translateX(-50%) scale(0.76); transform-origin:top center;">
          ${renderRawChar({ ...char0, framing: 'vtuber_bust' })}
        </div>
      </div>
    `
  }

  const resolveHostFraming = (ch: typeof char0) => {
    if (!ch) return 'auto' as const
    const req = ch.framing ?? ch.avatar_config?.framing ?? 'auto'
    if (
      req === 'full_body'
      || ch.motion === 'walk'
      || ch.motion === 'lie'
      || ch.motion === 'sit'
      || ch.rig_id === 'stickman_v1'
      || isVert
    ) {
      return 'full_body' as const
    }
    return 'vtuber_bust' as const
  }

  const renderWidescreenCastOverlay = (defaultSingleSide?: 'left' | 'right', scaleBoost = 1) => {
    if (presence === 'visual_only') return ''
    if (presence === 'mini_pip') return renderMiniPipOverlay()
    if (!char0) return ''
    if (char1) {
      const f0 = resolveHostFraming(char0)
      const f1 = resolveHostFraming(char1)
      return `
        <div style="position:absolute; left:${isVert ? 4 : 10}px; bottom:${isVert && f0 !== 'vtuber_bust' ? 190 : 0}px; transform:scale(${((isVert ? 0.78 : 0.95) * scaleBoost).toFixed(3)}); transform-origin:bottom left; z-index:14; pointer-events:none;">
          ${renderChar({ ...char0, framing: f0, facing: 'right' })}
        </div>
        <div style="position:absolute; right:${isVert ? 4 : 10}px; bottom:${isVert && f1 !== 'vtuber_bust' ? 190 : 0}px; transform:scale(${((isVert ? 0.78 : 0.95) * scaleBoost).toFixed(3)}); transform-origin:bottom right; z-index:14; pointer-events:none;">
          ${renderChar({ ...char1, framing: f1, facing: 'left' })}
        </div>
      `
    }
    const onRight = defaultSingleSide
      ? defaultSingleSide === 'right'
      : (char0.x ?? 0.78) >= 0.5
    const f0 = resolveHostFraming(char0)
    return `
      <div style="position:absolute; ${onRight ? `right:${isVert ? 6 : 16}px; transform-origin:bottom right;` : `left:${isVert ? 6 : 16}px; transform-origin:bottom left;`} bottom:${isVert && f0 !== 'vtuber_bust' ? 190 : 0}px; transform:scale(${((isVert ? 0.80 : 1.0) * scaleBoost).toFixed(3)}); z-index:14; pointer-events:none;">
        ${renderChar({ ...char0, framing: f0, facing: onRight ? 'left' : 'right' })}
      </div>
    `
  }

  // 1. HOOK IMPACT
  if (tpl === 'hook_impact') {
    const headline = String(td.headline ?? scene.title_ja ?? scene.narration_ja.slice(0, 22))
    const subhead = String(td.subhead ?? scene.narration_ja)
    const s = easeOutBack(spring(frame, fps, 0, 200, 15))
    const swipe = easeOutCubic(progressInRange(frame, 8, Math.round(fps * 0.5)))
    return `
      <div style="position:absolute; inset:0; background:radial-gradient(circle at 50% 45%, rgba(245,197,24,0.16), rgba(11,16,32,0.78)); display:flex; align-items:center; justify-content:center; padding:${isVert ? '140px 60px 260px' : '110px 100px 180px'};">
        <div style="display:flex; flex-direction:${isVert ? 'column' : 'row'}; align-items:center; gap:${isVert ? '36px' : '64px'}; width:100%; max-width:1620px; ${!isVert && hasStageChar ? 'padding-right:340px;' : ''}">
          <div style="flex:1; transform:scale(${(0.86 + 0.14 * s).toFixed(3)});">
            <div style="display:inline-block; background:${pal.accent}; color:#111111; font-weight:900; font-size:${isVert ? 26 : 28}px; padding:8px 22px; border-radius:999px; margin-bottom:24px; box-shadow:0 8px 24px rgba(245,197,24,0.35);">
              注目ポイント
            </div>
            <div style="font-size:${isVert ? 64 : 84}px; font-weight:900; line-height:1.18; color:#FFFFFF; text-shadow:0 6px 24px rgba(0,0,0,0.65);">
              ${escapeHtml(headline)}
            </div>
            <div style="margin-top:20px; height:10px; width:${Math.round(swipe * 420)}px; background:${pal.accent}; border-radius:99px;"></div>
            <p style="margin-top:24px; font-size:${isVert ? 30 : 34}px; font-weight:700; color:#E2E8F0; line-height:1.5;">
              ${escapeHtml(subhead)}
            </p>
          </div>
          ${isVert && char0 ? `<div style="flex:0 0 auto;">${renderChar(char0)}</div>` : ''}
        </div>
        ${!isVert ? renderWidescreenCastOverlay('right', 1.06) : renderMiniPipOverlay()}
      </div>
    `
  }

  // 2. CHAPTER TITLE
  if (tpl === 'chapter_title') {
    const title = String(td.headline ?? scene.title_ja ?? scene.narration_ja.slice(0, 28))
    const sub = String(td.subhead ?? 'CHAPTER')
    const s = easeOutBack(spring(frame, fps, 2, 180, 16))
    const barW = easeOutCubic(progressInRange(frame, 4, Math.round(fps * 0.45))) * 560
    return `
      <div style="position:absolute; inset:0; background:linear-gradient(135deg, rgba(15,23,42,0.92), rgba(30,41,59,0.88)); display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; padding:80px;">
        <div style="transform:scale(${s.toFixed(3)}); max-width:1400px;">
          <div style="color:${pal.accent}; font-weight:900; font-size:28px; letter-spacing:0.22em; text-transform:uppercase; margin-bottom:22px;">
            ${escapeHtml(sub)}
          </div>
          <div style="font-size:${isVert ? 62 : 82}px; font-weight:900; color:#FFFFFF; line-height:1.25;">
            ${escapeHtml(title)}
          </div>
          <div style="margin:32px auto 0; height:10px; width:${Math.round(barW)}px; background:${pal.accent}; border-radius:99px;"></div>
        </div>
      </div>
    `
  }

  // 3. COMPARISON NG / OK
  if (tpl === 'comparison_ng_ok') {
    const ngTitle = String(td.ng_title ?? 'NG · よくある失敗')
    const okTitle = String(td.ok_title ?? 'OK · 正しい対策')
    const ngItems = Array.isArray(td.ng_items) ? td.ng_items.map(String) : ['考えすぎて動けない', '頭の中でループする']
    const okItems = Array.isArray(td.ok_items) ? td.ok_items.map(String) : ['紙に書き出して見える化', '次の1歩を小さく決める']
    const sLeft = easeOutBack(spring(frame, fps, 2, 180, 16))
    const sRight = easeOutBack(spring(frame, fps, 10, 180, 16))

    const renderList = (items: string[], isOk: boolean) =>
      items.map((txt, idx) => {
        const op = easeOutCubic(progressInRange(frame, 12 + idx * 14, 14))
        return `
          <div style="opacity:${op.toFixed(2)}; transform:translateY(${((1 - op) * 18).toFixed(1)}px); display:flex; align-items:flex-start; gap:14px; background:${isOk ? '#ECFDF5' : '#FEF2F2'}; border:2px solid ${isOk ? '#A7F3D0' : '#FECACA'}; border-radius:16px; padding:18px 22px;">
            <span style="flex:0 0 auto; font-size:30px; font-weight:900; color:${isOk ? '#059669' : '#DC2626'};">${isOk ? '⭕' : '❌'}</span>
            <span style="font-size:${isVert ? 28 : 30}px; font-weight:800; color:#111827; line-height:1.4;">${escapeHtml(txt)}</span>
          </div>
        `
      }).join('')

    return `
      <div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; padding:${isVert ? '150px 44px 270px' : '110px 80px 180px'};">
        <div style="display:grid; grid-template-columns:${isVert ? '1fr' : '1fr 1fr'}; gap:36px; width:100%; max-width:1680px;">
          <div style="transform:scale(${sLeft.toFixed(3)}); background:rgba(255,255,255,0.96); border:4px solid #EF4444; border-radius:26px; overflow:hidden; box-shadow:0 18px 40px rgba(0,0,0,0.22);">
            <div style="background:#EF4444; color:#FFFFFF; padding:18px 28px; font-size:34px; font-weight:900;">✕ ${escapeHtml(ngTitle)}</div>
            ${evidenceUrl ? renderEvidenceVisualBox(evidenceUrl, isVert ? 150 : 185, 1.02, -1, evidenceCredit) : ''}
            <div style="padding:26px; display:flex; flex-direction:column; gap:16px;">${renderList(ngItems, false)}</div>
          </div>
          <div style="transform:scale(${sRight.toFixed(3)}); background:rgba(255,255,255,0.96); border:4px solid #10B981; border-radius:26px; overflow:hidden; box-shadow:0 18px 40px rgba(0,0,0,0.22);">
            <div style="background:#10B981; color:#FFFFFF; padding:18px 28px; font-size:34px; font-weight:900;">◯ ${escapeHtml(okTitle)}</div>
            ${secondaryUrls[0] ? renderEvidenceVisualBox(secondaryUrls[0], isVert ? 150 : 185, 1.02, 1, '') : ''}
            <div style="padding:26px; display:flex; flex-direction:column; gap:16px;">${renderList(okItems, true)}</div>
          </div>
        </div>
        ${renderMiniPipOverlay()}
      </div>
    `
  }

  // 4. BIG STAT COUNTER
  if (tpl === 'big_stat_counter') {
    const targetVal = Number(td.stat_value ?? 72)
    const unit = String(td.stat_unit ?? '%')
    const statLabel = String(td.stat_label ?? scene.title_ja ?? '注目データ')
    const srcLabel = String(td.source_label ?? '')
    const p = easeOutCubic(progressInRange(frame, 4, Math.round(fps * 1.1)))
    const curVal = Math.round(targetVal * p)
    const pop = easeOutBack(spring(frame, fps, 0, 170, 16))
    return `
      <div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; padding:${isVert ? '140px 50px 260px' : '110px 90px 180px'};">
        <div style="display:flex; flex-direction:${isVert ? 'column' : 'row'}; align-items:center; gap:56px; width:100%; max-width:1580px; ${!isVert && hasStageChar ? 'padding-right:330px;' : ''}">
          <div style="flex:1; transform:scale(${pop.toFixed(3)}); background:rgba(15,23,42,0.93); border:4px solid ${pal.accent}; border-radius:32px; padding:48px 56px; color:#FFFFFF; box-shadow:0 24px 50px rgba(0,0,0,0.34);">
            <div style="font-size:28px; font-weight:800; color:${pal.accent}; margin-bottom:14px;">DATA POINT</div>
            <div style="font-size:${isVert ? 120 : 148}px; font-weight:900; line-height:1; color:${pal.accent}; font-variant-numeric:tabular-nums;">
              ${curVal}<span style="font-size:64px; margin-left:8px; color:#FFFFFF;">${escapeHtml(unit)}</span>
            </div>
            <div style="margin-top:22px; font-size:36px; font-weight:800; line-height:1.35;">${escapeHtml(statLabel)}</div>
            <div style="margin-top:26px; height:18px; background:rgba(255,255,255,0.14); border-radius:99px; overflow:hidden;">
              <div style="height:100%; width:${Math.min(100, Math.round(curVal))}%; background:${pal.accent}; border-radius:99px;"></div>
            </div>
            ${srcLabel ? `<div style="margin-top:16px; font-size:22px; color:#94A3B8;">出典: ${escapeHtml(srcLabel)}</div>` : ''}
          </div>
          ${isVert && char0 ? `<div style="flex:0 0 auto;">${renderChar(char0)}</div>` : ''}
        </div>
        ${!isVert ? renderWidescreenCastOverlay('right', 1.04) : renderMiniPipOverlay()}
      </div>
    `
  }

  // 5. BULLET REVEAL
  if (tpl === 'bullet_reveal') {
    const rawBullets = Array.isArray(td.bullets) ? td.bullets.map(String) : scene.text.map(t => t.label)
    const bullets = rawBullets.length > 0 ? rawBullets : [scene.narration_ja]
    const spanEach = Math.max(12, Math.floor((scene.duration_frames * 0.72) / Math.max(1, bullets.length)))
    const rows = bullets.map((b, i) => {
      const p = easeOutBack(spring(frame, fps, 4 + i * spanEach, 190, 15))
      return `
        <div style="
          transform: translateX(${((1 - p) * 60).toFixed(1)}px);
          opacity: ${Math.min(1, p).toFixed(2)};
          display:flex; align-items:center; gap:22px;
          background:rgba(255,255,255,0.96); color:#0F172A;
          border:3.5px solid #0F172A; border-radius:20px;
          padding:22px 30px; box-shadow:0 8px 0 ${pal.accent};
        ">
          <div style="flex:0 0 auto; width:56px; height:56px; border-radius:14px; background:#0F172A; color:${pal.accent}; display:flex; align-items:center; justify-content:center; font-weight:900; font-size:28px;">
            0${i + 1}
          </div>
          <div style="font-size:${isVert ? 30 : 34}px; font-weight:900; line-height:1.35;">${escapeHtml(b)}</div>
        </div>
      `
    }).join('')

    return `
      <div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; padding:${isVert ? '140px 44px 260px' : '105px 80px 180px'};">
        <div style="display:flex; flex-direction:${isVert ? 'column' : 'row'}; align-items:center; gap:48px; width:100%; max-width:1620px; ${!isVert && hasStageChar ? 'padding-left:340px;' : ''}">
          ${isVert && char0 ? `<div style="flex:0 0 auto;">${renderChar(char0)}</div>` : ''}
          <div style="flex:1; display:flex; flex-direction:column; gap:22px; width:100%;">${rows}</div>
        </div>
        ${!isVert ? renderWidescreenCastOverlay('left', 1.04) : renderMiniPipOverlay()}
      </div>
    `
  }

  // 6. DIALOGUE DUO
  if (tpl === 'dialogue_duo') {
    const lines = Array.isArray(td.speaker_lines) ? td.speaker_lines.map(String) : []
    const mid = Math.floor(scene.duration_frames / 2)
    const activeIdx = activeSpeakerId === (char1?.speaker_id ?? char1?.id) || (lines.length > 1 && frame >= mid) ? 1 : 0
    const bubbleText = activeCue?.text_ja || lines[activeIdx] || scene.narration_ja
    const pop = easeOutBack(spring(frame, fps, 2, 200, 15))
    return `
      <div style="position:absolute; inset:0; display:flex; flex-direction:column; justify-content:space-between; padding:${isVert ? '140px 36px 240px' : '120px 80px 160px'};">
        <div style="
          margin: 0 auto; max-width:1280px; width:100%;
          transform: scale(${(0.92 + 0.08 * pop).toFixed(3)});
          background:rgba(255,255,255,0.97); color:#0F172A;
          border:4px solid #0F172A; border-radius:28px;
          padding:28px 42px; box-shadow:0 12px 0 ${pal.accent};
          text-align:center;
        ">
          <div style="font-size:${isVert ? 34 : 40}px; font-weight:900; line-height:1.4;">${escapeHtml(bubbleText)}</div>
        </div>
        ${isVert ? `
          <div style="display:flex; align-items:flex-end; justify-content:space-between; padding:0 10px;">
            <div>${char0 ? renderChar(char0) : ''}</div>
            <div>${char1 ? renderChar(char1) : ''}</div>
          </div>
        ` : ''}
        ${!isVert ? renderWidescreenCastOverlay(undefined, 1.12) : ''}
      </div>
    `
  }

  // 7. MANGA PANELS
  if (tpl === 'manga_panels') {
    const panels = Array.isArray(td.panels) ? td.panels.map(String) : [
      scene.title_ja || 'シーン 1',
      scene.narration_ja.slice(0, 32),
      'ポイント整理',
    ]
    const step = Math.max(12, Math.floor((scene.duration_frames * 0.7) / Math.max(1, panels.length)))
    return `
      <div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; padding:${isVert ? '140px 44px 260px' : '110px 80px 180px'};">
        <div style="display:grid; grid-template-columns:${isVert ? '1fr' : `repeat(${Math.min(3, panels.length)}, 1fr)`}; gap:26px; width:100%; max-width:1640px;">
          ${panels.slice(0, 3).map((cap, idx) => {
      const p = easeOutBack(spring(frame, fps, idx * step, 190, 15))
      return `
              <div style="transform:scale(${p.toFixed(3)}); background:#FFFFFF; border:6px solid #111111; border-radius:14px; padding:26px; min-height:${isVert ? 200 : 420}px; display:flex; flex-direction:column; justify-content:space-between; box-shadow:10px 10px 0 #111111;">
                <div style="display:inline-block; align-self:flex-start; background:${pal.accent}; color:#111111; font-weight:900; font-size:24px; padding:4px 16px; border:3px solid #111111;">コマ ${idx + 1}</div>
                <div style="font-size:${isVert ? 30 : 34}px; font-weight:900; color:#111111; line-height:1.45;">${escapeHtml(cap)}</div>
              </div>
            `
    }).join('')}
        </div>
      </div>
    `
  }

  // 8. QUOTE / STUDY
  if (tpl === 'quote_study') {
    const quote = String(td.quote ?? scene.narration_ja)
    const author = String(td.source_label ?? '研究・文献メモ')
    const p = easeOutBack(spring(frame, fps, 2, 170, 16))
    return `
      <div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; padding:${isVert ? '150px 48px 260px' : '115px 100px 180px'};">
        <div style="transform:scale(${p.toFixed(3)}); background:rgba(255,255,255,0.96); color:#0F172A; border:4px solid #0F172A; border-radius:28px; padding:46px 56px; max-width:1520px; width:100%; box-shadow:0 20px 50px rgba(0,0,0,0.28); display:flex; flex-direction:${isVert ? 'column' : 'row'}; align-items:center; gap:40px; position:relative;">
          ${evidenceUrl ? `
            <div style="flex:0 0 auto; width:${isVert ? '100%' : '340px'}; border:4px solid #0F172A; border-radius:20px; overflow:hidden; box-shadow:0 12px 28px rgba(0,0,0,0.18);">
              ${renderEvidenceVisualBox(evidenceUrl, isVert ? 220 : 280, 1.03, 1, evidenceCredit)}
              ${evidenceCaption ? `<div style="background:#0F172A; color:#F8FAFC; padding:8px 14px; font-size:18px; font-weight:800; text-align:center;">${escapeHtml(evidenceCaption)}</div>` : ''}
            </div>
          ` : ''}
          <div style="flex:1;">
            <div style="font-size:96px; line-height:0.6; color:${pal.accent}; font-weight:900;">“</div>
            <div style="margin-top:16px; font-size:${isVert ? 34 : 40}px; font-weight:800; line-height:1.52;">${escapeHtml(quote)}</div>
            <div style="margin-top:24px; display:inline-block; background:#0F172A; color:${pal.accent}; padding:8px 22px; border-radius:999px; font-weight:800; font-size:24px;">
              📚 ${escapeHtml(author)}
            </div>
          </div>
        </div>
        ${renderMiniPipOverlay()}
      </div>
    `
  }

  // 9. B-ROLL CINEMATIC
  if (tpl === 'broll_cinematic') {
    const keyword = String(td.headline ?? scene.title_ja ?? '')
    return `
      <div style="position:absolute; inset:0; pointer-events:none;">
        <div style="position:absolute; left:0; right:0; bottom:0; height:320px; background:linear-gradient(to top, rgba(0,0,0,0.75), transparent);"></div>
        ${keyword ? `<div style="position:absolute; left:60px; bottom:210px; background:${pal.accent}; color:#111111; font-weight:900; font-size:32px; padding:8px 22px; border-radius:10px;">${escapeHtml(keyword)}</div>` : ''}
      </div>
    `
  }

  // 9.5 AI CUSTOM CODE SCENE (HTML/SVG mode)
  if (tpl === 'custom_code_scene' && (scene.custom_code_mode ?? 'html') === 'html') {
    return renderCustomHtmlBody(scene, frame, fps, runtime, w, h)
  }

  // 10. THREE.JS 3D WEBGL HUD OVERLAY (3D scene renders on #three-bg canvas underneath)
  if (tpl.startsWith('three_') || (tpl === 'custom_code_scene' && scene.custom_code_mode === 'three')) {
    const headline = String(td.headline ?? scene.title_ja ?? '')
    const subhead = String(td.subhead ?? '')
    const bullets = Array.isArray(td.bullets) ? td.bullets.map(String).slice(0, 3) : []
    const bars = tpl === 'three_bar_chart' ? (scene.chart_data?.bars ?? []) : []
    const p = easeOutBack(spring(frame, fps, 2, 180, 15))
    return `
      <div style="position:absolute; inset:0; pointer-events:none; display:flex; flex-direction:column; justify-content:space-between; padding:${isVert ? '128px 36px 245px' : '110px 60px 175px'};">
        <div style="max-width:${isVert ? '100%' : '820px'}; transform:scale(${(0.92 + 0.08 * p).toFixed(3)}); transform-origin:top left;">
          ${headline ? `<div style="display:inline-block; background:rgba(15,23,42,0.82); backdrop-filter:blur(6px); color:#FFFFFF; border-left:8px solid ${pal.accent}; padding:14px 26px; border-radius:14px; font-size:${isVert ? 36 : 46}px; font-weight:900; box-shadow:0 12px 30px rgba(0,0,0,0.45);">${escapeHtml(headline)}</div>` : ''}
          ${subhead ? `<div style="margin-top:12px; display:inline-block; background:rgba(15,23,42,0.72); color:#E2E8F0; padding:8px 18px; border-radius:10px; font-size:${isVert ? 24 : 26}px; font-weight:700;">${escapeHtml(subhead)}</div>` : ''}
          ${bullets.length > 0 ? `<div style="margin-top:16px; display:flex; flex-wrap:wrap; gap:10px;">${bullets.map((b, i) => `<span style="background:rgba(15,23,42,0.84); border:2px solid ${pal.accent}; color:#F8FAFC; padding:8px 16px; border-radius:999px; font-size:22px; font-weight:800;">0${i + 1} ${escapeHtml(b)}</span>`).join('')}</div>` : ''}
          ${bars.length > 0 ? `<div style="margin-top:16px; display:flex; flex-wrap:wrap; gap:10px;">${bars.slice(0, 6).map(b => `<span style="background:${b.highlight ? pal.accent : 'rgba(15,23,42,0.85)'}; color:${b.highlight ? '#111111' : '#F8FAFC'}; border:2px solid ${b.highlight ? '#111111' : '#38BDF8'}; padding:6px 16px; border-radius:10px; font-size:22px; font-weight:900;">${escapeHtml(b.label)}: ${b.value}</span>`).join('')}</div>` : ''}
        </div>
        ${isVert && char0 ? `<div style="align-self:flex-end; margin-right:4px;">${renderChar(char0)}</div>` : ''}
      </div>
      ${!isVert ? renderWidescreenCastOverlay('right', 1.0) : renderMiniPipOverlay()}
    `
  }

  // 10.5 CASE STORY SPOTLIGHT (Real-life everyday scenario with profile + 3 micro-beats)
  if (tpl === 'case_story_spotlight') {
    const personaName = String(td.persona_name ?? '田中さん（29歳・会社員）')
    const personaRole = String(td.persona_role ?? 'あるある実例')
    const timeLabel = String(td.time_label ?? '23:40 · 日曜の夜')
    const iconId = String(td.icon_id ?? 'clock')
    const rawSteps = Array.isArray(td.steps)
      ? td.steps.map(String)
      : [
        scene.title_ja || '日常のワンシーン',
        scene.narration_ja.slice(0, 48),
        '無意識の反応が翌日に影響',
      ]
    const steps = rawSteps.slice(0, 3)
    const stepBadges = ['① 状況', '② 出来事', '③ 結果']
    const spanEach = Math.max(10, Math.floor((scene.duration_frames * 0.65) / Math.max(1, steps.length)))
    const hostOnRight = (char0?.x ?? 0.78) >= 0.5

    return `
      <div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; padding:${isVert ? '140px 44px 250px' : '96px 64px 180px'};">
        <div style="display:flex; flex-direction:${isVert ? 'column' : 'row'}; align-items:center; gap:44px; width:100%; max-width:1760px; ${!isVert && hasStageChar ? (hostOnRight ? 'padding-right:340px;' : 'padding-left:340px;') : ''}">
          <div style="flex:1; background:${dark ? 'rgba(15,23,42,0.92)' : 'rgba(255,255,255,0.95)'}; color:${dark ? '#F8FAFC' : '#0F172A'}; border:4px solid ${dark ? pal.accent : '#0F172A'}; border-radius:28px; padding:34px 40px; box-shadow:0 22px 48px rgba(0,0,0,0.28);">
            <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:14px; border-bottom:2px solid ${dark ? 'rgba(255,255,255,0.14)' : '#E2E8F0'}; padding-bottom:18px; margin-bottom:22px;">
              <div style="display:flex; align-items:center; gap:16px;">
                ${renderV2IconSvg(iconId, 52, pal.accent)}
                <div>
                  <div style="font-size:20px; font-weight:800; color:${pal.accent};">${escapeHtml(personaRole)}</div>
                  <div style="font-size:${isVert ? 30 : 34}px; font-weight:900;">${escapeHtml(personaName)}</div>
                </div>
              </div>
              <span style="background:${pal.accent}; color:#111111; font-weight:900; font-size:22px; padding:8px 18px; border-radius:999px;">${escapeHtml(timeLabel)}</span>
            </div>
            <div style="display:grid; grid-template-columns:${isVert ? '1fr' : 'repeat(3, 1fr)'}; gap:18px;">
              ${steps.map((txt, idx) => {
      const p = easeOutBack(spring(frame, fps, idx * spanEach, 190, 15))
      const isBeat = idx === beatIdx
      return `
                  <div style="transform:scale(${((isBeat ? 1.03 : 0.96) * (0.88 + 0.12 * p)).toFixed(3)}); opacity:${Math.min(1, p).toFixed(2)}; background:${dark ? 'rgba(30,41,59,0.92)' : '#F8FAFC'}; border:3px solid ${isBeat || idx === 2 ? pal.accent : (dark ? '#475569' : '#CBD5E1')}; border-radius:18px; padding:20px;">
                    <div style="display:inline-block; background:${isBeat || idx === 2 ? pal.accent : '#0F172A'}; color:${isBeat || idx === 2 ? '#111111' : '#FFFFFF'}; font-weight:900; font-size:20px; padding:4px 12px; border-radius:8px; margin-bottom:10px;">${stepBadges[idx] ?? `Step ${idx + 1}`}</div>
                    <div style="font-size:${isVert ? 24 : 26}px; font-weight:800; line-height:1.45;">${escapeHtml(txt)}</div>
                  </div>
                `
    }).join('')}
            </div>
            ${evidenceUrl ? `<div style="margin-top:18px; border-radius:18px; overflow:hidden; border:3px solid ${pal.accent};">${renderEvidenceVisualBox(evidenceUrl, isVert ? 170 : 195, 1.03, 1, evidenceCredit)}</div>` : ''}
          </div>
          ${isVert && char0 ? `<div style="flex:0 0 auto;">${renderChar(char0)}</div>` : ''}
        </div>
        ${!isVert ? renderWidescreenCastOverlay(undefined, 1.04) : renderMiniPipOverlay()}
      </div>
    `
  }

  // 10.6 MECHANISM FLOW (Causal chain A -> B -> C -> D with glowing active step)
  if (tpl === 'mechanism_flow') {
    const headline = String(td.headline ?? scene.title_ja ?? 'メカニズム解説')
    const rawNodes = Array.isArray(td.nodes) ? td.nodes : [
      { label: 'トリガー刺激', sub: '日常のサイン', icon: 'lightning' },
      { label: '脳内反応', sub: 'ホルモン分泌', icon: 'brain' },
      { label: '行動・結果', sub: '習慣の固定化', icon: 'target' },
    ]
    const nodes = rawNodes.slice(0, 4).map((n: unknown) => {
      const obj = (n && typeof n === 'object' ? n : { label: String(n) }) as Record<string, unknown>
      return {
        label: String(obj.label ?? 'ステップ'),
        sub: String(obj.sub ?? ''),
        icon: String(obj.icon ?? 'neuron'),
      }
    })
    const activeIdx = Math.min(nodes.length - 1, Math.floor((frame / Math.max(1, scene.duration_frames)) * nodes.length))

    return `
      <div style="position:absolute; inset:0; display:flex; flex-direction:column; justify-content:center; align-items:center; padding:${isVert ? '140px 36px 250px' : '105px 72px 175px'}; gap:28px;">
        <div style="background:rgba(15,23,42,0.9); color:#FFFFFF; border:3px solid ${pal.accent}; border-radius:16px; padding:12px 28px; font-size:${isVert ? 32 : 38}px; font-weight:900;">
          🔬 ${escapeHtml(headline)}
        </div>
        <div style="display:flex; flex-direction:${isVert ? 'column' : 'row'}; align-items:center; justify-content:center; gap:18px; width:100%; max-width:1700px;">
          ${nodes.map((nd, idx) => {
      const p = easeOutBack(spring(frame, fps, idx * 8, 185, 15))
      const isActive = idx === activeIdx
      return `
              <div style="flex:1; min-width:0; transform:scale(${((isActive ? 1.04 : 0.96) * p).toFixed(3)}); background:${isActive ? '#0F172A' : 'rgba(255,255,255,0.96)'}; color:${isActive ? '#FFFFFF' : '#0F172A'}; border:4px solid ${isActive ? pal.accent : '#0F172A'}; border-radius:24px; padding:24px; text-align:center; box-shadow:${isActive ? `0 0 36px ${pal.accent}55` : '0 12px 30px rgba(0,0,0,0.2)'};">
                <div style="margin-bottom:10px;">${renderV2IconSvg(nd.icon, 56, pal.accent)}</div>
                <div style="font-size:${isVert ? 26 : 30}px; font-weight:900; line-height:1.3;">${escapeHtml(nd.label)}</div>
                ${nd.sub ? `<div style="margin-top:8px; font-size:21px; font-weight:700; opacity:0.86;">${escapeHtml(nd.sub)}</div>` : ''}
              </div>
              ${idx < nodes.length - 1 ? `<div style="font-size:38px; font-weight:900; color:${pal.accent}; text-shadow:0 3px 10px rgba(0,0,0,0.5);">${isVert ? '↓' : '➜'}</div>` : ''}
            `
    }).join('')}
        </div>
        ${isVert && char0 ? `<div style="position:absolute; right:40px; bottom:140px; transform:scale(0.76); transform-origin:bottom right;">${renderChar(char0)}</div>` : ''}
        ${!isVert ? renderWidescreenCastOverlay('right', 0.92) : renderMiniPipOverlay()}
      </div>
    `
  }

  // 10.7 EXPERIMENT VERSUS (Split Group A vs Group B controlled study comparison)
  if (tpl === 'experiment_versus') {
    const studyTitle = String(td.headline ?? scene.title_ja ?? '比較実験データ')
    const ga = (td.group_a && typeof td.group_a === 'object' ? td.group_a : {}) as Record<string, unknown>
    const gb = (td.group_b && typeof td.group_b === 'object' ? td.group_b : {}) as Record<string, unknown>
    const gATitle = String(ga.title ?? 'グループA（従来習慣）')
    const gADetail = String(ga.detail ?? '通常通りの生活パターン')
    const gAPct = Math.max(5, Math.min(100, Number(ga.value ?? 34)))
    const gAUnit = String(ga.unit ?? '%')
    const gBTitle = String(gb.title ?? 'グループB（新メソッド）')
    const gBDetail = String(gb.detail ?? '5分の行動改善を実践')
    const gBPct = Math.max(5, Math.min(100, Number(gb.value ?? 82)))
    const gBUnit = String(gb.unit ?? '%')
    const prog = easeOutCubic(progressInRange(frame, 4, Math.round(fps * 1.0)))
    const takeaway = String(td.takeaway ?? td.subhead ?? scene.narration_ja.slice(0, 48))

    return `
      <div style="position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; padding:${isVert ? '140px 40px 250px' : '105px 80px 175px'}; gap:24px;">
        <div style="background:#0F172A; color:${pal.accent}; border:3px solid ${pal.accent}; border-radius:999px; padding:10px 30px; font-size:${isVert ? 28 : 34}px; font-weight:900;">
          🧪 ${escapeHtml(studyTitle)}
        </div>
        <div style="display:grid; grid-template-columns:${isVert ? '1fr' : '1fr 1fr'}; gap:28px; width:100%; max-width:1580px;">
          <div style="background:rgba(255,255,255,0.96); color:#0F172A; border:4px solid #64748B; border-radius:26px; overflow:hidden; box-shadow:0 16px 38px rgba(0,0,0,0.22);">
            ${evidenceUrl ? renderEvidenceVisualBox(evidenceUrl, isVert ? 140 : 165, 1.02, -1, evidenceCredit) : ''}
            <div style="padding:26px 34px;">
              <div style="font-size:28px; font-weight:900; color:#475569;">${escapeHtml(gATitle)}</div>
              <div style="margin-top:8px; font-size:22px; color:#334155; font-weight:700;">${escapeHtml(gADetail)}</div>
              <div style="margin-top:18px; font-size:64px; font-weight:900; color:#64748B; line-height:1;">${Math.round(gAPct * prog)}${escapeHtml(gAUnit)}</div>
              <div style="margin-top:14px; height:20px; background:#E2E8F0; border-radius:99px; overflow:hidden;"><div style="height:100%; width:${(gAPct * prog).toFixed(1)}%; background:#64748B; border-radius:99px;"></div></div>
            </div>
          </div>
          <div style="background:#0F172A; color:#FFFFFF; border:4px solid ${pal.accent}; border-radius:26px; overflow:hidden; box-shadow:0 20px 44px rgba(0,0,0,0.34);">
            ${secondaryUrls[0] ? renderEvidenceVisualBox(secondaryUrls[0], isVert ? 140 : 165, 1.02, 1, '') : ''}
            <div style="padding:26px 34px;">
              <div style="font-size:28px; font-weight:900; color:${pal.accent};">${escapeHtml(gBTitle)}</div>
              <div style="margin-top:8px; font-size:22px; color:#E2E8F0; font-weight:700;">${escapeHtml(gBDetail)}</div>
              <div style="margin-top:18px; font-size:64px; font-weight:900; color:#10B981; line-height:1;">${Math.round(gBPct * prog)}${escapeHtml(gBUnit)}</div>
              <div style="margin-top:14px; height:20px; background:rgba(255,255,255,0.14); border-radius:99px; overflow:hidden;"><div style="height:100%; width:${(gBPct * prog).toFixed(1)}%; background:#10B981; border-radius:99px;"></div></div>
            </div>
          </div>
        </div>
        <div style="background:rgba(15,23,42,0.9); color:#FFFFFF; border-left:8px solid ${pal.accent}; border-radius:14px; padding:14px 26px; font-size:26px; font-weight:800; max-width:1360px;">
          💡 ${escapeHtml(takeaway)}
        </div>
        ${renderMiniPipOverlay()}
      </div>
    `
  }

  // 10.8 TIMELINE JOURNEY (Time progression track)
  if (tpl === 'timeline_journey') {
    const headline = String(td.headline ?? scene.title_ja ?? '変化のタイムライン')
    const rawMs = Array.isArray(td.milestones) ? td.milestones : [
      { time: '開始5分', title: '初期反応', detail: '集中スイッチON', icon: 'sun_morning' },
      { time: '2時間後', title: '効果持続', detail: '脳疲労を軽減', icon: 'brain' },
      { time: '30日後', title: '習慣定着', detail: '成果が明確に差が出る', icon: 'trophy' },
    ]
    const milestones = rawMs.slice(0, 4).map((m: unknown) => {
      const o = (m && typeof m === 'object' ? m : { title: String(m) }) as Record<string, unknown>
      return {
        time: String(o.time ?? 'STEP'),
        title: String(o.title ?? 'ポイント'),
        detail: String(o.detail ?? ''),
        icon: String(o.icon ?? 'clock'),
      }
    })
    const lineProg = easeOutCubic(progressInRange(frame, 4, Math.round(scene.duration_frames * 0.65)))
    return `
      <div style="position:absolute; inset:0; display:flex; flex-direction:column; justify-content:center; align-items:center; padding:${isVert ? '140px 40px 250px' : '110px 80px 175px'}; gap:30px;">
        <div style="background:#0F172A; color:#FFFFFF; border-bottom:5px solid ${pal.accent}; padding:12px 30px; border-radius:14px; font-size:${isVert ? 32 : 38}px; font-weight:900;">
          ⏳ ${escapeHtml(headline)}
        </div>
        <div style="position:relative; width:100%; max-width:1600px;">
          ${!isVert ? `<div style="position:absolute; top:48px; left:60px; right:60px; height:8px; background:rgba(148,163,184,0.35); border-radius:99px;"><div style="height:100%; width:${(lineProg * 100).toFixed(1)}%; background:${pal.accent}; border-radius:99px;"></div></div>` : ''}
          <div style="display:grid; grid-template-columns:${isVert ? '1fr' : `repeat(${milestones.length}, 1fr)`}; gap:22px; position:relative;">
            ${milestones.map((m, idx) => {
      const p = easeOutBack(spring(frame, fps, idx * 10, 180, 15))
      return `
                <div style="transform:scale(${p.toFixed(3)}); background:rgba(255,255,255,0.96); color:#0F172A; border:3.5px solid #0F172A; border-radius:22px; padding:24px; text-align:center; box-shadow:0 12px 30px rgba(0,0,0,0.2);">
                  <div style="display:inline-block; background:${pal.accent}; color:#111111; font-weight:900; font-size:22px; padding:5px 16px; border-radius:999px; margin-bottom:12px;">${escapeHtml(m.time)}</div>
                  <div style="margin:6px 0;">${renderV2IconSvg(m.icon, 48, pal.accent)}</div>
                  <div style="font-size:28px; font-weight:900;">${escapeHtml(m.title)}</div>
                  ${m.detail ? `<div style="margin-top:8px; font-size:21px; font-weight:700; color:#475569;">${escapeHtml(m.detail)}</div>` : ''}
                </div>
              `
    }).join('')}
          </div>
        </div>
      </div>
    `
  }

  // 10.9 PHONE CHAT SIM (Realistic smartphone chat / Slack-LINE pop-ups)
  if (tpl === 'phone_chat_sim') {
    const appName = String(td.app_name ?? 'MESSAGE')
    const contactName = String(td.contact_name ?? '上司 / 通知')
    const rawMsgs = Array.isArray(td.messages) ? td.messages : [
      { sender: 'other', text: '明日の朝の会議、資料まだ？', time: '23:12' },
      { sender: 'me', text: '今すぐ確認して送ります…', time: '23:14' },
      { sender: 'other', text: '数値グラフも追加しておいて！', time: '23:15' },
    ]
    const messages = rawMsgs.slice(0, 4).map((m: unknown) => {
      const o = (m && typeof m === 'object' ? m : { text: String(m) }) as Record<string, unknown>
      return {
        sender: String(o.sender ?? 'other'),
        text: String(o.text ?? ''),
        time: String(o.time ?? ''),
      }
    })
    const step = Math.max(10, Math.floor((scene.duration_frames * 0.65) / Math.max(1, messages.length)))

    return `
      <div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; padding:${isVert ? '140px 40px 250px' : '100px 90px 165px'};">
        <div style="display:flex; flex-direction:${isVert ? 'column' : 'row'}; align-items:center; gap:56px; width:100%; max-width:1520px; justify-content:center; ${!isVert && hasStageChar ? 'padding-right:260px;' : ''}">
          <div style="width:${isVert ? 640 : 620}px; background:#0F172A; border:8px solid #334155; border-radius:42px; padding:18px; box-shadow:0 28px 60px rgba(0,0,0,0.48);">
            <div style="display:flex; justify-content:space-between; align-items:center; background:#1E293B; color:#FFFFFF; padding:14px 20px; border-radius:24px 24px 12px 12px; margin-bottom:14px;">
              <span style="font-size:20px; font-weight:900; color:${pal.accent};">${escapeHtml(appName)}</span>
              <span style="font-size:24px; font-weight:900;">${escapeHtml(contactName)}</span>
            </div>
            <div style="background:#E2E8F0; border-radius:20px; padding:20px; min-height:400px; display:flex; flex-direction:column; gap:14px;">
              ${messages.map((m, idx) => {
      const pop = easeOutBack(spring(frame, fps, idx * step, 190, 15))
      const isMe = m.sender === 'me'
      return `
                  <div style="transform:scale(${pop.toFixed(3)}); transform-origin:${isMe ? 'bottom right' : 'bottom left'}; align-self:${isMe ? 'flex-end' : 'flex-start'}; max-width:85%; background:${isMe ? '#86EFAC' : '#FFFFFF'}; color:#0F172A; border:2.5px solid #0F172A; border-radius:18px; padding:14px 18px; box-shadow:0 6px 14px rgba(0,0,0,0.12);">
                    <div style="font-size:25px; font-weight:800; line-height:1.4;">${escapeHtml(m.text)}</div>
                    ${m.time ? `<div style="margin-top:4px; font-size:16px; color:#475569; text-align:right;">${escapeHtml(m.time)}</div>` : ''}
                  </div>
                `
    }).join('')}
            </div>
          </div>
          ${isVert && char0 ? `<div style="flex:0 0 auto;">${renderChar(char0)}</div>` : ''}
        </div>
        ${!isVert ? renderWidescreenCastOverlay('right', 1.04) : renderMiniPipOverlay()}
      </div>
    `
  }

  // 10.10 SCALE METER GAUGE (Animated brain battery / hormone level meter)
  if (tpl === 'scale_meter_gauge') {
    const label = String(td.meter_label ?? scene.title_ja ?? '脳エネルギー残量')
    const startPct = Number(td.start_pct ?? 20)
    const endPct = Number(td.end_pct ?? 85)
    const p = easeOutCubic(progressInRange(frame, 4, Math.round(scene.duration_frames * 0.72)))
    const curPct = Math.max(0, Math.min(100, Math.round(startPct + (endPct - startPct) * p)))
    const angle = -90 + (curPct / 100) * 180
    const insight = String(td.insight ?? scene.narration_ja.slice(0, 44))
    const color = curPct < 40 ? '#EF4444' : curPct < 70 ? pal.accent : '#10B981'

    return `
      <div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; padding:${isVert ? '140px 44px 250px' : '110px 80px 175px'};">
        <div style="display:flex; flex-direction:${isVert ? 'column' : 'row'}; align-items:center; gap:48px; width:100%; max-width:1540px; justify-content:center; ${!isVert && hasStageChar ? 'padding-right:260px;' : ''}">
          <div style="background:rgba(15,23,42,0.94); border:4px solid ${pal.accent}; border-radius:30px; padding:36px 48px; color:#FFFFFF; text-align:center; min-width:560px; box-shadow:0 24px 52px rgba(0,0,0,0.38);">
            <div style="font-size:32px; font-weight:900; color:${pal.accent}; margin-bottom:10px;">${escapeHtml(label)}</div>
            <svg width="420" height="230" viewBox="0 0 420 230" style="display:block; margin:0 auto;">
              <path d="M 40 200 A 170 170 0 0 1 380 200" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="28" stroke-linecap="round"/>
              <path d="M 40 200 A 170 170 0 0 1 380 200" fill="none" stroke="${color}" stroke-width="28" stroke-linecap="round" stroke-dasharray="${(curPct / 100) * 534} 534"/>
              <g transform="translate(210, 200) rotate(${angle.toFixed(1)})">
                <polygon points="-8,0 8,0 2,-135 -2,-135" fill="#FFFFFF"/>
                <circle cx="0" cy="0" r="14" fill="${pal.accent}"/>
              </g>
            </svg>
            <div style="font-size:74px; font-weight:900; color:${color}; line-height:1;">${curPct}%</div>
            <div style="margin-top:14px; font-size:25px; font-weight:700; color:#E2E8F0;">${escapeHtml(insight)}</div>
          </div>
          ${isVert && char0 ? `<div style="flex:0 0 auto;">${renderChar(char0)}</div>` : ''}
        </div>
        ${!isVert ? renderWidescreenCastOverlay('right', 1.04) : renderMiniPipOverlay()}
      </div>
    `
  }

  // 10.11 ANATOMY HOTSPOT (Central brain/system diagram with pulsing radar callouts)
  if (tpl === 'anatomy_hotspot') {
    const subjectTitle = String(td.headline ?? scene.title_ja ?? '脳科学フォーカス')
    const centralIcon = String(td.icon_id ?? 'brain')
    const rawSpots = Array.isArray(td.hotspots) ? td.hotspots : [
      { label: '前頭前野', detail: '判断・集中を司る司令塔' },
      { label: '扁桃体', detail: 'ストレスで警報を鳴らす' },
      { label: '海馬', detail: '睡眠中に記憶を定着させる' },
    ]
    const spots = rawSpots.slice(0, 3).map((s: unknown) => {
      const o = (s && typeof s === 'object' ? s : { label: String(s) }) as Record<string, unknown>
      return { label: String(o.label ?? '領域'), detail: String(o.detail ?? '') }
    })
    const activeIdx = Math.min(spots.length - 1, Math.floor((frame / Math.max(1, scene.duration_frames)) * spots.length))

    return `
      <div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; padding:${isVert ? '140px 44px 250px' : '110px 80px 175px'};">
        <div style="display:flex; flex-direction:${isVert ? 'column' : 'row'}; align-items:center; gap:44px; width:100%; max-width:1600px;">
          <div style="position:relative; width:360px; height:360px; flex:0 0 auto; display:flex; align-items:center; justify-content:center; background:rgba(15,23,42,0.9); border:4px solid ${pal.accent}; border-radius:999px; box-shadow:0 0 50px ${pal.accent}33;">
            <div style="position:absolute; inset:-18px; border:3px dashed ${pal.accent}; border-radius:999px; opacity:0.55;"></div>
            ${renderV2IconSvg(centralIcon, 220, pal.accent)}
          </div>
          <div style="flex:1; display:flex; flex-direction:column; gap:16px; width:100%;">
            <div style="font-size:34px; font-weight:900; color:${dark ? pal.accent : '#0F172A'};">🎯 ${escapeHtml(subjectTitle)}</div>
            ${spots.map((sp, idx) => {
      const isAct = idx === activeIdx
      return `
                <div style="background:${isAct ? '#0F172A' : 'rgba(255,255,255,0.96)'}; color:${isAct ? '#FFFFFF' : '#0F172A'}; border:4px solid ${isAct ? pal.accent : '#0F172A'}; border-radius:20px; padding:18px 26px; display:flex; align-items:center; justify-content:space-between; gap:20px;">
                  <div>
                    <div style="font-size:28px; font-weight:900; color:${isAct ? pal.accent : '#0F172A'};">0${idx + 1}. ${escapeHtml(sp.label)}</div>
                    ${sp.detail ? `<div style="margin-top:4px; font-size:23px; font-weight:700; opacity:0.9;">${escapeHtml(sp.detail)}</div>` : ''}
                  </div>
                </div>
              `
    }).join('')}
          </div>
        </div>
        ${renderMiniPipOverlay()}
      </div>
    `
  }

  // 10.12 DOCUMENTARY EVIDENCE CARD (Archival / Web photo frame with Ken Burns, stamp, caption & 3-beat dossier)
  if (tpl === 'documentary_evidence_card') {
    const headline = String(td.headline ?? scene.title_ja ?? '実例・検証データ')
    const stamp = String(td.stamp_label ?? td.time_label ?? 'DOCUMENTARY ARCHIVE')
    const rawPoints = Array.isArray(td.bullets)
      ? td.bullets.map(String)
      : (scene.text.length > 0 ? scene.text.map(t => t.label) : [scene.narration_ja.slice(0, 44), scene.narration_ja.slice(44, 92)].filter(Boolean))
    const points = (rawPoints.length > 0 ? rawPoints : [scene.narration_ja]).slice(0, 3)
    const takeaway = String(td.takeaway ?? td.subhead ?? points[points.length - 1] ?? '')
    const p = easeOutBack(spring(frame, fps, 2, 175, 15))
    const photoZoom = beatIdx === 1 ? 1.09 : 1.03

    return `
      <div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; padding:${isVert ? '136px 40px 250px' : '84px 48px 146px'};">
        <div style="display:flex; flex-direction:${isVert ? 'column' : 'row'}; align-items:center; gap:38px; width:100%; max-width:1810px;">
          <div style="flex:${isVert ? '0 0 auto' : '1.15'}; width:100%; transform:scale(${(0.94 + 0.06 * p).toFixed(3)}) rotate(${isVert ? '0deg' : '-0.6deg'}); background:#F8FAFC; border:5px solid #0F172A; border-radius:26px; padding:16px 16px 20px; box-shadow:0 26px 54px rgba(0,0,0,0.36); display:flex; flex-direction:column;">
            <div style="position:relative; border-radius:16px; overflow:hidden; border:3px solid #0F172A;">
              ${renderEvidenceVisualBox(evidenceUrl, isVert ? 340 : 450, photoZoom, 1, evidenceCredit)}
              <div style="position:absolute; left:14px; top:14px; background:${pal.accent}; color:#111111; border:2.5px solid #111111; border-radius:999px; padding:6px 18px; font-size:20px; font-weight:900; box-shadow:0 6px 18px rgba(0,0,0,0.28); z-index:4;">
                📍 ${escapeHtml(stamp)}
              </div>
            </div>
            <div style="margin-top:14px; display:flex; align-items:center; justify-content:space-between; gap:12px; color:#0F172A; padding:0 6px;">
              <div style="font-size:${isVert ? 22 : 25}px; font-weight:900; line-height:1.35;">${escapeHtml(evidenceCaption || headline)}</div>
              <span style="flex:0 0 auto; background:#0F172A; color:${pal.accent}; font-size:16px; font-weight:900; padding:4px 12px; border-radius:8px;">EVIDENCE #0${runtime.sceneIndex + 1}</span>
            </div>
          </div>

          <div style="flex:1; display:flex; flex-direction:column; justify-content:center; gap:20px;">
            <div style="background:rgba(15,23,42,0.93); color:#FFFFFF; border:4px solid ${pal.accent}; border-radius:26px; padding:30px 34px; box-shadow:0 20px 44px rgba(0,0,0,0.32);">
              <div style="display:inline-block; background:${pal.accent}; color:#111111; font-weight:900; font-size:20px; padding:4px 14px; border-radius:8px; margin-bottom:12px;">実例ケース検証</div>
              <div style="font-size:${isVert ? 34 : 40}px; font-weight:900; line-height:1.3;">${escapeHtml(headline)}</div>
              <div style="margin-top:20px; display:flex; flex-direction:column; gap:14px;">
                ${points.map((pt, idx) => {
      const active = idx <= beatIdx
      return `
                    <div style="opacity:${active ? '1' : '0.52'}; transform:translateX(${active ? '0px' : '12px'}); display:flex; align-items:flex-start; gap:14px; background:${idx === beatIdx ? 'rgba(245,197,24,0.18)' : 'rgba(255,255,255,0.07)'}; border:2px solid ${idx === beatIdx ? pal.accent : 'rgba(255,255,255,0.15)'}; border-radius:16px; padding:14px 18px;">
                      <span style="flex:0 0 auto; background:${pal.accent}; color:#111111; font-weight:900; font-size:20px; width:34px; height:34px; border-radius:10px; display:flex; align-items:center; justify-content:center;">${idx + 1}</span>
                      <span style="font-size:${isVert ? 24 : 26}px; font-weight:800; line-height:1.4;">${escapeHtml(pt)}</span>
                    </div>
                  `
    }).join('')}
              </div>
              ${beatIdx >= 2 && takeaway ? `
                <div style="margin-top:18px; background:${pal.accent}; color:#111111; border-radius:14px; padding:12px 20px; font-size:24px; font-weight:900;">
                  ★ ポイント: ${escapeHtml(takeaway.slice(0, 52))}
                </div>
              ` : ''}
            </div>
            ${isVert && char0 && presence !== 'visual_only' && presence !== 'mini_pip' ? `<div style="align-self:flex-end; transform:scale(0.78); transform-origin:bottom right; margin-top:-20px;">${renderChar(char0)}</div>` : ''}
          </div>
        </div>
        ${!isVert ? renderWidescreenCastOverlay('right', 0.90) : renderMiniPipOverlay()}
      </div>
    `
  }

  // 10.13 VISUAL EXAMPLE SPLIT (55% Real Photo/B-roll Cinema Split + 45% Editorial Insight)
  if (tpl === 'visual_example_split') {
    const headline = String(td.headline ?? scene.title_ja ?? '現場で起きている具体例')
    const bodyText = String(td.subhead ?? scene.narration_ja)
    const tagLabel = String(td.tag_label ?? 'REAL WORLD EXAMPLE')
    const hiProg = easeOutCubic(progressInRange(frame, Math.round(scene.duration_frames * 0.35), Math.round(fps * 0.6)))

    return `
      <div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; padding:${isVert ? '134px 38px 250px' : '84px 46px 146px'};">
        <div style="display:grid; grid-template-columns:${isVert ? '1fr' : '1.24fr 1fr'}; width:100%; max-width:1824px; background:${dark ? 'rgba(15,23,42,0.95)' : 'rgba(255,255,255,0.97)'}; color:${dark ? '#F8FAFC' : '#0F172A'}; border:4.5px solid ${dark ? pal.accent : '#0F172A'}; border-radius:30px; overflow:hidden; box-shadow:0 28px 58px rgba(0,0,0,0.34);">
          <div style="position:relative;">
            ${renderEvidenceVisualBox(evidenceUrl, isVert ? 380 : 560, beatIdx >= 1 ? 1.08 : 1.02, -1, '')}
            <div style="position:absolute; left:20px; top:20px; background:#0F172A; color:${pal.accent}; border:2px solid ${pal.accent}; border-radius:10px; padding:6px 16px; font-size:20px; font-weight:900; z-index:4;">
              ${escapeHtml(tagLabel)}
            </div>
            ${evidenceCredit ? `<div style="position:absolute; right:16px; top:20px; background:rgba(15,23,42,0.84); color:#F1F5F9; border:1px solid rgba(255,255,255,0.24); border-radius:8px; padding:5px 11px; font-size:14px; font-weight:700; max-width:56%; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; z-index:4;">📷 ${escapeHtml(evidenceCredit)}</div>` : ''}
            ${evidenceCaption ? `
              <div style="position:absolute; left:20px; bottom:18px; right:20px; background:rgba(15,23,42,0.88); color:#FFFFFF; border-left:5px solid ${pal.accent}; border-radius:10px; padding:10px 16px; font-size:21px; font-weight:800; z-index:4;">
                ${escapeHtml(evidenceCaption)}
              </div>
            ` : ''}
          </div>
          <div style="padding:${isVert ? '28px 30px' : '42px 44px'}; display:flex; flex-direction:column; justify-content:center; gap:20px;">
            <div style="font-size:${isVert ? 34 : 42}px; font-weight:900; line-height:1.3;">${escapeHtml(headline)}</div>
            <div style="height:8px; width:${Math.round(90 + 190 * hiProg)}px; background:${pal.accent}; border-radius:99px;"></div>
            <div style="font-size:${isVert ? 25 : 29}px; font-weight:800; line-height:1.55; opacity:0.94;">
              ${escapeHtml(bodyText)}
            </div>
            ${scene.keyword_highlights && scene.keyword_highlights.length > 0 ? `
              <div style="display:flex; flex-wrap:wrap; gap:10px; margin-top:6px;">
                ${scene.keyword_highlights.slice(0, 3).map(kw => `<span style="background:${pal.accent}; color:#111111; font-size:22px; font-weight:900; padding:6px 16px; border-radius:999px;">#${escapeHtml(kw)}</span>`).join('')}
              </div>
            ` : ''}
          </div>
        </div>
        ${presence === 'stage_host' ? renderWidescreenCastOverlay('right', 0.90) : renderMiniPipOverlay()}
      </div>
    `
  }

  // 10.14 MULTI EXAMPLE GRID (2-3 Distinct Real-World Photo Examples lighting up across intra-scene beats)
  if (tpl === 'multi_example_grid') {
    const headline = String(td.headline ?? scene.title_ja ?? '身近に潜む3つの具体例')
    const rawExamples = Array.isArray(td.examples)
      ? td.examples
      : (Array.isArray(td.bullets) ? td.bullets.map((b: unknown, i: number) => ({ title: `実例 0${i + 1}`, caption: String(b) })) : [
        { title: 'ケース ①', caption: scene.title_ja || '日常の場面' },
        { title: 'ケース ②', caption: scene.narration_ja.slice(0, 36) },
        { title: 'ケース ③', caption: scene.narration_ja.slice(36, 76) || '無意識の行動パターン' },
      ])
    const mediaPool = [evidenceUrl, ...secondaryUrls]
    const fallbackEnvs = ['office', 'city_crosswalk', 'science_lab'] as const
    const cards = rawExamples.slice(0, 3).map((ex: unknown, idx: number) => {
      const o = (ex && typeof ex === 'object' ? ex : { caption: String(ex) }) as Record<string, unknown>
      return {
        title: String(o.title ?? `実例 0${idx + 1}`),
        caption: String(o.caption ?? o.detail ?? ''),
        imgUrl: mediaPool[idx],
        fallbackBg: fallbackEnvs[idx % fallbackEnvs.length],
      }
    })
    const activeCardIdx = Math.min(cards.length - 1, beatIdx)

    return `
      <div style="position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; padding:${isVert ? '134px 36px 250px' : '82px 44px 146px'}; gap:24px;">
        <div style="background:#0F172A; color:#FFFFFF; border:3.5px solid ${pal.accent}; border-radius:999px; padding:10px 32px; font-size:${isVert ? 30 : 36}px; font-weight:900; box-shadow:0 12px 28px rgba(0,0,0,0.28);">
          🔍 ${escapeHtml(headline)}
        </div>
        <div style="display:grid; grid-template-columns:${isVert ? '1fr' : `repeat(${cards.length}, 1fr)`}; gap:26px; width:100%; max-width:1828px;">
          ${cards.map((c, idx) => {
      const p = easeOutBack(spring(frame, fps, idx * 8, 185, 15))
      const isAct = idx === activeCardIdx
      return `
              <div style="transform:scale(${((isAct ? 1.04 : 0.96) * p).toFixed(3)}); background:${isAct ? '#0F172A' : 'rgba(255,255,255,0.96)'}; color:${isAct ? '#FFFFFF' : '#0F172A'}; border:4.5px solid ${isAct ? pal.accent : '#0F172A'}; border-radius:26px; overflow:hidden; box-shadow:${isAct ? `0 22px 48px rgba(0,0,0,0.38), 0 0 28px ${pal.accent}55` : '0 14px 30px rgba(0,0,0,0.2)'};">
                <div style="position:relative; height:${isVert ? 165 : 265}px; overflow:hidden; background:#1E293B;">
                  ${c.imgUrl
          ? `<img src="${escapeHtml(c.imgUrl)}" style="width:100%; height:100%; object-fit:cover; transform:scale(${(1.02 + (isAct ? 0.08 : 0.02) * sceneProg).toFixed(3)});" />`
          : `<div style="position:absolute; inset:0;">${renderEnvironmentSvg(c.fallbackBg, frame + idx * 17, fps, pal.accent)}</div>`
        }
                  <div style="position:absolute; left:14px; top:14px; background:${isAct ? pal.accent : '#0F172A'}; color:${isAct ? '#111111' : '#FFFFFF'}; font-weight:900; font-size:20px; padding:4px 14px; border-radius:999px;">
                    ${escapeHtml(c.title)}
                  </div>
                  ${idx === 0 && c.imgUrl ? renderCreditPill(evidenceCredit) : ''}
                </div>
                <div style="padding:22px 24px;">
                  <div style="font-size:${isVert ? 24 : 27}px; font-weight:900; line-height:1.42;">${escapeHtml(c.caption)}</div>
                </div>
              </div>
            `
    }).join('')}
        </div>
        ${renderMiniPipOverlay()}
      </div>
    `
  }

  // 10.15 STUDY PAPER CUTOUT (Vox-style academic / newspaper clipping with live yellow highlighter sweep)
  if (tpl === 'study_paper_cutout') {
    const journalName = String(td.source_label ?? 'RESEARCH JOURNAL · 科学的エビデンス')
    const headline = String(td.headline ?? scene.title_ja ?? '研究で判明した驚くべき事実')
    const excerpt = String(td.quote ?? scene.narration_ja)
    const p = easeOutBack(spring(frame, fps, 2, 175, 16))
    const markerSweep = Math.round(easeOutCubic(progressInRange(frame, Math.round(fps * 0.45), Math.round(fps * 1.1))) * 100)
    const tiltDeg = (1 - Math.min(1, p)) * -2.2 - 0.5

    return `
      <div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; padding:${isVert ? '138px 42px 250px' : '105px 96px 175px'};">
        <div style="transform:scale(${(0.92 + 0.08 * p).toFixed(3)}) rotate(${tiltDeg.toFixed(2)}deg); background:#FFFDF7; color:#111827; border:4px solid #111827; border-radius:18px; padding:${isVert ? '32px' : '44px 54px'}; max-width:1580px; width:100%; box-shadow:14px 18px 0 rgba(15,23,42,0.55), 0 26px 56px rgba(0,0,0,0.35);">
          <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:12px; border-bottom:3.5px double #111827; padding-bottom:14px; margin-bottom:26px;">
            <span style="font-size:22px; font-weight:900; letter-spacing:0.12em; color:#334155;">📰 ${escapeHtml(journalName)}</span>
            <span style="background:#111827; color:${pal.accent}; font-size:18px; font-weight:900; padding:4px 14px; border-radius:6px;">PEER-REVIEWED / 資料抜粋</span>
          </div>
          <div style="display:flex; flex-direction:${isVert ? 'column' : 'row'}; align-items:center; gap:36px;">
            ${evidenceUrl ? `
              <div style="flex:0 0 auto; width:${isVert ? '100%' : '420px'}; border:3px solid #111827; border-radius:12px; overflow:hidden; background:#0F172A;">
                ${renderEvidenceVisualBox(evidenceUrl, isVert ? 230 : 290, 1.04, 1, evidenceCredit)}
                ${evidenceCaption ? `<div style="background:#F1F5F9; color:#334155; padding:8px 14px; font-size:18px; font-weight:800; border-top:2px solid #CBD5E1;">Fig. ${escapeHtml(evidenceCaption)}</div>` : ''}
              </div>
            ` : ''}
            <div style="flex:1;">
              <div style="font-size:${isVert ? 34 : 42}px; font-weight:900; line-height:1.3; color:#0F172A; margin-bottom:20px;">
                ${escapeHtml(headline)}
              </div>
              <div style="font-size:${isVert ? 27 : 33}px; font-weight:800; line-height:1.65; color:#1E293B;">
                <span style="background:linear-gradient(90deg, rgba(250,204,21,0.72) ${markerSweep}%, transparent ${markerSweep}%); padding:2px 6px; border-radius:6px; box-decoration-break:clone; -webkit-box-decoration-break:clone;">
                  ${escapeHtml(excerpt)}
                </span>
              </div>
            </div>
          </div>
        </div>
        ${renderMiniPipOverlay()}
      </div>
    `
  }

  // 10.16 PHOTO STORY FULLBLEED (100% Pure Documentary Fullscreen Visual + Broadcast Lower-Third, 0 character clutter)
  if (tpl === 'photo_story_fullbleed') {
    const headline = String(td.headline ?? scene.title_ja ?? scene.narration_ja.slice(0, 32))
    const tag = String(td.tag_label ?? (evidenceCaption || 'DOCUMENTARY SCENE'))
    const slide = easeOutCubic(progressInRange(frame, 3, Math.round(fps * 0.55)))
    const kbZoom = 1.03 + 0.11 * sceneProg
    const kbX = (sceneProg - 0.5) * -32

    return `
      <div style="position:absolute; inset:0; overflow:hidden; background:#070B16;">
        ${evidenceUrl
        ? `<img src="${escapeHtml(evidenceUrl)}" style="position:absolute; inset:0; width:100%; height:100%; object-fit:cover; transform:translateX(${kbX.toFixed(1)}px) scale(${kbZoom.toFixed(3)}); transform-origin:center center;" />`
        : `<div style="position:absolute; inset:0; transform:scale(${kbZoom.toFixed(3)});">${renderEnvironmentSvg(scene.background_id, frame, fps, pal.accent)}</div>`
      }
        <div style="position:absolute; inset:0; background:linear-gradient(to top, rgba(7,11,22,0.86) 0%, rgba(7,11,22,0.28) 45%, rgba(7,11,22,0.18) 100%);"></div>
        <div style="position:absolute; left:${isVert ? 40 : 76}px; top:${isVert ? 132 : 112}px; transform:translateX(${((1 - slide) * -48).toFixed(1)}px); opacity:${slide.toFixed(2)}; max-width:${isVert ? '90%' : '1160px'}; background:rgba(15,23,42,0.84); backdrop-filter:blur(8px); border-left:10px solid ${pal.accent}; border-radius:16px; padding:20px 30px; color:#FFFFFF; box-shadow:0 18px 42px rgba(0,0,0,0.45);">
          <div style="font-size:20px; font-weight:900; color:${pal.accent}; letter-spacing:0.1em; margin-bottom:6px;">${escapeHtml(tag)}</div>
          <div style="font-size:${isVert ? 36 : 46}px; font-weight:900; line-height:1.28;">${escapeHtml(headline)}</div>
        </div>
        ${evidenceCredit ? `<div style="position:absolute; right:28px; top:112px; background:rgba(15,23,42,0.78); color:#E2E8F0; border:1px solid rgba(255,255,255,0.22); border-radius:8px; padding:6px 14px; font-size:16px; font-weight:700;">📷 ${escapeHtml(evidenceCredit)}</div>` : ''}
      </div>
    `
  }

  // 10.17 WIDESCREEN MAP JOURNEY (Johnny Harris / Vox Atlas Full-Bleed Cartography & Flight Arcs)
  if (tpl === 'widescreen_map_journey') {
    const headline = String(td.headline ?? scene.title_ja ?? '地理・ルートから読み解く')
    const stampLabel = String(td.stamp_label ?? 'GEOGRAPHIC & HISTORICAL ATLAS')
    const rawStops = Array.isArray(td.stops)
      ? td.stops
      : Array.isArray(td.milestones)
        ? td.milestones
        : [
          { label: '拠点 A · 出発点', detail: scene.title_ja || '発端となった場所', coords: '35.68°N · 139.76°E' },
          { label: '拠点 B · 転換点', detail: scene.narration_ja.slice(0, 34), coords: '34.69°N · 135.50°E' },
          { label: '拠点 C · 到達点', detail: scene.narration_ja.slice(34, 70) || '現在の影響圏', coords: '33.59°N · 130.40°E' },
        ]
    const stops = rawStops.slice(0, 3).map((st: unknown, i: number) => {
      const o = (st && typeof st === 'object' ? st : { detail: String(st) }) as Record<string, unknown>
      const timeStr = o.time ? String(o.time) : ''
      const titleStr = o.title ? String(o.title) : ''
      const resolvedLabel = o.label
        ? String(o.label)
        : (timeStr || `POINT 0${i + 1}`)
      const resolvedTitle = titleStr && !o.label ? titleStr : ''
      return {
        label: resolvedLabel,
        title: resolvedTitle,
        detail: String(o.detail ?? ''),
        coords: String(o.coords ?? `${35 - i * 3}.4°N · ${139 - i * 4}.2°E`),
      }
    })
    const routeProg = easeOutCubic(progressInRange(frame, 4, Math.round(scene.duration_frames * 0.68)))
    const dashOffset = Math.round((1 - routeProg) * 1250)
    const pinCoords = [
      { x: 340, y: 500 },
      { x: 930, y: 345 },
      { x: 1520, y: 475 },
    ]
    const pulseR = 22 + Math.sin((frame / Math.max(1, fps)) * 5) * 8

    return `
      <div style="position:absolute; inset:0; overflow:hidden; background:radial-gradient(circle at 50% 45%, #0F2342 0%, #060B16 100%);">
        <!-- Full-Screen Atlas Coordinate Grid & Stylized Continents -->
        <svg viewBox="0 0 1920 1080" width="100%" height="100%" style="position:absolute; inset:0;">
          <g stroke="rgba(56,189,248,0.13)" stroke-width="1.5">
            ${Array.from({ length: 15 }, (_, i) => `<line x1="${i * 136}" y1="0" x2="${i * 136}" y2="1080"/>`).join('')}
            ${Array.from({ length: 9 }, (_, i) => `<line x1="0" y1="${i * 130}" x2="1920" y2="${i * 130}"/>`).join('')}
          </g>
          <!-- Stylized Cartography Landmasses -->
          <path d="M 120 590 Q 260 410 450 440 T 760 335 Q 940 240 1140 320 T 1520 395 Q 1710 425 1810 560 L 1760 720 Q 1440 655 1160 590 T 620 645 Z" fill="rgba(30,58,138,0.34)" stroke="rgba(56,189,248,0.36)" stroke-width="2.5"/>
          <path d="M 240 300 Q 380 215 520 275 T 720 225 L 660 350 Q 450 360 240 300 Z" fill="rgba(30,58,138,0.26)" stroke="rgba(56,189,248,0.25)" stroke-width="2"/>
          <!-- Animated Flight / Influence Arc -->
          <path d="M 340 500 Q 635 190 930 345 Q 1225 200 1520 475" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="5" stroke-dasharray="12 12"/>
          <path d="M 340 500 Q 635 190 930 345 Q 1225 200 1520 475" fill="none" stroke="${pal.accent}" stroke-width="7" stroke-linecap="round" stroke-dasharray="1250" stroke-dashoffset="${dashOffset}"/>
          ${pinCoords.slice(0, stops.length).map((pt, idx) => {
      const reached = routeProg >= idx * 0.42
      return `
              <g transform="translate(${pt.x}, ${pt.y})">
                ${reached ? `<circle cx="0" cy="0" r="${pulseR.toFixed(1)}" fill="none" stroke="${pal.accent}" stroke-width="3" opacity="0.6"/>` : ''}
                <circle cx="0" cy="0" r="14" fill="${reached ? pal.accent : '#334155'}" stroke="#0F172A" stroke-width="4"/>
                <circle cx="0" cy="0" r="5" fill="#0F172A"/>
              </g>
            `
    }).join('')}
        </svg>

        <!-- Top Widescreen Atlas Banner -->
        <div style="position:absolute; left:46px; right:46px; top:82px; display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:20px;">
          <div style="background:rgba(9,13,26,0.88); border-left:8px solid ${pal.accent}; border-radius:14px; padding:12px 26px; color:#FFFFFF; box-shadow:0 16px 36px rgba(0,0,0,0.45);">
            <div style="font-size:17px; font-weight:900; color:#38BDF8; letter-spacing:0.16em;">${escapeHtml(stampLabel)}</div>
            <div style="font-size:${isVert ? 32 : 40}px; font-weight:900; margin-top:4px;">🗺️ ${escapeHtml(headline)}</div>
          </div>
          ${evidenceUrl ? `
            <div style="width:316px; border:3px solid ${pal.accent}; border-radius:16px; overflow:hidden; box-shadow:0 18px 40px rgba(0,0,0,0.5);">
              ${renderEvidenceVisualBox(evidenceUrl, 160, 1.04, 1, evidenceCredit)}
            </div>
          ` : ''}
        </div>

        <!-- Bottom Widescreen 3-Stop Cards Spanning Full 1828px cleanly above Telop -->
        <div style="position:absolute; left:46px; right:${presence === 'mini_pip' && !isVert ? 242 : 46}px; bottom:${isVert ? 265 : 184}px; display:grid; grid-template-columns:${isVert ? '1fr' : `repeat(${stops.length}, 1fr)`}; gap:22px;">
          ${stops.map((st, idx) => {
      const active = idx === Math.min(stops.length - 1, beatIdx)
      return `
              <div style="background:${active ? 'rgba(15,23,42,0.95)' : 'rgba(15,23,42,0.80)'}; border:3px solid ${active ? pal.accent : 'rgba(56,189,248,0.38)'}; border-radius:20px; padding:16px 22px; color:#F8FAFC; box-shadow:0 16px 36px rgba(0,0,0,0.4);">
                <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
                  <span style="background:${active ? pal.accent : '#1E293B'}; color:${active ? '#111111' : '#38BDF8'}; font-size:17px; font-weight:900; padding:3px 12px; border-radius:999px;">${escapeHtml(st.label)}</span>
                  <span style="font-family:monospace; font-size:15px; color:#94A3B8;">${escapeHtml(st.coords)}</span>
                </div>
                ${st.title ? `<div style="margin-top:9px; font-size:24px; font-weight:900; color:${active ? pal.accent : '#FFFFFF'};">${escapeHtml(st.title)}</div>` : ''}
                <div style="margin-top:6px; font-size:${isVert ? 21 : 22}px; font-weight:700; color:#E2E8F0; line-height:1.38;">${escapeHtml(st.detail)}</div>
              </div>
            `
    }).join('')}
        </div>
        ${renderWidescreenCastOverlay()}
      </div>
    `
  }

  // 10.18 CINEMATIC CHAPTER BUMPER (Ultra-Wide 1920x1080 Broadcast Section Transition)
  if (tpl === 'cinematic_chapter_bumper') {
    const chNum = String(td.chapter_label ?? td.stamp_label ?? `CHAPTER 0${Math.max(1, Math.min(9, Math.ceil((runtime.sceneIndex + 1) / 3)))}`)
    const title = String(td.headline ?? scene.title_ja ?? scene.narration_ja.slice(0, 32))
    const sub = String(td.subhead ?? scene.narration_ja.slice(0, 56))
    const p = easeOutBack(spring(frame, fps, 1, 185, 15))
    const lineW = easeOutCubic(progressInRange(frame, 3, Math.round(fps * 0.55))) * 100

    return `
      <div style="position:absolute; inset:0; overflow:hidden; background:linear-gradient(125deg, #050811 0%, #0F172A 52%, #1E1B4B 100%); display:flex; flex-direction:column; justify-content:center; padding:${isVert ? '120px 44px' : '80px 88px'};">
        <!-- Giant Kinetic Background Watermark -->
        <div style="position:absolute; left:-20px; top:50%; transform:translateY(-54%); font-size:${isVert ? 170 : 280}px; font-weight:900; color:rgba(255,255,255,0.045); letter-spacing:0.06em; white-space:nowrap; pointer-events:none;">
          ${escapeHtml(chNum)}
        </div>
        <!-- Diagonal Accent Slash -->
        <div style="position:absolute; right:-140px; top:-80px; width:520px; height:1280px; transform:rotate(16deg); background:linear-gradient(180deg, ${pal.accent}33, transparent); border-left:6px solid ${pal.accent}; pointer-events:none;"></div>

        <div style="position:relative; z-index:3; max-width:1680px; transform:translateX(${((1 - p) * -48).toFixed(1)}px);">
          <div style="display:inline-flex; align-items:center; gap:14px; background:${pal.accent}; color:#111111; font-size:24px; font-weight:900; letter-spacing:0.18em; padding:8px 24px; border-radius:999px;">
            <span>▶ ${escapeHtml(chNum)}</span>
          </div>
          <div style="margin-top:26px; font-size:${isVert ? 60 : 84}px; font-weight:900; color:#FFFFFF; line-height:1.18; text-shadow:0 12px 34px rgba(0,0,0,0.6);">
            ${escapeHtml(title)}
          </div>
          <div style="margin-top:26px; height:8px; width:${lineW.toFixed(1)}%; max-width:960px; background:linear-gradient(90deg, ${pal.accent}, #38BDF8); border-radius:99px;"></div>
          <div style="margin-top:22px; font-size:${isVert ? 26 : 32}px; font-weight:700; color:#CBD5E1; max-width:1320px; line-height:1.45;">
            ${escapeHtml(sub)}
          </div>
        </div>
      </div>
    `
  }

  // 10.19 PANORAMIC DATA DASHBOARD (Full 1828px Widescreen Command Deck: Animated Trend Curve + KPI + Insights)
  if (tpl === 'panoramic_data_dashboard') {
    const headline = String(td.headline ?? scene.title_ja ?? 'データで見る全体構造')
    const statVal = Number(td.stat_value ?? 78)
    const statUnit = String(td.stat_unit ?? '%')
    const statLabel = String(td.stat_label ?? '平均的な乖離・影響度')
    const rawSeries = Array.isArray(td.series) ? td.series.map(Number) : [18, 26, 35, 48, 64, 82]
    const series = rawSeries.length >= 3 ? rawSeries.slice(0, 8) : [20, 38, 56, 78]
    const maxS = Math.max(100, ...series)
    const prog = easeOutCubic(progressInRange(frame, 3, Math.round(fps * 1.0)))

    const chartW = 760
    const chartH = 290
    const pts = series.map((v, i) => {
      const x = 36 + (i / Math.max(1, series.length - 1)) * (chartW - 72)
      const y = chartH - 34 - ((v * prog) / maxS) * (chartH - 74)
      return { x, y, val: Math.round(v * prog) }
    })
    const polyPoints = pts.map(pt => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ')
    const areaPoints = `${pts[0].x.toFixed(1)},${chartH - 30} ${polyPoints} ${pts[pts.length - 1].x.toFixed(1)},${chartH - 30}`

    const rawCards = Array.isArray(td.bullets)
      ? td.bullets.map(String)
      : [scene.narration_ja.slice(0, 42), scene.narration_ja.slice(42, 88) || '複数データの横断比較で傾向が鮮明に'].filter(Boolean)

    return `
      <div style="position:absolute; inset:0; display:flex; flex-direction:column; justify-content:flex-start; padding:${isVert ? '128px 36px 260px' : '82px 46px 210px'}; gap:18px;">
        <div style="display:flex; align-items:center; justify-content:space-between; width:100%; max-width:1828px; margin:0 auto;">
          <div style="background:rgba(15,23,42,0.92); color:#FFFFFF; border-left:8px solid ${pal.accent}; border-radius:14px; padding:10px 24px; font-size:${isVert ? 30 : 36}px; font-weight:900;">
            📊 ${escapeHtml(headline)}
          </div>
          <span style="background:#0F172A; color:#38BDF8; border:2px solid #38BDF8; border-radius:999px; padding:6px 20px; font-size:18px; font-weight:900;">PANORAMIC ANALYTICS</span>
        </div>

        <div style="display:grid; grid-template-columns:${isVert ? '1fr' : '1.32fr 0.78fr 1fr'}; gap:22px; width:100%; max-width:1828px; margin:0 auto;">
          <!-- Zone 1: Live SVG Trend Curve -->
          <div style="background:rgba(15,23,42,0.94); border:3.5px solid #334155; border-radius:26px; padding:20px 26px; color:#FFFFFF; box-shadow:0 20px 44px rgba(0,0,0,0.34);">
            <div style="font-size:19px; font-weight:800; color:#94A3B8; margin-bottom:8px;">TREND TRAJECTORY · 推移グラフ</div>
            <svg viewBox="0 0 ${chartW} ${chartH}" width="100%" height="${isVert ? 200 : 250}">
              <line x1="30" y1="${chartH - 30}" x2="${chartW - 24}" y2="${chartH - 30}" stroke="#334155" stroke-width="2.5"/>
              <line x1="30" y1="${Math.round(chartH * 0.5)}" x2="${chartW - 24}" y2="${Math.round(chartH * 0.5)}" stroke="#1E293B" stroke-width="2" stroke-dasharray="8 8"/>
              <polygon points="${areaPoints}" fill="${pal.accent}" opacity="0.22"/>
              <polyline points="${polyPoints}" fill="none" stroke="${pal.accent}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
              ${pts.map(pt => `
                <circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="8" fill="#0F172A" stroke="${pal.accent}" stroke-width="4"/>
                <text x="${pt.x.toFixed(1)}" y="${(pt.y - 16).toFixed(1)}" text-anchor="middle" fill="#F8FAFC" font-size="20" font-weight="900">${pt.val}</text>
              `).join('')}
            </svg>
          </div>

          <!-- Zone 2: Big KPI Hero Counter -->
          <div style="background:linear-gradient(160deg, #0F172A, #1E293B); border:4px solid ${pal.accent}; border-radius:26px; padding:24px; color:#FFFFFF; display:flex; flex-direction:column; justify-content:center; align-items:center; text-align:center; box-shadow:0 20px 44px rgba(0,0,0,0.36);">
            <div style="font-size:19px; font-weight:900; color:${pal.accent}; letter-spacing:0.12em;">KEY METRIC</div>
            <div style="margin-top:10px; font-size:${isVert ? 82 : 98}px; font-weight:900; color:${pal.accent}; line-height:1; font-variant-numeric:tabular-nums;">
              ${Math.round(statVal * prog)}<span style="font-size:42px; color:#FFFFFF;">${escapeHtml(statUnit)}</span>
            </div>
            <div style="margin-top:14px; font-size:23px; font-weight:800; color:#E2E8F0; line-height:1.35;">${escapeHtml(statLabel)}</div>
          </div>

          <!-- Zone 3: Evidence Photo + Breakdown Cards -->
          <div style="display:flex; flex-direction:column; justify-content:space-between; gap:14px;">
            ${evidenceUrl ? `<div style="border-radius:20px; overflow:hidden; border:3px solid ${pal.accent};">${renderEvidenceVisualBox(evidenceUrl, 152, 1.03, 1, evidenceCredit)}</div>` : ''}
            ${rawCards.slice(0, 2).map((txt, i) => `
              <div style="flex:1; background:rgba(255,255,255,0.96); color:#0F172A; border:3.5px solid #0F172A; border-radius:18px; padding:14px 20px; display:flex; align-items:center; gap:14px; box-shadow:0 10px 24px rgba(0,0,0,0.2);">
                <span style="flex:0 0 auto; width:38px; height:38px; border-radius:10px; background:#0F172A; color:${pal.accent}; font-weight:900; font-size:20px; display:flex; align-items:center; justify-content:center;">0${i + 1}</span>
                <span style="font-size:21px; font-weight:900; line-height:1.35;">${escapeHtml(txt)}</span>
              </div>
            `).join('')}
          </div>
        </div>
        ${renderWidescreenCastOverlay()}
      </div>
    `
  }

  // 10.20 SPLIT VERSUS ARENA (100% Edge-to-Edge Full-Screen Diagonal Clash — Zero Outer Margin Box!)
  if (tpl === 'split_versus_arena') {
    const gA = (td.group_a && typeof td.group_a === 'object' ? td.group_a : {}) as Record<string, unknown>
    const gB = (td.group_b && typeof td.group_b === 'object' ? td.group_b : {}) as Record<string, unknown>
    const leftTitle = String(gA.title ?? td.left_title ?? td.ng_title ?? '直感・思い込み')
    const leftSub = String(gA.detail ?? td.left_detail ?? (Array.isArray(td.ng_items) ? td.ng_items[0] : '') ?? scene.narration_ja.slice(0, 38))
    const leftVal = gA.value !== undefined ? `${gA.value}${gA.unit ?? '%'}` : ''
    const rightTitle = String(gB.title ?? td.right_title ?? td.ok_title ?? '科学・現実データ')
    const rightSub = String(gB.detail ?? td.right_detail ?? (Array.isArray(td.ok_items) ? td.ok_items[0] : '') ?? (scene.narration_ja.slice(38, 86) || scene.title_ja || 'データに基づく結論'))
    const rightVal = gB.value !== undefined ? `${gB.value}${gB.unit ?? '%'}` : ''
    const vsPop = easeOutBack(spring(frame, fps, 4, 210, 13))

    return `
      <div style="position:absolute; inset:0; overflow:hidden; background:#090D1A;">
        <!-- Left Full-Bleed Half -->
        <div style="position:absolute; inset:0; clip-path:${isVert ? 'polygon(0 0, 100% 0, 100% 48%, 0 54%)' : 'polygon(0 0, 54% 0, 46% 100%, 0 100%)'}; background:linear-gradient(135deg, #450A0A 0%, #7F1D1D 100%);">
          ${evidenceUrl ? `<img src="${escapeHtml(evidenceUrl)}" style="position:absolute; inset:0; width:100%; height:100%; object-fit:cover; opacity:0.30; transform:scale(${(1.03 + 0.06 * sceneProg).toFixed(3)});"/>` : ''}
          <div style="position:absolute; left:${isVert ? 44 : 84}px; top:${isVert ? 130 : '18%'}; max-width:${isVert ? '86%' : '720px'}; color:#FFFFFF;">
            <span style="background:#EF4444; color:#FFFFFF; font-size:19px; font-weight:900; padding:6px 18px; border-radius:999px;">SIDE A · 従来アプローチ</span>
            ${leftVal ? `<div style="margin-top:14px; font-size:${isVert ? 68 : 88}px; font-weight:900; line-height:1; color:#FCA5A5;">${escapeHtml(leftVal)}</div>` : ''}
            <div style="margin-top:14px; font-size:${isVert ? 38 : 46}px; font-weight:900; line-height:1.22;">${escapeHtml(leftTitle)}</div>
            <div style="margin-top:12px; font-size:${isVert ? 24 : 26}px; font-weight:800; color:#FECACA; line-height:1.42;">${escapeHtml(leftSub)}</div>
          </div>
        </div>

        <!-- Right Full-Bleed Half -->
        <div style="position:absolute; inset:0; clip-path:${isVert ? 'polygon(0 54%, 100% 48%, 100% 100%, 0 100%)' : 'polygon(54% 0, 100% 0, 100% 100%, 46% 100%)'}; background:linear-gradient(135deg, #064E3B 0%, #0F172A 100%);">
          ${secondaryUrls[0] ? `<img src="${escapeHtml(secondaryUrls[0])}" style="position:absolute; inset:0; width:100%; height:100%; object-fit:cover; opacity:0.30; transform:scale(${(1.03 + 0.06 * sceneProg).toFixed(3)});"/>` : ''}
          <div style="position:absolute; right:${isVert ? 44 : 84}px; top:${isVert ? '56%' : '18%'}; max-width:${isVert ? '86%' : '720px'}; text-align:right; color:#FFFFFF;">
            <span style="background:#10B981; color:#052E16; font-size:19px; font-weight:900; padding:6px 18px; border-radius:999px;">SIDE B · 実証データ</span>
            ${rightVal ? `<div style="margin-top:14px; font-size:${isVert ? 68 : 88}px; font-weight:900; line-height:1; color:${pal.accent};">${escapeHtml(rightVal)}</div>` : ''}
            <div style="margin-top:14px; font-size:${isVert ? 38 : 46}px; font-weight:900; line-height:1.22; color:${pal.accent};">${escapeHtml(rightTitle)}</div>
            <div style="margin-top:12px; font-size:${isVert ? 24 : 26}px; font-weight:800; color:#D1FAE5; line-height:1.42;">${escapeHtml(rightSub)}</div>
          </div>
        </div>

        <!-- Glowing Diagonal Slash & VS Medallion -->
        ${!isVert ? `<svg viewBox="0 0 1920 1080" width="100%" height="100%" style="position:absolute; inset:0; pointer-events:none;"><line x1="1037" y1="0" x2="883" y2="1080" stroke="${pal.accent}" stroke-width="10"/></svg>` : ''}
        <div style="position:absolute; left:50%; top:46%; transform:translate(-50%, -50%) scale(${vsPop.toFixed(3)}); width:124px; height:124px; border-radius:999px; background:#0F172A; border:6px solid ${pal.accent}; color:${pal.accent}; display:flex; align-items:center; justify-content:center; font-size:46px; font-weight:900; box-shadow:0 0 42px rgba(0,0,0,0.65);">
          VS
        </div>
        ${evidenceCredit ? `<div style="position:absolute; right:26px; top:26px; background:rgba(15,23,42,0.82); color:#E2E8F0; border-radius:8px; padding:5px 12px; font-size:15px; font-weight:700;">📷 ${escapeHtml(evidenceCredit)}</div>` : ''}
        ${renderWidescreenCastOverlay()}
      </div>
    `
  }

  // 10.21 QUOTE CINEMATIC PORTRAIT (Full-Height Edge-Bleed Editorial Spread)
  if (tpl === 'quote_cinematic_portrait') {
    const quote = String(td.quote ?? scene.narration_ja)
    const sourceBadge = String(td.source_label ?? 'RESEARCH & ARCHIVE')
    const author = String(td.persona_name ?? td.source_label ?? scene.title_ja ?? '研究・歴史アーカイブ')
    const yearTag = String(td.year_label ?? 'INSIGHT')
    const slide = easeOutCubic(progressInRange(frame, 2, Math.round(fps * 0.6)))
    const hasRightHost = presence !== 'visual_only' && presence !== 'mini_pip' && Boolean(char0)

    return `
      <div style="position:absolute; inset:0; overflow:hidden; background:#070B14; display:flex; flex-direction:${isVert ? 'column' : 'row'};">
        <!-- Left 44% Edge-Bleed Portrait / Visual -->
        <div style="position:relative; flex:${isVert ? '0 0 42%' : '0 0 44%'}; overflow:hidden;">
          ${evidenceUrl
        ? `<img src="${escapeHtml(evidenceUrl)}" style="width:100%; height:100%; object-fit:cover; transform:scale(${(1.03 + 0.08 * sceneProg).toFixed(3)});"/>`
        : `<div style="position:absolute; inset:0;">${renderEnvironmentSvg(scene.background_id, frame, fps, pal.accent)}</div>`
      }
          <div style="position:absolute; inset:0; background:${isVert ? 'linear-gradient(to bottom, transparent 45%, #070B14 100%)' : 'linear-gradient(to right, transparent 50%, #070B14 100%)'};"></div>
          ${evidenceCredit ? `<div style="position:absolute; left:24px; bottom:${isVert ? 18 : 138}px; background:rgba(15,23,42,0.82); color:#CBD5E1; border-radius:8px; padding:5px 12px; font-size:14px; font-weight:700;">📷 ${escapeHtml(evidenceCredit)}</div>` : ''}
        </div>

        <!-- Right 56% Expansive Editorial Typography Stage -->
        <div style="flex:1; position:relative; display:flex; flex-direction:column; justify-content:center; padding:${isVert ? '20px 44px 240px' : `74px ${hasRightHost ? '240px' : '78px'} 190px 20px`}; color:#FFFFFF;">
          <div style="position:absolute; right:36px; top:76px; font-size:130px; font-weight:900; color:rgba(255,255,255,0.04); pointer-events:none;">${escapeHtml(yearTag)}</div>
          <div style="display:inline-flex; align-self:flex-start; background:rgba(56,189,248,0.16); border:1.5px solid #38BDF8; color:#38BDF8; border-radius:999px; padding:4px 16px; font-size:16px; font-weight:900; letter-spacing:0.12em; margin-bottom:16px;">${escapeHtml(sourceBadge)}</div>
          <div style="font-size:96px; line-height:0.55; color:${pal.accent}; font-weight:900;">“</div>
          <div style="margin-top:14px; transform:translateX(${((1 - slide) * 34).toFixed(1)}px); opacity:${slide.toFixed(2)}; font-size:${isVert ? 32 : 40}px; font-weight:900; line-height:1.48; color:#F8FAFC;">
            ${escapeHtml(quote)}
          </div>
          <div style="margin-top:26px; display:flex; align-items:center; gap:16px;">
            <div style="width:50px; height:5px; background:${pal.accent}; border-radius:99px;"></div>
            <span style="font-size:24px; font-weight:800; color:${pal.accent};">${escapeHtml(author)}</span>
          </div>
        </div>
        ${renderWidescreenCastOverlay()}
      </div>
    `
  }

  // 10.22 STEP ROADMAP HORIZONTAL (Full 1828px Widescreen 4-Stage Glowing Roadmap)
  if (tpl === 'step_roadmap_horizontal') {
    const headline = String(td.headline ?? scene.title_ja ?? '実践ロードマップ')
    const rawSteps = Array.isArray(td.steps)
      ? td.steps
      : [
        { title: 'STEP 01', detail: scene.title_ja || '現状を可視化する', icon: 'magnifier' },
        { title: 'STEP 02', detail: scene.narration_ja.slice(0, 28) || '原因の仕組みを知る', icon: 'brain' },
        { title: 'STEP 03', detail: scene.narration_ja.slice(28, 58) || '小さな対策を試す', icon: 'lightning' },
        { title: 'STEP 04', detail: '習慣として定着させる', icon: 'trophy' },
      ]
    const steps = rawSteps.slice(0, 4).map((sItem: unknown, idx: number) => {
      if (sItem && typeof sItem === 'object') {
        const o = sItem as Record<string, unknown>
        return {
          title: String(o.title ?? `STEP 0${idx + 1}`),
          detail: String(o.detail ?? o.label ?? ''),
          icon: String(o.icon ?? ['magnifier', 'brain', 'lightning', 'trophy'][idx % 4]),
        }
      }
      return {
        title: `STEP 0${idx + 1}`,
        detail: String(sItem),
        icon: ['magnifier', 'brain', 'lightning', 'trophy'][idx % 4],
      }
    })
    const activeStep = Math.min(steps.length - 1, Math.floor(sceneProg * steps.length))
    const barFill = easeOutCubic(progressInRange(frame, 4, Math.round(scene.duration_frames * 0.75))) * 100

    return `
      <div style="position:absolute; inset:0; display:flex; flex-direction:column; justify-content:flex-start; align-items:center; padding:${isVert ? '128px 36px 250px' : '90px 46px 210px'}; gap:24px;">
        <div style="background:#0F172A; color:#FFFFFF; border:3.5px solid ${pal.accent}; border-radius:999px; padding:10px 34px; font-size:${isVert ? 30 : 36}px; font-weight:900;">
          🚀 ${escapeHtml(headline)}
        </div>
        <div style="position:relative; width:100%; max-width:1828px;">
          ${!isVert ? `
            <div style="position:absolute; left:80px; right:80px; top:50px; height:10px; background:rgba(15,23,42,0.45); border-radius:99px; overflow:hidden;">
              <div style="width:${barFill.toFixed(1)}%; height:100%; background:${pal.accent}; border-radius:99px;"></div>
            </div>
          ` : ''}
          <div style="position:relative; z-index:2; display:grid; grid-template-columns:${isVert ? '1fr' : `repeat(${steps.length}, 1fr)`}; gap:22px;">
            ${steps.map((st, idx) => {
      const isAct = idx <= activeStep
      const isFocus = idx === activeStep
      const p = easeOutBack(spring(frame, fps, idx * 6, 185, 15))
      return `
                <div style="transform:scale(${((isFocus ? 1.03 : 0.98) * p).toFixed(3)}); background:${isFocus ? '#0F172A' : 'rgba(255,255,255,0.96)'}; color:${isFocus ? '#FFFFFF' : '#0F172A'}; border:4px solid ${isAct ? pal.accent : '#CBD5E1'}; border-radius:24px; padding:22px 22px; display:flex; flex-direction:column; align-items:center; text-align:center; gap:12px; box-shadow:0 18px 40px rgba(0,0,0,0.25);">
                  <div style="width:70px; height:70px; border-radius:999px; background:${isAct ? pal.accent : '#E2E8F0'}; display:flex; align-items:center; justify-content:center; border:4px solid #0F172A;">
                    ${renderV2IconSvg(st.icon, 38, '#0F172A')}
                  </div>
                  <span style="font-size:19px; font-weight:900; letter-spacing:0.1em; color:${isFocus ? pal.accent : '#475569'};">${escapeHtml(st.title)}</span>
                  <div style="font-size:${isVert ? 23 : 25}px; font-weight:900; line-height:1.38;">${escapeHtml(st.detail)}</div>
                </div>
              `
    }).join('')}
          </div>
        </div>
        ${renderWidescreenCastOverlay()}
      </div>
    `
  }

  // 10. ILLUSTRATED STORY / LEGACY FALLBACK
  const imgUrl = scene.background_asset_id ? runtime.assetUrls[scene.background_asset_id] : undefined
  const p = easeOutBack(spring(frame, fps, 0, 175, 16))
  return `
    <div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; padding:${isVert ? '140px 44px 250px' : '86px 48px 148px'};">
      <div style="display:flex; flex-direction:${isVert ? 'column' : 'row'}; align-items:center; gap:44px; width:100%; max-width:1810px; ${!isVert && hasStageChar && !imgUrl ? 'padding-right:340px;' : ''}">
        ${imgUrl ? '' : `
          <div style="flex:1; transform:scale(${(0.94 + 0.06 * p).toFixed(3)}); background:${dark ? 'rgba(15,23,42,0.84)' : 'rgba(255,255,255,0.92)'}; color:${dark ? '#F8FAFC' : '#0F172A'}; border:3.5px solid ${dark ? pal.accent : '#0F172A'}; border-radius:26px; padding:42px; box-shadow:0 18px 42px rgba(0,0,0,0.2);">
            <div style="font-size:${isVert ? 34 : 42}px; font-weight:900; line-height:1.45;">${escapeHtml(scene.title_ja || scene.narration_ja)}</div>
            ${evidenceUrl ? `<div style="margin-top:18px; border-radius:16px; overflow:hidden; border:3px solid ${pal.accent};">${renderEvidenceVisualBox(evidenceUrl, isVert ? 180 : 220, 1.03, 1, evidenceCredit)}</div>` : ''}
            ${scene.text.length > 0 ? `<div style="margin-top:20px; display:flex; flex-wrap:wrap; gap:12px;">${scene.text.map(t => `<span style="background:${pal.accent}; color:#111111; font-weight:800; font-size:24px; padding:6px 18px; border-radius:10px;">${escapeHtml(t.label)}</span>`).join('')}</div>` : ''}
          </div>
        `}
        ${isVert ? `<div style="flex:0 0 auto; ${imgUrl ? 'margin-left:auto;' : ''}">${renderChar(char0)}</div>` : ''}
      </div>
      ${!isVert ? renderWidescreenCastOverlay('right', 1.04) : renderMiniPipOverlay()}
    </div>
  `
}

export function renderSceneV2Html(
  scene: Scene,
  frame: number,
  fps: number,
  runtime: V2StageRuntime,
): string {
  const isVert = runtime.aspect === '9:16'
  const w = isVert ? 1080 : 1920
  const h = isVert ? 1920 : 1080
  const theme = resolveVisualTheme(runtime.visualTheme, `${runtime.channelName}:${runtime.variantSeed ?? 0}`)
  const hasExplicitTheme = Boolean(runtime.visualTheme && runtime.visualTheme !== 'auto')
  const pal: Palette = (hasExplicitTheme && (!runtime.palette || runtime.palette.accent === '#F5C518'))
    ? theme.palette
    : runtime.palette
  const themedRuntime: V2StageRuntime = pal === runtime.palette ? runtime : { ...runtime, palette: pal }
  const fx = scene.fx ?? []
  const shakeX = fx.includes('shake') && frame < Math.round(fps * 0.45) ? Math.sin(frame * 2.3) * 10 : 0
  const shakeY = fx.includes('shake') && frame < Math.round(fps * 0.45) ? Math.cos(frame * 2.9) * 8 : 0

  const activeCue = getActiveCue(scene, frame)
  const subText = activeCue?.text_ja ?? (scene.narration_ja.length <= 42 ? scene.narration_ja : '')
  const sceneProgress = frame / Math.max(1, scene.duration_frames - 1)

  const bgTransparent = (runtime.transparent && Boolean(scene.video_asset_id)) || isThreeBacked(scene)

  // Cinema Camera Shot Transform
  const shot = scene.camera_shot ?? 'auto'
  let camTransform = ''
  if (shot === 'wide') {
    camTransform = 'scale(0.97)'
  } else if (shot === 'medium') {
    camTransform = `scale(${(1.03 + 0.02 * sceneProgress).toFixed(3)})`
  } else if (shot === 'closeup_left') {
    camTransform = 'scale(1.14) translate(5.5%, 1.5%)'
  } else if (shot === 'closeup_right') {
    camTransform = 'scale(1.14) translate(-5.5%, 1.5%)'
  } else if (shot === 'kenburns_drift') {
    camTransform = `scale(${(1.02 + 0.07 * sceneProgress).toFixed(3)}) translate(${((sceneProgress - 0.5) * -28).toFixed(1)}px, 0px)`
  } else if (shot === 'impact_punch') {
    const punch = easeOutBack(Math.min(1, frame / 12))
    const sPunch = 1.12 - 0.12 * punch
    camTransform = `scale(${sPunch.toFixed(3)})`
  } else if (shot === 'spotlight_speaker' && (scene.characters?.length ?? 0) > 1 && activeCue?.speaker_id) {
    const spkIdx = scene.characters.findIndex(c => (c.speaker_id ?? c.id) === activeCue.speaker_id)
    if (spkIdx === 0) camTransform = 'scale(1.06) translate(2.5%, 0.5%)'
    else if (spkIdx >= 1) camTransform = 'scale(1.06) translate(-2.5%, 0.5%)'
  }

  // Intra-scene editorial micro-cut (subtle 1.042x punch-in during middle beat on scenes >= 5.5s)
  const tplName = scene.template ?? ''
  if (
    scene.duration_frames >= Math.round(fps * 5.5)
    && !isThreeBacked(scene)
    && tplName !== 'chapter_title'
    && tplName !== 'photo_story_fullbleed'
  ) {
    const b1Start = Math.round(scene.duration_frames * 0.34)
    const b2Start = Math.round(scene.duration_frames * 0.72)
    if (frame >= b1Start && frame < b2Start) {
      const cutIn = easeOutCubic(progressInRange(frame, b1Start, 8))
      const microScale = (1 + 0.042 * cutIn).toFixed(3)
      camTransform = camTransform ? `${camTransform} scale(${microScale})` : `scale(${microScale})`
    } else if (frame >= b2Start) {
      const cutOut = easeOutCubic(progressInRange(frame, b2Start, 8))
      const microScale = (1.042 - 0.024 * cutOut).toFixed(3)
      camTransform = camTransform ? `${camTransform} scale(${microScale})` : `scale(${microScale})`
    }
  }

  const hasStageHosts = !isVert
    && (scene.character_presence ?? 'auto') !== 'visual_only'
    && (scene.character_presence ?? 'auto') !== 'mini_pip'
    && (scene.characters?.length ?? 0) > 0
  const telopMaxW = hasStageHosts ? (w - 640) : (w - 84)
  const resolvedTelopStyle = (hasExplicitTheme && (!scene.telop_style || scene.telop_style === 'tv_jp'))
    ? theme.telopDefault
    : (scene.telop_style ?? 'tv_jp')

  return `
    <div style="
      position:relative; width:${w}px; height:${h}px; overflow:hidden;
      font-family:${escapeHtml(JP_FONT_STACK)};
      transform: translate(${shakeX.toFixed(1)}px, ${shakeY.toFixed(1)}px);
      background:${bgTransparent ? 'transparent' : pal.background};
    ">
      <div style="position:absolute; inset:0; transform:${camTransform || 'none'}; transform-origin:center center; ${hasExplicitTheme && theme.stageFilterCss ? `filter:${theme.stageFilterCss};` : ''}">
        ${renderBackgroundLayer(scene, themedRuntime, frame, fps, w, h)}
        ${fx.includes('shuchusen') ? renderShuchusenSvg(frame, w, h, pal.accent) : ''}
        ${fx.includes('sparkle') ? renderParticlesSvg('sparkle', frame, fps, w, h, pal.accent) : ''}
        ${fx.includes('bokeh') ? renderParticlesSvg('bokeh', frame, fps, w, h, pal.accent) : ''}
        ${fx.includes('rain') ? renderParticlesSvg('rain', frame, fps, w, h, pal.accent) : ''}
        ${fx.includes('vignette') ? '<div style="position:absolute; inset:0; pointer-events:none; box-shadow:inset 0 0 180px rgba(0,0,0,0.62);"></div>' : ''}
        ${renderTemplateBody(scene, frame, fps, themedRuntime, w, h)}
      </div>
      ${hasExplicitTheme ? renderGenreAtmosphereOverlayHtml(theme, frame, fps, w, h) : ''}
      ${renderChapterHeaderHtml(scene.title_ja, runtime.channelName, pal, hasExplicitTheme ? theme.headerStyle : 'pill', theme.secondaryAccent)}
      ${renderReactionBadgeHtml(scene.reaction_badge ?? 'none', frame, fps)}
      ${runtime.burnSubtitles ? renderTelopHtml(subText, resolvedTelopStyle, w, h, pal, {
    frame,
    fps,
    cueStartFrame: activeCue?.start_frame ?? 0,
    cueEndFrame: activeCue?.end_frame ?? scene.duration_frames,
    durationFrames: scene.duration_frames,
    audioEnvelope: scene.audio_envelope,
    kinetic: scene.kinetic_telop !== false,
    keywordHighlights: scene.keyword_highlights ?? [],
    maxWidthOverride: telopMaxW,
    secondaryAccent: theme.secondaryAccent,
  }) : ''}
      ${runtime.showProgressBar ? renderProgressBarHtml(runtime.sceneIndex, runtime.totalScenes, sceneProgress, pal.accent) : ''}
      ${renderTransitionStingerHtml(scene.transition_stinger, runtime.sceneIndex, frame, scene.duration_frames, fps, w, h, pal.accent)}
    </div>
  `
}
