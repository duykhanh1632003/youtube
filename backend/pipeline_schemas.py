from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from backend.scene_schema import AssetId, DialogueLine, Identifier, Palette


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
    chapters: list[OutlineChapter] = Field(min_length=1, max_length=20)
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
    source_ids: list[str] = Field(default_factory=list, max_length=20)


class ScriptSchema(BaseModel):
    model_config = ConfigDict(extra="ignore")

    scenes: list[ScriptSceneItem] = Field(min_length=1, max_length=120)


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
    engine: Literal["voicevox", "aivisspeech", "manual"] = "voicevox"
    style_id: int = Field(default=3, ge=0, le=100000)
    speaker_label: str = Field(default="ずんだもん (ノーマル)", max_length=120)
    speed: float = Field(default=1.0, ge=0.5, le=2.0)
    pitch: float = Field(default=0.0, ge=-0.15, le=0.15)
    intonation: float = Field(default=1.0, ge=0.0, le=2.0)
    volume: float = Field(default=1.0, ge=0.0, le=2.0)
    default_sprite_asset_id: AssetId | None = None


class ProjectCreate(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    topic: str = Field(min_length=1, max_length=1200)
    channel_name: str = Field(default="ココロの研究室", max_length=80)
    style_preset: str = Field(default="psychology_office", max_length=60)
    visual_mode: Literal["stickman", "tachie", "hybrid"] = "hybrid"
    aspect: Literal["16:9", "9:16"] = "16:9"
    target_seconds: int = Field(default=180, ge=15, le=1800)
    source_notes: str = Field(default="", max_length=10000)
    palette: Palette = Field(default_factory=Palette)
    speakers: list[SpeakerProfile] = Field(default_factory=lambda: [SpeakerProfile()])


class ProjectUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=160)
    topic: str | None = Field(default=None, min_length=1, max_length=1200)
    channel_name: str | None = Field(default=None, max_length=80)
    style_preset: str | None = Field(default=None, max_length=60)
    visual_mode: Literal["stickman", "tachie", "hybrid"] | None = None
    aspect: Literal["16:9", "9:16"] | None = None
    target_seconds: int | None = Field(default=None, ge=15, le=1800)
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
