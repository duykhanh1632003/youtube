import { ArrowDown, ArrowUp, Check, ClipboardCopy, Film, Globe, Plus, Save, Search, ShieldCheck, Sparkles, Trash2, Upload, Users, Video, Wand2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { assets as catalog } from '../../../renderer/assets'
import { drawScene } from '../../../renderer/draw'
import { renderSceneV2Html } from '../../../renderer/v2/stage'
import { VISUAL_THEME_LIST } from '../../../renderer/v2/themes'
import type {
  Background,
  CameraMotionPreset,
  CameraShot,
  Character,
  CharacterAura,
  CharacterEntrance,
  CharacterExit,
  CharacterFraming,
  CharacterPresence,
  CharacterRenderStyle,
  Demo,
  Emotion,
  FxTag,
  Motion,
  Prop,
  ReactionBadge,
  RigId,
  Scene,
  SceneIntent,
  SfxPreset,
  StingerType,
  TelopStyle,
  TemplateId,
  TransitionType,
  VideoFitMode,
  VisualSource,
  VisualThemeId,
} from '../../../renderer/types'
import { api } from '../api'
import type { AssetItem, CustomCharacter, PexelsVideoItem, Project, WebMediaCandidate } from '../studioTypes'
import { ThreeStageCanvas } from './ThreeStageCanvas'
import { Button } from './ui/button'

const TEMPLATES: { id: TemplateId; label: string }[] = [
  { id: 'widescreen_map_journey', label: '🗺️ Widescreen Bản đồ Hành trình Toàn cảnh 1820px (3 Trạm ghim + Tư liệu)' },
  { id: 'panoramic_data_dashboard', label: '📊 Widescreen Bảng điều khiển Số liệu Lớn 1820px (KPI + 3 Thẻ + Ảnh)' },
  { id: 'split_versus_arena', label: '⚡ Widescreen Đấu trường Đối kháng 50/50 (Huy hiệu VS Điện ảnh)' },
  { id: 'quote_cinematic_portrait', label: '🎬 Widescreen Chân dung & Trích dẫn Điện ảnh Cỡ lớn' },
  { id: 'step_roadmap_horizontal', label: '🧭 Widescreen Lộ trình 4 Bước Hành động Ngang Toàn màn hình' },
  { id: 'cinematic_chapter_bumper', label: '🎞️ Widescreen Màn Chuyển Chương Điện ảnh (Chapter Bumper)' },
  { id: 'documentary_evidence_card', label: '📷 Tư liệu / Bằng chứng Thật (Khung Ảnh + Ken Burns + Dấu Năm/Địa điểm)' },
  { id: 'visual_example_split', label: '📷 Ví dụ Thực tế Split-Screen (55% Ảnh Thật + 45% Phân tích)' },
  { id: 'multi_example_grid', label: '📷 Lưới 2-3 Ví dụ Ảnh Thật (Bật sáng theo nhịp đọc)' },
  { id: 'study_paper_cutout', label: '📰 Trích dẫn Bài báo / Nghiên cứu (Bút dạ quang tô sáng)' },
  { id: 'photo_story_fullbleed', label: '🎬 Ảnh Tư liệu Tràn màn hình Điện ảnh (Ẩn nhân vật · NHK/Vox)' },
  { id: 'case_story_spotlight', label: 'Ví dụ Đời thực (Hồ sơ + 3 bước あるある)' },
  { id: 'mechanism_flow', label: 'Sơ đồ Cơ chế Nhân-Quả (A -> B -> C)' },
  { id: 'experiment_versus', label: 'Thí nghiệm Đối chứng (Nhóm A vs Nhóm B)' },
  { id: 'timeline_journey', label: 'Trục Thời gian Biến đổi (Timeline)' },
  { id: 'phone_chat_sim', label: 'Mô phỏng Tin nhắn Điện thoại (LINE/Slack)' },
  { id: 'scale_meter_gauge', label: 'Đồng hồ Đo Năng lượng / Hormone (%)' },
  { id: 'anatomy_hotspot', label: 'Sơ đồ Cấu trúc Não bộ / Điểm nóng Radar' },
  { id: 'custom_code_scene', label: 'AI Code Scene (HTML/SVG hoặc Three.js 3D Tự Viết)' },
  { id: 'three_kinetic_stage', label: '3D Kinetic Stage (WebGL Hook mở đầu)' },
  { id: 'three_bar_chart', label: '3D Bar Chart (Biểu đồ cột 3D)' },
  { id: 'three_floating_cards', label: '3D Floating Cards (Thẻ nổi 3D)' },
  { id: 'three_brain_network', label: '3D Brain Network (Mạng lưới / Tâm lý 3D)' },
  { id: 'three_data_globe', label: '3D Data Globe (Địa cầu dữ liệu 3D)' },
  { id: 'three_glb_showcase', label: '3D GLB Showcase (Trưng bày Model .glb)' },
  { id: 'hook_impact', label: 'Hook Impact (Mở đầu gây tò mò)' },
  { id: 'chapter_title', label: 'Chapter Title (Màn hình chuyển chương)' },
  { id: 'illustrated_story', label: 'Illustrated Story (Tranh AI + Nhân vật)' },
  { id: 'dialogue_duo', label: 'Dialogue Duo (2 nhân vật đối thoại)' },
  { id: 'comparison_ng_ok', label: 'So sánh ❌ NG / ⭕ OK' },
  { id: 'bullet_reveal', label: 'Bullet Reveal (Danh sách 01-02-03)' },
  { id: 'big_stat_counter', label: 'Big Stat Counter (Nhảy số % / Dữ liệu)' },
  { id: 'manga_panels', label: 'Manga Panels (Ô truyện tranh)' },
  { id: 'quote_study', label: 'Quote Study (Trích dẫn nghiên cứu)' },
  { id: 'broll_cinematic', label: 'B-roll Cinematic (Nền Video Clip + Telop)' },
  { id: 'legacy_canvas', label: 'Canvas Stickman v1 (Cổ điển)' },
]
const TRANSITION_OPTIONS: { id: TransitionType; label: string }[] = [
  { id: 'cut', label: 'Cắt thẳng (Cut)' },
  { id: 'hblur', label: '✨ Lướt mờ điện ảnh (Motion Blur · Mới)' },
  { id: 'coverleft', label: '✨ Trượt phủ Trái (Cover Left · Mới)' },
  { id: 'coverright', label: '✨ Trượt phủ Phải (Cover Right · Mới)' },
  { id: 'revealleft', label: '✨ Kéo mở sang Trái (Reveal Left · Mới)' },
  { id: 'revealright', label: '✨ Kéo mở sang Phải (Reveal Right · Mới)' },
  { id: 'vertopen', label: '✨ Mở màn dọc Cinema (Vertical Open · Mới)' },
  { id: 'horzopen', label: '✨ Mở màn ngang Widescreen (Horiz Open · Mới)' },
  { id: 'squeezeh', label: '✨ Ép khung ngang (Squeeze H · Mới)' },
  { id: 'squeezev', label: '✨ Ép khung dọc (Squeeze V · Mới)' },
  { id: 'hlwind', label: '✨ Gió lướt tốc độ Trái (Wind Left · Mới)' },
  { id: 'hrwind', label: '✨ Gió lướt tốc độ Phải (Wind Right · Mới)' },
  { id: 'fadegrays', label: '✨ Phim tài liệu Đen trắng (Fade Grays · Mới)' },
  { id: 'rectcrop', label: '✨ Khung kính chữ nhật (Rect Crop · Mới)' },
  { id: 'fade', label: 'Mờ dần (Fade)' },
  { id: 'fadeblack', label: 'Tối qua đen (Fade Black)' },
  { id: 'fadewhite', label: 'Lóe sáng trắng (Fade White)' },
  { id: 'dissolve', label: 'Hòa tan (Dissolve)' },
  { id: 'smoothleft', label: 'Trượt mượt Trái (Smooth Left)' },
  { id: 'smoothright', label: 'Trượt mượt Phải (Smooth Right)' },
  { id: 'smoothup', label: 'Trượt mượt Lên (Smooth Up)' },
  { id: 'smoothdown', label: 'Trượt mượt Xuống (Smooth Down)' },
  { id: 'slideleft', label: 'Trượt Trái (Slide Left)' },
  { id: 'slideright', label: 'Trượt Phải (Slide Right)' },
  { id: 'wipeleft', label: 'Quét Trái (Wipe Left)' },
  { id: 'wiperight', label: 'Quét Phải (Wipe Right)' },
  { id: 'wipeup', label: 'Quét Lên (Wipe Up)' },
  { id: 'wipedown', label: 'Quét Xuống (Wipe Down)' },
  { id: 'zoomin', label: 'Phóng xuyên cảnh (Zoom In)' },
  { id: 'circleopen', label: 'Mở vòng tròn (Circle Open)' },
  { id: 'circlecrop', label: 'Thu vòng tròn (Circle Crop)' },
  { id: 'radial', label: 'Quét kim đồng hồ (Radial)' },
  { id: 'diagtl', label: 'Quét chéo góc (Diagonal)' },
  { id: 'pixelize', label: 'Vỡ pixel (Pixelize)' },
  { id: 'hlslice', label: 'Cắt lớp ngang (Horiz Slice)' },
]
const STINGER_OPTIONS: { id: StingerType; label: string }[] = [
  { id: 'none', label: 'Không Stinger đồ họa' },
  { id: 'auto', label: '✨ Tự động xoay vòng Stinger' },
  { id: 'diagonal_shutter', label: '⚡ Lá chớp chéo TV Nhật (Diagonal Shutter)' },
  { id: 'split_panels', label: '🎬 Mở cửa đôi Đen-Vàng (Split Panels)' },
  { id: 'radar_iris', label: '🎯 Vòng tâm điểm Khoa học (Radar Iris)' },
  { id: 'neon_scanline', label: '💠 Tia quét Laser Cyber (Neon Scanline)' },
  { id: 'tape_flash', label: '📰 Băng tiêu đề Documentary (Tape Flash)' },
  { id: 'page_turn_glide', label: '📖 Lật trang tạp chí (Page Glide)' },
  { id: 'zoom_portal', label: '🌀 Cổng thu phóng không gian (Zoom Portal)' },
  { id: 'chapter_curtain', label: '🎞️ Màn nhung chuyển chương (Chapter Curtain)' },
]
const CAMERA_SHOTS: { id: CameraShot; label: string }[] = [
  { id: 'auto', label: 'Auto (Theo mẫu)' },
  { id: 'wide', label: 'Toàn cảnh (Wide 1.0x)' },
  { id: 'medium', label: 'Trung cảnh (Medium 1.08x)' },
  { id: 'closeup_left', label: 'Cận nhân vật Trái (1.26x)' },
  { id: 'closeup_right', label: 'Cận nhân vật Phải (1.26x)' },
  { id: 'kenburns_drift', label: 'Lia máy chậm (Ken Burns)' },
  { id: 'impact_punch', label: 'Đẩy zoom kịch tính (Punch)' },
  { id: 'spotlight_speaker', label: 'Tâm điểm người đang nói' },
]
const ENTRANCE_OPTIONS: { id: CharacterEntrance; label: string }[] = [
  { id: 'none', label: 'Vào thẳng (Không)' },
  { id: 'walk_in', label: 'Đi bộ bước vào (Walk In)' },
  { id: 'slide_left', label: 'Trượt từ Trái' },
  { id: 'slide_right', label: 'Trượt từ Phải' },
  { id: 'pop_bounce', label: 'Nảy Pop Bounce' },
  { id: 'drop_in', label: 'Rơi từ trên xuống' },
  { id: 'zoom_in', label: 'Phóng từ nhỏ ra' },
  { id: 'fade_rise', label: 'Hiện dần + Nổi lên' },
]
const EXIT_OPTIONS: { id: CharacterExit; label: string }[] = [
  { id: 'none', label: 'Giữ nguyên hết cảnh' },
  { id: 'fade_out', label: 'Mờ dần ra (Fade Out)' },
  { id: 'slide_left', label: 'Lướt ra bên Trái' },
  { id: 'slide_right', label: 'Lướt ra bên Phải' },
  { id: 'pop_out', label: 'Thu nhỏ biến mất (Pop Out)' },
]
const AURA_OPTIONS: { id: CharacterAura; label: string }[] = [
  { id: 'none', label: 'Không aura' },
  { id: 'bulb', label: '💡 Bóng đèn nảy ý' },
  { id: 'sweat', label: '💦 Giọt mồ hôi' },
  { id: 'sparkle', label: '✨ Hào quang lấp lánh' },
  { id: 'anger', label: '💢 Gân tức giận' },
  { id: 'question', label: '❓ Dấu hỏi suy tư' },
  { id: 'heart', label: '💗 Trái tim thích thú' },
]
const FX_TAGS: { id: FxTag; label: string }[] = [
  { id: 'shuchusen', label: 'Đường tốc độ 集中線' },
  { id: 'sparkle', label: 'Lấp lánh ✨' },
  { id: 'bokeh', label: 'Bokeh ánh sáng' },
  { id: 'rain', label: 'Mưa rơi' },
  { id: 'shake', label: 'Rung đầu cảnh' },
  { id: 'vignette', label: 'Tối viền góc' },
]
const REACTIONS: ReactionBadge[] = ['none', 'bang', 'question', 'bulb', 'sweat', 'fire']
const SFX_OPTIONS: SfxPreset[] = ['none', 'pop', 'whoosh', 'chime', 'impact', 'buzzer', 'sparkle']
const BACKGROUNDS: Background[] = [
  'office', 'cafe_rain', 'train', 'bedroom_night', 'science_lab', 'brain_cosmos',
  'hospital_clinic', 'university_lecture', 'library_study', 'home_living', 'kitchen_morning',
  'konbini_night', 'city_crosswalk', 'park_sunset', 'gym_health', 'space_cosmos',
  'micro_biology', 'tech_datacenter', 'finance_grid', 'history_archive', 'debate_stage',
  'meeting', 'izakaya', 'whiteboard',
]
const SCENE_INTENTS: { id: SceneIntent; label: string }[] = [
  { id: 'auto', label: 'Auto (Theo Director)' },
  { id: 'hook', label: 'Hook mở màn' },
  { id: 'everyday_case', label: 'Ví dụ Đời thực (あるある)' },
  { id: 'mechanism', label: 'Cơ chế Khoa học / Sơ đồ' },
  { id: 'experiment', label: 'Thí nghiệm / Đối chứng' },
  { id: 'mistake_vs_fix', label: 'Sai lầm NG vs Đúng OK' },
  { id: 'timeline', label: 'Diễn biến Thời gian' },
  { id: 'chat_example', label: 'Tin nhắn Điện thoại' },
  { id: 'summary_action', label: 'Tổng kết & Hành động' },
]
const MOTIONS: Motion[] = [
  'idle', 'walk', 'wave', 'point', 'talk', 'think', 'lie', 'sit', 'surprise', 'look_up', 'blink',
  'nod', 'shake_head', 'jump_cheer', 'point_board', 'think_pose', 'shock_recoil', 'bow_jp', 'angry_stomp',
]
const EMOTIONS: Emotion[] = ['neutral', 'happy', 'worried', 'angry', 'surprised', 'thinking', 'serious']
const PROPS: Prop[] = ['bed', 'alarm_clock', 'thought_bubble', 'laptop', 'phone', 'documents', 'coffee', 'brain', 'bulb', 'question', 'arrow', 'chart', 'experiment']

interface Props {
  project: Project
  assets: AssetItem[]
  customCharacters?: CustomCharacter[]
  onProjectUpdate: (project: Project) => void
  onAssetsReload: () => void
  onJobsRefresh?: () => void
}

function SceneThumb({
  scene,
  demo,
  imageMap,
  assetUrls,
}: {
  scene: Scene
  demo: Demo
  imageMap: Record<string, HTMLImageElement>
  assetUrls: Record<string, string>
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const isV2 = (demo.renderer_mode === 'v2_template') && (scene.template ?? 'legacy_canvas') !== 'legacy_canvas'

  useEffect(() => {
    if (isV2) return
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    drawScene(ctx, scene, Math.floor(scene.duration_frames / 2), demo.fps, catalog, {
      images: imageMap,
      aspect: demo.aspect ?? '16:9',
      palette: demo.palette ?? undefined,
      channelName: demo.channel_name ?? null,
      burnSubtitles: demo.burn_subtitles ?? true,
    })
  }, [scene, demo, imageMap, isV2])

  if (isV2) {
    const html = renderSceneV2Html(scene, Math.floor(scene.duration_frames * 0.65), demo.fps, {
      assetUrls,
      aspect: '16:9',
      palette: demo.palette ?? { background: '#FFFFFF', ink: '#111111', accent: '#F5C518', muted: '#9A9A9A' },
      channelName: demo.channel_name ?? '',
      burnSubtitles: false,
      showProgressBar: false,
      sceneIndex: 0,
      totalScenes: 1,
      visualTheme: demo.visual_theme ?? 'auto',
      variantSeed: demo.variant_seed ?? 0,
    })
    return (
      <div className="relative h-[108px] w-full overflow-hidden rounded-lg border border-border bg-black">
        <div
          style={{ width: '1920px', height: '1080px', transform: 'scale(0.148)', transformOrigin: 'top left', pointerEvents: 'none' }}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </div>
    )
  }

  return <canvas ref={ref} width={320} height={180} className="w-full rounded-lg border border-border bg-muted" />
}

export function StoryboardEditor({ project, assets, customCharacters = [], onProjectUpdate, onAssetsReload, onJobsRefresh }: Props) {
  const [storyboard, setStoryboard] = useState<Demo>(
    project.storyboard ?? {
      schema_version: 1,
      fps: 30,
      aspect: project.aspect,
      renderer_mode: project.renderer_mode ?? 'v2_template',
      style_bible: project.style_bible ?? '',
      channel_name: project.channel_name,
      palette: project.palette,
      burn_subtitles: project.burn_subtitles,
      auto_sfx: true,
      show_progress_bar: true,
      scenes: [
        {
          scene_id: 's001',
          duration_frames: 150,
          title_ja: '1. シーン',
          narration_ja: 'サンプルテキストです。',
          narration_vi: 'Cảnh mẫu.',
          template: 'hook_impact',
          transition: 'cut',
          transition_ms: 350,
          fx: ['shuchusen'],
          reaction_badge: 'question',
          sfx_preset: 'impact',
          template_data: { headline: 'サンプルタイトル', subhead: 'サブタイトル' },
          background_id: 'office',
          background_dim: 0.2,
          visual_style: project.visual_mode,
          telop_style: 'tv_jp',
          characters: [
            { id: 'main', rig_id: 'stickman_v1', x: 0.3, y: 0.66, scale: 0.95, motion: 'talk', accessory: 'hair', travel: 0, emotion: 'neutral', facing: 'right' },
          ],
          props: [],
          events: [],
          camera: { preset: 'slow_zoom', strength: 0.06 },
          text: [],
          pause_after_ms: 400,
        },
      ],
    },
  )
  const [selectedIdx, setSelectedIdx] = useState(0)
  const [saving, setSaving] = useState(false)
  const [codeBusy, setCodeBusy] = useState(false)
  const [codeInstruction, setCodeInstruction] = useState('')
  const [genBusy, setGenBusy] = useState(false)
  const [videoBusy, setVideoBusy] = useState(false)
  const [useFirstFrame, setUseFirstFrame] = useState(true)
  const [pexelsQuery, setPexelsQuery] = useState('')
  const [pexelsResults, setPexelsResults] = useState<PexelsVideoItem[]>([])
  const [webMediaBusy, setWebMediaBusy] = useState(false)
  const [webQuery, setWebQuery] = useState('')
  const [webStrictLicense, setWebStrictLicense] = useState(false)
  const [webResults, setWebResults] = useState<WebMediaCandidate[]>([])
  const [castHostId, setCastHostId] = useState<string>(
    project.speakers?.[0]?.custom_character_id ?? 'char_vtuber_aoi',
  )
  const [castCohostId, setCastCohostId] = useState<string>('')
  const [castRenderStyle, setCastRenderStyle] = useState<CharacterRenderStyle>(
    ((project.storyboard?.scenes?.[0]?.characters?.[0]?.render_style) === '3d') ? '3d' : '2d',
  )
  const [castBusy, setCastBusy] = useState(false)
  const [copiedPrompt, setCopiedPrompt] = useState(false)
  const [copiedVideoPrompt, setCopiedVideoPrompt] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [imageMap, setImageMap] = useState<Record<string, HTMLImageElement>>({})

  useEffect(() => {
    if (project.storyboard) setStoryboard(project.storyboard)
  }, [project.storyboard])

  const assetUrls = useMemo(() => {
    const m: Record<string, string> = {}
    for (const a of assets) m[a.id] = `/api/assets/${a.id}/file`
    return m
  }, [assets])

  useEffect(() => {
    let active = true
    const imgs = assets.filter(a => a.kind === 'background' || a.kind === 'tachie')
    Promise.all(
      imgs.map(
        a =>
          new Promise<[string, HTMLImageElement] | null>(resolve => {
            const img = new Image()
            img.onload = () => resolve([a.id, img])
            img.onerror = () => resolve(null)
            img.src = `/api/assets/${a.id}/file`
          }),
      ),
    ).then(entries => {
      if (!active) return
      const next: Record<string, HTMLImageElement> = {}
      for (const e of entries) if (e) next[e[0]] = e[1]
      setImageMap(next)
    })
    return () => { active = false }
  }, [assets])

  const scenes = storyboard.scenes
  const activeScene = scenes[Math.min(selectedIdx, Math.max(0, scenes.length - 1))]

  const updateActive = (patch: Partial<Scene>) => {
    setStoryboard(prev => ({
      ...prev,
      scenes: prev.scenes.map((s, idx) => (idx === selectedIdx ? { ...s, ...patch } : s)),
    }))
  }

  const updateTemplateData = (patch: Record<string, unknown>) => {
    const current = (activeScene.template_data ?? {}) as Record<string, unknown>
    updateActive({ template_data: { ...current, ...patch } })
  }

  const moveScene = (dir: -1 | 1) => {
    const target = selectedIdx + dir
    if (target < 0 || target >= scenes.length) return
    const next = [...scenes]
      ;[next[selectedIdx], next[target]] = [next[target], next[selectedIdx]]
    setStoryboard(prev => ({ ...prev, scenes: next }))
    setSelectedIdx(target)
  }

  const addScene = () => {
    const num = scenes.length + 1
    const nextScene: Scene = {
      scene_id: `s${String(num).padStart(3, '0')}`,
      duration_frames: 150,
      title_ja: `${num}. シーン`,
      narration_ja: '新しいシーンの説明です。',
      narration_vi: 'Mô tả cảnh mới.',
      template: 'illustrated_story',
      transition: 'fade',
      transition_ms: 350,
      fx: [],
      reaction_badge: 'none',
      sfx_preset: 'pop',
      template_data: {},
      background_id: 'whiteboard',
      background_dim: 0.15,
      visual_style: project.visual_mode,
      telop_style: 'tv_jp',
      characters: [{ id: 'main', rig_id: 'stickman_v1', x: 0.3, y: 0.66, scale: 0.95, motion: 'talk', accessory: 'hair', travel: 0, emotion: 'neutral', facing: 'right' }],
      props: [],
      events: [],
      camera: { preset: 'static', strength: 0 },
      text: [],
      pause_after_ms: 400,
    }
    setStoryboard(prev => ({ ...prev, scenes: [...prev.scenes, nextScene] }))
    setSelectedIdx(scenes.length)
  }

  const removeActive = () => {
    if (scenes.length <= 1) return
    setStoryboard(prev => ({ ...prev, scenes: prev.scenes.filter((_, i) => i !== selectedIdx) }))
    setSelectedIdx(Math.max(0, selectedIdx - 1))
  }

  const handleSave = async () => {
    setSaving(true)
    setErr(null)
    setMsg(null)
    try {
      const updated = await api.updateProject(project.id, { storyboard })
      onProjectUpdate(updated)
      setMsg('Đã lưu phân cảnh (Storyboard).')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi lưu phân cảnh')
    } finally {
      setSaving(false)
    }
  }

  const handleGenerateSceneCode = async (modeOverride?: 'html' | 'three') => {
    const mode = modeOverride ?? activeScene.custom_code_mode ?? 'html'
    setCodeBusy(true)
    setErr(null)
    setMsg(null)
    try {
      await api.updateProject(project.id, { storyboard })
      const res = await api.generateSceneCode(project.id, activeScene.scene_id, {
        mode,
        instruction: codeInstruction,
      })
      onProjectUpdate(res.project)
      setMsg(`AI (${res.meta.model}) đã viết code ${mode.toUpperCase()} cho ${activeScene.scene_id}! ${res.summary_vi || ''}`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi AI Code Scene')
    } finally {
      setCodeBusy(false)
    }
  }

  const applyStarterCustomCode = (mode: 'html' | 'three') => {
    const htmlPreset = `const s = easeOutBack(spring(frame, fps, 2, 175, 14));
const title = escapeHtml(scene.title_ja || scene.narration_ja.slice(0, 32));
return \`
  <div style="position:absolute; inset:0; background:radial-gradient(circle at 20% 20%, #1E293B, #090D16); display:flex; align-items:center; justify-content:center; padding:84px;">
    <div style="width:100%; max-width:1420px; border:3px solid \${pal.accent}; border-radius:26px; padding:48px; background:rgba(15,23,42,0.88); transform:scale(\${(0.9 + 0.1 * s).toFixed(3)});">
      <div style="color:\${pal.accent}; font-weight:900; font-size:24px;">CUSTOM CODE SCENE · \${(progress * 100).toFixed(0)}%</div>
      <div style="margin-top:18px; font-size:54px; font-weight:900; color:#FFFFFF;">\${title}</div>
    </div>
  </div>
\`;`
    const threePreset = `const s = easeOutBack(spring(frame, fps, 0, 170, 14));
const ring = new THREE.Mesh(
  new THREE.TorusKnotGeometry(1.15, 0.34, 96, 20),
  new THREE.MeshStandardMaterial({ color: palette.accent || '#F5C518', metalness: 0.8, roughness: 0.18 })
);
ring.scale.setScalar(Math.max(0.05, s));
ring.rotation.y = t * 0.9;
root.add(ring);`
    updateActive({
      template: 'custom_code_scene',
      custom_code_mode: mode,
      custom_code: mode === 'html' ? htmlPreset : threePreset,
    })
  }

  const handleQuickUploadBg = async (file: File) => {
    setErr(null)
    try {
      const uploaded = await api.uploadAsset(file, { kind: 'background', name: `${activeScene.scene_id} BG` })
      onAssetsReload()
      updateActive({ background_asset_id: uploaded.id })
      setMsg(`Đã gán ảnh nền "${uploaded.name}" cho ${activeScene.scene_id}.`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi tải ảnh nền')
    }
  }

  const handleGenSceneImage = async () => {
    setGenBusy(true)
    setErr(null)
    setMsg(null)
    try {
      await api.updateProject(project.id, { storyboard })
      const res = await api.generateSceneImage(project.id, activeScene.scene_id, {
        prompt_override: activeScene.image_prompt || activeScene.narration_ja,
        kind: 'background',
      })
      onAssetsReload()
      onProjectUpdate(res.project)
      setMsg(`Gemini (${res.model}) đã tạo ảnh nền cho ${activeScene.scene_id}!`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Không tạo được ảnh AI')
    } finally {
      setGenBusy(false)
    }
  }

  const handleGenAllImages = async () => {
    setGenBusy(true)
    setErr(null)
    setMsg(null)
    try {
      await api.updateProject(project.id, { storyboard })
      const res = await api.generateAllImages(project.id)
      onAssetsReload()
      onProjectUpdate(res.project)
      setMsg(`Đã tạo xong ảnh nền AI cho ${res.generated} cảnh còn thiếu!`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi tạo hàng loạt ảnh AI')
    } finally {
      setGenBusy(false)
    }
  }

  const handleQuickUploadVideo = async (file: File) => {
    setErr(null)
    try {
      const uploaded = await api.uploadAsset(file, { kind: 'video_clip', name: `${activeScene.scene_id} Clip` })
      onAssetsReload()
      const takes = [uploaded.id, ...(activeScene.video_takes ?? []).filter(id => id !== uploaded.id)].slice(0, 10)
      updateActive({
        video_asset_id: uploaded.id,
        video_takes: takes,
        visual_source: 'manual_clip',
        template: (activeScene.template ?? 'legacy_canvas') === 'legacy_canvas' ? 'broll_cinematic' : activeScene.template,
      })
      setMsg(`Đã gắn clip "${uploaded.name}" cho ${activeScene.scene_id}.`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi tải video clip')
    }
  }

  const handleGenSceneVideo = async (provider: 'kenburns' | 'veo' | 'comfyui' | 'fal_video' | 'fal_lipsync') => {
    setVideoBusy(true)
    setErr(null)
    setMsg(null)
    try {
      await api.updateProject(project.id, { storyboard })
      const res = await api.generateSceneVideo(project.id, activeScene.scene_id, {
        provider,
        prompt_override: activeScene.video_prompt || activeScene.image_prompt || activeScene.narration_ja,
        use_first_frame: useFirstFrame,
        sync: provider === 'kenburns',
      })
      if (res.mode === 'sync' && res.project) {
        onAssetsReload()
        onProjectUpdate(res.project)
        setMsg(`Đã tạo video chuyển động 0đ (Ken Burns Pro) cho ${activeScene.scene_id}!`)
      } else if (res.job) {
        onJobsRefresh?.()
        setMsg(`Đã xếp hàng gen video AI (${provider}) cho ${activeScene.scene_id} (Job: ${res.job.id}).`)
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi gen video cảnh')
    } finally {
      setVideoBusy(false)
    }
  }

  const handleBatchVideos = async (provider: 'kenburns' | 'veo' | 'comfyui' | 'fal_video') => {
    setVideoBusy(true)
    setErr(null)
    setMsg(null)
    try {
      await api.updateProject(project.id, { storyboard })
      const job = await api.generateBatchVideos(project.id, { provider, use_first_frame: useFirstFrame })
      onJobsRefresh?.()
      setMsg(`Đã xếp hàng gen hàng loạt video (${provider}): ${job.id}.`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi gen video hàng loạt')
    } finally {
      setVideoBusy(false)
    }
  }

  const handleSearchPexels = async () => {
    const q = pexelsQuery.trim() || activeScene.video_prompt || activeScene.image_prompt || ''
    if (!q.trim()) {
      setErr('Nhập từ khóa tiếng Anh để tìm B-roll trên Pexels.')
      return
    }
    setVideoBusy(true)
    setErr(null)
    try {
      const res = await api.searchPexelsVideos(q.slice(0, 80), storyboard.aspect ?? '16:9', 6)
      setPexelsResults(res.videos)
      if (res.videos.length === 0) setMsg('Không tìm thấy clip Pexels khớp từ khóa này.')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi tìm Pexels')
    } finally {
      setVideoBusy(false)
    }
  }

  const handleImportPexels = async (v: PexelsVideoItem) => {
    setVideoBusy(true)
    setErr(null)
    try {
      const res = await api.importStockVideo(project.id, activeScene.scene_id, {
        download_url: v.download_url,
        title: `Pexels · ${v.author}`,
        author: v.author,
        pexels_id: v.pexels_id,
      })
      onAssetsReload()
      onProjectUpdate(res.project)
      setMsg(`Đã tải & gắn B-roll Pexels cho ${activeScene.scene_id}!`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi tải video Pexels')
    } finally {
      setVideoBusy(false)
    }
  }

  const bgAssets = assets.filter(a => a.kind === 'background')
  const tachieAssets = assets.filter(a => a.kind === 'tachie')
  const videoAssets = assets.filter(a => a.kind === 'video_clip')
  const modelAssets = assets.filter(a => a.kind === 'model_3d')
  const sfxAssets = assets.filter(a => a.kind === 'sfx')
  const bgmAssets = assets.filter(a => a.kind === 'bgm')

  const handleAutoDirect = async () => {
    setErr(null)
    setMsg(null)
    setSaving(true)
    try {
      await api.updateProject(project.id, { storyboard })
      const res = await api.autoDirectStoryboard(project.id, 'cinematic')
      setStoryboard(res.project.storyboard ?? storyboard)
      onProjectUpdate(res.project)
      setMsg(`Director v3.5 đã đạo diễn ${res.updated_scenes} cảnh (sân khấu Widescreen 1820px, Stinger đồ họa & chống lặp 5 cảnh)!`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi Auto-Direct')
    } finally {
      setSaving(false)
    }
  }

  const handleApplyProjectCast = async () => {
    if (!castHostId) return
    setCastBusy(true)
    setErr(null)
    setMsg(null)
    try {
      await api.updateProject(project.id, { storyboard })
      const res = await api.applyProjectCast(project.id, {
        host_character_id: castHostId,
        cohost_character_id: castCohostId || null,
        render_style: castRenderStyle,
      })
      if (res.project.storyboard) setStoryboard(res.project.storyboard)
      onProjectUpdate(res.project)
      setMsg(
        `Đã áp dụng ${castCohostId ? '2 nhân vật' : '1 nhân vật duy nhất'} "${res.host.name}" (${castRenderStyle.toUpperCase()})${res.cohost ? ` & "${res.cohost.name}"` : ''} cho toàn bộ ${res.updated_scenes} cảnh!`,
      )
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi đổi nhân vật toàn video')
    } finally {
      setCastBusy(false)
    }
  }

  const handleAutoEnrichWebMedia = async () => {
    setErr(null)
    setMsg(null)
    setWebMediaBusy(true)
    try {
      await api.updateProject(project.id, { storyboard })
      const res = await api.autoEnrichStoryboardMedia(project.id, {
        allow_share_alike: !webStrictLicense,
        force_refresh: false,
        run_director_v3: true,
        use_ai_queries: true,
      })
      onAssetsReload()
      setStoryboard(res.project.storyboard ?? storyboard)
      onProjectUpdate(res.project)
      setMsg(
        `Đã nâng cấp ${res.directed_scenes} phân cảnh (Director v3 chống lặp) & tự động gắn ${res.enriched_scenes} cảnh ảnh tư liệu thực tế an toàn bản quyền (${res.imported_assets} ảnh mới)!`,
      )
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi tự động lấy ảnh tư liệu mạng')
    } finally {
      setWebMediaBusy(false)
    }
  }

  const handleSearchWebMedia = async () => {
    const q = (webQuery.trim() || activeScene.media_query_en || activeScene.image_prompt || activeScene.title_ja || '').trim()
    if (q.length < 2) {
      setErr('Hãy nhập từ khóa (khuyên dùng tiếng Anh, vd: Sydney Opera House, brain MRI, Tokyo train) để tìm ảnh hợp pháp.')
      return
    }
    setWebMediaBusy(true)
    setErr(null)
    try {
      const res = await api.searchWebMedia({
        query: q.slice(0, 120),
        aspect: storyboard.aspect ?? '16:9',
        limit: 8,
        allow_share_alike: !webStrictLicense,
      })
      setWebResults(res.candidates)
      if (res.candidates.length === 0) {
        setMsg('Không tìm thấy ảnh giấy phép thương mại khớp từ khóa này — thử từ khóa tiếng Anh ngắn gọn hơn.')
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi tìm ảnh tư liệu hợp pháp')
    } finally {
      setWebMediaBusy(false)
    }
  }

  const handleAttachWebCandidate = async (cand: WebMediaCandidate, slot: 'primary' | 'secondary') => {
    setWebMediaBusy(true)
    setErr(null)
    try {
      await api.updateProject(project.id, { storyboard })
      const res = await api.importSceneWebMedia(project.id, activeScene.scene_id, {
        ...cand,
        slot,
        allow_share_alike: !webStrictLicense,
      })
      onAssetsReload()
      setStoryboard(res.project.storyboard ?? storyboard)
      onProjectUpdate(res.project)
      setMsg(
        slot === 'secondary'
          ? `Đã thêm ảnh ví dụ phụ "${cand.title}" (${cand.license_code}) vào ${activeScene.scene_id}!`
          : `Đã gắn ảnh tư liệu "${cand.title}" (${cand.license_code}) kèm ghi nguồn bản quyền cho ${activeScene.scene_id}!`,
      )
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi tải ảnh tư liệu')
    } finally {
      setWebMediaBusy(false)
    }
  }

  const handleQuickUploadModel3d = async (file: File) => {
    setErr(null)
    try {
      const uploaded = await api.uploadAsset(file, { kind: 'model_3d', name: `${activeScene.scene_id} 3D Model` })
      onAssetsReload()
      updateActive({ model_asset_id: uploaded.id, template: 'three_glb_showcase' })
      setMsg(`Đã nạp mô hình 3D "${uploaded.name}".`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi tải file .glb/.gltf')
    }
  }

  const updateChar = (cIdx: number, patch: Partial<Character>) => {
    const nextChars = activeScene.characters.map((c, idx) => (idx === cIdx ? { ...c, ...patch } : c))
    updateActive({ characters: nextChars })
  }

  const addChar = () => {
    const id = activeScene.characters.some(c => c.id === 'sub') ? `char_${activeScene.characters.length + 1}` : 'sub'
    updateActive({
      characters: [
        ...activeScene.characters,
        { id, rig_id: 'stickman_v1', x: 0.72, y: 0.66, scale: 0.95, motion: 'idle', accessory: 'tie', travel: 0, emotion: 'neutral', facing: 'left' },
      ],
    })
  }

  const td = (activeScene?.template_data ?? {}) as Record<string, unknown>

  const activeRuntime = useMemo(() => ({
    assetUrls,
    aspect: storyboard.aspect ?? '16:9',
    palette: storyboard.palette ?? { background: '#FFFFFF', ink: '#111111', accent: '#F5C518', muted: '#9A9A9A' },
    channelName: storyboard.channel_name ?? '',
    burnSubtitles: storyboard.burn_subtitles ?? true,
    showProgressBar: storyboard.show_progress_bar ?? true,
    sceneIndex: selectedIdx,
    totalScenes: scenes.length,
    visualTheme: storyboard.visual_theme ?? 'auto',
    variantSeed: storyboard.variant_seed ?? 0,
  }), [assetUrls, storyboard, selectedIdx, scenes.length])

  const activeV2PreviewHtml = useMemo(() => {
    if (!activeScene || storyboard.renderer_mode !== 'v2_template') return ''
    return renderSceneV2Html(activeScene, Math.floor(activeScene.duration_frames * 0.65), storyboard.fps, activeRuntime)
  }, [activeScene, storyboard, activeRuntime])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <strong>{scenes.length} cảnh</strong>
          <label className="flex items-center gap-1.5 text-xs">
            Engine:
            <select
              value={storyboard.renderer_mode ?? 'v2_template'}
              onChange={e => setStoryboard(prev => ({ ...prev, renderer_mode: e.target.value as 'v1_canvas' | 'v2_template' }))}
              className="rounded border border-border bg-background px-2 py-1"
            >
              <option value="v2_template">v2 Pro Template (HTML/SVG)</option>
              <option value="v1_canvas">v1 Canvas Stickman</option>
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-xs">
            Tỷ lệ:
            <select
              value={storyboard.aspect ?? '16:9'}
              onChange={e => setStoryboard(prev => ({ ...prev, aspect: e.target.value as '16:9' | '9:16' }))}
              className="rounded border border-border bg-background px-2 py-1"
            >
              <option value="16:9">16:9 (YouTube)</option>
              <option value="9:16">9:16 (Shorts)</option>
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-xs">
            Phong cách Video:
            <select
              value={storyboard.visual_theme ?? 'auto'}
              onChange={e => {
                const nextTheme = e.target.value as VisualThemeId
                const spec = VISUAL_THEME_LIST.find(t => t.id === nextTheme)
                setStoryboard(prev => ({
                  ...prev,
                  visual_theme: nextTheme,
                  palette: spec ? spec.palette : prev.palette,
                }))
              }}
              className="max-w-[15rem] rounded border border-border bg-background px-2 py-1 font-medium"
            >
              <option value="auto">🎲 Tự đổi mới theo Video (Auto 18 thể loại)</option>
              <optgroup label="🎞️ Vintage, Báo Cổ & Hoài Niệm">
                {VISUAL_THEME_LIST.filter(t => t.category === 'vintage_retro').map(th => (
                  <option key={th.id} value={th.id}>{th.label}</option>
                ))}
              </optgroup>
              <optgroup label="🎨 Nghệ Thuật, Noir & Washi Nhật">
                {VISUAL_THEME_LIST.filter(t => t.category === 'art_cinema').map(th => (
                  <option key={th.id} value={th.id}>{th.label}</option>
                ))}
              </optgroup>
              <optgroup label="📊 Khoa Học & Editorial Hiện Đại">
                {VISUAL_THEME_LIST.filter(t => t.category === 'modern_editorial').map(th => (
                  <option key={th.id} value={th.id}>{th.label}</option>
                ))}
              </optgroup>
            </select>
          </label>
          <label className="flex items-center gap-1 text-xs">
            <input type="checkbox" checked={storyboard.burn_subtitles ?? true} onChange={e => setStoryboard(prev => ({ ...prev, burn_subtitles: e.target.checked }))} />
            Phụ đề Telop
          </label>
          <label className="flex items-center gap-1 text-xs">
            <input type="checkbox" checked={storyboard.auto_sfx ?? true} onChange={e => setStoryboard(prev => ({ ...prev, auto_sfx: e.target.checked }))} />
            Auto-SFX
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={saving || webMediaBusy || scenes.length === 0} onClick={() => void handleAutoEnrichWebMedia()}>
            <Globe size={14} /> {webMediaBusy ? 'Đang săn tư liệu...' : '✨ Đạo diễn v3 + Lấy Ảnh Ví dụ Thực tế (0đ)'}
          </Button>
          <Button size="sm" variant="outline" disabled={saving || scenes.length === 0} onClick={() => void handleAutoDirect()}>
            <Wand2 size={14} /> Auto-Direct v3
          </Button>
          <Button size="sm" variant="outline" disabled={genBusy} onClick={handleGenAllImages}>
            <Sparkles size={14} /> {genBusy ? 'Đang gen...' : 'Gen ảnh AI thiếu'}
          </Button>
          <Button size="sm" variant="outline" disabled={videoBusy} onClick={() => void handleBatchVideos('kenburns')}>
            <Film size={14} /> Ken Burns hàng loạt (0đ)
          </Button>
          <Button size="sm" variant="outline" disabled={videoBusy} onClick={() => void handleBatchVideos('veo')}>
            <Video size={14} /> Gen Video Veo hàng loạt
          </Button>
          <Button size="sm" variant="outline" onClick={addScene}><Plus size={14} /> Thêm cảnh</Button>
          <Button size="sm" disabled={saving} onClick={handleSave}><Save size={14} /> Lưu Storyboard</Button>
        </div>
      </div>

      {customCharacters.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-primary/30 bg-primary/5 px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
              <Users size={14} className="text-primary" /> Nhân vật Toàn Video (2D / 3D · 1-Click):
            </span>
            <div className="inline-flex items-center rounded-full border border-primary/35 bg-background p-0.5">
              <button
                type="button"
                onClick={() => setCastRenderStyle('2d')}
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold transition ${
                  castRenderStyle === '2d' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                🎨 2D Anime
              </button>
              <button
                type="button"
                onClick={() => setCastRenderStyle('3d')}
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold transition ${
                  castRenderStyle === '3d' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                🧊 3D Stylized
              </button>
            </div>
            <label className="inline-flex items-center gap-1">
              <span className="text-muted-foreground">MC Duy nhất:</span>
              <select
                value={castHostId}
                onChange={e => {
                  const nextId = e.target.value
                  setCastHostId(nextId)
                  const found = customCharacters.find(c => c.id === nextId)
                  if ((found?.config as Record<string, unknown> | undefined)?.render_style === '3d') {
                    setCastRenderStyle('3d')
                  }
                }}
                className="rounded-lg border border-border bg-background px-2 py-1 text-xs font-medium"
              >
                {customCharacters.map(c => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </label>
            <label className="inline-flex items-center gap-1">
              <span className="text-muted-foreground">Chế độ:</span>
              <select
                value={castCohostId}
                onChange={e => setCastCohostId(e.target.value)}
                className="rounded-lg border border-border bg-background px-2 py-1 text-xs font-medium"
              >
                <option value="">✓ Chỉ dùng 1 Nhân vật (Gọn đẹp · Khuyên dùng)</option>
                {customCharacters.map(c => (
                  <option key={c.id} value={c.id}>+ Kèm bạn dẫn: {c.name}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" disabled={castBusy || !castHostId} onClick={() => void handleApplyProjectCast()}>
              <Users size={13} /> {castBusy ? 'Đang áp dụng...' : `Áp dụng (${castRenderStyle.toUpperCase()}) Toàn Video`}
            </Button>
          </div>
        </div>
      )}

      {msg && <p className="text-sm text-emerald-600 dark:text-emerald-400">{msg}</p>}
      {err && <p className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-600 dark:text-red-400">{err}</p>}

      <div className="grid gap-4 lg:grid-cols-[19rem_minmax(0,1fr)]">
        {/* Scene cards list */}
        <div className="max-h-[48rem] space-y-2.5 overflow-y-auto pr-1">
          {scenes.map((scene, idx) => (
            <button
              key={scene.scene_id}
              type="button"
              onClick={() => setSelectedIdx(idx)}
              className={`w-full space-y-2 rounded-xl border p-2.5 text-left transition ${idx === selectedIdx ? 'border-primary bg-primary/5' : 'border-border bg-card hover:bg-muted/40'}`}
            >
              <SceneThumb scene={scene} demo={storyboard} imageMap={imageMap} assetUrls={assetUrls} />
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono font-semibold">{scene.scene_id} · {scene.template ?? 'legacy'}</span>
                <span className="text-muted-foreground">{(scene.duration_frames / storyboard.fps).toFixed(1)}s</span>
              </div>
              <p className="line-clamp-2 text-xs text-muted-foreground" lang="ja">{scene.narration_ja}</p>
            </button>
          ))}
        </div>

        {/* Active scene inspector */}
        {activeScene && (
          <div className="space-y-4 rounded-2xl border border-border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <span className="rounded bg-primary/10 px-2 py-0.5 font-mono text-sm font-semibold text-primary">
                  {activeScene.scene_id}
                </span>
                <input
                  type="text"
                  value={activeScene.title_ja ?? ''}
                  onChange={e => updateActive({ title_ja: e.target.value || null })}
                  placeholder="Tiêu đề góc trên (JP)"
                  className="rounded border border-border bg-background px-2 py-1 text-sm font-medium"
                  lang="ja"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <Button size="sm" variant="outline" onClick={() => moveScene(-1)} disabled={selectedIdx === 0}><ArrowUp size={14} /></Button>
                <Button size="sm" variant="outline" onClick={() => moveScene(1)} disabled={selectedIdx === scenes.length - 1}><ArrowDown size={14} /></Button>
                <Button size="sm" variant="ghost" onClick={removeActive} disabled={scenes.length <= 1}><Trash2 size={14} /></Button>
              </div>
            </div>

            {/* Live v2 preview inside inspector */}
            {storyboard.renderer_mode === 'v2_template' && (
              <div className="flex justify-center rounded-xl bg-muted/40 p-2">
                <div
                  className="relative overflow-hidden rounded-lg border border-border bg-black"
                  style={{
                    width: storyboard.aspect === '9:16' ? '238px' : '560px',
                    height: storyboard.aspect === '9:16' ? '422px' : '315px',
                  }}
                >
                  <div
                    style={{
                      width: storyboard.aspect === '9:16' ? '1080px' : '1920px',
                      height: storyboard.aspect === '9:16' ? '1920px' : '1080px',
                      transform: `scale(${storyboard.aspect === '9:16' ? 0.22 : 0.2916})`,
                      transformOrigin: 'top left',
                      pointerEvents: 'none',
                      position: 'relative',
                    }}
                  >
                    <ThreeStageCanvas
                      scene={activeScene}
                      frame={Math.floor(activeScene.duration_frames * 0.65)}
                      fps={storyboard.fps}
                      width={storyboard.aspect === '9:16' ? 1080 : 1920}
                      height={storyboard.aspect === '9:16' ? 1920 : 1080}
                      runtime={activeRuntime}
                      style={{ zIndex: 1 }}
                    />
                    <div style={{ position: 'relative', zIndex: 2 }} dangerouslySetInnerHTML={{ __html: activeV2PreviewHtml }} />
                  </div>
                </div>
              </div>
            )}

            {/* Template, Transition, Stinger, Reaction, Auto-SFX */}
            <div className="grid gap-3 sm:grid-cols-5">
              <label className="space-y-1 text-xs sm:col-span-2">
                <span className="font-medium">Layout Template v2 (36 Mẫu Widescreen)</span>
                <select
                  value={activeScene.template ?? 'illustrated_story'}
                  onChange={e => updateActive({ template: e.target.value as TemplateId })}
                  className="w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm"
                >
                  {TEMPLATES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                </select>
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-medium">Chuyển cảnh FFmpeg</span>
                <select
                  value={activeScene.transition ?? 'cut'}
                  onChange={e => updateActive({ transition: e.target.value as TransitionType })}
                  className="w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm"
                >
                  {TRANSITION_OPTIONS.map(tr => <option key={tr.id} value={tr.id}>{tr.label}</option>)}
                </select>
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-medium">Stinger Đồ họa</span>
                <select
                  value={activeScene.transition_stinger ?? 'none'}
                  onChange={e => updateActive({ transition_stinger: e.target.value as StingerType })}
                  className="w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm"
                >
                  {STINGER_OPTIONS.map(st => <option key={st.id} value={st.id}>{st.label}</option>)}
                </select>
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-medium">Reaction & SFX</span>
                <div className="flex gap-1">
                  <select
                    value={activeScene.reaction_badge ?? 'none'}
                    onChange={e => updateActive({ reaction_badge: e.target.value as ReactionBadge })}
                    className="w-1/2 rounded border border-border bg-background px-1.5 py-1.5"
                  >
                    {REACTIONS.map(r => <option key={r} value={r}>{r}</option>)}
                  </select>
                  <select
                    value={activeScene.sfx_preset ?? 'none'}
                    onChange={e => {
                      const val = e.target.value as SfxPreset
                      updateActive({ sfx_preset: val })
                      if (val !== 'none') void new Audio(`/api/sfx/presets/${val}.wav`).play().catch(() => { })
                    }}
                    className="w-1/2 rounded border border-border bg-background px-1.5 py-1.5"
                  >
                    {SFX_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
              </label>
            </div>

            {/* Camera Rig, Scene Intent & Scene BGM Switch */}
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="space-y-1 text-xs">
                <span className="font-medium">Góc máy Camera (Camera Shot)</span>
                <select
                  value={activeScene.camera_shot ?? 'auto'}
                  onChange={e => updateActive({ camera_shot: e.target.value as CameraShot })}
                  className="w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm"
                >
                  {CAMERA_SHOTS.map(cs => <option key={cs.id} value={cs.id}>{cs.label}</option>)}
                </select>
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-medium">Vai trò nội dung (Scene Intent)</span>
                <select
                  value={activeScene.scene_intent ?? 'auto'}
                  onChange={e => updateActive({ scene_intent: e.target.value as SceneIntent })}
                  className="w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm"
                >
                  {SCENE_INTENTS.map(si => <option key={si.id} value={si.id}>{si.label}</option>)}
                </select>
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-medium">Nhạc nền riêng cảnh (Multi-BGM)</span>
                <select
                  value={activeScene.bgm_asset_id ?? ''}
                  onChange={e => updateActive({ bgm_asset_id: e.target.value || null })}
                  className="w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm"
                >
                  <option value="">-- Dùng BGM chung của Dự án --</option>
                  {bgmAssets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </label>
            </div>

            {/* Template-specific content fields */}
            <div className="space-y-2 rounded-xl border border-border bg-muted/20 p-3 text-xs">
              <span className="font-semibold">Nội dung riêng của Template ({activeScene.template ?? 'illustrated_story'})</span>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="space-y-1">
                  <span>Tiêu đề nổi bật (Headline / Quote)</span>
                  <input
                    type="text" lang="ja"
                    value={String(td.headline ?? td.quote ?? '')}
                    onChange={e => updateTemplateData({ headline: e.target.value, quote: e.target.value })}
                    className="w-full rounded border border-border bg-background px-2 py-1"
                  />
                </label>
                <label className="space-y-1">
                  <span>Dòng phụ / Nguồn (Subhead / Source)</span>
                  <input
                    type="text" lang="ja"
                    value={String(td.subhead ?? td.source_label ?? '')}
                    onChange={e => updateTemplateData({ subhead: e.target.value, source_label: e.target.value })}
                    className="w-full rounded border border-border bg-background px-2 py-1"
                  />
                </label>
              </div>
              {activeScene.template === 'big_stat_counter' && (
                <div className="grid gap-2 sm:grid-cols-3">
                  <label className="space-y-1">
                    <span>Số liệu (Stat Value)</span>
                    <input type="number" value={Number(td.stat_value ?? 72)} onChange={e => updateTemplateData({ stat_value: Number(e.target.value) })} className="w-full rounded border border-border bg-background px-2 py-1" />
                  </label>
                  <label className="space-y-1">
                    <span>Đơn vị (%, 人, 倍...)</span>
                    <input type="text" value={String(td.stat_unit ?? '%')} onChange={e => updateTemplateData({ stat_unit: e.target.value })} className="w-full rounded border border-border bg-background px-2 py-1" />
                  </label>
                  <label className="space-y-1">
                    <span>Nhãn số liệu</span>
                    <input type="text" lang="ja" value={String(td.stat_label ?? '')} onChange={e => updateTemplateData({ stat_label: e.target.value })} className="w-full rounded border border-border bg-background px-2 py-1" />
                  </label>
                </div>
              )}
              {activeScene.template === 'bullet_reveal' && (
                <label className="block space-y-1">
                  <span>Danh sách ý chính (mỗi dòng 1 ý)</span>
                  <textarea
                    rows={3} lang="ja"
                    value={Array.isArray(td.bullets) ? td.bullets.join('\n') : ''}
                    onChange={e => updateTemplateData({ bullets: e.target.value.split('\n').filter(Boolean) })}
                    className="w-full rounded border border-border bg-background p-2"
                  />
                </label>
              )}
              {activeScene.template === 'comparison_ng_ok' && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="space-y-1">
                    <span>Danh sách ❌ NG (mỗi dòng 1 ý)</span>
                    <textarea
                      rows={2} lang="ja"
                      value={Array.isArray(td.ng_items) ? td.ng_items.join('\n') : ''}
                      onChange={e => updateTemplateData({ ng_items: e.target.value.split('\n').filter(Boolean) })}
                      className="w-full rounded border border-border bg-background p-1.5"
                    />
                  </label>
                  <label className="space-y-1">
                    <span>Danh sách ⭕ OK (mỗi dòng 1 ý)</span>
                    <textarea
                      rows={2} lang="ja"
                      value={Array.isArray(td.ok_items) ? td.ok_items.join('\n') : ''}
                      onChange={e => updateTemplateData({ ok_items: e.target.value.split('\n').filter(Boolean) })}
                      className="w-full rounded border border-border bg-background p-1.5"
                    />
                  </label>
                </div>
              )}
              {activeScene.template === 'manga_panels' && (
                <label className="block space-y-1">
                  <span>Nội dung các ô Manga (mỗi dòng 1 ô, tối đa 3 ô)</span>
                  <textarea
                    rows={3} lang="ja"
                    value={Array.isArray(td.panels) ? td.panels.join('\n') : ''}
                    onChange={e => updateTemplateData({ panels: e.target.value.split('\n').filter(Boolean).slice(0, 3) })}
                    className="w-full rounded border border-border bg-background p-2"
                  />
                </label>
              )}
            </div>

            {activeScene.template === 'custom_code_scene' && (
              <div className="space-y-3 rounded-xl border border-cyan-500/40 bg-cyan-500/5 p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-sm">AI Code-to-Scene Studio (`custom_code_scene`)</strong>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      value={activeScene.custom_code_mode ?? 'html'}
                      onChange={e => updateActive({ custom_code_mode: e.target.value as 'html' | 'three' })}
                      className="rounded border border-border bg-background px-2 py-1 text-xs font-medium"
                    >
                      <option value="html">Chế độ HTML/SVG Motion</option>
                      <option value="three">Chế độ Three.js 3D WebGL</option>
                    </select>
                    <Button size="sm" variant="outline" onClick={() => applyStarterCustomCode('html')}>Mẫu HTML</Button>
                    <Button size="sm" variant="outline" onClick={() => applyStarterCustomCode('three')}>Mẫu Three.js</Button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={codeInstruction}
                    onChange={e => setCodeInstruction(e.target.value)}
                    placeholder="Mô tả hiệu ứng muốn AI (`agy`/`claude`/`codex`/`gemini`) code cho cảnh này..."
                    className="min-w-0 flex-1 rounded-lg border border-border bg-background px-2.5 py-1.5"
                  />
                  <Button size="sm" disabled={codeBusy} onClick={() => void handleGenerateSceneCode()}>
                    <Sparkles size={13} /> {codeBusy ? 'AI đang code...' : 'AI Viết Code Scene'}
                  </Button>
                </div>
                <textarea
                  rows={7}
                  value={activeScene.custom_code ?? ''}
                  onChange={e => updateActive({ custom_code: e.target.value })}
                  placeholder="// Nhận ctx = { frame, fps, progress, scene, pal, spring, interpolate, escapeHtml } (HTML) hoặc { THREE, root, t, ... } (Three.js)"
                  className="w-full rounded-lg border border-border bg-background p-2 font-mono text-[11px]"
                />
              </div>
            )}

            {/* FX checkboxes */}
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="font-medium">Hiệu ứng Manga FX:</span>
              {FX_TAGS.map(tag => {
                const active = (activeScene.fx ?? []).includes(tag.id)
                return (
                  <label key={tag.id} className="inline-flex items-center gap-1 rounded border border-border px-2 py-1">
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={e => {
                        const prev = activeScene.fx ?? []
                        updateActive({ fx: e.target.checked ? [...prev, tag.id] : prev.filter(x => x !== tag.id) })
                      }}
                    />
                    {tag.label}
                  </label>
                )
              })}
            </div>

            {/* Background + AI Image Gen + Video Clip Layer */}
            <div className="grid gap-3 md:grid-cols-3">
              <label className="block space-y-1 text-xs">
                <span className="font-medium">Nền mặc định</span>
                <select
                  value={activeScene.background_id}
                  onChange={e => updateActive({ background_id: e.target.value as Background })}
                  className="w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm"
                >
                  {BACKGROUNDS.map(b => <option key={b} value={b}>{b}</option>)}
                </select>
              </label>

              <div className="space-y-1 text-xs">
                <span className="font-medium">Ảnh nền AI / Upload</span>
                <div className="flex gap-1.5">
                  <select
                    value={activeScene.background_asset_id ?? ''}
                    onChange={e => updateActive({ background_asset_id: e.target.value || null })}
                    className="w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm"
                  >
                    <option value="">-- Không --</option>
                    {bgAssets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                  <label className="inline-flex shrink-0 cursor-pointer items-center rounded-lg border border-border px-2 py-1 hover:bg-muted">
                    Upload
                    <input type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void handleQuickUploadBg(f) }} />
                  </label>
                </div>
              </div>

              <label className="space-y-1 text-xs">
                <span className="font-medium">Video Clip B-roll (.mp4)</span>
                <select
                  value={activeScene.video_asset_id ?? ''}
                  onChange={e => updateActive({ video_asset_id: e.target.value || null })}
                  className="w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm"
                >
                  <option value="">-- Không dùng video clip --</option>
                  {videoAssets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted/40 p-2 text-xs">
              <span className="shrink-0 font-medium">Prompt ảnh nền:</span>
              <input
                type="text"
                value={activeScene.image_prompt ?? ''}
                onChange={e => updateActive({ image_prompt: e.target.value })}
                placeholder="Mô tả ảnh nền tiếng Anh..."
                className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1"
              />
              <Button size="sm" disabled={genBusy} onClick={handleGenSceneImage}>
                <Sparkles size={13} /> {genBusy ? 'Đang gen...' : 'Gen ảnh AI'}
              </Button>
              <Button
                size="sm" variant="outline"
                onClick={async () => {
                  await navigator.clipboard.writeText(activeScene.image_prompt ?? '')
                  setCopiedPrompt(true)
                  setTimeout(() => setCopiedPrompt(false), 1500)
                }}
              >
                {copiedPrompt ? <Check size={13} /> : <ClipboardCopy size={13} />}
              </Button>
            </div>

            {/* Video Studio per Scene (v3) */}
            <div className="space-y-3 rounded-xl border border-primary/25 bg-primary/5 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="flex items-center gap-1.5 text-sm">
                  <Video size={15} /> Video Studio cho cảnh {activeScene.scene_id}
                </strong>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={activeScene.visual_source ?? 'v2_template'}
                    onChange={e => updateActive({ visual_source: e.target.value as VisualSource })}
                    className="rounded border border-border bg-background px-2 py-1"
                  >
                    <option value="v2_template">Template Đồ họa 0đ</option>
                    <option value="ai_image_motion">Ảnh AI + Ken Burns 0đ</option>
                    <option value="ai_video">AI Video (Google Veo)</option>
                    <option value="stock_broll">B-roll Stock (Pexels)</option>
                    <option value="manual_clip">Clip tự Upload (.mp4)</option>
                  </select>
                  <select
                    value={activeScene.camera_motion ?? 'auto'}
                    onChange={e => updateActive({ camera_motion: e.target.value as CameraMotionPreset })}
                    className="rounded border border-border bg-background px-2 py-1"
                  >
                    <option value="auto">Cam: Auto</option>
                    <option value="zoom_in">Cam: Zoom In</option>
                    <option value="zoom_out">Cam: Zoom Out</option>
                    <option value="pan_left">Cam: Pan Trái</option>
                    <option value="pan_right">Cam: Pan Phải</option>
                    <option value="dolly_cinematic">Cam: Dolly Điện ảnh</option>
                    <option value="static">Cam: Tĩnh</option>
                  </select>
                  <select
                    value={activeScene.video_fit_mode ?? 'slow_fit'}
                    onChange={e => updateActive({ video_fit_mode: e.target.value as VideoFitMode })}
                    className="rounded border border-border bg-background px-2 py-1"
                  >
                    <option value="slow_fit">Khớp thời lượng: Slow-fit mượt</option>
                    <option value="pingpong">Khớp thời lượng: Ping-pong</option>
                    <option value="trim">Khớp thời lượng: Dừng khung cuối</option>
                    <option value="loop">Khớp thời lượng: Lặp thẳng</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-medium">Prompt Gen Video (Veo / Kling / Sora / Runway)</span>
                  <label className="inline-flex items-center gap-1">
                    <input type="checkbox" checked={useFirstFrame} onChange={e => setUseFirstFrame(e.target.checked)} />
                    Image-to-Video (khóa từ ảnh nền)
                  </label>
                </div>
                <textarea
                  rows={2}
                  value={activeScene.video_prompt ?? ''}
                  onChange={e => updateActive({ video_prompt: e.target.value || null })}
                  placeholder="English video prompt: subject motion, camera dolly/pan, studio lighting, anime/cinematic style..."
                  className="w-full rounded border border-border bg-background p-2"
                />
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" disabled={videoBusy} onClick={() => void handleGenSceneVideo('veo')}>
                    <Video size={13} /> Veo (AI)
                  </Button>
                  <Button size="sm" variant="outline" disabled={videoBusy} onClick={() => void handleGenSceneVideo('comfyui')}>
                    ComfyUI (Wan/LTX)
                  </Button>
                  <Button size="sm" variant="outline" disabled={videoBusy} onClick={() => void handleGenSceneVideo('fal_video')}>
                    fal.ai (Kling/Wan)
                  </Button>
                  <Button size="sm" variant="outline" disabled={videoBusy} onClick={() => void handleGenSceneVideo('fal_lipsync')}>
                    Nhép miệng MuseTalk
                  </Button>
                  <Button size="sm" variant="outline" disabled={videoBusy} onClick={() => void handleGenSceneVideo('kenburns')}>
                    <Film size={13} /> Ken Burns (0đ)
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      await navigator.clipboard.writeText(activeScene.video_prompt ?? activeScene.image_prompt ?? '')
                      setCopiedVideoPrompt(true)
                      setTimeout(() => setCopiedVideoPrompt(false), 1500)
                    }}
                  >
                    {copiedVideoPrompt ? <Check size={13} /> : <ClipboardCopy size={13} />} Copy Video Prompt
                  </Button>
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 hover:bg-muted">
                    <Upload size={13} /> Upload .mp4
                    <input type="file" accept="video/mp4,video/quicktime,video/webm" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void handleQuickUploadVideo(f) }} />
                  </label>
                </div>
              </div>

              {activeScene.video_asset_id && (
                <div className="grid gap-3 rounded-lg border border-border bg-background p-2.5 sm:grid-cols-[14rem_1fr]">
                  <video
                    key={activeScene.video_asset_id}
                    src={`/api/assets/${activeScene.video_asset_id}/file`}
                    controls muted loop playsInline
                    className="h-28 w-full rounded bg-black object-cover"
                  />
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">Clip đang gắn ({activeScene.video_asset_id})</span>
                      <Button size="sm" variant="ghost" onClick={() => updateActive({ video_asset_id: null })}>Gỡ clip</Button>
                    </div>
                    {(activeScene.video_takes?.length ?? 0) > 1 && (
                      <div className="flex flex-wrap gap-1">
                        <span className="text-muted-foreground">Takes:</span>
                        {activeScene.video_takes?.map((tid, tIdx) => (
                          <button
                            key={tid}
                            type="button"
                            onClick={() => updateActive({ video_asset_id: tid })}
                            className={`rounded border px-2 py-0.5 ${tid === activeScene.video_asset_id ? 'border-primary bg-primary/10 font-semibold text-primary' : 'border-border'}`}
                          >
                            Take #{tIdx + 1}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Inline Pexels Stock B-roll Finder */}
              <div className="space-y-2 border-t border-border pt-2">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={pexelsQuery}
                    onChange={e => setPexelsQuery(e.target.value)}
                    placeholder="Tìm B-roll miễn phí trên Pexels (tiếng Anh, vd: tokyo office tired, cafe focus)..."
                    className="min-w-0 flex-1 rounded border border-border bg-background px-2.5 py-1"
                  />
                  <Button size="sm" variant="outline" disabled={videoBusy} onClick={handleSearchPexels}>
                    <Search size={13} /> Tìm Pexels
                  </Button>
                </div>
                {pexelsResults.length > 0 && (
                  <div className="grid gap-2 sm:grid-cols-3">
                    {pexelsResults.map(pv => (
                      <div key={pv.pexels_id} className="space-y-1 rounded border border-border bg-background p-1.5">
                        <img src={pv.thumbnail_url} alt={pv.author} className="h-20 w-full rounded object-cover" />
                        <div className="flex items-center justify-between gap-1 text-[11px]">
                          <span className="truncate">{pv.author} · {pv.duration_sec}s</span>
                          <Button size="sm" variant="outline" disabled={videoBusy} onClick={() => void handleImportPexels(pv)}>
                            Chọn
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Copyright-Safe Web Visual Evidence & Character Presence Panel */}
            <div className="space-y-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/5 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-emerald-800 dark:text-emerald-300">
                  <ShieldCheck size={15} /> Tư liệu & Ảnh Ví dụ Thực tế An toàn Bản quyền (Wikimedia · Openverse · Pexels)
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-1 text-[11px]">
                    <input
                      type="checkbox"
                      checked={webStrictLicense}
                      onChange={e => setWebStrictLicense(e.target.checked)}
                    />
                    Chỉ CC0 / Public Domain / CC-BY (Tắt ShareAlike)
                  </label>
                  <label className="inline-flex items-center gap-1 text-[11px]">
                    <span>Chế độ nhân vật:</span>
                    <select
                      value={activeScene.character_presence ?? 'auto'}
                      onChange={e => updateActive({ character_presence: e.target.value as CharacterPresence })}
                      className="rounded border border-border bg-background px-1.5 py-0.5"
                    >
                      <option value="auto">Tự động (Director v3)</option>
                      <option value="stage_host">Hiện nhân vật dẫn</option>
                      <option value="mini_pip">Thu nhỏ góc PIP</option>
                      <option value="visual_only">Ẩn nhân vật (100% Tư liệu)</option>
                    </select>
                  </label>
                </div>
              </div>

              {activeScene.evidence_asset_id && (
                <div className="grid gap-2.5 rounded-lg border border-border bg-background p-2.5 sm:grid-cols-[9rem_1fr]">
                  <img
                    src={`/api/assets/${activeScene.evidence_asset_id}/file`}
                    alt="Evidence"
                    className="h-24 w-full rounded object-cover"
                  />
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">
                        Ảnh tư liệu chính ({activeScene.evidence_asset_id})
                        {(activeScene.secondary_asset_ids?.length ?? 0) > 0 && ` · +${activeScene.secondary_asset_ids!.length} ảnh phụ`}
                      </span>
                      <div className="flex gap-1">
                        {(activeScene.secondary_asset_ids?.length ?? 0) > 0 && (
                          <Button size="sm" variant="ghost" onClick={() => updateActive({ secondary_asset_ids: [] })}>
                            Xóa ảnh phụ
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => updateActive({ evidence_asset_id: null, evidence_credit: null })}
                        >
                          Gỡ ảnh
                        </Button>
                      </div>
                    </div>
                    <input
                      type="text"
                      lang="ja"
                      value={activeScene.evidence_caption_ja ?? ''}
                      onChange={e => updateActive({ evidence_caption_ja: e.target.value || null })}
                      placeholder="Chú thích ảnh hiển thị trên video (JP)..."
                      className="w-full rounded border border-border bg-background px-2 py-1"
                    />
                    {activeScene.evidence_credit && (
                      <p className="truncate text-[11px] text-muted-foreground">📷 Credit tự động: {activeScene.evidence_credit}</p>
                    )}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={webQuery}
                  onChange={e => setWebQuery(e.target.value)}
                  placeholder={
                    activeScene.media_query_en
                      ? `Gợi ý: ${activeScene.media_query_en} (hoặc nhập từ khóa tiếng Anh khác...)`
                      : 'Nhập từ khóa tiếng Anh tìm ảnh thật (vd: Sydney Opera House, human brain MRI, Tokyo train)...'
                  }
                  className="min-w-0 flex-1 rounded border border-border bg-background px-2.5 py-1.5"
                />
                <Button size="sm" variant="outline" disabled={webMediaBusy} onClick={() => void handleSearchWebMedia()}>
                  <Search size={13} /> Tìm ảnh hợp pháp
                </Button>
              </div>

              {webResults.length > 0 && (
                <div className="grid gap-2 sm:grid-cols-4">
                  {webResults.map(cand => (
                    <div key={`${cand.provider}:${cand.source_id}`} className="flex flex-col justify-between space-y-1.5 rounded-lg border border-border bg-background p-2">
                      <div className="space-y-1">
                        <img src={cand.thumbnail_url} alt={cand.title} className="h-24 w-full rounded bg-slate-900 object-cover" />
                        <p className="line-clamp-1 font-semibold" title={cand.title}>{cand.title}</p>
                        <div className="flex items-center justify-between gap-1 text-[10px] text-muted-foreground">
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                            {cand.license_code}
                          </span>
                          <span className="truncate">{cand.author}</span>
                        </div>
                      </div>
                      <div className="flex gap-1 pt-1">
                        <Button
                          size="sm"
                          variant="outline"
                          className="flex-1 px-1.5 text-[11px]"
                          disabled={webMediaBusy}
                          onClick={() => void handleAttachWebCandidate(cand, 'primary')}
                        >
                          Gắn chính
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="px-1.5 text-[11px]"
                          disabled={webMediaBusy}
                          onClick={() => void handleAttachWebCandidate(cand, 'secondary')}
                          title="Thêm làm ảnh ví dụ số 2/3 cho lưới Multi-Example hoặc So sánh A/B"
                        >
                          +Phụ
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Camera, Telop, Dim, Duration */}
            <div className="grid gap-3 sm:grid-cols-4">
              <label className="space-y-1 text-xs">
                <span className="font-medium">Camera</span>
                <select
                  value={activeScene.camera.preset}
                  onChange={e => updateActive({ camera: { ...activeScene.camera, preset: e.target.value as 'static' | 'slow_zoom' | 'pan' } })}
                  className="w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm"
                >
                  <option value="static">Đứng yên</option>
                  <option value="slow_zoom">Zoom chậm</option>
                  <option value="pan">Lia ngang (Pan)</option>
                </select>
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-medium">Kiểu Telop Nhật</span>
                <select
                  value={activeScene.telop_style ?? 'tv_jp'}
                  onChange={e => updateActive({ telop_style: e.target.value as TelopStyle })}
                  className="w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm"
                >
                  <option value="tv_jp">TV Nhật (Khung viền nổi)</option>
                  <option value="editorial_bar">Vox Editorial (Viền trái đậm)</option>
                  <option value="cinema_clean">NHK Cinema (Viền trên/dưới mảnh)</option>
                  <option value="glass_pill">Kurzgesagt Glass Pill (Viên nang)</option>
                  <option value="classic">Phụ đề nền tối cổ điển</option>
                  <option value="minimal">Chữ viền nổi không khung</option>
                </select>
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-medium">Làm tối nền ({Math.round((activeScene.background_dim ?? 0) * 100)}%)</span>
                <input
                  type="range" min={0} max={0.8} step={0.05}
                  value={activeScene.background_dim ?? 0}
                  onChange={e => updateActive({ background_dim: Number(e.target.value) })}
                  className="w-full"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-medium">Thời lượng (frames)</span>
                <input
                  type="number" min={30} max={18000}
                  value={activeScene.duration_frames}
                  onChange={e => updateActive({ duration_frames: Math.max(30, Number(e.target.value) || 150) })}
                  className="w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm"
                />
              </label>
            </div>

            {/* 3D Model (.glb) & Kinetic Telop Controls */}
            <div className="grid gap-3 border-t border-border pt-3 text-xs sm:grid-cols-3">
              <div className="space-y-1">
                <span className="font-medium">Mô hình 3D (.glb/.gltf cho Three.js)</span>
                <div className="flex gap-1.5">
                  <select
                    value={activeScene.model_asset_id ?? ''}
                    onChange={e => updateActive({ model_asset_id: e.target.value || null })}
                    className="w-full rounded border border-border bg-background px-2 py-1"
                  >
                    <option value="">-- Khối 3D mặc định --</option>
                    {modelAssets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                  <label className="inline-flex shrink-0 cursor-pointer items-center rounded border border-border px-2 py-1 hover:bg-muted">
                    Upload .glb
                    <input type="file" accept=".glb,.gltf" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void handleQuickUploadModel3d(f) }} />
                  </label>
                </div>
              </div>
              <label className="space-y-1">
                <span className="font-medium">Từ khóa tô sáng Telop (cách bởi dấu phẩy)</span>
                <input
                  type="text"
                  lang="ja"
                  value={(activeScene.keyword_highlights ?? []).join(', ')}
                  onChange={e => updateActive({ keyword_highlights: e.target.value.split(/[,、]/).map(s => s.trim()).filter(Boolean) })}
                  placeholder="vd: 脳科学, 5分, 集中力"
                  className="w-full rounded border border-border bg-background px-2 py-1"
                />
              </label>
              <label className="flex items-center gap-2 pt-5">
                <input
                  type="checkbox"
                  checked={activeScene.kinetic_telop !== false}
                  onChange={e => updateActive({ kinetic_telop: e.target.checked })}
                />
                Bật Phụ đề nhảy chữ từng cụm từ (Kinetic Telop)
              </label>
            </div>

            {/* Characters (All 7 Rigs + Custom Characters Studio) */}
            <div className="space-y-2 border-t border-border pt-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Nhân vật (Đa phong cách & Nhân vật tự tạo)</span>
                <Button size="sm" variant="outline" onClick={addChar}><Plus size={13} /> Thêm nhân vật</Button>
              </div>
              {activeScene.characters.map((ch, cIdx) => (
                <div key={ch.id} className="grid gap-2 rounded-xl border border-border p-2.5 text-xs sm:grid-cols-4">
                  <div>
                    <span className="text-muted-foreground">Nhân vật / Kiểu vẽ ({ch.id})</span>
                    <select
                      value={ch.custom_character_id ? `custom:${ch.custom_character_id}` : ch.rig_id}
                      onChange={e => {
                        const val = e.target.value
                        if (val.startsWith('custom:')) {
                          const cid = val.slice('custom:'.length)
                          const picked = customCharacters.find(c => c.id === cid)
                          if (picked) {
                            const cfg = (picked.config ?? {}) as Record<string, unknown>
                            updateChar(cIdx, {
                              rig_id: 'custom_avatar',
                              custom_character_id: picked.id,
                              avatar_config: { ...cfg, archetype: picked.archetype },
                              sprite_asset_id: (cfg.sprite_asset_id as string | null) ?? null,
                              blink_asset_id: (cfg.blink_asset_id as string | null) ?? null,
                              mouth_open_asset_id: (cfg.mouth_open_asset_id as string | null) ?? null,
                            })
                          }
                        } else {
                          updateChar(cIdx, {
                            rig_id: val as RigId,
                            custom_character_id: null,
                            avatar_config: null,
                          })
                        }
                      }}
                      className="mt-0.5 w-full rounded border border-border bg-background px-2 py-1"
                    >
                      <optgroup label="Kiểu vẽ 2.5D Studio dựng sẵn">
                        <option value="vtuber_anime">✨ Anime VTuber 2.5D Cel-Shaded</option>
                        <option value="sensei_scholar">🎓 Giáo sư / Bác sĩ / Chuyên gia 2.5D</option>
                        <option value="anime_chibi">Anime Chibi Nhật 2.5D</option>
                        <option value="mascot_cat">Mascot Mèo / Shiba / Cú 2.5D</option>
                        <option value="business_flat">Editorial Host / Chuyên gia</option>
                        <option value="cyber_bot">3D Cyber Bot Hologram</option>
                        <option value="ai_svg_rig">AI Vector SVG Độc bản</option>
                        <option value="stickman_v1">Stickman Vector Cổ điển</option>
                        <option value="tachie_v1">Tachie (立ち絵 PNG 2.5D)</option>
                      </optgroup>
                      {customCharacters.length > 0 && (
                        <optgroup label="Nhân vật từ Thư viện của bạn">
                          {customCharacters.map(cc => (
                            <option key={cc.id} value={`custom:${cc.id}`}>{cc.name}</option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  </div>
                  {ch.rig_id === 'tachie_v1' ? (
                    <div>
                      <span className="text-muted-foreground">Ảnh Tachie</span>
                      <select
                        value={ch.sprite_asset_id ?? ''}
                        onChange={e => updateChar(cIdx, { sprite_asset_id: e.target.value || null })}
                        className="mt-0.5 w-full rounded border border-border bg-background px-2 py-1"
                      >
                        <option value="">-- Placeholder --</option>
                        {tachieAssets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                      </select>
                    </div>
                  ) : (
                    <div>
                      <span className="text-muted-foreground">Chuyển động</span>
                      <select
                        value={ch.motion}
                        onChange={e => updateChar(cIdx, { motion: e.target.value as Motion })}
                        className="mt-0.5 w-full rounded border border-border bg-background px-2 py-1"
                      >
                        {MOTIONS.map(m => <option key={m} value={m}>{m}</option>)}
                      </select>
                    </div>
                  )}
                  <div>
                    <span className="text-muted-foreground">Biểu cảm / Hướng</span>
                    <div className="mt-0.5 flex gap-1">
                      <select
                        value={ch.emotion ?? 'neutral'}
                        onChange={e => updateChar(cIdx, { emotion: e.target.value as Emotion })}
                        className="w-full rounded border border-border bg-background px-1.5 py-1"
                      >
                        {EMOTIONS.map(em => <option key={em} value={em}>{em}</option>)}
                      </select>
                      <select
                        value={ch.facing ?? 'right'}
                        onChange={e => updateChar(cIdx, { facing: e.target.value as 'right' | 'left' })}
                        className="rounded border border-border bg-background px-1.5 py-1"
                      >
                        <option value="right">→</option>
                        <option value="left">←</option>
                      </select>
                    </div>
                  </div>
                  <div className="flex items-end gap-1">
                    <label className="w-full">
                      <span className="text-muted-foreground">Vị trí X</span>
                      <input
                        type="number" min={0.05} max={0.95} step={0.05}
                        value={ch.x}
                        onChange={e => updateChar(cIdx, { x: Number(e.target.value) })}
                        className="mt-0.5 w-full rounded border border-border bg-background px-2 py-1"
                      />
                    </label>
                    <Button
                      size="sm" variant="ghost"
                      onClick={() => updateActive({ characters: activeScene.characters.filter((_, i) => i !== cIdx) })}
                    >
                      <Trash2 size={13} />
                    </Button>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Vào cảnh (Enter)</span>
                    <select
                      value={ch.enter_motion ?? 'none'}
                      onChange={e => updateChar(cIdx, { enter_motion: e.target.value as CharacterEntrance })}
                      className="mt-0.5 w-full rounded border border-border bg-background px-2 py-1"
                    >
                      {ENTRANCE_OPTIONS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                    </select>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Ra cảnh (Exit)</span>
                    <select
                      value={ch.exit_motion ?? 'none'}
                      onChange={e => updateChar(cIdx, { exit_motion: e.target.value as CharacterExit })}
                      className="mt-0.5 w-full rounded border border-border bg-background px-2 py-1"
                    >
                      {EXIT_OPTIONS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                    </select>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Hiệu ứng cảm xúc (Aura)</span>
                    <select
                      value={ch.aura ?? 'none'}
                      onChange={e => updateChar(cIdx, { aura: e.target.value as CharacterAura })}
                      className="mt-0.5 w-full rounded border border-border bg-background px-2 py-1"
                    >
                      {AURA_OPTIONS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                    </select>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Khung nhân vật (Framing)</span>
                    <select
                      value={ch.framing ?? 'auto'}
                      onChange={e => updateChar(cIdx, { framing: e.target.value as CharacterFraming })}
                      className="mt-0.5 w-full rounded border border-border bg-background px-2 py-1"
                    >
                      <option value="auto">Auto (Bán thân VTuber sắc nét)</option>
                      <option value="vtuber_bust">Bán thân VTuber (Half-Body)</option>
                      <option value="full_body">Toàn thân (Full-Body IK)</option>
                    </select>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Dạng kết xuất (2D / 3D)</span>
                    <select
                      value={ch.render_style ?? ((ch.avatar_config as Record<string, unknown> | undefined)?.render_style === '3d' ? '3d' : '2d')}
                      onChange={e => {
                        const rs = e.target.value as CharacterRenderStyle
                        updateChar(cIdx, {
                          render_style: rs,
                          avatar_config: { ...(ch.avatar_config ?? {}), render_style: rs },
                        })
                      }}
                      className="mt-0.5 w-full rounded border border-border bg-background px-2 py-1 font-medium"
                    >
                      <option value="2d">🎨 Dạng 2D Anime Illustration</option>
                      <option value="3d">🧊 Dạng 3D Stylized Clay/PBR</option>
                    </select>
                  </div>
                </div>
              ))}
            </div>

            {/* Props & Custom SFX row */}
            <div className="grid gap-3 border-t border-border pt-3 sm:grid-cols-2">
              <div className="space-y-1 text-xs">
                <span className="font-medium">Đạo cụ (v1 Canvas Props: {activeScene.props.length})</span>
                <div className="flex flex-wrap gap-1">
                  {activeScene.props.map((p, pIdx) => (
                    <span key={p.id} className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5">
                      {p.asset_id}
                      <button
                        type="button"
                        onClick={() => updateActive({ props: activeScene.props.filter((_, i) => i !== pIdx) })}
                        className="text-muted-foreground hover:text-red-500"
                      >×</button>
                    </span>
                  ))}
                  <select
                    value=""
                    onChange={e => {
                      const asset_id = e.target.value as Prop
                      if (!asset_id) return
                      updateActive({
                        props: [...activeScene.props, { id: `${asset_id}_${Date.now() % 1000}`, asset_id, x: 0.7, y: 0.55, scale: 1, reveal: 0.1 }],
                      })
                    }}
                    className="rounded border border-border bg-background px-2 py-0.5"
                  >
                    <option value="">+ Thêm prop</option>
                    {PROPS.map(p => <option key={p} value={p}>{p}</option>)}
                  </select>
                </div>
              </div>
              <label className="space-y-1 text-xs">
                <span className="font-medium">SFX file riêng (ngoài Auto-SFX)</span>
                <select
                  value={activeScene.sfx_asset_id ?? ''}
                  onChange={e => updateActive({ sfx_asset_id: e.target.value || null })}
                  className="w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm"
                >
                  <option value="">-- Dùng Auto-SFX / Không --</option>
                  {sfxAssets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </label>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
