from __future__ import annotations

from collections import Counter
import io
import json
from pathlib import Path
import struct
import subprocess
import wave
import zlib

from fastapi.testclient import TestClient
import httpx
import pytest

from backend.config import ROOT
from backend.db import create_job, create_project, get_job, save_asset_record, update_project
from backend.diagnostics import media_executable
from backend.main import app
from backend.services.longform_service import auto_direct_storyboard
from backend.services.render_service import _execute_render_job
from backend.services.tts_service import sync_scene_from_wav
from backend.services.web_media_service import (
    classify_media_license,
    is_safe_media_url,
    search_wikimedia_images,
)


def _has_playwright_chromium() -> bool:
    cache_dir = ROOT / ".playwright-browsers"
    if not cache_dir.is_dir():
        return False
    return any("chromium" in p.name for p in cache_dir.iterdir())


def _make_tone_wav(duration_ms: int = 1800) -> bytes:
    buf = io.BytesIO()
    rate = 48000
    n = int(rate * duration_ms / 1000)
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(rate)
        frames = b"".join(struct.pack("<h", 3000 if (i // 95) % 2 == 0 else -3000) for i in range(n))
        wf.writeframes(frames)
    return buf.getvalue()


def _make_colorful_png(width: int = 640, height: int = 400, seed_rgb: tuple[int, int, int] = (36, 98, 185)) -> bytes:
    """Build a valid deterministic RGB PNG without Pillow dependency."""
    r0, g0, b0 = seed_rgb
    rows: list[bytes] = []
    for y in range(height):
        row = bytearray([0])  # filter type 0
        for x in range(width):
            # Gradient + geometric architectural stripes so Ken Burns & framing are clearly visible
            stripe = 45 if ((x // 48 + y // 48) % 5 == 0) else 0
            horizon = 38 if y > height * 0.62 else 0
            r = min(255, max(0, r0 + (x * 70) // width + stripe - horizon))
            g = min(255, max(0, g0 + (y * 65) // height + stripe))
            b = min(255, max(0, b0 + ((width - x) * 50) // width - horizon // 2))
            row.extend((r, g, b))
        rows.append(bytes(row))
    raw = b"".join(rows)

    def _chunk(tag: bytes, payload: bytes) -> bytes:
        return (
            struct.pack(">I", len(payload))
            + tag
            + payload
            + struct.pack(">I", zlib.crc32(tag + payload) & 0xFFFFFFFF)
        )

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    idat = zlib.compress(raw, level=6)
    return b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", ihdr) + _chunk(b"IDAT", idat) + _chunk(b"IEND", b"")


def test_v9_copyright_license_filter_and_ssrf_guard():
    # Allowed commercial-safe licenses
    cc0 = classify_media_license("CC0 1.0 Universal")
    assert cc0 is not None and cc0["attribution_required"] is False

    pdm = classify_media_license("Public domain")
    assert pdm is not None and pdm["attribution_required"] is False

    cc_by = classify_media_license("CC BY 4.0")
    assert cc_by is not None and cc_by["attribution_required"] is True and cc_by["license_code"] == "CC BY 4.0"

    cc_by_sa = classify_media_license("CC BY-SA 4.0", allow_share_alike=True)
    assert cc_by_sa is not None and cc_by_sa["attribution_required"] is True
    assert classify_media_license("CC BY-SA 4.0", allow_share_alike=False) is None

    # Forbidden NC / ND / Copyrighted / Unknown licenses
    for bad in [
        "",
        "CC BY-NC 4.0",
        "CC BY-NC-SA 3.0",
        "CC BY-ND 4.0",
        "Creative Commons Attribution-NonCommercial",
        "All Rights Reserved",
        "Copyrighted free use",
        "Fair use",
    ]:
        assert classify_media_license(bad) is None, f"Should have rejected {bad}"

    # SSRF & Watermarked stock host guard
    assert is_safe_media_url("https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/Opera.jpg/1280px-Opera.jpg")
    assert is_safe_media_url("https://images.pexels.com/photos/12345/pexels-photo-12345.jpeg")
    assert not is_safe_media_url("http://upload.wikimedia.org/insecure.jpg")
    assert not is_safe_media_url("https://127.0.0.1/secret.jpg")
    assert not is_safe_media_url("https://192.168.1.10/internal.png")
    assert not is_safe_media_url("https://localhost/test.png")
    assert not is_safe_media_url("https://image.shutterstock.com/z/stock-photo-123.jpg")
    assert not is_safe_media_url("https://media.gettyimages.com/id/123/photo.jpg")
    assert not is_safe_media_url("https://c8.alamy.com/comp/123/sample.jpg")


def test_v9_director_v3_5_scene_sliding_window_quota_and_character_blocking(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    project = create_project(
        {
            "title": "邪馬台国と計画錯誤の24シーン検証",
            "topic": "Kiểm chứng chống lặp 5 cảnh và phân bổ nhân vật",
            "target_seconds": 240,
        }
    )
    # Simulate worst-case pre-v9 project: 24 identical illustrated_story + whiteboard scenes
    repetitive_scenes = [
        {
            "scene_id": f"s{i + 1:03d}",
            "duration_frames": 180,
            "title_ja": f"ポイント {i + 1}",
            "narration_ja": f"シーン{i + 1}では実際の歴史資料と脳科学の実験データを詳しく比較していきます。",
            "template": "illustrated_story",
            "background_id": "whiteboard",
            "characters": [
                {
                    "id": "main",
                    "rig_id": "anime_chibi",
                    "x": 0.25,
                    "y": 0.66,
                    "scale": 1.0,
                    "motion": "talk",
                }
            ],
        }
        for i in range(24)
    ]
    update_project(
        project["id"],
        {
            "storyboard": {
                "schema_version": 1,
                "fps": 30,
                "aspect": "16:9",
                "renderer_mode": "v2_template",
                "scenes": repetitive_scenes,
            }
        },
    )

    res = auto_direct_storyboard(project["id"], intensity="cinematic")
    scenes = res["project"]["storyboard"]["scenes"]
    assert len(scenes) == 24

    # 1) Zero template OR background repetition inside ANY 5-scene sliding window
    for start in range(0, len(scenes) - 4):
        win_tpls = [s["template"] for s in scenes[start:start + 5]]
        win_bgs = [s["background_id"] for s in scenes[start:start + 5]]
        assert len(set(win_tpls)) == 5, f"Template repeated in 5-scene window at {start}: {win_tpls}"
        assert len(set(win_bgs)) == 5, f"Background repeated in 5-scene window at {start}: {win_bgs}"

    # 2) Strict max 15% quota (ceil(24 * 0.15) = 4) & high template diversity
    counts = Counter(s["template"] for s in scenes)
    assert max(counts.values()) <= 4, f"Quota exceeded: {counts}"
    assert len(counts) >= 12

    # 3) Character presence variety (visual_only + mini_pip + stage_host with left/right blocking)
    presences = Counter(s["character_presence"] for s in scenes)
    assert presences["visual_only"] >= 5
    assert presences["mini_pip"] >= 3
    assert presences["stage_host"] >= 5
    host_xs = {round(s["characters"][0]["x"], 2) for s in scenes if s["character_presence"] == "stage_host"}
    assert len(host_xs) >= 2


def test_v9_web_media_search_import_dedup_and_publish_kit_attribution(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STUDIO_EXPORTS_DIR", str(tmp_path / "exports"))

    png_a = _make_colorful_png(800, 480, (30, 90, 170))
    png_b = _make_colorful_png(800, 480, (150, 75, 40))
    png_c = _make_colorful_png(800, 480, (35, 130, 95))

    def _mock_transport(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "commons.wikimedia.org/w/api.php" in url:
            return httpx.Response(
                200,
                json={
                    "query": {
                        "pages": {
                            "101": {
                                "title": "File:Sydney_Opera_House_1973.jpg",
                                "imageinfo": [
                                    {
                                        "mime": "image/png",
                                        "width": 1600,
                                        "height": 1000,
                                        "thumbwidth": 1600,
                                        "thumbheight": 1000,
                                        "thumburl": "https://upload.wikimedia.org/wikipedia/commons/thumb/1/10/Sydney_1.png",
                                        "descriptionurl": "https://commons.wikimedia.org/wiki/File:Sydney_Opera_House_1973.jpg",
                                        "extmetadata": {
                                            "LicenseShortName": {"value": "CC BY 4.0"},
                                            "LicenseUrl": {"value": "https://creativecommons.org/licenses/by/4.0/"},
                                            "Artist": {"value": "<b>Kenji Archive</b>"},
                                            "ObjectName": {"value": "Sydney Opera House Archival Photo"},
                                        },
                                    }
                                ],
                            },
                            "102": {
                                "title": "File:NonCommercial_Bad.jpg",
                                "imageinfo": [
                                    {
                                        "mime": "image/png",
                                        "width": 1600,
                                        "height": 1000,
                                        "thumburl": "https://upload.wikimedia.org/wikipedia/commons/thumb/1/11/Bad_NC.png",
                                        "descriptionurl": "https://commons.wikimedia.org/wiki/File:NonCommercial_Bad.jpg",
                                        "extmetadata": {
                                            "LicenseShortName": {"value": "CC BY-NC 4.0"},
                                            "Artist": {"value": "NC Photographer"},
                                        },
                                    }
                                ],
                            },
                            "103": {
                                "title": "File:Tokyo_Train_Station_Rush.png",
                                "imageinfo": [
                                    {
                                        "mime": "image/png",
                                        "width": 1600,
                                        "height": 1000,
                                        "thumburl": "https://upload.wikimedia.org/wikipedia/commons/thumb/1/12/Tokyo_2.png",
                                        "descriptionurl": "https://commons.wikimedia.org/wiki/File:Tokyo_Train_Station_Rush.png",
                                        "extmetadata": {
                                            "LicenseShortName": {"value": "CC0"},
                                            "Artist": {"value": "Public Japan Archive"},
                                            "ObjectName": {"value": "Tokyo Station Commuters"},
                                        },
                                    }
                                ],
                            },
                            "104": {
                                "title": "File:Brain_fMRI_Scan.png",
                                "imageinfo": [
                                    {
                                        "mime": "image/png",
                                        "width": 1600,
                                        "height": 1000,
                                        "thumburl": "https://upload.wikimedia.org/wikipedia/commons/thumb/1/13/Brain_3.png",
                                        "descriptionurl": "https://commons.wikimedia.org/wiki/File:Brain_fMRI_Scan.png",
                                        "extmetadata": {
                                            "LicenseShortName": {"value": "CC BY 4.0"},
                                            "LicenseUrl": {"value": "https://creativecommons.org/licenses/by/4.0/"},
                                            "Artist": {"value": "Neuroscience Open Lab"},
                                            "ObjectName": {"value": "Human Brain fMRI"},
                                        },
                                    }
                                ],
                            },
                        }
                    }
                },
            )
        if "api.openverse.org" in url:
            return httpx.Response(200, json={"results": []})
        if "Sydney_1.png" in url:
            return httpx.Response(200, content=png_a, headers={"content-type": "image/png"})
        if "Tokyo_2.png" in url:
            return httpx.Response(200, content=png_b, headers={"content-type": "image/png"})
        if "Brain_3.png" in url:
            return httpx.Response(200, content=png_c, headers={"content-type": "image/png"})
        return httpx.Response(404)

    mock_client = httpx.Client(transport=httpx.MockTransport(_mock_transport))
    hits = search_wikimedia_images("Sydney Opera House", client=mock_client)
    # Must drop the CC BY-NC 4.0 item and strip HTML from Artist
    assert len(hits) == 3
    assert all("NC" not in h["license_code"] for h in hits)
    assert any(h["author"] == "Kenji Archive" and h["attribution_required"] is True for h in hits)

    # Patch auto_enrich_project_web_media to use our mock_client
    orig_enrich = __import__("backend.services.web_media_service", fromlist=["auto_enrich_project_web_media"]).auto_enrich_project_web_media

    def _patched_enrich(project_id: str, **kwargs):
        kwargs["client"] = mock_client
        kwargs["use_ai_queries"] = False
        return orig_enrich(project_id, **kwargs)

    monkeypatch.setattr("backend.main.auto_enrich_project_web_media", _patched_enrich)

    project = create_project({"title": "計画錯誤の実例検証", "topic": "Sydney Opera House & Brain Science"})
    update_project(
        project["id"],
        {
            "storyboard": {
                "schema_version": 1,
                "fps": 30,
                "aspect": "16:9",
                "renderer_mode": "v2_template",
                "scenes": [
                    {
                        "scene_id": "s001",
                        "duration_frames": 60,
                        "template": "documentary_evidence_card",
                        "background_id": "history_archive",
                        "title_ja": "シドニー・オペラハウスの事例",
                        "narration_ja": "当初4年の予定が16年に延びた有名な実例です。",
                        "media_query_en": "Sydney Opera House",
                    },
                    {
                        "scene_id": "s002",
                        "duration_frames": 60,
                        "template": "multi_example_grid",
                        "background_id": "office",
                        "title_ja": "日常に潜む計画錯誤",
                        "narration_ja": "通勤ラッシュや脳の楽観バイアスでも同じ現象が起きます。",
                        "media_query_en": "Tokyo commuter train",
                    },
                ],
            }
        },
    )

    with TestClient(app) as api_client:
        r = api_client.post(
            f"/api/projects/{project['id']}/storyboard/auto-enrich-media",
            json={"run_director_v3": False, "use_ai_queries": False},
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["enriched_scenes"] == 2
        sc1, sc2 = body["project"]["storyboard"]["scenes"]
        assert sc1["evidence_asset_id"] != sc2["evidence_asset_id"]
        assert "Kenji Archive" in sc1["evidence_credit"]
        assert len(sc2["secondary_asset_ids"]) >= 1
        assert sc1["evidence_asset_id"] not in sc2["secondary_asset_ids"]


@pytest.mark.skipif(
    not (media_executable("ffmpeg") and _has_playwright_chromium()),
    reason="Requires FFmpeg and Playwright Chromium",
)
def test_v9_real_render_5_documentary_templates_and_credits_kit(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STUDIO_EXPORTS_DIR", str(tmp_path / "exports"))

    assets_dir = tmp_path / "data" / "assets"
    assets_dir.mkdir(parents=True, exist_ok=True)
    palettes = [
        ("web_sydney01", "Sydney Opera House 1973", "Kenji Archive", "CC BY 4.0", True, (32, 92, 168)),
        ("web_tokyo02", "Tokyo Rush Hour Station", "Japan Open Photo", "CC0 1.0", False, (158, 78, 42)),
        ("web_office03", "Late Night Office Desk", "Sato Studio", "CC BY 4.0", True, (44, 118, 96)),
        ("web_brain04", "Prefrontal Cortex fMRI", "Neuro Open Lab", "CC BY 4.0", True, (86, 54, 152)),
        ("web_archive05", "Ancient Yamatai Mirror", "National Museum PD", "Public Domain", False, (140, 108, 46)),
    ]
    for aid, title, author, lic, attr_req, rgb in palettes:
        p = assets_dir / f"{aid}.png"
        p.write_bytes(_make_colorful_png(960, 560, rgb))
        save_asset_record(
            {
                "id": aid,
                "kind": "background",
                "name": title,
                "filename": p.name,
                "mime_type": "image/png",
                "path": str(p),
                "sha256": f"sha_{aid}",
                "size_bytes": p.stat().st_size,
                "credit": f"Photo: {author} / Wikimedia Commons · {lic}",
                "license": lic,
                "source_url": f"https://commons.wikimedia.org/wiki/File:{aid}.png",
                "license_url": "https://creativecommons.org/licenses/by/4.0/",
                "author": author,
                "attribution_required": attr_req,
                "tags": ["web_evidence", "wikimedia"],
            }
        )

    project = create_project(
        {
            "title": "v9 Documentary Showcase",
            "topic": "計画錯誤の科学と実例ドキュメント",
            "channel_name": "科学ドキュメント研究所",
            "renderer_mode": "v2_template",
        }
    )
    scenes = [
        {
            "scene_id": "s001",
            "duration_frames": 54,
            "template": "documentary_evidence_card",
            "background_id": "history_archive",
            "title_ja": "シドニー・オペラハウスの予算超過",
            "narration_ja": "当初4年・700万ドルの計画は、最終的に16年・1億200万ドルへ膨張しました。",
            "evidence_asset_id": "web_sydney01",
            "evidence_caption_ja": "シドニー・オペラハウス（1957-1973）",
            "evidence_credit": "Photo: Kenji Archive / Wikimedia Commons · CC BY 4.0",
            "character_presence": "stage_host",
            "template_data": {
                "stamp_label": "1957-1973 · SYDNEY",
                "headline": "工期4年のはずが「16年」に膨張",
                "bullets": ["当初予算: 700万ドル", "最終費用: 1億200万ドル（14倍）", "楽観バイアスの代表例"],
                "takeaway": "プロでも最善シナリオだけを信じてしまう",
            },
            "characters": [
                {
                    "id": "main",
                    "rig_id": "anime_chibi",
                    "x": 0.78,
                    "y": 0.66,
                    "scale": 0.95,
                    "motion": "point_board",
                    "facing": "left",
                    "avatar_config": {"outfit_style": "blazer", "hand_prop": "pointer"},
                }
            ],
            "transition": "cut",
        },
        {
            "scene_id": "s002",
            "duration_frames": 54,
            "template": "visual_example_split",
            "background_id": "office",
            "title_ja": "日本の職場でも毎日起きている",
            "narration_ja": "割り込みメールや急な修正を除外して見積もるため、締め切り直前に破綻します。",
            "evidence_asset_id": "web_office03",
            "evidence_caption_ja": "締め切り直前に集中する業務タスク",
            "evidence_credit": "Photo: Sato Studio / Wikimedia Commons · CC BY 4.0",
            "character_presence": "mini_pip",
            "keyword_highlights": ["計画錯誤", "割り込み業務", "バッファ"],
            "template_data": {
                "tag_label": "WORKPLACE CASE",
                "headline": "なぜ見積もりは毎回ズレるのか？",
                "subhead": "脳は過去の遅れを忘れ、「今回だけは順調に進む」と錯覚します。",
            },
            "characters": [
                {
                    "id": "main",
                    "rig_id": "anime_chibi",
                    "x": 0.78,
                    "y": 0.66,
                    "scale": 0.95,
                    "motion": "think_pose",
                }
            ],
            "transition": "smoothleft",
            "transition_ms": 300,
        },
        {
            "scene_id": "s003",
            "duration_frames": 54,
            "template": "multi_example_grid",
            "background_id": "city_crosswalk",
            "title_ja": "日常に潜む3つの具体例",
            "narration_ja": "大型建設、通勤電車の乗り継ぎ、深夜のデスクワークまで同じ構造が働きます。",
            "evidence_asset_id": "web_sydney01",
            "secondary_asset_ids": ["web_tokyo02", "web_office03"],
            "evidence_credit": "Photo: Kenji Archive / Wikimedia · CC BY 4.0",
            "character_presence": "visual_only",
            "template_data": {
                "headline": "あらゆる場面で起きる「時間の見積もりミス」",
                "examples": [
                    {"title": "実例 ① 大型プロジェクト", "caption": "前例を無視して最短工期で計画"},
                    {"title": "実例 ② 朝の通勤・移動", "caption": "信号待ちや混雑を計算に入れない"},
                    {"title": "実例 ③ 期末レポート・資料", "caption": "リサーチ時間を半分以下に見積もる"},
                ],
            },
            "transition": "fade",
            "transition_ms": 300,
        },
        {
            "scene_id": "s004",
            "duration_frames": 54,
            "template": "study_paper_cutout",
            "background_id": "university_lecture",
            "title_ja": "カーネマンらの卒業論文実験（1994）",
            "narration_ja": "学生に最悪ケースを予測させたところ、実際の完了日とほぼ一致したのです。",
            "evidence_asset_id": "web_brain04",
            "evidence_caption_ja": "前頭前野の予測バイアス計測",
            "evidence_credit": "Photo: Neuro Open Lab / Wikimedia · CC BY 4.0",
            "character_presence": "mini_pip",
            "template_data": {
                "source_label": "BUEHLER, GRIFFIN & ROSS (1994) · 心理学研究",
                "headline": "「順調なら33日」→ 実際は平均55.5日かかった",
                "quote": "過去の平均所要時間（ベースレート）を参照するだけで、計画の精度は劇的に改善する。",
            },
            "characters": [
                {
                    "id": "main",
                    "rig_id": "anime_chibi",
                    "x": 0.78,
                    "y": 0.66,
                    "scale": 0.95,
                    "motion": "nod",
                }
            ],
            "transition": "dissolve",
            "transition_ms": 300,
        },
        {
            "scene_id": "s005",
            "duration_frames": 54,
            "template": "photo_story_fullbleed",
            "background_id": "history_archive",
            "title_ja": "歴史が教える「1.5倍バッファ」の知恵",
            "narration_ja": "明日からは予想時間に1.5倍の余白を足して、心に余裕のある一日を作りましょう。",
            "evidence_asset_id": "web_archive05",
            "evidence_caption_ja": "歴史資料に見る長期計画の知恵",
            "evidence_credit": "Photo: National Museum PD (Public Domain)",
            "character_presence": "visual_only",
            "template_data": {
                "tag_label": "ACTIONABLE TAKEAWAY · 今日からの一歩",
                "headline": "予定時間 × 1.5倍 ＝ 現実のゴール時間",
            },
            "transition": "circleopen",
            "transition_ms": 300,
        },
    ]
    tone = _make_tone_wav(1700)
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
                "channel_name": "科学ドキュメント研究所",
                "scenes": synced_scenes,
            }
        },
    )

    job = create_job(project["id"], kind="render_video", total_steps=7)
    _execute_render_job(job["id"], {"quality": "standard_1080p", "renderer_mode": "v2_template"})
    done = get_job(job["id"])
    assert done is not None and done["status"] == "succeeded", done

    export_dir = Path(done["result"]["export_dir"])
    mp4_path = export_dir / "video.mp4"
    desc_path = export_dir / "description.ja.txt"
    credits_json_path = export_dir / "media_credits.json"
    assert mp4_path.is_file() and mp4_path.stat().st_size > 20000
    assert credits_json_path.is_file()

    desc_txt = desc_path.read_text(encoding="utf-8")
    assert "【参考資料・画像クレジット】" in desc_txt
    assert "Kenji Archive" in desc_txt
    assert "CC BY 4.0" in desc_txt

    ledger = json.loads(credits_json_path.read_text(encoding="utf-8"))
    assert len(ledger["credits"]) >= 5

    # Extract 5 showcase 1920x1080 PNG frames (center of each of the 5 equal scenes) into docs/v9-frames
    total_dur = float((done["result"]["probe"]["video"] or {}).get("duration_sec") or 9.0)
    frames_dir = ROOT / "docs" / "v9-frames"
    frames_dir.mkdir(parents=True, exist_ok=True)
    ffmpeg = media_executable("ffmpeg")
    assert ffmpeg
    targets = [
        (f"{total_dur * 0.10:.2f}", "v9_evidence_card.png"),
        (f"{total_dur * 0.30:.2f}", "v9_example_split.png"),
        (f"{total_dur * 0.50:.2f}", "v9_multi_grid.png"),
        (f"{total_dur * 0.70:.2f}", "v9_study_paper.png"),
        (f"{total_dur * 0.90:.2f}", "v9_fullbleed.png"),
    ]
    for ts, fname in targets:
        out_png = frames_dir / fname
        subprocess.run(
            [ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-ss", ts, "-i", str(mp4_path), "-frames:v", "1", str(out_png)],
            check=True,
            timeout=30,
        )
        assert out_png.is_file() and out_png.stat().st_size > 15000
