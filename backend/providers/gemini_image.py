from __future__ import annotations

import base64
import hashlib
import json
from typing import Any, Literal
import uuid

import httpx

from backend.config import AppSettings, get_assets_dir, load_settings
from backend.db import get_ai_cache, record_ai_usage, save_ai_cache, save_asset_record
from backend.providers.gemini import GEMINI_API_BASE, GeminiError, _today_requests_count


def generate_image_asset(
    *,
    prompt: str,
    style_bible: str = "",
    aspect: Literal["16:9", "9:16"] = "16:9",
    kind: Literal["background", "tachie"] = "background",
    name: str = "AI Illustration",
    settings: AppSettings | None = None,
    client: httpx.Client | None = None,
    bypass_cache: bool = False,
) -> dict[str, Any]:
    cfg = settings or load_settings()
    if cfg.ai_mode != "GEMINI" or not cfg.gemini_api_key:
        raise GeminiError("Cần bật chế độ Gemini và gắn GEMINI_API_KEY trong Cài đặt để tạo ảnh AI.", status_code=400)
    if _today_requests_count() >= cfg.max_daily_requests:
        raise GeminiError(f"Đã đạt giới hạn {cfg.max_daily_requests} request/ngày.", status_code=429)

    clean_prompt = prompt.strip()
    if not clean_prompt:
        raise GeminiError("Cần nhập mô tả (image_prompt) để tạo ảnh.", status_code=400)

    style_prefix = f"{style_bible.strip()}. " if style_bible.strip() else ""
    framing = "9:16 vertical mobile composition" if aspect == "9:16" else "16:9 widescreen composition"
    kind_hint = (
        "Single expressive Japanese anime character portrait upper body on clean solid pure white background for cutout"
        if kind == "tachie"
        else f"{framing}, cinematic environmental background art"
    )
    full_prompt = f"{style_prefix}{kind_hint}. {clean_prompt}. No text, no subtitles, no watermark."

    model = cfg.gemini_image_model or "gemini-2.5-flash-image"
    cache_key = hashlib.sha256(
        json.dumps({"provider": "gemini_image", "model": model, "prompt": full_prompt, "kind": kind}, sort_keys=True).encode("utf-8")
    ).hexdigest()

    if not bypass_cache:
        cached = get_ai_cache(cache_key)
        if cached and cached.get("asset_id"):
            from backend.db import get_asset
            existing = get_asset(cached["asset_id"])
            if existing:
                record_ai_usage("gemini", model, "image", 0, 0, True, "ok")
                return {"asset": existing, "cached": True, "model": model}

    headers = {
        "Content-Type": "application/json",
        "x-goog-api-key": cfg.gemini_api_key,
    }

    def _post(c: httpx.Client) -> tuple[bytes, str]:
        if model.startswith("imagen-"):
            url = f"{GEMINI_API_BASE}/models/{model}:predict"
            body = {
                "instances": [{"prompt": full_prompt}],
                "parameters": {"sampleCount": 1, "aspectRatio": "9:16" if aspect == "9:16" else "16:9"},
            }
            res = c.post(url, headers=headers, json=body, timeout=90.0)
            if res.status_code in (401, 403):
                raise GeminiError("GEMINI_API_KEY không hợp lệ hoặc chưa mở quyền Imagen.", status_code=401)
            if res.status_code >= 400:
                raise GeminiError(f"Gemini Imagen lỗi HTTP {res.status_code}: {res.text[:250]}", status_code=502)
            preds = res.json().get("predictions") or []
            if not preds or not preds[0].get("bytesBase64Encoded"):
                raise GeminiError("Imagen không trả về dữ liệu ảnh.", status_code=502)
            b64 = preds[0]["bytesBase64Encoded"]
            mime = preds[0].get("mimeType", "image/png")
            return base64.b64decode(b64), mime

        url = f"{GEMINI_API_BASE}/models/{model}:generateContent"
        body = {
            "contents": [{"role": "user", "parts": [{"text": full_prompt}]}],
            "generationConfig": {"responseModalities": ["IMAGE", "TEXT"]},
        }
        res = c.post(url, headers=headers, json=body, timeout=90.0)
        if res.status_code in (401, 403):
            raise GeminiError("GEMINI_API_KEY không hợp lệ hoặc bị từ chối.", status_code=401)
        if res.status_code == 429:
            raise GeminiError("Gemini Image đang chạm quota (429). Bạn có thể thử lại sau hoặc tải ảnh thủ công.", status_code=429)
        if res.status_code >= 400:
            raise GeminiError(f"Gemini Image lỗi HTTP {res.status_code}: {res.text[:250]}", status_code=502)
        candidates = res.json().get("candidates") or []
        for cand in candidates:
            for part in (cand.get("content", {}).get("parts") or []):
                inline = part.get("inlineData") or part.get("inline_data")
                if inline and inline.get("data"):
                    return base64.b64decode(inline["data"]), inline.get("mimeType", "image/png")
        raise GeminiError("Model Gemini Image không trả về ảnh (có thể model chưa hỗ trợ IMAGE output trên region/tier này).", status_code=502)

    try:
        if client is not None:
            img_bytes, mime = _post(client)
        else:
            with httpx.Client(timeout=90.0) as c:
                img_bytes, mime = _post(c)
    except httpx.HTTPError as exc:
        raise GeminiError(f"Lỗi kết nối Gemini Image: {exc}", status_code=502) from exc

    ext = ".jpg" if "jpeg" in mime else ".webp" if "webp" in mime else ".png"
    asset_id = f"ast_{uuid.uuid4().hex[:10]}"
    out_path = get_assets_dir() / f"{asset_id}{ext}"
    out_path.write_bytes(img_bytes)
    sha = hashlib.sha256(img_bytes).hexdigest()
    asset = save_asset_record(
        {
            "id": asset_id,
            "kind": kind,
            "name": name[:120],
            "filename": f"{asset_id}{ext}",
            "mime_type": mime,
            "path": str(out_path),
            "sha256": sha,
            "size_bytes": len(img_bytes),
            "credit": f"AI Generated ({model})",
            "license": "ai-generated",
            "tags": ["ai-gen", kind],
        }
    )
    save_ai_cache(cache_key, "gemini", model, "image", {"asset_id": asset_id})
    record_ai_usage("gemini", model, "image", 0, 0, False, "ok")
    return {"asset": asset, "cached": False, "model": model}
