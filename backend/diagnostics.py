from __future__ import annotations

from contextlib import closing
from http.client import HTTPConnection, HTTPException
import json
import os
import platform
from pathlib import Path
import shutil
import subprocess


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


def voicevox_version() -> str | None:
    try:
        with closing(HTTPConnection("127.0.0.1", 50021, timeout=0.75)) as connection:
            connection.request("GET", "/version")
            with connection.getresponse() as response:
                if response.status != 200:
                    return None
                version = json.loads(response.read(128))
                return version if isinstance(version, str) and version else None
    except (OSError, HTTPException, ValueError):
        return None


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
