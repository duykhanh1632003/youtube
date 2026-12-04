import io
import json
from pathlib import Path
import struct
import subprocess
import wave

import pytest

from backend.db import create_project, save_asset_record
from backend.diagnostics import media_executable
from backend.services.render_service import _execute_render_job, create_job, get_job, render_thumbnail_png
from backend.services.tts_service import sync_scene_from_wav


def _make_tone_wav(duration_ms: int = 1000) -> bytes:
    buf = io.BytesIO()
    rate = 48000
    n = int(rate * duration_ms / 1000)
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(rate)
        frames = b"".join(struct.pack("<h", 3500 if (i // 100) % 2 == 0 else -3500) for i in range(n))
        wf.writeframes(frames)
    return buf.getvalue()


@pytest.mark.skipif(
    not (media_executable("ffmpeg") and media_executable("ffprobe")),
    reason="FFmpeg/ffprobe required for real render integration test",
)
def test_real_hybrid_render_with_audio_cache_and_thumbnail(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STUDIO_EXPORTS_DIR", str(tmp_path / "exports"))

    # Create a tiny real PNG background asset
    png_1x1 = (
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
        b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0"
        b"\x00\x00\x03\x01\x01\x00\xc9\xfe\x92\xef\x00\x00\x00\x00IEND\xaeB`\x82"
    )
    bg_path = tmp_path / "data" / "assets" / "ast_bg01.png"
    bg_path.parent.mkdir(parents=True, exist_ok=True)
    bg_path.write_bytes(png_1x1)
    save_asset_record(
        {
            "id": "ast_bg01",
            "kind": "background",
            "name": "TestBG",
            "filename": "bg.png",
            "mime_type": "image/png",
            "path": str(bg_path),
            "sha256": "abc123",
            "size_bytes": len(png_1x1),
            "credit": "Test",
            "license": "CC0",
        }
    )

    storyboard = {
        "schema_version": 1,
        "fps": 30,
        "aspect": "16:9",
        "channel_name": "テスト研究室",
        "burn_subtitles": True,
        "scenes": [
            {
                "scene_id": "s001",
                "duration_frames": 30,
                "title_ja": "1. テスト",
                "narration_ja": "これはテスト音声です。",
                "background_id": "office",
                "background_asset_id": "ast_bg01",
                "background_dim": 0.2,
                "visual_style": "hybrid",
                "telop_style": "tv_jp",
                "characters": [
                    {
                        "id": "main",
                        "rig_id": "stickman_v1",
                        "x": 0.3,
                        "y": 0.65,
                        "scale": 1.0,
                        "motion": "talk",
                        "accessory": "hair",
                        "travel": 0,
                        "emotion": "happy",
                    }
                ],
                "props": [],
                "events": [],
                "camera": {"preset": "static", "strength": 0},
                "text": [],
                "pause_after_ms": 0,
            }
        ],
    }

    proj = create_project({"title": "RenderTest", "topic": "Test", "storyboard": storyboard})
    # Attach real WAV audio to scene s001
    synced_scene = sync_scene_from_wav(
        project_id=proj["id"],
        scene=storyboard["scenes"][0],
        wav_bytes=_make_tone_wav(1000),
        fps=30,
    )
    storyboard["scenes"][0] = synced_scene
    from backend.db import update_project
    proj = update_project(proj["id"], {"storyboard": storyboard})

    # Run job 1 (cold render)
    job1 = create_job(proj["id"], kind="render_video")
    _execute_render_job(job1["id"], {"aspect": "16:9"})
    done1 = get_job(job1["id"])
    assert done1["status"] == "succeeded", done1.get("error")
    assert done1["result"]["cache_hits"] == 0

    export_dir = Path(done1["result"]["export_dir"])
    mp4 = export_dir / "video.mp4"
    assert mp4.is_file()
    assert (export_dir / "subtitles.ja.srt").is_file()
    assert (export_dir / "credits.txt").is_file()
    assert (export_dir / "thumbnail.png").is_file()

    # Verify video + audio streams via ffprobe
    ffprobe = media_executable("ffprobe")
    probe = json.loads(
        subprocess.check_output(
            [ffprobe, "-v", "error", "-show_streams", "-of", "json", str(mp4)],
            encoding="utf-8",
        )
    )
    types = {s["codec_type"] for s in probe["streams"]}
    assert types == {"video", "audio"}

    # Run job 2 (should hit scene cache!)
    job2 = create_job(proj["id"], kind="render_video")
    _execute_render_job(job2["id"], {"aspect": "16:9"})
    done2 = get_job(job2["id"])
    assert done2["status"] == "succeeded"
    assert done2["result"]["cache_hits"] == 1

    # Also test standalone thumbnail render
    thumb_out = tmp_path / "thumb_check.png"
    render_thumbnail_png(proj, {"top_line": "テスト", "main_line": "本番確認", "sub_line": "OK"}, thumb_out)
    assert thumb_out.is_file() and thumb_out.stat().st_size > 1000
