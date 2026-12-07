import type { StingerType } from '../types'
import { easeOutCubic } from './easing'

const STINGER_ROTATION: Exclude<StingerType, 'none' | 'auto'>[] = [
  'diagonal_shutter',
  'split_panels',
  'radar_iris',
  'zoom_portal',
  'neon_scanline',
  'page_turn_glide',
  'tape_flash',
  'chapter_curtain',
]

export function renderTransitionStingerHtml(
  stinger: StingerType | undefined,
  sceneIndex: number,
  frame: number,
  _durationFrames: number,
  fps: number,
  w: number,
  h: number,
  accent: string,
): string {
  if (!stinger || stinger === 'none') return ''
  if (stinger === 'auto' && sceneIndex <= 0) return ''

  const resolved: Exclude<StingerType, 'none' | 'auto'> =
    stinger === 'auto'
      ? STINGER_ROTATION[sceneIndex % STINGER_ROTATION.length]
      : stinger

  const totalStingerFrames = Math.max(10, Math.round(fps * 0.45))
  if (frame >= totalStingerFrames) return ''

  const rawP = Math.max(0, Math.min(1, frame / totalStingerFrames))
  const p = easeOutCubic(rawP)
  const inv = 1 - p

  const wrap = (svgInner: string) =>
    `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" style="position:absolute; inset:0; z-index:48; pointer-events:none; overflow:hidden;">${svgInner}</svg>`

  if (resolved === 'diagonal_shutter') {
    const shift = p * (w + 520)
    return wrap(`
      <g transform="translate(${shift.toFixed(1)}, 0)">
        <polygon points="-460,0 ${w + 120},0 ${w - 220},${h} -520,${h}" fill="#0F172A" opacity="${(inv * 0.96).toFixed(2)}"/>
        <polygon points="-540,0 -340,0 -680,${h} -880,${h}" fill="${accent}" opacity="${(inv * 0.95).toFixed(2)}"/>
        <line x1="${w + 115}" y1="0" x2="${w - 225}" y2="${h}" stroke="${accent}" stroke-width="12" opacity="${inv.toFixed(2)}"/>
      </g>
    `)
  }

  if (resolved === 'split_panels') {
    const bandH = Math.ceil(h / 3)
    const p0 = easeOutCubic(Math.min(1, rawP * 1.25))
    const p1 = easeOutCubic(Math.max(0, Math.min(1, (rawP - 0.1) * 1.25)))
    const p2 = easeOutCubic(Math.max(0, Math.min(1, (rawP - 0.2) * 1.25)))
    return wrap(`
      <g>
        <rect x="${(-p0 * w).toFixed(1)}" y="0" width="${w}" height="${bandH + 2}" fill="#0F172A" opacity="${(1 - p0 * 0.5).toFixed(2)}"/>
        <rect x="${(w - p0 * w - 12).toFixed(1)}" y="0" width="12" height="${bandH + 2}" fill="${accent}"/>
        <rect x="${(p1 * w).toFixed(1)}" y="${bandH}" width="${w}" height="${bandH + 2}" fill="#1E293B" opacity="${(1 - p1 * 0.5).toFixed(2)}"/>
        <rect x="${(p1 * w).toFixed(1)}" y="${bandH}" width="12" height="${bandH + 2}" fill="${accent}"/>
        <rect x="${(-p2 * w).toFixed(1)}" y="${bandH * 2}" width="${w}" height="${bandH + 4}" fill="#0F172A" opacity="${(1 - p2 * 0.5).toFixed(2)}"/>
        <rect x="${(w - p2 * w - 12).toFixed(1)}" y="${bandH * 2}" width="12" height="${bandH + 4}" fill="${accent}"/>
      </g>
    `)
  }

  if (resolved === 'radar_iris') {
    const cx = w / 2
    const cy = h / 2
    const maxR = Math.hypot(w, h) * 0.62
    const r1 = 60 + p * maxR
    const r2 = 24 + p * maxR * 0.78
    return wrap(`
      <circle cx="${cx}" cy="${cy}" r="${r1.toFixed(1)}" fill="none" stroke="${accent}" stroke-width="${(22 * inv).toFixed(1)}" opacity="${(inv * 0.85).toFixed(2)}"/>
      <circle cx="${cx}" cy="${cy}" r="${r2.toFixed(1)}" fill="none" stroke="#38BDF8" stroke-width="${(10 * inv).toFixed(1)}" stroke-dasharray="28 18" opacity="${(inv * 0.75).toFixed(2)}"/>
    `)
  }

  if (resolved === 'neon_scanline') {
    const scanY = p * (h + 120) - 60
    return wrap(`
      <rect x="0" y="${(scanY - 90).toFixed(1)}" width="${w}" height="90" fill="${accent}" opacity="${(inv * 0.22).toFixed(2)}"/>
      <line x1="0" y1="${scanY.toFixed(1)}" x2="${w}" y2="${scanY.toFixed(1)}" stroke="#FFFFFF" stroke-width="6" opacity="${inv.toFixed(2)}"/>
      <line x1="0" y1="${scanY.toFixed(1)}" x2="${w}" y2="${scanY.toFixed(1)}" stroke="${accent}" stroke-width="18" opacity="${(inv * 0.55).toFixed(2)}"/>
    `)
  }

  if (resolved === 'tape_flash') {
    const flashOp = Math.sin(rawP * Math.PI) * 0.42
    const stripOffset = p * 120
    const holes = Array.from({ length: 16 }, (_, i) =>
      `<rect x="${i * 124 + 22}" y="${(16 - stripOffset).toFixed(1)}" width="44" height="26" rx="5" fill="${accent}" opacity="${inv.toFixed(2)}"/>`,
    ).join('')
    return wrap(`
      <rect x="0" y="0" width="${w}" height="${h}" fill="#F59E0B" opacity="${flashOp.toFixed(2)}"/>
      <rect x="0" y="${(-stripOffset).toFixed(1)}" width="${w}" height="62" fill="#0F172A" opacity="${(inv * 0.9).toFixed(2)}"/>
      ${holes}
    `)
  }

  if (resolved === 'page_turn_glide') {
    const edgeX = w * (1 - p)
    return wrap(`
      <rect x="0" y="0" width="${edgeX.toFixed(1)}" height="${h}" fill="#F8FAFC" opacity="${(inv * 0.9).toFixed(2)}"/>
      <rect x="${(edgeX - 36).toFixed(1)}" y="0" width="36" height="${h}" fill="#CBD5E1" opacity="${inv.toFixed(2)}"/>
      <line x1="${edgeX.toFixed(1)}" y1="0" x2="${edgeX.toFixed(1)}" y2="${h}" stroke="${accent}" stroke-width="10" opacity="${inv.toFixed(2)}"/>
    `)
  }

  if (resolved === 'chapter_curtain') {
    const jawH = (h * 0.52) * inv
    return wrap(`
      <rect x="0" y="0" width="${w}" height="${jawH.toFixed(1)}" fill="#0B1020"/>
      <line x1="0" y1="${jawH.toFixed(1)}" x2="${w}" y2="${jawH.toFixed(1)}" stroke="${accent}" stroke-width="8"/>
      <rect x="0" y="${(h - jawH).toFixed(1)}" width="${w}" height="${(jawH + 2).toFixed(1)}" fill="#0B1020"/>
      <line x1="0" y1="${(h - jawH).toFixed(1)}" x2="${w}" y2="${(h - jawH).toFixed(1)}" stroke="${accent}" stroke-width="8"/>
    `)
  }

  // zoom_portal
  const insetX = (w * 0.28) * inv
  const insetY = (h * 0.28) * inv
  const fw = w - insetX * 2
  const fh = h - insetY * 2
  return wrap(`
    <rect x="${insetX.toFixed(1)}" y="${insetY.toFixed(1)}" width="${fw.toFixed(1)}" height="${fh.toFixed(1)}" rx="28" fill="none" stroke="${accent}" stroke-width="${(24 * inv).toFixed(1)}" opacity="${(inv * 0.85).toFixed(2)}"/>
  `)
}
