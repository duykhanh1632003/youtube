from __future__ import annotations

import hashlib
import html
import ipaddress
import json
from pathlib import Path
import re
from typing import Any, Literal
from urllib.parse import urlparse
import uuid

import httpx
from pydantic import BaseModel, ConfigDict, Field

from backend.config import get_assets_dir, load_settings
from backend.db import (
    get_ai_cache,
    get_asset,
    get_project,
    list_projects,
    save_ai_cache,
    save_asset_record,
    update_project,
)
from backend.providers.ai_router import resolve_provider_for_role
from backend.providers.gemini import GeminiError
from backend.scene_schema import Demo

USER_AGENT = "AIYouTubeStudio/9.0 (Educational Documentary Video Tool; +https://localhost)"

BLOCKED_WATERMARK_DOMAINS = (
    "shutterstock.",
    "gettyimages.",
    "istockphoto.",
    "alamy.",
    "123rf.",
    "depositphotos.",
    "dreamstime.",
    "vecteezy.",
    "stock.adobe.",
    "freepik.",
    "pond5.",
)

TRUSTED_MEDIA_HOST_SUFFIXES = (
    "wikimedia.org",
    "wikipedia.org",
    "staticflickr.com",
    "flickr.com",
    "pexels.com",
    "openverse.org",
    "pixabay.com",
    "unsplash.com",
    "nasa.gov",
    "si.edu",
    "metmuseum.org",
    "nypl.org",
    "rawpixel.com",
    "europeana.eu",
    "loc.gov",
    "wellcomecollection.org",
    "biodiversitylibrary.org",
)

JUNK_FILENAME_PATTERNS = re.compile(
    r"(?:\bicon\b|\blogo\b|\bsignature\b|coat_of_arms|flag_of|blank|placeholder|symbol_support|crystal_clear|nuvola|ambox|commons-logo|wikidata)",
    re.IGNORECASE,
)

TAG_STRIP_RE = re.compile(r"<[^>]+>")


class WebMediaError(RuntimeError):
    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.status_code = status_code


class SceneMediaPlanItem(BaseModel):
    model_config = ConfigDict(extra="ignore")

    scene_id: str = Field(min_length=1, max_length=40)
    needs_web_photo: bool = True
    media_query_en: str = Field(default="", max_length=200)
    secondary_queries_en: list[str] = Field(default_factory=list, max_length=3)
    evidence_caption_ja: str = Field(default="", max_length=160)


class ProjectMediaPlanSchema(BaseModel):
    model_config = ConfigDict(extra="ignore")

    items: list[SceneMediaPlanItem] = Field(default_factory=list, max_length=500)


def _strip_html(raw: Any) -> str:
    if not raw:
        return ""
    cleaned = TAG_STRIP_RE.sub(" ", str(raw))
    cleaned = html.unescape(cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


def classify_media_license(
    raw_license: str,
    license_url: str = "",
    *,
    allow_share_alike: bool = True,
) -> dict[str, Any] | None:
    """
    Strictly classify a license string for YouTube commercial safety.
    Returns None if the license is missing, Non-Commercial (NC), No-Derivatives (ND),
    copyrighted/fair-use, or disallowed by strict commercial policy.
    """
    norm = f"{raw_license or ''} {license_url or ''}".strip().lower()
    if not norm:
        return None

    # Hard block NC / ND / All Rights Reserved / Fair use / Unknown
    forbidden_tokens = (
        "noncommercial",
        "non-commercial",
        "by-nc",
        "-nc",
        "/nc",
        "nc-sa",
        "nc-nd",
        "noderiv",
        "no-deriv",
        "by-nd",
        "-nd",
        "/nd",
        "all rights reserved",
        "copyrighted",
        "fair use",
        "non-free",
        "permission",
        "restricted",
    )
    if any(tok in norm for tok in forbidden_tokens):
        return None

    # 1. Public Domain / CC0 / Government Public Works
    pd_tokens = (
        "cc0",
        "cc-zero",
        "public domain",
        "pdm",
        "pd-old",
        "pd-us",
        "pd-self",
        "pd-user",
        "pd-japan",
        "pd-art",
        "pd-ineligible",
        "pd-textlogo",
        "no restrictions",
        "usgov",
    )
    if any(tok in norm for tok in pd_tokens):
        code = "CC0 1.0" if "cc0" in norm or "cc-zero" in norm else "Public Domain"
        return {
            "license_code": code,
            "attribution_required": False,
            "share_alike": False,
            "commercial_safe": True,
            "priority": 3,
        }

    # 2. Pexels / Pixabay commercial-free stock licenses
    if "pexels" in norm:
        return {
            "license_code": "Pexels License",
            "attribution_required": False,
            "share_alike": False,
            "commercial_safe": True,
            "priority": 3,
        }
    if "pixabay" in norm:
        return {
            "license_code": "Pixabay License",
            "attribution_required": False,
            "share_alike": False,
            "commercial_safe": True,
            "priority": 3,
        }

    # 3. Share-Alike (CC BY-SA) — check BEFORE plain CC-BY
    if "by-sa" in norm or "sharealike" in norm or "share-alike" in norm:
        if not allow_share_alike:
            return None
        ver_match = re.search(r"([1-4]\.[05])", norm)
        ver = f" {ver_match.group(1)}" if ver_match else " 4.0"
        return {
            "license_code": f"CC BY-SA{ver}",
            "attribution_required": True,
            "share_alike": True,
            "commercial_safe": True,
            "priority": 1,
        }

    # 4. CC-BY (Attribution)
    if re.search(r"(?:\bcc[-_\s]*by\b|/licenses/by/|^by$|\bby\s+[1-4]\.[05])", norm):
        ver_match = re.search(r"([1-4]\.[05])", norm)
        ver = f" {ver_match.group(1)}" if ver_match else " 4.0"
        return {
            "license_code": f"CC BY{ver}",
            "attribution_required": True,
            "share_alike": False,
            "commercial_safe": True,
            "priority": 2,
        }

    return None


def is_safe_media_url(url: str) -> bool:
    if not url or len(url) > 2000:
        return False
    try:
        parsed = urlparse(url.strip())
    except ValueError:
        return False
    if parsed.scheme != "https":
        return False
    host = (parsed.hostname or "").lower().strip(".")
    if not host or host in {"localhost"} or host.endswith(".local"):
        return False
    try:
        ip = ipaddress.ip_address(host)
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
            return False
    except ValueError:
        pass
    if any(bad in host for bad in BLOCKED_WATERMARK_DOMAINS):
        return False
    return any(host == suf or host.endswith(f".{suf}") for suf in TRUSTED_MEDIA_HOST_SUFFIXES)


def format_attribution_badge(
    *,
    author: str,
    provider: str,
    license_code: str,
    attribution_required: bool,
) -> str:
    clean_author = (author or "Archive").strip()[:48]
    prov_label = {
        "wikimedia": "Wikimedia Commons",
        "openverse": "Openverse",
        "pexels": "Pexels",
    }.get(provider, provider.title())
    if attribution_required:
        return f"Photo: {clean_author} / {prov_label} · {license_code}"
    return f"Photo: {clean_author} ({prov_label} · {license_code})"


def _detect_image_mime(data: bytes) -> tuple[str, str] | None:
    if len(data) < 16:
        return None
    if data.startswith(b"\xff\xd8\xff"):
        return ("image/jpeg", ".jpg")
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return ("image/png", ".png")
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ("image/webp", ".webp")
    return None


def search_wikimedia_images(
    query: str,
    *,
    limit: int = 8,
    allow_share_alike: bool = True,
    client: httpx.Client | None = None,
) -> list[dict[str, Any]]:
    clean_q = query.strip()
    if not clean_q:
        return []
    params = {
        "action": "query",
        "generator": "search",
        "gsrnamespace": "6",
        "gsrsearch": f"{clean_q} filetype:bitmap",
        "gsrlimit": str(max(6, min(25, limit * 3))),
        "prop": "imageinfo",
        "iiprop": "url|size|mime|extmetadata",
        "iiurlwidth": "1600",
        "format": "json",
    }
    headers = {"User-Agent": USER_AGENT}
    try:
        if client is not None:
            res = client.get("https://commons.wikimedia.org/w/api.php", params=params, headers=headers, timeout=12.0)
        else:
            with httpx.Client(timeout=12.0, headers=headers) as c:
                res = c.get("https://commons.wikimedia.org/w/api.php", params=params)
        if res.status_code >= 400:
            return []
        payload = res.json()
    except (httpx.HTTPError, ValueError):
        return []

    pages = ((payload.get("query") or {}).get("pages") or {})
    candidates: list[dict[str, Any]] = []
    for page_id, page in pages.items():
        title_raw = str(page.get("title") or "").replace("File:", "").strip()
        if not title_raw or JUNK_FILENAME_PATTERNS.search(title_raw):
            continue
        infos = page.get("imageinfo") or []
        if not infos:
            continue
        info = infos[0]
        mime = str(info.get("mime") or "").lower()
        if mime not in {"image/jpeg", "image/png", "image/webp"}:
            continue
        w = int(info.get("thumbwidth") or info.get("width") or 0)
        h = int(info.get("thumbheight") or info.get("height") or 0)
        orig_w = int(info.get("width") or w)
        orig_h = int(info.get("height") or h)
        if orig_w < 680 or orig_h < 400:
            continue
        ratio = orig_w / max(1, orig_h)
        if ratio < 0.42 or ratio > 3.0:
            continue

        ext = info.get("extmetadata") or {}
        lic_short = _strip_html((ext.get("LicenseShortName") or {}).get("value"))
        usage_terms = _strip_html((ext.get("UsageTerms") or {}).get("value"))
        lic_url = _strip_html((ext.get("LicenseUrl") or {}).get("value"))
        non_free = _strip_html((ext.get("NonFree") or {}).get("value")).lower()
        if non_free in {"true", "1", "yes"}:
            continue

        lic_info = classify_media_license(
            f"{lic_short} {usage_terms}",
            lic_url,
            allow_share_alike=allow_share_alike,
        )
        if not lic_info:
            continue

        dl_url = str(info.get("thumburl") or info.get("url") or "").strip()
        thumb_url = str(info.get("thumburl") or dl_url).strip()
        page_url = str(info.get("descriptionurl") or f"https://commons.wikimedia.org/?curid={page_id}").strip()
        if not is_safe_media_url(dl_url):
            continue

        author = (
            _strip_html((ext.get("Artist") or {}).get("value"))
            or _strip_html((ext.get("Credit") or {}).get("value"))
            or "Wikimedia Contributor"
        )[:80]
        obj_name = _strip_html((ext.get("ObjectName") or {}).get("value"))
        clean_title = (obj_name or Path(title_raw).stem.replace("_", " "))[:120]

        badge = format_attribution_badge(
            author=author,
            provider="wikimedia",
            license_code=lic_info["license_code"],
            attribution_required=lic_info["attribution_required"],
        )
        candidates.append(
            {
                "provider": "wikimedia",
                "source_id": f"wm_{page_id}",
                "title": clean_title,
                "thumbnail_url": thumb_url,
                "download_url": dl_url,
                "page_url": page_url,
                "author": author,
                "license_code": lic_info["license_code"],
                "license_url": lic_url,
                "attribution_required": lic_info["attribution_required"],
                "attribution_badge": badge,
                "width": w or orig_w,
                "height": h or orig_h,
                "mime_type": mime,
                "_priority": lic_info["priority"],
            }
        )
    return candidates[:limit]


def search_openverse_images(
    query: str,
    *,
    limit: int = 8,
    allow_share_alike: bool = True,
    client: httpx.Client | None = None,
) -> list[dict[str, Any]]:
    clean_q = query.strip()
    if not clean_q:
        return []
    lic_param = "cc0,pdm,by,by-sa" if allow_share_alike else "cc0,pdm,by"
    params = {
        "q": clean_q,
        "license": lic_param,
        "page_size": str(max(5, min(20, limit * 2))),
        "mature": "false",
    }
    headers = {"User-Agent": USER_AGENT}
    try:
        if client is not None:
            res = client.get("https://api.openverse.org/v1/images/", params=params, headers=headers, timeout=10.0)
        else:
            with httpx.Client(timeout=10.0, headers=headers) as c:
                res = c.get("https://api.openverse.org/v1/images/", params=params)
        if res.status_code >= 400:
            return []
        payload = res.json()
    except (httpx.HTTPError, ValueError):
        return []

    candidates: list[dict[str, Any]] = []
    for item in payload.get("results") or []:
        if item.get("mature"):
            continue
        w = int(item.get("width") or 1200)
        h = int(item.get("height") or 800)
        if w < 680 or h < 400:
            continue
        lic_raw = f"cc-{item.get('license', '')} {item.get('license_version', '')}".strip()
        lic_url = str(item.get("license_url") or "")
        lic_info = classify_media_license(lic_raw, lic_url, allow_share_alike=allow_share_alike)
        if not lic_info:
            continue

        dl_url = str(item.get("url") or "").strip()
        thumb_url = str(item.get("thumbnail") or dl_url).strip()
        if not is_safe_media_url(dl_url):
            if is_safe_media_url(thumb_url):
                dl_url = thumb_url
            else:
                continue

        title_txt = _strip_html(item.get("title") or query)[:120]
        if JUNK_FILENAME_PATTERNS.search(title_txt):
            continue
        author = _strip_html(item.get("creator") or item.get("source") or "Openverse Creator")[:80]
        page_url = str(item.get("foreign_landing_url") or dl_url).strip()
        badge = format_attribution_badge(
            author=author,
            provider="openverse",
            license_code=lic_info["license_code"],
            attribution_required=lic_info["attribution_required"],
        )
        candidates.append(
            {
                "provider": "openverse",
                "source_id": f"ov_{item.get('id', uuid.uuid4().hex[:8])}",
                "title": title_txt,
                "thumbnail_url": thumb_url if is_safe_media_url(thumb_url) else dl_url,
                "download_url": dl_url,
                "page_url": page_url,
                "author": author,
                "license_code": lic_info["license_code"],
                "license_url": lic_url,
                "attribution_required": lic_info["attribution_required"],
                "attribution_badge": badge,
                "width": w,
                "height": h,
                "mime_type": "image/jpeg",
                "_priority": lic_info["priority"],
            }
        )
    return candidates[:limit]


def search_pexels_photos(
    query: str,
    *,
    limit: int = 6,
    aspect: Literal["16:9", "9:16"] = "16:9",
    client: httpx.Client | None = None,
) -> list[dict[str, Any]]:
    cfg = load_settings()
    if not cfg.pexels_api_key or not query.strip():
        return []
    orientation = "portrait" if aspect == "9:16" else "landscape"
    params = {"query": query.strip(), "orientation": orientation, "per_page": max(2, min(15, limit))}
    headers = {"Authorization": cfg.pexels_api_key, "User-Agent": USER_AGENT}
    try:
        if client is not None:
            res = client.get("https://api.pexels.com/v1/search", params=params, headers=headers, timeout=10.0)
        else:
            with httpx.Client(timeout=10.0, headers=headers) as c:
                res = c.get("https://api.pexels.com/v1/search", params=params)
        if res.status_code >= 400:
            return []
        payload = res.json()
    except (httpx.HTTPError, ValueError):
        return []

    candidates: list[dict[str, Any]] = []
    for p in payload.get("photos") or []:
        src = p.get("src") or {}
        dl_url = str(src.get("large2x") or src.get("large") or src.get("original") or "").strip()
        thumb_url = str(src.get("medium") or dl_url).strip()
        if not is_safe_media_url(dl_url):
            continue
        author = _strip_html(p.get("photographer") or "Pexels Photographer")[:80]
        title_txt = _strip_html(p.get("alt") or query)[:120]
        badge = format_attribution_badge(
            author=author,
            provider="pexels",
            license_code="Pexels License",
            attribution_required=False,
        )
        candidates.append(
            {
                "provider": "pexels",
                "source_id": f"px_{p.get('id', '')}",
                "title": title_txt,
                "thumbnail_url": thumb_url,
                "download_url": dl_url,
                "page_url": str(p.get("url") or ""),
                "author": author,
                "license_code": "Pexels License",
                "license_url": "https://www.pexels.com/license/",
                "attribution_required": False,
                "attribution_badge": badge,
                "width": int(p.get("width") or 1600),
                "height": int(p.get("height") or 900),
                "mime_type": "image/jpeg",
                "_priority": 3,
            }
        )
    return candidates[:limit]


def search_web_media(
    query: str,
    *,
    limit: int = 10,
    allow_share_alike: bool = True,
    aspect: Literal["16:9", "9:16"] = "16:9",
    providers: list[str] | None = None,
    exclude_urls: set[str] | None = None,
    client: httpx.Client | None = None,
) -> list[dict[str, Any]]:
    clean_q = query.strip()
    if not clean_q:
        return []
    wanted = set(providers or ["pexels", "wikimedia", "openverse"])
    excluded = exclude_urls or set()
    raw_items: list[dict[str, Any]] = []

    if "pexels" in wanted:
        raw_items.extend(search_pexels_photos(clean_q, limit=max(4, limit // 2), aspect=aspect, client=client))
    if "wikimedia" in wanted:
        raw_items.extend(
            search_wikimedia_images(clean_q, limit=max(6, limit), allow_share_alike=allow_share_alike, client=client)
        )
    if "openverse" in wanted and len(raw_items) < limit:
        raw_items.extend(
            search_openverse_images(clean_q, limit=max(6, limit), allow_share_alike=allow_share_alike, client=client)
        )

    tokens = [t for t in re.split(r"[^a-z0-9]+", clean_q.lower()) if len(t) >= 3]
    deduped: list[dict[str, Any]] = []
    seen: set[str] = set()
    for item in raw_items:
        dl = item["download_url"]
        pg = item["page_url"]
        if dl in seen or dl in excluded or (pg and pg in excluded):
            continue
        seen.add(dl)
        title_low = item["title"].lower()
        overlap = sum(2 for tok in tokens if tok in title_low)
        aspect_bonus = 1 if (aspect == "16:9" and item["width"] >= item["height"]) or (aspect == "9:16" and item["height"] >= item["width"]) else 0
        score = overlap + int(item.get("_priority", 1)) + aspect_bonus
        cleaned = {k: v for k, v in item.items() if not k.startswith("_")}
        deduped.append((score, cleaned))

    deduped.sort(key=lambda pair: pair[0], reverse=True)
    return [item for _, item in deduped[:limit]]


def import_web_media_asset(
    candidate: dict[str, Any],
    *,
    allow_share_alike: bool = True,
    client: httpx.Client | None = None,
) -> dict[str, Any]:
    dl_url = str(candidate.get("download_url") or "").strip()
    thumb_url = str(candidate.get("thumbnail_url") or "").strip()
    if not is_safe_media_url(dl_url):
        raise WebMediaError("URL ảnh không thuộc nguồn CDN an toàn đã kiểm duyệt.", status_code=400)

    lic_info = classify_media_license(
        str(candidate.get("license_code") or ""),
        str(candidate.get("license_url") or ""),
        allow_share_alike=allow_share_alike,
    )
    if not lic_info:
        raise WebMediaError("Giấy phép ảnh không đạt chuẩn thương mại YouTube an toàn.", status_code=400)

    cache_key = hashlib.sha256(f"web_media_v1:{dl_url}".encode("utf-8")).hexdigest()
    cached = get_ai_cache(cache_key)
    if cached and cached.get("asset_id"):
        existing = get_asset(cached["asset_id"])
        if existing and Path(existing["path"]).is_file():
            return {"asset": existing, "cached": True}

    headers = {"User-Agent": USER_AGENT}
    urls_to_try = [dl_url]
    if thumb_url and thumb_url != dl_url and is_safe_media_url(thumb_url):
        urls_to_try.append(thumb_url)

    img_bytes: bytes | None = None
    detected: tuple[str, str] | None = None
    last_err = ""
    for target_url in urls_to_try:
        try:
            if client is not None:
                res = client.get(target_url, headers=headers, follow_redirects=True, timeout=20.0)
            else:
                with httpx.Client(timeout=20.0, headers=headers) as c:
                    res = c.get(target_url, follow_redirects=True)
            if res.status_code >= 400 or not res.content:
                last_err = f"HTTP {res.status_code}"
                continue
            if len(res.content) > 20 * 1024 * 1024:
                last_err = "File vượt quá 20MB"
                continue
            det = _detect_image_mime(res.content)
            if not det:
                last_err = "Định dạng ảnh không hợp lệ"
                continue
            img_bytes = res.content
            detected = det
            break
        except httpx.HTTPError as exc:
            last_err = str(exc)

    if not img_bytes or not detected:
        raise WebMediaError(f"Không tải được ảnh tư liệu hợp lệ ({last_err or 'unknown'}).", status_code=502)

    mime_type, ext = detected
    asset_id = f"web_{uuid.uuid4().hex[:10]}"
    out_path = get_assets_dir() / f"{asset_id}{ext}"
    out_path.write_bytes(img_bytes)
    sha = hashlib.sha256(img_bytes).hexdigest()

    provider = str(candidate.get("provider") or "wikimedia")
    author = str(candidate.get("author") or "Contributor").strip()[:80]
    title = str(candidate.get("title") or "Web Evidence").strip()[:120]
    lic_code = lic_info["license_code"]
    attr_req = bool(lic_info["attribution_required"])
    badge = format_attribution_badge(
        author=author,
        provider=provider,
        license_code=lic_code,
        attribution_required=attr_req,
    )

    asset = save_asset_record(
        {
            "id": asset_id,
            "kind": "background",
            "name": title,
            "filename": f"{asset_id}{ext}",
            "mime_type": mime_type,
            "path": str(out_path),
            "sha256": sha,
            "size_bytes": len(img_bytes),
            "credit": badge,
            "license": lic_code,
            "source_url": str(candidate.get("page_url") or dl_url)[:500],
            "license_url": str(candidate.get("license_url") or "")[:300],
            "author": author,
            "attribution_required": attr_req,
            "tags": ["web_evidence", provider, lic_code.lower().replace(" ", "_")],
        }
    )
    save_ai_cache(cache_key, provider, lic_code, "web_media", {"asset_id": asset["id"]})
    return {"asset": asset, "cached": False}


# ---- Deterministic Topic / Keyword Fallback Query Builder ----

JP_VI_TO_EN_HINTS: list[tuple[tuple[str, ...], str]] = [
    (("邪馬台国", "卑弥呼", "古墳", "銅鏡", "魏志倭人伝"), "Himiko ancient Japan Kofun bronze mirror"),
    (("オペラハウス", "シドニー", "sydney"), "Sydney Opera House architecture"),
    (("計画錯誤", "締め切り", "納期", "スケジュール", "deadline"), "office deadline calendar planning clock"),
    (("カーネマン", "行動経済学", "kahneman"), "Daniel Kahneman behavioral economics"),
    (("パブロフ", "条件反射", "pavlov"), "Ivan Pavlov dog experiment laboratory"),
    (("脳", "神経", "ドーパミン", "海馬", "扁桃体", "前頭葉", "シナプス", "não", "thần kinh"), "human brain MRI neuroscience neuron"),
    (("睡眠", "不眠", "夜", "寝不足", "メラトニン", "giấc ngủ"), "sleeping bedroom night circadian clock"),
    (("電車", "通勤", "満員", "駅", "山手線", "tàu điện"), "Tokyo commuter train station"),
    (("会議", "職場", "上司", "オフィス", "残業", "công sở", "cuộc họp"), "Japanese office meeting workplace"),
    (("スマホ", "SNS", "通知", "スマートフォン"), "smartphone screen notification night"),
    (("投資", "株", "経済", "インフレ", "貯金", "tài chính"), "stock market financial chart Tokyo"),
    (("実験", "研究", "論文", "大学", "統計", "thí nghiệm"), "scientific laboratory research microscope"),
    (("カフェ", "コーヒー", "読書", "勉強"), "coffee shop notebook study"),
    (("宇宙", "地球", "惑星", "物理", "量子"), "deep space galaxy observatory telescope"),
    (("医療", "病院", "健康", "運動", "食事"), "medical clinic health stethoscope"),
]

NON_PHOTO_TEMPLATES = {
    "chapter_title",
    "cinematic_chapter_bumper",
    "phone_chat_sim",
    "three_bar_chart",
    "three_floating_cards",
    "three_brain_network",
    "three_data_globe",
    "three_kinetic_stage",
    "three_glb_showcase",
    "custom_code_scene",
}


def fallback_media_query_for_scene(scene: dict[str, Any], project: dict[str, Any]) -> str:
    explicit = str(scene.get("media_query_en") or "").strip()
    if len(explicit) >= 3:
        return explicit
    img_prompt = str(scene.get("image_prompt") or "").strip()
    if img_prompt and re.search(r"[A-Za-z]{4,}", img_prompt):
        # Extract concise English keywords without style boilerplate
        cleaned = re.sub(
            r"\b(?:anime|flat|illustration|lineart|vector|no text|studio lighting|japanese modern|clean crisp)\b",
            " ",
            img_prompt,
            flags=re.IGNORECASE,
        )
        words = [w for w in re.findall(r"[A-Za-z0-9'-]+", cleaned) if len(w) > 2]
        if len(words) >= 2:
            return " ".join(words[:6])

    blob = " ".join(
        [
            str(scene.get("title_ja") or ""),
            str(scene.get("narration_ja") or ""),
            str(scene.get("narration_vi") or ""),
            str(project.get("title") or ""),
            str(project.get("topic") or ""),
        ]
    ).lower()
    for triggers, en_query in JP_VI_TO_EN_HINTS:
        if any(t.lower() in blob for t in triggers):
            return en_query
    return "Tokyo Japan modern city science"


def _plan_queries_with_ai_if_available(
    scenes: list[dict[str, Any]],
    project: dict[str, Any],
) -> dict[str, SceneMediaPlanItem]:
    missing = [
        sc for sc in scenes
        if sc.get("template") not in NON_PHOTO_TEMPLATES and not (sc.get("media_query_en") or "").strip()
    ]
    if not missing:
        return {}
    try:
        provider = resolve_provider_for_role("storyboard")
    except GeminiError:
        return {}

    compact_rows = [
        {
            "scene_id": sc["scene_id"],
            "template": sc.get("template", ""),
            "title_ja": (sc.get("title_ja") or "")[:60],
            "narration_ja": (sc.get("narration_ja") or "")[:160],
        }
        for sc in missing[:45]
    ]
    prompt = (
        "Bạn là Biên tập viên Tư liệu Hình ảnh cho kênh YouTube Khoa học & Đời sống Nhật Bản (kiểu Vox / NHK).\n"
        "Với mỗi cảnh bên dưới, hãy tạo từ khóa tiếng Anh NGẮN GỌN, CỤ THỂ (2-5 từ, ưu tiên danh từ thực tế/địa danh/nhà khoa học/hiện tượng có ảnh thật trên Wikimedia Commons hoặc Pexels) và dòng chú thích tư liệu tiếng Nhật ngắn (`evidence_caption_ja` <= 34 ký tự).\n"
        "- Nếu cảnh là `multi_example_grid`, `experiment_versus`, hoặc `comparison_ng_ok`, hãy cung cấp thêm 1-2 truy vấn phụ khác nhau trong `secondary_queries_en`.\n"
        "- Trả về JSON khớp ProjectMediaPlanSchema:\n"
        '{"items":[{"scene_id":"s001","needs_web_photo":true,"media_query_en":"Sydney Opera House","secondary_queries_en":["construction blueprint"],"evidence_caption_ja":"シドニー・オペラハウス（建設期間16年）"}]}\n\n'
        f"Chủ đề dự án: {project.get('title')} — {project.get('topic')}\n"
        f"Danh sách cảnh:\n{json.dumps(compact_rows, ensure_ascii=False)}"
    )
    try:
        res = provider.generate_structured(
            stage="storyboard",
            prompt=prompt,
            schema_cls=ProjectMediaPlanSchema,
            bypass_cache=False,
        )
        items = (res.get("data") or {}).get("items") or []
        return {it["scene_id"]: SceneMediaPlanItem.model_validate(it) for it in items if it.get("scene_id")}
    except Exception:
        return {}


EVIDENCE_READY_TEMPLATES = {
    "documentary_evidence_card",
    "visual_example_split",
    "multi_example_grid",
    "study_paper_cutout",
    "photo_story_fullbleed",
    "widescreen_map_journey",
    "panoramic_data_dashboard",
    "split_versus_arena",
    "quote_cinematic_portrait",
    "step_roadmap_horizontal",
    "case_story_spotlight",
    "experiment_versus",
    "comparison_ng_ok",
    "quote_study",
    "timeline_journey",
    "illustrated_story",
}


def auto_enrich_project_web_media(
    project_id: str,
    *,
    allow_share_alike: bool = True,
    max_scenes: int | None = None,
    force_refresh: bool = False,
    use_ai_queries: bool = True,
    client: httpx.Client | None = None,
) -> dict[str, Any]:
    """
    Automatically hunt copyright-safe real-world photos from Wikimedia Commons / Openverse / Pexels
    and attach them (with attribution metadata & non-repeating URLs) to evidence/example scenes.
    """
    project = get_project(project_id)
    if not project:
        raise WebMediaError("Không tìm thấy dự án.", status_code=404)
    storyboard = project.get("storyboard")
    if not storyboard or not storyboard.get("scenes"):
        raise WebMediaError("Dự án chưa có Storyboard.", status_code=400)

    sb = Demo.model_validate(storyboard).model_dump()
    scenes = sb["scenes"]
    aspect: Literal["16:9", "9:16"] = "9:16" if (sb.get("aspect") or project.get("aspect")) == "9:16" else "16:9"

    ai_plan = _plan_queries_with_ai_if_available(scenes, project) if use_ai_queries else {}

    used_urls: set[str] = set()
    # Cross-project de-duplication: avoid reusing the exact same web evidence photos from the 3 most recent projects
    prior_project_urls: set[str] = set()
    for other_p in list_projects()[:6]:
        if other_p.get("id") == project_id:
            continue
        other_sb = other_p.get("storyboard") or {}
        for osc in (other_sb.get("scenes") or []):
            for oaid in [osc.get("evidence_asset_id"), *(osc.get("secondary_asset_ids") or [])]:
                if oaid:
                    oasset = get_asset(oaid)
                    if oasset and oasset.get("source_url"):
                        prior_project_urls.add(oasset["source_url"])

    # Pre-populate used_urls with already attached web assets
    for sc in scenes:
        for aid in [sc.get("evidence_asset_id"), *(sc.get("secondary_asset_ids") or [])]:
            if aid:
                existing = get_asset(aid)
                if existing and existing.get("source_url"):
                    used_urls.add(existing["source_url"])

    enriched_count = 0
    total_assets_imported = 0
    cap = max_scenes if max_scenes is not None else max(2, round(len(scenes) * 0.65))

    for idx, sc in enumerate(scenes):
        if enriched_count >= cap:
            break
        tpl = sc.get("template") or "illustrated_story"
        if tpl in NON_PHOTO_TEMPLATES:
            continue
        if tpl not in EVIDENCE_READY_TEMPLATES:
            continue
        if sc.get("evidence_asset_id") and not force_refresh:
            continue

        plan_item = ai_plan.get(sc["scene_id"])
        if plan_item and not plan_item.needs_web_photo and tpl not in {
            "documentary_evidence_card",
            "visual_example_split",
            "multi_example_grid",
            "study_paper_cutout",
            "photo_story_fullbleed",
        }:
            continue

        primary_q = (
            (plan_item.media_query_en if plan_item and plan_item.media_query_en else "")
            or str(sc.get("media_query_en") or "").strip()
            or fallback_media_query_for_scene(sc, project)
        )
        sc["media_query_en"] = primary_q[:240]
        if plan_item and plan_item.evidence_caption_ja and not sc.get("evidence_caption_ja"):
            sc["evidence_caption_ja"] = plan_item.evidence_caption_ja[:240]

        hits = search_web_media(
            primary_q,
            limit=6,
            allow_share_alike=allow_share_alike,
            aspect=aspect,
            exclude_urls=used_urls | prior_project_urls,
            client=client,
        )
        if not hits and prior_project_urls:
            hits = search_web_media(
                primary_q,
                limit=6,
                allow_share_alike=allow_share_alike,
                aspect=aspect,
                exclude_urls=used_urls,
                client=client,
            )
        if not hits and " " in primary_q:
            short_q = " ".join(primary_q.split()[:2])
            hits = search_web_media(
                short_q,
                limit=6,
                allow_share_alike=allow_share_alike,
                aspect=aspect,
                exclude_urls=used_urls,
                client=client,
            )

        imported_primary: dict[str, Any] | None = None
        for cand in hits[:3]:
            try:
                imp = import_web_media_asset(cand, allow_share_alike=allow_share_alike, client=client)
                imported_primary = imp["asset"]
                used_urls.add(cand["download_url"])
                if cand.get("page_url"):
                    used_urls.add(cand["page_url"])
                total_assets_imported += 1
                break
            except WebMediaError:
                continue

        if not imported_primary:
            continue

        sc["evidence_asset_id"] = imported_primary["id"]
        sc["evidence_credit"] = str(imported_primary.get("credit") or "")[:220]
        if not sc.get("evidence_caption_ja"):
            sc["evidence_caption_ja"] = (sc.get("title_ja") or imported_primary.get("name") or "")[:120]

        # For multi-example or A/B comparison scenes, fetch 1-2 extra distinct photos
        want_secondary = 2 if tpl == "multi_example_grid" else (1 if tpl in {"experiment_versus", "comparison_ng_ok", "split_versus_arena"} else 0)
        if want_secondary > 0:
            sec_queries = list(
                (plan_item.secondary_queries_en if plan_item and plan_item.secondary_queries_en else [])
                or sc.get("secondary_media_queries_en")
                or []
            )
            sec_ids: list[str] = []
            # First try explicit secondary queries, then fall back to remaining distinct hits from primary search
            for sq in sec_queries[:want_secondary]:
                shits = search_web_media(
                    sq,
                    limit=4,
                    allow_share_alike=allow_share_alike,
                    aspect=aspect,
                    exclude_urls=used_urls,
                    client=client,
                )
                for cand in shits[:2]:
                    try:
                        imp2 = import_web_media_asset(cand, allow_share_alike=allow_share_alike, client=client)
                        sec_ids.append(imp2["asset"]["id"])
                        used_urls.add(cand["download_url"])
                        if cand.get("page_url"):
                            used_urls.add(cand["page_url"])
                        total_assets_imported += 1
                        break
                    except WebMediaError:
                        continue
            if len(sec_ids) < want_secondary:
                for cand in hits[1:]:
                    if len(sec_ids) >= want_secondary:
                        break
                    if cand["download_url"] in used_urls:
                        continue
                    try:
                        imp2 = import_web_media_asset(cand, allow_share_alike=allow_share_alike, client=client)
                        sec_ids.append(imp2["asset"]["id"])
                        used_urls.add(cand["download_url"])
                        if cand.get("page_url"):
                            used_urls.add(cand["page_url"])
                        total_assets_imported += 1
                    except WebMediaError:
                        continue
            sc["secondary_asset_ids"] = sec_ids[:6]

        enriched_count += 1

    validated = Demo.model_validate(sb).model_dump()
    updated = update_project(project_id, {"storyboard": validated})
    return {
        "project": updated,
        "enriched_scenes": enriched_count,
        "imported_assets": total_assets_imported,
    }
