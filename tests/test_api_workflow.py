import asyncio
import io
import json
import struct
import wave

from httpx import ASGITransport, AsyncClient

from backend.main import app


def _make_test_wav(duration_ms: int = 1200) -> bytes:
    buf = io.BytesIO()
    rate = 48000
    n = int(rate * duration_ms / 1000)
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(rate)
        # Non-zero simple square-ish signal for envelope test
        frames = b"".join(struct.pack("<h", 4000 if (i // 120) % 2 == 0 else -4000) for i in range(n))
        wf.writeframes(frames)
    return buf.getvalue()


def test_full_project_manual_import_audio_sync_and_settings_masking(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STUDIO_EXPORTS_DIR", str(tmp_path / "exports"))

    async def scenario():
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            # 1. Settings masking check
            patch_res = await client.patch(
                "/api/settings",
                json={"ai_mode": "GEMINI", "gemini_api_key": "AIzaSecretTestKey9876"},
            )
            assert patch_res.status_code == 200
            settings_body = patch_res.json()
            assert settings_body["gemini_api_key_configured"] is True
            assert "AIzaSecretTestKey9876" not in json.dumps(settings_body)

            # Reset to offline and verify /health
            await client.patch("/api/settings", json={"clear_gemini_api_key": True, "ai_mode": "OFFLINE"})
            health_res = await client.get("/health")
            assert health_res.json()["ai_mode"] == "OFFLINE"

            # 2. Create demo project
            demo_res = await client.post("/api/projects/demo")
            assert demo_res.status_code == 200
            proj = demo_res.json()
            pid = proj["id"]
            assert len(proj["storyboard"]["scenes"]) == 5

            # 3. Upload PNG background asset
            png_1x1 = (
                b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
                b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0"
                b"\x00\x00\x03\x01\x01\x00\xc9\xfe\x92\xef\x00\x00\x00\x00IEND\xaeB`\x82"
            )
            up_asset = await client.post(
                "/api/assets?kind=background&name=NightRoom&filename=bg.png",
                content=png_1x1,
            )
            assert up_asset.status_code == 200
            aid = up_asset.json()["id"]
            fetch_asset = await client.get(f"/api/assets/{aid}/file")
            assert fetch_asset.status_code == 200
            assert fetch_asset.content == png_1x1

            # 4. Upload manual WAV to scene s001 & verify timeline + envelope sync
            wav_bytes = _make_test_wav(1500)
            up_audio = await client.post(
                f"/api/projects/{pid}/scenes/s001/audio?filename=voice.wav",
                content=wav_bytes,
            )
            assert up_audio.status_code == 200
            updated_proj = up_audio.json()["project"]
            s1 = updated_proj["storyboard"]["scenes"][0]
            assert len(s1["audio_envelope"]) == s1["duration_frames"]
            assert max(s1["audio_envelope"]) > 0.2
            assert len(s1["subtitle_lines"]) >= 1

            # 5. Build prompt and verify invalid import gives 422
            prompt_res = await client.post(f"/api/projects/{pid}/prompts/outline")
            assert prompt_res.status_code == 200
            assert "Hook" in prompt_res.json()["prompt"] or "hook_ja" in prompt_res.json()["prompt"]

            bad_import = await client.post(
                f"/api/projects/{pid}/import",
                json={"stage": "outline", "payload": '{"wrong": 1}'},
            )
            assert bad_import.status_code == 422

    asyncio.run(scenario())
