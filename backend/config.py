from __future__ import annotations

import glob
import json
import os
import shutil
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
DEFAULT_GEMINI_IMAGE_MODELS = [
    "gemini-2.5-flash-image",
    "imagen-3.0-generate-002",
]
DEFAULT_GEMINI_VIDEO_MODELS = [
    "veo-2.0-generate-001",
    "veo-3.0-generate-preview",
    "veo-3.0-fast-generate-preview",
]
DEFAULT_GEMINI_TTS_VOICES = [
    "Kore",
    "Aoede",
    "Puck",
    "Charon",
    "Fenrir",
    "Leda",
]
DEFAULT_FAL_VIDEO_MODELS = [
    "fal-ai/wan/v2.2-a14b/image-to-video",
    "fal-ai/kling-video/v2.1/standard/image-to-video",
    "fal-ai/ltx-video",
    "fal-ai/live-portrait",
    "fal-ai/musetalk",
]
AiMode = Literal["OFFLINE", "GEMINI", "AGY_CLI", "CLAUDE_CLI", "CODEX_CLI"]
CliKind = Literal["agy", "claude", "codex"]
AgyEffort = Literal["low", "medium", "high", "xhigh", "max"]
DEFAULT_AGENT_ROLES = ["research", "script", "storyboard", "rewrite", "code_scene"]
DEFAULT_AGY_EFFORTS = ["low", "medium", "high", "xhigh", "max"]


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
    ai_mode: AiMode = "OFFLINE"
    gemini_model: str = "gemini-2.5-flash"
    gemini_api_key: str = ""
    agy_cli_path: str = ""
    agy_model: str = ""
    agy_effort: AgyEffort = "medium"
    claude_cli_path: str = ""
    claude_model: str = ""
    codex_cli_path: str = ""
    codex_model: str = ""
    cli_role_overrides: dict[str, AiMode] = Field(default_factory=dict)
    gemini_image_model: str = "gemini-2.5-flash-image"
    gemini_video_model: str = "veo-2.0-generate-001"
    gemini_tts_model: str = "gemini-2.5-flash-preview-tts"
    gemini_tts_voice: str = "Kore"
    youtube_api_key: str = ""
    pexels_api_key: str = ""
    comfyui_url: str = ""
    comfyui_workflow: str = "wan2_i2v"
    fal_api_key: str = ""
    fal_video_model: str = "fal-ai/wan/v2.2-a14b/image-to-video"
    elevenlabs_api_key: str = ""
    elevenlabs_voice_id: str = ""
    free_cloud_enabled: bool = False
    voicevox_url: str = "http://127.0.0.1:50021"
    aivis_url: str = "http://127.0.0.1:10101"
    default_tts_engine: Literal["edge_tts", "voicevox", "aivisspeech", "gemini_tts", "elevenlabs", "macos_say", "manual"] = "edge_tts"
    max_daily_requests: int = Field(default=200, ge=1, le=5000)
    render_concurrency: int = Field(default=2, ge=1, le=4)


class SettingsPatch(BaseModel):
    ai_mode: AiMode | None = None
    gemini_model: str | None = None
    gemini_api_key: str | None = None
    clear_gemini_api_key: bool = False
    agy_cli_path: str | None = None
    agy_model: str | None = None
    agy_effort: AgyEffort | None = None
    claude_cli_path: str | None = None
    claude_model: str | None = None
    codex_cli_path: str | None = None
    codex_model: str | None = None
    cli_role_overrides: dict[str, AiMode] | None = None
    gemini_image_model: str | None = None
    gemini_video_model: str | None = None
    gemini_tts_model: str | None = None
    gemini_tts_voice: str | None = None
    youtube_api_key: str | None = None
    clear_youtube_api_key: bool = False
    pexels_api_key: str | None = None
    clear_pexels_api_key: bool = False
    comfyui_url: str | None = None
    comfyui_workflow: str | None = None
    fal_api_key: str | None = None
    clear_fal_api_key: bool = False
    fal_video_model: str | None = None
    elevenlabs_api_key: str | None = None
    clear_elevenlabs_api_key: bool = False
    elevenlabs_voice_id: str | None = None
    free_cloud_enabled: bool | None = None
    voicevox_url: str | None = None
    aivis_url: str | None = None
    default_tts_engine: Literal["edge_tts", "voicevox", "aivisspeech", "gemini_tts", "elevenlabs", "macos_say", "manual"] | None = None
    max_daily_requests: int | None = Field(default=None, ge=1, le=5000)
    render_concurrency: int | None = Field(default=None, ge=1, le=4)


def load_settings() -> AppSettings:
    dotenv = _parse_dotenv()
    raw_mode = _env_value("AI_MODE", dotenv, "OFFLINE").upper()
    ai_mode: AiMode = (
        raw_mode  # type: ignore[assignment]
        if raw_mode in {"OFFLINE", "GEMINI", "AGY_CLI", "CLAUDE_CLI", "CODEX_CLI"}
        else "OFFLINE"
    )
    raw_effort = _env_value("AGY_EFFORT", dotenv, "medium").lower()
    agy_effort: AgyEffort = (
        raw_effort  # type: ignore[assignment]
        if raw_effort in {"low", "medium", "high", "xhigh", "max"}
        else "medium"
    )
    max_daily_raw = _env_value("MAX_DAILY_AI_REQUESTS", dotenv, "200")
    try:
        max_daily = max(1, min(5000, int(max_daily_raw)))
    except ValueError:
        max_daily = 200
    try:
        render_conc = max(1, min(4, int(_env_value("RENDER_CONCURRENCY", dotenv, "2"))))
    except ValueError:
        render_conc = 2
    tts_default = _env_value("DEFAULT_TTS_ENGINE", dotenv, "edge_tts").lower()
    if tts_default not in {"edge_tts", "voicevox", "aivisspeech", "gemini_tts", "elevenlabs", "macos_say", "manual"}:
        tts_default = "edge_tts"

    base = AppSettings(
        ai_mode=ai_mode,
        gemini_model=_env_value("GEMINI_MODEL", dotenv, "gemini-2.5-flash") or "gemini-2.5-flash",
        gemini_api_key=_env_value("GEMINI_API_KEY", dotenv, "").strip(),
        agy_cli_path=_env_value("AGY_CLI_PATH", dotenv, "").strip(),
        agy_model=_env_value("AGY_MODEL", dotenv, "").strip(),
        agy_effort=agy_effort,
        claude_cli_path=_env_value("CLAUDE_CLI_PATH", dotenv, "").strip(),
        claude_model=_env_value("CLAUDE_MODEL", dotenv, "").strip(),
        codex_cli_path=_env_value("CODEX_CLI_PATH", dotenv, "").strip(),
        codex_model=_env_value("CODEX_MODEL", dotenv, "").strip(),
        gemini_image_model=_env_value("GEMINI_IMAGE_MODEL", dotenv, "gemini-2.5-flash-image") or "gemini-2.5-flash-image",
        gemini_video_model=_env_value("GEMINI_VIDEO_MODEL", dotenv, "veo-2.0-generate-001") or "veo-2.0-generate-001",
        gemini_tts_model=_env_value("GEMINI_TTS_MODEL", dotenv, "gemini-2.5-flash-preview-tts") or "gemini-2.5-flash-preview-tts",
        gemini_tts_voice=_env_value("GEMINI_TTS_VOICE", dotenv, "Kore") or "Kore",
        youtube_api_key=_env_value("YOUTUBE_API_KEY", dotenv, "").strip(),
        pexels_api_key=_env_value("PEXELS_API_KEY", dotenv, "").strip(),
        comfyui_url=_env_value("COMFYUI_URL", dotenv, "").strip().rstrip("/"),
        comfyui_workflow=_env_value("COMFYUI_WORKFLOW", dotenv, "wan2_i2v") or "wan2_i2v",
        fal_api_key=_env_value("FAL_API_KEY", dotenv, "").strip(),
        fal_video_model=_env_value("FAL_VIDEO_MODEL", dotenv, "fal-ai/wan/v2.2-a14b/image-to-video") or "fal-ai/wan/v2.2-a14b/image-to-video",
        elevenlabs_api_key=_env_value("ELEVENLABS_API_KEY", dotenv, "").strip(),
        elevenlabs_voice_id=_env_value("ELEVENLABS_VOICE_ID", dotenv, "").strip(),
        free_cloud_enabled=_env_value("FREE_CLOUD_ENABLED", dotenv, "false").lower() == "true",
        voicevox_url=_env_value("VOICEVOX_URL", dotenv, "http://127.0.0.1:50021").rstrip("/"),
        aivis_url=_env_value("AIVIS_URL", dotenv, "http://127.0.0.1:10101").rstrip("/"),
        default_tts_engine=tts_default,  # type: ignore[arg-type]
        max_daily_requests=max_daily,
        render_concurrency=render_conc,
    )

    settings_path = get_settings_path()
    if settings_path.is_file():
        try:
            stored = json.loads(settings_path.read_text(encoding="utf-8"))
            if isinstance(stored, dict):
                merged = {**base.model_dump(), **stored}
                for key_field in ("gemini_api_key", "youtube_api_key", "pexels_api_key", "fal_api_key", "elevenlabs_api_key"):
                    if not merged.get(key_field) and getattr(base, key_field):
                        merged[key_field] = getattr(base, key_field)
                return AppSettings.model_validate(merged)
        except (OSError, ValueError):
            pass
    return base


def save_settings(patch: SettingsPatch) -> AppSettings:
    current = load_settings()
    data = current.model_dump()
    if patch.ai_mode is not None:
        data["ai_mode"] = patch.ai_mode
    for str_field in ("gemini_model", "gemini_image_model", "gemini_video_model", "gemini_tts_model", "gemini_tts_voice", "comfyui_workflow", "fal_video_model", "elevenlabs_voice_id"):
        val = getattr(patch, str_field)
        if val is not None and val.strip():
            data[str_field] = val.strip()

    for optional_cli_field in ("agy_cli_path", "agy_model", "claude_cli_path", "claude_model", "codex_cli_path", "codex_model"):
        val = getattr(patch, optional_cli_field)
        if val is not None:
            data[optional_cli_field] = val.strip()

    if patch.agy_effort is not None:
        data["agy_effort"] = patch.agy_effort
    if patch.cli_role_overrides is not None:
        cleaned: dict[str, str] = {}
        for role_key, mode_val in patch.cli_role_overrides.items():
            if role_key in DEFAULT_AGENT_ROLES and mode_val in {"OFFLINE", "GEMINI", "AGY_CLI", "CLAUDE_CLI", "CODEX_CLI"}:
                cleaned[role_key] = mode_val
        data["cli_role_overrides"] = cleaned

    for key_field, clear_flag in (
        ("gemini_api_key", patch.clear_gemini_api_key),
        ("youtube_api_key", patch.clear_youtube_api_key),
        ("pexels_api_key", patch.clear_pexels_api_key),
        ("fal_api_key", patch.clear_fal_api_key),
        ("elevenlabs_api_key", patch.clear_elevenlabs_api_key),
    ):
        if clear_flag:
            data[key_field] = ""
        else:
            val = getattr(patch, key_field)
            if val is not None and val.strip():
                data[key_field] = val.strip()

    if patch.comfyui_url is not None:
        data["comfyui_url"] = patch.comfyui_url.strip().rstrip("/")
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
    if patch.render_concurrency is not None:
        data["render_concurrency"] = patch.render_concurrency

    updated = AppSettings.model_validate(data)
    settings_path = get_settings_path()
    settings_path.write_text(
        json.dumps(updated.model_dump(), ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return updated


def resolve_configured_cli_path(cli_kind: CliKind, settings: AppSettings | None = None) -> str | None:
    cfg = settings or load_settings()
    custom_map = {
        "agy": cfg.agy_cli_path,
        "claude": cfg.claude_cli_path,
        "codex": cfg.codex_cli_path,
    }
    custom = custom_map.get(cli_kind, "").strip()
    if custom:
        candidate = Path(custom).expanduser()
        if candidate.is_file() and os.access(candidate, os.X_OK):
            return str(candidate)
        found_custom = shutil.which(custom)
        if found_custom:
            return found_custom
        return None
    found = shutil.which(cli_kind)
    if found:
        return found
    for fallback_dir in ("/usr/local/bin", "/opt/homebrew/bin", str(Path.home() / ".local" / "bin")):
        candidate = Path(fallback_dir) / cli_kind
        if candidate.is_file() and os.access(candidate, os.X_OK):
            return str(candidate)
    if cli_kind == "claude":
        home = Path.home()
        claude_globs = [
            str(home / ".claude" / "local" / "claude"),
            str(home / ".claude" / "local" / "node_modules" / ".bin" / "claude"),
            str(home / ".vscode" / "extensions" / "anthropic.claude-code-*" / "resources" / "native-binary" / "claude"),
            str(home / ".cursor" / "extensions" / "anthropic.claude-code-*" / "resources" / "native-binary" / "claude"),
            str(home / ".antigravity*" / "extensions" / "anthropic.claude-code-*" / "resources" / "native-binary" / "claude"),
            str(home / "Library" / "Application Support" / "Claude" / "claude-code" / "*" / "claude"),
            str(home / ".npm-global" / "bin" / "claude"),
            str(home / ".volta" / "bin" / "claude"),
            str(home / ".bun" / "bin" / "claude"),
        ]
        found_candidates: list[Path] = []
        for pattern in claude_globs:
            for hit in glob.glob(pattern):
                p = Path(hit)
                if p.is_file() and os.access(p, os.X_OK):
                    found_candidates.append(p)
        if found_candidates:
            found_candidates.sort(key=lambda p: p.stat().st_mtime, reverse=True)
            return str(found_candidates[0])
    return None


def effective_ai_mode(settings: AppSettings | None = None) -> AiMode:
    cfg = settings or load_settings()
    if cfg.ai_mode == "GEMINI":
        return "GEMINI" if cfg.gemini_api_key else "OFFLINE"
    if cfg.ai_mode == "AGY_CLI":
        return "AGY_CLI" if resolve_configured_cli_path("agy", cfg) else "OFFLINE"
    if cfg.ai_mode == "CLAUDE_CLI":
        return "CLAUDE_CLI" if resolve_configured_cli_path("claude", cfg) else "OFFLINE"
    if cfg.ai_mode == "CODEX_CLI":
        return "CODEX_CLI" if resolve_configured_cli_path("codex", cfg) else "OFFLINE"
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
        "agy_cli_path": cfg.agy_cli_path,
        "agy_model": cfg.agy_model,
        "agy_effort": cfg.agy_effort,
        "claude_cli_path": cfg.claude_cli_path,
        "claude_model": cfg.claude_model,
        "codex_cli_path": cfg.codex_cli_path,
        "codex_model": cfg.codex_model,
        "cli_role_overrides": cfg.cli_role_overrides,
        "available_agent_roles": DEFAULT_AGENT_ROLES,
        "available_agy_efforts": DEFAULT_AGY_EFFORTS,
        "gemini_image_model": cfg.gemini_image_model,
        "gemini_video_model": cfg.gemini_video_model,
        "gemini_tts_model": cfg.gemini_tts_model,
        "gemini_tts_voice": cfg.gemini_tts_voice,
        "youtube_api_key_configured": bool(cfg.youtube_api_key),
        "youtube_api_key_hint": _mask_key(cfg.youtube_api_key),
        "pexels_api_key_configured": bool(cfg.pexels_api_key),
        "pexels_api_key_hint": _mask_key(cfg.pexels_api_key),
        "comfyui_url": cfg.comfyui_url,
        "comfyui_workflow": cfg.comfyui_workflow,
        "fal_api_key_configured": bool(cfg.fal_api_key),
        "fal_api_key_hint": _mask_key(cfg.fal_api_key),
        "fal_video_model": cfg.fal_video_model,
        "elevenlabs_api_key_configured": bool(cfg.elevenlabs_api_key),
        "elevenlabs_api_key_hint": _mask_key(cfg.elevenlabs_api_key),
        "elevenlabs_voice_id": cfg.elevenlabs_voice_id,
        "free_cloud_enabled": cfg.free_cloud_enabled,
        "voicevox_url": cfg.voicevox_url,
        "aivis_url": cfg.aivis_url,
        "default_tts_engine": cfg.default_tts_engine,
        "max_daily_requests": cfg.max_daily_requests,
        "render_concurrency": cfg.render_concurrency,
        "available_gemini_models": DEFAULT_GEMINI_MODELS,
        "available_gemini_image_models": DEFAULT_GEMINI_IMAGE_MODELS,
        "available_gemini_video_models": DEFAULT_GEMINI_VIDEO_MODELS,
        "available_gemini_tts_voices": DEFAULT_GEMINI_TTS_VOICES,
        "available_fal_video_models": DEFAULT_FAL_VIDEO_MODELS,
    }
