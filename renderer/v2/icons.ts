export function renderV2IconSvg(iconId: string, size = 44, accent = '#F5C518'): string {
  const id = (iconId || 'lightbulb').toLowerCase()
  const wrap = (inner: string) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 48 48" style="display:inline-block; vertical-align:middle; flex-shrink:0;">${inner}</svg>`

  if (id === 'brain') {
    return wrap(`
      <path d="M24 10 C15 8, 9 14, 10 21 C7 24, 8 32, 14 35 C15 39, 21 40, 24 37 Z" fill="#FDA4AF" stroke="#0F172A" stroke-width="2.5"/>
      <path d="M24 10 C33 8, 39 14, 38 21 C41 24, 40 32, 34 35 C33 39, 27 40, 24 37 Z" fill="#FB7185" stroke="#0F172A" stroke-width="2.5"/>
      <path d="M16 19 Q19 22 15 26 M32 19 Q29 22 33 26 M19 29 Q24 27 29 29" fill="none" stroke="#881337" stroke-width="2" stroke-linecap="round"/>
    `)
  }
  if (id === 'neuron') {
    return wrap(`
      <line x1="24" y1="24" x2="8" y2="10" stroke="#38BDF8" stroke-width="3" stroke-linecap="round"/>
      <line x1="24" y1="24" x2="40" y2="11" stroke="#38BDF8" stroke-width="3" stroke-linecap="round"/>
      <line x1="24" y1="24" x2="10" y2="38" stroke="#38BDF8" stroke-width="3" stroke-linecap="round"/>
      <line x1="24" y1="24" x2="39" y2="37" stroke="#38BDF8" stroke-width="3" stroke-linecap="round"/>
      <circle cx="24" cy="24" r="9" fill="${accent}" stroke="#0F172A" stroke-width="2.5"/>
      <circle cx="24" cy="24" r="3.5" fill="#0F172A"/>
    `)
  }
  if (id === 'dna') {
    return wrap(`
      <path d="M15 6 Q33 15 15 24 Q33 33 15 42" fill="none" stroke="#38BDF8" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M33 6 Q15 15 33 24 Q15 33 33 42" fill="none" stroke="${accent}" stroke-width="3.5" stroke-linecap="round"/>
      <line x1="17" y1="12" x2="31" y2="12" stroke="#0F172A" stroke-width="2"/>
      <line x1="17" y1="24" x2="31" y2="24" stroke="#0F172A" stroke-width="2"/>
      <line x1="17" y1="36" x2="31" y2="36" stroke="#0F172A" stroke-width="2"/>
    `)
  }
  if (id === 'heart_ecg') {
    return wrap(`
      <path d="M24 41 C24 41 6 29 6 17 A9 9 0 0 1 24 13 A9 9 0 0 1 42 17 C42 29 24 41 24 41 Z" fill="#EF4444" stroke="#0F172A" stroke-width="2.5"/>
      <polyline points="11,23 18,23 21,16 26,30 29,21 37,21" fill="none" stroke="#FFFFFF" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
    `)
  }
  if (id === 'flask') {
    return wrap(`
      <rect x="19" y="6" width="10" height="5" rx="1.5" fill="#94A3B8" stroke="#0F172A" stroke-width="2"/>
      <path d="M20 11 L20 20 L9 38 A3 3 0 0 0 12 42 L36 42 A3 3 0 0 0 39 38 L28 20 L28 11 Z" fill="#E0F2FE" stroke="#0F172A" stroke-width="2.5"/>
      <path d="M13 33 L35 33 L38 39 L10 39 Z" fill="#22D3EE"/>
      <circle cx="20" cy="36" r="2.2" fill="#FFFFFF"/>
      <circle cx="27" cy="29" r="2" fill="#06B6D4"/>
    `)
  }
  if (id === 'microscope') {
    return wrap(`
      <rect x="12" y="38" width="24" height="5" rx="2" fill="#334155"/>
      <path d="M26 10 L32 14 L25 26 L19 22 Z" fill="#38BDF8" stroke="#0F172A" stroke-width="2.5"/>
      <path d="M29 20 Q37 26 30 38" fill="none" stroke="#475569" stroke-width="4" stroke-linecap="round"/>
      <line x1="15" y1="31" x2="27" y2="31" stroke="#0F172A" stroke-width="3" stroke-linecap="round"/>
    `)
  }
  if (id === 'battery_low') {
    return wrap(`
      <rect x="6" y="14" width="32" height="20" rx="4" fill="#FEF2F2" stroke="#0F172A" stroke-width="2.5"/>
      <rect x="38" y="20" width="4" height="8" rx="1.5" fill="#0F172A"/>
      <rect x="10" y="18" width="7" height="12" rx="1.5" fill="#EF4444"/>
    `)
  }
  if (id === 'battery_full') {
    return wrap(`
      <rect x="6" y="14" width="32" height="20" rx="4" fill="#ECFDF5" stroke="#0F172A" stroke-width="2.5"/>
      <rect x="38" y="20" width="4" height="8" rx="1.5" fill="#0F172A"/>
      <rect x="10" y="18" width="24" height="12" rx="1.5" fill="#10B981"/>
    `)
  }
  if (id === 'clock') {
    return wrap(`
      <circle cx="24" cy="24" r="18" fill="#FFFFFF" stroke="#0F172A" stroke-width="3"/>
      <line x1="24" y1="24" x2="24" y2="14" stroke="#0F172A" stroke-width="3" stroke-linecap="round"/>
      <line x1="24" y1="24" x2="33" y2="27" stroke="#EF4444" stroke-width="2.5" stroke-linecap="round"/>
      <circle cx="24" cy="24" r="2.5" fill="#0F172A"/>
    `)
  }
  if (id === 'smartphone' || id === 'chat') {
    return wrap(`
      <rect x="13" y="5" width="22" height="38" rx="4" fill="#0F172A" stroke="#334155" stroke-width="2"/>
      <rect x="16" y="10" width="16" height="26" rx="1.5" fill="#E0F2FE"/>
      <rect x="18" y="14" width="11" height="5" rx="2" fill="${accent}"/>
      <rect x="19" y="22" width="11" height="5" rx="2" fill="#38BDF8"/>
      <circle cx="24" cy="40" r="1.5" fill="#94A3B8"/>
    `)
  }
  if (id === 'coffee') {
    return wrap(`
      <path d="M12 18 L32 18 L30 37 A4 4 0 0 1 26 40 L18 40 A4 4 0 0 1 14 37 Z" fill="#FFFFFF" stroke="#0F172A" stroke-width="2.5"/>
      <path d="M32 21 A5 5 0 0 1 32 31" fill="none" stroke="#0F172A" stroke-width="3"/>
      <path d="M18 13 Q20 9 18 6 M25 13 Q27 9 25 6" fill="none" stroke="#94A3B8" stroke-width="2.5" stroke-linecap="round"/>
      <ellipse cx="22" cy="19" rx="9" ry="2.5" fill="#78350F"/>
    `)
  }
  if (id === 'moon_sleep') {
    return wrap(`
      <circle cx="24" cy="24" r="18" fill="#1E293B"/>
      <path d="M28 11 A13 13 0 1 0 36 33 A11 11 0 1 1 28 11 Z" fill="${accent}"/>
      <circle cx="33" cy="14" r="1.8" fill="#FFFFFF"/>
      <circle cx="37" cy="20" r="1.3" fill="#FFFFFF"/>
    `)
  }
  if (id === 'sun_morning') {
    return wrap(`
      <circle cx="24" cy="24" r="10" fill="${accent}" stroke="#0F172A" stroke-width="2.5"/>
      <g stroke="${accent}" stroke-width="3" stroke-linecap="round">
        <line x1="24" y1="5" x2="24" y2="10"/><line x1="24" y1="38" x2="24" y2="43"/>
        <line x1="5" y1="24" x2="10" y2="24"/><line x1="38" y1="24" x2="43" y2="24"/>
        <line x1="11" y1="11" x2="14" y2="14"/><line x1="34" y1="34" x2="37" y2="37"/>
        <line x1="37" y1="11" x2="34" y2="14"/><line x1="14" y1="34" x2="11" y2="37"/>
      </g>
    `)
  }
  if (id === 'fire_stress' || id === 'lightning') {
    return wrap(`
      <polygon points="27,5 12,26 23,26 19,43 36,21 25,21" fill="${accent}" stroke="#0F172A" stroke-width="2.5" stroke-linejoin="round"/>
    `)
  }
  if (id === 'shield') {
    return wrap(`
      <path d="M24 6 L39 12 L39 24 C39 34 24 42 24 42 C24 42 9 34 9 24 L9 12 Z" fill="#10B981" stroke="#0F172A" stroke-width="2.5"/>
      <polyline points="17,24 22,29 31,18" fill="none" stroke="#FFFFFF" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
    `)
  }
  if (id === 'warning') {
    return wrap(`
      <polygon points="24,6 44,40 4,40" fill="#EF4444" stroke="#0F172A" stroke-width="2.5" stroke-linejoin="round"/>
      <rect x="22" y="17" width="4" height="12" rx="2" fill="#FFFFFF"/>
      <circle cx="24" cy="34" r="2.2" fill="#FFFFFF"/>
    `)
  }
  if (id === 'check_star' || id === 'trophy') {
    return wrap(`
      <circle cx="24" cy="24" r="18" fill="#10B981" stroke="#0F172A" stroke-width="2.5"/>
      <polyline points="15,24 21,30 33,17" fill="none" stroke="#FFFFFF" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
    `)
  }
  if (id === 'yen_money') {
    return wrap(`
      <circle cx="24" cy="24" r="18" fill="${accent}" stroke="#0F172A" stroke-width="2.5"/>
      <path d="M16 14 L24 24 L32 14 M24 24 L24 37 M17 27 L31 27 M17 32 L31 32" fill="none" stroke="#0F172A" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    `)
  }
  if (id === 'chart_up') {
    return wrap(`
      <rect x="6" y="6" width="36" height="36" rx="6" fill="#0F172A"/>
      <polyline points="11,33 19,25 26,28 36,15" fill="none" stroke="#10B981" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
      <polyline points="29,15 36,15 36,22" fill="none" stroke="#10B981" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
    `)
  }
  if (id === 'chart_down') {
    return wrap(`
      <rect x="6" y="6" width="36" height="36" rx="6" fill="#0F172A"/>
      <polyline points="11,15 19,23 26,20 36,33" fill="none" stroke="#EF4444" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
      <polyline points="29,33 36,33 36,26" fill="none" stroke="#EF4444" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
    `)
  }
  if (id === 'book') {
    return wrap(`
      <path d="M7 12 Q16 9 24 14 Q32 9 41 12 L41 37 Q32 34 24 39 Q16 34 7 37 Z" fill="#FFFFFF" stroke="#0F172A" stroke-width="2.5"/>
      <line x1="24" y1="14" x2="24" y2="39" stroke="#0F172A" stroke-width="2.5"/>
      <line x1="11" y1="20" x2="20" y2="20" stroke="#94A3B8" stroke-width="2.5"/>
      <line x1="28" y1="20" x2="37" y2="20" stroke="#94A3B8" stroke-width="2.5"/>
    `)
  }
  if (id === 'magnifier') {
    return wrap(`
      <circle cx="21" cy="21" r="12" fill="#E0F2FE" stroke="#0F172A" stroke-width="3.5"/>
      <line x1="30" y1="30" x2="41" y2="41" stroke="#0F172A" stroke-width="5" stroke-linecap="round"/>
    `)
  }
  if (id === 'target') {
    return wrap(`
      <circle cx="24" cy="24" r="18" fill="#EF4444" stroke="#0F172A" stroke-width="2.5"/>
      <circle cx="24" cy="24" r="11" fill="#FFFFFF"/>
      <circle cx="24" cy="24" r="5" fill="#EF4444"/>
    `)
  }
  if (id === 'scale') {
    return wrap(`
      <line x1="24" y1="8" x2="24" y2="39" stroke="#0F172A" stroke-width="3"/>
      <line x1="10" y1="14" x2="38" y2="14" stroke="#0F172A" stroke-width="3" stroke-linecap="round"/>
      <rect x="14" y="37" width="20" height="5" rx="2" fill="#0F172A"/>
      <path d="M10 14 L5 27 L15 27 Z" fill="#38BDF8" stroke="#0F172A" stroke-width="2"/>
      <path d="M38 14 L33 27 L43 27 Z" fill="${accent}" stroke="#0F172A" stroke-width="2"/>
    `)
  }
  if (id === 'people') {
    return wrap(`
      <circle cx="17" cy="17" r="6" fill="#38BDF8" stroke="#0F172A" stroke-width="2.2"/>
      <path d="M7 36 Q7 25 17 25 Q27 25 27 36 Z" fill="#38BDF8" stroke="#0F172A" stroke-width="2.2"/>
      <circle cx="31" cy="19" r="5.5" fill="${accent}" stroke="#0F172A" stroke-width="2.2"/>
      <path d="M22 36 Q22 27 31 27 Q40 27 40 36 Z" fill="${accent}" stroke="#0F172A" stroke-width="2.2"/>
    `)
  }
  if (id === 'train' || id === 'laptop' || id === 'home' || id === 'hospital' || id === 'planet' || id === 'eye' || id === 'ear' || id === 'megaphone') {
    const colorMap: Record<string, string> = {
      train: '#0EA5E9',
      laptop: '#6366F1',
      home: '#10B981',
      hospital: '#EF4444',
      planet: '#8B5CF6',
      eye: '#06B6D4',
      ear: '#F59E0B',
      megaphone: '#EC4899',
    }
    const c = colorMap[id] ?? accent
    if (id === 'eye') {
      return wrap(`
        <path d="M4 24 Q24 9 44 24 Q24 39 4 24 Z" fill="#FFFFFF" stroke="#0F172A" stroke-width="3"/>
        <circle cx="24" cy="24" r="7" fill="${c}"/>
        <circle cx="24" cy="24" r="3" fill="#0F172A"/>
      `)
    }
    if (id === 'planet') {
      return wrap(`
        <circle cx="24" cy="24" r="12" fill="${c}" stroke="#0F172A" stroke-width="2.5"/>
        <ellipse cx="24" cy="24" rx="20" ry="6" transform="rotate(-18 24 24)" fill="none" stroke="${accent}" stroke-width="3"/>
      `)
    }
    if (id === 'home') {
      return wrap(`
        <polygon points="24,6 6,22 42,22" fill="${c}" stroke="#0F172A" stroke-width="2.5" stroke-linejoin="round"/>
        <rect x="11" y="22" width="26" height="19" fill="#FFFFFF" stroke="#0F172A" stroke-width="2.5"/>
        <rect x="20" y="29" width="8" height="12" fill="${accent}" stroke="#0F172A" stroke-width="2"/>
      `)
    }
    return wrap(`
      <rect x="8" y="10" width="32" height="24" rx="4" fill="${c}" stroke="#0F172A" stroke-width="2.5"/>
      <rect x="13" y="15" width="22" height="14" rx="2" fill="#FFFFFF" opacity="0.9"/>
      <rect x="4" y="36" width="40" height="5" rx="2" fill="#0F172A"/>
    `)
  }

  // Default lightbulb
  return wrap(`
    <circle cx="24" cy="20" r="13" fill="${accent}" stroke="#0F172A" stroke-width="2.5"/>
    <rect x="18" y="32" width="12" height="8" rx="3" fill="#94A3B8" stroke="#0F172A" stroke-width="2"/>
    <line x1="24" y1="2" x2="24" y2="5" stroke="${accent}" stroke-width="3" stroke-linecap="round"/>
    <line x1="8" y1="20" x2="4" y2="20" stroke="${accent}" stroke-width="3" stroke-linecap="round"/>
    <line x1="40" y1="20" x2="44" y2="20" stroke="${accent}" stroke-width="3" stroke-linecap="round"/>
  `)
}
