from math import floor
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

Motion = Literal["idle", "walk", "wave", "point", "talk", "think", "lie", "sit",
                 "surprise", "look_up", "blink"]
Emotion = Literal["neutral", "happy", "worried", "angry", "surprised", "thinking", "serious"]
Background = Literal["bedroom_night", "office", "whiteboard", "meeting", "train", "izakaya"]
PropId = Literal["bed", "alarm_clock", "thought_bubble", "laptop", "phone", "documents",
                 "coffee", "brain", "bulb", "question", "arrow", "chart", "experiment"]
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
    rig_id: Literal["stickman_v1", "tachie_v1"] = "stickman_v1"
    motion: Motion = "idle"
    accessory: Literal["none", "tie", "glasses", "hair"] = "none"
    travel: Annotated[float, Field(ge=-1, le=1, allow_inf_nan=False)] = 0
    emotion: Emotion = "neutral"
    sprite_asset_id: AssetId | None = None
    speaker_id: Identifier | None = None
    facing: Literal["right", "left"] = "right"
    label: Annotated[str, Field(min_length=1, max_length=60)] | None = None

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

    # Hybrid / Audio / Telop extensions (all optional for M1 backward compatibility)
    title_ja: Annotated[str, Field(max_length=120)] | None = None
    narration_vi: Annotated[str, Field(max_length=1600)] | None = None
    narration_reading_ja: Annotated[str, Field(max_length=1600)] | None = None
    dialogue: Annotated[list[DialogueLine], Field(max_length=24)] = Field(default_factory=list)
    background_asset_id: AssetId | None = None
    background_dim: Annotated[float, Field(ge=0, le=0.85, allow_inf_nan=False)] = 0.0
    visual_style: Literal["stickman", "tachie", "hybrid"] = "stickman"
    telop_style: Literal["classic", "tv_jp", "minimal"] = "tv_jp"
    chart_data: ChartData | None = None
    sfx_asset_id: AssetId | None = None
    audio_asset_id: AssetId | None = None
    pause_after_ms: Annotated[int, Field(ge=0, le=5000)] = 400
    subtitle_lines: Annotated[list[SubtitleCue], Field(max_length=60)] = Field(default_factory=list)
    audio_envelope: Annotated[list[Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)]], Field(max_length=18000)] = Field(default_factory=list)
    image_prompt: Annotated[str, Field(max_length=800)] | None = None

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
    scenes: Annotated[list[Scene], Field(min_length=1, max_length=120)]
    aspect: Literal["16:9", "9:16"] = "16:9"
    palette: Palette | None = None
    channel_name: Annotated[str, Field(max_length=80)] | None = None
    bgm_asset_id: AssetId | None = None
    bgm_volume: Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)] = 0.14
    burn_subtitles: bool = True

    @model_validator(mode="after")
    def unique_scene_ids(self):
        if len({scene.scene_id for scene in self.scenes}) != len(self.scenes):
            raise ValueError("ID cảnh bị trùng")
        return self
