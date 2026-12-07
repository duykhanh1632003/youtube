from __future__ import annotations

import base64
from datetime import datetime, timezone
import hashlib
import json
import re
import time
from typing import Any, TypeVar

import httpx
from pydantic import BaseModel, ValidationError

from backend.config import AppSettings, load_settings
from backend.db import db_conn, get_ai_cache, init_db, record_ai_usage, save_ai_cache
from backend.prompts import Stage, build_repair_prompt

T = TypeVar("T", bound=BaseModel)

GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta"


class GeminiError(RuntimeError):
    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.status_code = status_code


def _extract_json_text(raw: str) -> str:
    text = raw.strip()
    fenced = re.match(r"^```(?:json)?\s*([\s\S]*?)\s*```$", text, re.IGNORECASE)
    if fenced:
        return fenced.group(1).strip()
    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end != -1 and end > start:
        return text[start:end + 1]
    return text


def _today_requests_count() -> int:
    init_db()
    day = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    with db_conn() as conn:
        row = conn.execute(
            "SELECT COUNT(*) AS cnt FROM ai_usage WHERE day_utc = ? AND cached = 0 AND provider = 'gemini'",
            (day,),
        ).fetchone()
        return int(row["cnt"]) if row else 0


class GeminiProvider:
    def __init__(self, settings: AppSettings | None = None, client: httpx.Client | None = None, allow_override: bool = False):
        self.settings = settings or load_settings()
        self._external_client = client
        self._allow_override = allow_override

    def _require_ready(self) -> None:
        if self.settings.ai_mode != "GEMINI" and not self._allow_override:
            raise GeminiError(
                "AI đang ở chế độ Offline. Vào Cài đặt → bật chế độ Gemini và nhập API key (hoặc dùng Copy/Paste Prompt miễn phí).",
                status_code=400,
            )
        if not self.settings.gemini_api_key:
            raise GeminiError(
                "Chưa cấu hình GEMINI_API_KEY. Hãy nhập API key trong Cài đặt hoặc file .env.",
                status_code=400,
            )
        if _today_requests_count() >= self.settings.max_daily_requests:
            raise GeminiError(
                f"Đã chạm giới hạn an toàn {self.settings.max_daily_requests} request/ngày. Bạn có thể tăng giới hạn trong Cài đặt hoặc dùng Copy/Paste Prompt.",
                status_code=429,
            )

    def _call_generate(
        self,
        prompt: str,
        temperature: float = 0.35,
        images: list[tuple[str, bytes]] | None = None,
    ) -> tuple[str, int, int]:
        model = self.settings.gemini_model
        url = f"{GEMINI_API_BASE}/models/{model}:generateContent"
        headers = {
            "Content-Type": "application/json",
            "x-goog-api-key": self.settings.gemini_api_key,
        }
        parts: list[dict[str, Any]] = [{"text": prompt}]
        for mime, img_bytes in (images or []):
            parts.append(
                {
                    "inline_data": {
                        "mime_type": mime,
                        "data": base64.b64encode(img_bytes).decode("ascii"),
                    }
                }
            )
        body = {
            "contents": [{"role": "user", "parts": parts}],
            "generationConfig": {
                "responseMimeType": "application/json",
                "temperature": temperature,
            },
        }

        def do_post(client: httpx.Client) -> httpx.Response:
            return client.post(url, headers=headers, json=body)

        attempts = 0
        last_error = ""
        while attempts <= 2:
            attempts += 1
            try:
                if self._external_client is not None:
                    response = do_post(self._external_client)
                else:
                    with httpx.Client(timeout=90.0) as client:
                        response = do_post(client)
            except httpx.TimeoutException as exc:
                record_ai_usage("gemini", model, "generate", 0, 0, False, "timeout")
                raise GeminiError("Gemini API quá thời gian chờ (timeout). Hãy thử lại sau vài giây.", status_code=504) from exc
            except httpx.HTTPError as exc:
                record_ai_usage("gemini", model, "generate", 0, 0, False, "network_error")
                raise GeminiError(f"Lỗi kết nối tới Gemini API: {exc}", status_code=502) from exc

            if response.status_code in (401, 403):
                record_ai_usage("gemini", model, "generate", 0, 0, False, f"http_{response.status_code}")
                raise GeminiError(
                    "GEMINI_API_KEY không hợp lệ hoặc chưa được cấp quyền truy cập model này (401/403). Kiểm tra lại key trong Cài đặt.",
                    status_code=401,
                )
            if response.status_code == 429:
                retry_after = response.headers.get("Retry-After", "1")
                try:
                    wait_sec = min(4.0, max(0.2, float(retry_after)))
                except ValueError:
                    wait_sec = 1.0 * attempts
                last_error = "Gemini đang giới hạn tốc độ / quota (429)."
                if attempts <= 2:
                    time.sleep(wait_sec)
                    continue
                record_ai_usage("gemini", model, "generate", 0, 0, False, "rate_limited")
                raise GeminiError(
                    "Gemini báo vượt quota/tốc độ (429). Hãy đợi ít phút hoặc dùng tab Copy/Paste Prompt miễn phí.",
                    status_code=429,
                )
            if response.status_code >= 400:
                detail = response.text[:300]
                record_ai_usage("gemini", model, "generate", 0, 0, False, f"http_{response.status_code}")
                raise GeminiError(f"Gemini trả lỗi HTTP {response.status_code}: {detail}", status_code=502)

            payload = response.json()
            candidates = payload.get("candidates") or []
            if not candidates:
                raise GeminiError("Gemini không trả về nội dung nào (có thể bị bộ lọc an toàn chặn).", status_code=502)
            resp_parts = candidates[0].get("content", {}).get("parts") or []
            text = "".join(part.get("text", "") for part in resp_parts if isinstance(part, dict))
            usage = payload.get("usageMetadata") or {}
            in_tok = int(usage.get("promptTokenCount") or 0)
            out_tok = int(usage.get("candidatesTokenCount") or 0)
            return text, in_tok, out_tok

        raise GeminiError(last_error or "Không gọi được Gemini.", status_code=429)

    def generate_structured(
        self,
        *,
        stage: Stage,
        prompt: str,
        schema_cls: type[T],
        bypass_cache: bool = False,
    ) -> dict[str, Any]:
        return self.generate_structured_multimodal(
            stage=stage,
            prompt=prompt,
            schema_cls=schema_cls,
            images=None,
            bypass_cache=bypass_cache,
        )

    def generate_structured_multimodal(
        self,
        *,
        stage: Stage,
        prompt: str,
        schema_cls: type[T],
        images: list[tuple[str, bytes]] | None = None,
        bypass_cache: bool = False,
    ) -> dict[str, Any]:
        self._require_ready()
        img_hashes = [hashlib.sha256(b).hexdigest()[:16] for _, b in (images or [])]
        cache_key = hashlib.sha256(
            json.dumps(
                {
                    "provider": "gemini",
                    "model": self.settings.gemini_model,
                    "stage": stage,
                    "prompt": prompt,
                    "images": img_hashes,
                    "schema": schema_cls.__name__,
                },
                sort_keys=True,
                ensure_ascii=False,
            ).encode("utf-8")
        ).hexdigest()

        if not bypass_cache:
            cached = get_ai_cache(cache_key)
            if cached is not None:
                validated = schema_cls.model_validate(cached)
                record_ai_usage("gemini", self.settings.gemini_model, stage, 0, 0, True, "ok")
                return {
                    "data": validated.model_dump(),
                    "cached": True,
                    "model": self.settings.gemini_model,
                    "input_tokens": 0,
                    "output_tokens": 0,
                }

        raw_text, in_tok, out_tok = self._call_generate(prompt, images=images)
        extracted = _extract_json_text(raw_text)
        try:
            parsed = json.loads(extracted)
            validated = schema_cls.model_validate(parsed)
        except (ValueError, ValidationError) as first_err:
            repair_prompt = build_repair_prompt(stage, extracted, str(first_err))
            raw_repair, r_in, r_out = self._call_generate(repair_prompt, temperature=0.1)
            in_tok += r_in
            out_tok += r_out
            try:
                parsed2 = json.loads(_extract_json_text(raw_repair))
                validated = schema_cls.model_validate(parsed2)
            except (ValueError, ValidationError) as second_err:
                record_ai_usage("gemini", self.settings.gemini_model, stage, in_tok, out_tok, False, "invalid_schema")
                raise GeminiError(f"Output từ Gemini chưa khớp schema ({second_err})", status_code=422) from second_err

        data = validated.model_dump()
        save_ai_cache(cache_key, "gemini", self.settings.gemini_model, stage, data)
        record_ai_usage("gemini", self.settings.gemini_model, stage, in_tok, out_tok, False, "ok")
        return {
            "data": data,
            "cached": False,
            "model": self.settings.gemini_model,
            "input_tokens": in_tok,
            "output_tokens": out_tok,
        }

    def test_connection(self) -> dict[str, Any]:
        if not self.settings.gemini_api_key:
            return {
                "ok": False,
                "models": [],
                "active_model": self.settings.gemini_model,
                "message": "Chưa có GEMINI_API_KEY. Hãy dán key rồi lưu cài đặt trước khi kiểm tra.",
            }
        url = f"{GEMINI_API_BASE}/models"
        headers = {"x-goog-api-key": self.settings.gemini_api_key}
        try:
            if self._external_client is not None:
                response = self._external_client.get(url, headers=headers)
            else:
                with httpx.Client(timeout=15.0) as client:
                    response = client.get(url, headers=headers)
        except httpx.HTTPError as exc:
            return {
                "ok": False,
                "models": [],
                "active_model": self.settings.gemini_model,
                "message": f"Không kết nối được tới Gemini API: {exc}",
            }

        if response.status_code in (401, 403):
            return {
                "ok": False,
                "models": [],
                "active_model": self.settings.gemini_model,
                "message": "API key không hợp lệ hoặc bị từ chối (401/403).",
            }
        if response.status_code >= 400:
            return {
                "ok": False,
                "models": [],
                "active_model": self.settings.gemini_model,
                "message": f"Gemini trả lỗi HTTP {response.status_code}.",
            }
        data = response.json()
        models = []
        for item in data.get("models", []):
            name = str(item.get("name", "")).removeprefix("models/")
            methods = item.get("supportedGenerationMethods") or []
            if name.startswith("gemini-") and "generateContent" in methods:
                models.append(name)
        return {
            "ok": True,
            "models": models[:25],
            "active_model": self.settings.gemini_model,
            "message": f"Kết nối Gemini thành công! Phát hiện {len(models)} model khả dụng.",
        }
