from math import floor
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

Motion = Literal["idle", "walk", "wave", "point", "talk", "think", "lie", "sit",
                 "surprise", "look_up", "blink"]
Background = Literal["bedroom_night", "office", "whiteboard", "meeting", "train", "izakaya"]
PropId = Literal["bed", "alarm_clock", "thought_bubble", "laptop", "phone", "documents",
                 "coffee", "brain", "bulb", "question", "arrow", "chart", "experiment"]
Identifier = Annotated[str, Field(pattern=r"^[a-z][a-z0-9_]{0,39}$")]
Ratio = Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)]
Label = Annotated[str, Field(min_length=1, max_length=120)]


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Position(StrictModel):
    x: Ratio
    y: Ratio


class Placement(Position):
    id: Identifier
    scale: Annotated[float, Field(gt=0, le=3, allow_inf_nan=False)]


class Character(Placement):
    rig_id: Literal["stickman_v1"]
    motion: Motion
    accessory: Literal["none", "tie", "glasses", "hair"]
    travel: Annotated[float, Field(ge=-1, le=1, allow_inf_nan=False)]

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


class Scene(StrictModel):
    scene_id: Identifier
    duration_frames: Annotated[int, Field(ge=1, le=3600)]
    narration_ja: Annotated[str, Field(min_length=1, max_length=1200)]
    background_id: Background
    characters: Annotated[list[Character], Field(max_length=8)]
    props: Annotated[list[Prop], Field(max_length=24)]
    events: Annotated[list[Event], Field(max_length=32)]
    camera: Camera
    text: Annotated[list[TextCue], Field(max_length=12)]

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
    schema_version: Literal[1]
    fps: Annotated[int, Field(ge=15, le=60)]
    scenes: Annotated[list[Scene], Field(min_length=1, max_length=120)]

    @model_validator(mode="after")
    def unique_scene_ids(self):
        if len({scene.scene_id for scene in self.scenes}) != len(self.scenes):
            raise ValueError("ID cảnh bị trùng")
        return self
