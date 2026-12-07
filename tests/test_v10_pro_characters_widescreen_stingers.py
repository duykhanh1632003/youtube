from __future__ import annotations

import hashlib
import io
from pathlib import Path
import struct
import subprocess
import wave
import zlib

from fastapi.testclient import TestClient
import pytest

from backend.config import ROOT, get_assets_dir
from backend.db import (
    create_job,
    create_project,
    get_custom_character,
    get_job,
    list_custom_characters,
    save_asset_record,
    update_project,
)
from backend.diagnostics import media_executable
from backend.main import app
from backend.scene_schema import Character, Demo, StingerType, TemplateId, TransitionType
from backend.services.character_ai_service import make_scene_character_from_custom
from backend.services.longform_service import auto_direct_storyboard
from backend.services.render_service import VALID_XFADE_TRANSITIONS, _execute_render_job
from backend.services.tts_service import sync_scene_from_wav


def _make_colorful_png(width: int = 800, height: int = 480, base_rgb: tuple[int, int, int] = (32, 92, 168)) -> bytes:
    raw = bytearray()
    r0, g0, b0 = base_rgb
    for y in range(height):
        raw.append(0)
        fy = y / max(1, height - 1)
        for x in range(width):
            fx = x / max(1, width - 1)
            band = 24 if ((x // 44 + y // 44) % 2 == 0) else 0
            r = min(255, int(r0 * (1 - 0.35 * fy) + 86 * fx + band))
            g = min(255, int(g0 * (0.78 + 0.22 * fx) + 52 * fy))
            b = min(255, int(b0 * (0.86 + 0.14 * (1 - fx)) + 36 * (1 - fy)))
            raw.extend((r, g, b))

    def _chunk(tag: bytes, payload: bytes) -> bytes:
        crc = zlib.crc32(tag + payload) & 0xFFFFFFFF
        return struct.pack(">I", len(payload)) + tag + payload + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    idat = zlib.compress(bytes(raw), level=6)
    return b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", ihdr) + _chunk(b"IDAT", idat) + _chunk(b"IEND", b"")


def _make_tone_wav(duration_ms: int = 1800) -> bytes:
    buf = io.BytesIO()
    rate = 48000
    n = int(rate * duration_ms / 1000)
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(rate)
        frames = b"".join(struct.pack("<h", 3200 if (i // 95) % 2 == 0 else -3200) for i in range(n))
        wf.writeframes(frames)
    return buf.getvalue()


def _has_playwright_chromium() -> bool:
    cache_dir = ROOT / ".playwright-browsers"
    if not cache_dir.is_dir():
        return False
    return any("chromium" in p.name for p in cache_dir.iterdir())


def test_v10_12_studio_characters_seeded_and_apply_cast_api(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STUDIO_EXPORTS_DIR", str(tmp_path / "exports"))

    with TestClient(app) as client:
        res = client.get("/api/characters")
        assert res.status_code == 200
        chars = res.json()["characters"]
        ids = {c["id"] for c in chars}
        expected_12 = {
            "char_vtuber_aoi",
            "char_scholar_ren",
            "char_chibi_mika",
            "char_pro_kenji",
            "char_tech_sora",
            "char_student_hinata",
            "char_doctor_haruka",
            "char_history_ryo",
            "char_neko_sensei",
            "char_shiba_maru",
            "char_owl_fukuro",
            "char_ai_nova",
        }
        assert expected_12.issubset(ids), f"Missing curated characters: {expected_12 - ids}"

        # 1) Upfront host + cohost selection when creating a project
        p_res = client.post(
            "/api/projects",
            json={
                "title": "v10 Cast Test",
                "topic": "Thần kinh học và trí nhớ",
                "host_character_id": "char_scholar_ren",
                "cohost_character_id": "char_vtuber_aoi",
            },
        )
        assert p_res.status_code == 200
        proj = p_res.json()
        assert len(proj["speakers"]) == 2
        assert proj["speakers"][0]["custom_character_id"] == "char_scholar_ren"
        assert proj["speakers"][0]["voice_name"] == "ja-JP-KeitaNeural"
        assert proj["speakers"][1]["custom_character_id"] == "char_vtuber_aoi"
        assert proj["speakers"][1]["voice_name"] == "ja-JP-NanamiNeural"

        # Seed a 4-scene storyboard with generic stickman rigs and verify Director v3.5 binds the project cast & stingers
        update_project(
            proj["id"],
            {
                "storyboard": {
                    "renderer_mode": "v2_template",
                    "fps": 30,
                    "scenes": [
                        {
                            "scene_id": f"s00{i}",
                            "duration_frames": 150,
                            "narration_ja": f"シーン{i}の解説ナレーションです。",
                            "characters": [
                                {"id": "main", "rig_id": "stickman_v1", "x": 0.25, "y": 0.66, "scale": 1.0},
                                {"id": "assistant", "rig_id": "stickman_v1", "x": 0.75, "y": 0.66, "scale": 1.0},
                            ],
                        }
                        for i in range(1, 5)
                    ],
                }
            },
        )
        directed = auto_direct_storyboard(proj["id"], intensity="cinematic")["project"]
        d_scenes = directed["storyboard"]["scenes"]
        assert d_scenes[0]["characters"][0]["custom_character_id"] == "char_scholar_ren"
        assert d_scenes[0]["characters"][0]["avatar_config"]["archetype"] == "sensei_scholar"
        assert d_scenes[0]["characters"][1]["custom_character_id"] == "char_vtuber_aoi"
        assert d_scenes[0]["characters"][1]["avatar_config"]["archetype"] == "vtuber_anime"
        assert any(sc.get("transition_stinger") not in (None, "none") for sc in d_scenes[1:])

        # 2) 1-Click Apply Cast swap across the entire project
        swap = client.post(
            f"/api/projects/{proj['id']}/apply-cast",
            json={
                "host_character_id": "char_doctor_haruka",
                "cohost_character_id": "char_neko_sensei",
            },
        )
        assert swap.status_code == 200
        swap_data = swap.json()
        assert swap_data["updated_scenes"] == 4
        swapped_proj = swap_data["project"]
        assert swapped_proj["speakers"][0]["custom_character_id"] == "char_doctor_haruka"
        assert swapped_proj["speakers"][0]["voice_name"] == "ja-JP-AoiNeural"
        assert swapped_proj["speakers"][1]["custom_character_id"] == "char_neko_sensei"
        for sc in swapped_proj["storyboard"]["scenes"]:
            assert sc["characters"][0]["custom_character_id"] == "char_doctor_haruka"
            assert sc["characters"][1]["custom_character_id"] == "char_neko_sensei"


def test_v10_36_templates_35_transitions_and_8_stingers_schema():
    all_templates = list(TemplateId.__args__)  # type: ignore[attr-defined]
    all_transitions = list(TransitionType.__args__)  # type: ignore[attr-defined]
    all_stingers = list(StingerType.__args__)  # type: ignore[attr-defined]
    all_rigs = list(Character.model_fields["rig_id"].annotation.__args__)  # type: ignore[union-attr]

    assert len(all_templates) == 36
    assert len(all_transitions) == 35
    assert len(all_stingers) == 10  # none + auto + 8 named stingers
    assert "vtuber_anime" in all_rigs and "sensei_scholar" in all_rigs

    for tr in all_transitions:
        if tr != "cut":
            assert tr in VALID_XFADE_TRANSITIONS, f"Transition {tr} missing from VALID_XFADE_TRANSITIONS"

    # Validate a Demo containing every new template, stinger, and modern transition
    new_tpls = [
        "widescreen_map_journey",
        "cinematic_chapter_bumper",
        "panoramic_data_dashboard",
        "split_versus_arena",
        "quote_cinematic_portrait",
        "step_roadmap_horizontal",
    ]
    new_trs = ["hblur", "coverleft", "revealright", "vertopen", "horzopen", "rectcrop"]
    stingers = ["diagonal_shutter", "chapter_curtain", "split_panels", "radar_iris", "neon_scanline", "zoom_portal"]

    demo = Demo.model_validate(
        {
            "renderer_mode": "v2_template",
            "fps": 30,
            "scenes": [
                {
                    "scene_id": f"s00{i + 1}",
                    "duration_frames": 90,
                    "template": new_tpls[i],
                    "transition": new_trs[i],
                    "transition_stinger": stingers[i],
                    "narration_ja": "テストシーンです。",
                    "characters": [
                        {
                            "id": "main",
                            "rig_id": "vtuber_anime" if i % 2 == 0 else "sensei_scholar",
                            "x": 0.25,
                            "y": 0.68,
                            "scale": 1.04,
                        }
                    ],
                }
                for i in range(6)
            ],
        }
    )
    assert len(demo.scenes) == 6


@pytest.mark.skipif(
    not (media_executable("ffmpeg") and media_executable("ffprobe") and _has_playwright_chromium()),
    reason="FFmpeg, ffprobe, and Playwright Chromium required for real 1080p v10 render test",
)
def test_v10_real_render_characters_widescreen_templates_and_stingers(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STUDIO_EXPORTS_DIR", str(tmp_path / "exports"))

    # Trigger DB init & fetch curated 2.5D studio characters
    roster = {c["id"]: c for c in list_custom_characters()}
    assert "char_vtuber_aoi" in roster and "char_scholar_ren" in roster

    assets_dir = get_assets_dir()
    ev_specs = [
        ("v10_ev_brain", "Brain fMRI Neuroscience", (28, 78, 162), "Photo: Open Neuro Lab / Wikimedia · CC BY 4.0"),
        ("v10_ev_route", "Ancient Silk Road Map", (138, 86, 42), "Photo: Historical Atlas PD (Public Domain)"),
        ("v10_ev_lab_a", "Traditional Study Desk", (128, 48, 58), "Photo: Edu Archive · CC0"),
        ("v10_ev_lab_b", "Active Recall Experiment", (24, 128, 102), "Photo: Cognitive Science Archive · CC BY 4.0"),
        ("v10_ev_portrait", "Kahneman Lecture Portrait", (54, 64, 96), "Photo: Nobel Lecture Archive · CC BY 4.0"),
    ]
    for aid, title, rgb, credit in ev_specs:
        fpath = assets_dir / f"{aid}.png"
        png_bytes = _make_colorful_png(960, 560, rgb)
        fpath.write_bytes(png_bytes)
        save_asset_record(
            {
                "id": aid,
                "kind": "background",
                "name": title,
                "filename": fpath.name,
                "mime_type": "image/png",
                "path": str(fpath),
                "sha256": hashlib.sha256(png_bytes).hexdigest(),
                "size_bytes": fpath.stat().st_size,
                "credit": credit,
                "license": "CC BY 4.0",
                "source_url": f"https://commons.wikimedia.org/wiki/File:{aid}.png",
                "attribution_required": True,
                "tags": ["web_evidence", "v10"],
            }
        )

    project = create_project(
        {
            "title": "v10 Pro Characters & Widescreen Showcase",
            "topic": "記憶と意思決定の脳科学ワイドスクリーン解説",
            "channel_name": "ココロと脳の科学スタジオ",
            "aspect": "16:9",
            "renderer_mode": "v2_template",
        }
    )

    c_aoi = make_scene_character_from_custom(roster["char_vtuber_aoi"], speaker_id="main", x=0.20, y=0.69, facing="right", scale=1.05)
    c_aoi["motion"] = "point_board"
    c_aoi["emotion"] = "happy"

    c_ren = make_scene_character_from_custom(roster["char_scholar_ren"], speaker_id="assistant", x=0.80, y=0.69, facing="left", scale=1.05)
    c_ren["motion"] = "think_pose"
    c_ren["emotion"] = "neutral"

    c_ryo = make_scene_character_from_custom(roster["char_history_ryo"], speaker_id="main", x=0.84, y=0.68, facing="left", scale=1.04)
    c_ryo["motion"] = "point_board"

    c_tama = make_scene_character_from_custom(roster["char_neko_sensei"], speaker_id="main", x=0.17, y=0.71, facing="right", scale=1.04)
    c_tama["motion"] = "jump_cheer"
    c_tama["emotion"] = "happy"

    c_nova = make_scene_character_from_custom(roster["char_ai_nova"], speaker_id="assistant", x=0.83, y=0.71, facing="left", scale=1.04)
    c_nova["motion"] = "wave"

    c_haruka = make_scene_character_from_custom(roster["char_doctor_haruka"], speaker_id="main", x=0.81, y=0.69, facing="left", scale=1.06)
    c_haruka["motion"] = "nod"

    c_kenji = make_scene_character_from_custom(roster["char_pro_kenji"], speaker_id="main", x=0.18, y=0.71, facing="right", scale=1.03)
    c_kenji["motion"] = "point_board"

    c_hinata = make_scene_character_from_custom(roster["char_student_hinata"], speaker_id="assistant", x=0.82, y=0.71, facing="left", scale=1.03)
    c_hinata["motion"] = "jump_cheer"
    c_hinata["emotion"] = "happy"

    scenes = [
        {
            "scene_id": "s001",
            "duration_frames": 60,
            "template": "panoramic_data_dashboard",
            "background_id": "science_lab",
            "title_ja": "1. 脳の記憶定着率とアウトプット実験",
            "narration_ja": "実は、ただ読むだけの勉強法よりも、思い出す練習をするだけで記憶の定着率は84パーセントまで跳ね上がります。",
            "evidence_asset_id": "v10_ev_brain",
            "evidence_caption_ja": "海馬と前頭前野のアクティブ連動",
            "evidence_credit": "Photo: Open Neuro Lab / Wikimedia · CC BY 4.0",
            "character_presence": "stage_host",
            "template_data": {
                "headline": "想起学習（アクティブリコール）が脳を劇的に変える",
                "stat_value": 84,
                "stat_unit": "%",
                "stat_label": "1週間後の記憶保持スコア",
                "bullets": [
                    "再読のみ（受動学習）：1週間後に約28%まで低下",
                    "白紙に書き出すテスト効果：シナプス結合が強化",
                    "睡眠前の5分レビューで長期記憶へ転送される",
                ],
                "takeaway": "インプット3割・アウトプット7割が脳科学の黄金比",
            },
            "characters": [c_aoi, c_ren],
            "transition": "cut",
            "transition_stinger": "none",
        },
        {
            "scene_id": "s002",
            "duration_frames": 60,
            "template": "widescreen_map_journey",
            "background_id": "history_archive",
            "title_ja": "2. 世界3都市で実証された「記憶の宮殿」ルート",
            "narration_ja": "古代ギリシャから現代のロンドン・東京まで、空間と場所を結びつける記憶術は2500年以上使われ続けています。",
            "evidence_asset_id": "v10_ev_route",
            "evidence_caption_ja": "空間ナビゲーション回路の活用史",
            "evidence_credit": "Photo: Historical Atlas PD (Public Domain)",
            "character_presence": "mini_pip",
            "template_data": {
                "stamp_label": "GLOBAL MEMORY ROUTE · 2500 YEARS",
                "headline": "場所の記憶（海馬プレイス細胞）を使った3段階進化",
                "milestones": [
                    {"time": "BC 477 · GREECE", "title": "シモニデスの記憶の宮殿", "detail": "建物の配置に情報を置く技術が誕生"},
                    {"time": "2000 · LONDON", "title": "タクシー運転手の海馬研究", "detail": "複雑な地図記憶で海馬後部が物理的に拡大"},
                    {"time": "2026 · TOKYO", "title": "通勤ルート暗記法への応用", "detail": "駅の順番と重要概念をリンクして忘れない"},
                ],
            },
            "characters": [c_ryo],
            "transition": "hblur",
            "transition_ms": 300,
            "transition_stinger": "diagonal_shutter",
        },
        {
            "scene_id": "s003",
            "duration_frames": 60,
            "template": "cinematic_chapter_bumper",
            "background_id": "brain_cosmos",
            "title_ja": "第2章 なぜ9割の人が「覚えたつもり」に陥るのか？",
            "narration_ja": "第2章では、多くの人が無意識にハマってしまう流暢性の錯覚と、その打破法を見ていきましょう。",
            "character_presence": "visual_only",
            "template_data": {
                "stamp_label": "CHAPTER 02 · COGNITIVE ILLUSION",
                "headline": "第2章 「読めばわかる」という脳の甘い罠",
                "subhead": "蛍光ペンで線を引くだけでは、記憶回路はほとんど動いていない",
            },
            "characters": [],
            "transition": "vertopen",
            "transition_ms": 320,
            "transition_stinger": "chapter_curtain",
        },
        {
            "scene_id": "s004",
            "duration_frames": 60,
            "template": "split_versus_arena",
            "background_id": "debate_stage",
            "title_ja": "3. 受動的な再読 vs 能動テストの徹底比較",
            "narration_ja": "同じ60分を使うなら、参考書を4回読み返すグループAと、1回読んで3回テストするグループBで圧倒的な差がつきます。",
            "evidence_asset_id": "v10_ev_lab_a",
            "secondary_asset_ids": ["v10_ev_lab_b"],
            "character_presence": "stage_host",
            "template_data": {
                "headline": "同じ60分の学習で1週間後に残る知識量",
                "group_a": {
                    "title": "グループA：4回繰り返し読む",
                    "detail": "その場ではスラスラ理解した気になるが急速に忘却",
                    "value": 31,
                    "unit": "%",
                },
                "group_b": {
                    "title": "グループB：1回読む＋3回思い出す",
                    "detail": "思い出す負荷が海馬に「重要情報」と強く刻印する",
                    "value": 86,
                    "unit": "%",
                },
                "takeaway": "「少し思い出しにくい」と感じる瞬間こそ脳が成長している証拠",
            },
            "characters": [c_tama, c_nova],
            "transition": "coverleft",
            "transition_ms": 300,
            "transition_stinger": "split_panels",
        },
        {
            "scene_id": "s005",
            "duration_frames": 60,
            "template": "quote_cinematic_portrait",
            "background_id": "library_study",
            "title_ja": "4. 認知心理学が示す本質的な洞察",
            "narration_ja": "脳は情報を入れるときではなく、自分の言葉で引き出そうとするときに初めて回路を太く書き換えるのです。",
            "evidence_asset_id": "v10_ev_portrait",
            "evidence_caption_ja": "記憶研究アーカイブ（Roediger & Karpicke）",
            "evidence_credit": "Photo: Nobel Lecture Archive · CC BY 4.0",
            "character_presence": "stage_host",
            "template_data": {
                "source_label": "COGNITIVE SCIENCE ARCHIVE · 2006",
                "quote": "テストとは知識を測るだけの道具ではない。テストそのものが、最も強力な記憶の彫刻刀である。",
                "persona_name": "ロディガー教授（ワシントン大学・記憶研究）",
            },
            "characters": [c_haruka],
            "transition": "revealright",
            "transition_ms": 300,
            "transition_stinger": "radar_iris",
        },
        {
            "scene_id": "s006",
            "duration_frames": 60,
            "template": "step_roadmap_horizontal",
            "background_id": "office",
            "title_ja": "5. 今日からできる4ステップ・ワイド実践ロードマップ",
            "narration_ja": "最後に、今日から誰でも5分で始められる4つの実践ステップを順番に確認して締めくくりましょう。",
            "character_presence": "stage_host",
            "template_data": {
                "headline": "今日から迷わない「脳科学4ステップ学習ループ」",
                "steps": [
                    "本や動画を1セクション見たら一度画面を閉じる",
                    "白紙メモに覚えている要点を3つだけ書き出す",
                    "抜け落ちた箇所だけピンポイントで答え合わせする",
                    "翌朝・3日後・7日後に1分だけ再テストして定着",
                ],
                "takeaway": "まずは今夜の5分、スマホを置いて今日の学びを1行書き出そう！",
            },
            "characters": [c_kenji, c_hinata],
            "transition": "horzopen",
            "transition_ms": 300,
            "transition_stinger": "neon_scanline",
        },
    ]

    tone = _make_tone_wav(1900)
    synced_scenes = [
        sync_scene_from_wav(project_id=project["id"], scene=sc, wav_bytes=tone, fps=30)
        for sc in scenes
    ]
    update_project(
        project["id"],
        {
            "storyboard": {
                "schema_version": 1,
                "fps": 30,
                "aspect": "16:9",
                "renderer_mode": "v2_template",
                "channel_name": "ココロと脳の科学スタジオ",
                "scenes": synced_scenes,
            }
        },
    )

    job = create_job(project["id"], kind="render_video", total_steps=8)
    _execute_render_job(job["id"], {"quality": "standard_1080p", "renderer_mode": "v2_template"})
    done = get_job(job["id"])
    assert done is not None and done["status"] == "succeeded", done

    export_dir = Path(done["result"]["export_dir"])
    mp4_path = export_dir / "video.mp4"
    assert mp4_path.is_file() and mp4_path.stat().st_size > 30000

    # Extract 6 showcase 1920x1080 PNG frames (center of each of the 6 equal scenes) into docs/v10-frames
    total_dur = float((done["result"]["probe"]["video"] or {}).get("duration_sec") or 12.0)
    frames_dir = ROOT / "docs" / "v10-frames"
    frames_dir.mkdir(parents=True, exist_ok=True)
    ffmpeg = media_executable("ffmpeg")
    assert ffmpeg
    targets = [
        (f"{total_dur * (0.5 / 6):.2f}", "v10_duo_dashboard.png"),
        (f"{total_dur * (1.5 / 6):.2f}", "v10_map_atlas.png"),
        (f"{total_dur * (2.5 / 6):.2f}", "v10_chapter_bumper.png"),
        (f"{total_dur * (3.5 / 6):.2f}", "v10_versus_mascots.png"),
        (f"{total_dur * (4.5 / 6):.2f}", "v10_quote_portrait.png"),
        (f"{total_dur * (5.5 / 6):.2f}", "v10_roadmap_cast.png"),
    ]
    for ts, fname in targets:
        out_png = frames_dir / fname
        subprocess.run(
            [ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-ss", ts, "-i", str(mp4_path), "-frames:v", "1", str(out_png)],
            check=True,
            timeout=30,
        )
        assert out_png.is_file() and out_png.stat().st_size > 15000
