import asyncio

from httpx import ASGITransport, AsyncClient

from backend.main import app


def test_health_reports_offline_and_dependency_status():
    async def request_health():
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            return await client.get("/health")

    response = asyncio.run(request_health())
    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["ai_mode"] == "OFFLINE"
    assert {"voicevox", "ffmpeg", "ffprobe", "ffmpeg_install"} <= payload.keys()
    assert bool(payload["ffmpeg_install"]) == (not (payload["ffmpeg"] and payload["ffprobe"]))
