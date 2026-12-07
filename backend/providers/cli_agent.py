from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time
from typing import Any, Callable, TypeVar

from pydantic import BaseModel, ValidationError

from backend.config import AppSettings, CliKind, load_settings, resolve_configured_cli_path
from backend.db import db_conn, get_ai_cache, init_db, record_ai_usage, save_ai_cache
from backend.prompts import Stage, build_repair_prompt
from backend.providers.gemini import GeminiError, _extract_json_text

T = TypeVar("T", bound=BaseModel)

CLI_METADATA: dict[CliKind, dict[str, str]] = {
    "agy": {
        "mode": "AGY_CLI",
        "label": "Antigravity CLI (agy)",
        "install_hint": "Cài đặt Antigravity CLI (`agy`) và đăng nhập tài khoản trước khi bật.",
    },
    "claude": {
        "mode": "CLAUDE_CLI",
        "label": "Claude Code CLI (claude)",
        "install_hint": "Cài đặt qua: npm install -g @anthropic-ai/claude-code && claude login",
    },
    "codex": {
        "mode": "CODEX_CLI",
        "label": "Codex CLI (codex)",
        "install_hint": "Cài đặt Codex CLI và đăng nhập tài khoản ChatGPT/OpenAI trước khi bật.",
    },
}


class CliAgentError(GeminiError):
    """Error raised by CLI agent backends; subclasses GeminiError for uniform HTTP handling."""


def resolve_cli_binary(cli_kind: CliKind, settings: AppSettings | None = None) -> str | None:
    return resolve_configured_cli_path(cli_kind, settings)


def _probe_version(bin_path: str) -> str:
    try:
        proc = subprocess.run(
            [bin_path, "--version"],
            check=False,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            timeout=2.0,
        )
        raw = (proc.stdout or proc.stderr or "").strip().splitlines()
        return raw[0].strip()[:80] if raw else ""
    except (OSError, subprocess.TimeoutExpired):
        return ""


_AGY_FALLBACK_MODELS: list[dict[str, str]] = [
    {"id": "gemini-4-neon-high", "label": "Gemini 4 Neon (High)"},
    {"id": "gemini-4-neon-xhigh", "label": "Gemini 4 Neon (XHigh)"},
    {"id": "gemini-4-neon-medium", "label": "Gemini 4 Neon (Medium)"},
    {"id": "gemini-4-neon-low", "label": "Gemini 4 Neon (Low)"},
    {"id": "gemini-4-carbon-medium", "label": "Gemini 4 Carbon (Medium)"},
    {"id": "gemini-4-carbon-high", "label": "Gemini 4 Carbon (High)"},
    {"id": "gemini-4-carbon-low", "label": "Gemini 4 Carbon (Low)"},
    {"id": "gemini-4-hydrogen-high", "label": "Gemini 4 Hydrogen (High)"},
    {"id": "gemini-4-hydrogen-xhigh", "label": "Gemini 4 Hydrogen (XHigh)"},
    {"id": "gemini-4-hydrogen-medium", "label": "Gemini 4 Hydrogen (Medium)"},
    {"id": "gemini-4-hydrogen-low", "label": "Gemini 4 Hydrogen (Low)"},
    {"id": "gemini-pro-orchestrator-neon", "label": "Orchestrator (Neon)"},
    {"id": "gemini-pro-orchestrator", "label": "Orchestrator (Carbon)"},
    {"id": "gemini-pro-orchestrator-argon", "label": "Orchestrator (Argon)"},
    {"id": "claude-opus-5-5-low", "label": "Claude Opus 5.5 (Low)"},
    {"id": "claude-opus-5-5-medium", "label": "Claude Opus 5.5 (Medium)"},
    {"id": "claude-opus-5-5-high", "label": "Claude Opus 5.5 (High)"},
    {"id": "claude-sonnet-5-5-low", "label": "Claude Sonnet 5.5 (Low)"},
    {"id": "claude-sonnet-5-5-medium", "label": "Claude Sonnet 5.5 (Medium)"},
    {"id": "claude-sonnet-5-5-high", "label": "Claude Sonnet 5.5 (High)"},
]
_AGY_MODELS_CACHE: tuple[float, list[dict[str, str]]] | None = None
_ANSI_RE = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")


def _fetch_agy_models_live(bin_path: str | None, refresh: bool = False) -> list[dict[str, str]]:
    global _AGY_MODELS_CACHE
    now = time.monotonic()
    if not refresh and _AGY_MODELS_CACHE is not None and (now - _AGY_MODELS_CACHE[0]) < 300.0:
        return _AGY_MODELS_CACHE[1]

    parsed: list[dict[str, str]] = []
    if bin_path and Path(bin_path).is_file():
        try:
            proc = subprocess.run(
                [bin_path, "models"],
                check=False,
                stdin=subprocess.DEVNULL,
                capture_output=True,
                text=True,
                timeout=6.0,
            )
            raw_out = (proc.stdout or "") + "\n" + (proc.stderr or "")
            seen_ids: set[str] = set()
            for raw_line in raw_out.splitlines():
                segment = _ANSI_RE.sub("", raw_line.split("\r")[-1]).strip()
                match = re.match(r"^([a-z0-9][a-z0-9._-]+)\s{2,}(.+)$", segment)
                if match:
                    mid, label = match.group(1).strip(), match.group(2).strip()
                    if mid not in seen_ids:
                        seen_ids.add(mid)
                        parsed.append({"id": mid, "label": label})
        except (OSError, subprocess.TimeoutExpired):
            parsed = []

    models = parsed if parsed else list(_AGY_FALLBACK_MODELS)
    _AGY_MODELS_CACHE = (now, models)
    return models


def _available_models_for_cli(
    cli_kind: CliKind,
    bin_path: str | None = None,
    refresh: bool = False,
) -> list[dict[str, str]]:
    if cli_kind == "agy":
        return [{"id": "", "label": "Mặc định của agy (tự động)"}] + _fetch_agy_models_live(bin_path, refresh=refresh)

    if cli_kind == "claude":
        options = [
            {"id": "", "label": "Mặc định của Claude Code"},
            {"id": "opus", "label": "Opus (Alias mới nhất)"},
            {"id": "sonnet", "label": "Sonnet (Alias mới nhất)"},
            {"id": "haiku", "label": "Haiku (Nhanh)"},
            {"id": "fable", "label": "Fable"},
        ]
        known = {opt["id"] for opt in options}
        settings_file = Path.home() / ".claude" / "settings.json"
        if settings_file.is_file():
            try:
                cfg = json.loads(settings_file.read_text(encoding="utf-8"))
                ms = cfg.get("modelSettings") if isinstance(cfg, dict) else None
                if isinstance(ms, dict):
                    for mid in ms.keys():
                        if isinstance(mid, str) and mid and mid not in known:
                            options.append({"id": mid, "label": mid})
                            known.add(mid)
            except (OSError, ValueError):
                pass
        return options

    options = [{"id": "", "label": "Mặc định của Codex CLI"}]
    known = {""}
    cache_file = Path.home() / ".codex" / "models_cache.json"
    if cache_file.is_file():
        try:
            cache = json.loads(cache_file.read_text(encoding="utf-8"))
            for item in (cache.get("models") or []):
                if not isinstance(item, dict):
                    continue
                slug = str(item.get("slug") or "").strip()
                if not slug or slug in known or slug in {"codex-auto-review", "gpt-reserve"}:
                    continue
                options.append({"id": slug, "label": slug})
                known.add(slug)
                if len(options) >= 13:
                    break
        except (OSError, ValueError):
            pass
    if len(options) == 1:
        for fallback in ("o3", "o4-mini", "gpt-4.1"):
            options.append({"id": fallback, "label": fallback})
    return options


def detect_installed_clis(
    settings: AppSettings | None = None,
    *,
    include_models: bool = True,
    refresh_models: bool = False,
) -> list[dict[str, Any]]:
    cfg = settings or load_settings()
    items: list[dict[str, Any]] = []
    for cli_kind in ("agy", "claude", "codex"):
        kind: CliKind = cli_kind  # type: ignore[assignment]
        meta = CLI_METADATA[kind]
        bin_path = resolve_cli_binary(kind, cfg)
        if not bin_path:
            version = ""
        elif kind == "agy":
            # agy 1.5.x enters interactive prompt if invoked with --version; avoid 2s hang on /health
            version = "ready"
        else:
            version = _probe_version(bin_path)
        configured_model = (
            cfg.agy_model if kind == "agy" else cfg.claude_model if kind == "claude" else cfg.codex_model
        )
        entry: dict[str, Any] = {
            "id": kind,
            "mode": meta["mode"],
            "label": meta["label"],
            "installed": bool(bin_path),
            "path": bin_path or "",
            "version": version,
            "configured_model": configured_model,
            "effort": cfg.agy_effort if kind == "agy" else None,
            "install_hint": meta["install_hint"],
        }
        if include_models:
            entry["available_models"] = _available_models_for_cli(kind, bin_path=bin_path, refresh=refresh_models)
        items.append(entry)
    return items


def _today_cli_requests_count(provider_tag: str) -> int:
    init_db()
    day = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    with db_conn() as conn:
        row = conn.execute(
            "SELECT COUNT(*) AS cnt FROM ai_usage WHERE day_utc = ? AND cached = 0 AND provider = ?",
            (day, provider_tag),
        ).fetchone()
        return int(row["cnt"]) if row else 0


def _build_cli_command(
    cli_kind: CliKind,
    bin_path: str,
    prompt: str,
    schema_path: Path,
    schema_str: str,
    output_path: Path,
    cfg: AppSettings,
    timeout_sec: int,
) -> list[str]:
    if cli_kind == "agy":
        # CRITICAL:
        # 1) --print=<prompt> avoids --print consuming following flag tokens like --output-format.
        # 2) Do NOT pass --json-schema <file> to agy 1.5.x; it stalls instead of returning print output.
        cmd = [
            bin_path,
            "--output-format",
            "json",
            "--disable-slash-commands",
            "--print-timeout",
            f"{timeout_sec}s",
        ]
        chosen_model = cfg.agy_model.strip()
        if chosen_model:
            cmd.extend(["--model", chosen_model])
            if not chosen_model.endswith(("-low", "-medium", "-high", "-xhigh", "-max")):
                cmd.extend(["--effort", cfg.agy_effort or "medium"])
        else:
            cmd.extend(["--effort", cfg.agy_effort or "medium"])
        cmd.append(f"--print={prompt}")
        return cmd

    if cli_kind == "claude":
        # CRITICAL:
        # 1) Claude implements --json-schema via a StructuredOutput tool turn, so allow up to 4 turns.
        # 2) Disable workspace/MCP tools (--tools "" --strict-mcp-config) so Claude answers cleanly without loading 50k tool schemas or looping on tool_use.
        cmd = [
            bin_path,
            "--output-format",
            "json",
            "--max-turns",
            "4",
            "--tools",
            "",
            "--strict-mcp-config",
            "--no-session-persistence",
            "--json-schema",
            schema_str,
        ]
        if cfg.claude_model.strip():
            cmd.extend(["--model", cfg.claude_model.strip()])
        cmd.extend(["-p", prompt])
        return cmd

    cmd = [
        bin_path,
        "exec",
        "--output-schema",
        str(schema_path),
        "-o",
        str(output_path),
        "--skip-git-repo-check",
    ]
    if cfg.codex_model.strip():
        cmd.extend(["-m", cfg.codex_model.strip()])
    cmd.append(prompt)
    return cmd


def _parse_cli_output(
    cli_kind: CliKind,
    stdout: str,
    stderr: str,
    output_file: Path,
    default_model: str,
) -> tuple[str, int, int, str]:
    raw_stdout = (stdout or "").strip()

    if cli_kind == "codex":
        file_text = ""
        if output_file.is_file():
            file_text = output_file.read_text(encoding="utf-8", errors="replace").strip()
        text = file_text or raw_stdout
        if not text:
            raise CliAgentError(f"Codex CLI không trả kết quả: {(stderr or '')[:220]}", status_code=502)
        return text, 0, 0, default_model

    if not raw_stdout:
        raise CliAgentError(f"{cli_kind.upper()} CLI trả stdout rỗng: {(stderr or '')[:220]}", status_code=502)

    try:
        envelope = json.loads(raw_stdout)
    except ValueError:
        # Some CLIs may emit non-JSON prefix lines before the envelope; extract last JSON object if present.
        extracted = _extract_json_text(raw_stdout)
        try:
            envelope = json.loads(extracted)
        except ValueError:
            return raw_stdout, 0, 0, default_model

    if not isinstance(envelope, dict):
        return json.dumps(envelope, ensure_ascii=False), 0, 0, default_model

    if cli_kind == "agy":
        status = str(envelope.get("status") or "").upper()
        if status and status not in {"SUCCESS", "OK"}:
            err_msg = str(envelope.get("error") or envelope.get("response") or status)[:240]
            raise CliAgentError(f"Antigravity CLI báo lỗi ({status}): {err_msg}", status_code=502)
        resp = envelope.get("response")
        text = json.dumps(resp, ensure_ascii=False) if isinstance(resp, (dict, list)) else str(resp or "")
        usage = envelope.get("usage") if isinstance(envelope.get("usage"), dict) else {}
        in_tok = int(usage.get("input_tokens") or 0)
        out_tok = int(usage.get("output_tokens") or 0)
        model_used = str(envelope.get("model") or default_model)
        return text, in_tok, out_tok, model_used

    # Claude CLI JSON envelope
    if envelope.get("is_error"):
        err_msg = str(envelope.get("result") or envelope.get("error") or "Claude CLI error")[:240]
        raise CliAgentError(f"Claude CLI báo lỗi: {err_msg}", status_code=502)
    structured = envelope.get("structured_output")
    if isinstance(structured, (dict, list)):
        text = json.dumps(structured, ensure_ascii=False)
    else:
        resp = envelope.get("result")
        text = json.dumps(resp, ensure_ascii=False) if isinstance(resp, (dict, list)) else str(resp or raw_stdout)
    usage = envelope.get("usage") if isinstance(envelope.get("usage"), dict) else {}
    in_tok = (
        int(usage.get("input_tokens") or 0)
        + int(usage.get("cache_creation_input_tokens") or 0)
        + int(usage.get("cache_read_input_tokens") or 0)
    )
    out_tok = int(usage.get("output_tokens") or 0)
    model_used = str(envelope.get("model") or "")
    if not model_used and isinstance(envelope.get("modelUsage"), dict) and envelope["modelUsage"]:
        model_used = str(next(iter(envelope["modelUsage"].keys())))
    return text, in_tok, out_tok, model_used or default_model


def _format_cli_failure_detail(stdout: str, stderr: str, returncode: int) -> str:
    raw_err = (stderr or "").strip()
    raw_out = (stdout or "").strip()
    if raw_out:
        try:
            data = json.loads(raw_out)
            if isinstance(data, dict):
                parts = [
                    str(data.get(k))
                    for k in ("subtype", "stop_reason", "error", "result")
                    if data.get(k)
                ]
                if isinstance(data.get("errors"), list) and data["errors"]:
                    parts.append("; ".join(str(x) for x in data["errors"][:3]))
                if parts:
                    return " | ".join(parts)[:280]
        except ValueError:
            pass
    return (raw_err or raw_out or f"exit={returncode}")[:280]


class CliAgentProvider:
    def __init__(
        self,
        cli_kind: CliKind,
        settings: AppSettings | None = None,
        runner: Callable[..., subprocess.CompletedProcess[str]] | None = None,
    ):
        self.cli_kind: CliKind = cli_kind
        self.settings = settings or load_settings()
        self._runner = runner or subprocess.run
        self.provider_tag = f"{cli_kind}_cli"

    @property
    def configured_model(self) -> str:
        if self.cli_kind == "agy":
            return self.settings.agy_model.strip() or "agy-default"
        if self.cli_kind == "claude":
            return self.settings.claude_model.strip() or "claude-default"
        return self.settings.codex_model.strip() or "codex-default"

    def _require_bin(self) -> str:
        bin_path = resolve_cli_binary(self.cli_kind, self.settings)
        if not bin_path:
            hint = CLI_METADATA[self.cli_kind]["install_hint"]
            raise CliAgentError(
                f"Không tìm thấy CLI `{self.cli_kind}` trên máy. {hint}",
                status_code=400,
            )
        if _today_cli_requests_count(self.provider_tag) >= self.settings.max_daily_requests:
            raise CliAgentError(
                f"Đã chạm giới hạn an toàn {self.settings.max_daily_requests} request CLI/ngày.",
                status_code=429,
            )
        return bin_path

    def _invoke_cli(
        self,
        prompt: str,
        schema_dict: dict[str, Any],
        timeout_sec: int = 180,
    ) -> tuple[str, int, int, str]:
        bin_path = self._require_bin()
        schema_str = json.dumps(schema_dict, ensure_ascii=False)
        with tempfile.TemporaryDirectory(prefix=f"{self.cli_kind}-cli-") as tmp:
            tmp_dir = Path(tmp)
            schema_path = tmp_dir / "schema.json"
            output_path = tmp_dir / "output.json"
            schema_path.write_text(schema_str, encoding="utf-8")
            cmd = _build_cli_command(
                self.cli_kind,
                bin_path,
                prompt,
                schema_path,
                schema_str,
                output_path,
                self.settings,
                timeout_sec=max(15, timeout_sec - 10),
            )
            env = os.environ.copy()
            try:
                proc = self._runner(
                    cmd,
                    check=False,
                    stdin=subprocess.DEVNULL,
                    capture_output=True,
                    text=True,
                    timeout=timeout_sec,
                    env=env,
                )
            except subprocess.TimeoutExpired as exc:
                raise CliAgentError(
                    f"CLI `{self.cli_kind}` hết thời gian chờ ({timeout_sec}s).",
                    status_code=504,
                ) from exc
            except OSError as exc:
                raise CliAgentError(
                    f"Không thể chạy CLI `{self.cli_kind}`: {exc}",
                    status_code=500,
                ) from exc

            if proc.returncode != 0:
                detail = _format_cli_failure_detail(proc.stdout or "", proc.stderr or "", proc.returncode)
                raise CliAgentError(
                    f"CLI `{self.cli_kind}` thất bại (exit {proc.returncode}): {detail}",
                    status_code=502,
                )

            return _parse_cli_output(
                self.cli_kind,
                proc.stdout or "",
                proc.stderr or "",
                output_path,
                self.configured_model,
            )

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
        self._require_bin()
        img_hashes = [hashlib.sha256(b).hexdigest()[:16] for _, b in (images or [])]
        effort_key = self.settings.agy_effort if self.cli_kind == "agy" else ""
        cache_key = hashlib.sha256(
            json.dumps(
                {
                    "provider": self.provider_tag,
                    "model": self.configured_model,
                    "effort": effort_key,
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
                record_ai_usage(self.provider_tag, self.configured_model, stage, 0, 0, True, "ok")
                return {
                    "data": validated.model_dump(),
                    "cached": True,
                    "model": f"{self.provider_tag}:{self.configured_model}",
                    "input_tokens": 0,
                    "output_tokens": 0,
                }

        schema_dict = schema_cls.model_json_schema()
        raw_text, in_tok, out_tok, used_model = self._invoke_cli(prompt, schema_dict)
        extracted = _extract_json_text(raw_text)
        try:
            parsed = json.loads(extracted)
            validated = schema_cls.model_validate(parsed)
        except (ValueError, ValidationError) as first_err:
            repair_prompt = build_repair_prompt(stage, extracted, str(first_err))
            raw_repair, r_in, r_out, _ = self._invoke_cli(repair_prompt, schema_dict, timeout_sec=75)
            in_tok += r_in
            out_tok += r_out
            try:
                parsed2 = json.loads(_extract_json_text(raw_repair))
                validated = schema_cls.model_validate(parsed2)
            except (ValueError, ValidationError) as second_err:
                record_ai_usage(
                    self.provider_tag,
                    used_model,
                    stage,
                    in_tok,
                    out_tok,
                    False,
                    "invalid_schema",
                )
                raise CliAgentError(
                    f"Output từ {self.cli_kind} CLI chưa khớp schema ({second_err})",
                    status_code=422,
                ) from second_err

        data = validated.model_dump()
        save_ai_cache(cache_key, self.provider_tag, used_model, stage, data)
        record_ai_usage(self.provider_tag, used_model, stage, in_tok, out_tok, False, "ok")
        return {
            "data": data,
            "cached": False,
            "model": f"{self.provider_tag}:{used_model}",
            "input_tokens": in_tok,
            "output_tokens": out_tok,
        }

    def test_connection(self, timeout_sec: int = 45) -> dict[str, Any]:
        bin_path = resolve_cli_binary(self.cli_kind, self.settings)
        if not bin_path:
            hint = CLI_METADATA[self.cli_kind]["install_hint"]
            return {
                "ok": False,
                "cli": self.cli_kind,
                "path": "",
                "version": "",
                "active_model": self.configured_model,
                "duration_ms": 0,
                "message": f"Chưa cài `{self.cli_kind}` hoặc không tìm thấy trong PATH. {hint}",
            }

        version = "ready" if self.cli_kind == "agy" else _probe_version(bin_path)
        t0 = time.monotonic()
        prompt = f'Return ONLY valid JSON: {{"ok":true,"cli":"{self.cli_kind}"}}'
        schema = {
            "type": "object",
            "properties": {
                "ok": {"type": "boolean"},
                "cli": {"type": "string"},
            },
            "required": ["ok", "cli"],
        }
        orig_effort = self.settings.agy_effort
        if self.cli_kind == "agy":
            self.settings = self.settings.model_copy(update={"agy_effort": "low"})
        try:
            raw_text, in_tok, out_tok, used_model = self._invoke_cli(prompt, schema, timeout_sec=timeout_sec)
            duration_ms = int((time.monotonic() - t0) * 1000)
            extracted = _extract_json_text(raw_text)
            parsed = json.loads(extracted)
            if not isinstance(parsed, dict) or not parsed.get("ok"):
                return {
                    "ok": False,
                    "cli": self.cli_kind,
                    "path": bin_path,
                    "version": version,
                    "active_model": used_model,
                    "duration_ms": duration_ms,
                    "message": f"CLI phản hồi nhưng JSON chưa đúng mong đợi: {extracted[:160]}",
                }
            return {
                "ok": True,
                "cli": self.cli_kind,
                "path": bin_path,
                "version": version,
                "active_model": used_model,
                "duration_ms": duration_ms,
                "input_tokens": in_tok,
                "output_tokens": out_tok,
                "response_preview": parsed,
                "message": f"Kết nối {self.cli_kind} CLI thành công ({duration_ms}ms) — sẵn sàng gen kịch bản & scene.",
            }
        except (CliAgentError, ValueError) as exc:
            duration_ms = int((time.monotonic() - t0) * 1000)
            return {
                "ok": False,
                "cli": self.cli_kind,
                "path": bin_path,
                "version": version,
                "active_model": self.configured_model,
                "duration_ms": duration_ms,
                "message": str(exc),
            }
        finally:
            if self.cli_kind == "agy":
                self.settings = self.settings.model_copy(update={"agy_effort": orig_effort})
