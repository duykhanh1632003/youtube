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
  variantSeed = 0,
  secondaryAccent = '#38BDF8',
): string {
  const sec = frame / Math.max(1, fps)
  const bg = backgroundId || 'office'
  const v = Math.abs(Math.round(variantSeed || 0)) % 3
  const flipX = v === 1
  const uid = `env_${bg}_${v}`

  const svgWrap = (inner: string) =>
    `<svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" style="position:absolute; inset:0; width:100%; height:100%;"><g ${flipX ? 'transform="translate(1920,0) scale(-1,1)"' : ''}>${inner}</g></svg>`

  // Subtle ambient particles that vary by variantSeed so two videos never share identical flat backdrops
  const renderAmbientMotes = (color: string, count = 12, dark = true) =>
    Array.from({ length: count }, (_, i) => {
      const mx = ((i * 193 + v * 271 + 80) % 1800) + 60
      const my = ((i * 137 + v * 151 + 60) % 860) + 60 + Math.sin(sec * 1.4 + i) * 14
      const mr = 3 + ((i + v) % 4) * 2.5
      return `<circle cx="${mx}" cy="${my.toFixed(1)}" r="${mr}" fill="${i % 2 === 0 ? color : secondaryAccent}" opacity="${dark ? 0.18 : 0.12}"/>`
    }).join('')

  // 1. SCIENCE LAB (Clean open center stage — instruments frame outer edges, zero centered text clutter!)
  if (bg === 'science_lab') {
    const b1 = (sec * 44) % 58
    const b2 = (sec * 62 + 24) % 58
    const topC = ['#081126', '#0D132B', '#071A24'][v]
    const botC = ['#162447', '#1E1B4B', '#0F293A'][v]
    return svgWrap(`
      <defs>
        <linearGradient id="${uid}_bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${topC}"/><stop offset="100%" stop-color="${botC}"/></linearGradient>
      </defs>
      <rect width="1920" height="1080" fill="url(#${uid}_bg)"/>
      <g opacity="0.10" stroke="${secondaryAccent}" stroke-width="1.5">
        <line x1="0" y1="240" x2="1920" y2="240"/><line x1="0" y1="520" x2="1920" y2="520"/>
        <line x1="360" y1="0" x2="360" y2="820"/><line x1="1560" y1="0" x2="1560" y2="820"/>
      </g>
      ${renderAmbientMotes(accent, 12, true)}
      <!-- Lab Bench Horizon -->
      <rect x="0" y="812" width="1920" height="268" fill="#0F172A" opacity="0.82"/>
      <rect x="0" y="804" width="1920" height="10" fill="${secondaryAccent}" opacity="0.32"/>
      <!-- Left Edge Erlenmeyer Flask -->
      <g opacity="0.72">
        <path d="M 145 565 L 145 635 L 78 794 Q 70 804 86 804 L 244 804 Q 260 804 252 794 L 185 635 L 185 565 Z" fill="rgba(56,189,248,0.14)" stroke="${secondaryAccent}" stroke-width="3.5"/>
        <path d="M 104 736 L 226 736 L 248 798 L 82 798 Z" fill="${secondaryAccent}" opacity="0.58"/>
        <circle cx="152" cy="${784 - b1}" r="7" fill="#E0F2FE" opacity="0.8"/>
        <circle cx="178" cy="${774 - b2}" r="5" fill="${accent}" opacity="0.75"/>
      </g>
      <!-- Right Edge Microscope Silhouette -->
      <g opacity="0.68">
        <rect x="1650" y="772" width="168" height="32" rx="8" fill="#334155"/>
        <path d="M 1730 555 L 1790 590 L 1726 696 L 1666 660 Z" fill="${secondaryAccent}" opacity="0.65"/>
        <path d="M 1756 626 Q 1826 675 1775 774" fill="none" stroke="#64748B" stroke-width="18" stroke-linecap="round"/>
      </g>
    `)
  }

  // 2. BRAIN COSMOS
  if (bg === 'brain_cosmos') {
    const pulse = (sec * 1.3) % 1
    const coreC = ['#1E1B4B', '#132A46', '#2A1237'][v]
    const nodes = [
      [190, 220], [420, 150], [280, 520], [640, 260], [960, 160],
      [1280, 250], [1560, 180], [1710, 460], [1480, 680], [440, 760], [960, 790],
    ]
    const links = [[0, 1], [0, 2], [1, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [2, 9], [9, 10], [10, 8]]
    const linkSvg = links.map(([a, b], i) => {
      const [x1, y1] = nodes[a]
      const [x2, y2] = nodes[b]
      const t = (pulse + i * 0.14) % 1
      const px = x1 + (x2 - x1) * t
      const py = y1 + (y2 - y1) * t
      return `
        <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${secondaryAccent}" stroke-width="2" opacity="0.24"/>
        <circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="5" fill="${accent}" opacity="0.82"/>
      `
    }).join('')
    const nodeSvg = nodes.map(([x, y], i) =>
      `<circle cx="${x}" cy="${y}" r="${9 + (i % 3) * 4}" fill="${secondaryAccent}" stroke="#E0F2FE" stroke-width="2" opacity="0.52"/>`,
    ).join('')
    return svgWrap(`
      <defs><radialGradient id="${uid}_br" cx="50%" cy="45%" r="68%"><stop offset="0%" stop-color="${coreC}"/><stop offset="100%" stop-color="#060913"/></radialGradient></defs>
      <rect width="1920" height="1080" fill="url(#${uid}_br)"/>
      ${linkSvg}${nodeSvg}
    `)
  }

  // 3. CAFE RAIN
  if (bg === 'cafe_rain') {
    const steam = Math.sin(sec * 2.4) * 9
    const wallC = ['#1C1613', '#171C24', '#231815'][v]
    const drops = Array.from({ length: 22 }, (_, i) => {
      const x = 140 + (i * 73) % 1640
      const y = ((i * 113 + frame * 17) % 620) + 60
      return `<line x1="${x}" y1="${y}" x2="${x - 14}" y2="${y + 38}" stroke="#93C5FD" stroke-width="2.4" opacity="0.36"/>`
    }).join('')
    return svgWrap(`
      <rect width="1920" height="1080" fill="${wallC}"/>
      <rect x="110" y="64" width="1700" height="660" rx="20" fill="#0B1324" stroke="#5C2D16" stroke-width="14"/>
      <g opacity="0.28" fill="#334155">
        <rect x="190" y="380" width="130" height="340"/><rect x="350" y="300" width="150" height="420"/>
        <rect x="1400" y="320" width="160" height="400"/><rect x="1590" y="250" width="165" height="470"/>
      </g>
      ${drops}
      <ellipse cx="360" cy="180" rx="190" ry="75" fill="${accent}" opacity="0.14"/>
      <ellipse cx="1560" cy="180" rx="190" ry="75" fill="${accent}" opacity="0.14"/>
      <rect x="0" y="805" width="1920" height="275" fill="#3B1806"/>
      <rect x="0" y="792" width="1920" height="18" fill="#6C3414"/>
      <path d="M 1640 715 L 1715 715 L 1705 792 L 1650 792 Z" fill="#F8FAFC" opacity="0.88"/>
      <path d="M 1674 ${700 - Math.abs(steam)} Q 1692 ${666 - steam} 1676 630" fill="none" stroke="#E2E8F0" stroke-width="4.5" stroke-linecap="round" opacity="0.48"/>
    `)
  }

  // 4. TRAIN / COMMUTER TRAIN
  if (bg === 'train') {
    const cityScroll = (frame * 22) % 1920
    const sway = Math.sin(sec * 2.9) * 4.5
    const skyC = ['#BAE6FD', '#FED7AA', '#C7D2FE'][v]
    return svgWrap(`
      <rect width="1920" height="1080" fill="#E2E8F0"/>
      ${[150, 725, 1300].map(wx => `
        <rect x="${wx}" y="135" width="470" height="420" rx="26" fill="${skyC}" stroke="#64748B" stroke-width="12"/>
        <clipPath id="${uid}_tw_${wx}"><rect x="${wx + 6}" y="141" width="458" height="408" rx="20"/></clipPath>
        <g clip-path="url(#${uid}_tw_${wx})" opacity="0.48">
          <rect x="${wx + ((80 - cityScroll) % 480 + 480) % 480 - 60}" y="310" width="90" height="250" fill="#64748B"/>
          <rect x="${wx + ((260 - cityScroll) % 480 + 480) % 480 - 60}" y="255" width="110" height="305" fill="#475569"/>
        </g>
      `).join('')}
      <line x1="0" y1="84" x2="1920" y2="84" stroke="#475569" stroke-width="10"/>
      ${[280, 620, 1300, 1640].map(sx => `
        <g transform="rotate(${sway.toFixed(1)} ${sx} 84)" opacity="0.75">
          <line x1="${sx}" y1="84" x2="${sx}" y2="196" stroke="#334155" stroke-width="5"/>
          <circle cx="${sx}" cy="218" r="20" fill="none" stroke="#F8FAFC" stroke-width="8"/>
        </g>
      `).join('')}
      <rect x="0" y="785" width="1920" height="295" fill="#CBD5E1"/>
      <rect x="110" y="720" width="1700" height="75" rx="16" fill="${secondaryAccent}" opacity="0.55"/>
    `)
  }

  // 5. BEDROOM NIGHT
  if (bg === 'bedroom_night') {
    const twinkle = 0.5 + 0.4 * Math.sin(sec * 2.2)
    const nightC = ['#090F1D', '#101026', '#0A1922'][v]
    return svgWrap(`
      <rect width="1920" height="1080" fill="${nightC}"/>
      <rect x="0" y="805" width="1920" height="275" fill="#182235"/>
      <rect x="1330" y="96" width="460" height="380" rx="16" fill="#060B16" stroke="#2D3B52" stroke-width="12"/>
      <circle cx="1450" cy="195" r="40" fill="#FEF08A" opacity="0.88"/>
      <circle cx="1640" cy="165" r="3.5" fill="#FFFFFF" opacity="${twinkle.toFixed(2)}"/>
      <circle cx="1705" cy="235" r="3" fill="#FFFFFF" opacity="${twinkle.toFixed(2)}"/>
      <ellipse cx="260" cy="720" rx="220" ry="95" fill="${accent}" opacity="0.13"/>
      <polygon points="230,635 290,635 310,685 210,685" fill="${accent}" opacity="0.82"/>
    `)
  }

  // 6. OFFICE / MODERN STUDIO OFFICE (Clean center, soft architectural skyline on edges)
  if (bg === 'office') {
    const wallTop = ['#F8FAFC', '#FFFBEB', '#F0F9FF'][v]
    const wallBot = ['#E2E8F0', '#F3EFE6', '#E0F2FE'][v]
    return svgWrap(`
      <defs>
        <linearGradient id="${uid}_of" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${wallTop}"/><stop offset="100%" stop-color="${wallBot}"/></linearGradient>
      </defs>
      <rect width="1920" height="1080" fill="url(#${uid}_of)"/>
      <!-- Soft Peripheral Architectural Window Right -->
      <g opacity="0.48">
        <rect x="1340" y="88" width="490" height="440" rx="16" fill="#DBEAFE" stroke="#CBD5E1" stroke-width="10"/>
        <rect x="1395" y="250" width="90" height="278" fill="#93C5FD"/>
        <rect x="1510" y="185" width="110" height="343" fill="#60A5FA"/>
        <rect x="1645" y="225" width="105" height="303" fill="#93C5FD"/>
      </g>
      <!-- Subtle Left Potted Plant & Shelf Framing -->
      <g opacity="0.45">
        <rect x="86" y="160" width="220" height="14" rx="7" fill="#94A3B8"/>
        <rect x="86" y="250" width="170" height="14" rx="7" fill="#94A3B8"/>
        <ellipse cx="145" cy="730" rx="48" ry="68" fill="#34D399"/>
        <rect x="115" y="765" width="60" height="50" rx="8" fill="#64748B"/>
      </g>
      <rect x="0" y="812" width="1920" height="268" fill="#CBD5E1" opacity="0.55"/>
    `)
  }

  // 7. HOSPITAL CLINIC
  if (bg === 'hospital_clinic') {
    const ecgX = (frame * 14) % 320
    const bgC = ['#0B1526', '#0A1F22', '#111827'][v]
    return svgWrap(`
      <rect width="1920" height="1080" fill="${bgC}"/>
      <rect x="0" y="815" width="1920" height="265" fill="#162235"/>
      <g opacity="0.62">
        <rect x="1420" y="120" width="390" height="230" rx="18" fill="#030712" stroke="#334155" stroke-width="8"/>
        <polyline points="1445,235 1525,235 1550,170 1585,300 1615,210 1645,235 1780,235" fill="none" stroke="#10B981" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="${1445 + ecgX}" cy="235" r="7" fill="#34D399"/>
      </g>
      ${renderAmbientMotes('#2DD4BF', 10, true)}
    `)
  }

  // 8. SPACE COSMOS
  if (bg === 'space_cosmos') {
    const orbit = (sec * 22) % 360
    const nebC = ['#2E1065', '#0C4A6E', '#3B0764'][v]
    const stars = Array.from({ length: 34 }, (_, i) => {
      const sx = (i * 197 + v * 130 + 40) % 1920
      const sy = (i * 131 + 20) % 900
      return `<circle cx="${sx}" cy="${sy}" r="${1.4 + (i % 3)}" fill="#FFFFFF" opacity="${(0.35 + 0.45 * Math.sin(sec * 2 + i)).toFixed(2)}"/>`
    }).join('')
    return svgWrap(`
      <defs><radialGradient id="${uid}_sp" cx="68%" cy="36%" r="72%"><stop offset="0%" stop-color="${nebC}"/><stop offset="100%" stop-color="#030611"/></radialGradient></defs>
      <rect width="1920" height="1080" fill="url(#${uid}_sp)"/>
      ${stars}
      <g opacity="0.72">
        <circle cx="1610" cy="240" r="115" fill="${secondaryAccent}" opacity="0.55"/>
        <ellipse cx="1610" cy="240" rx="205" ry="42" transform="rotate(-18 1610 240)" fill="none" stroke="${accent}" stroke-width="8" opacity="0.72"/>
        <circle cx="${(1610 + Math.cos(orbit * 0.05) * 220).toFixed(1)}" cy="${(240 + Math.sin(orbit * 0.05) * 58).toFixed(1)}" r="14" fill="#FFFFFF"/>
      </g>
    `)
  }

  // 9. IZAKAYA
  if (bg === 'izakaya') {
    const glow = 0.72 + 0.2 * Math.sin(sec * 2.8)
    return svgWrap(`
      <rect width="1920" height="1080" fill="#23120B"/>
      <rect x="0" y="795" width="1920" height="285" fill="#3E1A08"/>
      ${[220, 1700].map(lx => `
        <line x1="${lx}" y1="0" x2="${lx}" y2="110" stroke="#1C1917" stroke-width="6"/>
        <ellipse cx="${lx}" cy="205" rx="68" ry="92" fill="#DC2626" opacity="${glow.toFixed(2)}" stroke="#7F1D1D" stroke-width="4"/>
      `).join('')}
      ${renderAmbientMotes('#F59E0B', 10, true)}
    `)
  }

  // 10. LIBRARY STUDY / UNIVERSITY LECTURE (Clean center without English dummy text!)
  if (bg === 'library_study' || bg === 'university_lecture') {
    const isUni = bg === 'university_lecture'
    const baseFill = isUni ? ['#F8FAFC', '#F0FDF4', '#EFF6FF'][v] : ['#FDF6E7', '#FAF5FF', '#FFFBEB'][v]
    return svgWrap(`
      <rect width="1920" height="1080" fill="${baseFill}"/>
      <g opacity="0.34">
        ${Array.from({ length: 4 }, (_, row) => `
          <rect x="90" y="${120 + row * 140}" width="320" height="12" rx="4" fill="#78350F"/>
          <rect x="1510" y="${120 + row * 140}" width="320" height="12" rx="4" fill="#78350F"/>
          ${Array.from({ length: 5 }, (_, b) => `
            <rect x="${108 + b * 56}" y="${68 + row * 140}" width="42" height="52" rx="4" fill="${['#B45309', '#1E3A8A', '#065F46', '#991B1B'][(row + b + v) % 4]}"/>
            <rect x="${1528 + b * 56}" y="${68 + row * 140}" width="42" height="52" rx="4" fill="${['#1E3A8A', '#991B1B', '#B45309', '#065F46'][(row + b + v) % 4]}"/>
          `).join('')}
        `).join('')}
      </g>
      <rect x="0" y="815" width="1920" height="265" fill="#D97706" opacity="0.14"/>
    `)
  }

  // 11. MICRO BIOLOGY
  if (bg === 'micro_biology') {
    const bgC = ['#042F2E', '#082F49', '#1E1B4B'][v]
    const cells = Array.from({ length: 12 }, (_, i) => {
      const cx = (i * 183 + v * 97 + 90) % 1840
      const cy = ((i * 137 + 60) % 900) + Math.sin(sec * 1.6 + i) * 20
      const r = 30 + (i % 4) * 20
      return `
        <circle cx="${cx}" cy="${cy.toFixed(1)}" r="${r}" fill="rgba(45,212,191,0.14)" stroke="${secondaryAccent}" stroke-width="3" opacity="0.65"/>
        <circle cx="${cx}" cy="${cy.toFixed(1)}" r="${(r * 0.34).toFixed(1)}" fill="${accent}" opacity="0.48"/>
      `
    }).join('')
    return svgWrap(`
      <rect width="1920" height="1080" fill="${bgC}"/>
      ${cells}
    `)
  }

  // 12. CITY CROSSWALK / KONBINI NIGHT (Atmospheric Tokyo Twilight Skyline)
  if (bg === 'city_crosswalk' || bg === 'konbini_night') {
    const skyTop = ['#070B19', '#130B24', '#06151F'][v]
    const skyBot = ['#1E1B4B', '#1E293B', '#0F2942'][v]
    return svgWrap(`
      <defs><linearGradient id="${uid}_ct" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${skyTop}"/><stop offset="100%" stop-color="${skyBot}"/></linearGradient></defs>
      <rect width="1920" height="1080" fill="url(#${uid}_ct)"/>
      <g opacity="0.32" fill="#0F172A">
        <rect x="70" y="280" width="170" height="540"/><rect x="260" y="360" width="140" height="460"/>
        <rect x="1490" y="250" width="180" height="570"/><rect x="1690" y="340" width="160" height="480"/>
      </g>
      ${renderAmbientMotes(accent, 14, true)}
      <rect x="0" y="820" width="1920" height="260" fill="#090D16"/>
      ${bg === 'city_crosswalk'
        ? Array.from({ length: 7 }, (_, i) => `<polygon points="${260 + i * 210},860 ${350 + i * 210},860 ${390 + i * 210},980 ${220 + i * 210},980" fill="#E2E8F0" opacity="0.16"/>`).join('')
        : `<rect x="1380" y="540" width="460" height="28" rx="6" fill="#38BDF8" opacity="0.55"/><rect x="1380" y="568" width="460" height="18" fill="#10B981" opacity="0.55"/>`
      }
    `)
  }

  // 13. TECH DATACENTER / FINANCE GRID
  if (bg === 'tech_datacenter' || bg === 'finance_grid') {
    const isFin = bg === 'finance_grid'
    const cTop = isFin ? ['#041B15', '#0A192F', '#111827'][v] : ['#030712', '#090D24', '#04161F'][v]
    const cBot = isFin ? ['#062E22', '#0F2942', '#1E293B'][v] : ['#0F172A', '#1E1B4B', '#0B2538'][v]
    const bars = Array.from({ length: 10 }, (_, i) => {
      const bx = i < 5 ? 90 + i * 54 : 1560 + (i - 5) * 54
      const bh = 90 + ((i * 47 + v * 31) % 190) + Math.sin(sec * 2 + i) * 18
      return `<rect x="${bx}" y="${(790 - bh).toFixed(1)}" width="30" height="${bh.toFixed(1)}" rx="5" fill="${i % 2 === 0 ? accent : secondaryAccent}" opacity="0.24"/>`
    }).join('')
    return svgWrap(`
      <defs><linearGradient id="${uid}_tf" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${cTop}"/><stop offset="100%" stop-color="${cBot}"/></linearGradient></defs>
      <rect width="1920" height="1080" fill="url(#${uid}_tf)"/>
      <g stroke="rgba(148,163,184,0.08)" stroke-width="1.5">
        ${Array.from({ length: 12 }, (_, i) => `<line x1="${i * 165}" y1="0" x2="${i * 165}" y2="1080"/>`).join('')}
        ${Array.from({ length: 7 }, (_, i) => `<line x1="0" y1="${i * 160}" x2="1920" y2="${i * 160}"/>`).join('')}
      </g>
      ${bars}
      <rect x="0" y="815" width="1920" height="265" fill="rgba(0,0,0,0.32)"/>
    `)
  }

  // 14. Remaining Thematic Worlds with Multi-Variant Color & Atmospheric Lighting
  const paletteByBg: Record<string, [[string, string], [string, string], [string, string]]> = {
    whiteboard: [['#FFFFFF', '#E2E8F0'], ['#FFFDF7', '#F1EFE7'], ['#F0F9FF', '#E0F2FE']],
    meeting: [['#F1F5F9', '#CBD5E1'], ['#FAF8F5', '#E7E5E4'], ['#EFF6FF', '#DBEAFE']],
    home_living: [['#FEFCE8', '#FDE68A'], ['#FFF7ED', '#FED7AA'], ['#F0FDF4', '#DCFCE7']],
    kitchen_morning: [['#FFF7ED', '#FED7AA'], ['#FEFCE8', '#FEF08A'], ['#ECFDF5', '#D1FAE5']],
    park_sunset: [['#431407', '#9A3412'], ['#3B0764', '#9D174D'], ['#1E1B4B', '#7C2D12']],
    gym_health: [['#F0FDF4', '#BBF7D0'], ['#ECFEFF', '#A5F3FC'], ['#FEFCE8', '#FEF08A']],
    history_archive: [['#FBF3E4', '#EED9B7'], ['#F5F0E6', '#D6C7B2'], ['#FEF3C7', '#FCD34D']],
    debate_stage: [['#090D16', '#1E293B'], ['#1A0B1E', '#2E1065'], ['#0A191E', '#132A38']],
  }
  const variants = paletteByBg[bg] ?? [['#F8FAFC', '#E2E8F0'], ['#FFFBEB', '#FDE68A'], ['#F0F9FF', '#BAE6FD']]
  const [c1, c2] = variants[v]
  const dark = isDarkEnvironment(bg)
  const gridStroke = dark ? 'rgba(255,255,255,0.055)' : 'rgba(15,23,42,0.05)'
  return svgWrap(`
    <defs><linearGradient id="${uid}_gen" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs>
    <rect width="1920" height="1080" fill="url(#${uid}_gen)"/>
    <g stroke="${gridStroke}" stroke-width="1.5">
      <line x1="0" y1="270" x2="1920" y2="270"/><line x1="0" y1="540" x2="1920" y2="540"/><line x1="0" y1="810" x2="1920" y2="810"/>
      <line x1="480" y1="0" x2="480" y2="1080"/><line x1="1440" y1="0" x2="1440" y2="1080"/>
    </g>
    <circle cx="${(1580 + Math.sin(sec) * 20).toFixed(1)}" cy="220" r="230" fill="${accent}" opacity="0.12"/>
    <circle cx="${(280 + Math.cos(sec * 0.8) * 16).toFixed(1)}" cy="820" r="260" fill="${secondaryAccent}" opacity="0.10"/>
    ${renderAmbientMotes(accent, 10, dark)}
    <rect x="0" y="815" width="1920" height="265" fill="${dark ? 'rgba(0,0,0,0.30)' : 'rgba(15,23,42,0.045)'}"/>
  `)
}
