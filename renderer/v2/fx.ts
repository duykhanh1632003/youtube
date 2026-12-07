import type { Character, Palette, ReactionBadge, TelopStyle } from '../types'
import { renderAvatarHtml } from './characters'
import { easeOutBack, escapeHtml, spring } from './easing'

export const JP_FONT_STACK = '"Noto Sans JP", "Hiragino Sans", "Yu Gothic", "Meiryo", sans-serif'

export function renderShuchusenSvg(frame: number, w: number, h: number, accent: string): string {
  const lines: string[] = []
  const cx = w / 2
  const cy = h / 2
  const count = 44
  const jitter = (frame % 4) * 0.015
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + jitter
    const inner = (i % 3 === 0 ? 0.34 : 0.41) * Math.min(w, h)
    const outer = 0.85 * Math.hypot(w, h)
    const x1 = cx + Math.cos(angle) * inner
    const y1 = cy + Math.sin(angle) * inner
    const x2 = cx + Math.cos(angle + 0.014) * outer
    const y2 = cy + Math.sin(angle + 0.014) * outer
    const x3 = cx + Math.cos(angle - 0.014) * outer
    const y3 = cy + Math.sin(angle - 0.014) * outer
    const color = i % 7 === 0 ? accent : '#FFFFFF'
    lines.push(`<polygon points="${x1.toFixed(1)},${y1.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)} ${x3.toFixed(1)},${y3.toFixed(1)}" fill="${color}" fill-opacity="0.16" />`)
  }
  return `<svg class="v2-fx-layer" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${lines.join('')}</svg>`
}

export function renderParticlesSvg(kind: 'sparkle' | 'bokeh' | 'rain', frame: number, fps: number, w: number, h: number, accent: string): string {
  const t = frame / Math.max(1, fps)
  const items: string[] = []
  const total = kind === 'rain' ? 32 : 16
  for (let i = 0; i < total; i++) {
    const seedX = ((i * 197 + 43) % 100) / 100
    const seedY = ((i * 313 + 71) % 100) / 100
    if (kind === 'rain') {
      const x = ((seedX * w + t * 140) % (w + 60)) - 30
      const y = ((seedY * h + t * 900) % (h + 120)) - 60
      items.push(`<line x1="${x.toFixed(0)}" y1="${y.toFixed(0)}" x2="${(x - 14).toFixed(0)}" y2="${(y + 42).toFixed(0)}" stroke="#93C5FD" stroke-opacity="0.35" stroke-width="2.5" stroke-linecap="round"/>`)
    } else if (kind === 'sparkle') {
      const x = seedX * w
      const y = ((seedY * h - t * 48) % h + h) % h
      const r = 6 + ((i % 4) * 3) + Math.sin(t * 4 + i) * 3
      const op = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(t * 3 + i))
      items.push(`<path d="M ${x} ${y - r} L ${x + r * 0.28} ${y - r * 0.28} L ${x + r} ${y} L ${x + r * 0.28} ${y + r * 0.28} L ${x} ${y + r} L ${x - r * 0.28} ${y + r * 0.28} L ${x - r} ${y} L ${x - r * 0.28} ${y - r * 0.28} Z" fill="${accent}" fill-opacity="${op.toFixed(2)}"/>`)
    } else {
      const x = seedX * w + Math.sin(t + i) * 20
      const y = ((seedY * h - t * 28) % h + h) % h
      const r = 24 + (i % 5) * 16
      items.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${i % 2 === 0 ? accent : '#FFFFFF'}" fill-opacity="0.08"/>`)
    }
  }
  return `<svg class="v2-fx-layer" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${items.join('')}</svg>`
}

export function renderReactionBadgeHtml(badge: ReactionBadge, frame: number, fps: number): string {
  if (!badge || badge === 'none') return ''
  const s = easeOutBack(spring(frame, fps, 4, 240, 14))
  const map: Record<Exclude<ReactionBadge, 'none'>, { text: string; bg: string; fg: string }> = {
    bang: { text: '！？', bg: '#EF4444', fg: '#FFFFFF' },
    question: { text: '？', bg: '#3B82F6', fg: '#FFFFFF' },
    bulb: { text: 'ひらめき!', bg: '#F5C518', fg: '#111111' },
    sweat: { text: '💦 あせり', bg: '#0EA5E9', fg: '#FFFFFF' },
    fire: { text: '重要!', bg: '#F97316', fg: '#FFFFFF' },
  }
  const cfg = map[badge]
  return `
    <div style="
      position:absolute; right:54px; top:48px; z-index:40;
      transform: scale(${s.toFixed(3)}) rotate(-4deg);
      transform-origin: center;
      background:${cfg.bg}; color:${cfg.fg};
      padding: 12px 26px; border-radius: 18px;
      border: 4px solid #111111;
      box-shadow: 0 8px 0 #111111;
      font-weight: 900; font-size: 32px; letter-spacing: 0.04em;
    ">${escapeHtml(cfg.text)}</div>
  `
}

export function renderOutlinedSvgText(
  text: string,
  fontSize: number,
  fill: string,
  stroke: string,
  strokeWidth: number,
  maxWidth: number,
  align: 'center' | 'left' = 'center',
): string {
  const lines = text.split('\n').slice(0, 2)
  const lineH = fontSize * 1.32
  const h = Math.ceil(lines.length * lineH + 16)
  const xPos = align === 'left' ? '8' : '50%'
  const anchor = align === 'left' ? 'start' : 'middle'
  const tspans = lines.map((line, i) => {
    const y = Math.round(fontSize * 0.9 + i * lineH)
    return `<text x="${xPos}" y="${y}" text-anchor="${anchor}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linejoin="round" style="paint-order:stroke fill; font-family:${escapeHtml(JP_FONT_STACK)}; font-weight:900; font-size:${fontSize}px;">${escapeHtml(line)}</text>`
  }).join('')
  return `<svg viewBox="0 0 ${maxWidth} ${h}" width="${maxWidth}" height="${h}" style="overflow:visible; display:block; max-width:100%;">${tspans}</svg>`
}

export function splitJapaneseChunks(text: string): string[] {
  const clean = text.trim()
  if (!clean) return []
  const chunks: string[] = []
  let buf = ''
  const breakChars = new Set(['、', '。', '！', '？', '!', '?', ' ', '　', 'は', 'が', 'を', 'に', 'で', 'と', 'も', 'の'])
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]
    buf += ch
    if (breakChars.has(ch) && buf.length >= 2) {
      chunks.push(buf)
      buf = ''
    } else if (buf.length >= 6) {
      chunks.push(buf)
      buf = ''
    }
  }
  if (buf) chunks.push(buf)
  return chunks
}

function renderKineticChunksHtml(
  text: string,
  fontSize: number,
  progress: number,
  accent: string,
  keywordHighlights: string[],
  maxWidth: number,
): string {
  const chunks = splitJapaneseChunks(text)
  const activeIdx = Math.min(chunks.length - 1, Math.floor(Math.max(0, Math.min(0.999, progress)) * chunks.length))
  const kwList = keywordHighlights.map(k => k.trim()).filter(Boolean)

  const spans = chunks.map((chunk, idx) => {
    const isKeyword = kwList.some(k => chunk.includes(k) || k.includes(chunk.replace(/[、。！？ ]/g, '')))
    const isActive = idx === activeIdx
    const spoken = idx < activeIdx
    const color = isActive ? accent : isKeyword ? '#FDE047' : spoken ? '#F8FAFC' : '#CBD5E1'
    const scale = isActive ? 'scale(1.06)' : 'scale(1)'
    const shadow = '0 3px 0 #0B1020, -2px -2px 0 #0B1020, 2px -2px 0 #0B1020, -2px 2px 0 #0B1020, 2px 2px 0 #0B1020'
    return `<span style="display:inline-block; color:${color}; transform:${scale}; text-shadow:${shadow}; transition:none;">${escapeHtml(chunk)}</span>`
  }).join('')

  return `<div style="max-width:${maxWidth}px; text-align:center; font-family:${escapeHtml(JP_FONT_STACK)}; font-weight:900; font-size:${fontSize}px; line-height:1.38;">${spans}</div>`
}

export interface TelopOptions {
  frame?: number
  fps?: number
  cueStartFrame?: number
  cueEndFrame?: number
  durationFrames?: number
  audioEnvelope?: number[]
  kinetic?: boolean
  keywordHighlights?: string[]
  maxWidthOverride?: number
  secondaryAccent?: string
}

export function renderTelopHtml(
  text: string | null | undefined,
  style: TelopStyle,
  w: number,
  h: number,
  palette: Palette,
  opts: TelopOptions = {},
): string {
  if (!text || !text.trim()) return ''
  const isVert = w < h
  const fontSize = isVert ? 42 : 43
  const bottom = isVert ? 148 : 24
  const maxW = opts.maxWidthOverride ?? (w - 84)
  const lines = text.trim().split('\n').slice(0, 2)
  const longest = Math.max(6, ...lines.map(l => l.length))
  const svgW = Math.min(maxW, Math.max(500, Math.round(longest * fontSize * 1.05 + 48)))
  const secAcc = opts.secondaryAccent ?? palette.accent

  let inner: string
  if (opts.kinetic !== false) {
    const startF = opts.cueStartFrame ?? 0
    const endF = opts.cueEndFrame ?? Math.max(startF + 1, opts.durationFrames ?? 120)
    const frame = opts.frame ?? startF
    let progress = Math.max(0, Math.min(1, (frame - startF) / Math.max(1, endF - startF)))
    if (opts.audioEnvelope && opts.audioEnvelope.length > endF) {
      let totalE = 0
      let curE = 0
      for (let f = startF; f < endF; f++) {
        const val = (opts.audioEnvelope[f] ?? 0.1) + 0.05
        totalE += val
        if (f <= frame) curE += val
      }
      if (totalE > 0) progress = curE / totalE
    }
    inner = renderKineticChunksHtml(text.trim(), fontSize, progress, palette.accent, opts.keywordHighlights ?? [], maxW - 72)
  } else {
    inner = renderOutlinedSvgText(text.trim(), fontSize, '#FFFFFF', '#0B1020', style === 'minimal' ? 12 : 9, svgW, 'center')
  }

  if (style === 'minimal') {
    return `<div style="position:absolute; left:50%; bottom:${bottom}px; transform:translateX(-50%); width:${svgW}px; max-width:${maxW}px; z-index:45; pointer-events:none; display:flex; justify-content:center;">${inner}</div>`
  }

  if (style === 'editorial_bar') {
    return `
      <div style="
        position:absolute; left:50%; bottom:${bottom}px; transform:translateX(-50%);
        z-index:45; min-width:440px; max-width:${maxW}px;
        padding: 12px 34px; border-radius: 12px;
        background: rgba(18, 22, 31, 0.94);
        border-left: 11px solid ${palette.accent};
        border-top: 2px solid rgba(255,255,255,0.14);
        box-shadow: 7px 7px 0px rgba(10, 14, 22, 0.82);
        display:flex; justify-content:center;
      ">
        ${inner}
      </div>
    `
  }

  if (style === 'cinema_clean') {
    return `
      <div style="
        position:absolute; left:50%; bottom:${bottom}px; transform:translateX(-50%);
        z-index:45; min-width:440px; max-width:${maxW}px;
        padding: 11px 38px; border-radius: 10px;
        background: linear-gradient(90deg, rgba(8,13,24,0.82) 0%, rgba(12,19,34,0.94) 50%, rgba(8,13,24,0.82) 100%);
        border-top: 2.5px solid ${palette.accent};
        border-bottom: 2px solid ${secAcc};
        box-shadow: 0 14px 34px rgba(0,0,0,0.48);
        display:flex; justify-content:center;
      ">
        ${inner}
      </div>
    `
  }

  if (style === 'glass_pill') {
    return `
      <div style="
        position:absolute; left:50%; bottom:${bottom}px; transform:translateX(-50%);
        z-index:45; min-width:460px; max-width:${maxW}px;
        padding: 12px 42px; border-radius: 999px;
        background: rgba(13, 18, 38, 0.86);
        border: 2.8px solid ${palette.accent};
        box-shadow: 0 0 26px ${palette.accent}33, 0 14px 32px rgba(0,0,0,0.48);
        display:flex; justify-content:center;
      ">
        ${inner}
      </div>
    `
  }

  const bg = style === 'tv_jp' ? 'rgba(11, 16, 32, 0.88)' : 'rgba(0, 0, 0, 0.76)'
  const border = style === 'tv_jp' ? `3.5px solid ${palette.accent}` : '2px solid rgba(255,255,255,0.22)'
  return `
    <div style="
      position:absolute; left:50%; bottom:${bottom}px; transform:translateX(-50%);
      z-index:45; min-width:440px; max-width:${maxW}px;
      padding: 12px 34px; border-radius: 18px;
      background:${bg}; border:${border};
      box-shadow: 0 12px 32px rgba(0,0,0,0.45);
      display:flex; justify-content:center;
    ">
      ${inner}
    </div>
  `
}

export function renderChapterHeaderHtml(
  title: string | null | undefined,
  channelName: string,
  palette: Palette,
  headerStyle: 'pill' | 'editorial_slash' | 'glass_tag' | 'nhk_line' = 'pill',
  secondaryAccent = '#38BDF8',
): string {
  if (!title && !channelName) return ''
  if (headerStyle === 'editorial_slash') {
    return `
      <div style="position:absolute; left:34px; top:22px; z-index:35; display:flex; align-items:center; gap:10px;">
        ${channelName ? `<div style="background:${palette.accent}; color:#111827; padding:5px 15px; border-radius:6px; font-weight:900; font-size:19px; box-shadow:4px 4px 0 #111827;">${escapeHtml(channelName)}</div>` : ''}
        ${title ? `<div style="background:rgba(20,25,35,0.94); color:#FAF8F2; border-left:6px solid ${secondaryAccent}; padding:6px 18px; border-radius:6px; font-weight:800; font-size:21px; box-shadow:4px 4px 0 rgba(0,0,0,0.35);">${escapeHtml(title)}</div>` : ''}
      </div>
    `
  }
  if (headerStyle === 'glass_tag') {
    return `
      <div style="position:absolute; left:34px; top:22px; z-index:35; display:flex; align-items:center; gap:10px;">
        ${channelName ? `<div style="background:rgba(15,23,42,0.85); color:${palette.accent}; border:2px solid ${palette.accent}; padding:5px 18px; border-radius:999px; font-weight:900; font-size:19px; box-shadow:0 0 18px ${palette.accent}33;">✦ ${escapeHtml(channelName)}</div>` : ''}
        ${title ? `<div style="background:rgba(15,23,42,0.78); color:#F8FAFC; border:1.5px solid rgba(255,255,255,0.22); padding:6px 20px; border-radius:999px; font-weight:800; font-size:21px;">${escapeHtml(title)}</div>` : ''}
      </div>
    `
  }
  if (headerStyle === 'nhk_line') {
    return `
      <div style="position:absolute; left:34px; top:22px; z-index:35; display:flex; align-items:center; gap:12px; background:rgba(12,18,30,0.90); border-bottom:3px solid ${palette.accent}; padding:7px 20px; border-radius:8px;">
        ${channelName ? `<span style="color:${palette.accent}; font-weight:900; font-size:19px; letter-spacing:0.06em;">${escapeHtml(channelName)}</span>` : ''}
        ${channelName && title ? `<span style="color:#64748B;">｜</span>` : ''}
        ${title ? `<span style="color:#F8FAFC; font-weight:800; font-size:21px;">${escapeHtml(title)}</span>` : ''}
      </div>
    `
  }
  return `
    <div style="position:absolute; left:34px; top:22px; z-index:35; display:flex; align-items:center; gap:10px;">
      ${channelName ? `<div style="background:rgba(15,23,42,0.92); color:${palette.accent}; border:2px solid ${palette.accent}; padding:6px 16px; border-radius:10px; font-weight:800; font-size:20px; box-shadow:0 6px 16px rgba(0,0,0,0.25);">${escapeHtml(channelName)}</div>` : ''}
      ${title ? `<div style="background:rgba(255,255,255,0.94); color:#0F172A; border-left:7px solid ${palette.accent}; padding:6px 18px; border-radius:10px; font-weight:800; font-size:22px; box-shadow:0 6px 16px rgba(0,0,0,0.18);">${escapeHtml(title)}</div>` : ''}
    </div>
  `
}

export function renderProgressBarHtml(sceneIndex: number, totalScenes: number, sceneProgress: number, accent: string): string {
  if (totalScenes <= 1) return ''
  const overallPct = Math.min(100, Math.max(0, ((sceneIndex + sceneProgress) / totalScenes) * 100))
  return `
    <div style="position:absolute; left:0; right:0; top:0; height:7px; background:rgba(255,255,255,0.15); z-index:50;">
      <div style="height:100%; width:${overallPct.toFixed(2)}%; background:${accent}; box-shadow:0 0 12px ${accent};"></div>
    </div>
  `
}

export function renderCharacterSpriteHtml(
  ch: Character,
  assetUrlsOrUrl: Record<string, string> | string | undefined,
  frame: number,
  fps: number,
  isSpeaking: boolean,
  dimmed: boolean,
  mouthAmp: number,
  accent: string,
  durationFrames = 150,
  speechText = '',
  audioEnvelope?: number[],
  phraseProgress = 0.5,
): string {
  const assetUrls = typeof assetUrlsOrUrl === 'string'
    ? (ch.sprite_asset_id ? { [ch.sprite_asset_id]: assetUrlsOrUrl } : {})
    : (assetUrlsOrUrl ?? {})
  return renderAvatarHtml(
    ch,
    assetUrls,
    frame,
    fps,
    isSpeaking,
    dimmed,
    mouthAmp,
    accent,
    durationFrames,
    speechText,
    audioEnvelope,
    phraseProgress,
  )
}
