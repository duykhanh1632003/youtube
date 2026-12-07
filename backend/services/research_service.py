from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
import re
from statistics import median
from typing import Any
from urllib.parse import parse_qs, urlparse
import xml.etree.ElementTree as ET

import httpx

from backend.config import effective_ai_mode, load_settings
from backend.db import (
    create_project,
    get_research_report,
    save_research_report,
    upsert_watchlist_channel,
)
from backend.pipeline_schemas import VideoXRaySchema
from backend.providers.ai_router import has_active_ai_for_role, resolve_provider_for_role
from backend.providers.gemini import GeminiError, GeminiProvider

YT_API_BASE = "https://www.googleapis.com/youtube/v3"
YT_SUGGEST_URL = "https://suggestqueries.google.com/complete/search"
VIDEO_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{11}$")


class ResearchError(RuntimeError):
    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.status_code = status_code


def extract_video_id(url_or_id: str) -> str:
    raw = url_or_id.strip()
    if VIDEO_ID_RE.match(raw):
        return raw
    parsed = urlparse(raw)
    if parsed.hostname in {"youtu.be", "www.youtu.be"}:
        vid = parsed.path.strip("/").split("/")[0]
        if VIDEO_ID_RE.match(vid):
            return vid
    if parsed.hostname and "youtube.com" in parsed.hostname:
        qs = parse_qs(parsed.query)
        if "v" in qs and VIDEO_ID_RE.match(qs["v"][0]):
            return qs["v"][0]
        parts = [p for p in parsed.path.split("/") if p]
        if len(parts) >= 2 and parts[0] in {"shorts", "embed", "live"} and VIDEO_ID_RE.match(parts[1]):
            return parts[1]
    raise ResearchError("Không nhận diện được YouTube Video ID hợp lệ (cần link hoặc 11 ký tự ID).", status_code=400)


def parse_iso8601_duration(iso: str) -> int:
    match = re.match(r"^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$", iso or "")
    if not match:
        return 0
    h, m, s = (int(x or 0) for x in match.groups())
    return h * 3600 + m * 60 + s


def _classify_jp_intent(keyword: str) -> str:
    if any(k in keyword for k in ("理由", "なぜ", "原因", "とは", "意味", "正体")):
        return "why_explain"
    if any(k in keyword for k in ("方法", "やり方", "対策", "治し方", "習慣", "コツ")):
        return "how_to"
    if any(k in keyword for k in ("違い", "比較", "vs", "どっち")):
        return "comparison"
    if any(k in keyword for k in ("選", "ランキング", "まとめ", "特徴")):
        return "listicle"
    return "general"


def mine_japanese_keywords(
    seed: str,
    *,
    expand_modifiers: bool = True,
    client: httpx.Client | None = None,
) -> dict[str, Any]:
    clean_seed = seed.strip()
    if not clean_seed:
        raise ResearchError("Vui lòng nhập từ khóa gốc.", status_code=400)

    queries = [clean_seed]
    if expand_modifiers:
        modifiers = ["とは", "理由", "方法", "心理", "特徴", "対策", "おすすめ", "あ", "か", "さ"]
        queries.extend(f"{clean_seed} {m}" for m in modifiers)

    seen: dict[str, dict[str, Any]] = {}

    def _run_fetch(c: httpx.Client):
        for q_idx, q in enumerate(queries):
            try:
                res = c.get(
                    YT_SUGGEST_URL,
                    params={"client": "youtube", "ds": "yt", "hl": "ja", "gl": "jp", "q": q},
                    timeout=5.0,
                )
                if res.status_code != 200:
                    continue
                text = res.text
                # Google returns JSONP: window.google.ac.h([...]) or raw JSON
                if "(" in text and text.rstrip().endswith(")"):
                    text = text[text.find("(") + 1: text.rfind(")")]
                data = json.loads(text)
                suggestions = data[1] if isinstance(data, list) and len(data) > 1 else []
                for rank, item in enumerate(suggestions):
                    kw = item[0] if isinstance(item, list) and item else str(item)
                    kw = kw.strip()
                    if not kw or kw in seen:
                        continue
                    intent = _classify_jp_intent(kw)
                    # Higher score for base-query top ranks and educational intent keywords
                    score = max(15, 95 - q_idx * 4 - rank * 3 + (10 if intent in {"why_explain", "how_to"} else 0))
                    seen[kw] = {
                        "keyword": kw,
                        "intent": intent,
                        "source_query": q,
                        "demand_score": min(100, score),
                    }
            except (httpx.HTTPError, ValueError):
                continue

    if client is not None:
        _run_fetch(client)
    else:
        with httpx.Client(timeout=6.0) as c:
            _run_fetch(c)

    items = sorted(seen.values(), key=lambda x: x["demand_score"], reverse=True)
    return {
        "seed": clean_seed,
        "count": len(items),
        "keywords": items[:50],
    }


def _yt_get(client: httpx.Client, endpoint: str, params: dict[str, Any], api_key: str) -> dict[str, Any]:
    res = client.get(f"{YT_API_BASE}/{endpoint}", params={**params, "key": api_key}, timeout=15.0)
    if res.status_code in (400, 401, 403):
        try:
            err = res.json().get("error", {}).get("message", res.text[:200])
        except ValueError:
            err = res.text[:200]
        raise ResearchError(f"YouTube Data API báo lỗi ({res.status_code}): {err}", status_code=400 if res.status_code == 400 else 401)
    res.raise_for_status()
    return res.json()


def test_youtube_connection(client: httpx.Client | None = None) -> dict[str, Any]:
    key = load_settings().youtube_api_key
    if not key:
        return {"ok": False, "message": "Chưa cấu hình YOUTUBE_API_KEY trong Cài đặt."}
    try:
        if client is not None:
            _yt_get(client, "videos", {"part": "id", "chart": "mostPopular", "regionCode": "JP", "maxResults": 1}, key)
        else:
            with httpx.Client(timeout=10.0) as c:
                _yt_get(c, "videos", {"part": "id", "chart": "mostPopular", "regionCode": "JP", "maxResults": 1}, key)
        return {"ok": True, "message": "Kết nối YouTube Data API v3 thành công (regionCode=JP)!"}
    except (ResearchError, httpx.HTTPError) as exc:
        return {"ok": False, "message": str(exc)}


def search_niche_and_outliers(
    query: str,
    *,
    max_results: int = 20,
    published_days: int = 180,
    duration: str = "any",
    max_subs: int | None = None,
    client: httpx.Client | None = None,
) -> dict[str, Any]:
    clean_q = query.strip()
    if not clean_q:
        raise ResearchError("Vui lòng nhập từ khóa hoặc chủ đề.", status_code=400)

    kw_data = mine_japanese_keywords(clean_q, expand_modifiers=True, client=client)
    yt_key = load_settings().youtube_api_key
    if not yt_key:
        return {
            "youtube_api_configured": False,
            "query": clean_q,
            "opportunity_score": None,
            "opportunity_note": "Chưa có YOUTUBE_API_KEY: đã đào sẵn từ khóa YouTube Nhật bên dưới. Nhập YOUTUBE_API_KEY miễn phí (10.000 units/ngày) trong Cài đặt để quét video & kênh đối thủ.",
            "keywords": kw_data["keywords"],
            "videos": [],
            "channels": [],
        }

    published_after = (datetime.now(timezone.utc) - timedelta(days=max(1, published_days))).strftime("%Y-%m-%dT%H:%M:%SZ")
    search_params: dict[str, Any] = {
        "part": "snippet",
        "q": clean_q,
        "type": "video",
        "regionCode": "JP",
        "relevanceLanguage": "ja",
        "order": "viewCount",
        "publishedAfter": published_after,
        "maxResults": min(30, max(5, max_results)),
    }
    if duration in {"short", "medium", "long"}:
        search_params["videoDuration"] = duration

    def _run(c: httpx.Client) -> dict[str, Any]:
        search_res = _yt_get(c, "search", search_params, yt_key)
        items = search_res.get("items") or []
        video_ids = [it["id"]["videoId"] for it in items if it.get("id", {}).get("videoId")]
        if not video_ids:
            return {
                "youtube_api_configured": True,
                "query": clean_q,
                "opportunity_score": 0,
                "opportunity_note": "Không tìm thấy video phù hợp bộ lọc.",
                "keywords": kw_data["keywords"],
                "videos": [],
                "channels": [],
            }

        videos_res = _yt_get(
            c,
            "videos",
            {"part": "snippet,statistics,contentDetails", "id": ",".join(video_ids)},
            yt_key,
        )
        v_items = videos_res.get("items") or []
        channel_ids = sorted({v["snippet"]["channelId"] for v in v_items if v.get("snippet", {}).get("channelId")})

        channels_map: dict[str, dict[str, Any]] = {}
        for i in range(0, len(channel_ids), 50):
            ch_res = _yt_get(
                c,
                "channels",
                {"part": "snippet,statistics", "id": ",".join(channel_ids[i:i + 50])},
                yt_key,
            )
            for ch in ch_res.get("items") or []:
                st = ch.get("statistics") or {}
                subs = int(st.get("subscriberCount") or 0)
                total_views = int(st.get("viewCount") or 0)
                v_count = max(1, int(st.get("videoCount") or 1))
                avg_ch_views = round(total_views / v_count)
                channels_map[ch["id"]] = {
                    "channel_id": ch["id"],
                    "title": ch["snippet"]["title"],
                    "handle": ch["snippet"].get("customUrl", ""),
                    "thumbnail_url": (ch["snippet"].get("thumbnails", {}).get("default") or {}).get("url", ""),
                    "subscribers": subs,
                    "total_views": total_views,
                    "video_count": v_count,
                    "avg_channel_views": avg_ch_views,
                }

        now = datetime.now(timezone.utc)
        analyzed_videos: list[dict[str, Any]] = []
        for v in v_items:
            sn = v.get("snippet") or {}
            st = v.get("statistics") or {}
            cd = v.get("contentDetails") or {}
            cid = sn.get("channelId", "")
            ch_info = channels_map.get(cid, {"subscribers": 0, "avg_channel_views": 1, "title": sn.get("channelTitle", "")})
            subs = int(ch_info.get("subscribers") or 0)
            if max_subs is not None and subs > max_subs:
                continue

            views = int(st.get("viewCount") or 0)
            likes = int(st.get("likeCount") or 0)
            comments = int(st.get("commentCount") or 0)
            pub_raw = sn.get("publishedAt") or now.isoformat()
            try:
                pub_dt = datetime.fromisoformat(pub_raw.replace("Z", "+00:00"))
            except ValueError:
                pub_dt = now
            age_days = max(1, (now - pub_dt).days)
            velocity = round(views / age_days, 1)
            avg_base = max(500, int(ch_info.get("avg_channel_views") or 500))
            outlier_score = round(views / avg_base, 2)
            views_per_sub = round(views / max(100, subs), 2) if subs else round(views / 1000, 2)
            dur_sec = parse_iso8601_duration(cd.get("duration", ""))
            thumbs = sn.get("thumbnails") or {}
            thumb_url = (thumbs.get("high") or thumbs.get("medium") or thumbs.get("default") or {}).get("url", "")

            analyzed_videos.append(
                {
                    "video_id": v["id"],
                    "url": f"https://www.youtube.com/watch?v={v['id']}",
                    "title": sn.get("title", ""),
                    "channel_id": cid,
                    "channel_title": ch_info.get("title", sn.get("channelTitle", "")),
                    "subscribers": subs,
                    "published_at": pub_raw,
                    "age_days": age_days,
                    "duration_sec": dur_sec,
                    "views": views,
                    "likes": likes,
                    "comments": comments,
                    "velocity_per_day": velocity,
                    "outlier_score": outlier_score,
                    "views_per_sub": views_per_sub,
                    "thumbnail_url": thumb_url,
                    "is_small_channel_hit": subs <= 50000 and views >= 20000,
                }
            )

        analyzed_videos.sort(key=lambda x: (x["outlier_score"], x["velocity_per_day"]), reverse=True)

        small_hits = sum(1 for v in analyzed_videos if v["is_small_channel_hit"])
        avg_outlier = sum(min(10.0, v["outlier_score"]) for v in analyzed_videos) / max(1, len(analyzed_videos))
        small_ratio = small_hits / max(1, len(analyzed_videos))
        opp_score = min(100, round(avg_outlier * 8 + small_ratio * 45 + (15 if len(analyzed_videos) >= 10 else 5)))

        note = (
            f"Điểm cơ hội {opp_score}/100: phát hiện {small_hits}/{len(analyzed_videos)} video hit từ kênh nhỏ (<50k sub), "
            f"Outlier trung bình {avg_outlier:.1f}x."
        )
        return {
            "youtube_api_configured": True,
            "query": clean_q,
            "opportunity_score": opp_score,
            "opportunity_note": note,
            "keywords": kw_data["keywords"],
            "videos": analyzed_videos,
            "channels": sorted(channels_map.values(), key=lambda x: x["avg_channel_views"], reverse=True),
        }

    try:
        if client is not None:
            return _run(client)
        with httpx.Client(timeout=15.0) as c:
            return _run(c)
    except httpx.HTTPError as exc:
        raise ResearchError(f"Lỗi kết nối YouTube Data API: {exc}", status_code=502) from exc


def _resolve_channel_id(c: httpx.Client, channel_input: str, yt_key: str) -> str:
    raw = channel_input.strip()
    if raw.startswith("UC") and len(raw) >= 20 and "/" not in raw:
        return raw
    if "youtube.com" in raw:
        parsed = urlparse(raw)
        parts = [p for p in parsed.path.split("/") if p]
        if parts and parts[0] == "channel" and len(parts) >= 2:
            return parts[1]
        if parts and parts[0].startswith("@"):
            raw = parts[0]
    if raw.startswith("@"):
        res = _yt_get(c, "channels", {"part": "id", "forHandle": raw}, yt_key)
        items = res.get("items") or []
        if items:
            return items[0]["id"]
    search = _yt_get(c, "search", {"part": "snippet", "q": raw, "type": "channel", "maxResults": 1}, yt_key)
    items = search.get("items") or []
    if not items:
        raise ResearchError(f"Không tìm thấy kênh YouTube khớp '{channel_input}'.", status_code=404)
    return items[0]["id"]["channelId"]


def sync_watchlist_channel(
    channel_input: str,
    *,
    niche_tag: str = "",
    notes: str = "",
    client: httpx.Client | None = None,
) -> dict[str, Any]:
    yt_key = load_settings().youtube_api_key
    if not yt_key:
        raise ResearchError("Cần YOUTUBE_API_KEY trong Cài đặt để đồng bộ số liệu kênh đối thủ.", status_code=400)

    def _run(c: httpx.Client) -> dict[str, Any]:
        cid = _resolve_channel_id(c, channel_input, yt_key)
        ch_res = _yt_get(c, "channels", {"part": "snippet,statistics,contentDetails", "id": cid}, yt_key)
        items = ch_res.get("items") or []
        if not items:
            raise ResearchError("Không lấy được thông tin kênh.", status_code=404)
        ch = items[0]
        sn = ch["snippet"]
        st = ch.get("statistics") or {}
        uploads_id = (ch.get("contentDetails", {}).get("relatedPlaylists") or {}).get("uploads")

        top_videos: list[dict[str, Any]] = []
        views_samples: list[int] = []
        if uploads_id:
            pl = _yt_get(c, "playlistItems", {"part": "contentDetails", "playlistId": uploads_id, "maxResults": 15}, yt_key)
            v_ids = [it["contentDetails"]["videoId"] for it in pl.get("items") or [] if it.get("contentDetails", {}).get("videoId")]
            if v_ids:
                vres = _yt_get(c, "videos", {"part": "snippet,statistics,contentDetails", "id": ",".join(v_ids)}, yt_key)
                for v in vres.get("items") or []:
                    vw = int((v.get("statistics") or {}).get("viewCount") or 0)
                    views_samples.append(vw)
                    thumbs = v["snippet"].get("thumbnails") or {}
                    top_videos.append(
                        {
                            "video_id": v["id"],
                            "title": v["snippet"]["title"],
                            "views": vw,
                            "published_at": v["snippet"].get("publishedAt", ""),
                            "duration_sec": parse_iso8601_duration((v.get("contentDetails") or {}).get("duration", "")),
                            "thumbnail_url": (thumbs.get("medium") or thumbs.get("default") or {}).get("url", ""),
                        }
                    )

        med = int(median(views_samples)) if views_samples else 0
        avg = int(sum(views_samples) / len(views_samples)) if views_samples else 0
        for tv in top_videos:
            tv["outlier_score"] = round(tv["views"] / max(100, med), 2)
        top_videos.sort(key=lambda x: x["views"], reverse=True)

        thumbs = sn.get("thumbnails") or {}
        record = {
            "channel_id": cid,
            "title": sn.get("title", cid),
            "handle": sn.get("customUrl", ""),
            "thumbnail_url": (thumbs.get("medium") or thumbs.get("default") or {}).get("url", ""),
            "subscribers": int(st.get("subscriberCount") or 0),
            "total_views": int(st.get("viewCount") or 0),
            "video_count": int(st.get("videoCount") or 0),
            "avg_views": avg,
            "median_views": med,
            "niche_tag": niche_tag,
            "notes": notes,
            "top_videos": top_videos[:10],
        }
        return upsert_watchlist_channel(record)

    try:
        if client is not None:
            return _run(client)
        with httpx.Client(timeout=15.0) as c:
            return _run(c)
    except httpx.HTTPError as exc:
        raise ResearchError(f"Lỗi đồng bộ kênh đối thủ: {exc}", status_code=502) from exc


def _fetch_timedtext_ja(c: httpx.Client, video_id: str) -> str:
    for lang in ("ja", "ja-JP"):
        try:
            res = c.get("https://www.youtube.com/api/timedtext", params={"lang": lang, "v": video_id}, timeout=5.0)
            if res.status_code == 200 and "<text" in res.text:
                root = ET.fromstring(res.text)
                lines = ["".join(node.itertext()).strip() for node in root.findall(".//text")]
                joined = "\n".join(line for line in lines if line)
                if joined:
                    return joined[:12000]
        except (httpx.HTTPError, ET.ParseError):
            continue
    return ""


def fetch_video_intel(video_url_or_id: str, client: httpx.Client | None = None) -> dict[str, Any]:
    vid = extract_video_id(video_url_or_id)
    yt_key = load_settings().youtube_api_key

    def _run(c: httpx.Client) -> dict[str, Any]:
        meta: dict[str, Any] = {
            "video_id": vid,
            "url": f"https://www.youtube.com/watch?v={vid}",
            "title": "",
            "channel_title": "",
            "description": "",
            "tags": [],
            "views": 0,
            "likes": 0,
            "comments_count": 0,
            "duration_sec": 0,
            "thumbnail_url": f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg",
            "top_comments": [],
            "transcript": "",
        }
        if yt_key:
            vres = _yt_get(c, "videos", {"part": "snippet,statistics,contentDetails", "id": vid}, yt_key)
            items = vres.get("items") or []
            if items:
                v = items[0]
                sn = v["snippet"]
                st = v.get("statistics") or {}
                thumbs = sn.get("thumbnails") or {}
                meta.update(
                    {
                        "title": sn.get("title", ""),
                        "channel_title": sn.get("channelTitle", ""),
                        "description": (sn.get("description") or "")[:2000],
                        "tags": sn.get("tags") or [],
                        "views": int(st.get("viewCount") or 0),
                        "likes": int(st.get("likeCount") or 0),
                        "comments_count": int(st.get("commentCount") or 0),
                        "duration_sec": parse_iso8601_duration((v.get("contentDetails") or {}).get("duration", "")),
                        "thumbnail_url": (thumbs.get("maxres") or thumbs.get("high") or thumbs.get("medium") or {}).get("url", meta["thumbnail_url"]),
                    }
                )
            try:
                cres = _yt_get(
                    c,
                    "commentThreads",
                    {"part": "snippet", "videoId": vid, "order": "relevance", "maxResults": 20, "textFormat": "plainText"},
                    yt_key,
                )
                comments = []
                for it in cres.get("items") or []:
                    top = (it.get("snippet") or {}).get("topLevelComment", {}).get("snippet", {})
                    txt = (top.get("textDisplay") or "").strip()
                    if txt:
                        comments.append(txt[:300])
                meta["top_comments"] = comments
            except ResearchError:
                pass
        else:
            # Fallback to official public YouTube oEmbed (no key required)
            try:
                ores = c.get("https://www.youtube.com/oembed", params={"url": meta["url"], "format": "json"}, timeout=6.0)
                if ores.status_code == 200:
                    odata = ores.json()
                    meta["title"] = odata.get("title", "")
                    meta["channel_title"] = odata.get("author_name", "")
                    meta["thumbnail_url"] = odata.get("thumbnail_url", meta["thumbnail_url"])
            except httpx.HTTPError:
                pass

        meta["transcript"] = _fetch_timedtext_ja(c, vid)
        if not meta["transcript"]:
            try:
                from backend.services.transcript_service import _extract_subs_via_yt_dlp

                yt_segs, ytdlp_meta = _extract_subs_via_yt_dlp(meta["url"], vid)
                for k, v in ytdlp_meta.items():
                    if v and not meta.get(k):
                        meta[k] = v
                if yt_segs:
                    meta["transcript"] = "\n".join(s["text"] for s in yt_segs)[:12000]
            except Exception:
                pass
        return meta

    if client is not None:
        return _run(client)
    with httpx.Client(timeout=15.0) as c:
        return _run(c)


def analyze_competitor_video(
    video_url_or_id: str,
    *,
    transcript_override: str = "",
    comments_override: str = "",
    title_override: str = "",
    client: httpx.Client | None = None,
    gemini_provider: GeminiProvider | None = None,
) -> dict[str, Any]:
    intel = fetch_video_intel(video_url_or_id, client=client)
    if title_override.strip():
        intel["title"] = title_override.strip()
    transcript = transcript_override.strip() or intel.get("transcript", "")
    comments = (
        [line.strip() for line in comments_override.splitlines() if line.strip()]
        if comments_override.strip()
        else intel.get("top_comments", [])
    )

    if not has_active_ai_for_role("research") and gemini_provider is None:
        raise ResearchError(
            "Cần bật Gemini API hoặc CLI Agent (Antigravity `agy` / Claude / Codex) trong Cài đặt để AI mổ xẻ video đối thủ.",
            status_code=400,
        )

    # Fetch thumbnail bytes for Gemini Vision analysis
    images: list[tuple[str, bytes]] = []
    thumb_url = intel.get("thumbnail_url")
    if thumb_url:
        try:
            if client is not None:
                tres = client.get(thumb_url, timeout=8.0)
            else:
                with httpx.Client(timeout=8.0) as c:
                    tres = c.get(thumb_url)
            if tres.status_code == 200 and tres.content:
                ctype = tres.headers.get("content-type", "image/jpeg").split(";")[0]
                if ctype in {"image/jpeg", "image/png", "image/webp"}:
                    images.append((ctype, tres.content))
        except httpx.HTTPError:
            pass

    prompt = (
        "Bạn là chuyên gia chiến lược YouTube thị trường Nhật Bản.\n"
        "Hãy mổ xẻ video đối thủ dưới đây (kèm ảnh thumbnail đính kèm nếu có) để giúp creator tạo một video TỐT HƠN, KHÁC BIỆT VÀ NGUYÊN BẢN.\n"
        "Trả về CHỈ MỘT JSON khớp đúng schema sau:\n"
        "{\n"
        '  "summary_vi": "Tóm tắt vì sao video này thu hút người xem Nhật",\n'
        '  "hook_analysis": {"first_30s_technique": "...", "psychological_trigger": "...", "hook_jp_pattern": "..."},\n'
        '  "pacing_blueprint": [{"segment": "0:00-0:30", "purpose": "...", "visual_style_note": "..."}],\n'
        '  "title_thumbnail_breakdown": {"title_formula": "...", "thumbnail_visual_elements": "...", "ctr_strength": "...", "how_to_beat_it": "..."},\n'
        '  "audience_insights": {"what_viewers_loved": ["..."], "unanswered_questions_gaps": ["..."]},\n'
        '  "original_angle_proposal": {"recommended_topic_vi": "...", "recommended_title_ja": "...", "hook_idea_ja": "...", "differentiation_points": ["..."]}\n'
        "}\n\n"
        f"Tiêu đề video: {intel.get('title')}\n"
        f"Kênh: {intel.get('channel_title')} | Views: {intel.get('views')} | Likes: {intel.get('likes')} | Thời lượng: {intel.get('duration_sec')}s\n"
        f"Tags: {', '.join(intel.get('tags') or [])}\n"
        f"Mô tả:\n{intel.get('description')}\n\n"
        f"Top bình luận khán giả Nhật:\n{chr(10).join(comments[:20]) or '(Chưa lấy được bình luận)'}\n\n"
        f"Transcript / Phụ đề:\n{transcript[:8000] or '(Chưa có transcript - hãy phân tích dựa trên tiêu đề, mô tả, thumbnail và bình luận)'}\n"
    )

    try:
        provider = gemini_provider or resolve_provider_for_role("research")
        ai_res = provider.generate_structured_multimodal(
            stage="review",
            prompt=prompt,
            schema_cls=VideoXRaySchema,
            images=images,
        )
    except GeminiError as exc:
        raise ResearchError(str(exc), status_code=exc.status_code) from exc

    report_payload = {
        "video": intel,
        "analysis": ai_res["data"],
        "meta": {
            "cached": ai_res["cached"],
            "model": ai_res["model"],
        },
    }
    return save_research_report("video_xray", intel.get("title") or intel["video_id"], intel["video_id"], report_payload)


def create_project_from_report(report_id: str) -> dict[str, Any]:
    report = get_research_report(report_id)
    if not report:
        raise ResearchError("Không tìm thấy báo cáo phân tích.", status_code=404)
    payload = report["payload"]
    video = payload.get("video") or {}
    analysis = payload.get("analysis") or {}
    angle = analysis.get("original_angle_proposal") or {}
    gaps = (analysis.get("audience_insights") or {}).get("unanswered_questions_gaps") or []
    hook = (analysis.get("hook_analysis") or {}).get("first_30s_technique") or ""

    topic = angle.get("recommended_topic_vi") or f"Chủ đề lấy cảm hứng (góc nhìn mới) từ: {video.get('title', report['query'])}"
    title = angle.get("recommended_title_ja") or f"Từ đối thủ: {video.get('title', report['query'])[:60]}"
    notes = (
        f"Nguồn tham khảo đối thủ: {video.get('url', '')}\n"
        f"Công thức Hook đối thủ: {hook}\n"
        f"Điểm khác biệt cần làm nổi bật: {', '.join(angle.get('differentiation_points') or [])}\n"
        f"Câu hỏi khán giả Nhật còn thắc mắc (cần giải đáp kỹ): {', '.join(gaps)}"
    ).strip()

    return create_project(
        {
            "title": title,
            "topic": topic,
            "channel_name": "ココロの研究室",
            "style_preset": "custom",
            "visual_mode": "hybrid",
            "renderer_mode": "v2_template",
            "style_bible": "Japanese modern flat anime illustration, crisp clean lineart, warm studio lighting, expressive atmosphere, no embedded text",
            "aspect": "16:9",
            "target_seconds": max(60, min(900, int(video.get("duration_sec") or 180))),
            "source_notes": notes,
            "speakers": [
                {
                    "id": "main",
                    "name": "ケンジ (Host)",
                    "role": "host",
                    "engine": "voicevox",
                    "style_id": 3,
                    "voice_name": "Kore",
                    "speaker_label": "ずんだもん (ノーマル)",
                    "speed": 1.0,
                    "pitch": 0.0,
                    "intonation": 1.0,
                    "volume": 1.0,
                }
            ],
            "seo": {
                "titles_ja": [t for t in [angle.get("recommended_title_ja")] if t],
                "description_ja": "",
                "tags_ja": (video.get("tags") or [])[:12],
                "thumbnail": {
                    "preset": "impact_yellow",
                    "top_line": "徹底解説",
                    "main_line": (angle.get("recommended_title_ja") or "真実")[:12],
                    "sub_line": (analysis.get("title_thumbnail_breakdown") or {}).get("how_to_beat_it", "")[:24],
                    "accent_color": "#F5C518",
                },
            },
        }
    )
