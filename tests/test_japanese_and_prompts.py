from backend.japanese import (
    apply_reading_dict,
    build_srt,
    check_japanese_script_local,
    split_narration_for_subtitles,
    wrap_japanese_subtitle,
)
from backend.prompts import build_repair_prompt, build_stage_prompt
from backend.scene_schema import Demo


def test_reading_dict_longest_first():
    text = "模式図を見て、明日の予定と明日を考えましょう。"
    out = apply_reading_dict(text, {"明日": "あす", "明日の": "あしたの", "模式図": "もしきず"})
    assert "もしきず" in out
    assert "あしたの予定とあす" in out


def test_wrap_japanese_subtitle_respects_kinsoku_and_two_lines():
    sentence = "日曜日の夜に、明日の会議のことを考えて眠れなくなることはありませんか。"
    wrapped = wrap_japanese_subtitle(sentence, max_chars=20)
    lines = wrapped.splitlines()
    assert 1 <= len(lines) <= 2
    for line in lines:
        assert line[0] not in "。、！？）」』"


def test_split_and_build_srt():
    cues = split_narration_for_subtitles("まずは深呼吸します。次に紙へ書き出しましょう。", 0, 180)
    assert len(cues) == 2
    assert cues[0]["start_frame"] == 0
    assert cues[-1]["end_frame"] == 180

    srt = build_srt([{"scene_id": "s001", "duration_frames": 180, "narration_ja": "テストです。", "subtitle_lines": cues}], 30)
    assert "1\n00:00:00,000 -->" in srt
    assert "2\n" in srt


def test_local_qc_detects_mixed_style():
    review = check_japanese_script_local(
        {
            "scenes": [
                {"scene_id": "s001", "narration_ja": "これは実験です。とても重要です。"},
                {"scene_id": "s002", "narration_ja": "しかし結果は違うのだ。"},
            ]
        }
    )
    assert any("pha trộn" in f["issue"] for f in review["findings"])


def test_prompt_builder_includes_context_and_catalog(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path))
    proj = {
        "id": "p1",
        "title": "Test",
        "topic": "Stress tối Chủ nhật",
        "channel_name": "ココロの研究室",
        "style_preset": "psychology_office",
        "visual_mode": "hybrid",
        "aspect": "16:9",
        "target_seconds": 180,
        "source_notes": "Pennebaker 1997",
        "speakers": [{"id": "main", "name": "Kenji", "role": "narrator"}],
        "outline": {"hook_ja": "Hook", "chapters": [{"chapter_id": "c1", "title_ja": "T1", "summary_ja": "S1"}]},
        "script": {"scenes": [{"scene_id": "s001", "narration_ja": "テストです。"}]},
    }
    bundle = build_stage_prompt(proj, "storyboard")
    assert "stickman_v1" in bundle["prompt"]
    assert "tachie_v1" in bundle["prompt"]
    assert "bedroom_night" in bundle["prompt"]
    repair = build_repair_prompt("outline", "{bad", "missing field")
    assert "missing field" in repair


def test_extended_hybrid_scene_schema():
    demo = Demo.model_validate(
        {
            "schema_version": 1,
            "fps": 30,
            "aspect": "9:16",
            "channel_name": "TestChannel",
            "burn_subtitles": True,
            "scenes": [
                {
                    "scene_id": "s001",
                    "duration_frames": 150,
                    "title_ja": "1. 導入",
                    "narration_ja": "テストです。",
                    "background_id": "office",
                    "background_asset_id": "ast_12345",
                    "background_dim": 0.25,
                    "visual_style": "hybrid",
                    "telop_style": "tv_jp",
                    "characters": [
                        {
                            "id": "main",
                            "rig_id": "tachie_v1",
                            "x": 0.5,
                            "y": 0.7,
                            "scale": 1.0,
                            "motion": "talk",
                            "accessory": "none",
                            "travel": 0,
                            "emotion": "happy",
                            "sprite_asset_id": "ast_sprite1",
                            "facing": "left",
                        }
                    ],
                    "chart_data": {
                        "title": "比較",
                        "bars": [{"label": "A", "value": 20.0, "highlight": False}, {"label": "B", "value": 80.0, "highlight": True}],
                    },
                }
            ],
        }
    )
    assert demo.aspect == "9:16"
    assert demo.scenes[0].characters[0].rig_id == "tachie_v1"
