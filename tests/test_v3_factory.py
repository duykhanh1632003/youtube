import base64
import io
import json
from pathlib import Path
import struct
import subprocess
import wave

from fastapi.testclient import TestClient
import httpx
import pytest

from backend.config import AppSettings, SettingsPatch, save_settings
from backend.db import create_project, get_project, update_project
from backend.diagnostics import media_executable
from backend.main import app
from backend.providers.video_gen import (
    VideoGenError,
    attach_video_to_scene,
    generate_kenburns_video_asset,
    generate_veo_video_asset,
    import_pexels_video_asset,
    search_pexels_videos,
)
from backend.scene_schema import Demo
from backend.services.render_service import _execute_render_job, create_job, get_job
from backend.services.rewrite_service import compute_originality_report
from backend.services.transcript_service import parse_vtt_or_srt
from backend.services.tts_service import clean_recorded_audio_to_pcm_wav, sync_scene_from_wav, synthesize_tts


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


def test_parse_vtt_and_srt_deduplicates_rolling_captions():
    vtt = """WEBVTT
Kind: captions
Language: ja

00:00:00.500 --> 00:00:02.000
<c>おはようございます</c>

00:00:02.000 --> 00:00:04.200
おはようございます 今日は脳科学の話をします

00:00:04.200 --> 00:00:04.800
今日は脳科学の話をします

00:00:05.000 --> 00:00:08.500
実は朝の習慣で集中力が決まります
"""
    segs = parse_vtt_or_srt(vtt)
    assert len(segs) == 2
    assert segs[0]["text"] == "おはようございます 今日は脳科学の話をします"
    assert segs[0]["start_sec"] == 0.5
    assert segs[0]["end_sec"] == 4.2
    assert segs[1]["text"] == "実は朝の習慣で集中力が決まります"


def test_originality_guard_detects_copy_and_passes_original():
    src = (
        "朝の最初の30分でスマホを見てしまうと、脳のドーパミン回路が過剰に刺激されて、"
        "その日一日の集中力が大きく低下することが研究でわかっています。"
    )
    copied_scenes = [
        {
            "scene_id": "s001",
            "narration_ja": "朝の最初の30分でスマホを見てしまうと、脳のドーパミン回路が過剰に刺激されて、集中力が低下します。",
        }
    ]
    bad = compute_originality_report(src, copied_scenes)
    assert bad["high_risk_count"] == 1
    assert bad["passed"] is False
    assert bad["scenes"][0]["risk"] == "high_risk"

    original_scenes = [
        {
            "scene_id": "s001",
            "narration_ja": "起床直後に画面を眺め続けると、頭がぼんやりして作業に入りづらくなる経験はありませんか。",
        },
        {
            "scene_id": "s002",
            "narration_ja": "代わりにコップ一杯の水を飲み、カーテンを開けて太陽の光を浴びるだけで思考がクリアになります。",
        },
    ]
    good = compute_originality_report(src, original_scenes)
    assert good["high_risk_count"] == 0
    assert good["originality_score"] >= 82
    assert good["passed"] is True


def test_competitor_rewrite_to_project_mocked_and_api(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STUDIO_EXPORTS_DIR", str(tmp_path / "exports"))
    save_settings(SettingsPatch(ai_mode="GEMINI", gemini_api_key="AIzaDummyTestKey123456"))

    # Avoid real network calls during test_competitor_rewrite
    fake_intel = {
        "video_id": "dQw4w9WgXcQ",
        "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        "title": "朝スマホが危険な理由",
        "channel_title": "テスト科学",
        "description": "テスト概要",
        "tags": ["集中力"],
        "views": 120000,
        "likes": 5000,
        "comments_count": 100,
        "duration_sec": 240,
        "thumbnail_url": "",
        "top_comments": ["具体的な対策も知りたいです！"],
        "transcript": "",
    }
    monkeypatch.setattr("backend.services.transcript_service.fetch_video_intel", lambda vid, client=None: dict(fake_intel))

    deconstruct_json = json.dumps(
        {
            "summary_vi": "Video cảnh báo thói quen buổi sáng.",
            "hook_pattern": "Đặt câu hỏi trực diện",
            "beats": [
                {
                    "beat_id": "b1",
                    "time_range": "0:00-0:20",
                    "role": "hook",
                    "original_ja": "朝起きてすぐスマホを見ていませんか？",
                    "summary_vi": "Hỏi người xem có xem điện thoại ngay khi dậy không.",
                    "retention_technique": "Đánh trúng thói quen 90% người xem",
                    "weakness_or_gap": "Chưa chỉ mẹo thay thế thực tế tại công sở Nhật",
                }
            ],
        },
        ensure_ascii=False,
    )
    rewrite_json = json.dumps(
        {
            "title_ja": "目覚めが変わる！朝の5分リセット術",
            "topic_vi": "Phương pháp 5 phút khởi động buổi sáng hiệu quả cho dân văn phòng Nhật",
            "angle_summary_vi": "Chuyển thành hội thoại 2 người giải đáp lỗ hổng về thói quen thay thế cụ thể.",
            "differentiation_points": ["Hội thoại 掛け合い 2 nhân vật", "Bổ sung quy trình 5 phút thay thế"],
            "scenes": [
                {
                    "scene_id": "s001",
                    "beat_ref": "b1",
                    "title_ja": "1. 朝の違和感",
                    "narration_ja": "ケンジさん、午前中になんだか頭が重い日ってありませんか？ 実は起床後5分の過ごし方が鍵なんです。",
                    "narration_vi": "Anh Kenji ơi, có ngày nào buổi sáng thấy đầu nặng trịch không?",
                    "dialogue": [
                        {
                            "id": "d001",
                            "speaker_id": "assistant",
                            "text_ja": "ケンジさん、午前中になんだか頭が重い日ってありませんか？",
                            "emotion": "thinking",
                            "pause_ms": 300,
                        },
                        {
                            "id": "d002",
                            "speaker_id": "main",
                            "text_ja": "実は起床後5分の過ごし方が鍵なんです。",
                            "emotion": "serious",
                            "pause_ms": 300,
                        },
                    ],
                    "visual_note": "Morning sunlit Tokyo apartment window",
                    "image_prompt": "Sunlight streaming into a cozy Tokyo apartment morning, flat anime background",
                    "video_prompt": "Slow dolly in through sunlit sheer curtains in a calm Tokyo room morning light",
                    "recommended_visual_source": "ai_video",
                    "recommended_template": "hook_impact",
                    "voice_style_prompt": "興味を引く明るい口調",
                }
            ],
        },
        ensure_ascii=False,
    )

    call_idx = {"n": 0}

    def fake_call_generate(self, prompt, temperature=0.35, images=None):
        call_idx["n"] += 1
        return (deconstruct_json if call_idx["n"] == 1 else rewrite_json), 120, 90

    monkeypatch.setattr("backend.providers.gemini.GeminiProvider._call_generate", fake_call_generate)

    client = TestClient(app)
    res_ex = client.post(
        "/api/research/extract-script",
        json={
            "video": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "transcript_override": "00:00:00.000 --> 00:00:04.000\n朝起きてすぐスマホを見ていませんか？\n",
            "allow_audio_fallback": False,
        },
    )
    assert res_ex.status_code == 200
    extracted = res_ex.json()
    assert extracted["transcript_source"] == "manual_override"
    assert len(extracted["deconstruction"]["beats"]) == 1

    res_rw = client.post(
        "/api/research/rewrite-original",
        json={
            "source_title": extracted["video"]["title"],
            "source_url": extracted["video"]["url"],
            "source_transcript": extracted["transcript_text"],
            "source_beats": extracted["deconstruction"]["beats"],
            "top_comments": extracted["video"]["top_comments"],
            "strategy": "dialogue_duo",
            "target_seconds": 180,
        },
    )
    assert res_rw.status_code == 200
    rw = res_rw.json()
    assert rw["originality"]["passed"] is True
    assert rw["originality"]["originality_score"] >= 82

    res_proj = client.post(
        "/api/research/rewrite-to-project",
        json={
            "rewrite": rw["rewrite"],
            "originality": rw["originality"],
            "source_title": rw["source_title"],
            "source_url": rw["source_url"],
            "strategy": rw["strategy"],
        },
    )
    assert res_proj.status_code == 200
    proj = res_proj.json()
    assert proj["renderer_mode"] == "v2_template"
    assert len(proj["speakers"]) == 2
    assert proj["storyboard"]["scenes"][0]["video_prompt"].startswith("Slow dolly")
    assert proj["storyboard"]["scenes"][0]["visual_source"] == "ai_video"


def test_kenburns_pro_real_ffmpeg_and_smart_clip_fit_render(tmp_path, monkeypatch):
    ffmpeg = media_executable("ffmpeg")
    ffprobe = media_executable("ffprobe")
    if not ffmpeg or not ffprobe:
        pytest.skip("FFmpeg/ffprobe required")

    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STUDIO_EXPORTS_DIR", str(tmp_path / "exports"))

    sample_png = tmp_path / "bg.png"
    subprocess.run(
        [
            ffmpeg, "-hide_banner", "-loglevel", "error", "-y",
            "-f", "lavfi", "-i", "color=c=#1E3A5F:s=640x360",
            "-frames:v", "1", str(sample_png),
        ],
        check=True,
        timeout=20,
    )

    kb1 = generate_kenburns_video_asset(
        image_path=sample_png,
        duration_sec=2.0,
        fps=30,
        aspect="16:9",
        camera_motion="zoom_in",
        name="Test KB",
    )
    assert Path(kb1["asset"]["path"]).is_file()
    assert kb1["cached"] is False
    kb2 = generate_kenburns_video_asset(
        image_path=sample_png,
        duration_sec=2.0,
        fps=30,
        aspect="16:9",
        camera_motion="zoom_in",
        name="Test KB",
    )
    assert kb2["cached"] is True

    proj = create_project({"title": "v3 SmartFit Test", "topic": "Smart clip fit", "renderer_mode": "v2_template"})
    sb = Demo.model_validate(
        {
            "schema_version": 1,
            "fps": 30,
            "aspect": "16:9",
            "renderer_mode": "v2_template",
            "channel_name": "テスト",
            "auto_sfx": True,
            "show_progress_bar": True,
            "scenes": [
                {
                    "scene_id": "s001",
                    "duration_frames": 90,
                    "title_ja": "1. Slow Fit",
                    "narration_ja": "短い動画クリップを滑らかに伸ばします。",
                    "template": "broll_cinematic",
                    "video_fit_mode": "slow_fit",
                    "sfx_preset": "pop",
                    "template_data": {"headline": "スロー調整", "subhead": "Slow fit"},
                },
                {
                    "scene_id": "s002",
                    "duration_frames": 120,
                    "title_ja": "2. PingPong",
                    "narration_ja": "長めのシーンも自然に往復再生します。",
                    "template": "broll_cinematic",
                    "transition": "fade",
                    "transition_ms": 250,
                    "video_fit_mode": "pingpong",
                    "sfx_preset": "chime",
                    "template_data": {"headline": "ピンポン再生", "subhead": "Ping-pong"},
                },
            ],
        }
    ).model_dump()

    wav = _make_tone_wav(2500)
    sb["scenes"][0] = sync_scene_from_wav(project_id=proj["id"], scene=sb["scenes"][0], wav_bytes=wav, fps=30)
    sb["scenes"][1] = sync_scene_from_wav(project_id=proj["id"], scene=sb["scenes"][1], wav_bytes=wav, fps=30)
    update_project(proj["id"], {"storyboard": sb})
    attach_video_to_scene(proj["id"], "s001", kb1["asset"]["id"], visual_source="ai_image_motion")
    attach_video_to_scene(proj["id"], "s002", kb1["asset"]["id"], visual_source="ai_image_motion")

    saved_proj = get_project(proj["id"])
    assert saved_proj is not None
    assert saved_proj["storyboard"]["scenes"][0]["video_takes"] == [kb1["asset"]["id"]]

    job = create_job(proj["id"], kind="render_video", total_steps=4, message="test v3 render")
    _execute_render_job(job["id"], {"aspect": "16:9", "renderer_mode": "v2_template"})
    done = get_job(job["id"])
    assert done is not None
    assert done["status"] == "succeeded", done.get("error")
    export_dir = Path(done["result"]["export_dir"])
    assert (export_dir / "video.mp4").is_file()
    assert (export_dir / "voice_master.wav").is_file()


def test_veo_provider_and_pexels_mocked(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    save_settings(SettingsPatch(ai_mode="GEMINI", gemini_api_key="AIzaTestKey", pexels_api_key="pexels-secret"))

    poll_state = {"calls": 0}
    fake_mp4 = b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom"

    def veo_handler(req: httpx.Request) -> httpx.Response:
        if req.method == "POST" and "predictLongRunning" in str(req.url):
            return httpx.Response(200, json={"name": "operations/veo-op-123", "done": False})
        if req.method == "GET" and "operations/veo-op-123" in str(req.url):
            poll_state["calls"] += 1
            if poll_state["calls"] == 1:
                return httpx.Response(200, json={"name": "operations/veo-op-123", "done": False})
            return httpx.Response(
                200,
                json={
                    "name": "operations/veo-op-123",
                    "done": True,
                    "response": {
                        "generateVideoResponse": {
                            "generatedSamples": [
                                {"video": {"bytesBase64Encoded": base64.b64encode(fake_mp4).decode("ascii")}}
                            ]
                        }
                    },
                },
            )
        return httpx.Response(404)

    veo_client = httpx.Client(transport=httpx.MockTransport(veo_handler))
    v1 = generate_veo_video_asset(
        prompt="Calm Japanese library study desk",
        aspect="16:9",
        duration_sec=5,
        client=veo_client,
        poll_interval=0.0,
    )
    assert Path(v1["asset"]["path"]).read_bytes() == fake_mp4
    assert v1["cached"] is False
    v2 = generate_veo_video_asset(
        prompt="Calm Japanese library study desk",
        aspect="16:9",
        duration_sec=5,
        client=veo_client,
        poll_interval=0.0,
    )
    assert v2["cached"] is True

    # Pexels search + import + SSRF guard
    def pexels_handler(req: httpx.Request) -> httpx.Response:
        if "api.pexels.com/videos/search" in str(req.url):
            return httpx.Response(
                200,
                json={
                    "videos": [
                        {
                            "id": 991,
                            "duration": 7,
                            "image": "https://images.pexels.com/videos/991/thumb.jpg",
                            "url": "https://www.pexels.com/video/991/",
                            "user": {"name": "Ken Studio"},
                            "video_files": [
                                {"file_type": "video/mp4", "width": 1280, "height": 720, "link": "https://videos.pexels.com/video-files/991/hd.mp4"}
                            ],
                        }
                    ]
                },
            )
        if "videos.pexels.com" in str(req.url):
            return httpx.Response(200, content=fake_mp4)
        return httpx.Response(404)

    p_client = httpx.Client(transport=httpx.MockTransport(pexels_handler))
    items = search_pexels_videos("tokyo office", client=p_client)
    assert len(items) == 1 and items[0]["pexels_id"] == 991
    imported = import_pexels_video_asset(items[0]["download_url"], title="Office B-roll", author="Ken Studio", pexels_id=991, client=p_client)
    assert Path(imported["path"]).read_bytes() == fake_mp4

    with pytest.raises(VideoGenError):
        import_pexels_video_asset("http://127.0.0.1:8765/secret.mp4", client=p_client)


def test_mic_audio_denoise_and_gemini_tts_style_prompt(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    save_settings(SettingsPatch(ai_mode="GEMINI", gemini_api_key="AIzaTestKey"))

    # 1. Test Mic Denoise / Norm pipeline via real FFmpeg on WAV bytes
    raw_wav = _make_tone_wav(800)
    clean_wav, dur_ms = clean_recorded_audio_to_pcm_wav(raw_wav, ".wav", denoise=True)
    assert dur_ms >= 600
    with wave.open(io.BytesIO(clean_wav), "rb") as wf:
        assert wf.getframerate() == 48000
        assert wf.getnchannels() == 1

    # 2. Test Gemini TTS receives acting style_prompt and cache separates distinct styles
    captured_prompts: list[str] = []
    pcm_samples = b"\x10\x00" * 2400  # 0.1s at 24kHz

    def tts_handler(req: httpx.Request) -> httpx.Response:
        body = json.loads(req.content.decode("utf-8"))
        captured_prompts.append(body["contents"][0]["parts"][0]["text"])
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {"inlineData": {"mimeType": "audio/L16;rate=24000", "data": base64.b64encode(pcm_samples).decode("ascii")}}
                            ]
                        }
                    }
                ]
            },
        )

    tts_client = httpx.Client(transport=httpx.MockTransport(tts_handler))
    synthesize_tts(engine="gemini_tts", voice_name="Kore", text_ja="おはようございます", style_prompt="明るく元気な口調", client=tts_client)
    synthesize_tts(engine="gemini_tts", voice_name="Kore", text_ja="おはようございます", style_prompt="ささやくような落ち着いた口調", client=tts_client)
    assert len(captured_prompts) == 2
    assert "明るく元気な口調" in captured_prompts[0]
    assert "ささやくような落ち着いた口調" in captured_prompts[1]
