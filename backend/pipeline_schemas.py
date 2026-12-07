from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from backend.scene_schema import AssetId, DialogueLine, Identifier, Palette, VisualThemeId


class OutlineChapter(BaseModel):
    model_config = ConfigDict(extra="ignore")

    chapter_id: str = Field(min_length=1, max_length=40)
    title_ja: str = Field(min_length=1, max_length=120)
    title_vi: str = Field(default="", max_length=160)
    summary_ja: str = Field(min_length=1, max_length=600)
    summary_vi: str = Field(default="", max_length=800)
    estimated_seconds: int = Field(default=60, ge=5, le=1200)


class OutlineSchema(BaseModel):
    model_config = ConfigDict(extra="ignore")

    hook_ja: str = Field(min_length=1, max_length=500)
    hook_vi: str = Field(default="", max_length=700)
    chapters: list[OutlineChapter] = Field(min_length=1, max_length=30)
    takeaways_ja: list[str] = Field(default_factory=list, max_length=10)
    claims_to_verify: list[str] = Field(default_factory=list, max_length=30)
    estimated_seconds: int = Field(default=180, ge=10, le=3600)


class ScriptSceneItem(BaseModel):
    model_config = ConfigDict(extra="ignore")

    scene_id: Identifier
    title_ja: str = Field(default="", max_length=120)
    narration_ja: str = Field(min_length=1, max_length=1200)
    narration_reading_ja: str | None = Field(default=None, max_length=1600)
    narration_vi: str = Field(default="", max_length=1600)
    dialogue: list[DialogueLine] = Field(default_factory=list, max_length=24)
    visual_note: str = Field(default="", max_length=400)
    scene_intent: str = Field(default="auto", max_length=40)
    media_query_en: str = Field(default="", max_length=240)
    secondary_media_queries_en: list[str] = Field(default_factory=list, max_length=4)
    evidence_caption_ja: str = Field(default="", max_length=240)
    source_ids: list[str] = Field(default_factory=list, max_length=20)


class ScriptSchema(BaseModel):
    model_config = ConfigDict(extra="ignore")

    scenes: list[ScriptSceneItem] = Field(min_length=1, max_length=500)


class ReviewFinding(BaseModel):
    model_config = ConfigDict(extra="ignore")

    severity: Literal["info", "warning", "error"] = "warning"
    scene_id: str | None = None
    issue: str = Field(min_length=1, max_length=500)
    suggestion: str = Field(default="", max_length=500)


class ReviewSchema(BaseModel):
    model_config = ConfigDict(extra="ignore")

    overall_score: Annotated[int, Field(ge=0, le=100)] = 80
    japanese_naturalness_note: str = Field(default="", max_length=800)
    findings: list[ReviewFinding] = Field(default_factory=list, max_length=60)


class ThumbnailSpec(BaseModel):
    model_config = ConfigDict(extra="ignore")

    preset: Literal["impact_yellow", "split_vs", "magazine_clean", "shock_red", "manga_pop"] = "impact_yellow"
    top_line: str = Field(default="", max_length=40)
    main_line: str = Field(default="", max_length=40)
    sub_line: str = Field(default="", max_length=60)
    background_asset_id: AssetId | None = None
    character_asset_id: AssetId | None = None
    accent_color: str = Field(default="#F5C518", pattern=r"^#[0-9A-Fa-f]{6}$")


class SeoSchema(BaseModel):
    model_config = ConfigDict(extra="ignore")

    titles_ja: list[str] = Field(default_factory=list, max_length=10)
    description_ja: str = Field(default="", max_length=5000)
    tags_ja: list[str] = Field(default_factory=list, max_length=30)
    thumbnail: ThumbnailSpec = Field(default_factory=ThumbnailSpec)


class SpeakerProfile(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: Identifier = "main"
    name: str = Field(default="Narrator", min_length=1, max_length=60)
    role: Literal["host", "assistant", "narrator"] = "narrator"
    engine: Literal["edge_tts", "voicevox", "aivisspeech", "gemini_tts", "elevenlabs", "macos_say", "manual"] = "edge_tts"
    style_id: int = Field(default=3, ge=0, le=100000)
    voice_name: str = Field(default="ja-JP-KeitaNeural", max_length=80)
    speaker_label: str = Field(default="Edge Keita (Nam Nhật)", max_length=120)
    speed: float = Field(default=1.0, ge=0.5, le=2.0)
    pitch: float = Field(default=0.0, ge=-0.15, le=0.15)
    intonation: float = Field(default=1.0, ge=0.0, le=2.0)
    volume: float = Field(default=1.0, ge=0.0, le=2.0)
    default_sprite_asset_id: AssetId | None = None
    custom_character_id: AssetId | None = None


StoryStyle = Literal["science_explainer", "life_psychology", "book_framework", "career_finance", "balanced"]


class ProjectCreate(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    topic: str = Field(min_length=1, max_length=1200)
    channel_name: str = Field(default="ココロの研究室", max_length=80)
    style_preset: str = Field(default="psychology_office", max_length=60)
    story_style: StoryStyle = "science_explainer"
    visual_mode: Literal["stickman", "tachie", "hybrid"] = "hybrid"
    renderer_mode: Literal["v1_canvas", "v2_template"] = "v2_template"
    style_bible: str = Field(
        default="Japanese modern flat anime illustration, clean crisp lineart, warm studio lighting, expressive atmosphere, no embedded text",
        max_length=1000,
    )
    aspect: Literal["16:9", "9:16"] = "16:9"
    target_seconds: int = Field(default=180, ge=15, le=3600)
    source_notes: str = Field(default="", max_length=10000)
    palette: Palette = Field(default_factory=Palette)
    speakers: list[SpeakerProfile] = Field(default_factory=lambda: [SpeakerProfile()])
    host_character_id: AssetId | None = None
    cohost_character_id: AssetId | None = None
    visual_theme: VisualThemeId = "auto"


class ProjectUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=160)
    topic: str | None = Field(default=None, min_length=1, max_length=1200)
    channel_name: str | None = Field(default=None, max_length=80)
    style_preset: str | None = Field(default=None, max_length=60)
    story_style: StoryStyle | None = None
    visual_mode: Literal["stickman", "tachie", "hybrid"] | None = None
    renderer_mode: Literal["v1_canvas", "v2_template"] | None = None
    style_bible: str | None = Field(default=None, max_length=1000)
    aspect: Literal["16:9", "9:16"] | None = None
    target_seconds: int | None = Field(default=None, ge=15, le=3600)
    source_notes: str | None = Field(default=None, max_length=10000)
    palette: Palette | None = None
    speakers: list[SpeakerProfile] | None = None
    reading_dict: dict[str, str] | None = None
    outline: dict[str, Any] | None = None
    script: dict[str, Any] | None = None
    storyboard: dict[str, Any] | None = None
    seo: dict[str, Any] | None = None
    review: dict[str, Any] | None = None
    bgm_asset_id: AssetId | None = None
    clear_bgm: bool = False
    bgm_volume: float | None = Field(default=None, ge=0.0, le=1.0)
    burn_subtitles: bool | None = None


class ImportStageRequest(BaseModel):
    stage: Literal["outline", "script", "storyboard", "seo"]
    payload: dict[str, Any] | str


class VideoXRaySchema(BaseModel):
    model_config = ConfigDict(extra="ignore")

    summary_vi: str = Field(default="", max_length=1000)
    hook_analysis: dict[str, Any] = Field(default_factory=dict)
    pacing_blueprint: list[dict[str, Any]] = Field(default_factory=list, max_length=20)
    title_thumbnail_breakdown: dict[str, Any] = Field(default_factory=dict)
    audience_insights: dict[str, Any] = Field(default_factory=dict)
    original_angle_proposal: dict[str, Any] = Field(default_factory=dict)


class TranscriptSegment(BaseModel):
    model_config = ConfigDict(extra="ignore")

    start_sec: float = Field(ge=0)
    end_sec: float = Field(ge=0)
    text: str = Field(min_length=1, max_length=1000)


class AudioTranscriptSchema(BaseModel):
    model_config = ConfigDict(extra="ignore")

    segments: list[TranscriptSegment] = Field(default_factory=list, max_length=500)


class CompetitorBeat(BaseModel):
    model_config = ConfigDict(extra="ignore")

    beat_id: str = Field(min_length=1, max_length=40)
    time_range: str = Field(default="", max_length=40)
    role: str = Field(default="point", max_length=40)
    original_ja: str = Field(default="", max_length=3000)
    summary_vi: str = Field(default="", max_length=800)
    retention_technique: str = Field(default="", max_length=300)
    weakness_or_gap: str = Field(default="", max_length=300)


class CompetitorDeconstructionSchema(BaseModel):
    model_config = ConfigDict(extra="ignore")

    summary_vi: str = Field(default="", max_length=1200)
    hook_pattern: str = Field(default="", max_length=400)
    beats: list[CompetitorBeat] = Field(default_factory=list, max_length=30)


class RewriteSceneItem(BaseModel):
    model_config = ConfigDict(extra="ignore")

    scene_id: Identifier
    beat_ref: str = Field(default="", max_length=40)
    title_ja: str = Field(default="", max_length=120)
    narration_ja: str = Field(min_length=1, max_length=1200)
    narration_reading_ja: str | None = Field(default=None, max_length=1600)
    narration_vi: str = Field(default="", max_length=1600)
    dialogue: list[DialogueLine] = Field(default_factory=list, max_length=24)
    visual_note: str = Field(default="", max_length=400)
    image_prompt: str = Field(default="", max_length=800)
    video_prompt: str = Field(default="", max_length=1000)
    recommended_visual_source: Literal["v2_template", "ai_image_motion", "ai_video"] = "v2_template"
    recommended_template: str = Field(default="illustrated_story", max_length=60)
    voice_style_prompt: str = Field(default="", max_length=200)


class OriginalRewriteSchema(BaseModel):
    model_config = ConfigDict(extra="ignore")

    title_ja: str = Field(min_length=1, max_length=160)
    topic_vi: str = Field(min_length=1, max_length=1000)
    angle_summary_vi: str = Field(default="", max_length=1500)
    differentiation_points: list[str] = Field(default_factory=list, max_length=15)
    scenes: list[RewriteSceneItem] = Field(min_length=1, max_length=120)


class CustomSceneCodeSchema(BaseModel):
    model_config = ConfigDict(extra="ignore")

    title_ja: str = Field(default="", max_length=120)
    mode: Literal["html", "three"] = "html"
    summary_vi: str = Field(default="", max_length=600)
    custom_code: str = Field(min_length=10, max_length=16000)
    keyword_highlights: list[str] = Field(default_factory=list, max_length=12)


class ProjectIdeaSchema(BaseModel):
    model_config = ConfigDict(extra="ignore")

    title: str = Field(min_length=2, max_length=160)
    topic: str = Field(min_length=10, max_length=1500)
    channel_name: str = Field(min_length=1, max_length=80)
    style_preset: Literal["psychology_office", "science_weather", "storytelling", "tech_business", "custom"] = "custom"
    story_style: StoryStyle = "science_explainer"
    visual_mode: Literal["hybrid", "stickman", "tachie"] = "hybrid"
    renderer_mode: Literal["v2_template", "v1_canvas"] = "v2_template"
    aspect: Literal["16:9", "9:16"] = "16:9"
    target_seconds: int = Field(default=180, ge=15, le=3600)
    dialogue_mode: Literal["single", "duo"] = "single"
    style_bible: str = Field(min_length=10, max_length=1000)
    source_notes: str = Field(default="", max_length=800)


class TopicIdeaItem(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str = Field(default="", max_length=40)
    title_vi: str = Field(min_length=3, max_length=180)
    title_ja: str = Field(min_length=2, max_length=180)
    hook_vi: str = Field(default="", max_length=320)
    angle_tag: str = Field(default="Khoa học", max_length=40)
    seed_prompt: str = Field(default="", max_length=420)
    estimated_minutes: int = Field(default=8, ge=1, le=60)
    ctr_score: int = Field(default=88, ge=50, le=99)


class TopicIdeasSchema(BaseModel):
    model_config = ConfigDict(extra="ignore")

    niche: str = Field(default="", max_length=200)
    ideas: list[TopicIdeaItem] = Field(min_length=1, max_length=15)
