import argparse
import os
from pathlib import Path
import platform
import re
import shutil
import subprocess
import sys
import time

from backend.diagnostics import (
    chromium_available,
    ffmpeg_install_hint,
    tool_version,
    voicevox_version,
)

ROOT = Path(__file__).resolve().parent.parent
FRONTEND = ROOT / "frontend"
WINDOWS = os.name == "nt"
VENV_PYTHON = ROOT / ".venv" / ("Scripts/python.exe" if WINDOWS else "bin/python")


def executable(name: str) -> str:
    path = shutil.which(name)
    if path is None:
        raise RuntimeError(f"Thiếu {name} trong PATH. Xem hướng dẫn cài đặt trong README.md.")
    return path


def check_node() -> None:
    version = tool_version("node") or ""
    match = re.match(r"v(\d+)\.(\d+)", version)
    if not match or tuple(map(int, match.groups())) < (18, 18):
        raise RuntimeError(f"Cần Node.js từ 18.18. Phiên bản phát hiện: {version or 'không có'}.")


def run_npm(*args: str) -> None:
    npm = executable("npm.cmd" if WINDOWS else "npm")
    env = {**os.environ, "npm_config_cache": str(ROOT / ".npm-cache")}
    subprocess.run([npm, *args], cwd=FRONTEND, env=env, check=True)


def setup() -> None:
    uv = executable("uv")
    check_node()
    env = {
        **os.environ,
        "UV_CACHE_DIR": str(ROOT / ".uv-cache"),
        "UV_PYTHON_INSTALL_DIR": str(ROOT / ".python"),
        "UV_PYTHON_BIN_DIR": str(ROOT / ".python" / "bin"),
        "UV_PROJECT_ENVIRONMENT": str(ROOT / ".venv"),
    }
    subprocess.run(
        [uv, "sync", "--locked", "--managed-python", "--python", "3.12"],
        cwd=ROOT, env=env, check=True,
    )
    run_npm("ci", "--no-audit", "--no-fund")
    print("Font tiếng Nhật: nếu máy thiếu Noto Sans JP, xem hướng dẫn trong README.md.")


def require_setup() -> None:
    if not VENV_PYTHON.is_file() or not (FRONTEND / "node_modules/vite/bin/vite.js").is_file():
        raise RuntimeError("Chạy python -m studio setup trước.")


def dev() -> int:
    check_node()
    require_setup()
    commands = (
        ([str(VENV_PYTHON), "-m", "uvicorn", "backend.main:app",
          "--host", "127.0.0.1", "--port", "8765"], ROOT),
        ([executable("node"), "node_modules/vite/bin/vite.js", "--open"], FRONTEND),
    )
    children = []
    try:
        for command, directory in commands:
            children.append(subprocess.Popen(command, cwd=directory))
        while all(child.poll() is None for child in children):
            time.sleep(0.2)
        return next(child.returncode for child in children if child.returncode is not None)
    finally:
        for child in children:
            if child.poll() is None:
                try:
                    child.terminate()
                except ProcessLookupError:
                    pass
        for child in children:
            try:
                child.wait(timeout=5)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()


def test() -> None:
    check_node()
    require_setup()
    subprocess.run([str(VENV_PYTHON), "-m", "pytest"], cwd=ROOT, check=True)
    run_npm("test")
    run_npm("run", "build")


def render() -> None:
    require_setup()
    subprocess.run([str(VENV_PYTHON), "-m", "studio.render"], cwd=ROOT, check=True)


def doctor() -> None:
    print(f"Hệ điều hành: {platform.platform()} ({platform.machine()})")
    print(f"Ổ đĩa trống: {shutil.disk_usage(ROOT).free / 1024**3:.1f} GiB")
    print(f"Python CLI: {platform.python_version()}")
    if VENV_PYTHON.is_file():
        subprocess.run([str(VENV_PYTHON), "--version"], check=True)
    else:
        print("Python backend: chưa có .venv. Chạy python -m studio setup.")
    for name in ("node", "uv", "ollama"):
        print(f"{name}: {tool_version(name) or 'chưa phát hiện'}")
    manager = "winget" if WINDOWS else "brew"
    print(f"{manager}: {tool_version(manager) or 'chưa phát hiện'}")
    print(f"Trình duyệt Chromium / Chrome / Edge: {'đã phát hiện' if chromium_available() else 'chưa phát hiện'}")
    print(f"VOICEVOX: {voicevox_version() or 'chưa kết nối cổng 50021'}")
    ffmpeg = tool_version("ffmpeg", "-version")
    ffprobe = tool_version("ffprobe", "-version")
    print(f"FFmpeg: {ffmpeg or 'thiếu hoặc chưa chạy được'}")
    print(f"ffprobe: {ffprobe or 'thiếu hoặc chưa chạy được'}")
    if not (ffmpeg and ffprobe):
        print(f"Cài thủ công: {ffmpeg_install_hint()}")
        print("Mở lại terminal rồi chạy doctor để kiểm tra PATH.")


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="backslashreplace")
        sys.stderr.reconfigure(errors="backslashreplace")
    parser = argparse.ArgumentParser(prog="python -m studio")
    commands = {"setup": setup, "dev": dev, "test": test, "doctor": doctor, "render": render}
    parser.add_argument("command", choices=commands)
    try:
        return commands[parser.parse_args().command]() or 0
    except KeyboardInterrupt:
        return 130
    except subprocess.CalledProcessError as error:
        print(f"Lệnh thất bại (mã {error.returncode}). Xem kết quả ở trên.", file=sys.stderr)
        return error.returncode
    except (RuntimeError, OSError) as error:
        print(error, file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
