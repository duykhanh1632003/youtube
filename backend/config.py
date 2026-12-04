from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

ROOT = Path(__file__).resolve().parent.parent
FRONTEND_DIR = ROOT / "frontend"
DEFAULT_GEMINI_MODELS = [
    "gemini-2.5-flash",
    "gemini-2.5-pro",
    "gemini-2.0-flash",
]


def get_data_dir() -> Path:
    custom = os.environ.get("STUDIO_DATA_DIR", "").strip()
    path = Path(custom).expanduser().resolve() if custom else (ROOT / "data")
    path.mkdir(parents=True, exist_ok=True)
    return path


def get_assets_dir() -> Path:
    path = get_data_dir() / "assets"
    path.mkdir(parents=True, exist_ok=True)
    return path


def get_cache_dir() -> Path:
    path = get_data_dir() / "cache"
    path.mkdir(parents=True, exist_ok=True)
    return path


def get_exports_dir() -> Path:
    custom = os.environ.get("STUDIO_EXPORTS_DIR", "").strip()
    path = Path(custom).expanduser().resolve() if custom else (ROOT / "projects")
    path.mkdir(parents=True, exist_ok=True)
    return path


def get_db_path() -> Path:
    return get_data_dir() / "studio.db"


def get_settings_path() -> Path:
    return get_data_dir() / "settings.json"


def _parse_dotenv() -> dict[str, str]:
    env_path = ROOT / ".env"
    values: dict[str, str] = {}
    if not env_path.is_file():
        return values
    for raw_line in env_path.read_text(encoding="utf-8", errors="replace").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if (value.startswith('"') and value.endswith('"')) or (value.startswith("'") and value.endswith("'")):
            value = value[1:-1]
        if key:
            values[key] = value
    return values


def _env_value(key: str, dotenv: dict[str, str], default: str = "") -> str:
    if key in os.environ:
        return os.environ[key]
    return dotenv.get(key, default)


class AppSettings(BaseModel):
    ai_mode: Literal["OFFLINE", "GEMINI"] = "OFFLINE"
    gemini_model: str = "gemini-2.5-flash"
    gemini_api_key: str = ""
    free_cloud_enabled: bool = False
    voicevox_url: str = "http://127.0.0.1:50021"
    aivis_url: str = "http://127.0.0.1:10101"
    default_tts_engine: Literal["voicevox", "aivisspeech", "manual"] = "voicevox"
    max_daily_requests: int = Field(default=200, ge=1, le=5000)


class SettingsPatch(BaseModel):
    ai_mode: Literal["OFFLINE", "GEMINI"] | None = None
    gemini_model: str | None = None
    gemini_api_key: str | None = None
    clear_gemini_api_key: bool = False
    free_cloud_enabled: bool | None = None
    voicevox_url: str | None = None
    aivis_url: str | None = None
    default_tts_engine: Literal["voicevox", "aivisspeech", "manual"] | None = None
    max_daily_requests: int | None = Field(default=None, ge=1, le=5000)


def load_settings() -> AppSettings:
    dotenv = _parse_dotenv()
    raw_mode = _env_value("AI_MODE", dotenv, "OFFLINE").upper()
    ai_mode: Literal["OFFLINE", "GEMINI"] = "GEMINI" if raw_mode == "GEMINI" else "OFFLINE"
    max_daily_raw = _env_value("MAX_DAILY_AI_REQUESTS", dotenv, "200")
    try:
        max_daily = max(1, min(5000, int(max_daily_raw)))
    except ValueError:
        max_daily = 200
    tts_default = _env_value("DEFAULT_TTS_ENGINE", dotenv, "voicevox").lower()
    if tts_default not in {"voicevox", "aivisspeech", "manual"}:
        tts_default = "voicevox"

    base = AppSettings(
        ai_mode=ai_mode,
        gemini_model=_env_value("GEMINI_MODEL", dotenv, "gemini-2.5-flash") or "gemini-2.5-flash",
        gemini_api_key=_env_value("GEMINI_API_KEY", dotenv, "").strip(),
        free_cloud_enabled=_env_value("FREE_CLOUD_ENABLED", dotenv, "false").lower() == "true",
        voicevox_url=_env_value("VOICEVOX_URL", dotenv, "http://127.0.0.1:50021").rstrip("/"),
        aivis_url=_env_value("AIVIS_URL", dotenv, "http://127.0.0.1:10101").rstrip("/"),
        default_tts_engine=tts_default,  # type: ignore[arg-type]
        max_daily_requests=max_daily,
    )

    settings_path = get_settings_path()
    if settings_path.is_file():
        try:
            stored = json.loads(settings_path.read_text(encoding="utf-8"))
            if isinstance(stored, dict):
                merged = {**base.model_dump(), **stored}
                # Env GEMINI_API_KEY takes effect if settings has empty string
                if not merged.get("gemini_api_key") and base.gemini_api_key:
                    merged["gemini_api_key"] = base.gemini_api_key
                return AppSettings.model_validate(merged)
        except (OSError, ValueError):
            pass
    return base


def save_settings(patch: SettingsPatch) -> AppSettings:
    current = load_settings()
    data = current.model_dump()
    if patch.ai_mode is not None:
        data["ai_mode"] = patch.ai_mode
    if patch.gemini_model is not None and patch.gemini_model.strip():
        data["gemini_model"] = patch.gemini_model.strip()
    if patch.clear_gemini_api_key:
        data["gemini_api_key"] = ""
    elif patch.gemini_api_key is not None:
        trimmed = patch.gemini_api_key.strip()
        if trimmed:
            data["gemini_api_key"] = trimmed
    if patch.free_cloud_enabled is not None:
        data["free_cloud_enabled"] = patch.free_cloud_enabled
    if patch.voicevox_url is not None and patch.voicevox_url.strip():
        data["voicevox_url"] = patch.voicevox_url.strip().rstrip("/")
    if patch.aivis_url is not None and patch.aivis_url.strip():
        data["aivis_url"] = patch.aivis_url.strip().rstrip("/")
    if patch.default_tts_engine is not None:
        data["default_tts_engine"] = patch.default_tts_engine
    if patch.max_daily_requests is not None:
        data["max_daily_requests"] = patch.max_daily_requests

    updated = AppSettings.model_validate(data)
    settings_path = get_settings_path()
    settings_path.write_text(
        json.dumps(updated.model_dump(), ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return updated


def effective_ai_mode(settings: AppSettings | None = None) -> Literal["OFFLINE", "GEMINI"]:
    cfg = settings or load_settings()
    if cfg.ai_mode == "GEMINI" and cfg.gemini_api_key:
        return "GEMINI"
    return "OFFLINE"


def _mask_key(key: str) -> str | None:
    if not key:
        return None
    if len(key) <= 8:
        return "*" * len(key)
    return f"{key[:4]}...{key[-4:]}"


def public_settings(settings: AppSettings | None = None) -> dict:
    cfg = settings or load_settings()
    return {
        "ai_mode": cfg.ai_mode,
        "effective_ai_mode": effective_ai_mode(cfg),
        "gemini_model": cfg.gemini_model,
        "gemini_api_key_configured": bool(cfg.gemini_api_key),
        "gemini_api_key_hint": _mask_key(cfg.gemini_api_key),
        "free_cloud_enabled": cfg.free_cloud_enabled,
        "voicevox_url": cfg.voicevox_url,
        "aivis_url": cfg.aivis_url,
        "default_tts_engine": cfg.default_tts_engine,
        "max_daily_requests": cfg.max_daily_requests,
        "available_gemini_models": DEFAULT_GEMINI_MODELS,
    }
