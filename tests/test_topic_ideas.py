from __future__ import annotations

from fastapi.testclient import TestClient

from backend.main import app


class _FakeIdeasProvider:
    def __init__(self) -> None:
        self.calls: list[dict] = []

    def generate_structured(self, *, stage, prompt, schema_cls, bypass_cache=False):
        self.calls.append({"stage": stage, "prompt": prompt, "bypass_cache": bypass_cache})
        batch_no = len(self.calls)
        ideas = [
            {
                "id": f"raw_{i}",
                "title_vi": f"Ý tưởng #{batch_no}.{i}: Hiện tượng tâm lý đời thường tại Nhật",
                "title_ja": f"【心理学】日常の不思議な法則 #{batch_no}-{i}",
                "hook_vi": f"Giải thích cơ chế não bộ cùng ví dụ công sở thật số {i}.",
                "angle_tag": ["Nghịch lý", "Thí nghiệm", "Đời thường", "NG vs OK", "Khoa học não bộ"][i % 5],
                "seed_prompt": f"Phân tích sâu hiện tượng #{batch_no}.{i} kèm thí nghiệm đối chứng",
                "estimated_minutes": 8 + (i % 4),
                "ctr_score": 86 + (i % 12),
            }
            for i in range(1, 11)
        ]
        return {
            "cached": False,
            "model": "fake-ideas-model",
            "input_tokens": 120,
            "output_tokens": 480,
            "data": {"niche": "Tâm lý học & Công sở Nhật", "ideas": ideas},
        }


def test_ai_suggest_10_topic_ideas_and_refresh_excludes_previous(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STUDIO_EXPORTS_DIR", str(tmp_path / "exports"))
    fake = _FakeIdeasProvider()
    monkeypatch.setattr("backend.main.resolve_provider_for_role", lambda role: fake)

    with TestClient(app) as client:
        # 1) Initial click on a topic chip -> 10 structured ideas
        r1 = client.post(
            "/api/projects/ai-suggest-ideas",
            json={
                "niche": "Tâm lý học & Công sở Nhật",
                "story_style": "science_explainer",
                "count": 10,
            },
        )
        assert r1.status_code == 200
        d1 = r1.json()
        assert len(d1["ideas"]) == 10
        assert d1["ideas"][0]["id"] == "idea_1"
        assert d1["ideas"][9]["id"] == "idea_10"
        assert d1["meta"]["model"] == "fake-ideas-model"
        assert fake.calls[0]["bypass_cache"] is False

        # 2) Click "Làm mới 10 ý tưởng khác" with exclude_titles & refresh_nonce=1
        prev_titles = [it["title_vi"] for it in d1["ideas"]]
        r2 = client.post(
            "/api/projects/ai-suggest-ideas",
            json={
                "niche": "Tâm lý học & Công sở Nhật",
                "story_style": "science_explainer",
                "count": 10,
                "exclude_titles": prev_titles,
                "refresh_nonce": 1,
                "bypass_cache": True,
            },
        )
        assert r2.status_code == 200
        d2 = r2.json()
        assert len(d2["ideas"]) == 10
        assert fake.calls[1]["bypass_cache"] is True
        assert prev_titles[0] in fake.calls[1]["prompt"]
        assert "#1" in fake.calls[1]["prompt"]
        assert d2["ideas"][0]["title_vi"] != d1["ideas"][0]["title_vi"]

        # 3) Shorts 9:16 forces estimated_minutes == 1
        r3 = client.post(
            "/api/projects/ai-suggest-ideas",
            json={
                "niche": "Shorts Mẹo vặt 60s (9:16)",
                "aspect": "9:16",
                "count": 10,
            },
        )
        assert r3.status_code == 200
        assert all(it["estimated_minutes"] == 1 for it in r3.json()["ideas"])
