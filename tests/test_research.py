import json

import httpx

from backend.config import AppSettings, SettingsPatch, save_settings
from backend.db import list_watchlist
from backend.providers.gemini import GeminiProvider
from backend.services.research_service import (
    analyze_competitor_video,
    create_project_from_report,
    extract_video_id,
    mine_japanese_keywords,
    search_niche_and_outliers,
    sync_watchlist_channel,
)


def test_extract_video_id_variants():
    assert extract_video_id("dQw4w9WgXcQ") == "dQw4w9WgXcQ"
    assert extract_video_id("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=12s") == "dQw4w9WgXcQ"
    assert extract_video_id("https://youtu.be/dQw4w9WgXcQ") == "dQw4w9WgXcQ"
    assert extract_video_id("https://www.youtube.com/shorts/dQw4w9WgXcQ") == "dQw4w9WgXcQ"


def test_mine_japanese_keywords_autocomplete():
    def handler(req: httpx.Request) -> httpx.Response:
        q = req.url.params.get("q", "")
        return httpx.Response(
            200,
            text=json.dumps([q, [[f"{q} 理由", 0], [f"{q} 方法", 0]]]),
        )

    res = mine_japanese_keywords("眠れない", expand_modifiers=False, client=httpx.Client(transport=httpx.MockTransport(handler)))
    assert res["count"] == 2
    assert res["keywords"][0]["intent"] == "why_explain"


def test_niche_scan_calculates_outlier_and_opportunity(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path))
    save_settings(SettingsPatch(youtube_api_key="yt-test-key"))

    def handler(req: httpx.Request) -> httpx.Response:
        url = str(req.url)
        if "suggestqueries" in url:
            return httpx.Response(200, text=json.dumps(["q", [["心理学 仕事", 0]]]))
        if "/search" in url:
            return httpx.Response(
                200,
                json={"items": [{"id": {"videoId": "vid12345678"}}]},
            )
        if "/videos" in url:
            return httpx.Response(
                200,
                json={
                    "items": [
                        {
                            "id": "vid12345678",
                            "snippet": {
                                "title": "日曜の夜に眠れない本当の理由",
                                "channelId": "UCsmallchannel000001",
                                "channelTitle": "SmallJP",
                                "publishedAt": "2026-11-20T00:00:00Z",
                                "thumbnails": {"high": {"url": "https://i.ytimg.com/vi/vid12345678/hqdefault.jpg"}},
                            },
                            "statistics": {"viewCount": "120000", "likeCount": "4500", "commentCount": "310"},
                            "contentDetails": {"duration": "PT10M30S"},
                        }
                    ]
                },
            )
        if "/channels" in url:
            return httpx.Response(
                200,
                json={
                    "items": [
                        {
                            "id": "UCsmallchannel000001",
                            "snippet": {"title": "SmallJP", "customUrl": "@smalljp", "thumbnails": {}},
                            "statistics": {"subscriberCount": "12000", "viewCount": "400000", "videoCount": "40"},
                        }
                    ]
                },
            )
        return httpx.Response(404)

    res = search_niche_and_outliers(
        "心理学 仕事",
        max_subs=50000,
        client=httpx.Client(transport=httpx.MockTransport(handler)),
    )
    assert res["youtube_api_configured"] is True
    assert len(res["videos"]) == 1
    v = res["videos"][0]
    assert v["outlier_score"] == 12.0  # 120000 / (400000 / 40 = 10000)
    assert v["is_small_channel_hit"] is True
    assert res["opportunity_score"] >= 50


def test_watchlist_sync_and_video_xray_to_project(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path))
    save_settings(SettingsPatch(youtube_api_key="yt-key", gemini_api_key="gem-key", ai_mode="GEMINI"))

    png_1x1 = (
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
        b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0"
        b"\x00\x00\x03\x01\x01\x00\xc9\xfe\x92\xef\x00\x00\x00\x00IEND\xaeB`\x82"
    )

    def yt_handler(req: httpx.Request) -> httpx.Response:
        url = str(req.url)
        if "/channels" in url:
            return httpx.Response(
                200,
                json={
                    "items": [
                        {
                            "id": "UCtestchannel1234567",
                            "snippet": {"title": "MindLabJP", "customUrl": "@mindlab", "thumbnails": {}},
                            "statistics": {"subscriberCount": "35000", "viewCount": "900000", "videoCount": "20"},
                            "contentDetails": {"relatedPlaylists": {"uploads": "UUtest123"}},
                        }
                    ]
                },
            )
        if "/playlistItems" in url:
            return httpx.Response(200, json={"items": [{"contentDetails": {"videoId": "abc12345678"}}]})
        if "/videos" in url:
            return httpx.Response(
                200,
                json={
                    "items": [
                        {
                            "id": "abc12345678",
                            "snippet": {
                                "title": "先延ばしを直す科学",
                                "channelTitle": "MindLabJP",
                                "description": "解説動画",
                                "tags": ["心理学", "先延ばし"],
                                "thumbnails": {"high": {"url": "https://i.ytimg.com/vi/abc12345678/hqdefault.jpg"}},
                            },
                            "statistics": {"viewCount": "85000", "likeCount": "3000", "commentCount": "120"},
                            "contentDetails": {"duration": "PT8M15S"},
                        }
                    ]
                },
            )
        if "/commentThreads" in url:
            return httpx.Response(
                200,
                json={"items": [{"snippet": {"topLevelComment": {"snippet": {"textDisplay": "具体例がもっと知りたいです"}}}}]},
            )
        if "timedtext" in url:
            return httpx.Response(200, text="<transcript><text>こんにちは</text></transcript>")
        if "i.ytimg.com" in url:
            return httpx.Response(200, headers={"content-type": "image/png"}, content=png_1x1)
        return httpx.Response(404)

    yt_client = httpx.Client(transport=httpx.MockTransport(yt_handler))
    synced = sync_watchlist_channel("@mindlab", niche_tag="Tâm lý", client=yt_client)
    assert synced["channel_id"] == "UCtestchannel1234567"
    assert len(list_watchlist()) == 1

    xray_json = {
        "summary_vi": "Video đi thẳng vào nỗi đau trì hoãn.",
        "hook_analysis": {"first_30s_technique": "Đặt câu hỏi trực diện", "psychological_trigger": "Loss aversion", "hook_jp_pattern": "なぜ〜なのか？"},
        "pacing_blueprint": [{"segment": "0:00-0:30", "purpose": "Hook", "visual_style_note": "Manga focus"}],
        "title_thumbnail_breakdown": {"title_formula": "Vấn đề + Khoa học", "thumbnail_visual_elements": "Chữ vàng viền đen", "ctr_strength": "Cao", "how_to_beat_it": "Thêm con số cụ thể"},
        "audience_insights": {"what_viewers_loved": ["Dễ hiểu"], "unanswered_questions_gaps": ["Ví dụ thực tế lúc đi làm"]},
        "original_angle_proposal": {"recommended_topic_vi": "Cách trị trì hoãn cho dân văn phòng Nhật", "recommended_title_ja": "先延ばし癖を5分で断つ心理学", "hook_idea_ja": "今日もタスクを後回しにしていませんか？", "differentiation_points": ["Thêm ví dụ công sở"]},
    }
    gem_client = httpx.Client(
        transport=httpx.MockTransport(
            lambda r: httpx.Response(
                200,
                json={"candidates": [{"content": {"parts": [{"text": json.dumps(xray_json)}]}}], "usageMetadata": {"promptTokenCount": 50, "candidatesTokenCount": 90}},
            )
        )
    )
    provider = GeminiProvider(settings=AppSettings(ai_mode="GEMINI", gemini_api_key="gem-key"), client=gem_client)
    report = analyze_competitor_video("abc12345678", client=yt_client, gemini_provider=provider)
    assert report["payload"]["analysis"]["original_angle_proposal"]["recommended_title_ja"] == "先延ばし癖を5分で断つ心理学"

    proj = create_project_from_report(report["id"])
    assert proj["renderer_mode"] == "v2_template"
    assert "先延ばし" in proj["title"]
