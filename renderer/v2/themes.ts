import type { Palette, TelopStyle, VisualThemeId } from '../types'

export type GenreOverlayKind =
  | 'none'
  | 'film_16mm'
  | 'halftone_press'
  | 'vhs_crt'
  | 'watercolor_storybook'
  | 'noir_cinema'
  | 'washi_japan'
  | 'blueprint_cad'
  | 'chalkboard_dust'

export interface VisualThemeSpec {
  id: Exclude<VisualThemeId, 'auto'>
  label: string
  shortLabel: string
  category: 'vintage_retro' | 'art_cinema' | 'modern_editorial'
  badge: string
  palette: Palette
  secondaryAccent: string
  cardDarkBg: string
  cardLightBg: string
  cardDarkText: string
  cardLightText: string
  cardBorderDark: string
  cardBorderLight: string
  cardRadiusPx: number
  cardShadow: string
  telopDefault: TelopStyle
  headerStyle: 'pill' | 'editorial_slash' | 'glass_tag' | 'nhk_line'
  envVariant: 0 | 1 | 2
  stageFilterCss?: string
  overlayKind?: GenreOverlayKind
}

export const VISUAL_THEMES: Record<Exclude<VisualThemeId, 'auto'>, VisualThemeSpec> = {
  vintage_16mm_film: {
    id: 'vintage_16mm_film',
    label: '🎞️ Vintage 16mm Film (Phim nhựa Thập niên 70 · Màu Kodachrome & Hạt Phim)',
    shortLabel: '🎞️ Vintage 16mm Film',
    category: 'vintage_retro',
    badge: '16MM ARCHIVE',
    palette: { background: '#211811', ink: '#F5E9D0', accent: '#E59A28', muted: '#A8947B' },
    secondaryAccent: '#C2410C',
    cardDarkBg: 'rgba(33, 24, 17, 0.93)',
    cardLightBg: 'rgba(247, 236, 213, 0.95)',
    cardDarkText: '#F8EDD6',
    cardLightText: '#261A11',
    cardBorderDark: '#E59A28',
    cardBorderLight: '#5C3D28',
    cardRadiusPx: 14,
    cardShadow: '0 18px 40px rgba(15, 9, 4, 0.56)',
    telopDefault: 'cinema_clean',
    headerStyle: 'nhk_line',
    envVariant: 2,
    stageFilterCss: 'sepia(0.27) saturate(0.92) contrast(1.06) brightness(0.98)',
    overlayKind: 'film_16mm',
  },
  retro_press_archive: {
    id: 'retro_press_archive',
    label: '📰 Báo Cổ & Halftone In Ấn (Giấy Báo Ngả Màu, Chấm Bi & Dấu Đỏ)',
    shortLabel: '📰 Báo Cổ Halftone',
    category: 'vintage_retro',
    badge: 'RETRO PRESS',
    palette: { background: '#EFE6D2', ink: '#181512', accent: '#B91C1C', muted: '#6B5E4F' },
    secondaryAccent: '#B45309',
    cardDarkBg: 'rgba(28, 23, 19, 0.95)',
    cardLightBg: 'rgba(248, 241, 226, 0.97)',
    cardDarkText: '#F6EFE0',
    cardLightText: '#181512',
    cardBorderDark: '#D97706',
    cardBorderLight: '#181512',
    cardRadiusPx: 6,
    cardShadow: '10px 10px 0px rgba(24, 21, 18, 0.9)',
    telopDefault: 'editorial_bar',
    headerStyle: 'editorial_slash',
    envVariant: 1,
    stageFilterCss: 'sepia(0.16) contrast(1.05)',
    overlayKind: 'halftone_press',
  },
  vhs_90s_analog: {
    id: 'vhs_90s_analog',
    label: '📼 Retro 90s VHS / CRT Nhật (Sọc Màn Hình Analog & Sắc Neon Cổ Điển)',
    shortLabel: '📼 Retro VHS 90s',
    category: 'vintage_retro',
    badge: '90S BROADCAST',
    palette: { background: '#0E0B21', ink: '#F8FAFC', accent: '#FBBF24', muted: '#94A3B8' },
    secondaryAccent: '#F43F5E',
    cardDarkBg: 'rgba(18, 14, 42, 0.93)',
    cardLightBg: 'rgba(247, 244, 255, 0.95)',
    cardDarkText: '#FFFFFF',
    cardLightText: '#140F2D',
    cardBorderDark: '#FBBF24',
    cardBorderLight: '#312E81',
    cardRadiusPx: 10,
    cardShadow: '6px 6px 0px rgba(244, 63, 94, 0.68)',
    telopDefault: 'tv_jp',
    headerStyle: 'pill',
    envVariant: 0,
    stageFilterCss: 'saturate(1.12) contrast(1.06)',
    overlayKind: 'vhs_crt',
  },
  ghibli_watercolor_storybook: {
    id: 'ghibli_watercolor_storybook',
    label: '🎨 Màu Nước Storybook (Đời Thường Ấm Áp · Nắng Sớm & Xanh Đồng Cỏ)',
    shortLabel: '🎨 Màu Nước Storybook',
    category: 'art_cinema',
    badge: 'STORYBOOK ART',
    palette: { background: '#F4F7EC', ink: '#1E2A22', accent: '#EA580C', muted: '#6C7D70' },
    secondaryAccent: '#15803D',
    cardDarkBg: 'rgba(28, 45, 36, 0.92)',
    cardLightBg: 'rgba(253, 252, 245, 0.95)',
    cardDarkText: '#F7FEE7',
    cardLightText: '#1E2A22',
    cardBorderDark: '#F59E0B',
    cardBorderLight: '#3F6212',
    cardRadiusPx: 28,
    cardShadow: '0 18px 38px rgba(30, 58, 38, 0.24)',
    telopDefault: 'cinema_clean',
    headerStyle: 'pill',
    envVariant: 1,
    stageFilterCss: 'saturate(1.06) brightness(1.01)',
    overlayKind: 'watercolor_storybook',
  },
  noir_detective_cinema: {
    id: 'noir_detective_cinema',
    label: '🕵️‍♂️ Noir Cinema Bí Ẩn (Điều Tra Đen-Trắng Tương Phản & Đỏ Thẫm)',
    shortLabel: '🕵️‍♂️ Noir Điện Ảnh',
    category: 'art_cinema',
    badge: 'NOIR DOSSIER',
    palette: { background: '#09090D', ink: '#F4F4F6', accent: '#E11D48', muted: '#71717A' },
    secondaryAccent: '#F59E0B',
    cardDarkBg: 'rgba(12, 12, 16, 0.95)',
    cardLightBg: 'rgba(244, 244, 246, 0.96)',
    cardDarkText: '#FAFAFA',
    cardLightText: '#09090D',
    cardBorderDark: '#E11D48',
    cardBorderLight: '#18181B',
    cardRadiusPx: 8,
    cardShadow: '0 24px 52px rgba(0, 0, 0, 0.72)',
    telopDefault: 'cinema_clean',
    headerStyle: 'nhk_line',
    envVariant: 2,
    stageFilterCss: 'contrast(1.13) saturate(0.78)',
    overlayKind: 'noir_cinema',
  },
  ukiyoe_washi_japan: {
    id: 'ukiyoe_washi_japan',
    label: '🏯 Giấy Washi Nhật Bản (Vân Sóng Seigaiha · Mực Chàm & Đỏ Son Hanko)',
    shortLabel: '🏯 Washi Nhật Bản',
    category: 'art_cinema',
    badge: 'NIPPON WASHI',
    palette: { background: '#F6EFE0', ink: '#172030', accent: '#DC2626', muted: '#6E6558' },
    secondaryAccent: '#B45309',
    cardDarkBg: 'rgba(23, 32, 48, 0.94)',
    cardLightBg: 'rgba(252, 247, 236, 0.96)',
    cardDarkText: '#FEF3C7',
    cardLightText: '#172030',
    cardBorderDark: '#D97706',
    cardBorderLight: '#991B1B',
    cardRadiusPx: 12,
    cardShadow: '0 16px 36px rgba(23, 32, 48, 0.34)',
    telopDefault: 'editorial_bar',
    headerStyle: 'nhk_line',
    envVariant: 0,
    stageFilterCss: 'sepia(0.09) contrast(1.03)',
    overlayKind: 'washi_japan',
  },
  blueprint_engineering: {
    id: 'blueprint_engineering',
    label: '📐 Bản Vẽ Kỹ Thuật Blueprint (Xanh Prussian, Lưới CAD & Nét Phấn Trắng)',
    shortLabel: '📐 Blueprint Kỹ Thuật',
    category: 'art_cinema',
    badge: 'TECHNICAL CAD',
    palette: { background: '#08203E', ink: '#F0F9FF', accent: '#38BDF8', muted: '#7DD3FC' },
    secondaryAccent: '#FACC15',
    cardDarkBg: 'rgba(8, 32, 62, 0.94)',
    cardLightBg: 'rgba(240, 249, 255, 0.96)',
    cardDarkText: '#F0F9FF',
    cardLightText: '#08203E',
    cardBorderDark: '#38BDF8',
    cardBorderLight: '#0369A1',
    cardRadiusPx: 8,
    cardShadow: '0 18px 42px rgba(2, 12, 27, 0.55)',
    telopDefault: 'glass_pill',
    headerStyle: 'editorial_slash',
    envVariant: 1,
    overlayKind: 'blueprint_cad',
  },
  chalkboard_classroom: {
    id: 'chalkboard_classroom',
    label: '🖍️ Bảng Phấn Giảng Đường (Xanh Đá Bảng Đen, Bụi Phấn & Phấn Màu)',
    shortLabel: '🖍️ Bảng Phấn Cổ Điển',
    category: 'vintage_retro',
    badge: 'LECTURE BOARD',
    palette: { background: '#142820', ink: '#F8FAFC', accent: '#FDE047', muted: '#A7F3D0' },
    secondaryAccent: '#FDA4AF',
    cardDarkBg: 'rgba(18, 38, 30, 0.94)',
    cardLightBg: 'rgba(247, 250, 246, 0.96)',
    cardDarkText: '#FEFCE8',
    cardLightText: '#142820',
    cardBorderDark: '#FDE047',
    cardBorderLight: '#166534',
    cardRadiusPx: 16,
    cardShadow: '0 18px 38px rgba(5, 16, 12, 0.54)',
    telopDefault: 'cinema_clean',
    headerStyle: 'pill',
    envVariant: 2,
    overlayKind: 'chalkboard_dust',
  },
  vox_editorial_paper: {
    id: 'vox_editorial_paper',
    label: '📊 Vox Editorial Paper (Báo Chí Hiện Đại · Giấy Kem & Vàng Dạ Quang)',
    shortLabel: '📊 Vox Editorial',
    category: 'modern_editorial',
    badge: 'VOX EDITORIAL',
    palette: { background: '#F7F4EB', ink: '#141923', accent: '#FACC15', muted: '#64748B' },
    secondaryAccent: '#0D9488',
    cardDarkBg: 'rgba(20, 25, 35, 0.94)',
    cardLightBg: 'rgba(252, 250, 243, 0.96)',
    cardDarkText: '#FAF8F2',
    cardLightText: '#141923',
    cardBorderDark: '#FACC15',
    cardBorderLight: '#141923',
    cardRadiusPx: 14,
    cardShadow: '8px 8px 0px rgba(20, 25, 35, 0.85)',
    telopDefault: 'editorial_bar',
    headerStyle: 'editorial_slash',
    envVariant: 0,
  },
  kurzgesagt_cosmic: {
    id: 'kurzgesagt_cosmic',
    label: '🌌 Kurzgesagt Cosmic (Vũ Trụ Khoa Học · Tím Đêm, Cyan & San Hô)',
    shortLabel: '🌌 Khoa Học Vũ Trụ',
    category: 'modern_editorial',
    badge: 'COSMIC SCIENCE',
    palette: { background: '#0B0726', ink: '#F8FAFC', accent: '#22D3EE', muted: '#94A3B8' },
    secondaryAccent: '#FB7185',
    cardDarkBg: 'rgba(19, 14, 52, 0.92)',
    cardLightBg: 'rgba(241, 245, 255, 0.95)',
    cardDarkText: '#F8FAFC',
    cardLightText: '#130E34',
    cardBorderDark: '#22D3EE',
    cardBorderLight: '#312E81',
    cardRadiusPx: 30,
    cardShadow: '0 20px 44px rgba(8, 5, 32, 0.52)',
    telopDefault: 'glass_pill',
    headerStyle: 'glass_tag',
    envVariant: 1,
  },
  nhk_documentary_slate: {
    id: 'nhk_documentary_slate',
    label: '🎥 NHK Documentary Slate (Phim Tài Liệu · Xanh Đá Phiến & Hổ Phách)',
    shortLabel: '🎥 NHK Tài Liệu',
    category: 'modern_editorial',
    badge: 'DOCUMENTARY',
    palette: { background: '#0E1726', ink: '#F1F5F9', accent: '#F59E0B', muted: '#94A3B8' },
    secondaryAccent: '#60A5FA',
    cardDarkBg: 'rgba(14, 23, 38, 0.93)',
    cardLightBg: 'rgba(248, 250, 252, 0.96)',
    cardDarkText: '#F8FAFC',
    cardLightText: '#0F172A',
    cardBorderDark: '#F59E0B',
    cardBorderLight: '#334155',
    cardRadiusPx: 12,
    cardShadow: '0 18px 38px rgba(0, 0, 0, 0.44)',
    telopDefault: 'cinema_clean',
    headerStyle: 'nhk_line',
    envVariant: 2,
  },
  tokyo_pop_variety: {
    id: 'tokyo_pop_variety',
    label: '⚡ Tokyo Pop Variety (Giải Trí Nhật · Hồng Magenta & Xanh Cobalt)',
    shortLabel: '⚡ Tokyo Variety',
    category: 'modern_editorial',
    badge: 'TOKYO VARIETY',
    palette: { background: '#FFFDF9', ink: '#111827', accent: '#EC4899', muted: '#6B7280' },
    secondaryAccent: '#2563EB',
    cardDarkBg: 'rgba(23, 21, 59, 0.94)',
    cardLightBg: 'rgba(255, 255, 255, 0.97)',
    cardDarkText: '#FFFFFF',
    cardLightText: '#111827',
    cardBorderDark: '#EC4899',
    cardBorderLight: '#111827',
    cardRadiusPx: 24,
    cardShadow: '0 10px 0px rgba(17, 24, 39, 0.9)',
    telopDefault: 'tv_jp',
    headerStyle: 'pill',
    envVariant: 0,
  },
  cyber_matrix_neon: {
    id: 'cyber_matrix_neon',
    label: '💻 Cyber Matrix Neon (AI & Công Nghệ · Đen Obsidian & Lục Neon)',
    shortLabel: '💻 Cyber Neon',
    category: 'modern_editorial',
    badge: 'CYBER TECH',
    palette: { background: '#050A0E', ink: '#ECFDF5', accent: '#10B981', muted: '#64748B' },
    secondaryAccent: '#A855F7',
    cardDarkBg: 'rgba(6, 18, 24, 0.93)',
    cardLightBg: 'rgba(236, 253, 245, 0.95)',
    cardDarkText: '#ECFDF5',
    cardLightText: '#06281E',
    cardBorderDark: '#10B981',
    cardBorderLight: '#047857',
    cardRadiusPx: 10,
    cardShadow: '0 0 32px rgba(16, 185, 129, 0.25)',
    telopDefault: 'glass_pill',
    headerStyle: 'glass_tag',
    envVariant: 2,
  },
  warm_cafe_sketchbook: {
    id: 'warm_cafe_sketchbook',
    label: '☕ Warm Cafe Sketchbook (Tâm Lý Đời Sống · Espresso & Kem Latte)',
    shortLabel: '☕ Cafe Sketchbook',
    category: 'modern_editorial',
    badge: 'LIFE & MIND',
    palette: { background: '#FDF8F2', ink: '#291D18', accent: '#EA580C', muted: '#8C7A6B' },
    secondaryAccent: '#D97706',
    cardDarkBg: 'rgba(41, 29, 24, 0.93)',
    cardLightBg: 'rgba(255, 251, 245, 0.96)',
    cardDarkText: '#FEF3C7',
    cardLightText: '#291D18',
    cardBorderDark: '#F59E0B',
    cardBorderLight: '#432818',
    cardRadiusPx: 22,
    cardShadow: '0 16px 34px rgba(41, 29, 24, 0.28)',
    telopDefault: 'editorial_bar',
    headerStyle: 'pill',
    envVariant: 1,
  },
  medical_clean_mint: {
    id: 'medical_clean_mint',
    label: '🩺 Medical Clean Mint (Y Khoa & Sức Khỏe · Trắng Ngọc & Xanh Mint)',
    shortLabel: '🩺 Y Khoa Mint',
    category: 'modern_editorial',
    badge: 'HEALTH & BRAIN',
    palette: { background: '#F0FDFA', ink: '#0F172A', accent: '#14B8A6', muted: '#64748B' },
    secondaryAccent: '#0284C7',
    cardDarkBg: 'rgba(13, 37, 48, 0.93)',
    cardLightBg: 'rgba(255, 255, 255, 0.97)',
    cardDarkText: '#F0FDFA',
    cardLightText: '#0F172A',
    cardBorderDark: '#2DD4BF',
    cardBorderLight: '#0F766E',
    cardRadiusPx: 20,
    cardShadow: '0 16px 36px rgba(15, 118, 110, 0.22)',
    telopDefault: 'cinema_clean',
    headerStyle: 'glass_tag',
    envVariant: 0,
  },
  historical_parchment: {
    id: 'historical_parchment',
    label: '📜 Historical Parchment (Biên Niên Sử · Giấy Cổ Sepia & Đỏ Son)',
    shortLabel: '📜 Sử Thi Cổ Điển',
    category: 'vintage_retro',
    badge: 'HISTORY ARCHIVE',
    palette: { background: '#FBF5E8', ink: '#231811', accent: '#DC2626', muted: '#78685A' },
    secondaryAccent: '#D97706',
    cardDarkBg: 'rgba(35, 24, 17, 0.94)',
    cardLightBg: 'rgba(253, 248, 237, 0.96)',
    cardDarkText: '#FEF3C7',
    cardLightText: '#231811',
    cardBorderDark: '#D97706',
    cardBorderLight: '#7C2D12',
    cardRadiusPx: 12,
    cardShadow: '0 16px 36px rgba(35, 24, 17, 0.38)',
    telopDefault: 'editorial_bar',
    headerStyle: 'nhk_line',
    envVariant: 2,
    stageFilterCss: 'sepia(0.14) contrast(1.03)',
    overlayKind: 'film_16mm',
  },
  wallstreet_emerald: {
    id: 'wallstreet_emerald',
    label: '💹 WallStreet Emerald (Kinh Tế & Đầu Tư · Ngọc Lục Bảo & Vàng)',
    shortLabel: '💹 Tài Chính Emerald',
    category: 'modern_editorial',
    badge: 'FINANCE & CAREER',
    palette: { background: '#071C15', ink: '#F8FAFC', accent: '#EAB308', muted: '#94A3B8' },
    secondaryAccent: '#34D399',
    cardDarkBg: 'rgba(7, 28, 21, 0.94)',
    cardLightBg: 'rgba(248, 250, 252, 0.96)',
    cardDarkText: '#F8FAFC',
    cardLightText: '#06281E',
    cardBorderDark: '#EAB308',
    cardBorderLight: '#065F46',
    cardRadiusPx: 14,
    cardShadow: '0 18px 40px rgba(0, 0, 0, 0.46)',
    telopDefault: 'cinema_clean',
    headerStyle: 'editorial_slash',
    envVariant: 1,
  },
  minimal_nordic_glass: {
    id: 'minimal_nordic_glass',
    label: '💎 Minimal Nordic Glass (Tối Giản Hiện Đại · Kính Mờ Indigo)',
    shortLabel: '💎 Kính Mờ Tối Giản',
    category: 'modern_editorial',
    badge: 'MODERN INSIGHT',
    palette: { background: '#0F172A', ink: '#F8FAFC', accent: '#818CF8', muted: '#94A3B8' },
    secondaryAccent: '#F472B6',
    cardDarkBg: 'rgba(17, 24, 39, 0.86)',
    cardLightBg: 'rgba(248, 250, 252, 0.93)',
    cardDarkText: '#F8FAFC',
    cardLightText: '#1E1B4B',
    cardBorderDark: '#818CF8',
    cardBorderLight: '#4338CA',
    cardRadiusPx: 26,
    cardShadow: '0 22px 46px rgba(15, 23, 42, 0.42)',
    telopDefault: 'glass_pill',
    headerStyle: 'glass_tag',
    envVariant: 0,
  },
}

export const VISUAL_THEME_LIST: VisualThemeSpec[] = Object.values(VISUAL_THEMES)

function hashSeed(str: string): number {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export function resolveVisualTheme(
  themeId: VisualThemeId | undefined | null,
  seedHint = '',
): VisualThemeSpec {
  if (themeId && themeId !== 'auto' && themeId in VISUAL_THEMES) {
    return VISUAL_THEMES[themeId]
  }
  const keys = Object.keys(VISUAL_THEMES) as Exclude<VisualThemeId, 'auto'>[]
  const idx = hashSeed(seedHint || 'studio-default') % keys.length
  return VISUAL_THEMES[keys[idx]]
}

/**
 * Renders authentic cinematic & era post-processing overlays (Vintage 16mm film gate & grain,
 * Retro halftone press dots, 90s VHS scanlines, Ghibli watercolor wash, Noir vignette,
 * Japanese Washi Seigaiha pattern, Blueprint CAD grid, Chalkboard dust) safely over the stage!
 */
export function renderGenreAtmosphereOverlayHtml(
  theme: VisualThemeSpec,
  frame: number,
  fps: number,
  w: number,
  h: number,
): string {
  const kind = theme.overlayKind ?? 'none'
  if (kind === 'none') return ''

  const safeFps = Math.max(15, fps)
  const sec = frame / safeFps

  if (kind === 'film_16mm') {
    // Deterministic 16mm projector dust, fine vertical hairline & warm Kodachrome film gate corners
    const scratchX1 = ((frame * 137) % Math.max(200, w - 240)) + 120
    const scratchX2 = ((frame * 293 + 510) % Math.max(200, w - 240)) + 120
    const speckX = ((frame * 439) % (w - 160)) + 80
    const speckY = ((frame * 271) % (h - 160)) + 80
    const flicker = 0.04 + ((frame * 17) % 5) * 0.008
    return `
      <div style="position:absolute; inset:0; pointer-events:none; z-index:16;">
        <div style="position:absolute; inset:0; background:radial-gradient(circle at 50% 50%, rgba(255,214,153,${flicker.toFixed(3)}) 45%, rgba(28,16,8,0.52) 100%);"></div>
        <div style="position:absolute; inset:14px; border:2px solid rgba(245,222,179,0.22); border-radius:26px; box-shadow:0 0 0 22px rgba(15,9,4,0.46);"></div>
        <svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="position:absolute; inset:0; opacity:0.32;">
          <line x1="${scratchX1}" y1="0" x2="${scratchX1 + 2}" y2="${h}" stroke="#FDE68A" stroke-width="1.1" opacity="0.42"/>
          ${frame % 3 === 0 ? `<line x1="${scratchX2}" y1="0" x2="${scratchX2 - 1}" y2="${h}" stroke="#1C1917" stroke-width="1.3" opacity="0.35"/>` : ''}
          ${frame % 2 === 0 ? `<circle cx="${speckX}" cy="${speckY}" r="2.2" fill="#FEF3C7" opacity="0.55"/>` : ''}
        </svg>
      </div>
    `
  }

  if (kind === 'halftone_press') {
    return `
      <div style="position:absolute; inset:0; pointer-events:none; z-index:16;">
        <div style="position:absolute; inset:0; background-image:radial-gradient(rgba(24,21,18,0.12) 1.25px, transparent 1.25px); background-size:12px 12px; opacity:0.58;"></div>
        <div style="position:absolute; inset:18px; border:3px double rgba(24,21,18,0.34);"></div>
        <div style="position:absolute; inset:0; box-shadow:inset 0 0 110px rgba(120,92,58,0.26);"></div>
      </div>
    `
  }

  if (kind === 'vhs_crt') {
    const bandY = Math.round(((sec * 160) % (h + 120)) - 60)
    const totalSec = Math.floor(sec)
    const mm = String(Math.floor(totalSec / 60)).padStart(2, '0')
    const ss = String(totalSec % 60).padStart(2, '0')
    const ff = String(frame % 30).padStart(2, '0')
    return `
      <div style="position:absolute; inset:0; pointer-events:none; z-index:16;">
        <div style="position:absolute; inset:0; background:repeating-linear-gradient(0deg, rgba(0,0,0,0.16) 0px, rgba(0,0,0,0.16) 2px, transparent 2px, transparent 5px);"></div>
        <div style="position:absolute; left:0; right:0; top:${bandY}px; height:44px; background:linear-gradient(180deg, transparent, rgba(255,255,255,0.055), transparent);"></div>
        <div style="position:absolute; right:36px; top:24px; font-family:monospace; font-size:20px; font-weight:900; letter-spacing:0.14em; color:rgba(254,240,138,0.78); text-shadow:2px 0 rgba(244,63,94,0.6), -2px 0 rgba(56,189,248,0.6);">
          PLAY ▶ SP 00:${mm}:${ss}:${ff}
        </div>
        <div style="position:absolute; inset:0; box-shadow:inset 0 0 130px rgba(5,4,16,0.62);"></div>
      </div>
    `
  }

  if (kind === 'watercolor_storybook') {
    return `
      <div style="position:absolute; inset:0; pointer-events:none; z-index:16;">
        <div style="position:absolute; inset:0; background:
          radial-gradient(circle at 6% 8%, rgba(251,191,36,0.18), transparent 36%),
          radial-gradient(circle at 94% 12%, rgba(52,211,153,0.15), transparent 38%),
          radial-gradient(circle at 8% 92%, rgba(251,113,133,0.14), transparent 34%);"></div>
        <div style="position:absolute; inset:14px; border:3px solid rgba(255,253,245,0.55); border-radius:28px;"></div>
      </div>
    `
  }

  if (kind === 'noir_cinema') {
    return `
      <div style="position:absolute; inset:0; pointer-events:none; z-index:16;">
        <div style="position:absolute; inset:0; background:radial-gradient(ellipse at 50% 46%, transparent 46%, rgba(0,0,0,0.66) 100%);"></div>
        <div style="position:absolute; left:0; right:0; top:0; height:24px; background:rgba(0,0,0,0.82); border-bottom:1.5px solid rgba(225,29,72,0.45);"></div>
        <div style="position:absolute; left:0; right:0; bottom:0; height:18px; background:rgba(0,0,0,0.82); border-top:1.5px solid rgba(225,29,72,0.45);"></div>
      </div>
    `
  }

  if (kind === 'washi_japan') {
    return `
      <div style="position:absolute; inset:0; pointer-events:none; z-index:16;">
        <div style="position:absolute; inset:16px; border:2px solid rgba(180,83,9,0.34);"></div>
        <div style="position:absolute; inset:22px; border:1px solid rgba(220,38,38,0.24);"></div>
        <svg width="200" height="120" viewBox="0 0 200 120" style="position:absolute; right:22px; top:20px; opacity:0.16;">
          <path d="M20,60 A30,30 0 0,1 80,60 A30,30 0 0,1 140,60 A30,30 0 0,1 200,60 M50,90 A30,30 0 0,1 110,90 A30,30 0 0,1 170,90" fill="none" stroke="#991B1B" stroke-width="2.2"/>
          <path d="M30,60 A20,20 0 0,1 70,60 M90,60 A20,20 0 0,1 130,60 M150,60 A20,20 0 0,1 190,60" fill="none" stroke="#B45309" stroke-width="1.8"/>
        </svg>
      </div>
    `
  }

  if (kind === 'blueprint_cad') {
    return `
      <div style="position:absolute; inset:0; pointer-events:none; z-index:16;">
        <div style="position:absolute; inset:0; background-image:
          linear-gradient(rgba(56,189,248,0.09) 1px, transparent 1px),
          linear-gradient(90deg, rgba(56,189,248,0.09) 1px, transparent 1px);
          background-size:48px 48px;"></div>
        <div style="position:absolute; inset:20px; border:1.5px solid rgba(125,211,252,0.34);"></div>
        <div style="position:absolute; right:32px; top:26px; font-family:monospace; font-size:15px; font-weight:700; color:rgba(125,211,252,0.65);">
          CAD // SCALE 1:100 · GRID 48MM
        </div>
      </div>
    `
  }

  if (kind === 'chalkboard_dust') {
    return `
      <div style="position:absolute; inset:0; pointer-events:none; z-index:16;">
        <div style="position:absolute; inset:0; background:
          radial-gradient(ellipse at 30% 25%, rgba(255,255,255,0.065), transparent 45%),
          radial-gradient(ellipse at 74% 68%, rgba(255,255,255,0.055), transparent 48%);"></div>
        <div style="position:absolute; inset:0; border:12px solid rgba(92,58,33,0.48);"></div>
      </div>
    `
  }

  return ''
}
