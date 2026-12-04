import json
from pathlib import Path

from pydantic import ValidationError
import pytest

from backend.scene_schema import Demo

FIXTURE = Path(__file__).resolve().parents[1] / "fixtures/demo_m1.json"


@pytest.fixture
def demo_data():
    return json.loads(FIXTURE.read_bytes())


def test_demo_duration():
    demo = Demo.model_validate_json(FIXTURE.read_bytes())
    assert len(demo.scenes) == 5
    assert sum(scene.duration_frames for scene in demo.scenes) == 30 * demo.fps


@pytest.mark.parametrize(("field", "value"), [
    ("duration_frames", 0),
    ("duration_frames", "180"),
    ("background_id", "unknown"),
    ("background_id", "https://example.com/background"),
    ("unexpected", True),
])
def test_reject_invalid_scene_fields(demo_data, field, value):
    demo_data["scenes"][0][field] = value
    with pytest.raises(ValidationError):
        Demo.model_validate(demo_data)


def test_reject_duplicate_ids(demo_data):
    scene = demo_data["scenes"][0]
    scene["props"][0]["id"] = scene["characters"][0]["id"]
    with pytest.raises(ValidationError, match="bị trùng"):
        Demo.model_validate(demo_data)


@pytest.mark.parametrize(("field", "value"), [("target", "missing"), ("at_ratio", -.1)])
def test_reject_invalid_event(demo_data, field, value):
    demo_data["scenes"][0]["events"][0][field] = value
    with pytest.raises(ValidationError):
        Demo.model_validate(demo_data)


def test_reject_non_finite_position(demo_data):
    demo_data["scenes"][0]["characters"][0]["x"] = float("nan")
    with pytest.raises(ValidationError):
        Demo.model_validate(demo_data)
