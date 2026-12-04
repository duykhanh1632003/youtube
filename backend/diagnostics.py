from __future__ import annotations

from contextlib import closing
from http.client import HTTPConnection, HTTPException
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
from urllib.parse import urlparse

from backend.config import load_settings


def media_executable(name: str) -> str | None:
    configured = os.environ.get(f"{name.upper()}_PATH")
    if configured:
        return shutil.which(str(Path(configured).expanduser().resolve()))
    installed = shutil.which(name)
    if installed:
        return installed
    binary = f"{name}.exe" if os.name == "nt" else name
    return shutil.which(str(Path(__file__).resolve().parents[1] / ".media-tools" / binary))


def tool_version(name: str, flag: str = "--version") -> str | None:
    executable = media_executable(name) if name in {"ffmpeg", "ffprobe"} else shutil.which(name)
    if not executable:
        return None
    try:
        output = subprocess.check_output(
            [executable, flag], stderr=subprocess.STDOUT, timeout=3,
            encoding="utf-8", errors="replace",
        ).strip()
    except (OSError, subprocess.SubprocessError):
        return None
    return output.splitlines()[0] if output else None


def ffmpeg_install_hint() -> str:
    if platform.system() == "Windows":
        return "winget install Gyan.FFmpeg"
    return "brew install ffmpeg"


def _probe_http_version(base_url: str) -> str | None:
    parsed = urlparse(base_url)
    host = parsed.hostname or "127.0.0.1"
    port = parsed.port or (443 if parsed.scheme == "https" else 80)
    prefix = parsed.path.rstrip("/")
    try:
        with closing(HTTPConnection(host, port, timeout=0.75)) as connection:
            connection.request("GET", f"{prefix}/version")
            with connection.getresponse() as response:
                if response.status != 200:
                    return None
                version = json.loads(response.read(256))
                return version if isinstance(version, str) and version else None
    except (OSError, HTTPException, ValueError):
        return None


def voicevox_version() -> str | None:
    try:
        url = load_settings().voicevox_url
    except Exception:
        url = "http://127.0.0.1:50021"
    return _probe_http_version(url)


def aivisspeech_version() -> str | None:
    try:
        url = load_settings().aivis_url
    except Exception:
        url = "http://127.0.0.1:10101"
    return _probe_http_version(url)


def chromium_available() -> bool:
    if any(shutil.which(name) for name in ("chromium", "chrome", "google-chrome", "msedge")):
        return True
    if platform.system() == "Darwin":
        return any(
            (root / f"{name}.app").exists()
            for root in (Path("/Applications"), Path.home() / "Applications")
            for name in ("Chromium", "Google Chrome", "Microsoft Edge")
        )
    if platform.system() == "Windows":
        return any(
            (Path(os.environ[location]) / browser).is_file()
            for location in ("ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA")
            if location in os.environ
            for browser in (
                "Google/Chrome/Application/chrome.exe",
                "Microsoft/Edge/Application/msedge.exe",
                "Chromium/Application/chrome.exe",
            )
        )
    return False
