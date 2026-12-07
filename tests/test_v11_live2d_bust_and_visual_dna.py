from __future__ import annotations

import hashlib
import io
from pathlib import Path
import struct
import subprocess
import wave
import zlib

import pytest

from backend.config import ROOT, get_assets_dir
from backend.db import (
    create_job,
    create_project,
    get_job,
    list_custom_characters,
    save_asset_record,
    update_project,
)
from backend.diagnostics import media_executable
from backend.scene_schema import CharacterFraming, Demo, TelopStyle, VisualThemeId
from backend.services.character_ai_service import make_scene_character_from_custom
from backend.services.longform_service import auto_direct_storyboard
from backend.services.render_service import _execute_render_job
from backend.services.tts_service import sync_scene_from_wav


def _make_tone_wav(duration_ms: int = 1800) -> bytes:
    buf = io.BytesIO()
    rate = 48000
    n = int(rate * duration_ms / 1000)
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(rate)
        frames = b"".join(
            struct.pack("<h", int(3400 * (0.55 + 0.45 * ((i // 4000) % 2))) if (i // 95) % 2 == 0 else -2800)
            for i in range(n)
        )
        wf.writeframes(frames)
    return buf.getvalue()


def _make_colorful_png(width: int = 800, height: int = 480, base_rgb: tuple[int, int, int] = (32, 92, 168)) -> bytes:
    raw = bytearray()
    r0, g0, b0 = base_rgb
    for y in range(height):
        raw.append(0)
        fy = y / max(1, height - 1)
        for x in range(width):
            fx = x / max(1, width - 1)
            r = min(255, int(r0 * (1 - 0.3 * fy) + 75 * fx))
            g = min(255, int(g0 * (0.8 + 0.2 * fx) + 48 * fy))
            b = min(255, int(b0 * (0.85 + 0.15 * (1 - fx)) + 36 * (1 - fy)))
            raw.extend((r, g, b))

    def _chunk(tag: bytes, payload: bytes) -> bytes:
        crc = zlib.crc32(tag + payload) & 0xFFFFFFFF
        return struct.pack(">I", len(payload)) + tag + payload + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    idat = zlib.compress(bytes(raw), level=6)
    return b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", ihdr) + _chunk(b"IDAT", idat) + _chunk(b"IEND", b"")


def _has_playwright_chromium() -> bool:
    cache_dir = ROOT / ".playwright-browsers"
    if not cache_dir.is_dir():
        return False
    return any("chromium" in p.name for p in cache_dir.iterdir())


def test_v11_schemas_10_visual_themes_6_telops_and_framing():
    themes = list(VisualThemeId.__args__)  # type: ignore[attr-defined]
    telops = list(TelopStyle.__args__)  # type: ignore[attr-defined]
    framings = list(CharacterFraming.__args__)  # type: ignore[attr-defined]

    assert len(themes) == 19  # auto + 18 themes
    assert len(telops) == 6
    assert framings == ["auto", "vtuber_bust", "full_body"]

    demo = Demo.model_validate(
        {
            "renderer_mode": "v2_template",
            "fps": 30,
            "visual_theme": "kurzgesagt_cosmic",
            "variant_seed": 42,
            "scenes": [
                {
                    "scene_id": "s001",
                    "duration_frames": 90,
                    "template": "panoramic_data_dashboard",
                    "telop_style": "glass_pill",
                    "narration_ja": "あいうえおの発音テストです。",
                    "characters": [
                        {
                            "id": "main",
                            "rig_id": "vtuber_anime",
                            "framing": "vtuber_bust",
                            "x": 0.2,
                            "y": 0.7,
                            "scale": 1.0,
                        }
                    ],
                }
            ],
        }
    )
    assert demo.visual_theme == "kurzgesagt_cosmic"
    assert demo.scenes[0].characters[0].framing == "vtuber_bust"


def test_v11_cross_video_memory_gives_distinct_themes_openers_and_layouts(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STUDIO_EXPORTS_DIR", str(tmp_path / "exports"))

    intents = ["hook", "everyday_case", "mechanism", "experiment", "timeline", "summary_action"]
    chosen_themes: list[str] = []
    chosen_openers: list[str] = []
    chosen_sequences: list[tuple[str, ...]] = []

    topics = [
        ("Video 1: Não bộ & Dopamine", "Cơ chế thần kinh của sự trì hoãn"),
        ("Video 2: Tâm lý học công sở", "Hiệu ứng đám đông trong cuộc họp Nhật"),
        ("Video 3: Giấc ngủ sâu REM", "Vì sao ngủ 8 tiếng vẫn mệt mỏi"),
        ("Video 4: Kinh tế học hành vi", "Ảo giác giá cả khi mua sắm cuối tuần"),
    ]

    for idx, (title, topic) in enumerate(topics):
        p = create_project({"title": title, "topic": topic, "story_style": "science_explainer"})
        update_project(
            p["id"],
            {
                "storyboard": {
                    "renderer_mode": "v2_template",
                    "fps": 30,
                    "scenes": [
                        {
                            "scene_id": f"s00{i + 1}",
                            "duration_frames": 150,
                            "scene_intent": intents[i],
                            "title_ja": f"ポイント {i + 1}",
                            "narration_ja": f"ビデオ{idx + 1}のシーン{i + 1}の詳しい解説です。",
                            "characters": [
                                {"id": "main", "rig_id": "vtuber_anime", "x": 0.24, "y": 0.68, "scale": 1.0}
                            ],
                        }
                        for i in range(6)
                    ],
                }
            },
        )
        res = auto_direct_storyboard(p["id"], intensity="cinematic")
        sb = res["project"]["storyboard"]
        chosen_themes.append(sb["visual_theme"])
        chosen_openers.append(sb["scenes"][0]["template"])
        chosen_sequences.append(tuple(s["template"] for s in sb["scenes"]))

    # 1) All 4 consecutive videos receive 4 completely distinct Visual DNA themes!
    assert len(set(chosen_themes)) == 4, f"Expected 4 distinct themes, got {chosen_themes}"
    # 2) Videos do NOT all start with the exact same hook_impact opener!
    assert len(set(chosen_openers)) >= 3, f"Expected varied opening layouts across videos, got {chosen_openers}"
    # 3) Every single video has a distinct template sequence!
    assert len(set(chosen_sequences)) == 4, f"Expected 4 distinct scene template sequences, got {chosen_sequences}"


@pytest.mark.skipif(
    not (media_executable("ffmpeg") and media_executable("ffprobe") and _has_playwright_chromium()),
    reason="FFmpeg, ffprobe, and Playwright Chromium required for real 1080p v11 Live2D & Visual DNA render",
)
def test_v11_real_1080p_render_3_distinct_videos_and_live2d_closeup(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STUDIO_EXPORTS_DIR", str(tmp_path / "exports"))

    roster = {c["id"]: c for c in list_custom_characters()}
    assets_dir = get_assets_dir()
    ev_path = assets_dir / "v11_ev_neuro.png"
    ev_bytes = _make_colorful_png(960, 560, (24, 96, 168))
    ev_path.write_bytes(ev_bytes)
    save_asset_record(
        {
            "id": "v11_ev_neuro",
            "kind": "background",
            "name": "Neuroscience Scan",
            "filename": ev_path.name,
            "mime_type": "image/png",
            "path": str(ev_path),
            "sha256": hashlib.sha256(ev_bytes).hexdigest(),
            "size_bytes": ev_path.stat().st_size,
            "credit": "Photo: Open Brain Atlas · CC BY 4.0",
            "license": "CC BY 4.0",
            "source_url": "https://commons.wikimedia.org/wiki/File:v11_ev_neuro.png",
            "attribution_required": True,
            "tags": ["web_evidence", "v11"],
        }
    )

    tone = _make_tone_wav(1800)
    frames_dir = ROOT / "docs" / "v11-frames"
    frames_dir.mkdir(parents=True, exist_ok=True)
    ffmpeg = media_executable("ffmpeg")
    assert ffmpeg

    # Render 3 distinct mini-projects representing 3 different videos with 3 different Visual DNA skins & casts!
    c_aoi = make_scene_character_from_custom(roster["char_vtuber_aoi"], speaker_id="main", x=0.18, y=0.72, facing="right", scale=1.0)
    c_aoi["motion"] = "point_board"
    c_aoi["emotion"] = "happy"
    c_aoi["framing"] = "vtuber_bust"

    c_ren = make_scene_character_from_custom(roster["char_scholar_ren"], speaker_id="assistant", x=0.82, y=0.72, facing="left", scale=1.0)
    c_ren["motion"] = "think_pose"
    c_ren["emotion"] = "neutral"
    c_ren["framing"] = "vtuber_bust"

    c_haruka = make_scene_character_from_custom(roster["char_doctor_haruka"], speaker_id="main", x=0.78, y=0.72, facing="left", scale=1.02)
    c_haruka["motion"] = "talk"
    c_haruka["emotion"] = "happy"
    c_haruka["framing"] = "vtuber_bust"

    c_hinata_full = make_scene_character_from_custom(roster["char_student_hinata"], speaker_id="main", x=0.18, y=0.70, facing="right", scale=0.92)
    c_hinata_full["motion"] = "point_board"
    c_hinata_full["enter_motion"] = "walk_in"
    c_hinata_full["emotion"] = "happy"
    c_hinata_full["framing"] = "full_body"

    c_tama = make_scene_character_from_custom(roster["char_neko_sensei"], speaker_id="assistant", x=0.82, y=0.72, facing="left", scale=1.0)
    c_tama["motion"] = "wave"
    c_tama["emotion"] = "happy"
    c_tama["framing"] = "vtuber_bust"

    video_configs = [
        (
            "kurzgesagt_cosmic",
            {"background": "#0B0726", "ink": "#F8FAFC", "accent": "#22D3EE", "muted": "#94A3B8"},
            "glass_pill",
            "コズミック脳科学ラボ",
            {
                "scene_id": "s001",
                "duration_frames": 54,
                "template": "panoramic_data_dashboard",
                "background_id": "science_lab",
                "telop_style": "glass_pill",
                "title_ja": "1. 海馬の記憶定着メカニズム",
                "narration_ja": "あいうえお！思い出す練習をするだけで記憶スコアは84パーセントに急上昇します。",
                "evidence_asset_id": "v11_ev_neuro",
                "evidence_credit": "Photo: Open Brain Atlas · CC BY 4.0",
                "character_presence": "stage_host",
                "template_data": {
                    "headline": "アクティブリコールが神経回路を強化する",
                    "stat_value": 84,
                    "stat_unit": "%",
                    "stat_label": "1週間後の記憶定着率",
                    "bullets": ["ただ読むだけ：28%まで急落", "白紙に思い出す：シナプス結合が2.8倍"],
                },
                "characters": [c_aoi, c_ren],
            },
            "v11_video1_cosmic_bust.png",
        ),
        (
            "vox_editorial_paper",
            {"background": "#F7F4EB", "ink": "#141923", "accent": "#FACC15", "muted": "#64748B"},
            "editorial_bar",
            "週刊サイエンス図解",
            {
                "scene_id": "s001",
                "duration_frames": 54,
                "template": "case_story_spotlight",
                "background_id": "office",
                "telop_style": "editorial_bar",
                "title_ja": "2. 午後15時に集中力が切れる本当の理由",
                "narration_ja": "いいですか、午後の眠気は意志の弱さではなくアデノシン蓄積のサインなのです。",
                "character_presence": "stage_host",
                "template_data": {
                    "persona_name": "佐藤さん（31歳・企画職）",
                    "persona_role": "オフィス実例ドキュメント",
                    "time_label": "15:15 · 会議直前",
                    "headline": "15分のパワーナップで脳の覚醒度が劇的回復",
                    "steps": [
                        "昼食後に血糖値スパイクとアデノシンが重なる",
                        "コーヒーを飲んでから15分だけ目を閉じる",
                        "ちょうどカフェインが効き始めて午後の生産性2倍",
                    ],
                },
                "characters": [c_haruka],
            },
            "v11_video2_vox_editorial.png",
        ),
        (
            "warm_cafe_sketchbook",
            {"background": "#FDF8F2", "ink": "#291D18", "accent": "#EA580C", "muted": "#8C7A6B"},
            "cinema_clean",
            "暮らしの心理学ノート",
            {
                "scene_id": "s001",
                "duration_frames": 54,
                "template": "step_roadmap_horizontal",
                "background_id": "cafe_rain",
                "telop_style": "cinema_clean",
                "title_ja": "3. 夜スマホを手放す4ステップ習慣",
                "narration_ja": "おやすみ前のたった5分を変えるだけで、翌朝の目覚めが驚くほど軽くなりますよ。",
                "character_presence": "stage_host",
                "template_data": {
                    "headline": "今夜からできる「睡眠スイッチ」4ステップ",
                    "steps": [
                        "22時半に充電器を寝室の外に置く",
                        "照明を暖色に切り替えて深呼吸する",
                        "紙のノートに明日のタスクを3行書く",
                        "同じ時刻に布団へ入り脳に習慣を刻む",
                    ],
                },
                "characters": [c_hinata_full, c_tama],
            },
            "v11_video3_warm_cafe_fullbody.png",
        ),
    ]

    for idx, (v_theme, pal, _t_style, ch_name, raw_scene, out_name) in enumerate(video_configs):
        p = create_project({"title": f"v11 Showcase {idx + 1}", "topic": ch_name, "channel_name": ch_name})
        synced = sync_scene_from_wav(project_id=p["id"], scene=raw_scene, wav_bytes=tone, fps=30)
        update_project(
            p["id"],
            {
                "palette": pal,
                "storyboard": {
                    "schema_version": 1,
                    "fps": 30,
                    "aspect": "16:9",
                    "renderer_mode": "v2_template",
                    "visual_theme": v_theme,
                    "variant_seed": (idx + 1) * 37,
                    "palette": pal,
                    "channel_name": ch_name,
                    "scenes": [synced],
                },
            },
        )
        job = create_job(p["id"], kind="render_video", total_steps=3)
        _execute_render_job(job["id"], {"quality": "standard_1080p", "renderer_mode": "v2_template"})
        done = get_job(job["id"])
        assert done is not None and done["status"] == "succeeded", done
        mp4_path = Path(done["result"]["export_dir"]) / "video.mp4"
        assert mp4_path.is_file() and mp4_path.stat().st_size > 15000

        out_png = frames_dir / out_name
        # Capture at t=1.10s (frame ~33: well after walk_in entrance has finished so full_body legs must be planted!)
        subprocess.run(
            [ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-ss", "1.10", "-i", str(mp4_path), "-frames:v", "1", str(out_png)],
            check=True,
            timeout=30,
        )
        assert out_png.is_file() and out_png.stat().st_size > 15000

        if idx == 0:
            # Also extract a zoomed-in close-up crop of Aoi's Live2D VTuber Bust (left lower corner) for microscopic eye/mouth QA!
            closeup_png = frames_dir / "v11_closeup_aoi_bust.png"
            subprocess.run(
                [
                    ffmpeg,
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-y",
                    "-i",
                    str(out_png),
                    "-vf",
                    "crop=380:360:0:720",
                    str(closeup_png),
                ],
                check=True,
                timeout=30,
            )
            assert closeup_png.is_file()
