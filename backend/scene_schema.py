from math import floor
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

Motion = Literal[
    "idle", "walk", "wave", "point", "talk", "think", "lie", "sit",
    "surprise", "look_up", "blink",
    "nod", "shake_head", "jump_cheer", "point_board", "think_pose",
    "shock_recoil", "bow_jp", "angry_stomp",
]
CharacterEntrance = Literal[
    "none", "slide_left", "slide_right", "pop_bounce", "drop_in",
    "zoom_in", "fade_rise", "walk_in",
]
CharacterExit = Literal["none", "fade_out", "slide_left", "slide_right", "pop_out"]
CharacterAura = Literal["none", "sweat", "bulb", "sparkle", "anger", "question", "heart"]
CameraShot = Literal[
    "auto", "wide", "medium", "closeup_left", "closeup_right",
    "kenburns_drift", "impact_punch", "spotlight_speaker",
]
Emotion = Literal["neutral", "happy", "worried", "angry", "surprised", "thinking", "serious"]
Background = Literal[
    "bedroom_night", "office", "whiteboard", "meeting", "train", "izakaya",
    "cafe_rain", "home_living", "kitchen_morning", "konbini_night", "city_crosswalk", "park_sunset",
    "gym_health", "science_lab", "brain_cosmos", "hospital_clinic", "university_lecture",
    "library_study", "space_cosmos", "micro_biology", "tech_datacenter", "finance_grid",
    "history_archive", "debate_stage",
]
PropId = Literal["bed", "alarm_clock", "thought_bubble", "laptop", "phone", "documents",
                 "coffee", "brain", "bulb", "question", "arrow", "chart", "experiment"]
TemplateId = Literal[
    "legacy_canvas",
    "hook_impact",
    "chapter_title",
    "illustrated_story",
    "dialogue_duo",
    "comparison_ng_ok",
    "bullet_reveal",
    "big_stat_counter",
    "manga_panels",
    "quote_study",
    "broll_cinematic",
    "three_bar_chart",
    "three_floating_cards",
    "three_brain_network",
    "three_data_globe",
    "three_kinetic_stage",
    "three_glb_showcase",
    "custom_code_scene",
    "case_story_spotlight",
    "mechanism_flow",
    "experiment_versus",
    "timeline_journey",
    "phone_chat_sim",
    "scale_meter_gauge",
    "anatomy_hotspot",
    "documentary_evidence_card",
    "visual_example_split",
    "multi_example_grid",
    "study_paper_cutout",
    "photo_story_fullbleed",
    "widescreen_map_journey",
    "cinematic_chapter_bumper",
    "panoramic_data_dashboard",
    "split_versus_arena",
    "quote_cinematic_portrait",
    "step_roadmap_horizontal",
]
CharacterPresence = Literal["auto", "stage_host", "mini_pip", "visual_only"]
CharacterFraming = Literal["auto", "vtuber_bust", "full_body"]
CharacterRenderStyle = Literal["2d", "3d"]
TelopStyle = Literal["classic", "tv_jp", "minimal", "editorial_bar", "cinema_clean", "glass_pill"]
VisualThemeId = Literal[
    "auto",
    "vox_editorial_paper",
    "kurzgesagt_cosmic",
    "nhk_documentary_slate",
    "tokyo_pop_variety",
    "cyber_matrix_neon",
    "warm_cafe_sketchbook",
    "medical_clean_mint",
    "historical_parchment",
    "wallstreet_emerald",
    "minimal_nordic_glass",
    "vintage_16mm_film",
    "retro_press_archive",
    "vhs_90s_analog",
    "ghibli_watercolor_storybook",
    "noir_detective_cinema",
    "ukiyoe_washi_japan",
    "blueprint_engineering",
    "chalkboard_classroom",
]
StingerType = Literal[
    "none",
    "auto",
    "diagonal_shutter",
    "radar_iris",
    "split_panels",
    "tape_flash",
    "neon_scanline",
    "page_turn_glide",
    "zoom_portal",
    "chapter_curtain",
]
SceneIntent = Literal[
    "auto",
    "hook",
    "everyday_case",
    "mechanism",
    "experiment",
    "mistake_vs_fix",
    "timeline",
    "chat_example",
    "summary_action",
]
CustomCodeMode = Literal["html", "three"]
TransitionType = Literal[
    "cut",
    "fade", "fadeblack", "fadewhite", "dissolve",
    "smoothleft", "smoothright", "smoothup", "smoothdown",
    "slideleft", "slideright",
    "wipeleft", "wiperight", "wipeup", "wipedown",
    "zoomin", "circleopen", "circlecrop", "radial", "diagtl", "pixelize", "hlslice",
    "hblur", "coverleft", "coverright", "revealleft", "revealright",
    "vertopen", "horzopen", "squeezeh", "squeezev", "hlwind", "hrwind", "fadegrays", "rectcrop",
]
FxTag = Literal["shuchusen", "sparkle", "rain", "bokeh", "shake", "vignette"]
ReactionBadge = Literal["none", "bang", "question", "bulb", "sweat", "fire"]
SfxPreset = Literal["none", "pop", "whoosh", "chime", "impact", "buzzer", "sparkle"]
VisualSource = Literal["v2_template", "ai_image_motion", "ai_video", "stock_broll", "manual_clip"]
CameraMotionPreset = Literal["auto", "zoom_in", "zoom_out", "pan_left", "pan_right", "dolly_cinematic", "static"]
VideoFitMode = Literal["slow_fit", "pingpong", "loop", "trim"]

Identifier = Annotated[str, Field(pattern=r"^[a-z][a-z0-9_]{0,39}$")]
AssetId = Annotated[str, Field(pattern=r"^[a-zA-Z0-9_-]{1,64}$")]
Ratio = Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)]
Label = Annotated[str, Field(min_length=1, max_length=120)]
HexColor = Annotated[str, Field(pattern=r"^#[0-9A-Fa-f]{6}$")]


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Position(StrictModel):
    x: Ratio
    y: Ratio


class Placement(Position):
    id: Identifier
    scale: Annotated[float, Field(gt=0, le=3, allow_inf_nan=False)]


class Character(Placement):
    rig_id: Literal[
        "stickman_v1",
        "tachie_v1",
        "anime_chibi",
        "vtuber_anime",
        "sensei_scholar",
        "mascot_cat",
        "business_flat",
        "cyber_bot",
        "custom_avatar",
        "ai_svg_rig",
    ] = "stickman_v1"
    motion: Motion = "idle"
    accessory: Literal["none", "tie", "glasses", "hair", "headphones", "hat", "ribbon", "bowtie"] = "none"
    travel: Annotated[float, Field(ge=-1, le=1, allow_inf_nan=False)] = 0
    emotion: Emotion = "neutral"
    sprite_asset_id: AssetId | None = None
    blink_asset_id: AssetId | None = None
    mouth_open_asset_id: AssetId | None = None
    expression_sprites: dict[str, str] | None = None
    custom_character_id: AssetId | None = None
    avatar_config: dict[str, Any] | None = None
    speaker_id: Identifier | None = None
    facing: Literal["right", "left"] = "right"
    label: Annotated[str, Field(min_length=1, max_length=60)] | None = None
    enter_motion: CharacterEntrance = "none"
    exit_motion: CharacterExit = "none"
    aura: CharacterAura = "none"
    framing: CharacterFraming = "auto"
    render_style: CharacterRenderStyle | None = None

    @model_validator(mode="after")
    def validate_destination(self):
        if not 0 <= self.x + self.travel <= 1:
            raise ValueError("Điểm đến của nhân vật nằm ngoài khung hình")
        return self


class Prop(Placement):
    asset_id: PropId
    reveal: Ratio


class Event(StrictModel):
    target: Identifier
    action: Motion
    at_ratio: Ratio


class Camera(StrictModel):
    preset: Literal["static", "slow_zoom", "pan"]
    strength: Annotated[float, Field(ge=0, le=.18, allow_inf_nan=False)]


class TextCue(Position):
    label: Label
    reveal: Ratio


class DialogueLine(StrictModel):
    id: Identifier
    speaker_id: Identifier
    text_ja: Annotated[str, Field(min_length=1, max_length=600)]
    reading_ja: Annotated[str, Field(max_length=800)] | None = None
    text_vi: Annotated[str, Field(max_length=800)] | None = None
    emotion: Emotion = "neutral"
    pause_ms: Annotated[int, Field(ge=0, le=5000)] = 350
    audio_asset_id: AssetId | None = None
    duration_ms: Annotated[int, Field(ge=0, le=600000)] | None = None
    voice_style_prompt: Annotated[str, Field(max_length=200)] | None = None
    speed: Annotated[float, Field(ge=0.5, le=2.0, allow_inf_nan=False)] | None = None
    pitch: Annotated[float, Field(ge=-0.15, le=0.15, allow_inf_nan=False)] | None = None


class SubtitleCue(StrictModel):
    start_frame: Annotated[int, Field(ge=0, le=1000000)]
    end_frame: Annotated[int, Field(ge=1, le=1000000)]
    text_ja: Annotated[str, Field(min_length=1, max_length=300)]
    speaker_id: Identifier | None = None

    @model_validator(mode="after")
    def validate_order(self):
        if self.end_frame <= self.start_frame:
            raise ValueError("end_frame phải lớn hơn start_frame")
        return self


class ChartBar(StrictModel):
    label: Annotated[str, Field(min_length=1, max_length=40)]
    value: Annotated[float, Field(ge=0, le=1000000, allow_inf_nan=False)]
    highlight: bool = False


class ChartData(StrictModel):
    title: Annotated[str, Field(min_length=1, max_length=80)] | None = None
    bars: Annotated[list[ChartBar], Field(min_length=1, max_length=8)]


class Palette(StrictModel):
    background: HexColor = "#FFFFFF"
    ink: HexColor = "#111111"
    accent: HexColor = "#F5C518"
    muted: HexColor = "#9A9A9A"


class Scene(StrictModel):
    scene_id: Identifier
    duration_frames: Annotated[int, Field(ge=1, le=18000)]
    narration_ja: Annotated[str, Field(min_length=1, max_length=1200)]
    background_id: Background = "whiteboard"
    characters: Annotated[list[Character], Field(max_length=8)] = Field(default_factory=list)
    props: Annotated[list[Prop], Field(max_length=24)] = Field(default_factory=list)
    events: Annotated[list[Event], Field(max_length=32)] = Field(default_factory=list)
    camera: Camera = Field(default_factory=lambda: Camera(preset="static", strength=0))
    text: Annotated[list[TextCue], Field(max_length=12)] = Field(default_factory=list)

    # Hybrid / Audio / Telop extensions (optional for M1 backward compatibility)
    title_ja: Annotated[str, Field(max_length=120)] | None = None
    narration_vi: Annotated[str, Field(max_length=1600)] | None = None
    narration_reading_ja: Annotated[str, Field(max_length=1600)] | None = None
    dialogue: Annotated[list[DialogueLine], Field(max_length=24)] = Field(default_factory=list)
    background_asset_id: AssetId | None = None
    background_dim: Annotated[float, Field(ge=0, le=0.85, allow_inf_nan=False)] = 0.0
    visual_style: Literal["stickman", "tachie", "hybrid"] = "stickman"
    telop_style: TelopStyle = "tv_jp"
    chart_data: ChartData | None = None
    sfx_asset_id: AssetId | None = None
    audio_asset_id: AssetId | None = None
    pause_after_ms: Annotated[int, Field(ge=0, le=5000)] = 400
    subtitle_lines: Annotated[list[SubtitleCue], Field(max_length=60)] = Field(default_factory=list)
    audio_envelope: Annotated[list[Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)]], Field(max_length=18000)] = Field(default_factory=list)
    image_prompt: Annotated[str, Field(max_length=800)] | None = None

    # v2 Template Motion Engine extensions
    template: TemplateId = "legacy_canvas"
    transition: TransitionType = "cut"
    transition_ms: Annotated[int, Field(ge=0, le=1500)] = 350
    fx: Annotated[list[FxTag], Field(max_length=6)] = Field(default_factory=list)
    reaction_badge: ReactionBadge = "none"
    video_asset_id: AssetId | None = None
    sfx_preset: SfxPreset = "none"
    template_data: dict[str, Any] | None = None
    beats: Annotated[list[dict[str, Any]], Field(max_length=24)] = Field(default_factory=list)

    # v3 Scene Video Gen & Pro Dubbing extensions
    visual_source: VisualSource = "v2_template"
    video_prompt: Annotated[str, Field(max_length=1000)] | None = None
    camera_motion: CameraMotionPreset = "auto"
    video_fit_mode: VideoFitMode = "slow_fit"
    reference_image_asset_id: AssetId | None = None
    video_takes: Annotated[list[AssetId], Field(max_length=10)] = Field(default_factory=list)
    voice_style_prompt: Annotated[str, Field(max_length=200)] | None = None

    # v4 Three.js 3D & Kinetic Telop extensions
    kinetic_telop: bool = True
    keyword_highlights: Annotated[list[str], Field(max_length=12)] = Field(default_factory=list)
    model_asset_id: AssetId | None = None
    three_config: dict[str, Any] | None = None

    # v5 AI Code-to-Scene extensions
    custom_code_mode: CustomCodeMode = "html"
    custom_code: Annotated[str, Field(max_length=16000)] | None = None

    # v6 Cinema Camera Shot & Multi-BGM per scene/chapter
    camera_shot: CameraShot = "auto"
    bgm_asset_id: AssetId | None = None

    # v8 Deep Storytelling intent tag
    scene_intent: SceneIntent = "auto"

    # v9 Documentary & Web Visual Evidence extensions
    evidence_asset_id: AssetId | None = None
    secondary_asset_ids: Annotated[list[AssetId], Field(max_length=6)] = Field(default_factory=list)
    evidence_caption_ja: Annotated[str, Field(max_length=240)] | None = None
    evidence_credit: Annotated[str, Field(max_length=220)] | None = None
    media_query_en: Annotated[str, Field(max_length=240)] | None = None
    secondary_media_queries_en: Annotated[list[Annotated[str, Field(max_length=180)]], Field(max_length=4)] = Field(default_factory=list)
    character_presence: CharacterPresence = "auto"

    # v10 Broadcast Graphic Transition Stinger
    transition_stinger: StingerType = "none"

    @model_validator(mode="after")
    def validate_references(self):
        actors = {item.id for item in self.characters}
        ids = [item.id for item in [*self.characters, *self.props]]
        if len(set(ids)) != len(ids):
            raise ValueError("ID nhân vật hoặc đạo cụ bị trùng")
        if any(event.target not in actors for event in self.events):
            raise ValueError("Sự kiện tham chiếu nhân vật không tồn tại")
        keys = [(event.target, floor(event.at_ratio * (self.duration_frames - 1) + .5))
                for event in self.events if event.action != "blink"]
        if len(set(keys)) != len(keys):
            raise ValueError("Hai chuyển động cùng bắt đầu trên một khung hình")
        return self


class Demo(StrictModel):
    schema_version: Literal[1] = 1
    fps: Annotated[int, Field(ge=15, le=60)] = 30
    scenes: Annotated[list[Scene], Field(min_length=1, max_length=500)]
    aspect: Literal["16:9", "9:16"] = "16:9"
    palette: Palette | None = None
    channel_name: Annotated[str, Field(max_length=80)] | None = None
    bgm_asset_id: AssetId | None = None
    bgm_volume: Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)] = 0.14
    burn_subtitles: bool = True
    renderer_mode: Literal["v1_canvas", "v2_template"] = "v1_canvas"
    style_bible: Annotated[str, Field(max_length=1000)] = ""
    auto_sfx: bool = True
    show_progress_bar: bool = True
    visual_theme: VisualThemeId = "auto"
    variant_seed: Annotated[int, Field(ge=0, le=99999)] = 0

    @model_validator(mode="after")
    def unique_scene_ids(self):
        if len({scene.scene_id for scene in self.scenes}) != len(self.scenes):
            raise ValueError("ID cảnh bị trùng")
        return self
