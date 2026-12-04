from __future__ import annotations

from array import array
from fractions import Fraction
import hashlib
import json
import os
from pathlib import Path
import queue
import shutil
import subprocess
import tempfile
import threading
from typing import Any
import wave

from backend.config import FRONTEND_DIR, ROOT, get_cache_dir, get_exports_dir
from backend.db import create_job, get_asset, get_job, get_project, recover_stale_jobs, update_job
from backend.diagnostics import media_executable
from backend.japanese import build_srt
from backend.scene_schema import Demo
from backend.services.tts_service import generate_credits_text, normalize_audio_to_pcm_wav, scene_audio_file


class RenderCancelled(RuntimeError):
    pass


class RenderError(RuntimeError):
    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.status_code = status_code


_JOB_QUEUE: queue.Queue[tuple[str, dict[str, Any]]] = queue.Queue()
_CANCEL_FLAGS: dict[str, threading.Event] = {}
_WORKER_LOCK = threading.Lock()
_WORKER_STARTED = False


def _node_executable() -> str:
    node = shutil.which("node")
    if not node:
        raise RenderError("Không tìm thấy Node.js trong PATH.", status_code=500)
    return node


def _renderer_version_hash() -> str:
    h = hashlib.sha256()
    renderer_dir = ROOT / "renderer"
    for p in sorted(renderer_dir.glob("*.ts")):
        h.update(p.name.encode("utf-8"))
        h.update(p.read_bytes())
    render_mjs = FRONTEND_DIR / "render.mjs"
    if render_mjs.is_file():
        h.update(render_mjs.read_bytes())
    return h.hexdigest()[:16]


def _collect_asset_manifest(scenes: list[dict[str, Any]], extra_ids: list[str] | None = None) -> tuple[dict[str, str], dict[str, str]]:
    """Returns (asset_id -> abs_file_path, asset_id -> sha256)."""
    ids: set[str] = set(extra_ids or [])
    for scene in scenes:
        if scene.get("background_asset_id"):
            ids.add(scene["background_asset_id"])
        for ch in scene.get("characters") or []:
            if ch.get("sprite_asset_id"):
                ids.add(ch["sprite_asset_id"])
    paths: dict[str, str] = {}
    hashes: dict[str, str] = {}
    for aid in sorted(ids):
        asset = get_asset(aid)
        if asset and Path(asset["path"]).is_file():
            paths[aid] = str(Path(asset["path"]).resolve())
            hashes[aid] = asset["sha256"]
    return paths, hashes


def _scene_cache_key(
    *,
    scene: dict[str, Any],
    fps: int,
    aspect: str,
    palette: dict[str, Any] | None,
    channel_name: str | None,
    burn_subtitles: bool,
    asset_hashes: dict[str, str],
    renderer_hash: str,
) -> str:
    used_assets: dict[str, str] = {}
    if scene.get("background_asset_id") in asset_hashes:
        used_assets[scene["background_asset_id"]] = asset_hashes[scene["background_asset_id"]]
    for ch in scene.get("characters") or []:
        sid = ch.get("sprite_asset_id")
        if sid and sid in asset_hashes:
            used_assets[sid] = asset_hashes[sid]

    payload = json.dumps(
        {
            "scene": scene,
            "fps": fps,
            "aspect": aspect,
            "palette": palette,
            "channel_name": channel_name,
            "burn_subtitles": burn_subtitles,
            "assets": used_assets,
            "renderer": renderer_hash,
        },
        sort_keys=True,
        ensure_ascii=False,
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def _terminate_proc(proc: subprocess.Popen[Any]) -> None:
    if proc.poll() is not None:
        return
    proc.terminate()
    try:
        proc.wait(timeout=4)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait()


def _render_single_scene_mp4(
    *,
    scene: dict[str, Any],
    fps: int,
    aspect: str,
    palette: dict[str, Any] | None,
    channel_name: str | None,
    burn_subtitles: bool,
    asset_paths: dict[str, str],
    out_mp4: Path,
    ffmpeg: str,
    cancel_event: threading.Event,
) -> None:
    width, height = (1080, 1920) if aspect == "9:16" else (1920, 1080)
    node = _node_executable()
    single_fixture = {
        "schema_version": 1,
        "fps": fps,
        "aspect": aspect,
        "palette": palette,
        "channel_name": channel_name,
        "burn_subtitles": burn_subtitles,
        "scenes": [scene],
    }

    with tempfile.TemporaryDirectory(prefix="scene-render-") as tmp:
        tmp_dir = Path(tmp)
        fix_path = tmp_dir / "scene.json"
        manifest_path = tmp_dir / "assets.json"
        tmp_mp4 = out_mp4.with_suffix(".tmp.mp4")
        tmp_mp4.unlink(missing_ok=True)
        fix_path.write_text(json.dumps(single_fixture, ensure_ascii=False), encoding="utf-8")
        manifest_path.write_text(json.dumps(asset_paths, ensure_ascii=False), encoding="utf-8")

        ff_cmd = [
            ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
            "-f", "image2pipe", "-framerate", str(fps), "-c:v", "png", "-i", "pipe:0",
            "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "19",
            "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(tmp_mp4),
        ]
        renderer = subprocess.Popen(
            [
                node, "render.mjs", "render", str(fix_path),
                "--assets", str(manifest_path),
                "--width", str(width),
                "--height", str(height),
            ],
            cwd=FRONTEND_DIR,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        ff_proc: subprocess.Popen[Any] | None = None
        try:
            ff_proc = subprocess.Popen(ff_cmd, stdin=renderer.stdout, stderr=subprocess.PIPE)
            if renderer.stdout:
                renderer.stdout.close()

            while renderer.poll() is None or ff_proc.poll() is None:
                if cancel_event.is_set():
                    _terminate_proc(renderer)
                    _terminate_proc(ff_proc)
                    tmp_mp4.unlink(missing_ok=True)
                    raise RenderCancelled("Đã hủy tác vụ render.")
                try:
                    ff_proc.wait(timeout=0.35)
                except subprocess.TimeoutExpired:
                    continue

            r_code = renderer.wait(timeout=5)
            f_code = ff_proc.wait(timeout=5)
            if r_code != 0:
                err_txt = renderer.stderr.read().decode("utf-8", errors="replace") if renderer.stderr else ""
                raise RenderError(f"Chromium render cảnh {scene['scene_id']} thất bại (mã {r_code}): {err_txt[-400:]}", status_code=500)
            if f_code != 0:
                err_txt = ff_proc.stderr.read().decode("utf-8", errors="replace") if ff_proc.stderr else ""
                raise RenderError(f"FFmpeg encode cảnh {scene['scene_id']} thất bại (mã {f_code}): {err_txt[-400:]}", status_code=500)
            tmp_mp4.replace(out_mp4)
        finally:
            _terminate_proc(renderer)
            if ff_proc:
                _terminate_proc(ff_proc)
            tmp_mp4.unlink(missing_ok=True)


def _wav_has_sound(wav_path: Path) -> bool:
    try:
        with wave.open(str(wav_path), "rb") as wf:
            raw = wf.readframes(min(wf.getnframes(), 48000 * 600))
            if wf.getsampwidth() != 2 or not raw:
                return False
            arr = array("h")
            arr.frombytes(raw[: len(raw) - (len(raw) % 2)])
            return any(abs(v) > 80 for v in arr[::16])
    except (OSError, wave.Error):
        return False


def _build_timeline_audio(
    *,
    project: dict[str, Any],
    scenes: list[dict[str, Any]],
    fps: int,
    work_dir: Path,
    ffmpeg: str,
) -> Path:
    project_id = project["id"]
    voice_parts: list[Path] = []
    sfx_events: list[tuple[int, Path]] = []
    cursor_ms = 0

    for idx, scene in enumerate(scenes):
        sid = scene["scene_id"]
        dur_sec = max(0.05, int(scene["duration_frames"]) / fps)
        part_wav = work_dir / f"v_{idx:04d}_{sid}.wav"

        # Prefer synthesized/uploaded scene audio in project_audio cache, else check scene.audio_asset_id
        candidate = scene_audio_file(project_id, sid)
        if not candidate.is_file() and scene.get("audio_asset_id"):
            asset = get_asset(scene["audio_asset_id"])
            if asset and Path(asset["path"]).is_file():
                wav_bytes, _ = normalize_audio_to_pcm_wav(Path(asset["path"]).read_bytes(), Path(asset["path"]).suffix)
                candidate.write_bytes(wav_bytes)

        if candidate.is_file():
            subprocess.run(
                [
                    ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
                    "-i", str(candidate),
                    "-af", f"apad=whole_dur={dur_sec:.6f}",
                    "-t", f"{dur_sec:.6f}",
                    "-ar", "48000", "-ac", "1", "-c:a", "pcm_s16le",
                    str(part_wav),
                ],
                check=True,
                timeout=60,
            )
        else:
            subprocess.run(
                [
                    ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
                    "-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono",
                    "-t", f"{dur_sec:.6f}",
                    "-c:a", "pcm_s16le",
                    str(part_wav),
                ],
                check=True,
                timeout=30,
            )
        voice_parts.append(part_wav)

        if scene.get("sfx_asset_id"):
            sfx_asset = get_asset(scene["sfx_asset_id"])
            if sfx_asset and Path(sfx_asset["path"]).is_file():
                sfx_events.append((cursor_ms, Path(sfx_asset["path"]).resolve()))
        cursor_ms += round(dur_sec * 1000)

    concat_list = work_dir / "voice_concat.txt"
    concat_list.write_text(
        "\n".join(f"file '{p.as_posix()}'" for p in voice_parts),
        encoding="utf-8",
    )
    voice_track = work_dir / "voice_track.wav"
    subprocess.run(
        [
            ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
            "-f", "concat", "-safe", "0", "-i", str(concat_list),
            "-c:a", "pcm_s16le", str(voice_track),
        ],
        check=True,
        timeout=120,
    )

    total_sec = sum(int(s["duration_frames"]) for s in scenes) / fps
    bgm_id = (project.get("storyboard") or {}).get("bgm_asset_id") or project.get("bgm_asset_id")
    bgm_asset = get_asset(bgm_id) if bgm_id else None
    bgm_path = Path(bgm_asset["path"]).resolve() if (bgm_asset and Path(bgm_asset["path"]).is_file()) else None
    bgm_vol = float((project.get("storyboard") or {}).get("bgm_volume") or project.get("bgm_volume") or 0.14)

    has_voice = _wav_has_sound(voice_track)
    has_audio = has_voice or bgm_path is not None or bool(sfx_events)
    final_audio = work_dir / "final_audio.m4a"

    if not has_audio:
        subprocess.run(
            [
                ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
                "-i", str(voice_track),
                "-ar", "48000", "-ac", "2", "-c:a", "aac", "-b:a", "192k",
                str(final_audio),
            ],
            check=True,
            timeout=60,
        )
        return final_audio

    inputs: list[str] = ["-i", str(voice_track)]
    filter_parts: list[str] = ["[0:a]aformat=sample_rates=48000:channel_layouts=stereo[voice]"]
    mix_labels: list[str] = ["[voice]"]

    if bgm_path:
        bgm_idx = 1
        inputs.extend(["-stream_loop", "-1", "-i", str(bgm_path)])
        if has_voice:
            filter_parts.append(
                f"[{bgm_idx}:a]atrim=0:{total_sec:.6f},asetpts=PTS-STARTPTS,"
                f"aformat=sample_rates=48000:channel_layouts=stereo,volume={bgm_vol:.3f}[bgm_raw]"
            )
            filter_parts.append("[voice]asplit=2[v_mix][v_sc]")
            filter_parts.append("[bgm_raw][v_sc]sidechaincompress=threshold=0.02:ratio=6:attack=25:release=250[bgm_ducked]")
            mix_labels = ["[v_mix]", "[bgm_ducked]"]
        else:
            filter_parts.append(
                f"[{bgm_idx}:a]atrim=0:{total_sec:.6f},asetpts=PTS-STARTPTS,"
                f"aformat=sample_rates=48000:channel_layouts=stereo,volume={bgm_vol:.3f}[bgm_plain]"
            )
            mix_labels = ["[v_dummy]" if False else "[voice]", "[bgm_plain]"]

    next_idx = 2 if bgm_path else 1
    for offset_ms, sfx_path in sfx_events[:12]:
        inputs.extend(["-i", str(sfx_path)])
        lbl = f"[sfx{next_idx}]"
        filter_parts.append(
            f"[{next_idx}:a]aformat=sample_rates=48000:channel_layouts=stereo,"
            f"volume=0.55,adelay={offset_ms}|{offset_ms}{lbl}"
        )
        mix_labels.append(lbl)
        next_idx += 1

    if len(mix_labels) == 1:
        filter_parts.append(f"{mix_labels[0]}loudnorm=I=-14:TP=-1:LRA=11[out]")
    else:
        filter_parts.append(
            f"{''.join(mix_labels)}amix=inputs={len(mix_labels)}:duration=first:dropout_transition=0:normalize=0,"
            f"loudnorm=I=-14:TP=-1:LRA=11[out]"
        )

    cmd = [
        ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
        *inputs,
        "-filter_complex", ";".join(filter_parts),
        "-map", "[out]",
        "-t", f"{total_sec:.6f}",
        "-ar", "48000", "-ac", "2", "-c:a", "aac", "-b:a", "192k",
        str(final_audio),
    ]
    res = subprocess.run(cmd, capture_output=True, encoding="utf-8", errors="replace", timeout=180)
    if res.returncode != 0:
        # Safe fallback without sidechaincompress/loudnorm if an edge audio fails filter graph
        subprocess.run(
            [
                ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
                "-i", str(voice_track),
                "-ar", "48000", "-ac", "2", "-c:a", "aac", "-b:a", "192k",
                str(final_audio),
            ],
            check=True,
            timeout=60,
        )
    return final_audio


def render_thumbnail_png(project: dict[str, Any], spec_override: dict[str, Any] | None, out_png: Path) -> Path:
    seo = project.get("seo") or {}
    base_spec = dict(seo.get("thumbnail") or {})
    if spec_override:
        base_spec.update({k: v for k, v in spec_override.items() if v is not None})

    spec = {
        "top_line": base_spec.get("top_line") or project.get("channel_name") or "",
        "main_line": base_spec.get("main_line") or project.get("title") or "YouTube動画",
        "sub_line": base_spec.get("sub_line") or "",
        "accent_color": base_spec.get("accent_color") or (project.get("palette") or {}).get("accent") or "#F5C518",
        "channel_name": project.get("channel_name") or "",
        "background_asset_id": base_spec.get("background_asset_id"),
        "character_asset_id": base_spec.get("character_asset_id"),
    }

    extra_ids = [x for x in (spec["background_asset_id"], spec["character_asset_id"]) if x]
    asset_paths, _ = _collect_asset_manifest([], extra_ids=extra_ids)

    out_png.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="thumb-render-") as tmp:
        tmp_dir = Path(tmp)
        spec_path = tmp_dir / "thumb.json"
        manifest_path = tmp_dir / "assets.json"
        spec_path.write_text(json.dumps(spec, ensure_ascii=False), encoding="utf-8")
        manifest_path.write_text(json.dumps(asset_paths, ensure_ascii=False), encoding="utf-8")
        subprocess.run(
            [
                _node_executable(), "render.mjs", "thumbnail", str(spec_path), str(out_png),
                "--assets", str(manifest_path),
            ],
            cwd=FRONTEND_DIR,
            check=True,
            timeout=45,
        )
    return out_png


def _validate_final_mp4(mp4_path: Path, ffprobe: str, fps: int, total_frames: int, width: int, height: int) -> dict[str, Any]:
    probe = subprocess.run(
        [ffprobe, "-v", "error", "-count_frames", "-show_streams", "-of", "json", str(mp4_path)],
        capture_output=True, encoding="utf-8", errors="replace", check=True, timeout=120,
    )
    if probe.stderr.strip():
        raise RenderError(f"ffprobe báo lỗi giải mã: {probe.stderr.strip()}", status_code=500)
    streams = json.loads(probe.stdout)["streams"]
    video_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    audio_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)
    if not video_stream or not audio_stream:
        raise RenderError("MP4 xuất ra phải có đủ cả luồng hình (H.264) và luồng âm thanh (AAC).", status_code=500)
    if (
        video_stream.get("codec_name") != "h264"
        or video_stream.get("pix_fmt") != "yuv420p"
        or (video_stream.get("width"), video_stream.get("height")) != (width, height)
        or Fraction(video_stream["avg_frame_rate"]) != fps
        or int(video_stream.get("nb_read_frames", 0)) != total_frames
    ):
        raise RenderError(f"Thông số video ngoài chuẩn dự kiến: {video_stream}", status_code=500)
    return {
        "video": {
            "codec": video_stream["codec_name"],
            "width": width,
            "height": height,
            "fps": fps,
            "frames": total_frames,
            "duration_sec": float(video_stream.get("duration", total_frames / fps)),
        },
        "audio": {
            "codec": audio_stream.get("codec_name"),
            "sample_rate": audio_stream.get("sample_rate"),
            "channels": audio_stream.get("channels"),
        },
        "size_bytes": mp4_path.stat().st_size,
    }


def _format_chapter_ts(seconds: float) -> str:
    sec = max(0, int(seconds))
    m, s = divmod(sec, 60)
    h, m = divmod(m, 60)
    return f"{h}:{m:02d}:{s:02d}" if h else f"{m:02d}:{s:02d}"


def _execute_render_job(job_id: str, options: dict[str, Any]) -> None:
    cancel_event = _CANCEL_FLAGS.setdefault(job_id, threading.Event())
    job = get_job(job_id)
    if not job:
        return
    project = get_project(job["project_id"])
    if not project:
        update_job(job_id, status="failed", error="Không tìm thấy dự án.")
        return

    try:
        ffmpeg = media_executable("ffmpeg")
        ffprobe = media_executable("ffprobe")
        if not ffmpeg or not ffprobe:
            raise RenderError("Thiếu FFmpeg hoặc ffprobe. Hãy cài FFmpeg trước khi render.", status_code=400)

        storyboard_raw = project.get("storyboard")
        if not storyboard_raw or not storyboard_raw.get("scenes"):
            raise RenderError("Dự án chưa có Storyboard.", status_code=400)

        demo = Demo.model_validate(storyboard_raw).model_dump()
        aspect = options.get("aspect") or demo.get("aspect") or project.get("aspect") or "16:9"
        burn_subtitles = options.get("burn_subtitles")
        if burn_subtitles is None:
            burn_subtitles = demo.get("burn_subtitles", project.get("burn_subtitles", True))
        palette = demo.get("palette") or project.get("palette")
        channel_name = demo.get("channel_name") or project.get("channel_name")
        fps = int(demo["fps"])

        scene_ids = options.get("scene_ids")
        scenes = demo["scenes"]
        if scene_ids:
            wanted = set(scene_ids)
            scenes = [s for s in scenes if s["scene_id"] in wanted]
            if not scenes:
                raise RenderError("Không có cảnh nào khớp danh sách chọn để xuất.", status_code=400)

        update_job(job_id, status="running", progress=0, total_steps=len(scenes) + 2, message="Đang chuẩn bị tài nguyên & cache...")
        asset_paths, asset_hashes = _collect_asset_manifest(scenes)
        renderer_hash = _renderer_version_hash()
        scene_cache_dir = get_cache_dir() / "scenes"
        scene_cache_dir.mkdir(parents=True, exist_ok=True)

        scene_mp4s: list[Path] = []
        cache_hits = 0

        for idx, scene in enumerate(scenes):
            if cancel_event.is_set():
                raise RenderCancelled("Đã hủy tác vụ render.")
            key = _scene_cache_key(
                scene=scene,
                fps=fps,
                aspect=aspect,
                palette=palette,
                channel_name=channel_name,
                burn_subtitles=bool(burn_subtitles),
                asset_hashes=asset_hashes,
                renderer_hash=renderer_hash,
            )
            cached_mp4 = scene_cache_dir / f"{key}.mp4"
            if cached_mp4.is_file() and cached_mp4.stat().st_size > 0:
                cache_hits += 1
                update_job(job_id, progress=idx + 1, message=f"Cảnh {scene['scene_id']} (cache hit {idx + 1}/{len(scenes)})")
            else:
                update_job(job_id, progress=idx, message=f"Đang render cảnh {scene['scene_id']} ({idx + 1}/{len(scenes)})...")
                _render_single_scene_mp4(
                    scene=scene,
                    fps=fps,
                    aspect=aspect,
                    palette=palette,
                    channel_name=channel_name,
                    burn_subtitles=bool(burn_subtitles),
                    asset_paths=asset_paths,
                    out_mp4=cached_mp4,
                    ffmpeg=ffmpeg,
                    cancel_event=cancel_event,
                )
                update_job(job_id, progress=idx + 1, message=f"Xong cảnh {scene['scene_id']} ({idx + 1}/{len(scenes)})")
            scene_mp4s.append(cached_mp4)

        if cancel_event.is_set():
            raise RenderCancelled("Đã hủy tác vụ render.")

        update_job(job_id, message="Đang trộn âm thanh (Voice + BGM + SFX, -14 LUFS) và ghép video...")
        export_dir = get_exports_dir() / project["id"] / "exports" / job_id
        export_dir.mkdir(parents=True, exist_ok=True)

        with tempfile.TemporaryDirectory(prefix="mux-") as tmp:
            work_dir = Path(tmp)
            video_concat_txt = work_dir / "video_concat.txt"
            video_concat_txt.write_text(
                "\n".join(f"file '{p.resolve().as_posix()}'" for p in scene_mp4s),
                encoding="utf-8",
            )
            silent_mp4 = work_dir / "silent.mp4"
            subprocess.run(
                [
                    ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
                    "-f", "concat", "-safe", "0", "-i", str(video_concat_txt),
                    "-c", "copy", str(silent_mp4),
                ],
                check=True,
                timeout=120,
            )

            audio_m4a = _build_timeline_audio(
                project=project,
                scenes=scenes,
                fps=fps,
                work_dir=work_dir,
                ffmpeg=ffmpeg,
            )

            final_mp4 = export_dir / "video.mp4"
            tmp_final = export_dir / "video.tmp.mp4"
            subprocess.run(
                [
                    ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
                    "-i", str(silent_mp4),
                    "-i", str(audio_m4a),
                    "-map", "0:v:0", "-map", "1:a:0",
                    "-c:v", "copy", "-c:a", "copy",
                    "-shortest", "-movflags", "+faststart",
                    str(tmp_final),
                ],
                check=True,
                timeout=120,
            )
            tmp_final.replace(final_mp4)

        width, height = (1080, 1920) if aspect == "9:16" else (1920, 1080)
        total_frames = sum(int(s["duration_frames"]) for s in scenes)
        probe_report = _validate_final_mp4(final_mp4, ffprobe, fps, total_frames, width, height)

        # Write Publish Kit artifacts
        srt_text = build_srt(scenes, fps)
        (export_dir / "subtitles.ja.srt").write_text(srt_text, encoding="utf-8")

        chapters: list[str] = []
        cursor_frame = 0
        for s in scenes:
            label = s.get("title_ja") or s["scene_id"]
            chapters.append(f"{_format_chapter_ts(cursor_frame / fps)} {label}")
            cursor_frame += int(s["duration_frames"])
        (export_dir / "chapters.txt").write_text("\n".join(chapters) + "\n", encoding="utf-8")

        script_lines = [f"[{s['scene_id']}] {s.get('title_ja') or ''}\n{s['narration_ja']}\n" for s in scenes]
        (export_dir / "script.ja.txt").write_text("\n".join(script_lines), encoding="utf-8")

        seo = project.get("seo") or {}
        desc_parts = [seo.get("description_ja") or project.get("topic") or ""]
        desc_parts.append("\n--- Chapters ---\n" + "\n".join(chapters))
        if project.get("source_notes"):
            desc_parts.append("\n--- References ---\n" + project["source_notes"])
        (export_dir / "description.ja.txt").write_text("\n".join(desc_parts).strip() + "\n", encoding="utf-8")

        (export_dir / "credits.txt").write_text(generate_credits_text(project), encoding="utf-8")
        (export_dir / "project.json").write_text(json.dumps(project, ensure_ascii=False, indent=2), encoding="utf-8")

        thumb_path = export_dir / "thumbnail.png"
        try:
            render_thumbnail_png(project, None, thumb_path)
        except Exception:
            pass

        files = sorted(f.name for f in export_dir.iterdir() if f.is_file())
        report = {
            "job_id": job_id,
            "project_id": project["id"],
            "aspect": aspect,
            "scenes_rendered": len(scenes) - cache_hits,
            "cache_hits": cache_hits,
            "probe": probe_report,
            "files": files,
        }
        (export_dir / "render-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")

        update_job(
            job_id,
            status="succeeded",
            progress=len(scenes) + 2,
            message=f"Hoàn tất ({cache_hits}/{len(scenes)} cảnh dùng cache).",
            result={
                "export_dir": str(export_dir),
                "aspect": aspect,
                "cache_hits": cache_hits,
                "total_scenes": len(scenes),
                "probe": probe_report,
                "files": files,
            },
        )
    except RenderCancelled as exc:
        update_job(job_id, status="cancelled", message=str(exc), error=str(exc))
    except Exception as exc:
        update_job(job_id, status="failed", message=f"Lỗi render: {exc}", error=str(exc))
    finally:
        _CANCEL_FLAGS.pop(job_id, None)


def _worker_loop() -> None:
    while True:
        job_id, options = _JOB_QUEUE.get()
        try:
            _execute_render_job(job_id, options)
        finally:
            _JOB_QUEUE.task_done()


def ensure_worker_started() -> None:
    global _WORKER_STARTED
    with _WORKER_LOCK:
        if not _WORKER_STARTED:
            recover_stale_jobs()
            thread = threading.Thread(target=_worker_loop, name="studio-render-worker", daemon=True)
            thread.start()
            _WORKER_STARTED = True


def enqueue_render_job(project_id: str, options: dict[str, Any] | None = None) -> dict[str, Any]:
    ensure_worker_started()
    opts = options or {}
    kind = "render_shorts" if opts.get("aspect") == "9:16" else "render_video"
    job = create_job(project_id, kind=kind, total_steps=1, message="Đang xếp hàng đợi render...")
    _CANCEL_FLAGS[job["id"]] = threading.Event()
    _JOB_QUEUE.put((job["id"], opts))
    return job


def cancel_render_job(job_id: str) -> dict[str, Any] | None:
    job = get_job(job_id)
    if not job:
        return None
    flag = _CANCEL_FLAGS.get(job_id)
    if flag:
        flag.set()
    if job["status"] == "queued":
        return update_job(job_id, status="cancelled", message="Đã hủy trước khi chạy.")
    return job


def list_project_exports(project_id: str) -> list[dict[str, Any]]:
    base = get_exports_dir() / project_id / "exports"
    if not base.is_dir():
        return []
    exports: list[dict[str, Any]] = []
    for folder in sorted(base.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True):
        if not folder.is_dir():
            continue
        files = [
            {"name": f.name, "size_bytes": f.stat().st_size}
            for f in sorted(folder.iterdir())
            if f.is_file()
        ]
        report = None
        report_file = folder / "render-report.json"
        if report_file.is_file():
            try:
                report = json.loads(report_file.read_text(encoding="utf-8"))
            except ValueError:
                report = None
        exports.append(
            {
                "job_id": folder.name,
                "files": files,
                "report": report,
            }
        )
    return exports
