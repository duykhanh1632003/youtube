import type { Character, CharacterAura, CharacterEntrance, CharacterExit, Emotion, Motion } from '../types'
import { easeOutBack, easeOutCubic, escapeHtml } from './easing'

export interface AvatarRenderConfig {
  archetype?: string
  hair_style?: string
  hair_color?: string
  skin_color?: string
  outfit_style?: string
  outfit_color?: string
  accent_color?: string
  eye_color?: string
  eye_style?: 'anime' | 'round' | 'sharp' | 'gentle'
  facial_detail?: 'none' | 'blush' | 'freckles' | 'beard' | 'mustache'
  accessory?: string
  hand_prop?: string
  species?: string
  recommended_voice?: string
  persona_bio?: string
  speech_style?: string
  catchphrase_ja?: string
  custom_svg_parts?: Record<string, string>
  expression_sprites?: Record<string, string>
}

function shadeHex(hex: string, delta: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex || '').trim())
  if (!m) return hex || '#3B82F6'
  const num = parseInt(m[1], 16)
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)))
  const r = clamp(((num >> 16) & 0xff) + delta)
  const g = clamp(((num >> 8) & 0xff) + delta)
  const b = clamp((num & 0xff) + delta)
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`
}

function hashId(seed: string): string {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(36)
}

function buildAvatarDefs(
  uid: string,
  skinColor: string,
  hairColor: string,
  outfitColor: string,
  eyeColor: string,
  accent: string,
): string {
  const skinSub = shadeHex(skinColor, -14)
  const hairTop = shadeHex(hairColor, 26)
  const hairDeep = shadeHex(hairColor, -28)
  const outfitTop = shadeHex(outfitColor, 18)
  const outfitDeep = shadeHex(outfitColor, -28)
  const eyeTop = shadeHex(eyeColor, -42)
  const eyeBottom = shadeHex(eyeColor, 62)

  return `
    <defs>
      <linearGradient id="${uid}_skin" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${skinColor}"/>
        <stop offset="100%" stop-color="${skinSub}"/>
      </linearGradient>
      <linearGradient id="${uid}_hair" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${hairTop}"/>
        <stop offset="65%" stop-color="${hairColor}"/>
        <stop offset="100%" stop-color="${hairDeep}"/>
      </linearGradient>
      <linearGradient id="${uid}_outfit" x1="0" y1="0" x2="0.15" y2="1">
        <stop offset="0%" stop-color="${outfitTop}"/>
        <stop offset="70%" stop-color="${outfitColor}"/>
        <stop offset="100%" stop-color="${outfitDeep}"/>
      </linearGradient>
      <linearGradient id="${uid}_iris" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${eyeTop}"/>
        <stop offset="52%" stop-color="${eyeColor}"/>
        <stop offset="100%" stop-color="${eyeBottom}"/>
      </linearGradient>
      <linearGradient id="${uid}_visor" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#0F172A"/>
        <stop offset="60%" stop-color="#090D1A"/>
        <stop offset="100%" stop-color="#1E293B"/>
      </linearGradient>
      <radialGradient id="${uid}_core" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#FFFFFF"/>
        <stop offset="45%" stop-color="${accent}"/>
        <stop offset="100%" stop-color="${shadeHex(accent, -50)}" stop-opacity="0"/>
      </radialGradient>
    </defs>
  `
}

function getOutfitOverlaySvg(outfitStyle: string, outfitColor: string, accent: string): string {
  const darkLapel = shadeHex(outfitColor, -34)
  if (outfitStyle === 'lab_coat' || outfitStyle === 'labcoat') {
    return `
      <!-- Inner vest & shirt -->
      <polygon points="-18,-2 0,48 18,-2" fill="#E0F2FE" stroke="#0F172A" stroke-width="2"/>
      <polygon points="0,4 -6,42 0,52 6,42" fill="${accent}" stroke="#0F172A" stroke-width="2"/>
      <!-- Crisp White Open Lab Coat -->
      <path d="M -46 0 L -18 0 L -14 122 L -48 122 Q -52 62 -46 0 Z" fill="#F8FAFC" stroke="#0F172A" stroke-width="3.2"/>
      <path d="M 46 0 L 18 0 L 14 122 L 48 122 Q 52 62 46 0 Z" fill="#F8FAFC" stroke="#0F172A" stroke-width="3.2"/>
      <!-- Coat Lapels -->
      <polygon points="-18,0 -34,26 -16,54" fill="#E2E8F0" stroke="#0F172A" stroke-width="2.4" stroke-linejoin="round"/>
      <polygon points="18,0 34,26 16,54" fill="#E2E8F0" stroke="#0F172A" stroke-width="2.4" stroke-linejoin="round"/>
      <!-- Breast Pocket + Pen + ID Badge -->
      <rect x="20" y="42" width="20" height="24" rx="4" fill="#EFF6FF" stroke="#0F172A" stroke-width="2.2"/>
      <line x1="25" y1="36" x2="25" y2="48" stroke="#EF4444" stroke-width="3" stroke-linecap="round"/>
      <line x1="31" y1="37" x2="31" y2="48" stroke="#0284C7" stroke-width="3" stroke-linecap="round"/>
    `
  }
  if (outfitStyle === 'blazer' || outfitStyle === 'suit' || outfitStyle === 'detective') {
    return `
      <!-- Crisp White Dress Shirt V -->
      <polygon points="-18,-2 0,54 18,-2" fill="#FFFFFF" stroke="#0F172A" stroke-width="2.4"/>
      <!-- Tailored Lapels -->
      <polygon points="-18,-2 -36,24 -16,58 0,54" fill="${darkLapel}" stroke="#0F172A" stroke-width="2.4" stroke-linejoin="round"/>
      <polygon points="18,-2 36,24 16,58 0,54" fill="${darkLapel}" stroke="#0F172A" stroke-width="2.4" stroke-linejoin="round"/>
      <!-- Ribbon / Tie Accent & Gold Buttons -->
      <polygon points="0,6 -7,44 0,54 7,44" fill="${accent}" stroke="#0F172A" stroke-width="2.2"/>
      <circle cx="0" cy="72" r="3.5" fill="${accent}" stroke="#0F172A" stroke-width="1.6"/>
      <circle cx="0" cy="90" r="3.5" fill="${accent}" stroke="#0F172A" stroke-width="1.6"/>
      <rect x="18" y="34" width="16" height="5" rx="2" fill="${accent}" stroke="#0F172A" stroke-width="1.6"/>
    `
  }
  if (outfitStyle === 'cardigan' || outfitStyle === 'sweater') {
    return `
      <polygon points="-16,-2 0,38 16,-2" fill="#FFFFFF" stroke="#0F172A" stroke-width="2.2"/>
      <path d="M -17 -2 L 0 42 L 17 -2" fill="none" stroke="${darkLapel}" stroke-width="5" stroke-linecap="round"/>
      <line x1="0" y1="42" x2="0" y2="118" stroke="${darkLapel}" stroke-width="3.5"/>
      <circle cx="-6" cy="58" r="3" fill="#FFFBEB" stroke="#0F172A" stroke-width="1.5"/>
      <circle cx="-6" cy="78" r="3" fill="#FFFBEB" stroke="#0F172A" stroke-width="1.5"/>
      <circle cx="-6" cy="98" r="3" fill="#FFFBEB" stroke="#0F172A" stroke-width="1.5"/>
    `
  }
  if (outfitStyle === 'hoodie') {
    return `
      <path d="M -32 0 Q 0 24 32 0 Q 22 -8 0 -8 Q -22 -8 -32 0 Z" fill="${darkLapel}" stroke="#0F172A" stroke-width="2.8"/>
      <line x1="-11" y1="12" x2="-13" y2="46" stroke="#F8FAFC" stroke-width="3.5" stroke-linecap="round"/>
      <line x1="11" y1="12" x2="13" y2="46" stroke="#F8FAFC" stroke-width="3.5" stroke-linecap="round"/>
      <circle cx="-13" cy="47" r="3" fill="${accent}"/>
      <circle cx="13" cy="47" r="3" fill="${accent}"/>
      <path d="M -28 74 L 28 74 L 34 108 L -34 108 Z" fill="rgba(15,23,42,0.18)" stroke="#0F172A" stroke-width="2.4"/>
    `
  }
  if (outfitStyle === 'seifuku') {
    return `
      <polygon points="-44,2 0,44 44,2 32,-2 -32,-2" fill="#FFFFFF" stroke="#0F172A" stroke-width="3" stroke-linejoin="round"/>
      <polyline points="-38,6 0,38 38,6" fill="none" stroke="${outfitColor}" stroke-width="3"/>
      <polygon points="-13,30 13,30 0,68" fill="${accent}" stroke="#0F172A" stroke-width="2.4"/>
      <circle cx="0" cy="32" r="5.5" fill="#FFFFFF" stroke="#0F172A" stroke-width="2"/>
    `
  }
  if (outfitStyle === 'kimono') {
    return `
      <polygon points="-20,-2 16,66 -20,66" fill="#F8FAFC" stroke="#0F172A" stroke-width="2.4"/>
      <line x1="-22" y1="0" x2="22" y2="70" stroke="${accent}" stroke-width="5.5"/>
      <line x1="22" y1="0" x2="-6" y2="44" stroke="${accent}" stroke-width="5.5"/>
      <rect x="-44" y="66" width="88" height="22" rx="5" fill="${accent}" stroke="#0F172A" stroke-width="3"/>
      <line x1="-42" y1="77" x2="42" y2="77" stroke="#FFFBEB" stroke-width="2" opacity="0.7"/>
    `
  }
  if (outfitStyle === 'astronaut') {
    return `
      <rect x="-26" y="24" width="52" height="38" rx="8" fill="#E2E8F0" stroke="#0F172A" stroke-width="2.8"/>
      <circle cx="-11" cy="43" r="5.5" fill="#EF4444" stroke="#0F172A" stroke-width="1.8"/>
      <circle cx="9" cy="43" r="5.5" fill="#22D3EE" stroke="#0F172A" stroke-width="1.8"/>
      <rect x="-38" y="74" width="76" height="12" rx="4" fill="${accent}" stroke="#0F172A" stroke-width="2.4"/>
    `
  }
  if (outfitStyle === 'apron') {
    return `
      <rect x="-28" y="16" width="56" height="94" rx="10" fill="#FFFFFF" stroke="#0F172A" stroke-width="2.8"/>
      <rect x="-16" y="56" width="32" height="24" rx="5" fill="${accent}" opacity="0.85" stroke="#0F172A" stroke-width="2"/>
    `
  }
  // Clean casual collar + trim
  return `
    <path d="M -20 0 Q 0 18 20 0" fill="none" stroke="#FFFFFF" stroke-width="4.5" stroke-linecap="round"/>
    <line x1="-34" y1="106" x2="34" y2="106" stroke="${accent}" stroke-width="4" opacity="0.85"/>
  `
}

function getHandPropSvg(handProp: string, hx: number, hy: number, accent: string, sec: number): string {
  if (!handProp || handProp === 'none') return ''
  const wrap = (inner: string) => `<g transform="translate(${hx.toFixed(1)}, ${hy.toFixed(1)})">${inner}</g>`
  if (handProp === 'pointer') {
    return wrap(`
      <line x1="0" y1="0" x2="42" y2="-72" stroke="#1E293B" stroke-width="5.5" stroke-linecap="round"/>
      <line x1="20" y1="-34" x2="42" y2="-72" stroke="#F8FAFC" stroke-width="3" stroke-linecap="round"/>
      <circle cx="42" cy="-72" r="8" fill="${accent}" stroke="#0F172A" stroke-width="2.8"/>
      <circle cx="40" cy="-74" r="2.5" fill="#FFFFFF"/>
    `)
  }
  if (handProp === 'coffee') {
    const s = Math.sin(sec * 3) * 3.5
    return wrap(`
      <path d="M 11 -10 Q 21 -10 21 -2 Q 21 6 11 6" fill="none" stroke="#FFFFFF" stroke-width="3.5"/>
      <rect x="-13" y="-16" width="25" height="28" rx="5" fill="#FFFFFF" stroke="#0F172A" stroke-width="3"/>
      <rect x="-13" y="-7" width="25" height="11" fill="${accent}" opacity="0.85"/>
      <rect x="-15" y="-20" width="29" height="6" rx="2.5" fill="#78350F" stroke="#0F172A" stroke-width="2"/>
      <path d="M -4 -25 Q ${(-1 + s).toFixed(1)} -35 -4 -44" fill="none" stroke="#CBD5E1" stroke-width="2.5" stroke-linecap="round"/>
      <path d="M 5 -23 Q ${(8 - s).toFixed(1)} -33 5 -41" fill="none" stroke="#CBD5E1" stroke-width="2.2" stroke-linecap="round"/>
    `)
  }
  if (handProp === 'flask') {
    return wrap(`
      <path d="M -5 -32 L 5 -32 L 5 -16 L 17 10 Q 18 14 13 14 L -13 14 Q -18 14 -17 10 L -5 -16 Z" fill="#E0F2FE" stroke="#0F172A" stroke-width="3"/>
      <path d="M -11 -2 L 11 -2 L 15 10 L -15 10 Z" fill="#22D3EE" opacity="0.9"/>
      <rect x="-7" y="-35" width="14" height="5" rx="2" fill="#F8FAFC" stroke="#0F172A" stroke-width="2.2"/>
      <circle cx="-2" cy="${(2 - Math.abs(Math.sin(sec * 4)) * 8).toFixed(1)}" r="3" fill="#FFFFFF"/>
      <circle cx="4" cy="${(5 - Math.abs(Math.cos(sec * 3.5)) * 7).toFixed(1)}" r="2.2" fill="#FFFFFF"/>
    `)
  }
  if (handProp === 'magnifier') {
    return wrap(`
      <line x1="-2" y1="4" x2="14" y2="-14" stroke="#78350F" stroke-width="6.5" stroke-linecap="round"/>
      <circle cx="24" cy="-26" r="16" fill="rgba(186,230,253,0.72)" stroke="#0F172A" stroke-width="4"/>
      <path d="M 16 -33 A 10 10 0 0 1 28 -34" fill="none" stroke="#FFFFFF" stroke-width="2.5" stroke-linecap="round"/>
    `)
  }
  if (handProp === 'book' || handProp === 'clipboard') {
    const isBook = handProp === 'book'
    return wrap(`
      <rect x="-18" y="-28" width="35" height="40" rx="5" fill="${isBook ? accent : '#E2E8F0'}" stroke="#0F172A" stroke-width="3"/>
      <rect x="-13" y="-23" width="25" height="30" rx="2" fill="#FFFFFF"/>
      ${!isBook ? '<rect x="-8" y="-32" width="16" height="7" rx="2" fill="#475569" stroke="#0F172A" stroke-width="2"/>' : ''}
      <line x1="-8" y1="-14" x2="7" y2="-14" stroke="#334155" stroke-width="2.6" stroke-linecap="round"/>
      <line x1="-8" y1="-6" x2="8" y2="-6" stroke="#334155" stroke-width="2.6" stroke-linecap="round"/>
      <line x1="-8" y1="2" x2="4" y2="2" stroke="${accent}" stroke-width="3" stroke-linecap="round"/>
    `)
  }
  if (handProp === 'mic') {
    return wrap(`
      <line x1="0" y1="2" x2="7" y2="-22" stroke="#334155" stroke-width="6.5" stroke-linecap="round"/>
      <circle cx="9" cy="-30" r="11" fill="#1E293B" stroke="#0F172A" stroke-width="3"/>
      <line x1="1" y1="-30" x2="17" y2="-30" stroke="${accent}" stroke-width="2.5"/>
    `)
  }
  if (handProp === 'phone' || handProp === 'tablet') {
    const w = handProp === 'tablet' ? 34 : 20
    const h = handProp === 'tablet' ? 42 : 32
    return wrap(`
      <rect x="${-w / 2}" y="${-h + 6}" width="${w}" height="${h}" rx="5" fill="#0F172A" stroke="#1E293B" stroke-width="2.8"/>
      <rect x="${-w / 2 + 3}" y="${-h + 10}" width="${w - 6}" height="${h - 9}" rx="2.5" fill="#0284C7"/>
      <line x1="${-w / 2 + 6}" y1="${-h + 17}" x2="${w / 2 - 6}" y2="${-h + 17}" stroke="#BAE6FD" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="${-w / 2 + 6}" y1="${-h + 24}" x2="${w / 2 - 9}" y2="${-h + 24}" stroke="${accent}" stroke-width="2.5" stroke-linecap="round"/>
    `)
  }
  if (handProp === 'stopwatch') {
    return wrap(`
      <rect x="-4" y="-36" width="8" height="5" rx="1.5" fill="#0F172A"/>
      <circle cx="0" cy="-17" r="15" fill="#FFFFFF" stroke="#0F172A" stroke-width="3.2"/>
      <line x1="0" y1="-17" x2="0" y2="-26" stroke="#0F172A" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="0" y1="-17" x2="7" y2="-14" stroke="#EF4444" stroke-width="2.5" stroke-linecap="round"/>
    `)
  }
  return ''
}

function getFacialDetailSvg(detail: string, hairColor: string): string {
  if (detail === 'freckles') {
    return `
      <ellipse cx="-28" cy="-42" rx="9" ry="4" fill="#FB7185" opacity="0.26"/>
      <ellipse cx="28" cy="-42" rx="9" ry="4" fill="#FB7185" opacity="0.26"/>
      <g fill="#C2410C" opacity="0.58">
        <circle cx="-29" cy="-43" r="1.7"/><circle cx="-23" cy="-40" r="1.7"/><circle cx="-33" cy="-39" r="1.5"/>
        <circle cx="29" cy="-43" r="1.7"/><circle cx="23" cy="-40" r="1.7"/><circle cx="33" cy="-39" r="1.5"/>
      </g>
    `
  }
  if (detail === 'beard') {
    return `<path d="M -36 -34 Q 0 -1 36 -34 Q 28 -11 0 -7 Q -28 -11 -36 -34 Z" fill="${hairColor}" opacity="0.86"/>`
  }
  if (detail === 'mustache') {
    return `<path d="M -18 -33 Q -9 -40 0 -35 Q 9 -40 18 -33 Q 9 -30 0 -33 Q -9 -30 -18 -33 Z" fill="${hairColor}"/>`
  }
  if (detail === 'none') return ''
  // Soft anime cheek blush + cute blush slash lines
  return `
    <ellipse cx="-29" cy="-42" rx="10" ry="4.8" fill="#FB7185" opacity="0.38"/>
    <ellipse cx="29" cy="-42" rx="10" ry="4.8" fill="#FB7185" opacity="0.38"/>
    <line x1="-32" y1="-40" x2="-28" y2="-44" stroke="#F43F5E" stroke-width="1.6" opacity="0.45" stroke-linecap="round"/>
    <line x1="-27" y1="-40" x2="-23" y2="-44" stroke="#F43F5E" stroke-width="1.6" opacity="0.45" stroke-linecap="round"/>
    <line x1="25" y1="-40" x2="29" y2="-44" stroke="#F43F5E" stroke-width="1.6" opacity="0.45" stroke-linecap="round"/>
    <line x1="30" y1="-40" x2="34" y2="-44" stroke="#F43F5E" stroke-width="1.6" opacity="0.45" stroke-linecap="round"/>
  `
}

function getHairBackSvg(style: string, uid: string, hairColor: string): string {
  const deep = shadeHex(hairColor, -32)
  if (style === 'long') {
    return `
      <path d="M -56 -72 C -70 -18 -68 46 -50 86 C -34 74 -24 68 0 72 C 24 68 34 74 50 86 C 68 46 70 -18 56 -72 Z" fill="url(#${uid}_hair)" stroke="#0F172A" stroke-width="3.8" stroke-linejoin="round"/>
      <path d="M -42 -20 Q 0 58 42 -20 L 36 68 Q 0 56 -36 68 Z" fill="${deep}" opacity="0.42"/>
    `
  }
  if (style === 'wavy_lob' || style === 'bob') {
    return `
      <path d="M -55 -68 C -64 -26 -60 8 -44 22 L 44 22 C 60 8 64 -26 55 -68 Z" fill="${deep}" stroke="#0F172A" stroke-width="3.6"/>
    `
  }
  if (style === 'twintails') {
    return `
      <path d="M -48 -88 C -88 -82 -96 -14 -74 44 C -58 32 -52 2 -44 -52 Z" fill="url(#${uid}_hair)" stroke="#0F172A" stroke-width="3.6" stroke-linejoin="round"/>
      <path d="M 48 -88 C 88 -82 96 -14 74 44 C 58 32 52 2 44 -52 Z" fill="url(#${uid}_hair)" stroke="#0F172A" stroke-width="3.6" stroke-linejoin="round"/>
    `
  }
  if (style === 'ponytail') {
    return `
      <path d="M 40 -94 C 88 -90 98 -24 76 24 C 60 8 54 -28 38 -64 Z" fill="url(#${uid}_hair)" stroke="#0F172A" stroke-width="3.8" stroke-linejoin="round"/>
    `
  }
  return ''
}

function getHairFrontSvg(style: string, uid: string, hairColor: string): string {
  if (style === 'none') return ''
  const spec = shadeHex(hairColor, 76)
  const angelRing = `<path d="M -32 -96 Q -4 -108 28 -96 Q 6 -101 -32 -96 Z" fill="${spec}" opacity="0.52"/>`

  if (style === 'long' || style === 'twintails') {
    return `
      <!-- Side hair framing cheeks -->
      <path d="M -52 -74 C -58 -36 -54 8 -40 34 C -36 10 -38 -28 -40 -62 Z" fill="url(#${uid}_hair)" stroke="#0F172A" stroke-width="3.4"/>
      <path d="M 52 -74 C 58 -36 54 8 40 34 C 36 10 38 -28 40 -62 Z" fill="url(#${uid}_hair)" stroke="#0F172A" stroke-width="3.4"/>
      <!-- Voluminous Crown & Layered Anime Bangs -->
      <path d="M -54 -68 C -58 -114 -28 -132 0 -132 C 28 -132 58 -114 54 -68 C 40 -82 32 -66 22 -64 C 14 -82 6 -66 -2 -63 C -12 -82 -20 -65 -30 -66 C -38 -80 -46 -74 -54 -68 Z" fill="url(#${uid}_hair)" stroke="#0F172A" stroke-width="3.6" stroke-linejoin="round"/>
      ${angelRing}
    `
  }
  if (style === 'bob' || style === 'wavy_lob') {
    return `
      <path d="M -53 -68 C -60 -28 -54 4 -38 14 C -37 -16 -39 -44 -41 -64 Z" fill="url(#${uid}_hair)" stroke="#0F172A" stroke-width="3.4"/>
      <path d="M 53 -68 C 60 -28 54 4 38 14 C 37 -16 39 -44 41 -64 Z" fill="url(#${uid}_hair)" stroke="#0F172A" stroke-width="3.4"/>
      <path d="M -54 -66 C -58 -114 -28 -130 0 -130 C 28 -130 58 -114 54 -66 C 36 -84 22 -66 10 -65 C 2 -82 -8 -66 -18 -65 C -30 -82 -42 -74 -54 -66 Z" fill="url(#${uid}_hair)" stroke="#0F172A" stroke-width="3.6" stroke-linejoin="round"/>
      ${angelRing}
    `
  }
  if (style === 'spiky') {
    return `
      <path d="M -52 -64 L -64 -96 L -42 -94 L -32 -130 L -10 -108 L 8 -136 L 24 -108 L 46 -126 L 44 -94 L 64 -92 L 50 -62 C 34 -80 20 -68 10 -66 C 0 -82 -12 -66 -24 -68 C -36 -80 -44 -70 -52 -64 Z" fill="url(#${uid}_hair)" stroke="#0F172A" stroke-width="3.6" stroke-linejoin="round"/>
      ${angelRing}
    `
  }
  if (style === 'parted_sensei') {
    return `
      <path d="M -50 -64 C -56 -110 -28 -128 2 -128 C 32 -128 56 -110 50 -64 C 42 -84 26 -90 12 -74 C 4 -92 -16 -86 -28 -68 C -38 -82 -45 -74 -50 -64 Z" fill="url(#${uid}_hair)" stroke="#0F172A" stroke-width="3.5" stroke-linejoin="round"/>
      ${angelRing}
    `
  }
  // short / ponytail sleek layered bangs
  return `
    <path d="M -51 -65 C -56 -112 -28 -129 0 -129 C 28 -129 56 -112 51 -65 C 38 -82 26 -68 14 -67 C 4 -84 -6 -68 -18 -67 C -30 -82 -42 -74 -51 -65 Z" fill="url(#${uid}_hair)" stroke="#0F172A" stroke-width="3.6" stroke-linejoin="round"/>
    ${angelRing}
  `
}

function getBrowsSvg(emotion: Emotion, hairColor: string, lift = 0): string {
  const stroke = shadeHex(hairColor, -20)
  const yBase = -75 - lift
  if (emotion === 'angry') {
    return `
      <path d="M -30 ${yBase - 3} L -10 ${yBase + 5}" stroke="${stroke}" stroke-width="3.6" stroke-linecap="round"/>
      <path d="M 30 ${yBase - 3} L 10 ${yBase + 5}" stroke="${stroke}" stroke-width="3.6" stroke-linecap="round"/>
    `
  }
  if (emotion === 'worried') {
    return `
      <path d="M -30 ${yBase + 4} Q -20 ${yBase + 1} -10 ${yBase - 3}" fill="none" stroke="${stroke}" stroke-width="3.4" stroke-linecap="round"/>
      <path d="M 30 ${yBase + 4} Q 20 ${yBase + 1} 10 ${yBase - 3}" fill="none" stroke="${stroke}" stroke-width="3.4" stroke-linecap="round"/>
    `
  }
  if (emotion === 'surprised') {
    return `
      <path d="M -29 ${yBase - 4} Q -19 ${yBase - 11} -9 ${yBase - 4}" fill="none" stroke="${stroke}" stroke-width="3.4" stroke-linecap="round"/>
      <path d="M 9 ${yBase - 4} Q 19 ${yBase - 11} 29 ${yBase - 4}" fill="none" stroke="${stroke}" stroke-width="3.4" stroke-linecap="round"/>
    `
  }
  if (emotion === 'serious' || emotion === 'thinking') {
    return `
      <line x1="-29" y1="${yBase}" x2="-9" y2="${yBase + 2}" stroke="${stroke}" stroke-width="3.4" stroke-linecap="round"/>
      <path d="M 9 ${yBase} Q 19 ${yBase - 4} 29 ${yBase}" fill="none" stroke="${stroke}" stroke-width="3.4" stroke-linecap="round"/>
    `
  }
  return `
    <path d="M -29 ${yBase + 1} Q -19 ${yBase - 4} -9 ${yBase + 1}" fill="none" stroke="${stroke}" stroke-width="3.2" stroke-linecap="round"/>
    <path d="M 9 ${yBase + 1} Q 19 ${yBase - 4} 29 ${yBase + 1}" fill="none" stroke="${stroke}" stroke-width="3.2" stroke-linecap="round"/>
  `
}

function getProEyesSvg(
  uid: string,
  emotion: Emotion,
  blink: boolean,
  eyeColor: string,
  hairColor: string,
  style: 'anime' | 'round' = 'anime',
  browLift = 0,
): string {
  const brows = getBrowsSvg(emotion, hairColor, browLift)
  if (blink) {
    return `
      ${brows}
      <path d="M -28 -55 Q -18 -49 -8 -55" fill="none" stroke="#0F172A" stroke-width="4.2" stroke-linecap="round"/>
      <line x1="-29" y1="-55" x2="-32" y2="-58" stroke="#0F172A" stroke-width="2.6" stroke-linecap="round"/>
      <path d="M 8 -55 Q 18 -49 28 -55" fill="none" stroke="#0F172A" stroke-width="4.2" stroke-linecap="round"/>
      <line x1="29" y1="-55" x2="32" y2="-58" stroke="#0F172A" stroke-width="2.6" stroke-linecap="round"/>
    `
  }
  if (emotion === 'happy') {
    return `
      ${brows}
      <path d="M -28 -53 Q -18 -66 -8 -53" fill="none" stroke="#0F172A" stroke-width="4.6" stroke-linecap="round"/>
      <path d="M 8 -53 Q 18 -66 28 -53" fill="none" stroke="#0F172A" stroke-width="4.6" stroke-linecap="round"/>
    `
  }
  if (style === 'round') {
    return `
      ${brows}
      <ellipse cx="-18" cy="-55" rx="7" ry="8.5" fill="#0F172A"/>
      <ellipse cx="-18" cy="-54" rx="5" ry="6" fill="${eyeColor}"/>
      <circle cx="-20" cy="-58" r="2.4" fill="#FFFFFF"/>
      <ellipse cx="18" cy="-55" rx="7" ry="8.5" fill="#0F172A"/>
      <ellipse cx="18" cy="-54" rx="5" ry="6" fill="${eyeColor}"/>
      <circle cx="16" cy="-58" r="2.4" fill="#FFFFFF"/>
    `
  }

  const eyeScaleY = emotion === 'surprised' ? 1.12 : 1.0
  const renderSingleAnimeEye = (cx: number, isLeft: boolean) => {
    const wing = isLeft ? -3 : 3
    return `
      <g transform="translate(${cx}, -55) scale(1, ${eyeScaleY.toFixed(2)})">
        <!-- Double eyelid crease -->
        <path d="M -9 -13 Q 0 -16 9 -13" fill="none" stroke="#64748B" stroke-width="1.5" stroke-linecap="round" opacity="0.65"/>
        <!-- White Sclera -->
        <ellipse cx="0" cy="0" rx="10.5" ry="11.2" fill="#FFFFFF"/>
        <path d="M -10 -4 Q 0 -9 10 -4 L 10 -11 L -10 -11 Z" fill="#CBD5E1" opacity="0.45"/>
        <!-- Layered Jewel Iris -->
        <ellipse cx="0" cy="0.8" rx="7.6" ry="9.4" fill="url(#${uid}_iris)"/>
        <!-- Pupil -->
        <ellipse cx="0" cy="0.5" rx="3.8" ry="4.8" fill="#090D1A"/>
        <!-- Lower luminous rim -->
        <path d="M -4.5 5.5 Q 0 8.5 4.5 5.5" fill="none" stroke="#FFFFFF" stroke-width="1.8" opacity="0.65" stroke-linecap="round"/>
        <!-- Dual Specular Highlights -->
        <circle cx="-3.4" cy="-3.6" r="3.1" fill="#FFFFFF"/>
        <circle cx="3.2" cy="3.8" r="1.6" fill="#FFFFFF"/>
        <!-- Crisp Curved Upper Eyelash Arch -->
        <path d="M ${-11 + (isLeft ? -1 : 0)} -2 Q 0 -13.5 ${11 + (isLeft ? 0 : 1)} -2" fill="none" stroke="#0F172A" stroke-width="4.2" stroke-linecap="round"/>
        <line x1="${isLeft ? -10.5 : 10.5}" y1="-3" x2="${isLeft ? -10.5 + wing : 10.5 + wing}" y2="-6" stroke="#0F172A" stroke-width="2.8" stroke-linecap="round"/>
        <!-- Subtle lower lash -->
        <path d="M -5 10.5 Q 0 11.8 5 10.5" fill="none" stroke="#334155" stroke-width="1.6" stroke-linecap="round"/>
      </g>
    `
  }

  return `${brows}${renderSingleAnimeEye(-19, true)}${renderSingleAnimeEye(19, false)}`
}

function getExpressiveMouthSvg(emotion: Emotion, openR: number, isMascot = false): string {
  if (openR < 0.08) {
    if (isMascot) {
      return `<path d="M -10 -28 Q -5 -22 0 -27 Q 5 -22 10 -28" fill="none" stroke="#0F172A" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`
    }
    if (emotion === 'worried') {
      return `<path d="M -8 -23 Q 0 -28 8 -23" fill="none" stroke="#1E293B" stroke-width="3" stroke-linecap="round"/>`
    }
    if (emotion === 'angry' || emotion === 'serious') {
      return `<line x1="-8" y1="-25" x2="8" y2="-24" stroke="#1E293B" stroke-width="3" stroke-linecap="round"/>`
    }
    if (emotion === 'surprised') {
      return `<ellipse cx="0" cy="-25" rx="5" ry="6" fill="#4C0519" stroke="#0F172A" stroke-width="2.5"/>`
    }
    // Refined warm anime smile
    return `<path d="M -8.5 -26 Q 0 -20 8.5 -26" fill="none" stroke="#1E293B" stroke-width="3" stroke-linecap="round"/>`
  }

  const w = 6.5 + openR * 6.5
  const h = 5 + openR * 12.5
  const topY = isMascot ? -29 : -28
  const botY = topY + h
  const tongueTop = botY - h * 0.46
  return `
    <g>
      <path d="M ${(-w).toFixed(1)} ${topY} Q 0 ${(topY - 1.5).toFixed(1)} ${w.toFixed(1)} ${topY} C ${(w * 0.95).toFixed(1)} ${botY.toFixed(1)} ${(-w * 0.95).toFixed(1)} ${botY.toFixed(1)} ${(-w).toFixed(1)} ${topY} Z" fill="#4C0519" stroke="#0F172A" stroke-width="2.6" stroke-linejoin="round"/>
      <path d="M ${(-w * 0.66).toFixed(1)} ${(botY - 1.4).toFixed(1)} Q 0 ${tongueTop.toFixed(1)} ${(w * 0.66).toFixed(1)} ${(botY - 1.4).toFixed(1)} Q 0 ${(botY + 0.5).toFixed(1)} ${(-w * 0.66).toFixed(1)} ${(botY - 1.4).toFixed(1)} Z" fill="#FB7185"/>
      <line x1="${(-w * 0.68).toFixed(1)}" y1="${(topY + 1.2).toFixed(1)}" x2="${(w * 0.68).toFixed(1)}" y2="${(topY + 1.2).toFixed(1)}" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round"/>
    </g>
  `
}

function getAccessorySvg(acc: string, accent: string, hairColor: string): string {
  const parts: string[] = []
  if (acc === 'glasses') {
    parts.push(
      '<rect x="-32" y="-66" width="25" height="20" rx="8" fill="rgba(255,255,255,0.18)" stroke="#0F172A" stroke-width="3"/>',
      '<rect x="7" y="-66" width="25" height="20" rx="8" fill="rgba(255,255,255,0.18)" stroke="#0F172A" stroke-width="3"/>',
      '<path d="M -7 -57 Q 0 -60 7 -57" fill="none" stroke="#0F172A" stroke-width="2.8"/>',
      '<line x1="-27" y1="-62" x2="-21" y2="-64" stroke="#FFFFFF" stroke-width="2" opacity="0.7" stroke-linecap="round"/>',
      '<line x1="12" y1="-62" x2="18" y2="-64" stroke="#FFFFFF" stroke-width="2" opacity="0.7" stroke-linecap="round"/>',
    )
  }
  if (acc === 'headphones') {
    parts.push(
      `<path d="M -55 -62 A 55 58 0 0 1 55 -62" fill="none" stroke="#0F172A" stroke-width="8"/>`,
      `<path d="M -52 -65 A 52 55 0 0 1 52 -65" fill="none" stroke="${accent}" stroke-width="2.5"/>`,
      `<rect x="-64" y="-74" width="15" height="34" rx="7.5" fill="#1E293B" stroke="#0F172A" stroke-width="3"/>`,
      `<circle cx="-56.5" cy="-57" r="4" fill="${accent}"/>`,
      `<rect x="49" y="-74" width="15" height="34" rx="7.5" fill="#1E293B" stroke="#0F172A" stroke-width="3"/>`,
      `<circle cx="56.5" cy="-57" r="4" fill="${accent}"/>`,
    )
  }
  if (acc === 'tie') {
    parts.push(`<polygon points="0,4 -8,54 0,70 8,54" fill="${accent}" stroke="#0F172A" stroke-width="2.6"/>`)
  }
  if (acc === 'bowtie') {
    parts.push(
      `<polygon points="-18,-1 0,9 -18,19" fill="${accent}" stroke="#0F172A" stroke-width="2.4" stroke-linejoin="round"/>`,
      `<polygon points="18,-1 0,9 18,19" fill="${accent}" stroke="#0F172A" stroke-width="2.4" stroke-linejoin="round"/>`,
      `<circle cx="0" cy="9" r="5.5" fill="${shadeHex(accent, 22)}" stroke="#0F172A" stroke-width="2.4"/>`,
    )
  }
  if (acc === 'ribbon') {
    parts.push(
      `<polygon points="28,-112 52,-125 46,-98" fill="${accent}" stroke="#0F172A" stroke-width="2.4" stroke-linejoin="round"/>`,
      `<polygon points="28,-112 6,-126 12,-100" fill="${accent}" stroke="#0F172A" stroke-width="2.4" stroke-linejoin="round"/>`,
      `<circle cx="28" cy="-112" r="5.5" fill="#FFFFFF" stroke="#0F172A" stroke-width="2.2"/>`,
    )
  }
  if (acc === 'hat') {
    parts.push(
      `<ellipse cx="0" cy="-121" rx="54" ry="9" fill="#1E293B" stroke="#0F172A" stroke-width="3"/>`,
      `<path d="M -34 -122 L -27 -154 L 27 -154 L 34 -122 Z" fill="${hairColor}" stroke="#0F172A" stroke-width="3"/>`,
      `<rect x="-31" y="-131" width="62" height="7" fill="${accent}"/>`,
    )
  }
  return parts.join('')
}

function renderArticulatedHandSvg(hx: number, hy: number, skinColor: string, openPalm = false): string {
  if (openPalm) {
    return `
      <g transform="translate(${hx.toFixed(1)}, ${hy.toFixed(1)})">
        <ellipse cx="0" cy="0" rx="10" ry="9" fill="${skinColor}" stroke="#0F172A" stroke-width="2.8"/>
        <ellipse cx="-7" cy="-5" rx="3.8" ry="5.5" transform="rotate(-24 -7 -5)" fill="${skinColor}" stroke="#0F172A" stroke-width="2.4"/>
      </g>
    `
  }
  return `<circle cx="${hx.toFixed(1)}" cy="${hy.toFixed(1)}" r="9.5" fill="${skinColor}" stroke="#0F172A" stroke-width="2.8"/>`
}

function renderAuraBadgeHtml(aura: CharacterAura, frame: number, fps: number, accent: string): string {
  if (!aura || aura === 'none') return ''
  const bob = Math.sin((frame / Math.max(1, fps)) * 5) * 6
  const pop = easeOutBack(Math.min(1, frame / 10))
  const wrapStyle = `position:absolute; top:-26px; right:-18px; z-index:8; pointer-events:none; transform:translateY(${bob.toFixed(1)}px) scale(${pop.toFixed(2)});`
  if (aura === 'sweat') {
    return `<div style="${wrapStyle}"><svg width="42" height="52" viewBox="0 0 42 52"><path d="M21 4 C21 4 36 24 36 34 A15 15 0 0 1 6 34 C6 24 21 4 21 4 Z" fill="#38BDF8" stroke="#0F172A" stroke-width="3"/><ellipse cx="16" cy="30" rx="3" ry="6" fill="#FFFFFF" opacity="0.7"/></svg></div>`
  }
  if (aura === 'bulb') {
    return `<div style="${wrapStyle}"><svg width="48" height="52" viewBox="0 0 48 52"><circle cx="24" cy="22" r="14" fill="${accent}" stroke="#0F172A" stroke-width="3"/><rect x="18" y="36" width="12" height="8" rx="3" fill="#94A3B8" stroke="#0F172A" stroke-width="2.5"/><line x1="24" y1="2" x2="24" y2="6" stroke="${accent}" stroke-width="3"/><line x1="6" y1="22" x2="2" y2="22" stroke="${accent}" stroke-width="3"/><line x1="42" y1="22" x2="46" y2="22" stroke="${accent}" stroke-width="3"/></svg></div>`
  }
  if (aura === 'anger') {
    return `<div style="${wrapStyle}"><svg width="46" height="46" viewBox="0 0 46 46"><path d="M14 6 L19 16 L9 18 M32 6 L27 16 L37 18 M14 40 L19 30 L9 28 M32 40 L27 30 L37 28" fill="none" stroke="#EF4444" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/></svg></div>`
  }
  if (aura === 'sparkle') {
    return `<div style="${wrapStyle}"><svg width="48" height="48" viewBox="0 0 48 48"><path d="M24 4 L28 19 L43 24 L28 29 L24 44 L20 29 L5 24 L20 19 Z" fill="${accent}" stroke="#0F172A" stroke-width="2.5"/></svg></div>`
  }
  if (aura === 'heart') {
    return `<div style="${wrapStyle}"><svg width="46" height="44" viewBox="0 0 46 44"><path d="M23 39 C23 39 5 27 5 15 A9 9 0 0 1 23 11 A9 9 0 0 1 41 15 C41 27 23 39 23 39 Z" fill="#FB7185" stroke="#0F172A" stroke-width="3"/></svg></div>`
  }
  return `<div style="${wrapStyle}"><svg width="44" height="50" viewBox="0 0 44 50"><circle cx="22" cy="25" r="19" fill="#0F172A" stroke="${accent}" stroke-width="3"/><text x="22" y="34" text-anchor="middle" fill="${accent}" font-size="28" font-weight="900">?</text></svg></div>`
}

export function renderAvatarHtml(
  ch: Character,
  assetUrls: Record<string, string>,
  frame: number,
  fps: number,
  isSpeaking: boolean,
  dimmed: boolean,
  mouthAmp: number,
  accent: string,
  durationFrames = 150,
): string {
  const cfg = (ch.avatar_config ?? {}) as AvatarRenderConfig
  const effectiveRig = ch.rig_id === 'custom_avatar'
    ? (cfg.archetype || (ch.sprite_asset_id ? 'tachie_v1' : 'vtuber_anime'))
    : ch.rig_id

  const sec = frame / Math.max(1, fps)
  const breathe = Math.sin(sec * Math.PI * 1.4) * 4.2
  const bounce = isSpeaking ? Math.min(12, mouthAmp * 14) : 0
  const flip = ch.facing === 'left' ? -1 : 1
  const motion: Motion = ch.motion ?? 'idle'

  const enterType: CharacterEntrance = ch.enter_motion ?? 'none'
  const exitType: CharacterExit = ch.exit_motion ?? 'none'
  let enterTx = 0
  let enterTy = 0
  let enterScale = 1
  let opacity = 1

  if (enterType !== 'none') {
    const ep = Math.min(1, frame / 14)
    const back = easeOutBack(ep)
    const cubic = easeOutCubic(ep)
    if (enterType === 'slide_left') {
      enterTx = (1 - cubic) * -280
      opacity = cubic
    } else if (enterType === 'slide_right') {
      enterTx = (1 - cubic) * 280
      opacity = cubic
    } else if (enterType === 'pop_bounce') {
      enterScale = Math.max(0.15, back)
      opacity = Math.min(1, ep * 1.6)
    } else if (enterType === 'drop_in') {
      enterTy = (1 - back) * -250
      opacity = Math.min(1, ep * 1.5)
    } else if (enterType === 'zoom_in') {
      enterScale = 0.55 + 0.45 * cubic
      opacity = cubic
    } else if (enterType === 'fade_rise') {
      enterTy = (1 - cubic) * 76
      opacity = cubic
    } else if (enterType === 'walk_in') {
      enterTx = (1 - cubic) * -240 * flip
      enterTy = -Math.abs(Math.sin(ep * Math.PI * 3)) * 14
      opacity = Math.min(1, ep * 1.8)
    }
  }

  const remFrames = Math.max(0, durationFrames - 1 - frame)
  if (exitType !== 'none' && durationFrames > 24 && remFrames < 10) {
    const xp = (10 - remFrames) / 10
    if (exitType === 'fade_out') {
      opacity *= Math.max(0, 1 - xp)
    } else if (exitType === 'slide_left') {
      enterTx -= xp * 280
      opacity *= Math.max(0, 1 - xp)
    } else if (exitType === 'slide_right') {
      enterTx += xp * 280
      opacity *= Math.max(0, 1 - xp)
    } else if (exitType === 'pop_out') {
      enterScale *= Math.max(0.2, 1 - xp * 0.75)
      opacity *= Math.max(0, 1 - xp)
    }
  }

  let motionTx = 0
  let motionTy = 0
  let motionRot = isSpeaking ? Math.sin(sec * 5.2) * (1.1 + mouthAmp * 2.2) : 0
  let motionScale = 1
  let armExtra = 0
  const walkStride = motion === 'walk' || enterType === 'walk_in' ? Math.sin(sec * 8.5) * 14 : 0
  if (motion === 'walk') {
    const prog = frame / Math.max(1, durationFrames - 1)
    motionTx += prog * (ch.travel || 0) * 420
    motionTy += -Math.abs(Math.sin(sec * 8.5)) * 10
  } else if (motion === 'nod') {
    motionTy += Math.abs(Math.sin(sec * 5.5)) * 9
    motionRot += Math.sin(sec * 5.5) * 3.2
  } else if (motion === 'shake_head') {
    motionTx += Math.sin(sec * 12) * 8
    motionRot += Math.sin(sec * 12) * 3.8
  } else if (motion === 'jump_cheer') {
    motionTy += -Math.abs(Math.sin(sec * 6.5)) * 24
    armExtra = -38
  } else if (motion === 'point_board' || motion === 'point') {
    motionRot += -2.8 * flip
    armExtra = -32
  } else if (motion === 'think_pose' || motion === 'think') {
    motionRot += 5 * flip
    motionTy += Math.sin(sec * 2.1) * 3
  } else if (motion === 'shock_recoil' || motion === 'surprise') {
    const shock = frame < 14 ? Math.sin(frame * 0.85) * (1 - frame / 14) : 0
    motionTx += -18 * flip * Math.abs(shock)
    motionScale = 1 + Math.abs(shock) * 0.1
  } else if (motion === 'bow_jp') {
    const bowCurve = Math.sin(Math.min(1, frame / Math.max(1, fps * 0.9)) * Math.PI)
    motionRot += 15 * flip * bowCurve
    motionTy += 12 * bowCurve
  } else if (motion === 'angry_stomp') {
    motionTy += -Math.abs(Math.sin(sec * 9)) * 10
    motionTx += Math.sin(sec * 24) * 3
    armExtra = -18
  } else if (motion === 'wave') {
    armExtra = Math.sin(sec * 9) * 28 - 22
  }

  const filter = dimmed
    ? 'brightness(0.74) saturate(0.84)'
    : 'drop-shadow(0 0 10px rgba(255,255,255,0.28)) drop-shadow(0 16px 28px rgba(0,0,0,0.44))'
  const baseScale = ch.scale || 1
  const totalTx = enterTx + motionTx
  const totalTy = breathe - bounce + enterTy + motionTy
  const totalScaleX = baseScale * enterScale * motionScale * flip
  const totalScaleY = baseScale * enterScale * motionScale
  const totalRot = motionRot * flip
  const outerStyle = [
    'position:relative',
    `transform: translate(${totalTx.toFixed(1)}px, ${totalTy.toFixed(1)}px) rotate(${totalRot.toFixed(2)}deg) scale(${totalScaleX.toFixed(3)}, ${totalScaleY.toFixed(3)})`,
    'transform-origin: bottom center',
    `opacity: ${opacity.toFixed(3)}`,
    `filter: ${filter}`,
    'display:flex',
    'flex-direction:column',
    'align-items:center',
  ].join('; ')

  const blinkCycle = Math.max(12, Math.round(3.2 * fps))
  const blink = (frame % blinkCycle) >= blinkCycle - 3
  const openR = isSpeaking ? Math.max(0.14, mouthAmp) : 0
  const emotion: Emotion = ch.emotion ?? 'neutral'
  const armWave = Math.sin(sec * 5) * (isSpeaking ? 15 : 3.5) - armExtra
  const auraHtml = renderAuraBadgeHtml(ch.aura ?? 'none', frame, fps, accent)
  const browLift = isSpeaking ? mouthAmp * 2.5 : 0

  const hairStyle = cfg.hair_style ?? (ch.accessory === 'hair' ? 'bob' : 'short')
  const hairColor = cfg.hair_color ?? '#1E3A8A'
  const skinColor = cfg.skin_color ?? '#FFE4D1'
  const outfitStyle = cfg.outfit_style ?? 'blazer'
  const outfitColor = cfg.outfit_color ?? '#2563EB'
  const charAccent = cfg.accent_color ?? accent
  const eyeColor = cfg.eye_color ?? '#2563EB'
  // Default to rich layered anime eyes unless explicitly set to 'round'
  const eyeStyle: 'anime' | 'round' = cfg.eye_style === 'round' ? 'round' : 'anime'
  const facialDetail = cfg.facial_detail ?? (effectiveRig === 'sensei_scholar' || effectiveRig === 'business_flat' ? 'none' : 'blush')
  const accessory = cfg.accessory ?? (ch.accessory !== 'none' && ch.accessory !== 'hair' ? ch.accessory : 'none')
  const handProp = cfg.hand_prop ?? 'none'
  const species = cfg.species ?? 'cat'

  const uid = `av_${hashId(`${ch.id}_${hairColor}_${outfitColor}_${eyeColor}_${charAccent}`)}`
  const defsSvg = buildAvatarDefs(uid, skinColor, hairColor, outfitColor, eyeColor, charAccent)
  const skinShadow = shadeHex(skinColor, -24)
  const sleeveLight = shadeHex(outfitColor, 14)

  // 0. AI CUSTOM MULTI-PART SVG RIG
  const svgParts = (cfg.custom_svg_parts ?? {}) as Record<string, string>
  if ((effectiveRig === 'ai_svg_rig' || svgParts.body) && svgParts.head) {
    const eyesLayer = blink ? (svgParts.eyes_blink || '') : (svgParts.eyes_open || '')
    const mouthLayer = isSpeaking && mouthAmp > 0.22 ? (svgParts.mouth_open || '') : (svgParts.mouth_closed || '')
    const rightArmAngle = (isSpeaking || armExtra !== 0) ? -Math.max(4, Math.min(28, armWave * 0.6)) : 0
    return `
      <div style="${outerStyle}">
        ${auraHtml}
        <svg width="280" height="390" viewBox="-130 -150 260 360" style="overflow:visible;">
          <ellipse cx="0" cy="196" rx="70" ry="14" fill="rgba(0,0,0,0.22)"/>
          <g>${svgParts.back || ''}</g>
          <g transform="translate(0, ${(walkStride * 0.15).toFixed(1)})">${svgParts.arm_left || ''}</g>
          <g>${svgParts.body || ''}</g>
          <g transform="rotate(${rightArmAngle.toFixed(1)} 42 18)">${svgParts.arm_right || ''}${svgParts.prop || ''}</g>
          <g transform="translate(0, ${(breathe * 0.25).toFixed(1)})">
            ${svgParts.head || ''}
            ${eyesLayer}
            ${mouthLayer}
          </g>
        </svg>
      </div>
    `
  }

  // 1. LIVING 2.5D TACHIE PNG SPRITE (Multi-Expression Support)
  const exprMap = ch.expression_sprites ?? cfg.expression_sprites ?? {}
  const exprUrl = exprMap[emotion] ? assetUrls[exprMap[emotion]] : undefined
  const baseUrl = exprUrl || (ch.sprite_asset_id ? assetUrls[ch.sprite_asset_id] : undefined)
  if (effectiveRig === 'tachie_v1' && baseUrl) {
    const blinkUrl = ch.blink_asset_id ? assetUrls[ch.blink_asset_id] : undefined
    const mouthUrl = ch.mouth_open_asset_id ? assetUrls[ch.mouth_open_asset_id] : undefined
    let chosenUrl = baseUrl
    if (blink && blinkUrl) chosenUrl = blinkUrl
    else if (isSpeaking && mouthAmp > 0.25 && mouthUrl) chosenUrl = mouthUrl
    return `
      <div style="${outerStyle}">
        ${auraHtml}
        <img src="${escapeHtml(chosenUrl)}" style="max-height:560px; max-width:460px; object-fit:contain;" />
      </div>
    `
  }

  // 2. VTUBER ANIME 2.5D / SENSEI SCHOLAR / UPGRADED ANIME CHIBI (Cel-Shaded Studio Presenter)
  if (effectiveRig === 'vtuber_anime' || effectiveRig === 'sensei_scholar' || effectiveRig === 'anime_chibi') {
    const isScholar = effectiveRig === 'sensei_scholar'
    const isChibi = effectiveRig === 'anime_chibi'
    const rHandX = isScholar ? 74 : 70
    const rHandY = (isSpeaking || armExtra !== 0) ? 4 - armWave * 0.9 : 84
    const lHandY = 86 - armWave * 0.2
    const sleeveColor = (outfitStyle === 'lab_coat' || outfitStyle === 'labcoat') ? '#F8FAFC' : sleeveLight
    const pantsColor = outfitStyle === 'seifuku' ? '#1E293B' : '#0F172A'

    const facePath = isScholar
      ? 'M -46 -70 C -47 -104 -27 -118 0 -118 C 27 -118 47 -104 46 -70 C 45 -34 27 -11 0 -5 C -27 -11 -45 -34 -46 -70 Z'
      : 'M -49 -67 C -51 -100 -29 -115 0 -115 C 29 -115 51 -100 49 -67 C 48 -33 30 -12 0 -7 C -30 -12 -48 -33 -49 -67 Z'

    return `
      <div style="${outerStyle}">
        ${auraHtml}
        <svg width="${isChibi ? 292 : 308}" height="${isChibi ? 404 : 426}" viewBox="-135 -158 270 368" style="overflow:visible;">
          ${defsSvg}
          <ellipse cx="0" cy="198" rx="72" ry="13" fill="rgba(0,0,0,0.24)"/>
          ${getHairBackSvg(hairStyle, uid, hairColor)}

          <!-- Tailored Legs & Studio Footwear -->
          <g transform="translate(${(walkStride * 0.45).toFixed(1)}, 0)">
            <rect x="-25" y="114" width="18" height="68" rx="8" fill="${pantsColor}" stroke="#0F172A" stroke-width="3.4"/>
            <path d="M -29 178 Q -16 174 -5 180 L -4 194 L -31 194 Z" fill="#1E293B" stroke="#0F172A" stroke-width="3"/>
            <line x1="-30" y1="192" x2="-5" y2="192" stroke="#F8FAFC" stroke-width="2.5"/>
          </g>
          <g transform="translate(${(-walkStride * 0.45).toFixed(1)}, 0)">
            <rect x="7" y="114" width="18" height="68" rx="8" fill="${pantsColor}" stroke="#0F172A" stroke-width="3.4"/>
            <path d="M 5 180 Q 16 174 29 178 L 31 194 L 4 194 Z" fill="#1E293B" stroke="#0F172A" stroke-width="3"/>
            <line x1="5" y1="192" x2="30" y2="192" stroke="#F8FAFC" stroke-width="2.5"/>
          </g>

          <!-- Left Articulated Sleeve & Hand -->
          <path d="M -42 10 Q -68 46 -60 ${lHandY.toFixed(1)}" fill="none" stroke="#0F172A" stroke-width="22" stroke-linecap="round"/>
          <path d="M -42 10 Q -68 46 -60 ${lHandY.toFixed(1)}" fill="none" stroke="${sleeveColor}" stroke-width="15.5" stroke-linecap="round"/>
          ${renderArticulatedHandSvg(-60, lHandY + 4, skinColor, false)}

          <!-- Cel-Shaded Torso & Outfit -->
          <path d="M -44 0 C -50 38 -48 88 -42 120 L 42 120 C 48 88 50 38 44 0 Q 22 -7 0 -7 Q -22 -7 -44 0 Z" fill="url(#${uid}_outfit)" stroke="#0F172A" stroke-width="3.8" stroke-linejoin="round"/>
          ${outfitStyle === 'seifuku' ? `<path d="M -44 102 L 44 102 L 50 126 L -50 126 Z" fill="${outfitColor}" stroke="#0F172A" stroke-width="3.2"/>` : ''}
          ${getOutfitOverlaySvg(outfitStyle, outfitColor, charAccent)}
          ${getAccessorySvg(accessory === 'tie' || accessory === 'bowtie' ? accessory : 'none', charAccent, hairColor)}

          <!-- Right Expressive Gesturing Arm, Hand & Prop -->
          <path d="M 42 10 Q 76 ${(isSpeaking || armExtra !== 0 ? 28 - armWave * 0.5 : 54).toFixed(1)} ${rHandX} ${rHandY.toFixed(1)}" fill="none" stroke="#0F172A" stroke-width="22" stroke-linecap="round"/>
          <path d="M 42 10 Q 76 ${(isSpeaking || armExtra !== 0 ? 28 - armWave * 0.5 : 54).toFixed(1)} ${rHandX} ${rHandY.toFixed(1)}" fill="none" stroke="${sleeveColor}" stroke-width="15.5" stroke-linecap="round"/>
          ${renderArticulatedHandSvg(rHandX, rHandY, skinColor, true)}
          ${getHandPropSvg(handProp, rHandX + 4, rHandY - 5, charAccent, sec)}

          <!-- Sculpted Neck & Chin Cast Shadow -->
          <path d="M -12 -14 L -14 6 Q 0 13 14 6 L 12 -14 Z" fill="url(#${uid}_skin)" stroke="#0F172A" stroke-width="3"/>
          <path d="M -12 -10 Q 0 3 12 -10 L 12 -4 Q 0 7 -12 -4 Z" fill="${skinShadow}" opacity="0.85"/>

          <!-- Head Group with subtle breathing bob -->
          <g transform="translate(0, ${(breathe * 0.18).toFixed(1)})">
            <!-- Ears -->
            <ellipse cx="-49" cy="-54" rx="7.5" ry="11" fill="url(#${uid}_skin)" stroke="#0F172A" stroke-width="3.2"/>
            <path d="M -50 -58 Q -46 -54 -49 -50" fill="none" stroke="${skinShadow}" stroke-width="2" stroke-linecap="round"/>
            <ellipse cx="49" cy="-54" rx="7.5" ry="11" fill="url(#${uid}_skin)" stroke="#0F172A" stroke-width="3.2"/>
            <path d="M 50 -58 Q 46 -54 49 -50" fill="none" stroke="${skinShadow}" stroke-width="2" stroke-linecap="round"/>

            <!-- Sculpted Anime Face Contour -->
            <path d="${facePath}" fill="url(#${uid}_skin)" stroke="#0F172A" stroke-width="3.8" stroke-linejoin="round"/>
            <!-- Soft hair cast shadow across upper forehead -->
            <path d="M -45 -76 Q 0 -64 45 -76 Q 42 -98 0 -106 Q -42 -98 -45 -76 Z" fill="${skinShadow}" opacity="0.28"/>

            ${getFacialDetailSvg(facialDetail, hairColor)}
            <!-- Delicate anime nose highlight & shadow -->
            <path d="M -1 -45 L -2.5 -39.5 L 1 -38.5" fill="none" stroke="${skinShadow}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>

            ${getProEyesSvg(uid, emotion, blink, eyeColor, hairColor, eyeStyle, browLift)}
            ${getExpressiveMouthSvg(emotion, openR, false)}
            ${getHairFrontSvg(hairStyle, uid, hairColor)}
            ${getAccessorySvg(accessory === 'tie' || accessory === 'bowtie' ? 'none' : accessory, charAccent, hairColor)}
          </g>
        </svg>
      </div>
    `
  }

  // 3. KAWAII MASCOT PRO (Cat / Shiba / Owl / Bear — Animated Tail, Fluffy Cheeks, ω Mouth & Props)
  if (effectiveRig === 'mascot_cat') {
    const earColor = cfg.hair_color ?? '#F59E0B'
    const furColor = cfg.skin_color ?? '#FFFBEB'
    const furShadow = shadeHex(furColor, -18)
    const tailWag = Math.sin(sec * 4.2) * 14
    const rPawY = ((isSpeaking || armExtra !== 0) ? 24 : 68) - armWave * 0.85

    const ears = species === 'bear'
      ? `
        <circle cx="-40" cy="-104" r="20" fill="${earColor}" stroke="#0F172A" stroke-width="4"/>
        <circle cx="-40" cy="-104" r="10" fill="#FDE68A"/>
        <circle cx="40" cy="-104" r="20" fill="${earColor}" stroke="#0F172A" stroke-width="4"/>
        <circle cx="40" cy="-104" r="10" fill="#FDE68A"/>
      `
      : species === 'owl'
        ? `
          <polygon points="-46,-88 -66,-132 -16,-106" fill="${earColor}" stroke="#0F172A" stroke-width="3.8" stroke-linejoin="round"/>
          <polygon points="46,-88 66,-132 16,-106" fill="${earColor}" stroke="#0F172A" stroke-width="3.8" stroke-linejoin="round"/>
        `
        : `
          <polygon points="-48,-76 -58,-134 -12,-104" fill="${earColor}" stroke="#0F172A" stroke-width="4" stroke-linejoin="round"/>
          <polygon points="48,-76 58,-134 12,-104" fill="${earColor}" stroke="#0F172A" stroke-width="4" stroke-linejoin="round"/>
          <polygon points="-43,-85 -50,-119 -21,-101" fill="#FDA4AF"/>
          <polygon points="43,-85 50,-119 21,-101" fill="#FDA4AF"/>
        `

    return `
      <div style="${outerStyle}">
        ${auraHtml}
        <svg width="292" height="404" viewBox="-135 -152 270 362" style="overflow:visible;">
          ${defsSvg}
          <ellipse cx="0" cy="194" rx="70" ry="13" fill="rgba(0,0,0,0.22)"/>

          <!-- Wagging Mascot Tail -->
          ${species !== 'owl' ? `
            <g transform="rotate(${tailWag.toFixed(1)} -34 106)">
              <path d="M -34 106 C -86 96 -96 42 -68 34 C -50 30 -50 68 -30 88 Z" fill="${earColor}" stroke="#0F172A" stroke-width="3.8" stroke-linejoin="round"/>
            </g>
          ` : ''}

          <!-- Cute Stubby Legs & Paws -->
          <ellipse cx="-22" cy="168" rx="16" ry="24" fill="${furColor}" stroke="#0F172A" stroke-width="3.6"/>
          <ellipse cx="22" cy="168" rx="16" ry="24" fill="${furColor}" stroke="#0F172A" stroke-width="3.6"/>

          <!-- Mascot Coat / Vest Body -->
          <path d="M -46 4 C -56 48 -54 114 -34 126 L 34 126 C 54 114 56 48 46 4 Z" fill="url(#${uid}_outfit)" stroke="#0F172A" stroke-width="4"/>
          <ellipse cx="0" cy="68" rx="24" ry="38" fill="#FFFFFF" opacity="0.92"/>
          ${getOutfitOverlaySvg(outfitStyle, outfitColor, charAccent)}
          ${getAccessorySvg(accessory === 'tie' || accessory === 'bowtie' ? accessory : 'bowtie', charAccent, earColor)}

          <!-- Fluffy Paws & Hand Prop -->
          <g transform="translate(-58, ${(74 - armWave * 0.3).toFixed(1)})">
            <ellipse cx="0" cy="0" rx="15" ry="21" fill="${furColor}" stroke="#0F172A" stroke-width="3.8"/>
            <circle cx="0" cy="3" r="5" fill="#FDA4AF" opacity="0.8"/>
          </g>
          <g transform="translate(60, ${rPawY.toFixed(1)})">
            <ellipse cx="0" cy="0" rx="15" ry="21" fill="${furColor}" stroke="#0F172A" stroke-width="3.8"/>
            <circle cx="0" cy="3" r="5" fill="#FDA4AF" opacity="0.8"/>
          </g>
          ${getHandPropSvg(handProp, 64, rPawY - 8, charAccent, sec)}

          <!-- Fluffy Mascot Head -->
          ${ears}
          <path d="M -56 -56 C -62 -94 -34 -112 0 -112 C 34 -112 62 -94 56 -56 C 66 -44 60 -24 44 -18 C 28 -6 -28 -6 -44 -18 C -60 -24 -66 -44 -56 -56 Z" fill="${furColor}" stroke="#0F172A" stroke-width="4" stroke-linejoin="round"/>
          <!-- Forehead stripe markings -->
          <path d="M -18 -108 Q 0 -92 18 -108" fill="${earColor}" opacity="0.78"/>
          <!-- Muzzle Cushion -->
          <ellipse cx="0" cy="-31" rx="24" ry="17" fill="#FFFFFF" stroke="${furShadow}" stroke-width="1.5"/>
          <ellipse cx="-35" cy="-38" rx="9" ry="4.5" fill="#FB7185" opacity="0.42"/>
          <ellipse cx="35" cy="-38" rx="9" ry="4.5" fill="#FB7185" opacity="0.42"/>
          ${getProEyesSvg(uid, emotion, blink, eyeColor, earColor, species === 'owl' ? 'round' : 'anime', browLift)}
          ${species === 'owl'
            ? `<polygon points="0,-31 -8,-43 8,-43" fill="#F59E0B" stroke="#0F172A" stroke-width="2.4"/>`
            : `<polygon points="0,-37 -6,-44 6,-44" fill="#FB7185" stroke="#0F172A" stroke-width="2"/>`
          }
          <!-- Whiskers for Cat -->
          ${species === 'cat' ? `
            <line x1="-46" y1="-39" x2="-63" y2="-42" stroke="#334155" stroke-width="2.4" stroke-linecap="round"/>
            <line x1="-46" y1="-32" x2="-62" y2="-31" stroke="#334155" stroke-width="2.4" stroke-linecap="round"/>
            <line x1="46" y1="-39" x2="63" y2="-42" stroke="#334155" stroke-width="2.4" stroke-linecap="round"/>
            <line x1="46" y1="-32" x2="62" y2="-31" stroke="#334155" stroke-width="2.4" stroke-linecap="round"/>
          ` : ''}
          ${getExpressiveMouthSvg(emotion, openR, true)}
          ${getAccessorySvg(accessory === 'glasses' || accessory === 'hat' || accessory === 'headphones' ? accessory : 'none', charAccent, earColor)}
        </svg>
      </div>
    `
  }

  // 4. EDITORIAL BUSINESS PRO (PIVOT / Vox / Modern Shaded Vector Presenter)
  if (effectiveRig === 'business_flat') {
    const rArmY = ((isSpeaking || armExtra !== 0) ? 14 : 66) - armWave * 0.85
    return `
      <div style="${outerStyle}">
        ${auraHtml}
        <svg width="296" height="420" viewBox="-135 -154 270 364" style="overflow:visible;">
          ${defsSvg}
          <ellipse cx="0" cy="198" rx="70" ry="13" fill="rgba(0,0,0,0.22)"/>
          ${getHairBackSvg(hairStyle, uid, hairColor)}
          <rect x="${(-27 + walkStride * 0.5).toFixed(1)}" y="110" width="20" height="78" rx="8" fill="#0F172A"/>
          <rect x="${(7 - walkStride * 0.5).toFixed(1)}" y="110" width="20" height="78" rx="8" fill="#0F172A"/>
          <rect x="${(-30 + walkStride * 0.5).toFixed(1)}" y="182" width="24" height="12" rx="5" fill="#1E293B" stroke="#0F172A" stroke-width="2.5"/>
          <rect x="${(6 - walkStride * 0.5).toFixed(1)}" y="182" width="24" height="12" rx="5" fill="#1E293B" stroke="#0F172A" stroke-width="2.5"/>

          <!-- Left Arm -->
          <path d="M -48 10 Q -74 44 -68 ${(76 - armWave * 0.3).toFixed(1)}" fill="none" stroke="#0F172A" stroke-width="22" stroke-linecap="round"/>
          <path d="M -48 10 Q -74 44 -68 ${(76 - armWave * 0.3).toFixed(1)}" fill="none" stroke="${sleeveLight}" stroke-width="16" stroke-linecap="round"/>
          ${renderArticulatedHandSvg(-68, 79 - armWave * 0.3, skinColor, false)}

          <!-- Broad Editorial Shoulders & Suit -->
          <path d="M -54 4 L -40 116 L 40 116 L 54 4 Q 30 -8 0 -8 Q -30 -8 -54 4 Z" fill="url(#${uid}_outfit)" stroke="#0F172A" stroke-width="3.8" stroke-linejoin="round"/>
          ${getOutfitOverlaySvg(outfitStyle, outfitColor, charAccent)}
          ${getAccessorySvg(accessory === 'tie' || accessory === 'bowtie' ? accessory : 'tie', charAccent, hairColor)}

          <!-- Right Gesturing Arm -->
          <path d="M 48 10 Q 80 34 78 ${rArmY.toFixed(1)}" fill="none" stroke="#0F172A" stroke-width="22" stroke-linecap="round"/>
          <path d="M 48 10 Q 80 34 78 ${rArmY.toFixed(1)}" fill="none" stroke="${sleeveLight}" stroke-width="16" stroke-linecap="round"/>
          ${renderArticulatedHandSvg(78, rArmY, skinColor, true)}
          ${getHandPropSvg(handProp, 82, rArmY - 5, charAccent, sec)}

          <!-- Neck & Editorial Sculpted Head -->
          <path d="M -13 -14 L -15 4 Q 0 11 15 4 L 13 -14 Z" fill="url(#${uid}_skin)" stroke="#0F172A" stroke-width="2.8"/>
          <path d="M -13 -10 Q 0 2 13 -10 L 13 -4 Q 0 6 -13 -4 Z" fill="${skinShadow}"/>
          <ellipse cx="-45" cy="-56" rx="6.5" ry="10" fill="url(#${uid}_skin)" stroke="#0F172A" stroke-width="3"/>
          <ellipse cx="45" cy="-56" rx="6.5" ry="10" fill="url(#${uid}_skin)" stroke="#0F172A" stroke-width="3"/>
          <rect x="-44" y="-114" width="88" height="104" rx="38" fill="url(#${uid}_skin)" stroke="#0F172A" stroke-width="3.6"/>
          ${getFacialDetailSvg(facialDetail, hairColor)}
          <path d="M -1 -48 L -3 -40 L 1.5 -39" fill="none" stroke="${skinShadow}" stroke-width="2.4" stroke-linecap="round"/>
          ${getProEyesSvg(uid, emotion, blink, eyeColor, hairColor, eyeStyle, browLift)}
          ${getExpressiveMouthSvg(emotion, openR, false)}
          ${getHairFrontSvg(hairStyle, uid, hairColor)}
          ${getAccessorySvg(accessory === 'tie' || accessory === 'bowtie' ? 'none' : accessory, charAccent, hairColor)}
        </svg>
      </div>
    `
  }

  // 5. CYBER BOT PRO (Holographic Titanium Sci-Fi AI Navigator)
  if (effectiveRig === 'cyber_bot') {
    const hover = Math.sin(sec * 2.6) * 9
    const rPodY = ((isSpeaking || armExtra !== 0) ? 20 : 56) - armWave * 0.8
    const ledEyes = blink
      ? `<line x1="-28" y1="-58" x2="-10" y2="-58" stroke="${charAccent}" stroke-width="4.5" stroke-linecap="round"/><line x1="10" y1="-58" x2="28" y2="-58" stroke="${charAccent}" stroke-width="4.5" stroke-linecap="round"/>`
      : emotion === 'happy'
        ? `<path d="M -28 -54 Q -19 -68 -10 -54" fill="none" stroke="${charAccent}" stroke-width="5" stroke-linecap="round"/><path d="M 10 -54 Q 19 -68 28 -54" fill="none" stroke="${charAccent}" stroke-width="5" stroke-linecap="round"/>`
        : `
          <ellipse cx="-19" cy="-58" rx="8.5" ry="9.5" fill="${charAccent}"/>
          <circle cx="-21" cy="-61" r="2.8" fill="#FFFFFF"/>
          <ellipse cx="19" cy="-58" rx="8.5" ry="9.5" fill="${charAccent}"/>
          <circle cx="17" cy="-61" r="2.8" fill="#FFFFFF"/>
        `
    const bars = [0.4, 0.75, 1, 0.85, 1, 0.75, 0.4].map((wMul, idx) => {
      const bh = isSpeaking ? Math.max(4, Math.round((4 + mouthAmp * 20) * wMul)) : 4
      const bx = -24 + idx * 7.5
      return `<rect x="${bx.toFixed(1)}" y="${(-33 - bh / 2).toFixed(1)}" width="5" height="${bh}" rx="2.5" fill="${charAccent}"/>`
    }).join('')

    return `
      <div style="${outerStyle}; margin-top:${hover.toFixed(1)}px;">
        ${auraHtml}
        <svg width="280" height="400" viewBox="-130 -152 260 356" style="overflow:visible;">
          ${defsSvg}
          <!-- Holographic Ground Projection Ring -->
          <ellipse cx="0" cy="186" rx="58" ry="11" fill="none" stroke="${charAccent}" stroke-width="3" opacity="0.55"/>
          <ellipse cx="0" cy="186" rx="36" ry="6" fill="${charAccent}" opacity="0.28"/>

          <!-- Sleek Titanium Chassis -->
          <path d="M -48 4 C -54 58 -40 112 0 132 C 40 112 54 58 48 4 Q 24 -6 0 -6 Q -24 -6 -48 4 Z" fill="#F1F5F9" stroke="#0F172A" stroke-width="4"/>
          <path d="M -34 14 L 34 14 L 22 104 L -22 104 Z" fill="#0F172A" stroke="${charAccent}" stroke-width="2.5"/>
          <circle cx="0" cy="54" r="22" fill="url(#${uid}_core)"/>
          <circle cx="0" cy="54" r="${7 + (isSpeaking ? mouthAmp * 6 : 0)}" fill="#FFFFFF"/>

          <!-- Holographic Floating Hands + Prop -->
          <g transform="translate(-68, ${(54 - armWave * 0.4).toFixed(1)})">
            <rect x="-12" y="-18" width="24" height="36" rx="12" fill="#E2E8F0" stroke="#0F172A" stroke-width="3.2"/>
            <line x1="-6" y1="0" x2="6" y2="0" stroke="${charAccent}" stroke-width="3" stroke-linecap="round"/>
          </g>
          <g transform="translate(68, ${rPodY.toFixed(1)})">
            <rect x="-12" y="-18" width="24" height="36" rx="12" fill="#E2E8F0" stroke="#0F172A" stroke-width="3.2"/>
            <line x1="-6" y1="0" x2="6" y2="0" stroke="${charAccent}" stroke-width="3" stroke-linecap="round"/>
          </g>
          ${getHandPropSvg(handProp, 74, rPodY - 8, charAccent, sec)}

          <!-- Helmet, Side Fins & Curved Glass OLED Visor -->
          <line x1="0" y1="-116" x2="0" y2="-138" stroke="#0F172A" stroke-width="5" stroke-linecap="round"/>
          <circle cx="0" cy="-141" r="7.5" fill="${charAccent}" stroke="#0F172A" stroke-width="2.5"/>
          <rect x="-66" y="-76" width="12" height="34" rx="6" fill="${charAccent}" stroke="#0F172A" stroke-width="3"/>
          <rect x="54" y="-76" width="12" height="34" rx="6" fill="${charAccent}" stroke="#0F172A" stroke-width="3"/>
          <rect x="-58" y="-116" width="116" height="104" rx="38" fill="#F8FAFC" stroke="#0F172A" stroke-width="4"/>
          <rect x="-45" y="-92" width="90" height="68" rx="24" fill="url(#${uid}_visor)" stroke="${charAccent}" stroke-width="2.8"/>
          <path d="M -34 -84 Q -10 -90 18 -84" fill="none" stroke="#FFFFFF" stroke-width="2.5" opacity="0.28" stroke-linecap="round"/>
          ${ledEyes}
          ${bars}
        </svg>
      </div>
    `
  }

  // 6. CLASSIC STICKMAN v1 (Backward Compatible Default)
  const glasses = ch.accessory === 'glasses'
    ? '<circle cx="-15" cy="-60" r="14" fill="none" stroke="#111827" stroke-width="3.5"/><circle cx="15" cy="-60" r="14" fill="none" stroke="#111827" stroke-width="3.5"/><line x1="-1" y1="-60" x2="1" y2="-60" stroke="#111827" stroke-width="3.5"/>'
    : ''
  const tie = ch.accessory === 'tie'
    ? `<polygon points="0,4 -10,56 0,72 10,56" fill="${accent}" stroke="#111827" stroke-width="3"/>`
    : ''
  const hair = ch.accessory === 'hair'
    ? '<path d="M -52 -74 Q -25 -126 12 -118 Q 48 -114 54 -72 Q 16 -96 -52 -74 Z" fill="#1E293B"/>'
    : ''
  const mouthRy = 2.5 + openR * 10

  return `
    <div style="${outerStyle}">
      ${auraHtml}
      <svg width="240" height="360" viewBox="-120 -140 240 360" style="overflow:visible;">
        ${defsSvg}
        <ellipse cx="0" cy="200" rx="68" ry="14" fill="rgba(0,0,0,0.18)"/>
        <line x1="-16" y1="90" x2="${(-24 + walkStride * 0.6).toFixed(1)}" y2="195" stroke="#111827" stroke-width="14" stroke-linecap="round"/>
        <line x1="16" y1="90" x2="${(24 - walkStride * 0.6).toFixed(1)}" y2="195" stroke="#111827" stroke-width="14" stroke-linecap="round"/>
        <path d="M -38 0 Q -44 92 -28 96 L 28 96 Q 44 92 38 0 Z" fill="#FFFFFF" stroke="#111827" stroke-width="7"/>
        ${tie}
        <line x1="-34" y1="12" x2="-68" y2="${78 - armWave * 0.5}" stroke="#111827" stroke-width="13" stroke-linecap="round"/>
        <line x1="34" y1="12" x2="72" y2="${((isSpeaking || armExtra !== 0) ? 26 : 74) - armWave}" stroke="#111827" stroke-width="13" stroke-linecap="round"/>
        <circle cx="0" cy="-58" r="56" fill="#FFFFFF" stroke="#111827" stroke-width="7"/>
        ${hair}
        ${getProEyesSvg(uid, emotion, blink, '#111827', '#111827', 'round', 0)}${glasses}
        <ellipse cx="2" cy="-34" rx="${7 + openR * 5}" ry="${mouthRy.toFixed(1)}" fill="${openR > 0.2 ? '#EF4444' : '#111827'}"/>
      </svg>
    </div>
  `
}
