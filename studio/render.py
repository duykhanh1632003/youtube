from fractions import Fraction
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

from backend.diagnostics import media_executable
from studio.__main__ import ROOT, FRONTEND, executable

FIXTURE = ROOT / "fixtures" / "demo_m1.json"
OUTPUT = ROOT / "projects" / "demo_m1" / "video.mp4"
WIDTH, HEIGHT = 1920, 1080


def validate_video(path, ffprobe, fps, frames):
    probe = subprocess.run([
        ffprobe, "-v", "error", "-count_frames", "-show_streams",
        "-of", "json", str(path),
    ], capture_output=True, encoding="utf-8", errors="replace", check=True, timeout=120)
    if probe.stderr.strip():
        raise RuntimeError(f"ffprobe báo lỗi giải mã: {probe.stderr.strip()}")
    streams = json.loads(probe.stdout)["streams"]
    if len(streams) != 1:
        raise RuntimeError("MP4 phải có đúng một luồng hình và không có âm thanh.")
    stream = streams[0]
    if (
        stream.get("codec_type") != "video" or stream.get("codec_name") != "h264"
        or stream.get("pix_fmt") != "yuv420p"
        or (stream.get("width"), stream.get("height")) != (WIDTH, HEIGHT)
        or Fraction(stream["avg_frame_rate"]) != fps
        or int(stream.get("nb_read_frames", 0)) != frames
        or abs(float(stream["duration"]) - frames / fps) > 1 / fps
    ):
        raise RuntimeError(f"ffprobe báo thông số ngoài dự kiến: {stream}")
    print(f"ffprobe OK: H.264 {WIDTH}×{HEIGHT}, {fps} FPS, {frames} khung, {stream['duration']} s.")


def export_demo() -> None:
    from backend.scene_schema import Demo

    demo = Demo.model_validate_json(FIXTURE.read_bytes())
    ffmpeg = media_executable("ffmpeg")
    ffprobe = media_executable("ffprobe")
    if not ffmpeg or not ffprobe:
        raise RuntimeError(
            "Cần FFmpeg và ffprobe thật để xuất và kiểm tra MP4. "
            "Hãy đặt FFMPEG_PATH/FFPROBE_PATH hoặc xem README.md."
        )

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    descriptor, name = tempfile.mkstemp(suffix=".mp4", prefix="render-", dir=OUTPUT.parent)
    os.close(descriptor)
    temporary = Path(name)
    try:
        command = [
            ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
            "-f", "image2pipe", "-framerate", str(demo.fps), "-c:v", "png", "-i", "pipe:0",
            "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "19",
            "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(temporary),
        ]
        with subprocess.Popen(
            [executable("node"), "render.mjs", "render", str(FIXTURE)],
            cwd=FRONTEND, stdout=subprocess.PIPE,
        ) as renderer:
            try:
                with renderer.stdout:
                    subprocess.run(command, stdin=renderer.stdout, check=True)
                code = renderer.wait(timeout=30)
                if code:
                    raise RuntimeError(f"Chromium không hoàn tất (mã {code}).")
            finally:
                if renderer.poll() is None:
                    renderer.terminate()
                    try:
                        renderer.wait(timeout=5)
                    except subprocess.TimeoutExpired:
                        renderer.kill()
                        renderer.wait()
        total_frames = sum(scene.duration_frames for scene in demo.scenes)
        validate_video(temporary, ffprobe, demo.fps, total_frames)
        for frame in (0, total_frames // 2, total_frames - 1):
            # Seek just before the requested presentation timestamp to avoid rounding past it.
            seek_seconds = max(0, frame - .25) / demo.fps
            sample = subprocess.check_output([
                ffmpeg, "-v", "error", "-xerror", "-nostdin", "-ss",
                f"{seek_seconds:.9f}", "-i", str(temporary), "-frames:v", "1",
                "-vf", "scale=16:16,format=gray", "-f", "rawvideo", "pipe:1",
            ], timeout=30)
            if len(sample) != 256:
                raise RuntimeError(f"Không giải mã được mẫu tại khung {frame}.")
        temporary.replace(OUTPUT)
        print(f"Đã xuất {OUTPUT} ({OUTPUT.stat().st_size:,} byte)")
    finally:
        temporary.unlink(missing_ok=True)


if __name__ == "__main__":
    try:
        export_demo()
    except (OSError, RuntimeError, subprocess.SubprocessError) as error:
        print(error, file=sys.stderr)
        sys.exit(1)
