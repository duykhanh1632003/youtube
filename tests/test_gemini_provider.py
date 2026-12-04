import json

import httpx
import pytest

from backend.config import AppSettings
from backend.db import get_usage_summary
from backend.pipeline_schemas import OutlineSchema
from backend.providers.gemini import GeminiError, GeminiProvider


def test_gemini_requires_mode_and_key(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path))
    provider = GeminiProvider(settings=AppSettings(ai_mode="OFFLINE", gemini_api_key=""))
    with pytest.raises(GeminiError, match="Offline"):
        provider.generate_structured(stage="outline", prompt="hello", schema_cls=OutlineSchema)

    provider2 = GeminiProvider(settings=AppSettings(ai_mode="GEMINI", gemini_api_key=""))
    with pytest.raises(GeminiError, match="GEMINI_API_KEY"):
        provider2.generate_structured(stage="outline", prompt="hello", schema_cls=OutlineSchema)


def test_gemini_structured_output_and_cache_hit(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path))
    calls = {"count": 0}
    sample_outline = {
        "hook_ja": "日曜の夜に不安になりますか？",
        "hook_vi": "Tối Chủ nhật bạn có lo lắng không?",
        "chapters": [
            {
                "chapter_id": "ch1",
                "title_ja": "原因",
                "title_vi": "Nguyên nhân",
                "summary_ja": "未完了タスクが残っているためです。",
                "summary_vi": "Do còn việc chưa xong.",
                "estimated_seconds": 60,
            }
        ],
        "takeaways_ja": ["書き出す"],
        "claims_to_verify": [],
        "estimated_seconds": 60,
    }

    def handler(request: httpx.Request) -> httpx.Response:
        calls["count"] += 1
        assert request.headers["x-goog-api-key"] == "secret-test-key"
        return httpx.Response(
            200,
            json={
                "candidates": [{"content": {"parts": [{"text": json.dumps(sample_outline)}]}}],
                "usageMetadata": {"promptTokenCount": 120, "candidatesTokenCount": 80},
            },
        )

    client = httpx.Client(transport=httpx.MockTransport(handler))
    provider = GeminiProvider(
        settings=AppSettings(ai_mode="GEMINI", gemini_api_key="secret-test-key", gemini_model="gemini-2.5-flash"),
        client=client,
    )

    first = provider.generate_structured(stage="outline", prompt="prompt-v1", schema_cls=OutlineSchema)
    assert first["cached"] is False
    assert first["input_tokens"] == 120
    assert calls["count"] == 1

    # Second identical call hits SQLite SHA-256 cache without HTTP call
    second = provider.generate_structured(stage="outline", prompt="prompt-v1", schema_cls=OutlineSchema)
    assert second["cached"] is True
    assert second["input_tokens"] == 0
    assert calls["count"] == 1

    usage = get_usage_summary()
    assert usage["today_requests"] == 1
    assert usage["total_cache_hits"] == 1


def test_gemini_handles_401_and_429(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path))
    monkeypatch.setattr("backend.providers.gemini.time.sleep", lambda *_: None)

    c401 = httpx.Client(transport=httpx.MockTransport(lambda _: httpx.Response(401, text="Unauthorized")))
    p401 = GeminiProvider(settings=AppSettings(ai_mode="GEMINI", gemini_api_key="bad"), client=c401)
    with pytest.raises(GeminiError, match="401"):
        p401.generate_structured(stage="outline", prompt="p1", schema_cls=OutlineSchema)

    c429 = httpx.Client(transport=httpx.MockTransport(lambda _: httpx.Response(429, headers={"Retry-After": "0"}, text="Quota")))
    p429 = GeminiProvider(settings=AppSettings(ai_mode="GEMINI", gemini_api_key="ok"), client=c429)
    with pytest.raises(GeminiError, match="429"):
        p429.generate_structured(stage="outline", prompt="p2", schema_cls=OutlineSchema)


def test_gemini_test_connection_lists_models(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path))
    transport = httpx.MockTransport(
        lambda req: httpx.Response(
            200,
            json={
                "models": [
                    {"name": "models/gemini-2.5-flash", "supportedGenerationMethods": ["generateContent"]},
                    {"name": "models/embedding-001", "supportedGenerationMethods": ["embedContent"]},
                ]
            },
        )
    )
    provider = GeminiProvider(
        settings=AppSettings(ai_mode="GEMINI", gemini_api_key="good-key"),
        client=httpx.Client(transport=transport),
    )
    res = provider.test_connection()
    assert res["ok"] is True
    assert res["models"] == ["gemini-2.5-flash"]
