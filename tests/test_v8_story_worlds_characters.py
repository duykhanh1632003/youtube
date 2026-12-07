import io
from pathlib import Path
import struct
import subprocess
import wave

from fastapi.testclient import TestClient
import pytest

from backend.config import ROOT
from backend.db import create_project, update_project, upsert_custom_character
from backend.diagnostics import media_executable
from backend.main import app
from backend.pipeline_schemas import ProjectCreate
from backend.prompts import build_stage_prompt
from backend.scene_schema import Background, Demo, TemplateId
from backend.services.character_ai_service import sanitize_svg_fragment
from backend.services.longform_service import auto_direct_storyboard
from backend.services.render_service import _execute_render_job, create_job, get_job
from backend.services.tts_service import sync_scene_from_wav


ALL_24_ENVS = list(Background.__args__)  # type: ignore[attr-defined]
ALL_TEMPLATES = list(TemplateId.__args__)  # type: ignore[attr-defined]


def _make_tone_wav(duration_ms: int = 1600) -> bytes:
    buf = io.BytesIO()
    rate = 48000
    n = int(rate * duration_ms / 1000)
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(rate)
        frames = b"".join(struct.pack("<h", 3200 if (i // 90) % 2 == 0 else -3200) for i in range(n))
        wf.writeframes(frames)
    return buf.getvalue()


def _has_playwright_chromium() -> bool:
    cache_dir = ROOT / ".playwright-browsers"
    if not cache_dir.is_dir():
        return False
    return any("chromium" in p.name for p in cache_dir.iterdir())


def test_v8_schemas_24_environments_25_templates_and_ai_svg_rig():
    assert len(ALL_24_ENVS) == 24
    for new_tpl in (
        "case_story_spotlight",
        "mechanism_flow",
        "experiment_versus",
        "timeline_journey",
        "phone_chat_sim",
        "scale_meter_gauge",
        "anatomy_hotspot",
    ):
        assert new_tpl in ALL_TEMPLATES

    pc = ProjectCreate(title="Khoa học giấc ngủ", topic="Cơ chế melatonin", story_style="science_explainer")
    assert pc.story_style == "science_explainer"

    demo = Demo.model_validate(
        {
            "renderer_mode": "v2_template",
            "fps": 30,
            "scenes": [
                {
                    "scene_id": f"s{idx + 1:03d}",
                    "duration_frames": 90,
                    "background_id": bg,
                    "template": "mechanism_flow" if idx % 2 == 0 else "case_story_spotlight",
                    "scene_intent": "mechanism" if idx % 2 == 0 else "everyday_case",
                    "narration_ja": f"シーン{idx + 1}の解説です。",
                    "characters": [
                        {
                            "id": "main",
                            "rig_id": "ai_svg_rig" if idx == 0 else "tachie_v1",
                            "x": 0.28,
                            "y": 0.66,
                            "scale": 1.0,
                            "motion": "point_board",
                            "expression_sprites": {"happy": "ast_001"} if idx > 0 else None,
                        }
                    ],
                }
                for idx, bg in enumerate(ALL_24_ENVS)
            ],
        }
    )
    assert len(demo.scenes) == 24


def test_ai_character_designer_svg_rig_sanitizer_and_refine_api(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STUDIO_EXPORTS_DIR", str(tmp_path / "exports"))

    dirty = '<g onclick="alert(1)"><script>evil()</script><circle cx="0" cy="0" r="10"/><foreignObject><div>bad</div></foreignObject></g>'
    clean = sanitize_svg_fragment(dirty)
    assert "<script" not in clean.lower()
    assert "onclick" not in clean.lower()
    assert "<foreignobject" not in clean.lower()
    assert '<circle cx="0" cy="0" r="10"/>' in clean

    class _FakeCharProvider:
        def generate_structured(self, *, stage, prompt, schema_cls, bypass_cache=False):
            sname = schema_cls.__name__
            if sname == "CharacterDesignSchema":
                return {
                    "cached": False,
                    "model": "fake-char-ai",
                    "data": {
                        "name": "山田教授 (Khoa học)",
                        "archetype": "anime_chibi",
                        "hair_style": "short",
                        "hair_color": "#475569",
                        "skin_color": "#FFE4D1",
                        "outfit_style": "lab_coat",
                        "outfit_color": "#2563EB",
                        "accent_color": "#F5C518",
                        "eye_color": "#0F172A",
                        "eye_style": "anime",
                        "facial_detail": "beard",
                        "accessory": "glasses",
                        "hand_prop": "flask",
                        "species": "cat",
                        "recommended_voice": "ja-JP-DaichiNeural",
                        "persona_bio": "Giáo sư thần kinh học giải thích bằng ví dụ đời thường.",
                        "speech_style": "落ち着いた敬語",
                        "catchphrase_ja": "実は脳って、すごく単純なんです！",
                    },
                }
            if sname == "CustomSvgCharacterSchema":
                return {
                    "cached": False,
                    "model": "fake-svg-ai",
                    "data": {
                        "name": "ミエリンちゃん (Tế bào não)",
                        "persona_bio": "Tế bào thần kinh năng động",
                        "speech_style": "元気な解説口調",
                        "catchphrase_ja": "電気信号が走るよ！",
                        "recommended_voice": "ja-JP-NanamiNeural",
                        "accent_color": "#38BDF8",
                        "svg_parts": {
                            "back": "<script>alert(1)</script>",
                            "body": '<path d="M -38 4 Q -46 112 0 116 Q 46 112 38 4 Z" fill="#38BDF8" stroke="#0F172A" stroke-width="5"/>',
                            "arm_left": '<path d="M -36 18 L -64 78" stroke="#0284C7" stroke-width="14" stroke-linecap="round"/>',
                            "arm_right": '<path d="M 36 18 L 66 64" stroke="#0284C7" stroke-width="14" stroke-linecap="round"/>',
                            "head": '<circle cx="0" cy="-58" r="54" fill="#BAE6FD" stroke="#0F172A" stroke-width="5" onload="bad()"/>',
                            "eyes_open": '<circle cx="-16" cy="-60" r="7" fill="#0F172A"/><circle cx="16" cy="-60" r="7" fill="#0F172A"/>',
                            "eyes_blink": '<line x1="-24" y1="-60" x2="-8" y2="-60" stroke="#0F172A" stroke-width="4"/><line x1="8" y1="-60" x2="24" y2="-60" stroke="#0F172A" stroke-width="4"/>',
                            "mouth_closed": '<line x1="-10" y1="-32" x2="10" y2="-32" stroke="#0F172A" stroke-width="4" stroke-linecap="round"/>',
                            "mouth_open": '<ellipse cx="0" cy="-32" rx="10" ry="8" fill="#EF4444" stroke="#0F172A" stroke-width="3"/>',
                            "prop": '<polygon points="62,24 72,8 78,24 70,38" fill="#F5C518"/>',
                        },
                    },
                }
            raise AssertionError(f"Unexpected schema {sname}")

    fake = _FakeCharProvider()
    monkeypatch.setattr("backend.services.character_ai_service.resolve_provider_for_role", lambda role: fake)

    with TestClient(app) as client:
        r1 = client.post("/api/characters/ai-design", json={"prompt": "Giáo sư thần kinh học mặc blouse cầm ống nghiệm", "save": True})
        assert r1.status_code == 200, r1.text
        c1 = r1.json()["character"]
        assert c1["config"]["outfit_style"] == "lab_coat"
        assert c1["config"]["hand_prop"] == "flask"

        r2 = client.post("/api/characters/ai-svg-rig", json={"prompt": "Tế bào não màu xanh", "save": True})
        assert r2.status_code == 200, r2.text
        c2 = r2.json()["character"]
        assert c2["archetype"] == "ai_svg_rig"
        assert "<script" not in c2["config"]["custom_svg_parts"]["back"]
        assert "onload" not in c2["config"]["custom_svg_parts"]["head"]

        r3 = client.post(f"/api/characters/{c1['id']}/ai-refine", json={"instruction": "Đổi sang cầm sách"})
        assert r3.status_code == 200, r3.text
        assert r3.json()["character"]["name"] == "山田教授 (Khoa học)"


def test_smart_visual_director_v2_anti_repetition_and_rich_template_data(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    upsert_custom_character(
        {
            "id": "char_prof",
            "name": "博士",
            "archetype": "anime_chibi",
            "config": {
                "outfit_style": "lab_coat",
                "persona_bio": "Giải thích khoa học bằng ẩn dụ",
                "catchphrase_ja": "実は脳が原因なんです！",
            },
        }
    )

    project = create_project(
        {
            "title": "Vì sao tối lướt điện thoại làm mất ngủ?",
            "topic": "Khoa học giấc ngủ & ánh sáng xanh",
            "story_style": "science_explainer",
            "target_seconds": 300,
        }
    )
    prompt_info = build_stage_prompt(project, "outline")
    assert "CÔNG THỨC 6 TẦNG" in prompt_info["prompt"]
    assert "実は脳が原因なんです！" in prompt_info["prompt"]

    sb = {
        "schema_version": 1,
        "fps": 30,
        "aspect": "16:9",
        "renderer_mode": "v2_template",
        "scenes": [
            {
                "scene_id": "s001",
                "duration_frames": 150,
                "scene_intent": "hook",
                "title_ja": "1. なぜ眠れない？",
                "narration_ja": "なぜ日曜の夜に限って眠れなくなるのでしょうか？",
                "characters": [{"id": "main", "rig_id": "anime_chibi", "x": 0.25, "y": 0.66, "scale": 1.0, "motion": "talk"}],
            },
            {
                "scene_id": "s002",
                "duration_frames": 150,
                "scene_intent": "everyday_case",
                "title_ja": "2. 田中さん29歳の深夜",
                "narration_ja": "日曜の夜23時、ベッドでスマホを見てしまう会社員の例です。",
                "characters": [{"id": "main", "rig_id": "anime_chibi", "x": 0.72, "y": 0.66, "scale": 1.0, "motion": "talk"}],
            },
            {
                "scene_id": "s003",
                "duration_frames": 150,
                "scene_intent": "mechanism",
                "title_ja": "3. メラトニン抑制の脳科学",
                "narration_ja": "脳の前頭前野とメラトニンが光を昼間と錯覚します。",
                "characters": [{"id": "main", "rig_id": "anime_chibi", "x": 0.25, "y": 0.66, "scale": 1.0, "motion": "talk"}],
            },
            {
                "scene_id": "s004",
                "duration_frames": 150,
                "scene_intent": "experiment",
                "title_ja": "4. 比較実験の結果",
                "narration_ja": "スマホ制限グループと通常グループで実験を行いました。",
                "characters": [{"id": "main", "rig_id": "anime_chibi", "x": 0.25, "y": 0.66, "scale": 1.0, "motion": "talk"}],
            },
            {
                "scene_id": "s005",
                "duration_frames": 150,
                "scene_intent": "chat_example",
                "title_ja": "5. 深夜の通知メッセージ",
                "narration_ja": "通知音が鳴ると脳のストレスアラームが反応します。",
                "characters": [{"id": "main", "rig_id": "anime_chibi", "x": 0.72, "y": 0.66, "scale": 1.0, "motion": "talk"}],
            },
            {
                "scene_id": "s006",
                "duration_frames": 150,
                "scene_intent": "mistake_vs_fix",
                "title_ja": "6. NG習慣とOK習慣",
                "narration_ja": "寝る直前の充電は別室に置くのが効果的です。",
                "characters": [{"id": "main", "rig_id": "anime_chibi", "x": 0.25, "y": 0.66, "scale": 1.0, "motion": "talk"}],
            },
        ],
    }
    update_project(project["id"], {"storyboard": sb})
    directed = auto_direct_storyboard(project["id"], intensity="cinematic")
    out_scenes = directed["project"]["storyboard"]["scenes"]

    assert out_scenes[1]["template"] == "case_story_spotlight"
    assert out_scenes[2]["template"] == "mechanism_flow"
    assert out_scenes[3]["template"] == "experiment_versus"
    assert out_scenes[4]["template"] == "phone_chat_sim"
    assert out_scenes[5]["template"] == "comparison_ng_ok"

    # Hard anti-repetition across ALL adjacent scenes
    for i in range(1, len(out_scenes)):
        assert out_scenes[i]["template"] != out_scenes[i - 1]["template"]
        assert out_scenes[i]["background_id"] != out_scenes[i - 1]["background_id"]

    # Auto-hydrated rich template_data
    assert len(out_scenes[1]["template_data"]["steps"]) == 3
    assert len(out_scenes[2]["template_data"]["nodes"]) == 3
    assert "group_a" in out_scenes[3]["template_data"]
    assert len(out_scenes[4]["template_data"]["messages"]) >= 2


@pytest.mark.skipif(
    not (media_executable("ffmpeg") and media_executable("ffprobe") and _has_playwright_chromium()),
    reason="FFmpeg, ffprobe, and Playwright Chromium required for v8 multi-world visual render",
)
def test_real_v8_render_4_worlds_infographics_and_ai_svg_character(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STUDIO_EXPORTS_DIR", str(tmp_path / "exports"))

    project = create_project(
        {
            "title": "v8 Story Worlds & AI Character Showcase",
            "topic": "Khoa học não bộ và thói quen đời sống",
            "channel_name": "科学ラボ",
            "renderer_mode": "v2_template",
            "story_style": "science_explainer",
            "aspect": "16:9",
            "target_seconds": 12,
        }
    )
    pid = project["id"]
    wav_bytes = _make_tone_wav(1600)

    ai_svg_cfg = {
        "archetype": "ai_svg_rig",
        "accent_color": "#38BDF8",
        "custom_svg_parts": {
            "back": "",
            "body": '<path d="M -38 6 Q -48 112 0 116 Q 48 112 38 6 Z" fill="#0EA5E9" stroke="#0F172A" stroke-width="5"/><circle cx="0" cy="52" r="14" fill="#F5C518"/>',
            "arm_left": '<path d="M -38 18 L -64 78" stroke="#0284C7" stroke-width="14" stroke-linecap="round"/>',
            "arm_right": '<path d="M 38 18 L 68 58" stroke="#0284C7" stroke-width="14" stroke-linecap="round"/>',
            "head": '<circle cx="0" cy="-58" r="54" fill="#BAE6FD" stroke="#0F172A" stroke-width="5"/><path d="M -24 -78 Q 0 -96 24 -78" fill="none" stroke="#0284C7" stroke-width="5"/>',
            "eyes_open": '<circle cx="-16" cy="-58" r="7" fill="#0F172A"/><circle cx="16" cy="-58" r="7" fill="#0F172A"/>',
            "eyes_blink": '<line x1="-24" y1="-58" x2="-8" y2="-58" stroke="#0F172A" stroke-width="4"/><line x1="8" y1="-58" x2="24" y2="-58" stroke="#0F172A" stroke-width="4"/>',
            "mouth_closed": '<line x1="-10" y1="-32" x2="10" y2="-32" stroke="#0F172A" stroke-width="4"/>',
            "mouth_open": '<ellipse cx="0" cy="-32" rx="10" ry="8" fill="#EF4444" stroke="#0F172A" stroke-width="3"/>',
            "prop": '<circle cx="70" cy="48" r="12" fill="#F5C518" stroke="#0F172A" stroke-width="3"/>',
        },
    }

    raw_scenes = [
        {
            "scene_id": "s001",
            "duration_frames": 60,
            "transition": "cut",
            "transition_ms": 0,
            "background_id": "cafe_rain",
            "template": "case_story_spotlight",
            "narration_ja": "田中さん29歳、雨の日のカフェでの気づきです。",
            "template_data": {
                "persona_name": "田中さん（29歳・デザイナー）",
                "persona_role": "あるある実例",
                "time_label": "19:30 · 雨のカフェ",
                "icon_id": "coffee",
                "steps": ["仕事の疲れで思考停止", "スマホを開き無限スクロール", "さらに脳エネルギー消耗"],
            },
            "characters": [
                {
                    "id": "main",
                    "rig_id": "anime_chibi",
                    "x": 0.25,
                    "y": 0.66,
                    "scale": 1.0,
                    "motion": "point_board",
                    "aura": "sweat",
                    "avatar_config": {"outfit_style": "blazer", "outfit_color": "#2563EB", "hand_prop": "coffee", "accessory": "glasses"},
                }
            ],
        },
        {
            "scene_id": "s002",
            "duration_frames": 60,
            "transition": "smoothleft",
            "transition_ms": 350,
            "background_id": "brain_cosmos",
            "template": "mechanism_flow",
            "narration_ja": "脳内の電気信号とドーパミンの仕組みを見てみましょう。",
            "template_data": {
                "headline": "集中力が落ちる脳科学メカニズム",
                "nodes": [
                    {"label": "通知刺激", "sub": "視覚への割り込み", "icon": "lightning"},
                    {"label": "ドーパミン急増", "sub": "前頭前野が疲労", "icon": "brain"},
                    {"label": "注意散漫", "sub": "元の作業に戻れない", "icon": "battery_low"},
                ],
            },
            "characters": [
                {
                    "id": "main",
                    "rig_id": "ai_svg_rig",
                    "x": 0.8,
                    "y": 0.66,
                    "scale": 1.0,
                    "motion": "jump_cheer",
                    "aura": "bulb",
                    "avatar_config": ai_svg_cfg,
                }
            ],
        },
        {
            "scene_id": "s003",
            "duration_frames": 60,
            "transition": "fade",
            "transition_ms": 350,
            "background_id": "science_lab",
            "template": "experiment_versus",
            "narration_ja": "実験ではグループBの集中持続率が82％に達しました。",
            "template_data": {
                "headline": "スタンフォード式 比較実験データ",
                "group_a": {"title": "グループA（机にスマホ）", "detail": "通知OFFでも視界に入る", "value": 34, "unit": "%"},
                "group_b": {"title": "グループB（別室に保管）", "detail": "物理的に視界から隔離", "value": 82, "unit": "%"},
                "takeaway": "スマホを別室に置くだけで作業効率が2.4倍アップ！",
            },
            "characters": [],
        },
        {
            "scene_id": "s004",
            "duration_frames": 60,
            "transition": "zoomin",
            "transition_ms": 350,
            "background_id": "bedroom_night",
            "template": "phone_chat_sim",
            "narration_ja": "夜のメッセージ通知が睡眠の質を下げてしまいます。",
            "template_data": {
                "app_name": "WORK CHAT",
                "contact_name": "チーム通知",
                "messages": [
                    {"sender": "other", "text": "明日の資料少し修正できますか？", "time": "23:18"},
                    {"sender": "me", "text": "今見ちゃった…眠れなくなる！", "time": "23:20"},
                ],
            },
            "characters": [
                {
                    "id": "main",
                    "rig_id": "mascot_cat",
                    "x": 0.8,
                    "y": 0.68,
                    "scale": 1.0,
                    "motion": "nod",
                    "emotion": "worried",
                    "aura": "question",
                    "avatar_config": {"outfit_style": "hoodie", "outfit_color": "#0EA5E9", "hand_prop": "phone"},
                }
            ],
        },
    ]

    synced = [sync_scene_from_wav(project_id=pid, scene=sc, wav_bytes=wav_bytes, fps=30) for sc in raw_scenes]
    demo = Demo.model_validate({"renderer_mode": "v2_template", "fps": 30, "aspect": "16:9", "scenes": synced})
    update_project(pid, {"storyboard": demo.model_dump()})

    job = create_job(pid, kind="render_video", total_steps=6, message="v8 showcase render")
    _execute_render_job(job["id"], {"aspect": "16:9", "renderer_mode": "v2_template", "quality": "draft_720p"})

    done = get_job(job["id"])
    assert done is not None and done["status"] == "succeeded", done.get("error")

    export_dir = Path(done["result"]["export_dir"])
    mp4_path = export_dir / "video.mp4"
    assert mp4_path.is_file()

    out_dir = ROOT / "docs" / "v8-frames"
    out_dir.mkdir(parents=True, exist_ok=True)
    ffmpeg = media_executable("ffmpeg")
    assert ffmpeg

    captures = [
        ("v8_case_story.png", "1.0"),
        ("v8_mechanism_ai_svg.png", "3.0"),
        ("v8_experiment_lab.png", "4.8"),
        ("v8_phone_chat.png", "6.6"),
    ]
    for fname, ts in captures:
        target = out_dir / fname
        subprocess.run(
            [ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-ss", ts, "-i", str(mp4_path), "-frames:v", "1", str(target)],
            check=True,
            timeout=30,
        )
        assert target.is_file() and target.stat().st_size > 10_000
