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
  accessory?: string
  species?: string
}

function getEyePaths(emotion: Emotion, blink: boolean, eyeColor: string, style: 'anime' | 'round' = 'round'): string {
  if (blink) {
    return `
      <path d="M -24 -58 Q -15 -54 -6 -58" fill="none" stroke="#111827" stroke-width="4.5" stroke-linecap="round"/>
      <path d="M 6 -58 Q 15 -54 24 -58" fill="none" stroke="#111827" stroke-width="4.5" stroke-linecap="round"/>
    `
  }
  if (emotion === 'happy') {
    return `
      <path d="M -24 -56 Q -15 -68 -6 -56" fill="none" stroke="#111827" stroke-width="5" stroke-linecap="round"/>
      <path d="M 6 -56 Q 15 -68 24 -56" fill="none" stroke="#111827" stroke-width="5" stroke-linecap="round"/>
    `
  }
  if (emotion === 'worried' || emotion === 'angry') {
    const tilt = emotion === 'angry' ? 7 : -7
    return `
      <line x1="-26" y1="${-72 - tilt * 0.5}" x2="-5" y2="${-72 + tilt * 0.5}" stroke="#111827" stroke-width="4" stroke-linecap="round"/>
      <line x1="5" y1="${-72 + tilt * 0.5}" x2="26" y2="${-72 - tilt * 0.5}" stroke="#111827" stroke-width="4" stroke-linecap="round"/>
      <ellipse cx="-15" cy="-58" rx="6" ry="7.5" fill="${eyeColor}"/>
      <ellipse cx="15" cy="-58" rx="6" ry="7.5" fill="${eyeColor}"/>
    `
  }
  if (style === 'anime') {
    return `
      <ellipse cx="-16" cy="-58" rx="8" ry="10.5" fill="#111827"/>
      <ellipse cx="-16" cy="-56" rx="6" ry="7.5" fill="${eyeColor}"/>
      <circle cx="-18" cy="-62" r="3" fill="#FFFFFF"/>
      <circle cx="-13" cy="-52" r="1.5" fill="#FFFFFF"/>
      <ellipse cx="16" cy="-58" rx="8" ry="10.5" fill="#111827"/>
      <ellipse cx="16" cy="-56" rx="6" ry="7.5" fill="${eyeColor}"/>
      <circle cx="14" cy="-62" r="3" fill="#FFFFFF"/>
      <circle cx="19" cy="-52" r="1.5" fill="#FFFFFF"/>
    `
  }
  return `
    <ellipse cx="-15" cy="-60" rx="5.5" ry="7.5" fill="${eyeColor}"/>
    <ellipse cx="15" cy="-60" rx="5.5" ry="7.5" fill="${eyeColor}"/>
  `
}

function getAccessorySvg(acc: string, accent: string, hairColor: string): string {
  const parts: string[] = []
  if (acc === 'glasses') {
    parts.push(
      '<circle cx="-16" cy="-58" r="13" fill="rgba(255,255,255,0.22)" stroke="#111827" stroke-width="3.5"/>',
      '<circle cx="16" cy="-58" r="13" fill="rgba(255,255,255,0.22)" stroke="#111827" stroke-width="3.5"/>',
      '<line x1="-3" y1="-58" x2="3" y2="-58" stroke="#111827" stroke-width="3.5"/>',
    )
  }
  if (acc === 'headphones') {
    parts.push(
      `<path d="M -56 -58 A 56 58 0 0 1 56 -58" fill="none" stroke="#0F172A" stroke-width="9"/>`,
      `<rect x="-64" y="-70" width="14" height="32" rx="7" fill="${accent}" stroke="#0F172A" stroke-width="3"/>`,
      `<rect x="50" y="-70" width="14" height="32" rx="7" fill="${accent}" stroke="#0F172A" stroke-width="3"/>`,
    )
  }
  if (acc === 'tie') {
    parts.push(`<polygon points="0,4 -9,56 0,72 9,56" fill="${accent}" stroke="#111827" stroke-width="3"/>`)
  }
  if (acc === 'bowtie') {
    parts.push(
      `<polygon points="-18,-2 0,8 -18,18" fill="${accent}" stroke="#111827" stroke-width="2.5"/>`,
      `<polygon points="18,-2 0,8 18,18" fill="${accent}" stroke="#111827" stroke-width="2.5"/>`,
      `<circle cx="0" cy="8" r="5" fill="${accent}" stroke="#111827" stroke-width="2.5"/>`,
    )
  }
  if (acc === 'ribbon') {
    parts.push(
      `<polygon points="24,-108 48,-122 44,-96" fill="${accent}" stroke="#111827" stroke-width="2.5"/>`,
      `<polygon points="24,-108 2,-124 8,-98" fill="${accent}" stroke="#111827" stroke-width="2.5"/>`,
      `<circle cx="24" cy="-108" r="6" fill="${accent}" stroke="#111827" stroke-width="2.5"/>`,
    )
  }
  if (acc === 'hat') {
    parts.push(
      `<rect x="-46" y="-122" width="92" height="10" rx="5" fill="#1E293B" stroke="#0F172A" stroke-width="3"/>`,
      `<path d="M -32 -122 L -26 -152 L 26 -152 L 32 -122 Z" fill="${hairColor}" stroke="#0F172A" stroke-width="3"/>`,
    )
  }
  return parts.join('')
}

function getHairSvg(style: string, color: string): string {
  if (style === 'none') return ''
  if (style === 'long') {
    return `
      <path d="M -58 -60 Q -66 20 -48 48 L -34 20 Z" fill="${color}" stroke="#111827" stroke-width="4"/>
      <path d="M 58 -60 Q 66 20 48 48 L 34 20 Z" fill="${color}" stroke="#111827" stroke-width="4"/>
      <path d="M -56 -72 Q -10 -132 54 -72 Q 16 -98 -2 -76 Q -24 -98 -56 -72 Z" fill="${color}" stroke="#111827" stroke-width="4"/>
    `
  }
  if (style === 'bob') {
    return `
      <path d="M -58 -62 Q -62 -122 0 -122 Q 62 -122 58 -62 Q 62 -16 42 -14 Q 46 -68 20 -82 Q 0 -70 -22 -84 Q -46 -68 -42 -14 Q -62 -16 -58 -62 Z" fill="${color}" stroke="#111827" stroke-width="4"/>
    `
  }
  if (style === 'spiky') {
    return `
      <path d="M -54 -68 L -64 -102 L -36 -96 L -22 -130 L 0 -106 L 26 -128 L 38 -94 L 64 -100 L 52 -68 Q 16 -92 -54 -68 Z" fill="${color}" stroke="#111827" stroke-width="4"/>
    `
  }
  if (style === 'ponytail') {
    return `
      <path d="M 46 -88 Q 92 -82 82 -16 Q 62 -36 46 -64 Z" fill="${color}" stroke="#111827" stroke-width="4"/>
      <path d="M -54 -74 Q 0 -128 54 -74 Q 16 -96 -10 -78 Q -32 -96 -54 -74 Z" fill="${color}" stroke="#111827" stroke-width="4"/>
    `
  }
  // short default
  return `<path d="M -54 -72 Q -14 -126 54 -72 Q 18 -96 -12 -80 Q -34 -96 -54 -72 Z" fill="${color}" stroke="#111827" stroke-width="4"/>`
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
  // question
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
    ? (cfg.archetype || (ch.sprite_asset_id ? 'tachie_v1' : 'anime_chibi'))
    : ch.rig_id

  const sec = frame / Math.max(1, fps)
  const breathe = Math.sin(sec * Math.PI * 1.4) * 4.5
  const bounce = isSpeaking ? Math.min(14, mouthAmp * 16) : 0
  const flip = ch.facing === 'left' ? -1 : 1
  const motion: Motion = ch.motion ?? 'idle'

  // Entrance & exit animation math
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

  // Living character pose motion offsets
  let motionTx = 0
  let motionTy = 0
  let motionRot = isSpeaking ? Math.sin(sec * 5.2) * (1.2 + mouthAmp * 2.5) : 0
  let motionScale = 1
  let armExtra = 0
  const walkStride = motion === 'walk' || enterType === 'walk_in' ? Math.sin(sec * 8.5) * 14 : 0
  if (motion === 'walk') {
    const prog = frame / Math.max(1, durationFrames - 1)
    motionTx += prog * (ch.travel || 0) * 420
    motionTy += -Math.abs(Math.sin(sec * 8.5)) * 10
  } else if (motion === 'nod') {
    motionTy += Math.abs(Math.sin(sec * 5.5)) * 9
    motionRot += Math.sin(sec * 5.5) * 3.5
  } else if (motion === 'shake_head') {
    motionTx += Math.sin(sec * 12) * 8
    motionRot += Math.sin(sec * 12) * 4
  } else if (motion === 'jump_cheer') {
    motionTy += -Math.abs(Math.sin(sec * 6.5)) * 26
    armExtra = -38
  } else if (motion === 'point_board' || motion === 'point') {
    motionRot += -3.5 * flip
    armExtra = -32
  } else if (motion === 'think_pose' || motion === 'think') {
    motionRot += 6 * flip
    motionTy += Math.sin(sec * 2.1) * 3
  } else if (motion === 'shock_recoil' || motion === 'surprise') {
    const shock = frame < 14 ? Math.sin(frame * 0.85) * (1 - frame / 14) : 0
    motionTx += -18 * flip * Math.abs(shock)
    motionScale = 1 + Math.abs(shock) * 0.1
  } else if (motion === 'bow_jp') {
    const bowCurve = Math.sin(Math.min(1, frame / Math.max(1, fps * 0.9)) * Math.PI)
    motionRot += 16 * flip * bowCurve
    motionTy += 12 * bowCurve
  } else if (motion === 'angry_stomp') {
    motionTy += -Math.abs(Math.sin(sec * 9)) * 10
    motionTx += Math.sin(sec * 24) * 3
    armExtra = -18
  } else if (motion === 'wave') {
    armExtra = Math.sin(sec * 9) * 28 - 22
  }

  const filter = dimmed
    ? 'brightness(0.72) saturate(0.82)'
    : 'drop-shadow(0 0 8px rgba(255,255,255,0.35)) drop-shadow(0 14px 24px rgba(0,0,0,0.42))'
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
  const openR = isSpeaking ? Math.max(0.12, mouthAmp) : 0
  const mouthRy = 2.5 + openR * 10
  const emotion: Emotion = ch.emotion ?? 'neutral'
  const armWave = Math.sin(sec * 5) * (isSpeaking ? 16 : 4) - armExtra
  const auraHtml = renderAuraBadgeHtml(ch.aura ?? 'none', frame, fps, accent)

  const hairStyle = cfg.hair_style ?? (ch.accessory === 'hair' ? 'bob' : 'short')
  const hairColor = cfg.hair_color ?? '#1E293B'
  const skinColor = cfg.skin_color ?? '#FFE4D1'
  const outfitColor = cfg.outfit_color ?? '#3B82F6'
  const charAccent = cfg.accent_color ?? accent
  const eyeColor = cfg.eye_color ?? '#1E3A8A'
  const accessory = cfg.accessory ?? (ch.accessory !== 'none' && ch.accessory !== 'hair' ? ch.accessory : 'none')
  const species = cfg.species ?? 'cat'

  // 1. LIVING 2.5D TACHIE PNG SPRITE
  const baseUrl = ch.sprite_asset_id ? assetUrls[ch.sprite_asset_id] : undefined
  if (effectiveRig === 'tachie_v1' && baseUrl) {
    const blinkUrl = ch.blink_asset_id ? assetUrls[ch.blink_asset_id] : undefined
    const mouthUrl = ch.mouth_open_asset_id ? assetUrls[ch.mouth_open_asset_id] : undefined
    let chosenUrl = baseUrl
    if (blink && blinkUrl) chosenUrl = blinkUrl
    else if (isSpeaking && mouthAmp > 0.25 && mouthUrl) chosenUrl = mouthUrl
    return `
      <div style="${outerStyle}">
        ${auraHtml}
        <img src="${escapeHtml(chosenUrl)}" style="max-height:540px; max-width:440px; object-fit:contain;" />
      </div>
    `
  }

  // 2. ANIME CHIBI (Japanese YouTube explainer favorite)
  if (effectiveRig === 'anime_chibi') {
    return `
      <div style="${outerStyle}">
        ${auraHtml}
        <svg width="260" height="360" viewBox="-130 -150 260 360" style="overflow:visible;">
          <ellipse cx="0" cy="196" rx="70" ry="14" fill="rgba(0,0,0,0.22)"/>
          <!-- Legs -->
          <rect x="${(-24 + walkStride * 0.5).toFixed(1)}" y="112" width="16" height="72" rx="8" fill="#1E293B" stroke="#111827" stroke-width="4"/>
          <rect x="${(8 - walkStride * 0.5).toFixed(1)}" y="112" width="16" height="72" rx="8" fill="#1E293B" stroke="#111827" stroke-width="4"/>
          <!-- Chibi Outfit -->
          <path d="M -42 2 Q -52 114 -34 118 L 34 118 Q 52 114 42 2 Z" fill="${outfitColor}" stroke="#111827" stroke-width="5"/>
          <path d="M -18 4 Q 0 22 18 4" fill="none" stroke="#FFFFFF" stroke-width="4" opacity="0.7"/>
          ${getAccessorySvg(accessory === 'tie' || accessory === 'bowtie' ? accessory : 'none', charAccent, hairColor)}
          <!-- Chibi Arms -->
          <path d="M -40 16 Q -72 52 -58 88" fill="none" stroke="${outfitColor}" stroke-width="18" stroke-linecap="round"/>
          <circle cx="-58" cy="88" r="10" fill="${skinColor}" stroke="#111827" stroke-width="3.5"/>
          <path d="M 40 16 Q 74 ${(isSpeaking || armExtra !== 0) ? 24 - armWave * 0.6 : 62} 64 ${(isSpeaking || armExtra !== 0) ? -4 - armWave : 88}" fill="none" stroke="${outfitColor}" stroke-width="18" stroke-linecap="round"/>
          <circle cx="64" cy="${(isSpeaking || armExtra !== 0) ? -4 - armWave : 88}" r="10" fill="${skinColor}" stroke="#111827" stroke-width="3.5"/>
          <!-- Head -->
          <ellipse cx="0" cy="-58" rx="58" ry="54" fill="${skinColor}" stroke="#111827" stroke-width="5"/>
          <!-- Blush -->
          <ellipse cx="-32" cy="-42" rx="9" ry="4.5" fill="#FB7185" opacity="0.45"/>
          <ellipse cx="32" cy="-42" rx="9" ry="4.5" fill="#FB7185" opacity="0.45"/>
          ${getEyePaths(emotion, blink, eyeColor, 'anime')}
          ${getHairSvg(hairStyle, hairColor)}
          ${getAccessorySvg(accessory === 'tie' || accessory === 'bowtie' ? 'none' : accessory, charAccent, hairColor)}
          <!-- Mouth -->
          <ellipse cx="0" cy="-30" rx="${6 + openR * 5}" ry="${mouthRy.toFixed(1)}" fill="${openR > 0.2 ? '#E11D48' : '#111827'}"/>
        </svg>
      </div>
    `
  }

  // 3. MASCOT ANIMAL (Cat / Shiba / Bear / Owl — classic JP commentary style)
  if (effectiveRig === 'mascot_cat') {
    const earColor = cfg.hair_color ?? '#FDBA74'
    const furColor = cfg.skin_color ?? '#FFF7ED'
    const ears = species === 'bear'
      ? `<circle cx="-38" cy="-102" r="20" fill="${earColor}" stroke="#111827" stroke-width="5"/><circle cx="38" cy="-102" r="20" fill="${earColor}" stroke="#111827" stroke-width="5"/>`
      : species === 'owl'
        ? `<polygon points="-44,-92 -62,-130 -18,-108" fill="${earColor}" stroke="#111827" stroke-width="4"/><polygon points="44,-92 62,-130 18,-108" fill="${earColor}" stroke="#111827" stroke-width="4"/>`
        : `<polygon points="-48,-78 -56,-132 -14,-104" fill="${earColor}" stroke="#111827" stroke-width="5"/><polygon points="48,-78 56,-132 14,-104" fill="${earColor}" stroke="#111827" stroke-width="5"/><polygon points="-42,-86 -47,-116 -22,-100" fill="#FDA4AF"/><polygon points="42,-86 47,-116 22,-100" fill="#FDA4AF"/>`
    return `
      <div style="${outerStyle}">
        ${auraHtml}
        <svg width="260" height="360" viewBox="-130 -150 260 360" style="overflow:visible;">
          <ellipse cx="0" cy="196" rx="70" ry="14" fill="rgba(0,0,0,0.2)"/>
          <!-- Body -->
          <path d="M -44 6 Q -54 114 -30 120 L 30 120 Q 54 114 44 6 Z" fill="${outfitColor}" stroke="#111827" stroke-width="5"/>
          <ellipse cx="0" cy="64" rx="22" ry="34" fill="#FFFFFF" opacity="0.88"/>
          ${getAccessorySvg(accessory, charAccent, earColor)}
          <!-- Paws -->
          <ellipse cx="-54" cy="${76 - armWave * 0.4}" rx="15" ry="22" fill="${furColor}" stroke="#111827" stroke-width="4.5"/>
          <ellipse cx="56" cy="${((isSpeaking || armExtra !== 0) ? 36 : 74) - armWave}" rx="15" ry="22" fill="${furColor}" stroke="#111827" stroke-width="4.5"/>
          ${ears}
          <!-- Cute Mascot Head -->
          <ellipse cx="0" cy="-54" rx="58" ry="52" fill="${furColor}" stroke="#111827" stroke-width="5"/>
          <ellipse cx="0" cy="-36" rx="22" ry="16" fill="#FFFFFF"/>
          ${getEyePaths(emotion, blink, eyeColor, 'round')}
          <polygon points="0,-42 -6,-48 6,-48" fill="#FB7185"/>
          <ellipse cx="0" cy="-31" rx="${6 + openR * 5}" ry="${mouthRy.toFixed(1)}" fill="${openR > 0.2 ? '#EF4444' : '#111827'}"/>
        </svg>
      </div>
    `
  }

  // 4. BUSINESS FLAT (Vox / Modern YouTube Explainer Flat Vector)
  if (effectiveRig === 'business_flat') {
    return `
      <div style="${outerStyle}">
        ${auraHtml}
        <svg width="250" height="360" viewBox="-125 -145 250 360" style="overflow:visible;">
          <ellipse cx="0" cy="198" rx="68" ry="13" fill="rgba(0,0,0,0.2)"/>
          <rect x="${(-26 + walkStride * 0.5).toFixed(1)}" y="106" width="20" height="84" rx="8" fill="#0F172A"/>
          <rect x="${(6 - walkStride * 0.5).toFixed(1)}" y="106" width="20" height="84" rx="8" fill="#0F172A"/>
          <!-- Jacket & Shirt V -->
          <path d="M -52 6 L -38 114 L 38 114 L 52 6 Q 28 -4 0 -4 Q -28 -4 -52 6 Z" fill="${outfitColor}" stroke="#0F172A" stroke-width="4"/>
          <polygon points="-14,-4 0,48 14,-4" fill="#FFFFFF"/>
          ${getAccessorySvg(accessory, charAccent, hairColor)}
          <!-- Arms -->
          <path d="M -48 12 L -74 ${72 - armWave * 0.4}" stroke="${outfitColor}" stroke-width="18" stroke-linecap="round"/>
          <path d="M 48 12 L 78 ${((isSpeaking || armExtra !== 0) ? 20 : 68) - armWave}" stroke="${outfitColor}" stroke-width="18" stroke-linecap="round"/>
          <!-- Clean Head -->
          <rect x="-42" y="-108" width="84" height="94" rx="38" fill="${skinColor}" stroke="#0F172A" stroke-width="4"/>
          ${getHairSvg(hairStyle, hairColor)}
          ${getEyePaths(emotion, blink, eyeColor, 'round')}
          <ellipse cx="0" cy="-32" rx="${7 + openR * 4}" ry="${mouthRy.toFixed(1)}" fill="${openR > 0.2 ? '#DC2626' : '#0F172A'}"/>
        </svg>
      </div>
    `
  }

  // 5. CYBER BOT (Sleek 3D-shaded AI Assistant Host)
  if (effectiveRig === 'cyber_bot') {
    const hover = Math.sin(sec * 2.4) * 10
    const ledEyes = blink
      ? `<line x1="-26" y1="-58" x2="-10" y2="-58" stroke="${charAccent}" stroke-width="4"/><line x1="10" y1="-58" x2="26" y2="-58" stroke="${charAccent}" stroke-width="4"/>`
      : emotion === 'happy'
        ? `<path d="M -26 -54 Q -18 -66 -10 -54" fill="none" stroke="${charAccent}" stroke-width="5" stroke-linecap="round"/><path d="M 10 -54 Q 18 -66 26 -54" fill="none" stroke="${charAccent}" stroke-width="5" stroke-linecap="round"/>`
        : `<circle cx="-18" cy="-58" r="8" fill="${charAccent}"/><circle cx="18" cy="-58" r="8" fill="${charAccent}"/>`
    const bars = [0.45, 0.85, 1, 0.7, 0.4].map((wMul, idx) => {
      const bh = isSpeaking ? Math.max(4, Math.round((4 + mouthAmp * 18) * wMul)) : 4
      const bx = -20 + idx * 10
      return `<rect x="${bx}" y="${-34 - bh / 2}" width="6" height="${bh}" rx="3" fill="${charAccent}"/>`
    }).join('')
    return `
      <div style="${outerStyle}; margin-top:${hover.toFixed(1)}px;">
        ${auraHtml}
        <svg width="240" height="350" viewBox="-120 -145 240 350" style="overflow:visible;">
          <ellipse cx="0" cy="186" rx="54" ry="10" fill="${charAccent}" opacity="0.24"/>
          <!-- Floating Body -->
          <path d="M -46 8 Q -52 108 0 124 Q 52 108 46 8 Z" fill="#1E293B" stroke="${charAccent}" stroke-width="4"/>
          <circle cx="0" cy="52" r="16" fill="#0F172A" stroke="${charAccent}" stroke-width="3"/>
          <circle cx="0" cy="52" r="${6 + (isSpeaking ? mouthAmp * 6 : 0)}" fill="${charAccent}"/>
          <!-- Floating Hands -->
          <ellipse cx="-66" cy="${54 - armWave * 0.5}" rx="12" ry="18" fill="#334155" stroke="${charAccent}" stroke-width="3"/>
          <ellipse cx="66" cy="${((isSpeaking || armExtra !== 0) ? 26 : 54) - armWave}" rx="12" ry="18" fill="#334155" stroke="${charAccent}" stroke-width="3"/>
          <!-- Antenna & Head -->
          <line x1="0" y1="-112" x2="0" y2="-134" stroke="${charAccent}" stroke-width="4"/>
          <circle cx="0" cy="-138" r="7" fill="${charAccent}"/>
          <rect x="-56" y="-110" width="112" height="98" rx="34" fill="#E2E8F0" stroke="#0F172A" stroke-width="4"/>
          <rect x="-42" y="-86" width="84" height="62" rx="20" fill="#0B1120" stroke="${charAccent}" stroke-width="2.5"/>
          ${ledEyes}${bars}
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

  return `
    <div style="${outerStyle}">
      ${auraHtml}
      <svg width="240" height="360" viewBox="-120 -140 240 360" style="overflow:visible;">
        <ellipse cx="0" cy="200" rx="68" ry="14" fill="rgba(0,0,0,0.18)"/>
        <line x1="-16" y1="90" x2="${(-24 + walkStride * 0.6).toFixed(1)}" y2="195" stroke="#111827" stroke-width="14" stroke-linecap="round"/>
        <line x1="16" y1="90" x2="${(24 - walkStride * 0.6).toFixed(1)}" y2="195" stroke="#111827" stroke-width="14" stroke-linecap="round"/>
        <path d="M -38 0 Q -44 92 -28 96 L 28 96 Q 44 92 38 0 Z" fill="#FFFFFF" stroke="#111827" stroke-width="7"/>
        ${tie}
        <line x1="-34" y1="12" x2="-68" y2="${78 - armWave * 0.5}" stroke="#111827" stroke-width="13" stroke-linecap="round"/>
        <line x1="34" y1="12" x2="72" y2="${((isSpeaking || armExtra !== 0) ? 26 : 74) - armWave}" stroke="#111827" stroke-width="13" stroke-linecap="round"/>
        <circle cx="0" cy="-58" r="56" fill="#FFFFFF" stroke="#111827" stroke-width="7"/>
        ${hair}
        ${getEyePaths(emotion, blink, '#111827', 'round')}${glasses}
        <ellipse cx="2" cy="-34" rx="${7 + openR * 5}" ry="${mouthRy.toFixed(1)}" fill="${openR > 0.2 ? '#EF4444' : '#111827'}"/>
      </svg>
    </div>
  `
}
