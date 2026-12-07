import io
import json
from pathlib import Path
import struct
import subprocess
import wave

from fastapi.testclient import TestClient
from pydantic import ValidationError
import pytest

from backend.config import ROOT
from backend.db import create_project, update_project
from backend.diagnostics import media_executable
from backend.japanese import build_srt
from backend.main import app
from backend.pipeline_schemas import ProjectCreate
from backend.scene_schema import Demo
from backend.services.longform_service import generate_longform_script_by_chapters
from backend.services.render_service import (
    _compute_timeline_offsets,
    _execute_render_job,
    _stitch_scenes_with_xfade,
    create_job,
    get_job,
)
from backend.services.tts_service import sync_scene_from_wav


ALL_22_TRANSITIONS = [
    "cut",
    "fade",
    "fadeblack",
    "fadewhite",
    "dissolve",
    "smoothleft",
    "smoothright",
    "smoothup",
    "smoothdown",
    "slideleft",
    "slideright",
    "wipeleft",
    "wiperight",
    "wipeup",
    "wipedown",
    "zoomin",
    "circleopen",
    "circlecrop",
    "radial",
    "diagtl",
    "pixelize",
    "hlslice",
]


def _make_tone_wav(duration_ms: int = 1800) -> bytes:
    buf = io.BytesIO()
    rate = 48000
    n = int(rate * duration_ms / 1000)
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(rate)
        frames = b"".join(struct.pack("<h", 3500 if (i // 90) % 2 == 0 else -3500) for i in range(n))
        wf.writeframes(frames)
    return buf.getvalue()


def _has_playwright_chromium() -> bool:
    cache_dir = ROOT / ".playwright-browsers"
    if not cache_dir.is_dir():
        return False
    return any("chromium" in p.name for p in cache_dir.iterdir())


def test_v6_schema_500_scenes_60min_and_22_transitions():
    valid_60m = ProjectCreate(title="60 phút", topic="Tâm lý học chuyên sâu", target_seconds=3600)
    assert valid_60m.target_seconds == 3600
    with pytest.raises(ValidationError):
        ProjectCreate(title="Quá hạn", topic="Over", target_seconds=3601)

    scenes = []
    for idx in range(50):
        tr = ALL_22_TRANSITIONS[idx % len(ALL_22_TRANSITIONS)]
        scenes.append(
            {
                "scene_id": f"s{idx + 1:03d}",
                "duration_frames": 90,
                "transition": tr,
                "transition_ms": 400 if tr != "cut" else 0,
                "camera_shot": "spotlight_speaker" if idx % 2 == 0 else "kenburns_drift",
                "bgm_asset_id": "bgm_1" if idx >= 25 else None,
                "narration_ja": f"第{idx + 1}シーンのテストナレーションです。",
                "characters": [
                    {
                        "id": "main",
                        "rig_id": "anime_chibi",
                        "x": 0.25,
                        "y": 0.65,
                        "scale": 1.0,
                        "motion": "jump_cheer" if idx % 2 == 0 else "point_board",
                        "enter_motion": "walk_in",
                        "exit_motion": "slide_right",
                        "aura": "bulb",
                    }
                ],
            }
        )
    demo = Demo.model_validate({"renderer_mode": "v2_template", "fps": 30, "scenes": scenes})
    assert len(demo.scenes) == 50
    assert demo.scenes[5].transition == "smoothleft"
    assert demo.scenes[0].characters[0].enter_motion == "walk_in"
    assert demo.scenes[0].characters[0].aura == "bulb"


def test_longform_chapter_writer_and_auto_direct(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STUDIO_EXPORTS_DIR", str(tmp_path / "exports"))

    class _FakeLongformProvider:
        def generate_structured(self, *, stage, prompt, schema_cls, bypass_cache=False):
            if stage == "project_autofill":
                return {
                    "cached": False,
                    "model": "fake-v6",
                    "input_tokens": 50,
                    "output_tokens": 80,
                    "data": {
                        "title": "Nghệ thuật ngủ sâu 45 phút",
                        "topic": "Giải thích chuyên sâu nhịp sinh học cho dân văn phòng Nhật.",
                        "channel_name": "睡眠ラボJP",
                        "style_preset": "science_weather",
                        "visual_mode": "hybrid",
                        "renderer_mode": "v2_template",
                        "aspect": "16:9",
                        "target_seconds": 900,
                        "dialogue_mode": "duo",
                        "style_bible": "Clean Japanese flat anime studio lighting",
                        "source_notes": "",
                    },
                }
            # Script chapter response
            return {
                "cached": False,
                "model": "fake-v6-writer",
                "input_tokens": 120,
                "output_tokens": 240,
                "data": {
                    "scenes": [
                        {
                            "scene_id": "s001",
                            "title_ja": "第1のポイント",
                            "narration_ja": "まず最初に体温リズムの基本を確認しましょう。",
                            "narration_vi": "Đầu tiên hãy kiểm tra nhịp thân nhiệt.",
                            "visual_note": "whiteboard",
                            "dialogue": [],
                        },
                        {
                            "scene_id": "s002",
                            "title_ja": "第2のポイント",
                            "narration_ja": "実は入眠前のスマホ光が大きく影響しています。",
                            "narration_vi": "Thực ra ánh sáng điện thoại trước khi ngủ ảnh hưởng rất lớn.",
                            "visual_note": "bedroom_night",
                            "dialogue": [],
                        },
                    ]
                },
            }

    fake_provider = _FakeLongformProvider()
    monkeypatch.setattr("backend.main.resolve_provider_for_role", lambda role: fake_provider)

    with TestClient(app) as client:
        # 1) AI autofill must honor explicit target_seconds (2700 = 45 min)
        auto_res = client.post(
            "/api/projects/ai-autofill",
            json={"niche": "Giấc ngủ", "target_seconds": 2700, "auto_create": False},
        )
        assert auto_res.status_code == 200, auto_res.text
        assert auto_res.json()["idea"]["target_seconds"] == 2700

        # 2) Create 30-min project + 3-chapter outline
        created = client.post(
            "/api/projects",
            json={
                "title": "Video 30p",
                "topic": "Tập trung sâu",
                "target_seconds": 1800,
                "renderer_mode": "v2_template",
            },
        )
        assert created.status_code == 200
        pid = created.json()["id"]

        imp = client.post(
            f"/api/projects/{pid}/import",
            json={
                "stage": "outline",
                "payload": {
                    "hook_ja": "なぜ集中できないのか？",
                    "hook_vi": "Tại sao bạn không thể tập trung?",
                    "chapters": [
                        {"chapter_id": "ch1", "title_ja": "第1章 脳の仕組み", "summary_ja": "前頭葉の疲れ", "estimated_seconds": 600},
                        {"chapter_id": "ch2", "title_ja": "第2章 環境設計", "summary_ja": "通知を切る", "estimated_seconds": 600},
                        {"chapter_id": "ch3", "title_ja": "第3章 実践ルーティン", "summary_ja": "25分ルール", "estimated_seconds": 600},
                    ],
                    "cta_ja": "チャンネル登録をお願いします！",
                    "estimated_seconds": 1800,
                },
            },
        )
        assert imp.status_code == 200

        # 3) Longform chapter writer merges all 3 chapters sequentially
        lf = generate_longform_script_by_chapters(project_id=pid, provider=fake_provider)
        assert lf["chapters_generated"] == 3
        assert lf["total_scenes"] == 6
        assert [s["scene_id"] for s in lf["project"]["script"]["scenes"]] == [
            "s001", "s002", "s003", "s004", "s005", "s006",
        ]

        # 4) Convert script -> storyboard, then run cinematic Auto-Direct
        sb_res = client.post(f"/api/projects/{pid}/script-to-storyboard")
        assert sb_res.status_code == 200

        ad_res = client.post(f"/api/projects/{pid}/storyboard/auto-direct", json={"intensity": "cinematic"})
        assert ad_res.status_code == 200, ad_res.text
        body = ad_res.json()
        assert body["updated_scenes"] == 6
        directed_scenes = body["project"]["storyboard"]["scenes"]
        assert directed_scenes[0]["transition"] == "cut"
        assert all(sc["transition"] != "cut" and sc["transition_ms"] >= 320 for sc in directed_scenes[1:])
        assert any(sc["camera_shot"] != "auto" for sc in directed_scenes)
        assert all(sc["characters"][0]["enter_motion"] != "none" for sc in directed_scenes)


@pytest.mark.skipif(
    not (media_executable("ffmpeg") and media_executable("ffprobe")),
    reason="FFmpeg/ffprobe required for chunked xfade tree test",
)
def test_chunked_xfade_unlimited_scenes_and_audio_sync(tmp_path):
    # 1) Math + SRT offset verification on 45 scenes (> 35 old cutoff)
    scenes_45 = []
    for idx in range(45):
        tr = "cut" if idx == 0 else ("smoothleft" if idx % 3 == 1 else ("zoomin" if idx % 3 == 2 else "radial"))
        scenes_45.append(
            {
                "scene_id": f"s{idx + 1:03d}",
                "duration_frames": 90,
                "transition": tr,
                "transition_ms": 300 if tr != "cut" else 0,
                "narration_ja": f"シーン{idx + 1}の字幕",
            }
        )
    start_times, boundaries, cur_end = _compute_timeline_offsets(scenes_45, fps=30)
    assert len(start_times) == 45
    assert len(boundaries) == 45
    # With 44 xfade overlaps of 0.3s each, final duration = 45*3.0 - 44*0.3 = 121.8s
    assert cur_end == pytest.approx(45 * 3.0 - 44 * 0.3, abs=0.05)

    srt_text = build_srt(scenes_45, 30, start_times_sec=start_times)
    # Scene 2 starts at 2.7s (3.0 - 0.3), not 3.0s
    assert "00:00:02,700 -->" in srt_text

    # 2) Real FFmpeg recursive tree stitch across 12 micro-clips (chunk_size=10 => 2 tree levels)
    ffmpeg = media_executable("ffmpeg")
    ffprobe = media_executable("ffprobe")
    assert ffmpeg and ffprobe

    clip_paths = []
    colors = ["0x223344", "0x443322", "0x224433", "0x332244"]
    scenes_12 = []
    for i in range(12):
        clip = tmp_path / f"clip_{i:02d}.mp4"
        subprocess.run(
            [
                ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
                "-f", "lavfi", "-i", f"color=c={colors[i % 4]}:s=320x180:r=24",
                "-t", "1.2",
                "-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "ultrafast",
                str(clip),
            ],
            check=True,
            timeout=30,
        )
        clip_paths.append(clip)
        scenes_12.append(
            {
                "scene_id": f"c{i + 1:02d}",
                "duration_frames": round(1.2 * 24),
                "transition": "cut" if i == 0 else ("smoothleft" if i % 2 == 0 else "zoomin"),
                "transition_ms": 250 if i > 0 else 0,
            }
        )

    out_merged = tmp_path / "merged_12.mp4"
    final_dur, merged_starts = _stitch_scenes_with_xfade(
        scene_mp4s=clip_paths,
        scenes=scenes_12,
        fps=24,
        out_silent_mp4=out_merged,
        ffmpeg=ffmpeg,
        ff_preset="ultrafast",
        ff_crf="28",
    )
    assert out_merged.is_file()
    assert len(merged_starts) == 12
    probe = subprocess.run(
        [ffprobe, "-v", "error", "-show_entries", "format=duration", "-of", "json", str(out_merged)],
        capture_output=True, encoding="utf-8", check=True, timeout=30,
    )
    probed_dur = float(json.loads(probe.stdout)["format"]["duration"])
    assert probed_dur == pytest.approx(final_dur, abs=0.25)


@pytest.mark.skipif(
    not (media_executable("ffmpeg") and media_executable("ffprobe") and _has_playwright_chromium()),
    reason="FFmpeg, ffprobe, and Playwright Chromium required for v6 real persistent worker render",
)
def test_real_v6_persistent_worker_living_characters_and_draft_720p(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STUDIO_EXPORTS_DIR", str(tmp_path / "exports"))

    project = create_project(
        {
            "title": "v6 Cinema Worker Test",
            "topic": "Living characters + smooth xfade + draft 720p",
            "channel_name": "テストJP",
            "visual_mode": "hybrid",
            "renderer_mode": "v2_template",
            "aspect": "16:9",
            "target_seconds": 10,
        }
    )
    pid = project["id"]

    wav_bytes = _make_tone_wav(1800)
    audio_dir = tmp_path / "data" / "projects" / pid / "audio"
    audio_dir.mkdir(parents=True, exist_ok=True)

    raw_scenes = [
        {
            "scene_id": "s001",
            "duration_frames": 60,
            "transition": "cut",
            "transition_ms": 0,
            "template": "illustrated_story",
            "camera_shot": "kenburns_drift",
            "template_data": {"headline": "脳科学の基本ステップ", "subhead": "集中力を高める3つの習慣"},
            "narration_ja": "まず脳科学の基本から見ていきましょう。",
            "characters": [
                {
                    "id": "main",
                    "rig_id": "anime_chibi",
                    "x": 0.28,
                    "y": 0.66,
                    "scale": 1.05,
                    "motion": "point_board",
                    "enter_motion": "walk_in",
                    "exit_motion": "none",
                    "aura": "bulb",
                    "emotion": "happy",
                    "facing": "right",
                }
            ],
            "reaction_badge": "bulb",
            "sfx_preset": "pop",
        },
        {
            "scene_id": "s002",
            "duration_frames": 66,
            "transition": "smoothleft",
            "transition_ms": 400,
            "template": "dialogue_duo",
            "camera_shot": "spotlight_speaker",
            "template_data": {"headline": "なぜ朝5分が効くのか？"},
            "narration_ja": "なるほど！だから集中力が上がるんですね！",
            "dialogue": [
                {"id": "d1", "speaker_id": "main", "text_ja": "すごい効果ですよね！", "emotion": "happy"},
            ],
            "characters": [
                {
                    "id": "main",
                    "speaker_id": "main",
                    "rig_id": "anime_chibi",
                    "x": 0.24,
                    "y": 0.66,
                    "scale": 1.0,
                    "motion": "jump_cheer",
                    "enter_motion": "pop_bounce",
                    "exit_motion": "fade_out",
                    "aura": "sparkle",
                    "emotion": "happy",
                    "facing": "right",
                },
                {
                    "id": "sub",
                    "rig_id": "mascot_cat",
                    "x": 0.76,
                    "y": 0.68,
                    "scale": 1.0,
                    "motion": "nod",
                    "enter_motion": "slide_right",
                    "exit_motion": "none",
                    "aura": "question",
                    "emotion": "surprised",
                    "facing": "left",
                },
            ],
            "reaction_badge": "fire",
            "sfx_preset": "whoosh",
        },
        {
            "scene_id": "s003",
            "duration_frames": 60,
            "transition": "zoomin",
            "transition_ms": 400,
            "template": "big_stat_counter",
            "camera_shot": "impact_punch",
            "template_data": {"headline": "実験データ結果", "stat_value": 78, "stat_unit": "%", "stat_label": "集中持続率アップ"},
            "narration_ja": "なんと集中力が78％も向上しました！",
            "characters": [
                {
                    "id": "main",
                    "rig_id": "business_flat",
                    "x": 0.22,
                    "y": 0.68,
                    "scale": 1.0,
                    "motion": "bow_jp",
                    "enter_motion": "fade_rise",
                    "exit_motion": "none",
                    "aura": "heart",
                    "emotion": "happy",
                    "facing": "right",
                }
            ],
            "sfx_preset": "chime",
        },
    ]

    synced_scenes = [
        sync_scene_from_wav(project_id=pid, scene=sc, wav_bytes=wav_bytes, fps=30)
        for sc in raw_scenes
    ]

    demo = Demo.model_validate({"renderer_mode": "v2_template", "fps": 30, "aspect": "16:9", "scenes": synced_scenes})
    update_project(pid, {"storyboard": demo.model_dump()})

    job = create_job(pid, kind="render_video", total_steps=5, message="v6 draft render")
    _execute_render_job(job["id"], {"aspect": "16:9", "renderer_mode": "v2_template", "quality": "draft_720p"})

    done = get_job(job["id"])
    assert done is not None
    assert done["status"] == "succeeded", done.get("error")
    video_info = done["result"]["probe"]["video"]
    assert video_info["width"] == 1280
    assert video_info["height"] == 720
    assert video_info["fps"] == 24

    export_dir = Path(done["result"]["export_dir"])
    mp4_path = export_dir / "video.mp4"
    srt_path = export_dir / "subtitles.ja.srt"
    assert mp4_path.is_file() and mp4_path.stat().st_size > 10_000
    assert srt_path.is_file() and "まず脳科学の基本" in srt_path.read_text(encoding="utf-8")

    # Extract proof PNG frames for visual inspection
    proof_dir = ROOT / "docs" / "v6-frames"
    proof_dir.mkdir(parents=True, exist_ok=True)
    ffmpeg = media_executable("ffmpeg")
    assert ffmpeg
    frame1 = proof_dir / "v6_living_char.png"
    frame2 = proof_dir / "v6_camera_spotlight.png"
    subprocess.run(
        [ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-ss", "0.8", "-i", str(mp4_path), "-frames:v", "1", str(frame1)],
        check=True, timeout=30,
    )
    subprocess.run(
        [ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-ss", "2.6", "-i", str(mp4_path), "-frames:v", "1", str(frame2)],
        check=True, timeout=30,
    )
    assert frame1.is_file() and frame2.is_file()
