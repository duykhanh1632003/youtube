import type {
  Character,
  CharacterAura,
  CharacterEntrance,
  CharacterExit,
  CharacterFraming,
  CharacterRenderStyle,
  Emotion,
  Motion,
  RigId,
} from '../types'
import { easeOutBack, easeOutCubic } from './easing'

export interface AvatarRenderConfig {
  archetype?: RigId
  render_style?: CharacterRenderStyle
  hair_style?: string
  hair_color?: string
  skin_color?: string
  outfit_style?: string
  outfit_color?: string
  accent_color?: string
  eye_color?: string
  eye_style?: 'anime' | 'round'
  facial_detail?: string
  accessory?: 'none' | 'tie' | 'glasses' | 'hair' | 'headphones' | 'hat' | 'ribbon' | 'bowtie'
  hand_prop?: string
  species?: string
  framing?: CharacterFraming
  sprite_asset_id?: string | null
  blink_asset_id?: string | null
  mouth_open_asset_id?: string | null
  expression_sprites?: Record<string, string> | null
  custom_svg_parts?: Record<string, string> | null
}

type VisemeShape = 'closed' | 'A' | 'I' | 'U' | 'E' | 'O'

function esc(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)))
}

function parseHex(hex: string): [number, number, number] {
  const clean = (hex || '#3B82F6').replace('#', '').trim()
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 60,
      parseInt(clean[1] + clean[1], 16) || 120,
      parseInt(clean[2] + clean[2], 16) || 220,
    ]
  }
  if (clean.length >= 6) {
    return [
      parseInt(clean.slice(0, 2), 16) || 60,
      parseInt(clean.slice(2, 4), 16) || 120,
      parseInt(clean.slice(4, 6), 16) || 220,
    ]
  }
  return [59, 130, 246]
}

function shadeHex(hex: string, delta: number): string {
  const [r, g, b] = parseHex(hex)
  const toHex = (v: number) => clampByte(v).toString(16).padStart(2, '0')
  return `#${toHex(r + delta)}${toHex(g + delta)}${toHex(b + delta)}`
}

function mixHex(hexA: string, hexB: string, t: number): string {
  const [r1, g1, b1] = parseHex(hexA)
  const [r2, g2, b2] = parseHex(hexB)
  const k = Math.max(0, Math.min(1, t))
  const toHex = (v: number) => clampByte(v).toString(16).padStart(2, '0')
  return `#${toHex(r1 + (r2 - r1) * k)}${toHex(g1 + (g2 - g1) * k)}${toHex(b1 + (b2 - b1) * k)}`
}

function hashNum(seed: string): number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function hashId(seed: string): string {
  return hashNum(seed).toString(36)
}

/**
 * 5-tap Gaussian temporal smoother on audio_envelope so jaw/viseme & gestures
 * glide organically with zero single-frame jitter.
 */
export function computeSmoothedSpeechAmp(
  mouthAmp: number,
  frame: number,
  envelope?: number[],
): number {
  if (!envelope || envelope.length === 0) {
    return Math.max(0, Math.min(1, mouthAmp))
  }
  const weights = [0.1, 0.22, 0.36, 0.22, 0.1]
  let acc = 0
  let wSum = 0
  for (let offset = -2; offset <= 2; offset++) {
    const idx = Math.max(0, Math.min(envelope.length - 1, frame + offset))
    const val = envelope[idx]
    if (typeof val === 'number' && Number.isFinite(val)) {
      const w = weights[offset + 2]
      acc += val * w
      wSum += w
    }
  }
  return wSum > 0 ? Math.max(0, Math.min(1, acc / wSum)) : Math.max(0, Math.min(1, mouthAmp))
}

/**
 * Natural 200ms (6-frame @ 30fps) cosine-eased eyelid blink curve with periodic double-blinks.
 */
export function computeBlinkOpenness(frame: number, fps: number, charSeed: number): number {
  const safeFps = Math.max(15, fps)
  const period = Math.round(safeFps * 3.4)
  const blinkFrames = Math.max(4, Math.round(safeFps * 0.20))
  const shifted = frame + (charSeed % period)
  const cycleIdx = Math.floor(shifted / period)
  const local = shifted % period

  const evalSingleBlink = (t: number): number => {
    if (t < 0 || t >= blinkFrames) return 1
    const u = t / blinkFrames
    const closeCurve = u < 0.38
      ? Math.sin((u / 0.38) * (Math.PI / 2))
      : Math.cos(((u - 0.38) / 0.62) * (Math.PI / 2))
    return Math.max(0.05, 1 - 0.95 * closeCurve)
  }

  let open = evalSingleBlink(local)
  if (cycleIdx % 3 === 1) {
    const secondStart = blinkFrames + Math.max(2, Math.round(safeFps * 0.11))
    open = Math.min(open, evalSingleBlink(local - secondStart))
  }
  return open
}

const VOWEL_MAP_JA: Record<string, Exclude<VisemeShape, 'closed'>> = {
  あ: 'A', か: 'A', さ: 'A', た: 'A', な: 'A', は: 'A', ま: 'A', や: 'A', ら: 'A', わ: 'A',
  が: 'A', ざ: 'A', だ: 'A', ば: 'A', ぱ: 'A', ゃ: 'A', ぁ: 'A',
  ア: 'A', カ: 'A', サ: 'A', タ: 'A', ナ: 'A', ハ: 'A', マ: 'A', ヤ: 'A', ラ: 'A', ワ: 'A',
  ガ: 'A', ザ: 'A', ダ: 'A', バ: 'A', パ: 'A', ャ: 'A', ァ: 'A',
  い: 'I', き: 'I', し: 'I', ち: 'I', に: 'I', ひ: 'I', み: 'I', り: 'I',
  ぎ: 'I', じ: 'I', ぢ: 'I', び: 'I', ぴ: 'I', ぃ: 'I',
  イ: 'I', キ: 'I', シ: 'I', チ: 'I', ニ: 'I', ヒ: 'I', ミ: 'I', リ: 'I',
  ギ: 'I', ジ: 'I', ヂ: 'I', ビ: 'I', ピ: 'I', ィ: 'I',
  う: 'U', く: 'U', す: 'U', つ: 'U', ぬ: 'U', ふ: 'U', む: 'U', ゆ: 'U', る: 'U',
  ぐ: 'U', ず: 'U', づ: 'U', ぶ: 'U', ぷ: 'U', ゅ: 'U', ぅ: 'U', ん: 'U',
  ウ: 'U', ク: 'U', ス: 'U', ツ: 'U', ヌ: 'U', フ: 'U', ム: 'U', ユ: 'U', ル: 'U',
  グ: 'U', ズ: 'U', ヅ: 'U', ブ: 'U', プ: 'U', ュ: 'U', ゥ: 'U', ン: 'U',
  え: 'E', け: 'E', せ: 'E', て: 'E', ね: 'E', へ: 'E', め: 'E', れ: 'E',
  げ: 'E', ぜ: 'E', で: 'E', べ: 'E', ぺ: 'E', ぇ: 'E',
  エ: 'E', ケ: 'E', セ: 'E', テ: 'E', ネ: 'E', ヘ: 'E', メ: 'E', レ: 'E',
  ゲ: 'E', ゼ: 'E', デ: 'E', ベ: 'E', ペ: 'E', ェ: 'E',
  お: 'O', こ: 'O', そ: 'O', と: 'O', の: 'O', ほ: 'O', も: 'O', よ: 'O', ろ: 'O', を: 'O',
  ご: 'O', ぞ: 'O', ど: 'O', ぼ: 'O', ぽ: 'O', ょ: 'O', ぉ: 'O',
  オ: 'O', コ: 'O', ソ: 'O', ト: 'O', ノ: 'O', ホ: 'O', モ: 'O', ヨ: 'O', ロ: 'O', ヲ: 'O',
  ゴ: 'O', ゾ: 'O', ド: 'O', ボ: 'O', ポ: 'O', ョ: 'O', ォ: 'O',
}

export function resolveJapaneseViseme(
  isSpeaking: boolean,
  smoothAmp: number,
  frame: number,
  fps: number,
  speechText?: string,
  phraseProgress = 0.5,
  emotion: Emotion = 'neutral',
): VisemeShape {
  if (!isSpeaking || smoothAmp < 0.14) {
    if (emotion === 'surprised') return 'O'
    return 'closed'
  }
  const clean = (speechText ?? '').replace(/[\s、。！？「」（）・…]/g, '')
  let kanaVowel: Exclude<VisemeShape, 'closed'> | null = null
  if (clean.length > 0) {
    const idx = Math.max(0, Math.min(clean.length - 1, Math.floor(phraseProgress * clean.length)))
    for (let probe = idx; probe >= Math.max(0, idx - 2); probe--) {
      const ch = clean[probe]
      if (ch && VOWEL_MAP_JA[ch]) {
        kanaVowel = VOWEL_MAP_JA[ch]
        break
      }
    }
    if (!kanaVowel) {
      const code = clean.charCodeAt(idx)
      const cycle: Exclude<VisemeShape, 'closed'>[] = ['A', 'E', 'I', 'O', 'U']
      kanaVowel = cycle[code % cycle.length]
    }
  } else {
    const beat = Math.floor((frame / Math.max(15, fps)) * 6.5)
    const fallbackCycle: Exclude<VisemeShape, 'closed'>[] = ['A', 'E', 'O', 'I', 'A', 'U']
    kanaVowel = fallbackCycle[beat % fallbackCycle.length]
  }

  if (smoothAmp > 0.66 && (kanaVowel === 'U' || kanaVowel === 'I')) {
    return kanaVowel === 'U' ? 'O' : 'E'
  }
  if (smoothAmp < 0.27 && kanaVowel === 'A') {
    return 'E'
  }
  return kanaVowel
}

/**
 * Dual-Engine Shaders:
 * - 2D Anime Cel-Shaded gradients (crisp cel tones)
 * - 3D Stylized Clay/Nendoroid PBR shaders (spherical subsurface light, volumetric hair cylinders,
 *   acrylic dome reflections, soft ambient occlusion filters)
 */
function buildAvatarDefs(
  uid: string,
  skinColor: string,
  hairColor: string,
  outfitColor: string,
  eyeColor: string,
  accent: string,
  is3d: boolean,
): string {
  const skinHi = shadeHex(skinColor, is3d ? 24 : 12)
  const skinMid = skinColor
  const skinWarm = mixHex(skinColor, '#FDA4AF', is3d ? 0.24 : 0.12)
  const skinDeep = shadeHex(skinColor, is3d ? -38 : -18)

  const hairHi = shadeHex(hairColor, is3d ? 58 : 28)
  const hairDeep = shadeHex(hairColor, is3d ? -52 : -36)
  const outfitHi = shadeHex(outfitColor, is3d ? 36 : 18)
  const outfitDeep = shadeHex(outfitColor, is3d ? -48 : -34)
  const eyeTop = shadeHex(eyeColor, -58)
  const eyeBright = shadeHex(eyeColor, 64)

  const filter3d = is3d
    ? `
      <filter id="${uid}_ao" x="-20%" y="-20%" width="140%" height="140%">
        <feDropShadow dx="0" dy="3.2" stdDeviation="2.6" flood-color="#0F172A" flood-opacity="0.28"/>
      </filter>
      <filter id="${uid}_softglow" x="-30%" y="-30%" width="160%" height="160%">
        <feGaussianBlur stdDeviation="2.4"/>
      </filter>
    `
    : ''

  return `
    <defs>
      ${filter3d}
      ${is3d ? `
        <radialGradient id="${uid}_skin" cx="38%" cy="30%" r="68%" fx="34%" fy="26%">
          <stop offset="0%" stop-color="${skinHi}"/>
          <stop offset="48%" stop-color="${skinMid}"/>
          <stop offset="80%" stop-color="${skinWarm}"/>
          <stop offset="100%" stop-color="${skinDeep}"/>
        </radialGradient>
        <radialGradient id="${uid}_hair" cx="34%" cy="22%" r="76%" fx="30%" fy="18%">
          <stop offset="0%" stop-color="${hairHi}"/>
          <stop offset="44%" stop-color="${hairColor}"/>
          <stop offset="100%" stop-color="${hairDeep}"/>
        </radialGradient>
        <linearGradient id="${uid}_hair_strand" x1="15%" y1="0%" x2="85%" y2="100%">
          <stop offset="0%" stop-color="${hairHi}"/>
          <stop offset="45%" stop-color="${hairColor}"/>
          <stop offset="100%" stop-color="${hairDeep}"/>
        </linearGradient>
        <radialGradient id="${uid}_outfit" cx="36%" cy="24%" r="78%">
          <stop offset="0%" stop-color="${outfitHi}"/>
          <stop offset="52%" stop-color="${outfitColor}"/>
          <stop offset="100%" stop-color="${outfitDeep}"/>
        </radialGradient>
      ` : `
        <linearGradient id="${uid}_skin" x1="20%" y1="0%" x2="80%" y2="100%">
          <stop offset="0%" stop-color="${skinHi}"/>
          <stop offset="68%" stop-color="${skinMid}"/>
          <stop offset="100%" stop-color="${skinDeep}"/>
        </linearGradient>
        <linearGradient id="${uid}_hair" x1="18%" y1="0%" x2="82%" y2="100%">
          <stop offset="0%" stop-color="${hairHi}"/>
          <stop offset="52%" stop-color="${hairColor}"/>
          <stop offset="100%" stop-color="${hairDeep}"/>
        </linearGradient>
        <linearGradient id="${uid}_hair_strand" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${shadeHex(hairColor, 18)}"/>
          <stop offset="65%" stop-color="${hairColor}"/>
          <stop offset="100%" stop-color="${hairDeep}"/>
        </linearGradient>
        <linearGradient id="${uid}_outfit" x1="15%" y1="0%" x2="85%" y2="100%">
          <stop offset="0%" stop-color="${outfitHi}"/>
          <stop offset="58%" stop-color="${outfitColor}"/>
          <stop offset="100%" stop-color="${outfitDeep}"/>
        </linearGradient>
      `}
      <linearGradient id="${uid}_iris" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="${eyeTop}"/>
        <stop offset="50%" stop-color="${eyeColor}"/>
        <stop offset="100%" stop-color="${eyeBright}"/>
      </linearGradient>
      <radialGradient id="${uid}_blush" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#FB7185" stop-opacity="${is3d ? '0.62' : '0.48'}"/>
        <stop offset="65%" stop-color="#FDA4AF" stop-opacity="0.18"/>
        <stop offset="100%" stop-color="#FDA4AF" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="${uid}_oral" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#4A1525"/>
        <stop offset="100%" stop-color="#881D3A"/>
      </linearGradient>
      <radialGradient id="${uid}_core" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#FFFFFF"/>
        <stop offset="45%" stop-color="${accent}"/>
        <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="${uid}_visor" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#0B1221"/>
        <stop offset="100%" stop-color="#1E293B"/>
      </linearGradient>
    </defs>
  `
}

function getOutfitOverlaySvg(
  outfitStyle: string,
  outfitColor: string,
  accent: string,
  outfitStroke: string,
  is3d: boolean,
): string {
  const darkLapel = shadeHex(outfitColor, -42)
  const sw = is3d ? '0' : '2.1'
  const swBold = is3d ? '0' : '2.4'
  const aoAttr = is3d ? 'opacity="0.96"' : ''

  if (outfitStyle === 'lab_coat' || outfitStyle === 'labcoat') {
    return `
      <polygon points="-18,-3 0,48 18,-3" fill="#E0F2FE" stroke="${outfitStroke}" stroke-width="${sw}"/>
      <path d="M -45 0 L -15 0 L -19 124 L -44 124 Z" fill="${is3d ? '#F1F5F9' : '#F8FAFC'}" stroke="#64748B" stroke-width="${swBold}" ${aoAttr}/>
      <path d="M 45 0 L 15 0 L 19 124 L 44 124 Z" fill="${is3d ? '#F1F5F9' : '#F8FAFC'}" stroke="#64748B" stroke-width="${swBold}" ${aoAttr}/>
      <polygon points="-15,0 -30,28 -16,46" fill="#E2E8F0" stroke="#64748B" stroke-width="${sw}"/>
      <polygon points="15,0 30,28 16,46" fill="#E2E8F0" stroke="#64748B" stroke-width="${sw}"/>
      <rect x="21" y="54" width="16" height="19" rx="3.5" fill="#FFFFFF" stroke="#94A3B8" stroke-width="${is3d ? '1' : '1.8'}"/>
      <line x1="25" y1="49" x2="25" y2="57" stroke="${accent}" stroke-width="2.8" stroke-linecap="round"/>
      <line x1="31" y1="50" x2="31" y2="57" stroke="#0EA5E9" stroke-width="2.6" stroke-linecap="round"/>
    `
  }
  if (outfitStyle === 'blazer' || outfitStyle === 'suit' || outfitStyle === 'detective') {
    return `
      <polygon points="-19,-3 0,52 19,-3" fill="#FFFFFF" stroke="${outfitStroke}" stroke-width="${sw}"/>
      <polygon points="-19,-3 -33,30 -13,52 0,52" fill="${darkLapel}" stroke="${outfitStroke}" stroke-width="${sw}" stroke-linejoin="round"/>
      <polygon points="19,-3 33,30 13,52 0,52" fill="${darkLapel}" stroke="${outfitStroke}" stroke-width="${sw}" stroke-linejoin="round"/>
      <circle cx="0" cy="68" r="3.2" fill="${accent}"/>
      <circle cx="0" cy="88" r="3.2" fill="${accent}"/>
      <rect x="17" y="40" width="15" height="4.5" rx="2" fill="${accent}"/>
    `
  }
  if (outfitStyle === 'cardigan' || outfitStyle === 'sweater') {
    return `
      <polygon points="-18,-3 0,44 18,-3" fill="#FFFFFF" stroke="${outfitStroke}" stroke-width="${sw}"/>
      <path d="M -19 -3 L 0 46 L 19 -3" fill="none" stroke="${darkLapel}" stroke-width="4.6" stroke-linecap="round"/>
      <line x1="0" y1="46" x2="0" y2="122" stroke="${darkLapel}" stroke-width="3"/>
      <circle cx="-6" cy="60" r="2.8" fill="#FFFBEB" stroke="${outfitStroke}" stroke-width="${is3d ? '0' : '1.2'}"/>
      <circle cx="-6" cy="80" r="2.8" fill="#FFFBEB" stroke="${outfitStroke}" stroke-width="${is3d ? '0' : '1.2'}"/>
    `
  }
  if (outfitStyle === 'hoodie') {
    return `
      <path d="M -34 1 Q 0 24 34 1 Q 22 -8 0 -8 Q -22 -8 -34 1 Z" fill="${darkLapel}" stroke="${outfitStroke}" stroke-width="${swBold}"/>
      <line x1="-11" y1="13" x2="-13" y2="46" stroke="#F8FAFC" stroke-width="3.2" stroke-linecap="round"/>
      <line x1="11" y1="13" x2="13" y2="46" stroke="#F8FAFC" stroke-width="3.2" stroke-linecap="round"/>
      <circle cx="-13" cy="47" r="3.2" fill="${accent}"/>
      <circle cx="13" cy="47" r="3.2" fill="${accent}"/>
    `
  }
  if (outfitStyle === 'seifuku') {
    return `
      <polygon points="-44,2 0,44 44,2 32,-3 -32,-3" fill="#FFFFFF" stroke="${outfitStroke}" stroke-width="${swBold}" stroke-linejoin="round"/>
      <polyline points="-37,6 0,37 37,6" fill="none" stroke="${outfitColor}" stroke-width="2.6"/>
      <polygon points="-13,30 13,30 0,68" fill="${accent}" stroke="${outfitStroke}" stroke-width="${sw}"/>
      <circle cx="0" cy="32" r="5.2" fill="#FFFFFF" stroke="${outfitStroke}" stroke-width="${is3d ? '0' : '1.6'}"/>
    `
  }
  if (outfitStyle === 'kimono') {
    return `
      <polygon points="-20,-2 16,66 -20,66" fill="#F8FAFC" stroke="${outfitStroke}" stroke-width="${sw}"/>
      <line x1="-22" y1="0" x2="22" y2="70" stroke="${accent}" stroke-width="5.2"/>
      <line x1="22" y1="0" x2="-6" y2="44" stroke="${accent}" stroke-width="5.2"/>
      <rect x="-45" y="66" width="90" height="22" rx="5" fill="${accent}" stroke="${outfitStroke}" stroke-width="${swBold}"/>
    `
  }
  if (outfitStyle === 'astronaut') {
    return `
      <rect x="-26" y="24" width="52" height="38" rx="8" fill="#E2E8F0" stroke="#334155" stroke-width="${swBold}"/>
      <circle cx="-11" cy="43" r="5.5" fill="#EF4444"/>
      <circle cx="9" cy="43" r="5.5" fill="#22D3EE"/>
      <rect x="-38" y="74" width="76" height="12" rx="4" fill="${accent}"/>
    `
  }
  if (outfitStyle === 'apron') {
    return `
      <rect x="-28" y="16" width="56" height="96" rx="10" fill="#FFFFFF" stroke="#64748B" stroke-width="${sw}"/>
      <rect x="-16" y="56" width="32" height="24" rx="5" fill="${accent}" opacity="0.9"/>
    `
  }
  return `
    <path d="M -20 0 Q 0 18 20 0" fill="none" stroke="#FFFFFF" stroke-width="4.2" stroke-linecap="round"/>
    <line x1="-34" y1="98" x2="34" y2="98" stroke="${accent}" stroke-width="3.8" opacity="0.85"/>
  `
}

function getHandPropSvg(handProp: string, hx: number, hy: number, accent: string, sec: number): string {
  if (!handProp || handProp === 'none') return ''
  const wrap = (inner: string) => `<g transform="translate(${hx.toFixed(1)}, ${hy.toFixed(1)})">${inner}</g>`
  if (handProp === 'pointer') {
    return wrap(`
      <line x1="0" y1="0" x2="36" y2="-66" stroke="#1E293B" stroke-width="4.6" stroke-linecap="round"/>
      <line x1="16" y1="-30" x2="36" y2="-66" stroke="#F8FAFC" stroke-width="2.4" stroke-linecap="round"/>
      <circle cx="36" cy="-66" r="7.2" fill="${accent}" stroke="#1E293B" stroke-width="2.2"/>
      <circle cx="34" cy="-68" r="2.2" fill="#FFFFFF"/>
    `)
  }
  if (handProp === 'coffee') {
    const s = Math.sin(sec * 3) * 3.5
    return wrap(`
      <path d="M 11 -10 Q 19 -10 19 -2 Q 19 6 11 6" fill="none" stroke="#FFFFFF" stroke-width="3"/>
      <rect x="-11" y="-16" width="22" height="26" rx="5" fill="#FFFFFF" stroke="#334155" stroke-width="2.2"/>
      <rect x="-11" y="-7" width="22" height="9.5" fill="${accent}" opacity="0.88"/>
      <rect x="-13" y="-20" width="26" height="5" rx="2.5" fill="#78350F"/>
      <path d="M -3 -24 Q ${(s).toFixed(1)} -34 -3 -42" fill="none" stroke="#E2E8F0" stroke-width="2.2" stroke-linecap="round"/>
    `)
  }
  if (handProp === 'flask') {
    return wrap(`
      <path d="M -5 -28 L 5 -28 L 5 -14 L 15 10 Q 16 14 11 14 L -11 14 Q -16 14 -15 10 L -5 -14 Z" fill="#E0F2FE" stroke="#1E293B" stroke-width="2.3"/>
      <path d="M -10 -2 L 10 -2 L 13 10 L -13 10 Z" fill="#22D3EE" opacity="0.92"/>
      <rect x="-7" y="-31" width="14" height="4.2" rx="2" fill="#F8FAFC" stroke="#1E293B" stroke-width="1.8"/>
      <circle cx="-2" cy="${(2 - Math.abs(Math.sin(sec * 4)) * 8).toFixed(1)}" r="2.5" fill="#FFFFFF"/>
    `)
  }
  if (handProp === 'magnifier') {
    return wrap(`
      <line x1="-2" y1="4" x2="12" y2="-12" stroke="#78350F" stroke-width="5.5" stroke-linecap="round"/>
      <circle cx="22" cy="-24" r="14.5" fill="rgba(186,230,253,0.72)" stroke="#1E293B" stroke-width="3.2"/>
      <path d="M 14 -30 A 9 9 0 0 1 26 -31" fill="none" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round"/>
    `)
  }
  if (handProp === 'book' || handProp === 'clipboard') {
    const isBook = handProp === 'book'
    return wrap(`
      <rect x="-16" y="-26" width="32" height="36" rx="4.5" fill="${isBook ? accent : '#E2E8F0'}" stroke="#1E293B" stroke-width="2.3"/>
      <rect x="-11" y="-21" width="22" height="26" rx="2" fill="#FFFFFF"/>
      <line x1="-7" y1="-12" x2="6" y2="-12" stroke="#334155" stroke-width="2.2" stroke-linecap="round"/>
      <line x1="-7" y1="-5" x2="7" y2="-5" stroke="#334155" stroke-width="2.2" stroke-linecap="round"/>
      <line x1="-7" y1="2" x2="4" y2="2" stroke="${accent}" stroke-width="2.5" stroke-linecap="round"/>
    `)
  }
  if (handProp === 'mic') {
    return wrap(`
      <line x1="0" y1="2" x2="7" y2="-20" stroke="#334155" stroke-width="5.5" stroke-linecap="round"/>
      <circle cx="9" cy="-28" r="10" fill="#1E293B" stroke="#0F172A" stroke-width="2.3"/>
      <line x1="1" y1="-28" x2="17" y2="-28" stroke="${accent}" stroke-width="2.2"/>
    `)
  }
  if (handProp === 'phone' || handProp === 'tablet') {
    const w = handProp === 'tablet' ? 30 : 18
    const h = handProp === 'tablet' ? 38 : 28
    return wrap(`
      <rect x="${-w / 2}" y="${-h + 6}" width="${w}" height="${h}" rx="4.5" fill="#0F172A" stroke="#334155" stroke-width="2.2"/>
      <rect x="${-w / 2 + 2.8}" y="${-h + 9.5}" width="${w - 5.6}" height="${h - 8.5}" rx="2.2" fill="#0284C7"/>
      <line x1="${-w / 2 + 5.5}" y1="${-h + 16}" x2="${w / 2 - 5.5}" y2="${-h + 16}" stroke="#BAE6FD" stroke-width="2" stroke-linecap="round"/>
    `)
  }
  if (handProp === 'stopwatch') {
    return wrap(`
      <rect x="-4" y="-33" width="8" height="4.2" rx="1.5" fill="#1E293B"/>
      <circle cx="0" cy="-16" r="13.5" fill="#FFFFFF" stroke="#1E293B" stroke-width="2.5"/>
      <line x1="0" y1="-16" x2="0" y2="-23.5" stroke="#1E293B" stroke-width="2" stroke-linecap="round"/>
      <line x1="0" y1="-16" x2="6" y2="-13" stroke="#EF4444" stroke-width="2" stroke-linecap="round"/>
    `)
  }
  return ''
}

function getFacialDetailSvg(detail: string, uid: string, hairColor: string, is3d: boolean): string {
  const airbrushBlush = `
    <ellipse cx="-25" cy="-35" rx="13" ry="7.2" fill="url(#${uid}_blush)"/>
    <ellipse cx="25" cy="-35" rx="13" ry="7.2" fill="url(#${uid}_blush)"/>
  `
  if (detail === 'freckles') {
    return `
      ${airbrushBlush}
      <g fill="#B45309" opacity="0.48">
        <circle cx="-26" cy="-36" r="1.4"/><circle cx="-20.5" cy="-33.5" r="1.3"/><circle cx="-30" cy="-33" r="1.2"/>
        <circle cx="26" cy="-36" r="1.4"/><circle cx="20.5" cy="-33.5" r="1.3"/><circle cx="30" cy="-33" r="1.2"/>
      </g>
    `
  }
  if (detail === 'beard') {
    return `<path d="M -33 -28 Q 0 -1 33 -28 Q 25 -9 0 -6 Q -25 -9 -33 -28 Z" fill="${hairColor}" opacity="0.82"/>`
  }
  if (detail === 'mustache') {
    return `<path d="M -15 -28 Q -7 -33 0 -30 Q 7 -33 15 -28 Q 7 -25.5 0 -28 Q -7 -25.5 -15 -28 Z" fill="${hairColor}"/>`
  }
  if (detail === 'none') {
    return `
      <ellipse cx="-25" cy="-35" rx="10" ry="5.2" fill="url(#${uid}_blush)" opacity="${is3d ? '0.65' : '0.38'}"/>
      <ellipse cx="25" cy="-35" rx="10" ry="5.2" fill="url(#${uid}_blush)" opacity="${is3d ? '0.65' : '0.38'}"/>
    `
  }
  return `
    ${airbrushBlush}
    ${!is3d ? `
      <line x1="-27.5" y1="-34.2" x2="-24.8" y2="-37" stroke="#FB7185" stroke-width="1.4" opacity="0.52" stroke-linecap="round"/>
      <line x1="-23.5" y1="-34.2" x2="-20.8" y2="-37" stroke="#FB7185" stroke-width="1.4" opacity="0.52" stroke-linecap="round"/>
      <line x1="21.5" y1="-34.2" x2="24.2" y2="-37" stroke="#FB7185" stroke-width="1.4" opacity="0.52" stroke-linecap="round"/>
      <line x1="25.5" y1="-34.2" x2="28.2" y2="-37" stroke="#FB7185" stroke-width="1.4" opacity="0.52" stroke-linecap="round"/>
    ` : ''}
  `
}

/**
 * Multi-Strand Back Hair Silhouette + Deep Neck Depth Bed (`束感` / Layered Locks).
 * Even short/bob hairstyles have a clean dark under-nape shadow bed behind the neck & ears.
 */
function getHairBackSvg(
  style: string,
  uid: string,
  hairColor: string,
  hairStroke: string,
  swayDeg: number,
  is3d: boolean,
): string {
  const deep = shadeHex(hairColor, -44)
  const midDeep = shadeHex(hairColor, -26)
  const sw = is3d ? '0' : '2.3'
  const aoAttr = is3d ? `filter="url(#${uid}_ao)"` : ''

  if (style === 'long') {
    return `
      <g transform="rotate(${(swayDeg * 0.9).toFixed(2)} 0 -66)" ${aoAttr}>
        <!-- Multi-tipped flowing waist-length locks (Left, Center, Right tapered strands) -->
        <path d="M -54 -74 C -70 -18 -72 44 -58 94 C -48 80 -42 64 -38 88 C -24 72 -14 78 0 96 C 14 78 24 72 38 88 C 42 64 48 80 58 94 C 72 44 70 -18 54 -74 Z" fill="url(#${uid}_hair)" stroke="${hairStroke}" stroke-width="${sw}" stroke-linejoin="round"/>
        <!-- Inner neck depth shadow -->
        <path d="M -40 -26 C -42 22 -34 62 -22 76 Q 0 64 22 76 C 34 62 42 22 40 -26 Z" fill="${deep}" opacity="0.52"/>
      </g>
    `
  }
  if (style === 'wavy_lob' || style === 'bob') {
    const botY = style === 'wavy_lob' ? 30 : 18
    return `
      <g transform="rotate(${(swayDeg * 0.65).toFixed(2)} 0 -64)" ${aoAttr}>
        <!-- Inward-curling layered bob cradling neck & shoulders -->
        <path d="M -53 -72 C -65 -26 -62 ${botY - 12} -44 ${botY} C -34 ${botY - 6} -24 ${botY + 3} 0 ${botY + 2} C 24 ${botY + 3} 34 ${botY - 6} 44 ${botY} C 62 ${botY - 12} 65 -26 53 -72 Z" fill="${midDeep}" stroke="${hairStroke}" stroke-width="${sw}" stroke-linejoin="round"/>
        <path d="M -36 -28 L -30 ${botY - 2} Q 0 ${botY - 8} 30 ${botY - 2} L 36 -28 Z" fill="${deep}" opacity="0.55"/>
      </g>
    `
  }
  if (style === 'twintails') {
    return `
      <g ${aoAttr}>
        <!-- Nape under-hair bed -->
        <path d="M -46 -68 C -48 -30 -40 -6 -28 2 L 28 2 C 40 -6 48 -30 46 -68 Z" fill="${deep}" stroke="${hairStroke}" stroke-width="${sw}"/>
        <!-- Left flowing multi-strand twin-tail -->
        <g transform="rotate(${(swayDeg * 1.25).toFixed(2)} -45 -86)">
          <path d="M -43 -90 C -84 -88 -102 -28 -84 44 C -74 28 -68 18 -64 48 C -48 26 -46 -12 -39 -56 Z" fill="url(#${uid}_hair)" stroke="${hairStroke}" stroke-width="${sw}" stroke-linejoin="round"/>
          <circle cx="-45" cy="-86" r="6.2" fill="${shadeHex(hairColor, 40)}" stroke="${hairStroke}" stroke-width="${is3d ? '0' : '1.6'}"/>
        </g>
        <!-- Right flowing multi-strand twin-tail -->
        <g transform="rotate(${(swayDeg * 1.25).toFixed(2)} 45 -86)">
          <path d="M 43 -90 C 84 -88 102 -28 84 44 C 74 28 68 18 64 48 C 48 26 46 -12 39 -56 Z" fill="url(#${uid}_hair)" stroke="${hairStroke}" stroke-width="${sw}" stroke-linejoin="round"/>
          <circle cx="45" cy="-86" r="6.2" fill="${shadeHex(hairColor, 40)}" stroke="${hairStroke}" stroke-width="${is3d ? '0' : '1.6'}"/>
        </g>
      </g>
    `
  }
  if (style === 'ponytail') {
    return `
      <g ${aoAttr}>
        <path d="M -45 -68 C -47 -32 -39 -8 -26 0 L 26 0 C 39 -8 47 -32 45 -68 Z" fill="${deep}" stroke="${hairStroke}" stroke-width="${sw}"/>
        <g transform="rotate(${(swayDeg * 1.3).toFixed(2)} 36 -92)">
          <path d="M 34 -96 C 84 -96 104 -32 82 34 C 72 16 66 8 62 30 C 48 10 46 -28 33 -66 Z" fill="url(#${uid}_hair)" stroke="${hairStroke}" stroke-width="${sw}" stroke-linejoin="round"/>
        </g>
      </g>
    `
  }
  // Short / Spiky / Parted Sensei still get clean nape hair behind the ears & neck!
  return `
    <path d="M -45 -66 C -48 -38 -42 -16 -30 -6 L 30 -6 C 42 -16 48 -38 45 -66 Z" fill="${deep}" stroke="${hairStroke}" stroke-width="${sw}" ${aoAttr}/>
  `
}

/**
 * Multi-Strand Front Hair v4 (`束感 / Taba-kan` + Cheek-Framing Side Locks + Ahoge + Angel Ring):
 * - Separates hair into overlapping V-tapered locks instead of a single scalloped helmet!
 * - Frames eyebrows gracefully without covering them, and tucks outer ears behind temple locks.
 */
function getHairFrontSvg(
  style: string,
  uid: string,
  hairColor: string,
  hairStroke: string,
  swayDeg: number,
  rimColor: string,
  is3d: boolean,
): string {
  if (style === 'none') return ''
  const spec = shadeHex(hairColor, is3d ? 92 : 78)
  const rootDark = shadeHex(hairColor, -45)
  const sw = is3d ? '0' : '2.2'
  const swFine = is3d ? '0' : '1.7'
  const aoAttr = is3d ? `filter="url(#${uid}_ao)"` : ''

  // Anime Zig-Zag Angel Ring (2D) vs Smooth Studio Softbox Anisotropic Sheen (3D)
  const angelRing = is3d
    ? `
      <path d="M -36 -98 C -16 -112 16 -112 36 -98 C 16 -104 -16 -104 -36 -98 Z" fill="${spec}" opacity="0.52" filter="url(#${uid}_softglow)"/>
      <ellipse cx="-14" cy="-106" rx="11" ry="3.2" transform="rotate(-12 -14 -106)" fill="#FFFFFF" opacity="0.38" filter="url(#${uid}_softglow)"/>
    `
    : `
      <path d="M -35 -95 L -24 -103 L -18 -96 L -4 -106 L 3 -98 L 18 -105 L 24 -97 L 35 -95 Q 16 -99 2 -93 L -4 -100 L -16 -92 L -23 -98 Z" fill="${spec}" opacity="0.62"/>
      <circle cx="-28" cy="-98" r="1.9" fill="#FFFFFF" opacity="0.72"/>
      <circle cx="27" cy="-98" r="1.7" fill="#FFFFFF" opacity="0.68"/>
      <path d="M -43 -104 A 48 44 0 0 1 36 -118" fill="none" stroke="${rimColor}" stroke-width="1.8" opacity="0.44" stroke-linecap="round"/>
    `

  // Bouncy spring-delayed Ahoge (アホ毛) antenna strand on crown
  const ahoge = (offsetX = 2, height = 18) => `
    <g transform="rotate(${(swayDeg * 1.45).toFixed(2)} ${offsetX} -128)">
      <path d="M ${offsetX - 3} -127 C ${offsetX - 8} ${-127 - height} ${offsetX + 12} ${-131 - height} ${offsetX + 16} ${-118 - height * 0.45} C ${offsetX + 9} ${-124 - height * 0.65} ${offsetX + 1} -124 ${offsetX + 2} -127 Z" fill="url(#${uid}_hair_strand)" stroke="${hairStroke}" stroke-width="${swFine}" stroke-linejoin="round"/>
    </g>
  `

  // Layered cheek-framing temple locks (`姫カット` / side wisps) that naturally tuck the ears
  const cheekLocks = (lenY: number, flare = 6) => `
    <g transform="rotate(${(swayDeg * 0.85).toFixed(2)} -44 -74)" ${aoAttr}>
      <path d="M -51 -80 C ${-57 - flare * 0.4} -44 ${-54 - flare * 0.3} ${lenY - 16} -39 ${lenY + 6} C -35 ${lenY - 12} -37 -32 -39 -68 Z" fill="url(#${uid}_hair_strand)" stroke="${hairStroke}" stroke-width="${sw}" stroke-linejoin="round"/>
      ${!is3d ? `<path d="M -46 -58 C -48 -30 -46 ${lenY - 18} -41 ${lenY - 4}" fill="none" stroke="${rootDark}" stroke-width="1.2" opacity="0.45" stroke-linecap="round"/>` : ''}
    </g>
    <g transform="rotate(${(swayDeg * 0.85).toFixed(2)} 44 -74)" ${aoAttr}>
      <path d="M 51 -80 C ${57 + flare * 0.4} -44 ${54 + flare * 0.3} ${lenY - 16} 39 ${lenY + 6} C 35 ${lenY - 12} 37 -32 39 -68 Z" fill="url(#${uid}_hair_strand)" stroke="${hairStroke}" stroke-width="${sw}" stroke-linejoin="round"/>
      ${!is3d ? `<path d="M 46 -58 C 48 -30 46 ${lenY - 18} 41 ${lenY - 4}" fill="none" stroke="${rootDark}" stroke-width="1.2" opacity="0.45" stroke-linecap="round"/>` : ''}
    </g>
  `

  // Multi-strand feathered feminine/VTuber bangs (5 distinct V-tapered locks framing brows cleanly!)
  const featheredAnimeBangs = `
    <g ${aoAttr}>
      <!-- Voluminous Crown Dome with subtle center part -->
      <path d="M -52 -72 C -57 -115 -31 -132 -2 -131 L 0 -127 L 2 -131 C 31 -132 57 -115 52 -72 C 45 -84 39 -75 35 -71 C 30 -88 23 -86 17 -74 C 12 -90 6 -86 1 -68 C -5 -86 -12 -90 -17 -74 C -23 -86 -30 -88 -35 -71 C -39 -75 -45 -84 -52 -72 Z" fill="url(#${uid}_hair)" stroke="${hairStroke}" stroke-width="${sw}" stroke-linejoin="round"/>
      <!-- Overlapping Center & Side Tapered Accent Locks (束感) -->
      <path d="M -26 -108 C -29 -92 -25 -79 -17 -73 C -15 -84 -15 -96 -17 -108" fill="url(#${uid}_hair_strand)" stroke="${hairStroke}" stroke-width="${swFine}" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M 26 -108 C 29 -92 25 -79 17 -73 C 15 -84 15 -96 17 -108" fill="url(#${uid}_hair_strand)" stroke="${hairStroke}" stroke-width="${swFine}" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M -7 -112 C -7 -94 -4 -78 0 -67 C 4 -78 7 -94 7 -112" fill="url(#${uid}_hair_strand)" stroke="${hairStroke}" stroke-width="${swFine}" stroke-linecap="round" stroke-linejoin="round"/>
      <!-- Crown Parting Depth Crease -->
      <path d="M 0 -128 L 0 -114" stroke="${rootDark}" stroke-width="2" opacity="0.55" stroke-linecap="round"/>
    </g>
  `

  if (style === 'long' || style === 'twintails') {
    return `
      ${cheekLocks(34, 7)}
      ${featheredAnimeBangs}
      ${ahoge(1, 19)}
      ${angelRing}
    `
  }
  if (style === 'bob' || style === 'wavy_lob' || style === 'ponytail') {
    return `
      ${cheekLocks(style === 'wavy_lob' ? 22 : 12, 5)}
      ${featheredAnimeBangs}
      ${ahoge(-2, 16)}
      ${angelRing}
    `
  }
  if (style === 'parted_sensei') {
    // Refined 7:3 swept intellectual bangs (opens left forehead, sweeps graceful layered strands right)
    return `
      ${cheekLocks(-16, 2)}
      <g ${aoAttr}>
        <path d="M -49 -70 C -54 -113 -28 -130 2 -130 C 31 -130 54 -113 49 -70 C 42 -84 35 -75 29 -72 C 21 -88 12 -86 3 -73 C -6 -92 -17 -96 -25 -82 C -32 -91 -40 -82 -49 -70 Z" fill="url(#${uid}_hair)" stroke="${hairStroke}" stroke-width="${sw}" stroke-linejoin="round"/>
        <path d="M -18 -115 C -10 -97 2 -81 14 -72 C 9 -88 2 -102 -6 -115" fill="url(#${uid}_hair_strand)" stroke="${hairStroke}" stroke-width="${swFine}" stroke-linejoin="round"/>
        <path d="M -18 -127 L -14 -112" stroke="${rootDark}" stroke-width="2" opacity="0.55" stroke-linecap="round"/>
      </g>
      ${ahoge(-12, 13)}
      ${angelRing}
    `
  }
  if (style === 'spiky') {
    // Modern airy textured anime male hair (Shinkai / modern VTuber male — zero cartoon jagged crown!)
    return `
      ${cheekLocks(-14, 3)}
      <g ${aoAttr}>
        <path d="M -49 -68 C -56 -96 -52 -115 -35 -124 L -39 -132 L -24 -128 C -12 -136 6 -137 18 -130 L 29 -136 L 27 -125 C 44 -118 55 -98 49 -68 C 41 -83 34 -76 27 -73 C 20 -89 13 -85 5 -72 C -2 -89 -9 -85 -16 -73 C -24 -88 -32 -84 -39 -73 C -43 -78 -46 -74 -49 -68 Z" fill="url(#${uid}_hair)" stroke="${hairStroke}" stroke-width="${sw}" stroke-linejoin="round"/>
        <path d="M -12 -114 C -10 -95 -5 -80 2 -71 C 5 -85 4 -100 0 -114" fill="url(#${uid}_hair_strand)" stroke="${hairStroke}" stroke-width="${swFine}" stroke-linejoin="round"/>
        <path d="M 15 -112 C 19 -96 22 -82 26 -73" fill="none" stroke="${hairStroke}" stroke-width="${swFine}" stroke-linecap="round"/>
      </g>
      ${angelRing}
    `
  }
  // 'short' clean modern layered unisex cut
  return `
    ${cheekLocks(-10, 2)}
    <g ${aoAttr}>
      <path d="M -50 -70 C -55 -114 -29 -130 0 -130 C 29 -130 55 -114 50 -70 C 42 -84 35 -76 28 -74 C 21 -89 13 -86 5 -74 C -2 -90 -10 -86 -17 -74 C -25 -88 -34 -84 -41 -73 C -45 -78 -47 -74 -50 -70 Z" fill="url(#${uid}_hair)" stroke="${hairStroke}" stroke-width="${sw}" stroke-linejoin="round"/>
      <path d="M -9 -110 C -8 -94 -4 -80 1 -72 C 5 -82 6 -96 5 -110" fill="url(#${uid}_hair_strand)" stroke="${hairStroke}" stroke-width="${swFine}" stroke-linejoin="round"/>
    </g>
    ${ahoge(0, 14)}
    ${angelRing}
  `
}

/**
 * Sculpted Tapered Eyebrows (delicate filled crescent paths, never blunt sticks!).
 */
function getBrowsSvg(emotion: Emotion, hairColor: string, lift = 0): string {
  const fill = shadeHex(hairColor, -32)
  const y = -68.5 - lift
  if (emotion === 'angry') {
    return `
      <path d="M -31 ${y - 3.5} Q -20 ${y + 0.5} -10 ${y + 4.2} Q -20 ${y + 2.5} -31 ${y - 1.2} Z" fill="${fill}"/>
      <path d="M 31 ${y - 3.5} Q 20 ${y + 0.5} 10 ${y + 4.2} Q 20 ${y + 2.5} 31 ${y - 1.2} Z" fill="${fill}"/>
    `
  }
  if (emotion === 'worried') {
    return `
      <path d="M -31 ${y + 3.5} Q -20 ${y + 0.8} -10 ${y - 3.2} Q -20 ${y - 1.2} -31 ${y + 1.5} Z" fill="${fill}"/>
      <path d="M 31 ${y + 3.5} Q 20 ${y + 0.8} 10 ${y - 3.2} Q 20 ${y - 1.2} 31 ${y + 1.5} Z" fill="${fill}"/>
    `
  }
  if (emotion === 'surprised') {
    return `
      <path d="M -30 ${y - 3} Q -20 ${y - 10} -10 ${y - 3} Q -20 ${y - 7.2} -30 ${y - 1.2} Z" fill="${fill}"/>
      <path d="M 10 ${y - 3} Q 20 ${y - 10} 30 ${y - 3} Q 20 ${y - 7.2} 10 ${y - 1.2} Z" fill="${fill}"/>
    `
  }
  if (emotion === 'serious' || emotion === 'thinking') {
    return `
      <path d="M -30 ${y - 0.5} L -10 ${y + 1.5} L -10 ${y + 3.3} L -30 ${y + 1.2} Z" fill="${fill}"/>
      <path d="M 10 ${y} Q 20 ${y - 4.2} 30 ${y} Q 20 ${y - 1.8} 10 ${y + 1.8} Z" fill="${fill}"/>
    `
  }
  const hLift = emotion === 'happy' ? -2.0 : 0
  return `
    <path d="M -30.5 ${y + 1.2 + hLift} Q -20 ${y - 5.0 + hLift} -10 ${y + 0.8 + hLift} Q -20 ${y - 2.4 + hLift} -30.5 ${y + 2.6 + hLift} Z" fill="${fill}"/>
    <path d="M 10 ${y + 0.8 + hLift} Q 20 ${y - 5.0 + hLift} 30.5 ${y + 1.2 + hLift} Q 20 ${y - 2.4 + hLift} 10 ${y + 2.6 + hLift} Z" fill="${fill}"/>
  `
}

/**
 * Golden-Ratio Anime (2D) & Acrylic Dome (3D) Eyes v4 at `cy = -48.5`:
 * - Sculpted variable-thickness filled upper eyelash crescent with winged outer flick
 * - Multi-ring jewel iris (2D) OR curved studio softbox glass reflection (3D)
 */
function getEyesV4Svg(
  uid: string,
  emotion: Emotion,
  eyeOpenness: number,
  eyeColor: string,
  hairColor: string,
  style: 'anime' | 'round' = 'anime',
  browLift = 0,
  gazeX = 0,
  gazeY = 0,
  joyClosedSmile = false,
  is3d = false,
): string {
  const lashColor = is3d ? '#1F1629' : '#24152B'
  const glowColor = shadeHex(eyeColor, 92)
  const limbalColor = shadeHex(eyeColor, -68)
  const eyeCy = -48.5

  if (joyClosedSmile) {
    return `
      <path d="M -31 ${eyeCy + 2} Q -20.5 ${eyeCy - 9.5} -10 ${eyeCy + 2}" fill="none" stroke="${lashColor}" stroke-width="3.6" stroke-linecap="round"/>
      <path d="M 10 ${eyeCy + 2} Q 20.5 ${eyeCy - 9.5} 31 ${eyeCy + 2}" fill="none" stroke="${lashColor}" stroke-width="3.6" stroke-linecap="round"/>
    `
  }

  if (eyeOpenness <= 0.12) {
    return `
      <path d="M -31 ${eyeCy + 1.5} Q -20.5 ${eyeCy + 6.8} -10 ${eyeCy + 1.5}" fill="none" stroke="${lashColor}" stroke-width="3.3" stroke-linecap="round"/>
      <path d="M 10 ${eyeCy + 1.5} Q 20.5 ${eyeCy + 6.8} 31 ${eyeCy + 1.5}" fill="none" stroke="${lashColor}" stroke-width="3.3" stroke-linecap="round"/>
    `
  }

  if (style === 'round') {
    const ry = (8.8 * eyeOpenness).toFixed(2)
    return `
      <ellipse cx="${(-20 + gazeX * 0.6).toFixed(1)}" cy="${eyeCy}" rx="7.5" ry="${ry}" fill="${lashColor}"/>
      <ellipse cx="${(-20 + gazeX * 0.8).toFixed(1)}" cy="${eyeCy + 0.8}" rx="5.4" ry="${(6.4 * eyeOpenness).toFixed(2)}" fill="url(#${uid}_iris)"/>
      <circle cx="${(-22.2 + gazeX * 0.8).toFixed(1)}" cy="${eyeCy - 2.6}" r="2.6" fill="#FFFFFF"/>
      <ellipse cx="${(20 + gazeX * 0.6).toFixed(1)}" cy="${eyeCy}" rx="7.5" ry="${ry}" fill="${lashColor}"/>
      <ellipse cx="${(20 + gazeX * 0.8).toFixed(1)}" cy="${eyeCy + 0.8}" rx="5.4" ry="${(6.4 * eyeOpenness).toFixed(2)}" fill="url(#${uid}_iris)"/>
      <circle cx="${(17.8 + gazeX * 0.8).toFixed(1)}" cy="${eyeCy - 2.6}" r="2.6" fill="#FFFFFF"/>
    `
  }

  const surpriseBoost = emotion === 'surprised' ? 1.10 : 1.0
  const effOpen = Math.min(1.10, eyeOpenness * surpriseBoost)
  const topPeak = -13.8 * effOpen + 3.2 * (1 - effOpen)
  const topEdge = -2.6 * effOpen + 2.4 * (1 - effOpen)
  const botPeak = emotion === 'happy' ? 7.2 : 11.4
  const botEdge = emotion === 'happy' ? 4.4 : 5.6

  const renderSingleEye = (cx: number, isLeft: boolean) => {
    const clipId = `${uid}_eyec_${isLeft ? 'L' : 'R'}`
    const wDir = isLeft ? -1 : 1
    const lidPath = `M -12 ${topEdge.toFixed(2)} Q 0 ${topPeak.toFixed(2)} 12 ${topEdge.toFixed(2)} L 11.2 ${botEdge.toFixed(2)} Q 0 ${botPeak.toFixed(2)} -11.2 ${botEdge.toFixed(2)} Z`

    // Sculpted filled crescent upper lash (thicker toward outer arch, tapering cleanly inward)
    const lashOuterTop = topPeak - 2.9
    const lashPath = `
      M ${(-11.8 * wDir).toFixed(1)} ${(topEdge + 0.6).toFixed(2)}
      Q 0 ${topPeak.toFixed(2)} ${(12.0 * wDir).toFixed(1)} ${(topEdge + 0.4).toFixed(2)}
      L ${(14.6 * wDir).toFixed(1)} ${(topEdge - 3.0).toFixed(2)}
      Q ${(12.4 * wDir).toFixed(1)} ${(topEdge - 2.1).toFixed(2)} ${(10.8 * wDir).toFixed(1)} ${(topEdge - 1.8).toFixed(2)}
      Q ${(1.5 * wDir).toFixed(1)} ${lashOuterTop.toFixed(2)} ${(-11.8 * wDir).toFixed(1)} ${(topEdge - 0.6).toFixed(2)}
      Z
    `

    return `
      <g transform="translate(${cx}, ${eyeCy})">
        <clipPath id="${clipId}">
          <path d="${lidPath}"/>
        </clipPath>

        <!-- Double-eyelid fold / 3D orbital crease -->
        <path d="M -9.2 ${(topPeak * 0.78 - 3.2).toFixed(2)} Q 0 ${(topPeak * 0.86 - 4.4).toFixed(2)} 9.2 ${(topPeak * 0.78 - 3.2).toFixed(2)}" fill="none" stroke="${is3d ? '#573B35' : '#855E57'}" stroke-width="${is3d ? '1.8' : '1.25'}" stroke-linecap="round" opacity="${(0.56 * eyeOpenness).toFixed(2)}"/>

        <g clip-path="url(#${clipId})">
          <rect x="-14" y="-15" width="28" height="30" fill="${is3d ? '#F8FAFC' : '#FFFFFF'}"/>
          <!-- Upper-lid cast shadow across sclera & top of iris -->
          <path d="M -14 -15 L 14 -15 L 14 ${(topEdge + 2.8).toFixed(2)} Q 0 ${(topPeak + 6.8).toFixed(2)} -14 ${(topEdge + 2.8).toFixed(2)} Z" fill="${is3d ? '#94A3B8' : '#CBD5E1'}" opacity="${is3d ? '0.46' : '0.54'}"/>

          <!-- Jewel Iris / 3D Acrylic Eye Dome -->
          <g transform="translate(${gazeX.toFixed(2)}, ${gazeY.toFixed(2)})">
            <ellipse cx="0" cy="0.8" rx="8.4" ry="9.8" fill="${limbalColor}"/>
            <ellipse cx="0" cy="1.0" rx="7.5" ry="8.9" fill="url(#${uid}_iris)"/>
            <path d="M -5.2 4.6 Q 0 9.2 5.2 4.6 Q 0 7.0 -5.2 4.6 Z" fill="${glowColor}" opacity="0.82"/>
            <ellipse cx="0" cy="0.7" rx="3.5" ry="4.4" fill="#090D1A"/>
            <circle cx="0" cy="2.8" r="1.5" fill="${glowColor}" opacity="0.58"/>
            ${is3d ? `
              <!-- 3D Curved Studio Softbox Window Reflection + Rim Specular -->
              <path d="M -5.4 -4.6 C -3.5 -6.8 0.2 -6.6 1.2 -4.2 C -1.2 -3.4 -3.6 -2.6 -5.4 -4.6 Z" fill="#FFFFFF" opacity="0.96"/>
              <circle cx="3.6" cy="3.8" r="1.75" fill="#FFFFFF" opacity="0.92"/>
              <path d="M -5.8 2.8 A 6.8 7.5 0 0 0 5.4 3.4" fill="none" stroke="#FFFFFF" stroke-width="1.1" opacity="0.36" stroke-linecap="round"/>
            ` : `
              <!-- Crisp Dual Anime Starlight Catchlights -->
              <ellipse cx="-3.4" cy="-3.5" rx="3.1" ry="2.5" transform="rotate(-16 -3.4 -3.5)" fill="#FFFFFF"/>
              <circle cx="3.5" cy="3.8" r="1.6" fill="#FFFFFF" opacity="0.95"/>
              <circle cx="3.8" cy="-3.4" r="0.95" fill="#FFFFFF" opacity="0.85"/>
            `}
          </g>
        </g>

        <!-- Sculpted Tapered Upper Eyelash & Lower Lash Hint -->
        <path d="${lashPath}" fill="${lashColor}"/>
        <path d="M -5.6 ${(botPeak * 0.83).toFixed(2)} Q 0 ${(botPeak * 0.95).toFixed(2)} 5.6 ${(botPeak * 0.83).toFixed(2)}" fill="none" stroke="#6E4642" stroke-width="${emotion === 'happy' ? '2.0' : '1.3'}" stroke-linecap="round" opacity="0.78"/>
      </g>
    `
  }

  // Note: Brows are rendered separately OVER bangs at subtle anime translucency so expressions are 100% readable!
  void hairColor
  void browLift
  return `${renderSingleEye(-20.5, true)}${renderSingleEye(20.5, false)}`
}

/**
 * Refined Golden-Ratio Mouth & 6-Viseme Japanese A-I-U-E-O Lip-Sync at `y = -21.5`.
 */
function getVisemeMouthV4Svg(
  uid: string,
  emotion: Emotion,
  viseme: VisemeShape,
  smoothAmp: number,
  isMascot = false,
  is3d = false,
): string {
  const lipLine = is3d ? '#6D2E32' : '#5C2626'
  const lipGloss = '#FDA4AF'
  const baseY = -21.5

  if (viseme === 'closed') {
    if (isMascot) {
      return `<path d="M -9 ${baseY - 1.5} Q -4.5 ${baseY + 4} 0 ${baseY - 0.5} Q 4.5 ${baseY + 4} 9 ${baseY - 1.5}" fill="none" stroke="${lipLine}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`
    }
    if (emotion === 'worried') {
      return `<path d="M -7 ${baseY + 2} Q 0 ${baseY - 2} 7 ${baseY + 2}" fill="none" stroke="${lipLine}" stroke-width="2.1" stroke-linecap="round"/>`
    }
    if (emotion === 'thinking') {
      return `<path d="M -6.5 ${baseY + 0.5} Q -2 ${baseY - 1.5} 1.5 ${baseY + 0.8} Q 4.5 ${baseY + 2.2} 7 ${baseY - 0.5}" fill="none" stroke="${lipLine}" stroke-width="2.1" stroke-linecap="round"/>`
    }
    if (emotion === 'angry' || emotion === 'serious') {
      return `<path d="M -7 ${baseY + 0.4} Q 0 ${baseY - 0.8} 7 ${baseY + 0.6}" fill="none" stroke="${lipLine}" stroke-width="2.1" stroke-linecap="round"/>`
    }
    if (emotion === 'happy') {
      return `
        <path d="M -8.6 ${baseY - 1.2} Q 0 ${baseY + 4.8} 8.6 ${baseY - 1.2}" fill="none" stroke="${lipLine}" stroke-width="2.2" stroke-linecap="round"/>
        <ellipse cx="0" cy="${baseY + 3.4}" rx="3.6" ry="1.2" fill="${lipGloss}" opacity="${is3d ? '0.62' : '0.42'}"/>
      `
    }
    // Warm, approachable anime broken-line smile (2D) or sculpted 3D lip smile (3D)
    return is3d
      ? `
        <path d="M -7.6 ${baseY - 0.6} Q 0 ${baseY + 3.2} 7.6 ${baseY - 0.6}" fill="none" stroke="${lipLine}" stroke-width="2.2" stroke-linecap="round"/>
        <ellipse cx="0" cy="${baseY + 2.5}" rx="3.8" ry="1.3" fill="${lipGloss}" opacity="0.58"/>
      `
      : `
        <path d="M -7.6 ${baseY - 0.6} Q -2.2 ${baseY + 2.4} -0.7 ${baseY + 2.1} M 0.8 ${baseY + 2.1} Q 2.3 ${baseY + 2.4} 7.6 ${baseY - 0.6}" fill="none" stroke="${lipLine}" stroke-width="2.1" stroke-linecap="round"/>
        <ellipse cx="0" cy="${baseY + 3.0}" rx="3.2" ry="1.0" fill="${lipGloss}" opacity="0.40"/>
      `
  }

  const boost = 0.82 + smoothAmp * 0.34
  if (viseme === 'U') {
    const rx = (3.8 * boost).toFixed(1)
    const ry = (4.4 * boost).toFixed(1)
    return `
      <ellipse cx="0" cy="${baseY + 0.5}" rx="${rx}" ry="${ry}" fill="url(#${uid}_oral)" stroke="${lipLine}" stroke-width="1.9"/>
      <ellipse cx="0" cy="${baseY + 2.2}" rx="${(2.1 * boost).toFixed(1)}" ry="1.3" fill="#FB7185"/>
    `
  }

  if (viseme === 'O') {
    const rx = (5.6 * boost).toFixed(1)
    const ry = (7.2 * boost).toFixed(1)
    return `
      <ellipse cx="0" cy="${baseY + 1.5}" rx="${rx}" ry="${ry}" fill="url(#${uid}_oral)" stroke="${lipLine}" stroke-width="2.0"/>
      <path d="M -3.5 ${(baseY - 3.8).toFixed(1)} Q 0 ${(baseY - 3.0).toFixed(1)} 3.5 ${(baseY - 3.8).toFixed(1)}" stroke="#FFFFFF" stroke-width="1.9" stroke-linecap="round"/>
      <ellipse cx="0" cy="${(baseY + 5.2).toFixed(1)}" rx="${(3.5 * boost).toFixed(1)}" ry="2.2" fill="#FB7185"/>
    `
  }

  if (viseme === 'I') {
    const w = 8.8 * boost
    const h = 5.6 * boost
    const topY = baseY - 2.0
    const botY = topY + h
    return `
      <g>
        <path d="M ${(-w).toFixed(1)} ${topY.toFixed(1)} Q 0 ${(topY - 0.8).toFixed(1)} ${w.toFixed(1)} ${topY.toFixed(1)} Q ${(w * 0.86).toFixed(1)} ${botY.toFixed(1)} 0 ${(botY + 0.7).toFixed(1)} Q ${(-w * 0.86).toFixed(1)} ${botY.toFixed(1)} ${(-w).toFixed(1)} ${topY.toFixed(1)} Z" fill="url(#${uid}_oral)" stroke="${lipLine}" stroke-width="1.9"/>
        <path d="M ${(-w * 0.76).toFixed(1)} ${(topY + 0.7).toFixed(1)} L ${(w * 0.76).toFixed(1)} ${(topY + 0.7).toFixed(1)} L ${(w * 0.66).toFixed(1)} ${(topY + 2.9).toFixed(1)} L ${(-w * 0.66).toFixed(1)} ${(topY + 2.9).toFixed(1)} Z" fill="#FFFFFF"/>
        <ellipse cx="0" cy="${(botY - 0.8).toFixed(1)}" rx="${(w * 0.5).toFixed(1)}" ry="1.5" fill="#FB7185"/>
      </g>
    `
  }

  const isWideA = viseme === 'A'
  const w = (isWideA ? 8.4 : 7.4) * boost
  const h = (isWideA ? 10.4 : 7.6) * boost
  const topY = isMascot ? baseY - 2.8 : baseY - 2.2
  const botY = topY + h
  const clipM = `${uid}_mclip_${viseme}`

  return `
    <g>
      <clipPath id="${clipM}">
        <path d="M ${(-w).toFixed(1)} ${topY.toFixed(1)} Q 0 ${(topY - 1.1).toFixed(1)} ${w.toFixed(1)} ${topY.toFixed(1)} C ${(w * 0.94).toFixed(1)} ${botY.toFixed(1)} ${(-w * 0.94).toFixed(1)} ${botY.toFixed(1)} ${(-w).toFixed(1)} ${topY.toFixed(1)} Z"/>
      </clipPath>
      <g clip-path="url(#${clipM})">
        <rect x="${(-w - 2).toFixed(1)}" y="${(topY - 2).toFixed(1)}" width="${(w * 2 + 4).toFixed(1)}" height="${(h + 5).toFixed(1)}" fill="url(#${uid}_oral)"/>
        <rect x="${(-w * 0.70).toFixed(1)}" y="${(topY - 0.5).toFixed(1)}" width="${(w * 1.40).toFixed(1)}" height="2.9" rx="1.2" fill="#FFFFFF"/>
        <ellipse cx="0" cy="${(botY + 0.4).toFixed(1)}" rx="${(w * 0.66).toFixed(1)}" ry="${(h * 0.48).toFixed(1)}" fill="#FB7185"/>
      </g>
      <path d="M ${(-w - 0.3).toFixed(1)} ${topY.toFixed(1)} Q 0 ${(topY - 1.2).toFixed(1)} ${(w + 0.3).toFixed(1)} ${topY.toFixed(1)}" fill="none" stroke="${lipLine}" stroke-width="2.1" stroke-linecap="round"/>
      <path d="M ${(-w * 0.82).toFixed(1)} ${(topY + 2).toFixed(1)} C ${(-w * 0.80).toFixed(1)} ${botY.toFixed(1)} ${(w * 0.80).toFixed(1)} ${botY.toFixed(1)} ${(w * 0.82).toFixed(1)} ${(topY + 2).toFixed(1)}" fill="none" stroke="${lipLine}" stroke-width="1.35" opacity="0.68" stroke-linecap="round"/>
    </g>
  `
}

function getAccessorySvg(acc: string, accent: string, hairColor: string): string {
  const parts: string[] = []
  if (acc === 'glasses') {
    parts.push(
      '<rect x="-34.5" y="-59.5" width="26.5" height="20" rx="8.5" fill="rgba(255,255,255,0.15)" stroke="#1E293B" stroke-width="2.3"/>',
      '<rect x="8" y="-59.5" width="26.5" height="20" rx="8.5" fill="rgba(255,255,255,0.15)" stroke="#1E293B" stroke-width="2.3"/>',
      '<path d="M -8 -50.5 Q 0 -53.5 8 -50.5" fill="none" stroke="#1E293B" stroke-width="2.1"/>',
      '<line x1="-29" y1="-55.5" x2="-22" y2="-57.5" stroke="#FFFFFF" stroke-width="1.6" opacity="0.72" stroke-linecap="round"/>',
      '<line x1="13" y1="-55.5" x2="20" y2="-57.5" stroke="#FFFFFF" stroke-width="1.6" opacity="0.72" stroke-linecap="round"/>',
    )
  }
  if (acc === 'headphones') {
    parts.push(
      '<path d="M -54 -58 A 54 58 0 0 1 54 -58" fill="none" stroke="#1E293B" stroke-width="7"/>',
      `<path d="M -51 -61 A 51 55 0 0 1 51 -61" fill="none" stroke="${accent}" stroke-width="2.2"/>`,
      '<rect x="-62" y="-70" width="13" height="31" rx="6.5" fill="#1E293B" stroke="#0F172A" stroke-width="2.2"/>',
      `<circle cx="-55.5" cy="-54.5" r="3.5" fill="${accent}"/>`,
      '<rect x="49" y="-70" width="13" height="31" rx="6.5" fill="#1E293B" stroke="#0F172A" stroke-width="2.2"/>',
      `<circle cx="55.5" cy="-54.5" r="3.5" fill="${accent}"/>`,
    )
  }
  if (acc === 'tie') {
    parts.push(`<polygon points="0,4 -7,52 0,68 7,52" fill="${accent}" stroke="#1E293B" stroke-width="1.9"/>`)
  }
  if (acc === 'bowtie') {
    parts.push(
      `<polygon points="-16,-1 0,9 -16,19" fill="${accent}" stroke="#1E293B" stroke-width="1.9" stroke-linejoin="round"/>`,
      `<polygon points="16,-1 0,9 16,19" fill="${accent}" stroke="#1E293B" stroke-width="1.9" stroke-linejoin="round"/>`,
      `<circle cx="0" cy="9" r="5" fill="${shadeHex(accent, 22)}" stroke="#1E293B" stroke-width="1.8"/>`,
    )
  }
  if (acc === 'ribbon') {
    parts.push(
      `<polygon points="28,-112 50,-124 45,-98" fill="${accent}" stroke="#334155" stroke-width="1.9" stroke-linejoin="round"/>`,
      `<polygon points="28,-112 7,-125 13,-100" fill="${accent}" stroke="#334155" stroke-width="1.9" stroke-linejoin="round"/>`,
      '<circle cx="28" cy="-112" r="4.8" fill="#FFFFFF" stroke="#334155" stroke-width="1.8"/>',
    )
  }
  if (acc === 'hat') {
    parts.push(
      '<ellipse cx="0" cy="-121" rx="53" ry="8.5" fill="#1E293B" stroke="#0F172A" stroke-width="2.3"/>',
      `<path d="M -33 -122 L -26 -152 L 26 -152 L 33 -122 Z" fill="${hairColor}" stroke="#0F172A" stroke-width="2.3"/>`,
      `<rect x="-30" y="-131" width="60" height="6.5" fill="${accent}"/>`,
    )
  }
  return parts.join('')
}

/**
 * Tailored Tapered Sleeve + Crisp White Shirt Cuff + Sculpted Gesturing Hand v4
 * Replaces the uniform 20px sausage polyline with real tapered blazer/coat sleeves,
 * white shirt cuffs, slender wrists, and expressive pointing/open/gripping hands!
 */
function renderTailoredArmSvg(opts: {
  sx: number
  sy: number
  upperLen: number
  foreLen: number
  shoulderDeg: number
  elbowDeg: number
  sleeveColor: string
  sleeveStroke: string
  skinColor: string
  skinStroke: string
  handPose: 'point' | 'open' | 'rest'
  is3d: boolean
  uid: string
  propSvgBuilder?: (wx: number, wy: number) => string
}): string {
  const rad1 = (opts.shoulderDeg * Math.PI) / 180
  const dx1 = Math.sin(rad1)
  const dy1 = Math.cos(rad1)
  const nx1 = dy1
  const ny1 = -dx1
  const ex = opts.sx + dx1 * opts.upperLen
  const ey = opts.sy + dy1 * opts.upperLen

  const rad2 = ((opts.shoulderDeg + opts.elbowDeg) * Math.PI) / 180
  const dx2 = Math.sin(rad2)
  const dy2 = Math.cos(rad2)
  const nx2 = dy2
  const ny2 = -dx2
  const wx = ex + dx2 * opts.foreLen
  const wy = ey + dy2 * opts.foreLen

  // Tapered widths: shoulder 9.8 -> elbow 8.0 -> cuff 6.4
  const wS = 9.8
  const wE = 8.0
  const wW = 6.4

  const upperPoly = [
    `${(opts.sx + nx1 * wS).toFixed(1)},${(opts.sy + ny1 * wS).toFixed(1)}`,
    `${(ex + nx1 * wE).toFixed(1)},${(ey + ny1 * wE).toFixed(1)}`,
    `${(ex - nx1 * wE).toFixed(1)},${(ey - ny1 * wE).toFixed(1)}`,
    `${(opts.sx - nx1 * wS).toFixed(1)},${(opts.sy - ny1 * wS).toFixed(1)}`,
  ].join(' ')

  const forePoly = [
    `${(ex + nx2 * wE).toFixed(1)},${(ey + ny2 * wE).toFixed(1)}`,
    `${(wx + nx2 * wW).toFixed(1)},${(wy + ny2 * wW).toFixed(1)}`,
    `${(wx - nx2 * wW).toFixed(1)},${(wy - ny2 * wW).toFixed(1)}`,
    `${(ex - nx2 * wE).toFixed(1)},${(ey - ny2 * wE).toFixed(1)}`,
  ].join(' ')

  const swSleeve = opts.is3d ? '0' : '2.2'
  const swSkin = opts.is3d ? '0' : '2.0'
  const aoAttr = opts.is3d ? `filter="url(#${opts.uid}_ao)"` : ''
  const cuffDeg = -((opts.shoulderDeg + opts.elbowDeg))
  const handX = wx + dx2 * 6.2
  const handY = wy + dy2 * 6.2
  const seamCoverX = opts.sx - Math.sign(opts.sx || 1) * 3.0
  const propSvg = opts.propSvgBuilder ? opts.propSvgBuilder(handX, handY) : ''

  let handShape = ''
  if (opts.handPose === 'point' && !propSvg) {
    // Expressive pointing presenter hand (extended index finger + folded fingers + thumb)
    handShape = `
      <g transform="translate(${handX.toFixed(1)}, ${handY.toFixed(1)}) rotate(${(cuffDeg + 180).toFixed(1)})">
        <path d="M -5.8 -4.0 L -5.2 4.5 C -5.0 7.2 -2.8 7.5 -2.4 5.2 L -1.8 14.5 C -1.5 17.5 1.6 17.5 1.8 14.5 L 2.2 6.4 C 4.8 7.2 6.8 5.2 6.4 1.5 C 6.2 -2.2 4.2 -5.0 0 -5.2 C -3.4 -5.2 -5.4 -4.8 -5.8 -4.0 Z" fill="url(#${opts.uid}_skin)" stroke="${opts.skinStroke}" stroke-width="${swSkin}" stroke-linejoin="round"/>
      </g>
    `
  } else if (opts.handPose === 'open' || opts.handPose === 'point') {
    handShape = `
      <g transform="translate(${handX.toFixed(1)}, ${handY.toFixed(1)}) rotate(${(cuffDeg + 180).toFixed(1)})">
        <path d="M -6.4 -3.2 C -8.6 1.2 -6.8 6.8 -3.2 5.4 C -1.8 11.2 4.8 11.4 6.6 5.2 C 8.0 0.4 5.6 -4.6 0 -5.0 C -3.8 -5.0 -5.6 -4.4 -6.4 -3.2 Z" fill="url(#${opts.uid}_skin)" stroke="${opts.skinStroke}" stroke-width="${swSkin}" stroke-linejoin="round"/>
      </g>
      ${propSvg}
      ${propSvg ? `
        <g transform="translate(${handX.toFixed(1)}, ${handY.toFixed(1)}) rotate(${(cuffDeg + 180).toFixed(1)})">
          <ellipse cx="-3.0" cy="1.5" rx="3.0" ry="4.2" transform="rotate(-16 -3.0 1.5)" fill="url(#${opts.uid}_skin)" stroke="${opts.skinStroke}" stroke-width="${opts.is3d ? '0' : '1.7'}"/>
        </g>
      ` : ''}
    `
  } else {
    handShape = `
      ${propSvg}
      <g transform="translate(${handX.toFixed(1)}, ${handY.toFixed(1)}) rotate(${cuffDeg.toFixed(1)})">
        <ellipse cx="0" cy="1" rx="6.2" ry="7.4" fill="url(#${opts.uid}_skin)" stroke="${opts.skinStroke}" stroke-width="${swSkin}"/>
      </g>
    `
  }

  return `
    <g ${aoAttr}>
      <!-- Tapered Upper Sleeve, Elbow Joint & Forearm Sleeve -->
      <polygon points="${upperPoly}" fill="${opts.sleeveColor}" stroke="${opts.sleeveStroke}" stroke-width="${swSleeve}" stroke-linejoin="round"/>
      <circle cx="${ex.toFixed(1)}" cy="${ey.toFixed(1)}" r="${(wE - 0.2).toFixed(1)}" fill="${opts.sleeveColor}"/>
      <polygon points="${forePoly}" fill="${opts.sleeveColor}" stroke="${opts.sleeveStroke}" stroke-width="${swSleeve}" stroke-linejoin="round"/>
      <!-- Seamless Shoulder Blend into Torso -->
      <ellipse cx="${seamCoverX.toFixed(1)}" cy="${opts.sy.toFixed(1)}" rx="8.0" ry="10.2" fill="${opts.sleeveColor}"/>
      <!-- Crisp White Inner Shirt Cuff -->
      <g transform="translate(${wx.toFixed(1)}, ${wy.toFixed(1)}) rotate(${cuffDeg.toFixed(1)})">
        <rect x="-6.2" y="-1.2" width="12.4" height="5.2" rx="2.2" fill="#FFFFFF" stroke="${opts.sleeveStroke}" stroke-width="${opts.is3d ? '0' : '1.6'}"/>
      </g>
      ${handShape}
    </g>
  `
}

/**
 * 2-Bone Hip -> Knee -> Foot Rotational Leg IK (rock-solid 0° when standing/speaking).
 */
function renderTwoBoneLegsSvg(
  hipPhaseRad: number,
  isWalkingNow: boolean,
  pantsColor: string,
  is3d: boolean,
): string {
  const sw = is3d ? '0' : '2.3'
  const renderLeg = (hipX: number, phaseOffset: number) => {
    const s = isWalkingNow ? Math.sin(hipPhaseRad + phaseOffset) : 0
    const hipDeg = isWalkingNow ? s * 22 : 0
    const kneeDeg = isWalkingNow ? Math.max(0, -Math.cos(hipPhaseRad + phaseOffset)) * 24 : 0
    return `
      <g transform="translate(${hipX}, 116) rotate(${hipDeg.toFixed(1)})">
        <rect x="-8.8" y="0" width="17.6" height="36" rx="7" fill="${pantsColor}" stroke="#0F172A" stroke-width="${sw}"/>
        <g transform="translate(0, 32) rotate(${kneeDeg.toFixed(1)})">
          <rect x="-8.2" y="0" width="16.4" height="36" rx="7" fill="${pantsColor}" stroke="#0F172A" stroke-width="${sw}"/>
          <path d="M -10.5 32 Q 0 28 12.5 34 L 13.5 46 L -11.5 46 Z" fill="#1E293B" stroke="#0F172A" stroke-width="${sw}"/>
          <line x1="-10.5" y1="44" x2="12.5" y2="44" stroke="#F8FAFC" stroke-width="2"/>
        </g>
      </g>
    `
  }
  return `${renderLeg(-16, 0)}${renderLeg(16, Math.PI)}`
}

function renderAuraBadgeHtml(aura: CharacterAura, frame: number, fps: number, accent: string): string {
  if (!aura || aura === 'none') return ''
  const bob = Math.sin((frame / Math.max(1, fps)) * 5) * 5
  const pop = easeOutBack(Math.min(1, frame / 10))
  const wrapStyle = `position:absolute; top:-18px; right:-12px; z-index:8; pointer-events:none; transform:translateY(${bob.toFixed(1)}px) scale(${pop.toFixed(2)});`
  if (aura === 'sweat') {
    return `<div style="${wrapStyle}"><svg width="38" height="48" viewBox="0 0 42 52"><path d="M21 4 C21 4 36 24 36 34 A15 15 0 0 1 6 34 C6 24 21 4 21 4 Z" fill="#38BDF8" stroke="#1E293B" stroke-width="2.6"/><ellipse cx="16" cy="30" rx="3" ry="6" fill="#FFFFFF" opacity="0.75"/></svg></div>`
  }
  if (aura === 'bulb') {
    return `<div style="${wrapStyle}"><svg width="44" height="48" viewBox="0 0 48 52"><circle cx="24" cy="22" r="14" fill="${accent}" stroke="#1E293B" stroke-width="2.6"/><rect x="18" y="36" width="12" height="8" rx="3" fill="#94A3B8" stroke="#1E293B" stroke-width="2.2"/><line x1="24" y1="2" x2="24" y2="6" stroke="${accent}" stroke-width="3"/><line x1="6" y1="22" x2="2" y2="22" stroke="${accent}" stroke-width="3"/><line x1="42" y1="22" x2="46" y2="22" stroke="${accent}" stroke-width="3"/></svg></div>`
  }
  if (aura === 'anger') {
    return `<div style="${wrapStyle}"><svg width="42" height="42" viewBox="0 0 46 46"><path d="M14 6 L19 16 L9 18 M32 6 L27 16 L37 18 M14 40 L19 30 L9 28 M32 40 L27 30 L37 28" fill="none" stroke="#EF4444" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg></div>`
  }
  if (aura === 'sparkle') {
    return `<div style="${wrapStyle}"><svg width="44" height="44" viewBox="0 0 48 48"><path d="M24 4 L28 19 L43 24 L28 29 L24 44 L20 29 L5 24 L20 19 Z" fill="${accent}" stroke="#1E293B" stroke-width="2.2"/></svg></div>`
  }
  if (aura === 'heart') {
    return `<div style="${wrapStyle}"><svg width="42" height="40" viewBox="0 0 46 44"><path d="M23 39 C23 39 5 27 5 15 A9 9 0 0 1 23 11 A9 9 0 0 1 41 15 C41 27 23 39 23 39 Z" fill="#FB7185" stroke="#1E293B" stroke-width="2.4"/></svg></div>`
  }
  return `<div style="${wrapStyle}"><svg width="40" height="46" viewBox="0 0 44 50"><circle cx="22" cy="25" r="18" fill="#0F172A" stroke="${accent}" stroke-width="2.6"/><text x="22" y="34" text-anchor="middle" fill="${accent}" font-size="26" font-weight="900">?</text></svg></div>`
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
  speechText = '',
  audioEnvelope?: number[],
  phraseProgress = 0.5,
): string {
  const cfg = (ch.avatar_config ?? {}) as AvatarRenderConfig
  const effectiveRig = ch.rig_id === 'custom_avatar'
    ? (cfg.archetype || (ch.sprite_asset_id ? 'tachie_v1' : 'vtuber_anime'))
    : ch.rig_id
  const renderStyle: CharacterRenderStyle = (ch.render_style ?? cfg.render_style) === '3d' ? '3d' : '2d'
  const is3d = renderStyle === '3d'

  const safeFps = Math.max(15, fps)
  const sec = frame / safeFps
  const secLag = Math.max(0, sec - 0.17)
  const smoothAmp = computeSmoothedSpeechAmp(mouthAmp, frame, audioEnvelope)
  const flip = ch.facing === 'left' ? -1 : 1
  const motion: Motion = ch.motion ?? 'idle'
  const emotion: Emotion = ch.emotion ?? 'neutral'

  const requestedFraming: CharacterFraming = ch.framing ?? cfg.framing ?? 'auto'
  const isBust = requestedFraming === 'vtuber_bust'

  const enterType: CharacterEntrance = ch.enter_motion ?? 'none'
  const exitType: CharacterExit = ch.exit_motion ?? 'none'
  let enterTx = 0
  let enterTy = 0
  let enterScale = 1
  let opacity = 1

  const walkEntranceFrames = 16
  const isWalkingNow = !isBust && (motion === 'walk' || (enterType === 'walk_in' && frame < walkEntranceFrames))

  if (enterType !== 'none') {
    const ep = Math.min(1, frame / walkEntranceFrames)
    const back = easeOutBack(ep)
    const cubic = easeOutCubic(ep)
    if (enterType === 'slide_left') {
      enterTx = (1 - cubic) * -220
      opacity = cubic
    } else if (enterType === 'slide_right') {
      enterTx = (1 - cubic) * 220
      opacity = cubic
    } else if (enterType === 'pop_bounce') {
      enterScale = 0.72 + 0.28 * back
      opacity = Math.min(1, ep * 1.8)
    } else if (enterType === 'drop_in') {
      enterTy = isBust ? (1 - cubic) * 84 : (1 - cubic) * -140
      opacity = Math.min(1, ep * 1.7)
    } else if (enterType === 'zoom_in') {
      enterScale = 0.75 + 0.25 * cubic
      opacity = cubic
    } else if (enterType === 'fade_rise') {
      enterTy = (1 - cubic) * 56
      opacity = cubic
    } else if (enterType === 'walk_in') {
      enterTx = (1 - cubic) * -180 * flip
      enterTy = ep < 1 && !isBust ? -Math.abs(Math.sin(ep * Math.PI * 2)) * 8 : 0
      opacity = Math.min(1, ep * 2)
    }
  }

  const remFrames = Math.max(0, durationFrames - 1 - frame)
  if (exitType !== 'none' && durationFrames > 24 && remFrames < 10) {
    const xp = (10 - remFrames) / 10
    if (exitType === 'fade_out') {
      opacity *= Math.max(0, 1 - xp)
    } else if (exitType === 'slide_left') {
      enterTx -= xp * 220
      opacity *= Math.max(0, 1 - xp)
    } else if (exitType === 'slide_right') {
      enterTx += xp * 220
      opacity *= Math.max(0, 1 - xp)
    } else if (exitType === 'pop_out') {
      enterScale *= Math.max(0.4, 1 - xp * 0.5)
      opacity *= Math.max(0, 1 - xp)
    }
  }

  let rootTx = 0
  let rootTy = 0
  if (motion === 'walk') {
    const prog = frame / Math.max(1, durationFrames - 1)
    rootTx += prog * (ch.travel || 0) * 400
    rootTy += -Math.abs(Math.sin(sec * 7.5)) * 6
  } else if (motion === 'jump_cheer') {
    rootTy += -Math.abs(Math.sin(sec * 5.2)) * 14
  }

  // 3D Stylized mode adds a crisp bright rim-light drop-shadow + deep studio contact shadow!
  const baseDrop = is3d
    ? `drop-shadow(0 -2px 5px rgba(255,255,255,0.32)) drop-shadow(0 16px 30px rgba(2,6,23,0.56))`
    : 'drop-shadow(0 14px 26px rgba(2,6,23,0.46))'
  const filter = dimmed ? `brightness(0.76) saturate(0.88) ${baseDrop}` : baseDrop

  const baseScale = ch.scale || 1
  const totalTx = enterTx + rootTx
  const totalTy = isBust ? Math.max(0, enterTy) : enterTy + rootTy
  const bustCheerOffset = isBust && motion === 'jump_cheer' ? -Math.abs(Math.sin(sec * 5.2)) * 8 : 0
  const totalScaleX = baseScale * enterScale * flip
  const totalScaleY = baseScale * enterScale
  const outerStyle = [
    'position:relative',
    `transform: translate(${totalTx.toFixed(1)}px, ${totalTy.toFixed(1)}px) scale(${totalScaleX.toFixed(3)}, ${totalScaleY.toFixed(3)})`,
    'transform-origin: bottom center',
    `opacity: ${opacity.toFixed(3)}`,
    `filter: ${filter}`,
    'display:flex',
    'flex-direction:column',
    'align-items:center',
  ].join('; ')

  // ---- Live2D-Lite 6-DOF Procedural Rig ----
  const charSeed = hashNum(`${ch.id}_${ch.custom_character_id ?? ''}`)
  const phaseOff = (charSeed % 100) * 0.06
  const eyeOpenness = computeBlinkOpenness(frame, safeFps, charSeed)
  const viseme = resolveJapaneseViseme(isSpeaking, smoothAmp, frame, safeFps, speechText, phraseProgress, emotion)

  const chestBreathY = Math.sin(sec * 2.1 + phaseOff) * 1.8
  const chestScaleY = 1 + Math.sin(sec * 2.1 + phaseOff) * 0.008
  let torsoTiltDeg = Math.sin(sec * 1.1 + phaseOff) * 0.9
  if (motion === 'bow_jp') {
    torsoTiltDeg += 13 * Math.sin(Math.min(1, frame / Math.max(1, safeFps * 0.95)) * Math.PI)
  } else if (motion === 'point_board' || motion === 'point') {
    torsoTiltDeg += 1.5
  }

  const evalHeadTiltZ = (t: number) => {
    let z = Math.sin(t * 1.65 + phaseOff) * 2.1 + Math.sin(t * 0.85) * 1.0
    if (motion === 'think_pose' || motion === 'think') z += 4.2
    else if (motion === 'shake_head') z += Math.sin(t * 9.5) * 4.5
    else if (isSpeaking) z += Math.sin(t * 4.0 + phaseOff) * (1.1 + smoothAmp * 1.6)
    return z
  }
  const headTiltZ = evalHeadTiltZ(sec)
  const headTiltLag = evalHeadTiltZ(secLag)
  const hairSwayDeg = Math.max(-6.5, Math.min(6.5, (headTiltLag - headTiltZ) * 1.8 + Math.sin(sec * 2.1 + phaseOff) * 1.3))

  const headTurnX = Math.sin(sec * 1.25 + phaseOff) * (is3d ? 3.8 : 2.8) + (motion === 'point_board' ? 2.4 : 0)
  const headNodY = (motion === 'nod' ? Math.abs(Math.sin(sec * 5.2)) * 5.2 : 0)
    + (isSpeaking ? smoothAmp * 2.0 * Math.sin(sec * 6.2) : 0)

  const gazeCycle = Math.sin(sec * 0.95 + phaseOff)
  const gazeX = motion === 'point_board' || motion === 'point'
    ? (gazeCycle > 0.15 ? 2.0 : 0.3)
    : (gazeCycle > 0.65 ? 1.3 : gazeCycle < -0.7 ? -1.1 : 0)
  const gazeY = motion === 'think_pose' ? -1.1 : 0
  const browLift = (isSpeaking ? smoothAmp * 2.0 : 0) + (emotion === 'surprised' ? 2.8 : 0)
  const joyClosedSmile = emotion === 'happy' && motion === 'jump_cheer' && Math.sin(sec * 5.2) > 0.35

  const idleCadence = Math.sin(sec * 2.2 + phaseOff)
  const speakCadence = Math.sin(sec * 4.5 + phaseOff) * (0.35 + smoothAmp * 0.65)
  let rShoulderDeg = 26 + idleCadence * 3.5
  let rElbowDeg = 42 + idleCadence * 5
  let lShoulderDeg = -20 - idleCadence * 2.5
  let lElbowDeg = -22 - idleCadence * 3
  let rHandPose: 'point' | 'open' | 'rest' = 'open'

  if (motion === 'point_board' || motion === 'point') {
    rShoulderDeg = 66 + speakCadence * 8
    rElbowDeg = 42 + speakCadence * 10
    rHandPose = 'point'
  } else if (motion === 'wave') {
    rShoulderDeg = 112 + Math.sin(sec * 7.2) * 10
    rElbowDeg = 34 + Math.sin(sec * 7.2) * 20
    rHandPose = 'open'
  } else if (motion === 'jump_cheer') {
    rShoulderDeg = 126 + Math.sin(sec * 5.2) * 10
    rElbowDeg = 22
    lShoulderDeg = -126 - Math.sin(sec * 5.2) * 10
    lElbowDeg = -22
    rHandPose = 'open'
  } else if (motion === 'think_pose' || motion === 'think') {
    rShoulderDeg = 32
    rElbowDeg = 108 + idleCadence * 3
    rHandPose = 'point'
  } else {
    const speakLift = isSpeaking ? 13 + smoothAmp * 13 : 7
    rShoulderDeg = 33 + speakLift * 0.6 + speakCadence * 6.5
    rElbowDeg = 58 + speakLift * 0.7 + speakCadence * 10
    rHandPose = 'open'
  }

  const auraHtml = renderAuraBadgeHtml(ch.aura ?? 'none', frame, safeFps, accent)
  const hairStyle = cfg.hair_style ?? (ch.accessory === 'hair' ? 'bob' : 'short')
  const hairColor = cfg.hair_color ?? '#1E3A8A'
  const skinColor = cfg.skin_color ?? '#FFE4D1'
  const outfitStyle = cfg.outfit_style ?? 'blazer'
  const outfitColor = cfg.outfit_color ?? '#2563EB'
  const charAccent = cfg.accent_color ?? accent
  const eyeColor = cfg.eye_color ?? '#2563EB'
  const eyeStyle: 'anime' | 'round' = cfg.eye_style === 'round' ? 'round' : 'anime'
  const facialDetail = cfg.facial_detail ?? (effectiveRig === 'sensei_scholar' || effectiveRig === 'business_flat' ? 'none' : 'blush')
  const accessory = cfg.accessory ?? (ch.accessory !== 'none' && ch.accessory !== 'hair' ? ch.accessory : 'none')
  const handProp = cfg.hand_prop ?? 'none'
  const species = cfg.species ?? 'cat'

  // Delicate Iro-Tress (2D) vs Rimless Volumetric PBR (3D)
  const skinStroke = is3d ? 'none' : '#5E2E27'
  const hairStroke = is3d ? 'none' : shadeHex(hairColor, -56)
  const outfitStroke = is3d ? 'none' : shadeHex(outfitColor, -58)
  const skinShadow = shadeHex(skinColor, is3d ? -28 : -20)
  const sleeveLight = shadeHex(outfitColor, 14)

  const uid = `av_${hashId(`${ch.id}_${renderStyle}_${frame % 2}_${hairColor}_${outfitColor}_${eyeColor}_${charAccent}`)}`
  const defsSvg = buildAvatarDefs(uid, skinColor, hairColor, outfitColor, eyeColor, charAccent, is3d)

  // 0. AI CUSTOM MULTI-PART SVG RIG
  const svgParts = (cfg.custom_svg_parts ?? {}) as Record<string, string>
  if ((effectiveRig === 'ai_svg_rig' || svgParts.body) && svgParts.head) {
    const eyesLayer = eyeOpenness < 0.2 ? (svgParts.eyes_blink || '') : (svgParts.eyes_open || '')
    const mouthLayer = viseme !== 'closed' ? (svgParts.mouth_open || '') : (svgParts.mouth_closed || '')
    const rightArmAngle = -(rShoulderDeg - 24) * 0.45
    return `
      <div style="${outerStyle}">
        ${auraHtml}
        <svg width="${isBust ? 336 : 284}" height="${isBust ? 332 : 392}" viewBox="${isBust ? '-130 -152 260 256' : '-130 -152 260 360'}" style="overflow:visible;">
          ${!isBust ? '<ellipse cx="0" cy="196" rx="70" ry="14" fill="rgba(0,0,0,0.22)"/>' : ''}
          <g transform="translate(0, ${chestBreathY.toFixed(1)})">
            <g transform="rotate(${hairSwayDeg.toFixed(2)} 0 -60)">${svgParts.back || ''}</g>
            <g>${svgParts.arm_left || ''}</g>
            <g>${svgParts.body || ''}</g>
            <g transform="rotate(${rightArmAngle.toFixed(1)} 42 18)">${svgParts.arm_right || ''}${svgParts.prop || ''}</g>
            <g transform="rotate(${headTiltZ.toFixed(2)} 0 -10) translate(${(headTurnX * 0.6).toFixed(1)}, ${headNodY.toFixed(1)})">
              ${svgParts.head || ''}
              ${eyesLayer}
              ${mouthLayer}
            </g>
          </g>
        </svg>
      </div>
    `
  }

  // 1. LIVING 2.5D TACHIE PNG SPRITE
  const exprMap = ch.expression_sprites ?? cfg.expression_sprites ?? {}
  const exprUrl = exprMap[emotion] ? assetUrls[exprMap[emotion]] : undefined
  const baseUrl = exprUrl || (ch.sprite_asset_id ? assetUrls[ch.sprite_asset_id] : undefined)
  if (effectiveRig === 'tachie_v1' && baseUrl) {
    const blinkUrl = ch.blink_asset_id ? assetUrls[ch.blink_asset_id] : undefined
    const mouthUrl = ch.mouth_open_asset_id ? assetUrls[ch.mouth_open_asset_id] : undefined
    let chosenUrl = baseUrl
    if (eyeOpenness < 0.2 && blinkUrl) chosenUrl = blinkUrl
    else if (viseme !== 'closed' && mouthUrl) chosenUrl = mouthUrl
    return `
      <div style="${outerStyle}">
        ${auraHtml}
        <img src="${esc(chosenUrl)}" style="max-height:540px; max-width:460px; object-fit:contain; transform:translateY(${chestBreathY.toFixed(1)}px) rotate(${(headTiltZ * 0.35).toFixed(2)}deg);" />
      </div>
    `
  }

  // 2. HUMAN / VTUBER / SCHOLAR / CHIBI / EDITORIAL PRESENTER v4 (2D Anime & 3D Stylized)
  if (
    effectiveRig === 'vtuber_anime'
    || effectiveRig === 'sensei_scholar'
    || effectiveRig === 'anime_chibi'
    || effectiveRig === 'business_flat'
  ) {
    const isScholar = effectiveRig === 'sensei_scholar' || effectiveRig === 'business_flat'
    const sleeveColor = (outfitStyle === 'lab_coat' || outfitStyle === 'labcoat')
      ? (is3d ? '#F1F5F9' : '#F8FAFC')
      : sleeveLight
    const sleeveStroke = is3d
      ? 'none'
      : ((outfitStyle === 'lab_coat' || outfitStyle === 'labcoat') ? '#64748B' : outfitStroke)
    const pantsColor = outfitStyle === 'seifuku' ? '#1E293B' : '#0F172A'

    // Golden-Ratio Sculpted Anime V-Jawline with soft lower-cheek curve (`ぷにっと`)
    const facePath = isScholar
      ? 'M -44 -68 C -45 -102 -26 -116 0 -116 C 26 -116 45 -102 44 -68 C 44 -42 39 -26 26 -15 C 16 -8 6 -5.5 0 -5.5 C -6 -5.5 -16 -8 -26 -15 C -39 -26 -44 -42 -44 -68 Z'
      : 'M -46 -65 C -47 -99 -27 -114 0 -114 C 27 -114 47 -99 46 -65 C 46 -40 42 -25 27 -15 C 16 -8.5 6 -6 0 -6 C -6 -6 -16 -8.5 -27 -15 C -42 -25 -46 -40 -46 -65 Z'

    const svgW = isBust ? 356 : 304
    const svgH = isBust ? 344 : 424
    const vBox = isBust ? '-138 -160 276 266' : '-138 -160 276 372'
    const bustClipId = `${uid}_bust_crop`
    const browsSvg = getBrowsSvg(emotion, hairColor, browLift)

    return `
      <div style="${outerStyle}">
        ${auraHtml}
        <svg width="${svgW}" height="${svgH}" viewBox="${vBox}" style="overflow:${isBust ? 'hidden' : 'visible'};">
          ${defsSvg}
          ${isBust ? `<clipPath id="${bustClipId}"><rect x="-155" y="-175" width="310" height="281"/></clipPath>` : ''}
          <g ${isBust ? `clip-path="url(#${bustClipId})"` : ''}>
            ${!isBust ? `
              <ellipse cx="0" cy="198" rx="70" ry="12" fill="rgba(0,0,0,0.24)"/>
              ${renderTwoBoneLegsSvg(sec * 7.5, isWalkingNow, pantsColor, is3d)}
            ` : ''}

            <g transform="translate(0, ${(chestBreathY + bustCheerOffset).toFixed(2)}) rotate(${torsoTiltDeg.toFixed(2)} 0 96) scale(1, ${chestScaleY.toFixed(3)})">
              <!-- Multi-Strand Back Hair & Nape Shadow Bed -->
              <g transform="translate(${(-headTurnX * 0.65).toFixed(2)}, 0)">
                ${getHairBackSvg(hairStyle, uid, hairColor, hairStroke, hairSwayDeg, is3d)}
              </g>

              <!-- Left Tailored Sleeve + Shirt Cuff + Hand -->
              ${renderTailoredArmSvg({
                sx: -38,
                sy: 12,
                upperLen: 36,
                foreLen: 33,
                shoulderDeg: lShoulderDeg,
                elbowDeg: lElbowDeg,
                sleeveColor,
                sleeveStroke,
                skinColor,
                skinStroke,
                handPose: 'rest',
                is3d,
                uid,
              })}

              <!-- Tailored Torso & Outfit -->
              <path d="M -44 0 C -50 38 -48 90 -43 128 L 43 128 C 48 90 50 38 44 0 Q 22 -7 0 -7 Q -22 -7 -44 0 Z" fill="url(#${uid}_outfit)" stroke="${outfitStroke}" stroke-width="${is3d ? '0' : '2.4'}" stroke-linejoin="round" ${is3d ? `filter="url(#${uid}_ao)"` : ''}/>
              <path d="M 42 4 C 47 38 46 78 41 112" fill="none" stroke="${is3d ? '#FFFFFF' : charAccent}" stroke-width="${is3d ? '2.4' : '1.8'}" opacity="${is3d ? '0.32' : '0.45'}" stroke-linecap="round"/>
              ${outfitStyle === 'seifuku' && !isBust ? `<path d="M -45 102 L 45 102 L 51 126 L -51 126 Z" fill="${outfitColor}" stroke="${outfitStroke}" stroke-width="${is3d ? '0' : '2.2'}"/>` : ''}
              ${getOutfitOverlaySvg(outfitStyle, outfitColor, charAccent, outfitStroke, is3d)}
              ${getAccessorySvg(accessory === 'tie' || accessory === 'bowtie' ? accessory : 'none', charAccent, hairColor)}

              <!-- Slender Anime Neck & Cast Chin Shadow -->
              <path d="M -10.5 -15 L -12.5 5.5 Q 0 12 12.5 5.5 L 10.5 -15 Z" fill="url(#${uid}_skin)" stroke="${skinStroke}" stroke-width="${is3d ? '0' : '2.0'}"/>
              <path d="M -10.5 -10 Q 0 2.5 10.5 -10 L 11 -2.5 Q 0 6.5 -11 -2.5 Z" fill="${skinShadow}" opacity="${is3d ? '0.68' : '0.80'}"/>

              <!-- Head Group (2.5D Turn Parallax + Nod + Expressive Tilt) -->
              <g transform="rotate(${headTiltZ.toFixed(2)} 0 -10) translate(0, ${headNodY.toFixed(2)})">
                <!-- Half-Tucked Delicate Ears (mostly hidden behind cheek hair locks!) -->
                <g transform="translate(${(-headTurnX * 0.42).toFixed(2)}, 0)">
                  <ellipse cx="-44.5" cy="-47" rx="5.0" ry="8.6" fill="url(#${uid}_skin)" stroke="${skinStroke}" stroke-width="${is3d ? '0' : '1.9'}"/>
                  <ellipse cx="-44.5" cy="-47" rx="2.6" ry="4.4" fill="#FDA4AF" opacity="0.35"/>
                  <ellipse cx="44.5" cy="-47" rx="5.0" ry="8.6" fill="url(#${uid}_skin)" stroke="${skinStroke}" stroke-width="${is3d ? '0' : '1.9'}"/>
                  <ellipse cx="44.5" cy="-47" rx="2.6" ry="4.4" fill="#FDA4AF" opacity="0.35"/>
                </g>

                <!-- Sculpted Anime Face + Forehead Bangs Shadow + 3D Specular Cheek/Nose Glow -->
                <g transform="translate(${(headTurnX * 0.32).toFixed(2)}, 0)" ${is3d ? `filter="url(#${uid}_ao)"` : ''}>
                  <path d="${facePath}" fill="url(#${uid}_skin)" stroke="${skinStroke}" stroke-width="${is3d ? '0' : '2.2'}" stroke-linejoin="round"/>
                  <path d="M -43 -72 Q 0 -63 43 -72 Q 40 -98 0 -106 Q -40 -98 -43 -72 Z" fill="${skinShadow}" opacity="${is3d ? '0.32' : '0.22'}"/>
                  ${is3d ? `
                    <!-- 3D Rim Light along jawline & soft 3D cheek highlight -->
                    <path d="M 38 -36 C 35 -22 20 -10 2 -6.5" fill="none" stroke="#FFFFFF" stroke-width="2.0" opacity="0.36" stroke-linecap="round"/>
                    <ellipse cx="-24" cy="-38" rx="7" ry="4" fill="#FFFFFF" opacity="0.22" filter="url(#${uid}_softglow)"/>
                  ` : ''}
                </g>

                <!-- Facial Features (Blush + Pinpoint Nose + Golden-Ratio Eyes + AIUEO Mouth) -->
                <g transform="translate(${(headTurnX * 0.92).toFixed(2)}, 0)">
                  ${getFacialDetailSvg(facialDetail, uid, hairColor, is3d)}
                  ${is3d ? `
                    <!-- Smooth 3D Sculpted Nose Bridge Highlight & Soft Tip Shadow -->
                    <ellipse cx="-1.2" cy="-36.2" rx="1.9" ry="3.8" fill="#FFFFFF" opacity="0.46"/>
                    <ellipse cx="0.6" cy="-33.0" rx="2.4" ry="1.4" fill="${skinShadow}" opacity="0.52"/>
                  ` : `
                    <!-- Delicate Anime Pinpoint Nose -->
                    <path d="M -0.4 -36.5 L -1.5 -33.6 L 0.9 -33.0" fill="none" stroke="${skinShadow}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
                    <circle cx="-2.0" cy="-35.0" r="1.1" fill="#FFFFFF" opacity="0.72"/>
                  `}
                  ${getEyesV4Svg(uid, emotion, eyeOpenness, eyeColor, hairColor, eyeStyle, browLift, gazeX, gazeY, joyClosedSmile, is3d)}
                  ${getVisemeMouthV4Svg(uid, emotion, viseme, smoothAmp, false, is3d)}
                  <!-- Primary Solid Brows Under Hair -->
                  ${browsSvg}
                </g>

                <!-- Multi-Strand Layered Front Hair, Cheek Locks, Ahoge & Accessories -->
                <g transform="translate(${(headTurnX * 1.12).toFixed(2)}, 0)">
                  ${getHairFrontSvg(hairStyle, uid, hairColor, hairStroke, hairSwayDeg, charAccent, is3d)}
                  <!-- Anime Translucent Brow Pass (0.52 opacity) so emotion reads clearly through wispy hair! -->
                  <g opacity="0.52">${browsSvg}</g>
                  <g transform="rotate(${(hairSwayDeg * 0.5).toFixed(2)} 28 -112)">
                    ${getAccessorySvg(accessory === 'tie' || accessory === 'bowtie' ? 'none' : accessory, charAccent, hairColor)}
                  </g>
                </g>
              </g>

              <!-- Right Foreground Tailored Sleeve + Crisp White Shirt Cuff + Sculpted Hand & Prop -->
              ${renderTailoredArmSvg({
                sx: 38,
                sy: 12,
                upperLen: 36,
                foreLen: 34,
                shoulderDeg: rShoulderDeg,
                elbowDeg: rElbowDeg,
                sleeveColor,
                sleeveStroke,
                skinColor,
                skinStroke,
                handPose: rHandPose,
                is3d,
                uid,
                propSvgBuilder: (hx, hy) => getHandPropSvg(handProp, hx, hy - 1, charAccent, sec),
              })}
            </g>
          </g>
        </svg>
      </div>
    `
  }

  // 3. KAWAII MASCOT PRO v4 (2D Kawaii Illustration & 3D Plush/Vinyl Toy Mode)
  if (effectiveRig === 'mascot_cat') {
    const earColor = cfg.hair_color ?? '#F59E0B'
    const furColor = cfg.skin_color ?? '#FFFBEB'
    const furStroke = is3d ? 'none' : '#59331D'
    const swFur = is3d ? '0' : '2.6'
    const aoAttr = is3d ? `filter="url(#${uid}_ao)"` : ''
    const tailWag = Math.sin(sec * 3.8 + phaseOff) * 14
    const rPawY = 46 - Math.sin(sec * 4.2) * (isSpeaking ? 10 : 3)
    const svgW = isBust ? 344 : 292
    const svgH = isBust ? 334 : 404
    const vBox = isBust ? '-135 -154 270 260' : '-135 -154 270 362'
    const bustClipId = `${uid}_mbust_crop`

    const ears = species === 'bear'
      ? `
        <circle cx="-40" cy="-102" r="20" fill="${is3d ? `url(#${uid}_hair)` : earColor}" stroke="${furStroke}" stroke-width="${swFur}" ${aoAttr}/>
        <circle cx="-40" cy="-102" r="10" fill="#FDE68A"/>
        <circle cx="40" cy="-102" r="20" fill="${is3d ? `url(#${uid}_hair)` : earColor}" stroke="${furStroke}" stroke-width="${swFur}" ${aoAttr}/>
        <circle cx="40" cy="-102" r="10" fill="#FDE68A"/>
      `
      : species === 'owl'
        ? `
          <polygon points="-46,-86 -66,-130 -16,-104" fill="${is3d ? `url(#${uid}_hair)` : earColor}" stroke="${furStroke}" stroke-width="${swFur}" stroke-linejoin="round"/>
          <polygon points="46,-86 66,-130 16,-104" fill="${is3d ? `url(#${uid}_hair)` : earColor}" stroke="${furStroke}" stroke-width="${swFur}" stroke-linejoin="round"/>
        `
        : `
          <g transform="rotate(${(hairSwayDeg * 0.7).toFixed(2)} -36 -94)" ${aoAttr}>
            <polygon points="-48,-74 -58,-132 -12,-102" fill="${is3d ? `url(#${uid}_hair)` : earColor}" stroke="${furStroke}" stroke-width="${swFur}" stroke-linejoin="round"/>
            <polygon points="-43,-83 -50,-117 -21,-99" fill="#FDA4AF"/>
          </g>
          <g transform="rotate(${(hairSwayDeg * 0.7).toFixed(2)} 36 -94)" ${aoAttr}>
            <polygon points="48,-74 58,-132 12,-102" fill="${is3d ? `url(#${uid}_hair)` : earColor}" stroke="${furStroke}" stroke-width="${swFur}" stroke-linejoin="round"/>
            <polygon points="43,-83 50,-117 21,-99" fill="#FDA4AF"/>
          </g>
        `

    return `
      <div style="${outerStyle}">
        ${auraHtml}
        <svg width="${svgW}" height="${svgH}" viewBox="${vBox}" style="overflow:${isBust ? 'hidden' : 'visible'};">
          ${defsSvg}
          ${isBust ? `<clipPath id="${bustClipId}"><rect x="-150" y="-168" width="300" height="274"/></clipPath>` : ''}
          <g ${isBust ? `clip-path="url(#${bustClipId})"` : ''}>
            ${!isBust ? `
              <ellipse cx="0" cy="194" rx="68" ry="12" fill="rgba(0,0,0,0.22)"/>
              <ellipse cx="-22" cy="168" rx="15" ry="23" fill="url(#${uid}_skin)" stroke="${furStroke}" stroke-width="${swFur}"/>
              <ellipse cx="22" cy="168" rx="15" ry="23" fill="url(#${uid}_skin)" stroke="${furStroke}" stroke-width="${swFur}"/>
            ` : ''}
            <g transform="translate(0, ${(chestBreathY + bustCheerOffset).toFixed(2)})">
              ${species !== 'owl' ? `
                <g transform="rotate(${tailWag.toFixed(1)} -34 96)">
                  <path d="M -34 96 C -86 86 -96 34 -68 26 C -50 22 -50 60 -30 80 Z" fill="url(#${uid}_hair)" stroke="${furStroke}" stroke-width="${swFur}" stroke-linejoin="round"/>
                </g>
              ` : ''}
              <path d="M -46 4 C -56 48 -54 116 -34 132 L 34 132 C 54 116 56 48 46 4 Z" fill="url(#${uid}_outfit)" stroke="${outfitStroke}" stroke-width="${swFur}" ${aoAttr}/>
              <ellipse cx="0" cy="68" rx="24" ry="38" fill="#FFFFFF" opacity="0.92"/>
              ${getOutfitOverlaySvg(outfitStyle, outfitColor, charAccent, outfitStroke, is3d)}
              ${getAccessorySvg(accessory === 'tie' || accessory === 'bowtie' ? accessory : 'bowtie', charAccent, earColor)}

              <g transform="translate(-56, ${(68 + chestBreathY).toFixed(1)})" ${aoAttr}>
                <ellipse cx="0" cy="0" rx="14" ry="19" fill="url(#${uid}_skin)" stroke="${furStroke}" stroke-width="${swFur}"/>
                <circle cx="0" cy="3" r="4.8" fill="#FDA4AF" opacity="0.85"/>
              </g>

              <g transform="rotate(${headTiltZ.toFixed(2)} 0 -12) translate(${(headTurnX * 0.5).toFixed(2)}, ${headNodY.toFixed(2)})">
                ${ears}
                <path d="M -56 -54 C -62 -92 -34 -110 0 -110 C 34 -110 62 -92 56 -54 C 66 -42 60 -22 44 -16 C 28 -5 -28 -5 -44 -16 C -60 -22 -66 -42 -56 -54 Z" fill="${is3d ? `url(#${uid}_skin)` : furColor}" stroke="${furStroke}" stroke-width="${swFur}" stroke-linejoin="round" ${aoAttr}/>
                <path d="M -18 -106 Q 0 -90 18 -106" fill="${earColor}" opacity="0.78"/>
                <g transform="translate(${(headTurnX * 0.7).toFixed(2)}, 0)">
                  <ellipse cx="0" cy="-27" rx="23" ry="15" fill="#FFFFFF"/>
                  <ellipse cx="-33" cy="-34" rx="11" ry="6" fill="url(#${uid}_blush)"/>
                  <ellipse cx="33" cy="-34" rx="11" ry="6" fill="url(#${uid}_blush)"/>
                  ${getEyesV4Svg(uid, emotion, eyeOpenness, eyeColor, earColor, species === 'owl' ? 'round' : 'anime', browLift, gazeX, gazeY, joyClosedSmile, is3d)}
                  ${getBrowsSvg(emotion, earColor, browLift)}
                  ${species === 'owl'
                    ? `<polygon points="0,-26 -7,-37 7,-37" fill="#F59E0B" stroke="${furStroke}" stroke-width="${is3d ? '0' : '1.9'}"/>`
                    : `<polygon points="0,-31 -5.2,-37 5.2,-37" fill="#FB7185" stroke="${furStroke}" stroke-width="${is3d ? '0' : '1.6'}"/>`
                  }
                  ${species === 'cat' ? `
                    <line x1="-45" y1="-34" x2="-60" y2="-37" stroke="#64748B" stroke-width="1.9" stroke-linecap="round"/>
                    <line x1="-45" y1="-28" x2="-59" y2="-27" stroke="#64748B" stroke-width="1.9" stroke-linecap="round"/>
                    <line x1="45" y1="-34" x2="60" y2="-37" stroke="#64748B" stroke-width="1.9" stroke-linecap="round"/>
                    <line x1="45" y1="-28" x2="59" y2="-27" stroke="#64748B" stroke-width="1.9" stroke-linecap="round"/>
                  ` : ''}
                  ${getVisemeMouthV4Svg(uid, emotion, viseme, smoothAmp, true, is3d)}
                  ${getAccessorySvg(accessory === 'glasses' || accessory === 'hat' || accessory === 'headphones' ? accessory : 'none', charAccent, earColor)}
                </g>
              </g>

              <g transform="translate(58, ${rPawY.toFixed(1)})" ${aoAttr}>
                <ellipse cx="0" cy="0" rx="14" ry="19" fill="url(#${uid}_skin)" stroke="${furStroke}" stroke-width="${swFur}"/>
                <circle cx="0" cy="3" r="4.8" fill="#FDA4AF" opacity="0.85"/>
              </g>
              ${getHandPropSvg(handProp, 62, rPawY - 8, charAccent, sec)}
            </g>
          </g>
        </svg>
      </div>
    `
  }

  // 4. CYBER BOT PRO v4 (2D Sci-Fi Vector & 3D Glossy Ceramic-Vinyl Robot)
  if (effectiveRig === 'cyber_bot') {
    const hover = Math.sin(sec * 2.4 + phaseOff) * (isBust ? 4 : 7)
    const rPodY = 44 - Math.sin(sec * 4.2) * (isSpeaking ? 10 : 3)
    const swBot = is3d ? '0' : '2.6'
    const aoAttr = is3d ? `filter="url(#${uid}_ao)"` : ''
    const shellFill = is3d ? `url(#${uid}_skin)` : '#F8FAFC'
    const ledEyes = eyeOpenness <= 0.14
      ? `<line x1="-28" y1="-58" x2="-10" y2="-58" stroke="${charAccent}" stroke-width="4.2" stroke-linecap="round"/><line x1="10" y1="-58" x2="28" y2="-58" stroke="${charAccent}" stroke-width="4.2" stroke-linecap="round"/>`
      : `
        <ellipse cx="${(-19 + gazeX).toFixed(1)}" cy="-58" rx="8.5" ry="${(9.5 * eyeOpenness).toFixed(1)}" fill="${charAccent}"/>
        <circle cx="${(-21 + gazeX).toFixed(1)}" cy="-61" r="2.8" fill="#FFFFFF"/>
        <ellipse cx="${(19 + gazeX).toFixed(1)}" cy="-58" rx="8.5" ry="${(9.5 * eyeOpenness).toFixed(1)}" fill="${charAccent}"/>
        <circle cx="${(17 + gazeX).toFixed(1)}" cy="-61" r="2.8" fill="#FFFFFF"/>
      `
    const bars = [0.4, 0.75, 1, 0.85, 1, 0.75, 0.4].map((wMul, idx) => {
      const bh = isSpeaking ? Math.max(4, Math.round((4 + smoothAmp * 20) * wMul)) : 4
      const bx = -24 + idx * 7.5
      return `<rect x="${bx.toFixed(1)}" y="${(-33 - bh / 2).toFixed(1)}" width="5" height="${bh}" rx="2.5" fill="${charAccent}"/>`
    }).join('')

    return `
      <div style="${outerStyle}">
        ${auraHtml}
        <svg width="${isBust ? 330 : 280}" height="${isBust ? 326 : 396}" viewBox="${isBust ? '-130 -154 260 258' : '-130 -154 260 356'}" style="overflow:${isBust ? 'hidden' : 'visible'};">
          ${defsSvg}
          ${!isBust ? `
            <ellipse cx="0" cy="186" rx="56" ry="10" fill="none" stroke="${charAccent}" stroke-width="2.4" opacity="0.55"/>
            <ellipse cx="0" cy="186" rx="34" ry="5.5" fill="${charAccent}" opacity="0.26"/>
          ` : ''}
          <g transform="translate(0, ${hover.toFixed(1)})">
            <path d="M -48 4 C -54 58 -40 116 0 136 C 40 116 54 58 48 4 Q 24 -6 0 -6 Q -24 -6 -48 4 Z" fill="${shellFill}" stroke="#1E293B" stroke-width="${swBot}" ${aoAttr}/>
            <path d="M -34 14 L 34 14 L 22 104 L -22 104 Z" fill="#0F172A" stroke="${charAccent}" stroke-width="2.2"/>
            <circle cx="0" cy="54" r="22" fill="url(#${uid}_core)"/>
            <circle cx="0" cy="54" r="${(7 + (isSpeaking ? smoothAmp * 6 : 0)).toFixed(1)}" fill="#FFFFFF"/>

            <g transform="translate(-66, 52)" ${aoAttr}>
              <rect x="-11" y="-17" width="22" height="34" rx="11" fill="${shellFill}" stroke="#1E293B" stroke-width="${swBot}"/>
              <line x1="-5" y1="0" x2="5" y2="0" stroke="${charAccent}" stroke-width="2.6" stroke-linecap="round"/>
            </g>
            <g transform="translate(66, ${rPodY.toFixed(1)})" ${aoAttr}>
              <rect x="-11" y="-17" width="22" height="34" rx="11" fill="${shellFill}" stroke="#1E293B" stroke-width="${swBot}"/>
              <line x1="-5" y1="0" x2="5" y2="0" stroke="${charAccent}" stroke-width="2.6" stroke-linecap="round"/>
            </g>
            ${getHandPropSvg(handProp, 72, rPodY - 8, charAccent, sec)}

            <g transform="rotate(${(headTiltZ * 0.8).toFixed(2)} 0 -20)" ${aoAttr}>
              <line x1="0" y1="-116" x2="0" y2="-138" stroke="#1E293B" stroke-width="4.2" stroke-linecap="round"/>
              <circle cx="0" cy="-141" r="7" fill="${charAccent}" stroke="#1E293B" stroke-width="${is3d ? '0' : '2'}"/>
              <rect x="-65" y="-76" width="11" height="33" rx="5.5" fill="${charAccent}" stroke="#1E293B" stroke-width="${swBot}"/>
              <rect x="54" y="-76" width="11" height="33" rx="5.5" fill="${charAccent}" stroke="#1E293B" stroke-width="${swBot}"/>
              <rect x="-57" y="-116" width="114" height="104" rx="38" fill="${shellFill}" stroke="#1E293B" stroke-width="${swBot}"/>
              <rect x="-44" y="-92" width="88" height="68" rx="23" fill="url(#${uid}_visor)" stroke="${charAccent}" stroke-width="2.4"/>
              <path d="M -33 -84 Q -10 -90 18 -84" fill="none" stroke="#FFFFFF" stroke-width="2.4" opacity="${is3d ? '0.45' : '0.28'}" stroke-linecap="round"/>
              ${ledEyes}
              ${bars}
            </g>
          </g>
        </svg>
      </div>
    `
  }

  // 5. CLASSIC STICKMAN v1 (Backward Compatible)
  const glasses = ch.accessory === 'glasses'
    ? '<circle cx="-15" cy="-50" r="13" fill="none" stroke="#111827" stroke-width="3.2"/><circle cx="15" cy="-50" r="13" fill="none" stroke="#111827" stroke-width="3.2"/><line x1="-2" y1="-50" x2="2" y2="-50" stroke="#111827" stroke-width="3.2"/>'
    : ''
  const tie = ch.accessory === 'tie'
    ? `<polygon points="0,4 -10,56 0,72 10,56" fill="${accent}" stroke="#111827" stroke-width="3"/>`
    : ''
  const hair = ch.accessory === 'hair'
    ? '<path d="M -52 -74 Q -25 -126 12 -118 Q 48 -114 54 -72 Q 16 -96 -52 -74 Z" fill="#1E293B"/>'
    : ''
  const mouthRy = 2.5 + (isSpeaking ? smoothAmp * 9 : 0)
  const legSwing = isWalkingNow ? Math.sin(sec * 7.5) * 14 : 0

  return `
    <div style="${outerStyle}">
      ${auraHtml}
      <svg width="240" height="360" viewBox="-120 -140 240 360" style="overflow:visible;">
        ${defsSvg}
        <ellipse cx="0" cy="200" rx="68" ry="14" fill="rgba(0,0,0,0.18)"/>
        <line x1="-16" y1="90" x2="${(-22 + legSwing).toFixed(1)}" y2="195" stroke="#111827" stroke-width="14" stroke-linecap="round"/>
        <line x1="16" y1="90" x2="${(22 - legSwing).toFixed(1)}" y2="195" stroke="#111827" stroke-width="14" stroke-linecap="round"/>
        <path d="M -38 0 Q -44 92 -28 96 L 28 96 Q 44 92 38 0 Z" fill="#FFFFFF" stroke="#111827" stroke-width="7"/>
        ${tie}
        <line x1="-34" y1="12" x2="-66" y2="74" stroke="#111827" stroke-width="13" stroke-linecap="round"/>
        <line x1="34" y1="12" x2="72" y2="${(44 - Math.sin(sec * 4.5) * (isSpeaking ? 14 : 3)).toFixed(1)}" stroke="#111827" stroke-width="13" stroke-linecap="round"/>
        <circle cx="0" cy="-52" r="54" fill="#FFFFFF" stroke="#111827" stroke-width="7"/>
        ${hair}
        ${getEyesV4Svg(uid, emotion, eyeOpenness, '#111827', '#111827', 'round', 0)}${glasses}
        <ellipse cx="2" cy="-27" rx="${7 + smoothAmp * 4}" ry="${mouthRy.toFixed(1)}" fill="${smoothAmp > 0.18 && isSpeaking ? '#EF4444' : '#111827'}"/>
      </svg>
    </div>
  `
}
