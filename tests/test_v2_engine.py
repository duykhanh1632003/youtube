import base64
import io
import json
from pathlib import Path
import struct
import subprocess
import wave

import httpx
import pytest

from backend.config import AppSettings
from backend.db import create_project, update_project
from backend.diagnostics import media_executable
from backend.providers.gemini_image import generate_image_asset
from backend.scene_schema import Demo
from backend.services.render_service import _execute_render_job, create_job, get_job, render_thumbnail_png
from backend.services.sfx_pack import ensure_sfx_preset
from backend.services.tts_service import sync_scene_from_wav, synthesize_tts


def _make_tone_wav(duration_ms: int = 1200) -> bytes:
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


def test_sfx_presets_synthesized(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path))
    for preset in ("pop", "whoosh", "chime", "impact", "buzzer", "sparkle"):
        path = ensure_sfx_preset(preset)
        assert path is not None and path.is_file()
        with wave.open(str(path), "rb") as wf:
            assert wf.getframerate() == 48000
            assert wf.getnframes() > 1000


def test_gemini_image_and_tts_mocked(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path))
    png_1x1 = (
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
        b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0"
        b"\x00\x00\x03\x01\x01\x00\xc9\xfe\x92\xef\x00\x00\x00\x00IEND\xaeB`\x82"
    )
    img_client = httpx.Client(
        transport=httpx.MockTransport(
            lambda r: httpx.Response(
                200,
                json={
                    "candidates": [
                        {"content": {"parts": [{"inlineData": {"mimeType": "image/png", "data": base64.b64encode(png_1x1).decode("ascii")}}]}}
                    ]
                },
            )
        )
    )
    cfg = AppSettings(ai_mode="GEMINI", gemini_api_key="test-key")
    res = generate_image_asset(prompt="Japanese office night", style_bible="Flat anime", settings=cfg, client=img_client)
    assert res["cached"] is False
    assert res["asset"]["kind"] == "background"

    # Second call hits cache
    res2 = generate_image_asset(prompt="Japanese office night", style_bible="Flat anime", settings=cfg, client=img_client)
    assert res2["cached"] is True

    # Gemini TTS mocked PCM -> WAV
    pcm = b"\x00\x02" * 2400
    tts_client = httpx.Client(
        transport=httpx.MockTransport(
            lambda r: httpx.Response(
                200,
                json={
                    "candidates": [
                        {"content": {"parts": [{"inlineData": {"mimeType": "audio/L16;rate=24000", "data": base64.b64encode(pcm).decode("ascii")}}]}}
                    ]
                },
            )
        )
    )
    monkeypatch.setattr("backend.services.tts_service.load_settings", lambda: cfg)
    wav_bytes, dur = synthesize_tts(engine="gemini_tts", voice_name="Kore", text_ja="テストです。", client=tts_client)
    assert wav_bytes.startswith(b"RIFF")
    assert dur > 0


@pytest.mark.skipif(
    not (media_executable("ffmpeg") and media_executable("ffprobe")),
    reason="FFmpeg/ffprobe required for real v2 render integration test",
)
def test_real_v2_template_render_with_xfade_and_thumbnail(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STUDIO_EXPORTS_DIR", str(tmp_path / "exports"))

    storyboard = Demo.model_validate(
        {
            "schema_version": 1,
            "fps": 30,
            "aspect": "16:9",
            "renderer_mode": "v2_template",
            "channel_name": "ココロの研究室",
            "auto_sfx": True,
            "show_progress_bar": True,
            "scenes": [
                {
                    "scene_id": "s001",
                    "duration_frames": 36,
                    "title_ja": "1. 導入",
                    "narration_ja": "日曜の夜、仕事が頭から離れませんか。",
                    "template": "hook_impact",
                    "transition": "cut",
                    "fx": ["shuchusen", "vignette"],
                    "reaction_badge": "question",
                    "sfx_preset": "impact",
                    "template_data": {"headline": "日曜23時に眠れない理由", "subhead": "脳の未完了警告"},
                    "characters": [{"id": "main", "rig_id": "stickman_v1", "x": 0.3, "y": 0.65, "scale": 1.0, "motion": "talk", "accessory": "hair", "travel": 0}],
                    "pause_after_ms": 0,
                },
                {
                    "scene_id": "s002",
                    "duration_frames": 36,
                    "title_ja": "2. NGとOK",
                    "narration_ja": "頭で考えるのをやめて、紙に書き出しましょう。",
                    "template": "comparison_ng_ok",
                    "transition": "fade",
                    "transition_ms": 300,
                    "fx": ["sparkle"],
                    "reaction_badge": "bulb",
                    "sfx_preset": "chime",
                    "template_data": {
                        "ng_title": "NG",
                        "ng_items": ["布団で悩み続ける"],
                        "ok_title": "OK",
                        "ok_items": ["紙に3行書く"],
                    },
                    "characters": [],
                    "pause_after_ms": 0,
                },
            ],
        }
    ).model_dump()

    proj = create_project({"title": "V2RenderTest", "topic": "Test v2", "renderer_mode": "v2_template", "storyboard": storyboard})
    wav = _make_tone_wav(1200)
    storyboard["scenes"][0] = sync_scene_from_wav(project_id=proj["id"], scene=storyboard["scenes"][0], wav_bytes=wav, fps=30)
    storyboard["scenes"][1] = sync_scene_from_wav(project_id=proj["id"], scene=storyboard["scenes"][1], wav_bytes=wav, fps=30)
    proj = update_project(proj["id"], {"storyboard": storyboard})

    job = create_job(proj["id"], kind="render_video")
    _execute_render_job(job["id"], {"aspect": "16:9", "renderer_mode": "v2_template"})
    done = get_job(job["id"])
    assert done["status"] == "succeeded", done.get("error")
    assert done["result"]["renderer_mode"] == "v2_template"

    export_dir = Path(done["result"]["export_dir"])
    mp4 = export_dir / "video.mp4"
    assert mp4.is_file()
    assert (export_dir / "thumbnail.png").is_file()
    assert (export_dir / "subtitles.ja.srt").is_file()

    ffprobe = media_executable("ffprobe")
    probe = json.loads(subprocess.check_output([ffprobe, "-v", "error", "-show_streams", "-of", "json", str(mp4)], encoding="utf-8"))
    assert {s["codec_type"] for s in probe["streams"]} == {"video", "audio"}

    # Test 9:16 Shorts Thumbnail v2
    thumb2 = tmp_path / "thumb_v2.png"
    render_thumbnail_png(proj, {"preset": "split_vs", "top_line": "徹底比較", "main_line": "NG vs OK", "sub_line": "今夜から変わる"}, thumb2)
    assert thumb2.is_file() and thumb2.stat().st_size > 2000
