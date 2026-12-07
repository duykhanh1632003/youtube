import type { Palette, Scene, TemplateId, V2StageRuntime } from '../types'
import { easeOutBack, easeOutCubic, escapeHtml, progressInRange, spring } from './easing'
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

function renderBackgroundLayer(scene: Scene, runtime: V2StageRuntime, frame: number, w: number, h: number): string {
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

  // Stylized procedural gradient backdrops tailored to Japanese YouTube moods
  const themes: Record<string, string> = {
    bedroom_night: 'linear-gradient(135deg, #0F172A 0%, #1E293B 55%, #0B1120 100%)',
    office: 'linear-gradient(135deg, #F8FAFC 0%, #E2E8F0 100%)',
    whiteboard: 'linear-gradient(135deg, #FFFFFF 0%, #F1F5F9 100%)',
    meeting: 'linear-gradient(135deg, #F1F5F9 0%, #CBD5E1 100%)',
    train: 'linear-gradient(135deg, #E0F2FE 0%, #BAE6FD 100%)',
    izakaya: 'linear-gradient(135deg, #291810 0%, #451A03 100%)',
  }
  const bgCss = themes[scene.background_id] ?? themes.office
  return `
    <div style="position:absolute; inset:0; background:${bgCss};">
      <div style="
        position:absolute; inset:0;
        background-image: radial-gradient(rgba(15,23,42,0.06) 2px, transparent 2px);
        background-size: 36px 36px;
      "></div>
      ${dim > 0.2 ? `<div style="position:absolute; inset:0; background:rgba(10,15,28,${(dim - 0.15).toFixed(2)});"></div>` : ''}
    </div>
  `
}

function isDarkBackdrop(scene: Scene, runtime: V2StageRuntime): boolean {
  if (isThreeBacked(scene) || (scene.template ?? '') === 'custom_code_scene') return true
  if (scene.background_asset_id && runtime.assetUrls[scene.background_asset_id]) return true
  if (scene.video_asset_id && runtime.transparent) return true
  return scene.background_id === 'bedroom_night' || scene.background_id === 'izakaya'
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
  const pal: Palette = runtime.palette
  const td = (scene.template_data ?? {}) as Record<string, unknown>
  const isVert = w < h
  const dark = isDarkBackdrop(scene, runtime)
  const activeCue = getActiveCue(scene, frame)
  const activeSpeakerId = activeCue?.speaker_id ?? null
  const mouthAmp = scene.audio_envelope?.[frame] ?? (Math.sin(frame * 0.45) > 0 ? 0.6 : 0.1)

  const char0 = scene.characters[0]
  const char1 = scene.characters[1]
  const renderChar = (ch = char0) => {
    if (!ch) return ''
    const spkId = ch.speaker_id ?? ch.id
    const speaking = activeSpeakerId ? spkId === activeSpeakerId : true
    const dimmed = scene.characters.length > 1 && Boolean(activeSpeakerId) && !speaking

    // Resolve mid-scene motion event & dialogue emotion cues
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
    return renderCharacterSpriteHtml(hydratedChar, runtime.assetUrls, frame, fps, speaking, dimmed, mouthAmp, pal.accent, scene.duration_frames)
  }

  // 1. HOOK IMPACT
  if (tpl === 'hook_impact') {
    const headline = String(td.headline ?? scene.title_ja ?? scene.narration_ja.slice(0, 22))
    const subhead = String(td.subhead ?? scene.narration_ja)
    const s = easeOutBack(spring(frame, fps, 0, 200, 15))
    const swipe = easeOutCubic(progressInRange(frame, 8, Math.round(fps * 0.5)))
    return `
      <div style="position:absolute; inset:0; background:radial-gradient(circle at 50% 45%, rgba(245,197,24,0.16), rgba(11,16,32,0.78)); display:flex; align-items:center; justify-content:center; padding:${isVert ? '140px 60px 260px' : '110px 100px 180px'};">
        <div style="display:flex; flex-direction:${isVert ? 'column' : 'row'}; align-items:center; gap:${isVert ? '36px' : '64px'}; width:100%; max-width:1620px;">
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
          ${char0 ? `<div style="flex:0 0 auto;">${renderChar(char0)}</div>` : ''}
        </div>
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
            <div style="padding:26px; display:flex; flex-direction:column; gap:16px;">${renderList(ngItems, false)}</div>
          </div>
          <div style="transform:scale(${sRight.toFixed(3)}); background:rgba(255,255,255,0.96); border:4px solid #10B981; border-radius:26px; overflow:hidden; box-shadow:0 18px 40px rgba(0,0,0,0.22);">
            <div style="background:#10B981; color:#FFFFFF; padding:18px 28px; font-size:34px; font-weight:900;">◯ ${escapeHtml(okTitle)}</div>
            <div style="padding:26px; display:flex; flex-direction:column; gap:16px;">${renderList(okItems, true)}</div>
          </div>
        </div>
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
        <div style="display:flex; flex-direction:${isVert ? 'column' : 'row'}; align-items:center; gap:56px; width:100%; max-width:1580px;">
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
          ${char0 ? `<div style="flex:0 0 auto;">${renderChar(char0)}</div>` : ''}
        </div>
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
        <div style="display:flex; flex-direction:${isVert ? 'column' : 'row'}; align-items:center; gap:48px; width:100%; max-width:1620px;">
          ${char0 ? `<div style="flex:0 0 auto;">${renderChar(char0)}</div>` : ''}
          <div style="flex:1; display:flex; flex-direction:column; gap:22px; width:100%;">${rows}</div>
        </div>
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
      <div style="position:absolute; inset:0; display:flex; flex-direction:column; justify-content:space-between; padding:${isVert ? '140px 36px 240px' : '110px 80px 160px'};">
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
        <div style="display:flex; align-items:flex-end; justify-content:space-between; padding:0 ${isVert ? '10px' : '80px'};">
          <div>${char0 ? renderChar(char0) : ''}</div>
          <div>${char1 ? renderChar(char1) : ''}</div>
        </div>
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
      <div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; padding:${isVert ? '150px 48px 260px' : '115px 120px 180px'};">
        <div style="transform:scale(${p.toFixed(3)}); background:rgba(255,255,255,0.96); color:#0F172A; border:4px solid #0F172A; border-radius:28px; padding:52px 64px; max-width:1420px; width:100%; box-shadow:0 20px 50px rgba(0,0,0,0.28); position:relative;">
          <div style="font-size:110px; line-height:0.6; color:${pal.accent}; font-weight:900;">“</div>
          <div style="margin-top:18px; font-size:${isVert ? 36 : 42}px; font-weight:800; line-height:1.55;">${escapeHtml(quote)}</div>
          <div style="margin-top:28px; display:inline-block; background:#0F172A; color:${pal.accent}; padding:8px 22px; border-radius:999px; font-weight:800; font-size:24px;">
            📚 ${escapeHtml(author)}
          </div>
        </div>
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
        ${char0 ? `<div style="align-self:flex-end; margin-right:${isVert ? '4px' : '24px'};">${renderChar(char0)}</div>` : ''}
      </div>
    `
  }

  // 10. ILLUSTRATED STORY / LEGACY FALLBACK
  const imgUrl = scene.background_asset_id ? runtime.assetUrls[scene.background_asset_id] : undefined
  const p = easeOutBack(spring(frame, fps, 0, 175, 16))
  return `
    <div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; padding:${isVert ? '140px 44px 250px' : '110px 80px 175px'};">
      <div style="display:flex; flex-direction:${isVert ? 'column' : 'row'}; align-items:center; gap:44px; width:100%; max-width:1640px;">
        ${imgUrl ? '' : `
          <div style="flex:1; transform:scale(${(0.94 + 0.06 * p).toFixed(3)}); background:${dark ? 'rgba(15,23,42,0.84)' : 'rgba(255,255,255,0.92)'}; color:${dark ? '#F8FAFC' : '#0F172A'}; border:3.5px solid ${dark ? pal.accent : '#0F172A'}; border-radius:26px; padding:42px; box-shadow:0 18px 42px rgba(0,0,0,0.2);">
            <div style="font-size:${isVert ? 34 : 42}px; font-weight:900; line-height:1.45;">${escapeHtml(scene.title_ja || scene.narration_ja)}</div>
            ${scene.text.length > 0 ? `<div style="margin-top:20px; display:flex; flex-wrap:wrap; gap:12px;">${scene.text.map(t => `<span style="background:${pal.accent}; color:#111111; font-weight:800; font-size:24px; padding:6px 18px; border-radius:10px;">${escapeHtml(t.label)}</span>`).join('')}</div>` : ''}
          </div>
        `}
        <div style="flex:0 0 auto; ${imgUrl ? 'margin-left:auto;' : ''}">${renderChar(char0)}</div>
      </div>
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
  const pal = runtime.palette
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

  return `
    <div style="
      position:relative; width:${w}px; height:${h}px; overflow:hidden;
      font-family:${escapeHtml(JP_FONT_STACK)};
      transform: translate(${shakeX.toFixed(1)}px, ${shakeY.toFixed(1)}px);
      background:${bgTransparent ? 'transparent' : pal.background};
    ">
      <div style="position:absolute; inset:0; transform:${camTransform || 'none'}; transform-origin:center center;">
        ${renderBackgroundLayer(scene, runtime, frame, w, h)}
        ${fx.includes('shuchusen') ? renderShuchusenSvg(frame, w, h, pal.accent) : ''}
        ${fx.includes('sparkle') ? renderParticlesSvg('sparkle', frame, fps, w, h, pal.accent) : ''}
        ${fx.includes('bokeh') ? renderParticlesSvg('bokeh', frame, fps, w, h, pal.accent) : ''}
        ${fx.includes('rain') ? renderParticlesSvg('rain', frame, fps, w, h, pal.accent) : ''}
        ${fx.includes('vignette') ? '<div style="position:absolute; inset:0; pointer-events:none; box-shadow:inset 0 0 180px rgba(0,0,0,0.62);"></div>' : ''}
        ${renderTemplateBody(scene, frame, fps, runtime, w, h)}
      </div>
      ${renderChapterHeaderHtml(scene.title_ja, runtime.channelName, pal)}
      ${renderReactionBadgeHtml(scene.reaction_badge ?? 'none', frame, fps)}
      ${runtime.burnSubtitles ? renderTelopHtml(subText, scene.telop_style ?? 'tv_jp', w, h, pal, {
    frame,
    fps,
    cueStartFrame: activeCue?.start_frame ?? 0,
    cueEndFrame: activeCue?.end_frame ?? scene.duration_frames,
    durationFrames: scene.duration_frames,
    audioEnvelope: scene.audio_envelope,
    kinetic: scene.kinetic_telop !== false,
    keywordHighlights: scene.keyword_highlights ?? [],
  }) : ''}
      ${runtime.showProgressBar ? renderProgressBarHtml(runtime.sceneIndex, runtime.totalScenes, sceneProgress, pal.accent) : ''}
    </div>
  `
}
