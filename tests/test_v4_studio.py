import io
import json
from pathlib import Path
import struct
import subprocess
import wave
import zipfile

from fastapi.testclient import TestClient
import httpx
import pytest

from backend.config import ROOT, SettingsPatch, save_settings
from backend.db import create_project, update_project
from backend.diagnostics import media_executable
from backend.main import app
from backend.providers.video_gen import (
    VideoGenError,
    generate_comfyui_video_asset,
    generate_fal_video_asset,
    test_comfyui_connection as check_comfyui_connection,
)
from backend.scene_schema import Demo
from backend.services.render_service import _execute_render_job, create_job, get_job
from backend.services.tts_service import sync_scene_from_wav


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


def test_custom_characters_crud_and_all_rig_schemas(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STUDIO_EXPORTS_DIR", str(tmp_path / "exports"))
    client = TestClient(app)

    # Seeded default non-stickman characters exist immediately
    r_list = client.get("/api/characters")
    assert r_list.status_code == 200
    chars = r_list.json()["characters"]
    assert len(chars) >= 4
    archetypes = {c["archetype"] for c in chars}
    assert {"anime_chibi", "mascot_cat", "business_flat", "cyber_bot"}.issubset(archetypes)

    # Create & delete custom character
    r_add = client.post(
        "/api/characters",
        json={
            "name": "ハルカ (Custom Chibi)",
            "archetype": "anime_chibi",
            "config": {"hair_style": "ponytail", "outfit_color": "#10B981", "accessory": "glasses"},
        },
    )
    assert r_add.status_code == 200
    cid = r_add.json()["id"]

    # Validate Demo with all 7 rig types + all 6 Three.js 3D templates
    demo = Demo.model_validate(
        {
            "schema_version": 1,
            "fps": 30,
            "renderer_mode": "v2_template",
            "scenes": [
                {
                    "scene_id": "s001",
                    "duration_frames": 90,
                    "narration_ja": "3D棒グラフとアニメキャラクター。",
                    "template": "three_bar_chart",
                    "kinetic_telop": True,
                    "keyword_highlights": ["3D棒グラフ"],
                    "characters": [
                        {"id": "c1", "rig_id": "anime_chibi", "x": 0.8, "y": 0.7, "scale": 1.0, "travel": 0},
                        {"id": "c2", "rig_id": "custom_avatar", "custom_character_id": cid, "x": 0.2, "y": 0.7, "scale": 1.0, "travel": 0},
                    ],
                },
                {
                    "scene_id": "s002",
                    "duration_frames": 90,
                    "narration_ja": "脳ネットワークとマスコット猫。",
                    "template": "three_brain_network",
                    "characters": [{"id": "m1", "rig_id": "mascot_cat", "x": 0.8, "y": 0.7, "scale": 1.0, "travel": 0}],
                },
                {
                    "scene_id": "s003",
                    "duration_frames": 90,
                    "narration_ja": "ビジネスとサイバーボット。",
                    "template": "three_data_globe",
                    "characters": [
                        {"id": "b1", "rig_id": "business_flat", "x": 0.25, "y": 0.7, "scale": 1.0, "travel": 0},
                        {"id": "r1", "rig_id": "cyber_bot", "x": 0.75, "y": 0.7, "scale": 1.0, "travel": 0},
                    ],
                },
                {
                    "scene_id": "s004",
                    "duration_frames": 90,
                    "narration_ja": "カード、ステージ、GLB展示。",
                    "template": "three_floating_cards",
                },
                {
                    "scene_id": "s005",
                    "duration_frames": 90,
                    "narration_ja": "キネティックステージ。",
                    "template": "three_kinetic_stage",
                },
                {
                    "scene_id": "s006",
                    "duration_frames": 90,
                    "narration_ja": "GLBショーケース。",
                    "template": "three_glb_showcase",
                },
            ],
        }
    )
    assert len(demo.scenes) == 6

    r_del = client.delete(f"/api/characters/{cid}")
    assert r_del.status_code == 200
    assert r_del.json()["deleted"] is True


def test_real_threejs_3d_and_custom_character_render(tmp_path, monkeypatch):
    ffmpeg = media_executable("ffmpeg")
    ffprobe = media_executable("ffprobe")
    if not ffmpeg or not ffprobe:
        pytest.skip("FFmpeg/ffprobe required")

    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STUDIO_EXPORTS_DIR", str(tmp_path / "exports"))

    proj = create_project({"title": "v4 ThreeJS 3D Test", "topic": "3D + Multi Avatar", "renderer_mode": "v2_template"})
    sb = Demo.model_validate(
        {
            "schema_version": 1,
            "fps": 30,
            "aspect": "16:9",
            "renderer_mode": "v2_template",
            "channel_name": "ココロと脳の研究室",
            "auto_sfx": True,
            "show_progress_bar": True,
            "scenes": [
                {
                    "scene_id": "s001",
                    "duration_frames": 45,
                    "title_ja": "1. 集中力のデータ",
                    "narration_ja": "朝の5分で集中力が78%アップします！",
                    "template": "three_bar_chart",
                    "sfx_preset": "impact",
                    "kinetic_telop": True,
                    "keyword_highlights": ["78%", "集中力"],
                    "template_data": {"headline": "朝の習慣で78%改善", "subhead": "3Dグラフで見る集中力の変化"},
                    "chart_data": {
                        "title": "集中力スコア",
                        "bars": [
                            {"label": "スマホ", "value": 28, "highlight": False},
                            {"label": "コーヒー", "value": 54, "highlight": False},
                            {"label": "朝日+水", "value": 78, "highlight": True},
                        ],
                    },
                    "characters": [
                        {
                            "id": "main",
                            "rig_id": "custom_avatar",
                            "custom_character_id": "char_chibi_mika",
                            "x": 0.8,
                            "y": 0.7,
                            "scale": 1.0,
                            "emotion": "happy",
                            "travel": 0,
                        }
                    ],
                },
                {
                    "scene_id": "s002",
                    "duration_frames": 45,
                    "title_ja": "2. 脳のネットワーク",
                    "narration_ja": "ネコ先生が脳神経のつながりを3Dで解説します。",
                    "template": "three_brain_network",
                    "transition": "fade",
                    "transition_ms": 200,
                    "sfx_preset": "sparkle",
                    "kinetic_telop": True,
                    "keyword_highlights": ["脳神経", "3D"],
                    "template_data": {"headline": "前頭葉の活性化", "bullets": ["視覚刺激を抑える", "深呼吸でリセット"]},
                    "characters": [
                        {
                            "id": "main",
                            "rig_id": "custom_avatar",
                            "custom_character_id": "char_neko_sensei",
                            "x": 0.8,
                            "y": 0.7,
                            "scale": 1.0,
                            "emotion": "thinking",
                            "travel": 0,
                        }
                    ],
                },
            ],
        }
    ).model_dump()

    wav = _make_tone_wav(1500)
    sb["scenes"][0] = sync_scene_from_wav(project_id=proj["id"], scene=sb["scenes"][0], wav_bytes=wav, fps=30)
    sb["scenes"][1] = sync_scene_from_wav(project_id=proj["id"], scene=sb["scenes"][1], wav_bytes=wav, fps=30)
    update_project(proj["id"], {"storyboard": sb})

    job = create_job(proj["id"], kind="render_video", total_steps=4, message="test v4 3d render")
    _execute_render_job(job["id"], {"aspect": "16:9", "renderer_mode": "v2_template"})
    done = get_job(job["id"])
    assert done is not None
    assert done["status"] == "succeeded", done.get("error")
    assert done["result"]["probe"]["video"]["width"] == 1920
    assert done["result"]["probe"]["video"]["height"] == 1080
    mp4 = Path(done["result"]["export_dir"]) / "video.mp4"
    assert mp4.is_file() and mp4.stat().st_size > 10000

    # Extract proof PNG frames for visual audit
    frames_dir = ROOT / "docs" / "v4-frames"
    frames_dir.mkdir(parents=True, exist_ok=True)
    for sec, fname in [("0.8", "v4_3d_bar.png"), ("2.2", "v4_3d_brain.png")]:
        subprocess.run(
            [ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-ss", sec, "-i", str(mp4), "-frames:v", "1", str(frames_dir / fname)],
            check=True,
            timeout=20,
        )
        assert (frames_dir / fname).is_file()


def test_comfyui_bridge_and_fal_adapter_mocked(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    save_settings(
        SettingsPatch(
            comfyui_url="http://127.0.0.1:8188",
            fal_api_key="fal-secret-key",
        )
    )
    fake_mp4 = b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom"
    ref_img = tmp_path / "portrait.png"
    ref_img.write_bytes(b"\x89PNG\r\n\x1a\n" + b"\x00" * 32)
    ref_wav = tmp_path / "voice.wav"
    ref_wav.write_bytes(_make_tone_wav(400))

    # 1. Mock ComfyUI
    comfy_calls = {"hist": 0}

    def comfy_handler(req: httpx.Request) -> httpx.Response:
        path = req.url.path
        if path == "/system_stats":
            return httpx.Response(200, json={"devices": [{"name": "NVIDIA RTX 4090"}]})
        if path == "/upload/image":
            return httpx.Response(200, json={"name": "uploaded_portrait.png"})
        if path == "/prompt":
            return httpx.Response(200, json={"prompt_id": "comfy-prompt-1"})
        if path == "/history/comfy-prompt-1":
            comfy_calls["hist"] += 1
            if comfy_calls["hist"] == 1:
                return httpx.Response(200, json={})
            return httpx.Response(
                200,
                json={"comfy-prompt-1": {"outputs": {"4": {"videos": [{"filename": "wan_out.mp4", "subfolder": "", "type": "output"}]}}}},
            )
        if path == "/view":
            return httpx.Response(200, content=fake_mp4)
        return httpx.Response(404)

    comfy_client = httpx.Client(transport=httpx.MockTransport(comfy_handler))
    chk = check_comfyui_connection(client=comfy_client)
    assert chk["ok"] is True
    c1 = generate_comfyui_video_asset(
        prompt="Tokyo sunrise anime street",
        reference_image_path=ref_img,
        client=comfy_client,
        poll_interval=0.0,
    )
    assert c1["cached"] is False
    assert Path(c1["asset"]["path"]).read_bytes() == fake_mp4
    c2 = generate_comfyui_video_asset(
        prompt="Tokyo sunrise anime street",
        reference_image_path=ref_img,
        client=comfy_client,
        poll_interval=0.0,
    )
    assert c2["cached"] is True

    # 2. Mock fal.ai Video + MuseTalk LipSync + SSRF Protection
    seen_payloads: list[dict] = []

    def fal_handler(req: httpx.Request) -> httpx.Response:
        url = str(req.url)
        if req.method == "POST" and "queue.fal.run/" in url:
            seen_payloads.append(json.loads(req.content.decode("utf-8")))
            return httpx.Response(
                200,
                json={
                    "status": "IN_QUEUE",
                    "status_url": "https://queue.fal.run/requests/req-1/status",
                    "response_url": "https://queue.fal.run/requests/req-1",
                },
            )
        if url.endswith("/status"):
            return httpx.Response(200, json={"status": "COMPLETED"})
        if url.endswith("/requests/req-1"):
            return httpx.Response(200, json={"video": {"url": "https://v3.fal.media/files/out.mp4"}})
        if "v3.fal.media" in url:
            return httpx.Response(200, content=fake_mp4)
        return httpx.Response(404)

    fal_client = httpx.Client(transport=httpx.MockTransport(fal_handler))
    f1 = generate_fal_video_asset(
        prompt="Studio dolly shot",
        model_id="fal-ai/musetalk",
        reference_image_path=ref_img,
        audio_path=ref_wav,
        client=fal_client,
        poll_interval=0.0,
    )
    assert f1["cached"] is False
    assert Path(f1["asset"]["path"]).read_bytes() == fake_mp4
    assert "source_image_url" in seen_payloads[0]
    assert "audio_url" in seen_payloads[0]

    # Reject unsafe external host returned by fal mock
    bad_fal_client = httpx.Client(
        transport=httpx.MockTransport(lambda r: httpx.Response(200, json={"video": {"url": "http://127.0.0.1:8080/evil.mp4"}}))
    )
    with pytest.raises(VideoGenError):
        generate_fal_video_asset(
            prompt="Bad URL test",
            model_id="fal-ai/ltx-video",
            client=bad_fal_client,
            bypass_cache=True,
        )


def test_remotion_export_zip_contains_valid_project(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STUDIO_EXPORTS_DIR", str(tmp_path / "exports"))
    client = TestClient(app)

    r_presets = client.get("/api/presets/channels")
    assert r_presets.status_code == 200
    assert len(r_presets.json()["presets"]) == 5

    proj = create_project({"title": "Remotion Zip Test", "topic": "Test Remotion export"})
    sb = Demo.model_validate(
        {
            "schema_version": 1,
            "fps": 30,
            "renderer_mode": "v2_template",
            "scenes": [
                {
                    "scene_id": "s001",
                    "duration_frames": 90,
                    "narration_ja": "Remotionのエクスポートテストです。",
                    "template": "three_kinetic_stage",
                }
            ],
        }
    ).model_dump()
    sb["scenes"][0] = sync_scene_from_wav(project_id=proj["id"], scene=sb["scenes"][0], wav_bytes=_make_tone_wav(800), fps=30)
    update_project(proj["id"], {"storyboard": sb})

    r_zip = client.get(f"/api/projects/{proj['id']}/export-remotion")
    assert r_zip.status_code == 200
    assert r_zip.headers["content-type"] == "application/zip"

    with zipfile.ZipFile(io.BytesIO(r_zip.content), "r") as zf:
        names = set(zf.namelist())
        assert "package.json" in names
        assert "src/Root.tsx" in names
        assert "src/Composition.tsx" in names
        assert "public/project.json" in names
        assert "public/audio/s001.wav" in names
        comp = zf.read("src/Composition.tsx").decode("utf-8")
        assert "@remotion/three" in comp
