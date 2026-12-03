from fastapi import FastAPI

from backend.diagnostics import ffmpeg_install_hint, tool_version, voicevox_version

app = FastAPI(title="AI YouTube Studio")


@app.get("/health")
def health():
    ffmpeg = tool_version("ffmpeg", "-version")
    ffprobe = tool_version("ffprobe", "-version")
    voicevox = voicevox_version()
    return {
        "status": "ok",
        "ai_mode": "OFFLINE",
        "ffmpeg": ffmpeg,
        "ffprobe": ffprobe,
        "ffmpeg_install": ffmpeg_install_hint() if not (ffmpeg and ffprobe) else None,
        "voicevox": voicevox,
    }
