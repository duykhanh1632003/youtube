const DARK_ENVS = new Set([
  'bedroom_night',
  'izakaya',
  'cafe_rain',
  'konbini_night',
  'city_crosswalk',
  'park_sunset',
  'science_lab',
  'brain_cosmos',
  'hospital_clinic',
  'space_cosmos',
  'micro_biology',
  'tech_datacenter',
  'finance_grid',
  'debate_stage',
])

export function isDarkEnvironment(backgroundId: string): boolean {
  return DARK_ENVS.has(backgroundId)
}

export function renderEnvironmentSvg(
  backgroundId: string,
  frame: number,
  fps: number,
  accent = '#F5C518',
): string {
  const sec = frame / Math.max(1, fps)
  const bg = backgroundId || 'office'
  const svgWrap = (inner: string) =>
    `<svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" style="position:absolute; inset:0; width:100%; height:100%;">${inner}</svg>`

  // 1. SCIENCE LAB
  if (bg === 'science_lab') {
    const b1 = ((sec * 48) % 60)
    const b2 = ((sec * 65 + 25) % 60)
    return svgWrap(`
      <defs>
        <linearGradient id="labbg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0B132B"/><stop offset="100%" stop-color="#1C2541"/></linearGradient>
      </defs>
      <rect width="1920" height="1080" fill="url(#labbg)"/>
      <g opacity="0.14" stroke="#38BDF8" stroke-width="2">
        <line x1="0" y1="220" x2="1920" y2="220"/><line x1="0" y1="440" x2="1920" y2="440"/><line x1="480" y1="0" x2="480" y2="900"/><line x1="1440" y1="0" x2="1440" y2="900"/>
      </g>
      <!-- Chalkboard / Formula board -->
      <rect x="640" y="90" width="640" height="310" rx="16" fill="#0F172A" stroke="#38BDF8" stroke-width="4" opacity="0.88"/>
      <text x="690" y="165" fill="#7DD3FC" font-size="32" font-family="monospace">H₂O + C₆H₁₂O₆ → ΔE (ATP)</text>
      <path d="M 700 295 Q 800 200 900 280 T 1180 230" fill="none" stroke="${accent}" stroke-width="4"/>
      <circle cx="960" cy="252" r="9" fill="${accent}"/>
      <!-- Lab Bench -->
      <rect x="0" y="790" width="1920" height="290" fill="#1E293B"/>
      <rect x="0" y="782" width="1920" height="16" fill="#475569"/>
      <!-- Erlenmeyer Flask Left -->
      <path d="M 240 530 L 240 610 L 155 772 Q 145 786 165 786 L 355 786 Q 375 786 365 772 L 280 610 L 280 530 Z" fill="rgba(56,189,248,0.18)" stroke="#7DD3FC" stroke-width="4"/>
      <path d="M 185 715 L 335 715 L 362 778 L 158 778 Z" fill="#0EA5E9" opacity="0.72"/>
      <circle cx="245" cy="${765 - b1}" r="9" fill="#E0F2FE" opacity="0.8"/>
      <circle cx="275" cy="${755 - b2}" r="6" fill="#E0F2FE" opacity="0.7"/>
      <!-- Microscope Right -->
      <rect x="1550" y="746" width="190" height="36" rx="8" fill="#334155"/>
      <path d="M 1645 505 L 1715 545 L 1640 665 L 1570 625 Z" fill="#38BDF8" stroke="#E2E8F0" stroke-width="3"/>
      <path d="M 1675 585 Q 1755 640 1695 748" fill="none" stroke="#94A3B8" stroke-width="22" stroke-linecap="round"/>
      <!-- Glowing Beaker -->
      <rect x="1390" y="655" width="110" height="130" rx="10" fill="rgba(245,197,24,0.18)" stroke="${accent}" stroke-width="4"/>
      <rect x="1396" y="715" width="98" height="64" rx="6" fill="${accent}" opacity="0.7"/>
    `)
  }

  // 2. BRAIN COSMOS
  if (bg === 'brain_cosmos') {
    const pulse = (sec * 1.4) % 1
    const nodes = [
      [260, 260], [520, 170], [430, 480], [740, 340], [960, 210],
      [1180, 360], [1480, 220], [1640, 440], [1340, 620], [580, 740], [980, 680],
    ]
    const links = [[0, 1], [0, 2], [1, 3], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [5, 8], [2, 9], [9, 10], [10, 8], [3, 10]]
    const linkSvg = links.map(([a, b], i) => {
      const [x1, y1] = nodes[a]
      const [x2, y2] = nodes[b]
      const t = (pulse + i * 0.13) % 1
      const px = x1 + (x2 - x1) * t
      const py = y1 + (y2 - y1) * t
      return `
        <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#38BDF8" stroke-width="2.5" opacity="0.32"/>
        <circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="6" fill="${accent}" opacity="0.9"/>
      `
    }).join('')
    const nodeSvg = nodes.map(([x, y], i) =>
      `<circle cx="${x}" cy="${y}" r="${12 + (i % 3) * 4}" fill="#0EA5E9" stroke="#E0F2FE" stroke-width="3" opacity="0.78"/>`,
    ).join('')
    return svgWrap(`
      <defs><radialGradient id="brbg" cx="50%" cy="45%" r="65%"><stop offset="0%" stop-color="#1E1B4B"/><stop offset="100%" stop-color="#090D16"/></radialGradient></defs>
      <rect width="1920" height="1080" fill="url(#brbg)"/>
      ${linkSvg}${nodeSvg}
    `)
  }

  // 3. CAFE RAIN
  if (bg === 'cafe_rain') {
    const steam = Math.sin(sec * 2.5) * 10
    const drops = Array.from({ length: 24 }, (_, i) => {
      const x = 180 + (i * 67) % 1560
      const y = ((i * 113 + frame * 18) % 620) + 70
      return `<line x1="${x}" y1="${y}" x2="${x - 16}" y2="${y + 42}" stroke="#7DD3FC" stroke-width="3" opacity="0.45"/>`
    }).join('')
    return svgWrap(`
      <rect width="1920" height="1080" fill="#1C1917"/>
      <!-- Panoramic Rain Window -->
      <rect x="140" y="65" width="1640" height="650" rx="18" fill="#0F172A" stroke="#78350F" stroke-width="18"/>
      <line x1="960" y1="65" x2="960" y2="715" stroke="#78350F" stroke-width="14"/>
      <g opacity="0.35" fill="#334155">
        <rect x="240" y="370" width="130" height="345"/><rect x="420" y="290" width="160" height="425"/><rect x="1180" y="340" width="170" height="375"/><rect x="1420" y="250" width="180" height="465"/>
      </g>
      <g fill="#FDE68A" opacity="0.55">
        <rect x="460" y="340" width="24" height="32"/><rect x="510" y="420" width="24" height="32"/><rect x="1460" y="310" width="28" height="36"/><rect x="1520" y="400" width="28" height="36"/>
      </g>
      ${drops}
      <!-- Pendant Warm Lamps -->
      <line x1="480" y1="0" x2="480" y2="140" stroke="#44403C" stroke-width="6"/><polygon points="420,140 540,140 500,90 460,90" fill="${accent}"/>
      <ellipse cx="480" cy="210" rx="180" ry="70" fill="${accent}" opacity="0.14"/>
      <line x1="1440" y1="0" x2="1440" y2="140" stroke="#44403C" stroke-width="6"/><polygon points="1380,140 1500,140 1460,90 1420,90" fill="${accent}"/>
      <ellipse cx="1440" cy="210" rx="180" ry="70" fill="${accent}" opacity="0.14"/>
      <!-- Wooden Cafe Counter -->
      <rect x="0" y="790" width="1920" height="290" fill="#451A03"/>
      <rect x="0" y="775" width="1920" height="24" fill="#78350F"/>
      <!-- Steaming Coffee Cup -->
      <path d="M 1580 685 L 1665 685 L 1655 775 L 1590 775 Z" fill="#F8FAFC"/>
      <path d="M 1612 ${670 - Math.abs(steam)} Q 1630 ${635 - steam} 1615 595" fill="none" stroke="#E2E8F0" stroke-width="5" stroke-linecap="round" opacity="0.55"/>
    `)
  }

  // 4. TRAIN / COMMUTER TRAIN
  if (bg === 'train') {
    const cityScroll = ((frame * 24) % 1920)
    const sway = Math.sin(sec * 3.1) * 5
    return svgWrap(`
      <rect width="1920" height="1080" fill="#E2E8F0"/>
      <!-- Train Windows with moving city -->
      ${[160, 725, 1290].map(wx => `
        <rect x="${wx}" y="130" width="470" height="440" rx="26" fill="#BAE6FD" stroke="#64748B" stroke-width="14"/>
        <clipPath id="tw-${wx}"><rect x="${wx + 7}" y="137" width="456" height="426" rx="20"/></clipPath>
        <g clip-path="url(#tw-${wx})">
          <rect x="${wx + ((80 - cityScroll) % 480 + 480) % 480 - 60}" y="310" width="90" height="260" fill="#94A3B8" opacity="0.7"/>
          <rect x="${wx + ((260 - cityScroll) % 480 + 480) % 480 - 60}" y="250" width="110" height="320" fill="#64748B" opacity="0.6"/>
        </g>
      `).join('')}
      <!-- Hanging Straps -->
      <line x1="0" y1="88" x2="1920" y2="88" stroke="#475569" stroke-width="12"/>
      ${[340, 620, 960, 1300, 1580].map(sx => `
        <g transform="rotate(${sway.toFixed(1)} ${sx} 88)">
          <line x1="${sx}" y1="88" x2="${sx}" y2="210" stroke="#334155" stroke-width="6"/>
          <circle cx="${sx}" cy="235" r="24" fill="none" stroke="#F8FAFC" stroke-width="10"/>
          <circle cx="${sx}" cy="235" r="24" fill="none" stroke="#334155" stroke-width="2"/>
        </g>
      `).join('')}
      <!-- Seats -->
      <rect x="0" y="750" width="1920" height="330" fill="#CBD5E1"/>
      <rect x="110" y="675" width="1700" height="90" rx="18" fill="#1E40AF"/>
    `)
  }

  // 5. BEDROOM NIGHT
  if (bg === 'bedroom_night') {
    const twinkle = 0.55 + 0.4 * Math.sin(sec * 2.4)
    return svgWrap(`
      <rect width="1920" height="1080" fill="#0B1120"/>
      <rect x="0" y="790" width="1920" height="290" fill="#1E293B"/>
      <!-- Night Window + Moon -->
      <rect x="1220" y="95" width="520" height="410" rx="14" fill="#0F172A" stroke="#334155" stroke-width="14"/>
      <line x1="1480" y1="95" x2="1480" y2="505" stroke="#334155" stroke-width="10"/>
      <line x1="1220" y1="300" x2="1740" y2="300" stroke="#334155" stroke-width="10"/>
      <circle cx="1350" cy="205" r="46" fill="#FEF08A"/>
      <circle cx="1580" cy="170" r="4" fill="#FFFFFF" opacity="${twinkle.toFixed(2)}"/>
      <circle cx="1650" cy="230" r="3" fill="#FFFFFF" opacity="${twinkle.toFixed(2)}"/>
      <circle cx="1540" cy="390" r="4" fill="#FFFFFF" opacity="0.7"/>
      <!-- Cozy Bed & Nightstand Lamp -->
      <rect x="120" y="660" width="560" height="145" rx="16" fill="#334155"/>
      <rect x="145" y="625" width="140" height="50" rx="14" fill="#E2E8F0"/>
      <rect x="750" y="695" width="130" height="105" rx="8" fill="#475569"/>
      <polygon points="785,610 845,610 865,665 765,665" fill="${accent}"/>
      <ellipse cx="815" cy="690" rx="150" ry="70" fill="${accent}" opacity="0.16"/>
    `)
  }

  // 6. OFFICE / MODERN OFFICE
  if (bg === 'office') {
    return svgWrap(`
      <rect width="1920" height="1080" fill="#F1F5F9"/>
      <!-- City Skyline Window -->
      <rect x="1120" y="80" width="690" height="460" rx="14" fill="#DBEAFE" stroke="#94A3B8" stroke-width="14"/>
      <rect x="1180" y="250" width="110" height="290" fill="#93C5FD"/>
      <rect x="1320" y="180" width="130" height="360" fill="#60A5FA"/>
      <rect x="1480" y="220" width="120" height="320" fill="#93C5FD"/>
      <rect x="1630" y="290" width="120" height="250" fill="#60A5FA"/>
      <!-- Whiteboard left -->
      <rect x="120" y="110" width="540" height="340" rx="12" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="10"/>
      <polyline points="170,360 270,290 380,310 540,190" fill="none" stroke="#2563EB" stroke-width="7" stroke-linecap="round"/>
      <!-- Floor & Desk -->
      <rect x="0" y="790" width="1920" height="290" fill="#E2E8F0"/>
      <rect x="1160" y="690" width="600" height="110" rx="10" fill="#CBD5E1"/>
      <rect x="1370" y="555" width="180" height="115" rx="8" fill="#1E293B"/>
      <rect x="1445" y="670" width="30" height="20" fill="#475569"/>
    `)
  }

  // 7. HOSPITAL CLINIC (Live ECG Wave)
  if (bg === 'hospital_clinic') {
    const ecgX = ((frame * 16) % 380)
    return svgWrap(`
      <rect width="1920" height="1080" fill="#0F172A"/>
      <rect x="0" y="810" width="1920" height="270" fill="#1E293B"/>
      <rect x="1320" y="150" width="440" height="280" rx="18" fill="#020617" stroke="#334155" stroke-width="10"/>
      <polyline points="1350,290 1440,290 1470,210 1510,365 1545,260 1580,290 1720,290" fill="none" stroke="#10B981" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="${1350 + ecgX}" cy="290" r="8" fill="#34D399"/>
      <rect x="150" y="150" width="160" height="160" rx="22" fill="#1E293B"/>
      <rect x="215" y="185" width="30" height="90" rx="4" fill="#EF4444"/>
      <rect x="185" y="215" width="90" height="30" rx="4" fill="#EF4444"/>
    `)
  }

  // 8. SPACE COSMOS
  if (bg === 'space_cosmos') {
    const orbit = (sec * 25) % 360
    const stars = Array.from({ length: 36 }, (_, i) => {
      const sx = (i * 197 + 40) % 1920
      const sy = (i * 131 + 20) % 900
      return `<circle cx="${sx}" cy="${sy}" r="${1.5 + (i % 3)}" fill="#FFFFFF" opacity="${0.4 + 0.5 * Math.sin(sec * 2 + i)}"/>`
    }).join('')
    return svgWrap(`
      <defs><radialGradient id="spbg" cx="65%" cy="40%" r="70%"><stop offset="0%" stop-color="#312E81"/><stop offset="100%" stop-color="#030712"/></radialGradient></defs>
      <rect width="1920" height="1080" fill="url(#spbg)"/>
      ${stars}
      <circle cx="1540" cy="270" r="135" fill="#6366F1" opacity="0.85"/>
      <ellipse cx="1540" cy="270" rx="240" ry="48" transform="rotate(-18 1540 270)" fill="none" stroke="${accent}" stroke-width="10" opacity="0.75"/>
      <circle cx="${1540 + Math.cos(orbit * 0.05) * 260}" cy="${270 + Math.sin(orbit * 0.05) * 70}" r="18" fill="#38BDF8"/>
    `)
  }

  // 9. IZAKAYA
  if (bg === 'izakaya') {
    const glow = 0.8 + 0.2 * Math.sin(sec * 3)
    return svgWrap(`
      <rect width="1920" height="1080" fill="#29150B"/>
      <rect x="0" y="760" width="1920" height="320" fill="#451A03"/>
      ${[340, 960, 1580].map(lx => `
        <line x1="${lx}" y1="0" x2="${lx}" y2="120" stroke="#1C1917" stroke-width="6"/>
        <ellipse cx="${lx}" cy="225" rx="78" ry="102" fill="#DC2626" opacity="${glow.toFixed(2)}" stroke="#7F1D1D" stroke-width="5"/>
        <rect x="${lx - 34}" y="114" width="68" height="16" fill="#1C1917"/>
        <rect x="${lx - 34}" y="318" width="68" height="16" fill="#1C1917"/>
      `).join('')}
      <rect x="200" y="715" width="1520" height="60" rx="10" fill="#78350F"/>
    `)
  }

  // 10. LIBRARY STUDY / UNIVERSITY LECTURE
  if (bg === 'library_study' || bg === 'university_lecture') {
    const isUni = bg === 'university_lecture'
    return svgWrap(`
      <rect width="1920" height="1080" fill="${isUni ? '#F8FAFC' : '#FEF3C7'}"/>
      ${isUni
        ? `<rect x="220" y="90" width="1480" height="520" rx="14" fill="#14532D" stroke="#78350F" stroke-width="18"/>
           <text x="290" y="185" fill="#DCFCE7" font-size="38" font-family="sans-serif" font-weight="bold">KEY HYPOTHESIS &amp; EVIDENCE</text>
           <polyline points="300,480 650,390 1000,410 1520,220" fill="none" stroke="${accent}" stroke-width="8"/>`
        : Array.from({ length: 5 }, (_, row) => `
           <rect x="140" y="${90 + row * 120}" width="1640" height="16" fill="#78350F"/>
           ${Array.from({ length: 18 }, (_, b) => `<rect x="${170 + b * 86}" y="${32 + row * 120}" width="${52 + (b % 3) * 10}" height="58" rx="3" fill="${['#B45309', '#1E3A8A', '#065F46', '#991B1B'][(row + b) % 4]}"/>`).join('')}
          `).join('')}
      <rect x="0" y="795" width="1920" height="285" fill="#D97706" opacity="0.22"/>
    `)
  }

  // 11. MICRO BIOLOGY
  if (bg === 'micro_biology') {
    const cells = Array.from({ length: 14 }, (_, i) => {
      const cx = (i * 173 + 90) % 1840
      const cy = ((i * 127 + 60) % 920) + Math.sin(sec * 1.8 + i) * 24
      const r = 34 + (i % 4) * 22
      return `
        <circle cx="${cx}" cy="${cy.toFixed(1)}" r="${r}" fill="rgba(45,212,191,0.18)" stroke="#2DD4BF" stroke-width="4"/>
        <circle cx="${cx}" cy="${cy.toFixed(1)}" r="${(r * 0.35).toFixed(1)}" fill="${accent}" opacity="0.65"/>
      `
    }).join('')
    return svgWrap(`
      <rect width="1920" height="1080" fill="#042F2E"/>
      ${cells}
    `)
  }

  // 12. Remaining Thematic Environments (Clean Unified Atmospheric Worlds)
  const paletteByBg: Record<string, [string, string, string, string]> = {
    whiteboard: ['#FFFFFF', '#E2E8F0', '#2563EB', 'BOARD'],
    meeting: ['#F1F5F9', '#CBD5E1', '#0F172A', 'MEETING'],
    home_living: ['#FEFCE8', '#FEF08A', '#0F766E', 'LIVING'],
    kitchen_morning: ['#FFF7ED', '#FED7AA', '#EA580C', 'MORNING'],
    konbini_night: ['#0F172A', '#1E293B', '#38BDF8', '24H'],
    city_crosswalk: ['#090D16', '#1E1B4B', '#F43F5E', 'TOKYO'],
    park_sunset: ['#431407', '#9A3412', '#F59E0B', 'SUNSET'],
    gym_health: ['#F0FDF4', '#BBF7D0', '#16A34A', 'HEALTH'],
    tech_datacenter: ['#020617', '#0F172A', '#22D3EE', 'AI CORE'],
    finance_grid: ['#0F172A', '#1E293B', '#10B981', 'FINANCE'],
    history_archive: ['#FEF3C7', '#FDE68A', '#78350F', 'ARCHIVE'],
    debate_stage: ['#111827', '#1F2937', '#F5C518', 'VERSUS'],
  }
  const [c1, c2, cAcc] = paletteByBg[bg] ?? ['#F8FAFC', '#E2E8F0', accent, 'SCENE']
  const dark = isDarkEnvironment(bg)
  const gridStroke = dark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.06)'
  return svgWrap(`
    <defs><linearGradient id="envg-${bg}" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs>
    <rect width="1920" height="1080" fill="url(#envg-${bg})"/>
    <g stroke="${gridStroke}" stroke-width="2">
      <line x1="0" y1="270" x2="1920" y2="270"/><line x1="0" y1="540" x2="1920" y2="540"/><line x1="0" y1="810" x2="1920" y2="810"/>
      <line x1="480" y1="0" x2="480" y2="1080"/><line x1="960" y1="0" x2="960" y2="1080"/><line x1="1440" y1="0" x2="1440" y2="1080"/>
    </g>
    <circle cx="${1520 + Math.sin(sec) * 18}" cy="240" r="210" fill="${cAcc}" opacity="0.14"/>
    <circle cx="${320 + Math.cos(sec * 0.8) * 14}" cy="840" r="280" fill="${cAcc}" opacity="0.09"/>
    <rect x="0" y="810" width="1920" height="270" fill="${dark ? 'rgba(0,0,0,0.28)' : 'rgba(15,23,42,0.05)'}"/>
  `)
}
