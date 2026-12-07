import type { ThumbnailPreset, ThumbnailSpec } from '../types'
import { escapeHtml } from './easing'
import { JP_FONT_STACK, renderOutlinedSvgText, renderShuchusenSvg } from './fx'

export function renderThumbnailV2Html(
  spec: ThumbnailSpec,
  assetUrls: Record<string, string> = {},
): string {
  const w = 1280
  const h = 720
  const preset: ThumbnailPreset = spec.preset ?? 'impact_yellow'
  const accent = spec.accent_color || '#F5C518'
  const bgUrl = spec.background_asset_id ? assetUrls[spec.background_asset_id] : undefined
  const charUrl = spec.character_asset_id ? assetUrls[spec.character_asset_id] : undefined

  const paletteMap: Record<ThumbnailPreset, { bg: string; topBg: string; mainFill: string; subBg: string; subFg: string }> = {
    impact_yellow: { bg: 'linear-gradient(135deg, #0F172A 0%, #1E293B 100%)', topBg: '#FFFFFF', mainFill: accent, subBg: '#FFFFFF', subFg: '#111111' },
    split_vs: { bg: 'linear-gradient(90deg, #7F1D1D 0%, #111827 50%, #065F46 100%)', topBg: '#FDE047', mainFill: '#FFFFFF', subBg: accent, subFg: '#111111' },
    magazine_clean: { bg: 'linear-gradient(135deg, #F8FAFC 0%, #E2E8F0 100%)', topBg: '#0F172A', mainFill: '#0F172A', subBg: accent, subFg: '#111111' },
    shock_red: { bg: 'linear-gradient(135deg, #450A0A 0%, #991B1B 100%)', topBg: '#FEF08A', mainFill: '#FFFFFF', subBg: '#FACC15', subFg: '#111111' },
    manga_pop: { bg: 'linear-gradient(135deg, #1E1B4B 0%, #312E81 100%)', topBg: '#FFFFFF', mainFill: accent, subBg: '#EF4444', subFg: '#FFFFFF' },
  }
  const style = paletteMap[preset]
  const isLight = preset === 'magazine_clean'

  return `
    <div style="
      position:relative; width:${w}px; height:${h}px; overflow:hidden;
      background:${style.bg}; font-family:${escapeHtml(JP_FONT_STACK)};
    ">
      ${bgUrl ? `<img src="${escapeHtml(bgUrl)}" style="position:absolute; inset:0; width:100%; height:100%; object-fit:cover; opacity:0.55;" />` : ''}
      <div style="position:absolute; inset:0; background:${isLight ? 'linear-gradient(90deg, rgba(255,255,255,0.92), rgba(255,255,255,0.35))' : 'linear-gradient(90deg, rgba(8,12,24,0.92) 0%, rgba(8,12,24,0.55) 68%, rgba(8,12,24,0.18) 100%)'};"></div>
      ${preset === 'manga_pop' || preset === 'shock_red' ? renderShuchusenSvg(2, w, h, accent) : ''}
      ${charUrl ? `<img src="${escapeHtml(charUrl)}" style="position:absolute; right:26px; bottom:0; height:680px; max-width:520px; object-fit:contain; filter:drop-shadow(0 12px 32px rgba(0,0,0,0.55));" />` : ''}

      <div style="position:relative; z-index:10; padding:42px 54px; max-width:${charUrl ? '840px' : '1160px'}; height:100%; display:flex; flex-direction:column; justify-content:space-between; box-sizing:border-box;">
        <div>
          ${spec.channel_name ? `<div style="display:inline-block; background:${accent}; color:#111111; font-weight:900; font-size:28px; padding:8px 24px; border-radius:12px; border:3px solid #111111; box-shadow:0 6px 0 #111111;">${escapeHtml(spec.channel_name)}</div>` : ''}
        </div>

        <div style="display:flex; flex-direction:column; gap:14px;">
          ${spec.top_line ? `<div>${renderOutlinedSvgText(spec.top_line, 54, isLight ? '#0F172A' : '#FFFFFF', isLight ? '#FFFFFF' : '#090D16', 12, 820, 'left')}</div>` : ''}
          ${spec.main_line ? `<div style="transform:rotate(-1.2deg);">${renderOutlinedSvgText(spec.main_line, 98, style.mainFill, '#090D16', 20, 960, 'left')}</div>` : ''}
        </div>

        <div>
          ${spec.sub_line ? `<div style="display:inline-block; background:${style.subBg}; color:${style.subFg}; font-weight:900; font-size:40px; padding:12px 32px; border-radius:16px; border:4px solid #111111; box-shadow:0 8px 0 #111111;">${escapeHtml(spec.sub_line)}</div>` : ''}
        </div>
      </div>
    </div>
  `
}
