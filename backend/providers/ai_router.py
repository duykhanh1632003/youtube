from __future__ import annotations

from backend.config import AiMode, AppSettings, load_settings, resolve_configured_cli_path
from backend.prompts import Stage
from backend.providers.cli_agent import CliAgentProvider
from backend.providers.gemini import GeminiError, GeminiProvider


def stage_to_role(stage: Stage | str) -> str:
    if stage == "review":
        return "research"
    if stage == "storyboard":
        return "storyboard"
    return "script"


def resolve_mode_for_role(role: str, settings: AppSettings | None = None) -> AiMode:
    cfg = settings or load_settings()
    override = (cfg.cli_role_overrides or {}).get(role)
    if override in {"OFFLINE", "GEMINI", "AGY_CLI", "CLAUDE_CLI", "CODEX_CLI"}:
        return override
    return cfg.ai_mode


def has_active_ai_for_role(role: str = "default", settings: AppSettings | None = None) -> bool:
    cfg = settings or load_settings()
    mode = resolve_mode_for_role(role, cfg)
    if mode == "GEMINI":
        return bool(cfg.gemini_api_key)
    if mode == "AGY_CLI":
        return bool(resolve_configured_cli_path("agy", cfg))
    if mode == "CLAUDE_CLI":
        return bool(resolve_configured_cli_path("claude", cfg))
    if mode == "CODEX_CLI":
        return bool(resolve_configured_cli_path("codex", cfg))
    return False


def resolve_provider_for_role(
    role: str = "default",
    settings: AppSettings | None = None,
) -> GeminiProvider | CliAgentProvider:
    cfg = settings or load_settings()
    mode = resolve_mode_for_role(role, cfg)
    if mode == "AGY_CLI":
        return CliAgentProvider("agy", cfg)
    if mode == "CLAUDE_CLI":
        return CliAgentProvider("claude", cfg)
    if mode == "CODEX_CLI":
        return CliAgentProvider("codex", cfg)
    if mode == "GEMINI":
        return GeminiProvider(cfg, allow_override=True)
    raise GeminiError(
        "AI đang ở chế độ Offline. Vào Cài đặt → chọn Antigravity CLI (agy), Claude Code CLI, Codex CLI hoặc Gemini API.",
        status_code=400,
    )
