from __future__ import annotations

from array import array
from concurrent.futures import ThreadPoolExecutor, as_completed
from fractions import Fraction
import hashlib
import json
from pathlib import Path
import queue
import shutil
import subprocess
import tempfile
import threading
from typing import Any
import wave

from backend.config import FRONTEND_DIR, ROOT, get_cache_dir, get_exports_dir, load_settings
from backend.db import create_job, get_asset, get_custom_character, get_job, get_project, recover_stale_jobs, update_job
from backend.diagnostics import media_executable
from backend.japanese import build_srt
from backend.scene_schema import Demo
from backend.services.sfx_pack import resolve_auto_sfx_events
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

VALID_XFADE_TRANSITIONS: set[str] = {
    "fade", "fadeblack", "fadewhite", "dissolve",
    "smoothleft", "smoothright", "smoothup", "smoothdown",
    "slideleft", "slideright",
    "wipeleft", "wiperight", "wipeup", "wipedown",
    "zoomin", "circleopen", "circlecrop", "radial", "diagtl", "pixelize", "hlslice",
    "hblur", "coverleft", "coverright", "revealleft", "revealright",
    "vertopen", "horzopen", "squeezeh", "squeezev", "hlwind", "hrwind", "fadegrays", "rectcrop",
}


def _resolve_quality_profile(quality: str, aspect: str, demo_fps: int) -> tuple[int, int, int, str, str]:
    if quality == "draft_720p":
        w, h = (720, 1280) if aspect == "9:16" else (1280, 720)
        return w, h, 24, "ultrafast", "24"
    if quality == "high_1080p":
        w, h = (1080, 1920) if aspect == "9:16" else (1920, 1080)
        return w, h, demo_fps, "medium", "17"
    w, h = (1080, 1920) if aspect == "9:16" else (1920, 1080)
    return w, h, demo_fps, "veryfast", "19"


def _rescale_scenes_for_fps(scenes: list[dict[str, Any]], src_fps: int, dst_fps: int) -> list[dict[str, Any]]:
    if src_fps == dst_fps:
        return scenes
    out: list[dict[str, Any]] = []
    ratio = dst_fps / max(1, src_fps)
    for sc in scenes:
        sc_copy = dict(sc)
        old_dur = max(1, int(sc_copy.get("duration_frames") or src_fps))
        new_dur = max(1, round(old_dur * ratio))
        sc_copy["duration_frames"] = new_dur
        if sc_copy.get("subtitle_lines"):
            new_subs = []
            for cue in sc_copy["subtitle_lines"]:
                c = dict(cue)
                sf = max(0, min(new_dur - 1, round(int(c["start_frame"]) * ratio)))
                ef = max(sf + 1, min(new_dur, round(int(c["end_frame"]) * ratio)))
                c["start_frame"] = sf
                c["end_frame"] = ef
                new_subs.append(c)
            sc_copy["subtitle_lines"] = new_subs
        env = sc_copy.get("audio_envelope") or []
        if env:
            sc_copy["audio_envelope"] = [
                env[min(len(env) - 1, int(f * len(env) / max(1, new_dur)))]
                for f in range(new_dur)
            ]
        out.append(sc_copy)
    return out


def _node_executable() -> str:
    node = shutil.which("node")
    if not node:
        raise RenderError("Không tìm thấy Node.js trong PATH.", status_code=500)
    return node


def _renderer_version_hash() -> str:
    h = hashlib.sha256()
    renderer_dir = ROOT / "renderer"
    for p in sorted(renderer_dir.rglob("*.ts")):
        h.update(p.name.encode("utf-8"))
        h.update(p.read_bytes())
    render_mjs = FRONTEND_DIR / "render.mjs"
    if render_mjs.is_file():
        h.update(render_mjs.read_bytes())
    return h.hexdigest()[:16]


def _hydrate_custom_characters(scenes: list[dict[str, Any]]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for scene in scenes:
        chars = scene.get("characters") or []
        if not any(ch.get("custom_character_id") for ch in chars):
            out.append(scene)
            continue
        sc_copy = dict(scene)
        new_chars = []
        for ch in chars:
            cid = ch.get("custom_character_id")
            if cid:
                custom = get_custom_character(cid)
                if custom:
                    ch_copy = dict(ch)
                    cfg = dict(custom.get("config") or {})
                    if ch_copy.get("avatar_config"):
                        cfg.update(ch_copy["avatar_config"])
                    ch_copy["avatar_config"] = cfg
                    if cfg.get("sprite_asset_id") and not ch_copy.get("sprite_asset_id"):
                        ch_copy["sprite_asset_id"] = cfg["sprite_asset_id"]
                    if cfg.get("blink_asset_id") and not ch_copy.get("blink_asset_id"):
                        ch_copy["blink_asset_id"] = cfg["blink_asset_id"]
                    if cfg.get("mouth_open_asset_id") and not ch_copy.get("mouth_open_asset_id"):
                        ch_copy["mouth_open_asset_id"] = cfg["mouth_open_asset_id"]
                    new_chars.append(ch_copy)
                    continue
            new_chars.append(ch)
        sc_copy["characters"] = new_chars
        out.append(sc_copy)
    return out


def _collect_asset_manifest(scenes: list[dict[str, Any]], extra_ids: list[str] | None = None) -> tuple[dict[str, str], dict[str, str]]:
    ids: set[str] = set(extra_ids or [])
    for scene in scenes:
        for k in ("background_asset_id", "video_asset_id", "model_asset_id", "evidence_asset_id"):
            if scene.get(k):
                ids.add(scene[k])
        for sec_id in scene.get("secondary_asset_ids") or []:
            if sec_id:
                ids.add(sec_id)
        for ch in scene.get("characters") or []:
            for ck in ("sprite_asset_id", "blink_asset_id", "mouth_open_asset_id"):
                if ch.get(ck):
                    ids.add(ch[ck])
            for expr_id in (ch.get("expression_sprites") or {}).values():
                if expr_id:
                    ids.add(expr_id)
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
    scene_index: int,
    total_scenes: int,
    fps: int,
    aspect: str,
    width: int = 1920,
    height: int = 1080,
    ff_preset: str = "veryfast",
    ff_crf: str = "19",
    renderer_mode: str,
    show_progress_bar: bool,
    palette: dict[str, Any] | None,
    visual_theme: str = "auto",
    variant_seed: int = 0,
    channel_name: str | None,
    burn_subtitles: bool,
    asset_hashes: dict[str, str],
    renderer_hash: str,
) -> str:
    used_assets: dict[str, str] = {}
    for k in ("background_asset_id", "video_asset_id", "model_asset_id", "evidence_asset_id"):
        aid = scene.get(k)
        if aid and aid in asset_hashes:
            used_assets[aid] = asset_hashes[aid]
    for sec_id in scene.get("secondary_asset_ids") or []:
        if sec_id and sec_id in asset_hashes:
            used_assets[sec_id] = asset_hashes[sec_id]
    for ch in scene.get("characters") or []:
        for ck in ("sprite_asset_id", "blink_asset_id", "mouth_open_asset_id"):
            sid = ch.get(ck)
            if sid and sid in asset_hashes:
                used_assets[sid] = asset_hashes[sid]
        for expr_id in (ch.get("expression_sprites") or {}).values():
            if expr_id and expr_id in asset_hashes:
                used_assets[expr_id] = asset_hashes[expr_id]

    payload = json.dumps(
        {
            "scene": scene,
            "scene_index": scene_index if show_progress_bar and renderer_mode == "v2_template" else 0,
            "total_scenes": total_scenes if show_progress_bar and renderer_mode == "v2_template" else 1,
            "fps": fps,
            "aspect": aspect,
            "size": [width, height],
            "ff": [ff_preset, ff_crf],
            "renderer_mode": renderer_mode,
            "show_progress_bar": show_progress_bar,
            "palette": palette,
            "visual_theme": visual_theme,
            "variant_seed": variant_seed,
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


def _probe_video_duration_sec(video_path: str) -> float | None:
    ffprobe = media_executable("ffprobe")
    if not ffprobe:
        return None
    try:
        res = subprocess.run(
            [
                ffprobe, "-v", "error", "-show_entries", "format=duration",
                "-of", "default=noprint_wrappers=1:nokey=1", str(video_path),
            ],
            check=True,
            capture_output=True,
            text=True,
            timeout=15,
        )
        sec = float(res.stdout.strip() or "0")
        return sec if sec > 0 else None
    except (subprocess.SubprocessError, ValueError, OSError):
        return None


def _build_scene_ffmpeg_args(
    *,
    width: int,
    height: int,
    fps: int,
    scene: dict[str, Any],
    video_clip_path: str | None,
    tmp_mp4: Path,
    ff_preset: str,
    ff_crf: str,
) -> list[str]:
    dur_sec = int(scene["duration_frames"]) / fps
    if video_clip_path:
        clip_dur = _probe_video_duration_sec(video_clip_path) or dur_sec
        fit_mode = str(scene.get("video_fit_mode") or "slow_fit")
        scale_crop = f"scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height},setsar=1"
        if clip_dur >= dur_sec - 0.05:
            bg_args = ["-i", str(video_clip_path)]
            bg_filter = f"[0:v]fps={fps},{scale_crop}[bg];"
        elif fit_mode == "slow_fit" and (dur_sec / max(0.5, clip_dur)) <= 1.55:
            stretch = dur_sec / max(0.5, clip_dur)
            bg_args = ["-i", str(video_clip_path)]
            bg_filter = f"[0:v]setpts={stretch:.4f}*PTS,fps={fps},{scale_crop}[bg];"
        elif fit_mode == "pingpong" or (fit_mode == "slow_fit" and (dur_sec / max(0.5, clip_dur)) > 1.55):
            ping_frames = max(30, min(1800, int(clip_dur * fps * 2) + 8))
            bg_args = ["-i", str(video_clip_path)]
            bg_filter = (
                f"[0:v]{scale_crop},fps={fps},split[fwd][rev0];"
                f"[rev0]reverse[rev];"
                f"[fwd][rev]concat=n=2:v=1:a=0,loop=-1:size={ping_frames}:start=0[bg];"
            )
        elif fit_mode == "trim":
            pad_sec = max(0.5, dur_sec - clip_dur + 0.5)
            bg_args = ["-i", str(video_clip_path)]
            bg_filter = f"[0:v]{scale_crop},fps={fps},tpad=stop_mode=clone:stop_duration={pad_sec:.2f}[bg];"
        else:
            bg_args = ["-stream_loop", "-1", "-i", str(video_clip_path)]
            bg_filter = f"[0:v]fps={fps},{scale_crop}[bg];"

        return [
            "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
            *bg_args,
            "-f", "image2pipe", "-framerate", str(fps), "-c:v", "png", "-i", "pipe:0",
            "-filter_complex",
            f"{bg_filter}[bg][1:v]overlay=0:0:shortest=1,format=yuv420p[vout]",
            "-map", "[vout]", "-t", f"{dur_sec:.6f}",
            "-an", "-c:v", "libx264", "-preset", ff_preset, "-crf", ff_crf,
            "-movflags", "+faststart", str(tmp_mp4),
        ]
    return [
        "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
        "-f", "image2pipe", "-framerate", str(fps), "-c:v", "png", "-i", "pipe:0",
        "-an", "-c:v", "libx264", "-preset", ff_preset, "-crf", ff_crf,
        "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(tmp_mp4),
    ]


def _render_single_scene_mp4(
    *,
    scene: dict[str, Any],
    scene_index: int,
    total_scenes: int,
    fps: int,
    aspect: str,
    width: int | None = None,
    height: int | None = None,
    ff_preset: str = "veryfast",
    ff_crf: str = "19",
    renderer_mode: str,
    show_progress_bar: bool,
    palette: dict[str, Any] | None,
    visual_theme: str = "auto",
    variant_seed: int = 0,
    channel_name: str | None,
    burn_subtitles: bool,
    asset_paths: dict[str, str],
    out_mp4: Path,
    ffmpeg: str,
    cancel_event: threading.Event,
) -> None:
    if width is None or height is None:
        width, height = (1080, 1920) if aspect == "9:16" else (1920, 1080)
    node = _node_executable()
    use_v2 = renderer_mode == "v2_template" and scene.get("template", "legacy_canvas") != "legacy_canvas"
    video_clip_path = asset_paths.get(scene["video_asset_id"]) if (use_v2 and scene.get("video_asset_id")) else None
    has_transparent_overlay = bool(video_clip_path)

    single_fixture = {
        "schema_version": 1,
        "fps": fps,
        "aspect": aspect,
        "renderer_mode": renderer_mode,
        "show_progress_bar": show_progress_bar,
        "palette": palette,
        "visual_theme": visual_theme,
        "variant_seed": variant_seed,
        "channel_name": channel_name,
        "burn_subtitles": burn_subtitles,
        "_v2_scene_index": scene_index,
        "_v2_total_scenes": total_scenes,
        "scenes": [scene],
    }

    with tempfile.TemporaryDirectory(prefix="scene-render-") as tmp:
        tmp_dir = Path(tmp)
        fix_path = tmp_dir / "scene.json"
        manifest_path = tmp_dir / "assets.json"
        tmp_mp4 = out_mp4.with_suffix(f".{threading.get_ident()}.tmp.mp4")
        tmp_mp4.unlink(missing_ok=True)
        fix_path.write_text(json.dumps(single_fixture, ensure_ascii=False), encoding="utf-8")
        manifest_path.write_text(json.dumps(asset_paths, ensure_ascii=False), encoding="utf-8")

        cmd_mode = "render-v2" if use_v2 else "render"
        render_cmd = [
            node, "render.mjs", cmd_mode, str(fix_path),
            "--assets", str(manifest_path),
            "--width", str(width),
            "--height", str(height),
        ]
        if has_transparent_overlay:
            render_cmd.append("--transparent")

        ff_args = _build_scene_ffmpeg_args(
            width=width,
            height=height,
            fps=fps,
            scene=scene,
            video_clip_path=video_clip_path,
            tmp_mp4=tmp_mp4,
            ff_preset=ff_preset,
            ff_crf=ff_crf,
        )
        ff_cmd = [ffmpeg, *ff_args]

        renderer = subprocess.Popen(
            render_cmd,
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


def _render_scenes_with_persistent_workers(
    *,
    jobs_list: list[tuple[int, dict[str, Any], Path]],
    max_workers: int,
    total_scenes: int,
    fps: int,
    aspect: str,
    width: int,
    height: int,
    ff_preset: str,
    ff_crf: str,
    renderer_mode: str,
    show_progress_bar: bool,
    palette: dict[str, Any] | None,
    visual_theme: str = "auto",
    variant_seed: int = 0,
    channel_name: str | None,
    burn_subtitles: bool,
    asset_paths: dict[str, str],
    ffmpeg: str,
    cancel_event: threading.Event,
    on_scene_done: Any,
) -> dict[int, Path]:
    """Keep Chromium workers alive across scenes via NDJSON stdio to eliminate startup overhead."""
    node = _node_executable()
    work_q: queue.Queue[tuple[int, dict[str, Any], Path]] = queue.Queue()
    for item in jobs_list:
        work_q.put(item)
    results: dict[int, Path] = {}
    results_lock = threading.Lock()

    def _run_pool_worker(worker_id: int) -> None:
        with tempfile.TemporaryDirectory(prefix=f"v2-worker-{worker_id}-") as tmp:
            tmp_dir = Path(tmp)
            manifest_path = tmp_dir / "assets.json"
            manifest_path.write_text(json.dumps(asset_paths, ensure_ascii=False), encoding="utf-8")
            proc = subprocess.Popen(
                [node, "render.mjs", "render-worker-v2", "--width", str(width), "--height", str(height)],
                cwd=FRONTEND_DIR,
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                encoding="utf-8",
                errors="replace",
            )
            try:
                while not cancel_event.is_set():
                    try:
                        idx, sc, out_mp4 = work_q.get_nowait()
                    except queue.Empty:
                        break
                    use_v2 = renderer_mode == "v2_template" and sc.get("template", "legacy_canvas") != "legacy_canvas"
                    video_clip_path = asset_paths.get(sc["video_asset_id"]) if (use_v2 and sc.get("video_asset_id")) else None
                    tmp_mp4 = out_mp4.with_suffix(f".w{worker_id}.tmp.mp4")
                    tmp_mp4.unlink(missing_ok=True)
                    rendered_ok = False
                    if use_v2 and proc.poll() is None and proc.stdin and proc.stdout:
                        fix_path = tmp_dir / f"scene_{idx}.json"
                        fix_path.write_text(
                            json.dumps(
                                {
                                    "schema_version": 1,
                                    "fps": fps,
                                    "aspect": aspect,
                                    "renderer_mode": renderer_mode,
                                    "show_progress_bar": show_progress_bar,
                                    "palette": palette,
                                    "visual_theme": visual_theme,
                                    "variant_seed": variant_seed,
                                    "channel_name": channel_name,
                                    "burn_subtitles": burn_subtitles,
                                    "_v2_scene_index": idx,
                                    "_v2_total_scenes": total_scenes,
                                    "scenes": [sc],
                                },
                                ensure_ascii=False,
                            ),
                            encoding="utf-8",
                        )
                        ff_args = _build_scene_ffmpeg_args(
                            width=width,
                            height=height,
                            fps=fps,
                            scene=sc,
                            video_clip_path=video_clip_path,
                            tmp_mp4=tmp_mp4,
                            ff_preset=ff_preset,
                            ff_crf=ff_crf,
                        )
                        cmd_obj = {
                            "fixturePath": str(fix_path),
                            "manifestPath": str(manifest_path),
                            "width": width,
                            "height": height,
                            "transparent": bool(video_clip_path),
                            "outMp4": str(tmp_mp4),
                            "ffmpegPath": ffmpeg,
                            "ffmpegArgs": ff_args,
                        }
                        try:
                            proc.stdin.write(json.dumps(cmd_obj) + "\n")
                            proc.stdin.flush()
                            resp_line = proc.stdout.readline()
                            if resp_line:
                                resp = json.loads(resp_line)
                                if resp.get("ok") and tmp_mp4.is_file() and tmp_mp4.stat().st_size > 0:
                                    tmp_mp4.replace(out_mp4)
                                    rendered_ok = True
                        except (OSError, ValueError):
                            rendered_ok = False

                    if not rendered_ok:
                        tmp_mp4.unlink(missing_ok=True)
                        _render_single_scene_mp4(
                            scene=sc,
                            scene_index=idx,
                            total_scenes=total_scenes,
                            fps=fps,
                            aspect=aspect,
                            width=width,
                            height=height,
                            ff_preset=ff_preset,
                            ff_crf=ff_crf,
                            renderer_mode=renderer_mode,
                            show_progress_bar=show_progress_bar,
                            palette=palette,
                            channel_name=channel_name,
                            burn_subtitles=burn_subtitles,
                            asset_paths=asset_paths,
                            out_mp4=out_mp4,
                            ffmpeg=ffmpeg,
                            cancel_event=cancel_event,
                        )
                    with results_lock:
                        results[idx] = out_mp4
                    on_scene_done(idx, out_mp4)
            finally:
                if proc.poll() is None and proc.stdin:
                    try:
                        proc.stdin.write('{"cmd":"quit"}\n')
                        proc.stdin.flush()
                        proc.stdin.close()
                    except OSError:
                        pass
                _terminate_proc(proc)

    pool_size = max(1, min(max_workers, len(jobs_list)))
    with ThreadPoolExecutor(max_workers=pool_size) as pool:
        futs = [pool.submit(_run_pool_worker, wid) for wid in range(pool_size)]
        for fut in as_completed(futs):
            fut.result()
    return results


def _compute_timeline_offsets(
    scenes: list[dict[str, Any]],
    fps: int,
) -> tuple[list[float], list[tuple[str, float]], float]:
    """Compute exact per-scene start times and boundary xfade specs matching sequential/chunked stitching."""
    durs = [max(1, int(s["duration_frames"])) / fps for s in scenes]
    start_times: list[float] = [0.0]
    boundaries: list[tuple[str, float]] = [("cut", 0.0)]
    cur_end = durs[0]

    for i in range(1, len(scenes)):
        tr = str(scenes[i].get("transition") or "cut")
        tr_ms = int(scenes[i].get("transition_ms") or 0)
        ov = min(1.2, max(0.05, tr_ms / 1000)) if (tr != "cut" and tr_ms > 0) else 0.0
        prev_seg_dur = cur_end - start_times[i - 1]
        if tr != "cut" and ov > 0 and prev_seg_dur > ov + 0.25 and durs[i] > ov + 0.25:
            xf_name = tr if tr in VALID_XFADE_TRANSITIONS else "fade"
            st = max(0.0, cur_end - ov)
            start_times.append(st)
            boundaries.append((xf_name, ov))
            cur_end = st + durs[i]
        else:
            start_times.append(cur_end)
            boundaries.append(("cut", 0.0))
            cur_end += durs[i]
    return start_times, boundaries, cur_end


def _merge_video_group_xfade(
    *,
    mp4s: list[Path],
    durs: list[float],
    transitions: list[tuple[str, float]],
    fps: int,
    out_mp4: Path,
    ffmpeg: str,
    ff_preset: str,
    ff_crf: str,
) -> float:
    if len(mp4s) == 1:
        shutil.copy2(mp4s[0], out_mp4)
        return durs[0]

    has_group_xfade = any(tr != "cut" and ov > 0 for tr, ov in transitions[1:])
    if not has_group_xfade:
        concat_txt = out_mp4.with_suffix(".concat.txt")
        concat_txt.write_text("\n".join(f"file '{p.resolve().as_posix()}'" for p in mp4s), encoding="utf-8")
        subprocess.run(
            [
                ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
                "-f", "concat", "-safe", "0", "-i", str(concat_txt),
                "-c", "copy", str(out_mp4),
            ],
            check=True,
            timeout=240,
        )
        return sum(durs)

    inputs: list[str] = []
    for p in mp4s:
        inputs.extend(["-i", str(p)])
    filter_parts: list[str] = [f"[{i}:v]settb=AVTB,fps={fps}[v{i}]" for i in range(len(mp4s))]

    cur_label = "[v0]"
    cur_dur = durs[0]
    for i in range(1, len(mp4s)):
        tr_name, ov = transitions[i]
        next_dur = durs[i]
        out_lbl = "[vout]" if i == len(mp4s) - 1 else f"[vx{i}]"
        if tr_name != "cut" and ov > 0 and cur_dur > ov + 0.2 and next_dur > ov + 0.2:
            offset = max(0.0, cur_dur - ov)
            filter_parts.append(
                f"{cur_label}[v{i}]xfade=transition={tr_name}:duration={ov:.3f}:offset={offset:.3f}{out_lbl}"
            )
            cur_label = out_lbl
            cur_dur = offset + next_dur
        else:
            filter_parts.append(f"{cur_label}[v{i}]concat=n=2:v=1:a=0{out_lbl}")
            cur_label = out_lbl
            cur_dur += next_dur

    cmd = [
        ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
        *inputs,
        "-filter_complex", ";".join(filter_parts),
        "-map", cur_label,
        "-c:v", "libx264", "-preset", ff_preset, "-crf", ff_crf, "-pix_fmt", "yuv420p",
        "-movflags", "+faststart", str(out_mp4),
    ]
    res = subprocess.run(cmd, capture_output=True, encoding="utf-8", errors="replace", timeout=360)
    if res.returncode == 0 and out_mp4.is_file() and out_mp4.stat().st_size > 0:
        return cur_dur

    concat_txt = out_mp4.with_suffix(".fallback.txt")
    concat_txt.write_text("\n".join(f"file '{p.resolve().as_posix()}'" for p in mp4s), encoding="utf-8")
    subprocess.run(
        [
            ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
            "-f", "concat", "-safe", "0", "-i", str(concat_txt),
            "-c", "copy", str(out_mp4),
        ],
        check=True,
        timeout=240,
    )
    return sum(durs)


def _stitch_scenes_with_xfade(
    *,
    scene_mp4s: list[Path],
    scenes: list[dict[str, Any]],
    fps: int,
    out_silent_mp4: Path,
    ffmpeg: str,
    ff_preset: str = "veryfast",
    ff_crf: str = "19",
) -> tuple[float, list[float]]:
    """Stitch arbitrary numbers of scenes using tree-chunked FFmpeg xfade; returns (total_dur, start_times)."""
    start_times, boundaries, expected_total = _compute_timeline_offsets(scenes, fps)
    durs = [max(1, int(s["duration_frames"])) / fps for s in scenes]
    has_xfade = any(tr != "cut" and ov > 0 for tr, ov in boundaries[1:])

    if not has_xfade:
        concat_txt = out_silent_mp4.parent / "video_concat.txt"
        concat_txt.write_text("\n".join(f"file '{p.resolve().as_posix()}'" for p in scene_mp4s), encoding="utf-8")
        subprocess.run(
            [
                ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
                "-f", "concat", "-safe", "0", "-i", str(concat_txt),
                "-c", "copy", str(out_silent_mp4),
            ],
            check=True,
            timeout=240,
        )
        return sum(durs), start_times

    chunk_size = 10
    cur_mp4s = list(scene_mp4s)
    cur_durs = list(durs)
    cur_trs = list(boundaries)
    level = 0
    with tempfile.TemporaryDirectory(prefix="xfade-tree-", dir=out_silent_mp4.parent) as tree_tmp:
        tree_dir = Path(tree_tmp)
        while len(cur_mp4s) > chunk_size:
            next_mp4s: list[Path] = []
            next_durs: list[float] = []
            next_trs: list[tuple[str, float]] = []
            for g_idx, start in enumerate(range(0, len(cur_mp4s), chunk_size)):
                end = min(len(cur_mp4s), start + chunk_size)
                group_mp4s = cur_mp4s[start:end]
                group_durs = cur_durs[start:end]
                group_trs = [("cut", 0.0)] + cur_trs[start + 1:end]
                group_out = tree_dir / f"lvl{level}_grp{g_idx}.mp4"
                gdur = _merge_video_group_xfade(
                    mp4s=group_mp4s,
                    durs=group_durs,
                    transitions=group_trs,
                    fps=fps,
                    out_mp4=group_out,
                    ffmpeg=ffmpeg,
                    ff_preset=ff_preset,
                    ff_crf=ff_crf,
                )
                next_mp4s.append(group_out)
                next_durs.append(gdur)
                next_trs.append(cur_trs[start])
            cur_mp4s, cur_durs, cur_trs = next_mp4s, next_durs, next_trs
            level += 1

        final_dur = _merge_video_group_xfade(
            mp4s=cur_mp4s,
            durs=cur_durs,
            transitions=cur_trs,
            fps=fps,
            out_mp4=out_silent_mp4,
            ffmpeg=ffmpeg,
            ff_preset=ff_preset,
            ff_crf=ff_crf,
        )
    # Recompute linear fallback starts only if concat fallback altered total length noticeably
    if abs(final_dur - sum(durs)) < 0.01 and abs(expected_total - sum(durs)) > 0.2:
        lin_starts: list[float] = []
        acc = 0.0
        for d in durs:
            lin_starts.append(acc)
            acc += d
        return final_dur, lin_starts
    return final_dur, start_times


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
    start_times_sec: list[float] | None,
    total_sec_override: float | None,
    work_dir: Path,
    ffmpeg: str,
) -> Path:
    project_id = project["id"]
    voice_parts: list[Path] = []
    sfx_events: list[tuple[int, Path, float]] = []
    starts = start_times_sec or [
        sum(int(scenes[j]["duration_frames"]) for j in range(i)) / fps
        for i in range(len(scenes))
    ]

    for idx, scene in enumerate(scenes):
        sid = scene["scene_id"]
        raw_dur = max(0.05, int(scene["duration_frames"]) / fps)
        if idx < len(scenes) - 1:
            slot_sec = max(0.05, starts[idx + 1] - starts[idx])
        else:
            slot_sec = raw_dur
        part_wav = work_dir / f"v_{idx:04d}_{sid}.wav"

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
                    "-af", f"apad=whole_dur={slot_sec:.6f}",
                    "-t", f"{slot_sec:.6f}",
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
                    "-t", f"{slot_sec:.6f}",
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
                sfx_events.append((round(starts[idx] * 1000), Path(sfx_asset["path"]).resolve(), 0.55))

    auto_sfx = bool((project.get("storyboard") or {}).get("auto_sfx", True))
    sfx_events.extend(resolve_auto_sfx_events(scenes, fps, auto_sfx=auto_sfx))

    concat_list = work_dir / "voice_concat.txt"
    concat_list.write_text("\n".join(f"file '{p.as_posix()}'" for p in voice_parts), encoding="utf-8")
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

    total_sec = total_sec_override or (sum(int(s["duration_frames"]) for s in scenes) / fps)
    default_bgm_id = (project.get("storyboard") or {}).get("bgm_asset_id") or project.get("bgm_asset_id")
    bgm_vol = float((project.get("storyboard") or {}).get("bgm_volume") or project.get("bgm_volume") or 0.14)

    # Support Multi-BGM mood switching across chapters/scenes
    bgm_segs: list[tuple[str | None, float]] = []
    for idx, sc in enumerate(scenes):
        eff_bgm = sc.get("bgm_asset_id") or default_bgm_id
        seg_dur = (starts[idx + 1] - starts[idx]) if idx < len(scenes) - 1 else max(0.05, total_sec - starts[idx])
        if bgm_segs and bgm_segs[-1][0] == eff_bgm:
            bgm_segs[-1] = (eff_bgm, bgm_segs[-1][1] + seg_dur)
        else:
            bgm_segs.append((eff_bgm, seg_dur))

    resolved_bgm_segs: list[tuple[Path | None, float]] = []
    for bid, sdur in bgm_segs:
        bpath: Path | None = None
        if bid:
            ba = get_asset(bid)
            if ba and Path(ba["path"]).is_file():
                bpath = Path(ba["path"]).resolve()
        resolved_bgm_segs.append((bpath, sdur))

    has_any_bgm = any(bp is not None for bp, _ in resolved_bgm_segs)
    bgm_path: Path | None = None
    if has_any_bgm:
        non_empty = [bp for bp, _ in resolved_bgm_segs if bp is not None]
        if len(resolved_bgm_segs) == 1 and non_empty:
            bgm_path = non_empty[0]
        else:
            bgm_part_files: list[Path] = []
            for s_idx, (bp, sdur) in enumerate(resolved_bgm_segs):
                seg_wav = work_dir / f"bgm_seg_{s_idx:03d}.wav"
                if bp is not None:
                    subprocess.run(
                        [
                            ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
                            "-stream_loop", "-1", "-i", str(bp),
                            "-t", f"{max(0.1, sdur):.6f}",
                            "-af", "afade=t=in:st=0:d=0.3",
                            "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le",
                            str(seg_wav),
                        ],
                        check=True,
                        timeout=60,
                    )
                else:
                    subprocess.run(
                        [
                            ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
                            "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo",
                            "-t", f"{max(0.1, sdur):.6f}",
                            "-c:a", "pcm_s16le", str(seg_wav),
                        ],
                        check=True,
                        timeout=30,
                    )
                bgm_part_files.append(seg_wav)
            bgm_list = work_dir / "bgm_concat.txt"
            bgm_list.write_text("\n".join(f"file '{p.as_posix()}'" for p in bgm_part_files), encoding="utf-8")
            combined_bgm = work_dir / "bgm_combined.wav"
            subprocess.run(
                [
                    ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
                    "-f", "concat", "-safe", "0", "-i", str(bgm_list),
                    "-c:a", "pcm_s16le", str(combined_bgm),
                ],
                check=True,
                timeout=90,
            )
            bgm_path = combined_bgm

    has_voice = _wav_has_sound(voice_track)
    has_audio = has_voice or bgm_path is not None or bool(sfx_events)
    final_audio = work_dir / "final_audio.m4a"

    if not has_audio:
        subprocess.run(
            [
                ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
                "-i", str(voice_track),
                "-t", f"{total_sec:.6f}",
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
            mix_labels = ["[voice]", "[bgm_plain]"]

    next_idx = 2 if bgm_path else 1
    for offset_ms, sfx_path, gain in sfx_events[:18]:
        inputs.extend(["-i", str(sfx_path)])
        lbl = f"[sfx{next_idx}]"
        filter_parts.append(
            f"[{next_idx}:a]aformat=sample_rates=48000:channel_layouts=stereo,"
            f"volume={gain:.2f},adelay={offset_ms}|{offset_ms}{lbl}"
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
        subprocess.run(
            [
                ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
                "-i", str(voice_track),
                "-t", f"{total_sec:.6f}",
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
        "preset": base_spec.get("preset") or "impact_yellow",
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
    use_v2 = project.get("renderer_mode", "v2_template") == "v2_template" or "preset" in base_spec

    out_png.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="thumb-render-") as tmp:
        tmp_dir = Path(tmp)
        spec_path = tmp_dir / "thumb.json"
        manifest_path = tmp_dir / "assets.json"
        spec_path.write_text(json.dumps(spec, ensure_ascii=False), encoding="utf-8")
        manifest_path.write_text(json.dumps(asset_paths, ensure_ascii=False), encoding="utf-8")
        subprocess.run(
            [
                _node_executable(), "render.mjs", "thumbnail-v2" if use_v2 else "thumbnail",
                str(spec_path), str(out_png),
                "--assets", str(manifest_path),
            ],
            cwd=FRONTEND_DIR,
            check=True,
            timeout=45,
        )
    return out_png


def _validate_final_mp4(mp4_path: Path, ffprobe: str, fps: int, width: int, height: int) -> dict[str, Any]:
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
        or int(video_stream.get("nb_read_frames", 0)) < 1
    ):
        raise RenderError(f"Thông số video ngoài chuẩn dự kiến: {video_stream}", status_code=500)
    return {
        "video": {
            "codec": video_stream["codec_name"],
            "width": width,
            "height": height,
            "fps": fps,
            "frames": int(video_stream.get("nb_read_frames", 0)),
            "duration_sec": float(video_stream.get("duration", 0)),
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
        renderer_mode = options.get("renderer_mode") or demo.get("renderer_mode") or project.get("renderer_mode") or "v2_template"
        quality = str(options.get("quality") or "standard_1080p")
        show_progress_bar = bool(demo.get("show_progress_bar", True))
        burn_subtitles = options.get("burn_subtitles")
        if burn_subtitles is None:
            burn_subtitles = demo.get("burn_subtitles", project.get("burn_subtitles", True))
        palette = demo.get("palette") or project.get("palette")
        visual_theme = str(demo.get("visual_theme") or "auto")
        variant_seed = int(demo.get("variant_seed") or 0)
        channel_name = demo.get("channel_name") or project.get("channel_name")
        demo_fps = int(demo["fps"])
        width, height, fps, ff_preset, ff_crf = _resolve_quality_profile(quality, aspect, demo_fps)

        scene_ids = options.get("scene_ids")
        scenes = demo["scenes"]
        if scene_ids:
            wanted = set(scene_ids)
            scenes = [s for s in scenes if s["scene_id"] in wanted]
            if not scenes:
                raise RenderError("Không có cảnh nào khớp danh sách chọn để xuất.", status_code=400)

        scenes = _rescale_scenes_for_fps(_hydrate_custom_characters(scenes), demo_fps, fps)
        update_job(job_id, status="running", progress=0, total_steps=len(scenes) + 2, message="Đang chuẩn bị tài nguyên & cache...")
        asset_paths, asset_hashes = _collect_asset_manifest(scenes)
        renderer_hash = _renderer_version_hash()
        scene_cache_dir = get_cache_dir() / "scenes"
        scene_cache_dir.mkdir(parents=True, exist_ok=True)

        scene_mp4s: list[Path | None] = [None] * len(scenes)
        to_render: list[tuple[int, dict[str, Any], Path]] = []
        cache_hits = 0

        for idx, scene in enumerate(scenes):
            key = _scene_cache_key(
                scene=scene,
                scene_index=idx,
                total_scenes=len(scenes),
                fps=fps,
                aspect=aspect,
                width=width,
                height=height,
                ff_preset=ff_preset,
                ff_crf=ff_crf,
                renderer_mode=renderer_mode,
                show_progress_bar=show_progress_bar,
                palette=palette,
                visual_theme=visual_theme,
                variant_seed=variant_seed,
                channel_name=channel_name,
                burn_subtitles=bool(burn_subtitles),
                asset_hashes=asset_hashes,
                renderer_hash=renderer_hash,
            )
            cached_mp4 = scene_cache_dir / f"{key}.mp4"
            if cached_mp4.is_file() and cached_mp4.stat().st_size > 0:
                cache_hits += 1
                scene_mp4s[idx] = cached_mp4
            else:
                to_render.append((idx, scene, cached_mp4))

        done_count = cache_hits
        if done_count > 0:
            update_job(job_id, progress=done_count, message=f"Cache hit {cache_hits}/{len(scenes)} cảnh, đang render {len(to_render)} cảnh...")

        if to_render:
            max_workers = max(1, min(4, load_settings().render_concurrency))
            lock = threading.Lock()

            def _on_done(idx: int, out_path: Path) -> None:
                nonlocal done_count
                scene_mp4s[idx] = out_path
                with lock:
                    done_count += 1
                    update_job(
                        job_id,
                        progress=done_count,
                        message=f"Xong {done_count}/{len(scenes)} cảnh ({quality}, luồng x{max_workers})",
                    )

            if renderer_mode == "v2_template" and len(to_render) >= 2:
                rendered_map = _render_scenes_with_persistent_workers(
                    jobs_list=to_render,
                    max_workers=max_workers,
                    total_scenes=len(scenes),
                    fps=fps,
                    aspect=aspect,
                    width=width,
                    height=height,
                    ff_preset=ff_preset,
                    ff_crf=ff_crf,
                    renderer_mode=renderer_mode,
                    show_progress_bar=show_progress_bar,
                    palette=palette,
                    visual_theme=visual_theme,
                    variant_seed=variant_seed,
                    channel_name=channel_name,
                    burn_subtitles=bool(burn_subtitles),
                    asset_paths=asset_paths,
                    ffmpeg=ffmpeg,
                    cancel_event=cancel_event,
                    on_scene_done=_on_done,
                )
                for idx, out_p in rendered_map.items():
                    scene_mp4s[idx] = out_p
            else:
                def _worker(item: tuple[int, dict[str, Any], Path]) -> tuple[int, Path]:
                    idx, sc, out_path = item
                    if cancel_event.is_set():
                        raise RenderCancelled("Đã hủy tác vụ render.")
                    _render_single_scene_mp4(
                        scene=sc,
                        scene_index=idx,
                        total_scenes=len(scenes),
                        fps=fps,
                        aspect=aspect,
                        width=width,
                        height=height,
                        ff_preset=ff_preset,
                        ff_crf=ff_crf,
                        renderer_mode=renderer_mode,
                        show_progress_bar=show_progress_bar,
                        palette=palette,
                        visual_theme=visual_theme,
                        variant_seed=variant_seed,
                        channel_name=channel_name,
                        burn_subtitles=bool(burn_subtitles),
                        asset_paths=asset_paths,
                        out_mp4=out_path,
                        ffmpeg=ffmpeg,
                        cancel_event=cancel_event,
                    )
                    return idx, out_path

                with ThreadPoolExecutor(max_workers=max_workers) as pool:
                    futures = [pool.submit(_worker, item) for item in to_render]
                    for fut in as_completed(futures):
                        idx, out_path = fut.result()
                        _on_done(idx, out_path)

        if cancel_event.is_set():
            raise RenderCancelled("Đã hủy tác vụ render.")

        update_job(job_id, message="Đang ghép chuyển cảnh mượt, trộn Auto-SFX + Multi-BGM (-14 LUFS)...")
        export_dir = get_exports_dir() / project["id"] / "exports" / job_id
        export_dir.mkdir(parents=True, exist_ok=True)
        resolved_mp4s = [p for p in scene_mp4s if p is not None]

        with tempfile.TemporaryDirectory(prefix="mux-") as tmp:
            work_dir = Path(tmp)
            silent_mp4 = work_dir / "silent.mp4"
            stitched_dur, start_times_sec = _stitch_scenes_with_xfade(
                scene_mp4s=resolved_mp4s,
                scenes=scenes,
                fps=fps,
                out_silent_mp4=silent_mp4,
                ffmpeg=ffmpeg,
                ff_preset=ff_preset,
                ff_crf=ff_crf,
            )

            audio_m4a = _build_timeline_audio(
                project=project,
                scenes=scenes,
                fps=fps,
                start_times_sec=start_times_sec,
                total_sec_override=stitched_dur,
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
                timeout=180,
            )
            tmp_final.replace(final_mp4)
            voice_wav = work_dir / "voice_track.wav"
            if voice_wav.is_file() and _wav_has_sound(voice_wav):
                shutil.copy2(voice_wav, export_dir / "voice_master.wav")

        probe_report = _validate_final_mp4(final_mp4, ffprobe, fps, width, height)

        srt_text = build_srt(scenes, fps, start_times_sec=start_times_sec)
        (export_dir / "subtitles.ja.srt").write_text(srt_text, encoding="utf-8")

        chapters: list[str] = []
        for idx, s in enumerate(scenes):
            label = s.get("title_ja") or s["scene_id"]
            ts_sec = start_times_sec[idx] if idx < len(start_times_sec) else 0.0
            chapters.append(f"{_format_chapter_ts(ts_sec)} {label}")
        (export_dir / "chapters.txt").write_text("\n".join(chapters) + "\n", encoding="utf-8")

        script_lines = [f"[{s['scene_id']}] {s.get('title_ja') or ''}\n{s['narration_ja']}\n" for s in scenes]
        (export_dir / "script.ja.txt").write_text("\n".join(script_lines), encoding="utf-8")

        seo = project.get("seo") or {}
        desc_parts = [seo.get("description_ja") or project.get("topic") or ""]
        desc_parts.append("\n--- Chapters ---\n" + "\n".join(chapters))
        if project.get("source_notes"):
            desc_parts.append("\n--- References ---\n" + project["source_notes"])

        # Collect copyright attribution ledger for web media & external assets
        media_credits_ledger: list[dict[str, Any]] = []
        credit_desc_lines: list[str] = []
        seen_credit_assets: set[str] = set()
        for idx, s in enumerate(scenes):
            ts_label = _format_chapter_ts(start_times_sec[idx] if idx < len(start_times_sec) else 0.0)
            s_asset_ids: list[str] = []
            for k in ("evidence_asset_id", "background_asset_id", "video_asset_id"):
                if s.get(k):
                    s_asset_ids.append(s[k])
            for sec_id in s.get("secondary_asset_ids") or []:
                if sec_id:
                    s_asset_ids.append(sec_id)
            for aid in s_asset_ids:
                asset = get_asset(aid)
                if not asset:
                    continue
                lic = str(asset.get("license") or "")
                credit_txt = str(asset.get("credit") or "")
                src_url = str(asset.get("source_url") or "")
                lic_url = str(asset.get("license_url") or "")
                author_txt = str(asset.get("author") or "")
                attr_req = bool(asset.get("attribution_required"))
                if not (src_url or attr_req or lic.startswith(("CC", "cc", "PDM", "Public Domain", "pexels", "pixabay", "openverse", "wikimedia"))):
                    continue
                media_credits_ledger.append(
                    {
                        "scene_id": s["scene_id"],
                        "timestamp": ts_label,
                        "asset_id": aid,
                        "title": asset.get("name", ""),
                        "author": author_txt,
                        "credit": credit_txt,
                        "license": lic,
                        "license_url": lic_url,
                        "source_url": src_url,
                        "attribution_required": attr_req,
                    }
                )
                if aid not in seen_credit_assets and (attr_req or credit_txt):
                    seen_credit_assets.add(aid)
                    url_part = f" ({src_url})" if src_url else ""
                    lic_part = f" [{lic}]" if lic else ""
                    credit_desc_lines.append(f"・{ts_label} {credit_txt or asset.get('name', '')}{lic_part}{url_part}")

        if credit_desc_lines:
            desc_parts.append("\n【参考資料・画像クレジット】\n" + "\n".join(credit_desc_lines))
        (export_dir / "description.ja.txt").write_text("\n".join(desc_parts).strip() + "\n", encoding="utf-8")
        (export_dir / "media_credits.json").write_text(
            json.dumps({"project_id": project["id"], "credits": media_credits_ledger}, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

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
            "renderer_mode": renderer_mode,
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
            message=f"Hoàn tất {renderer_mode} ({cache_hits}/{len(scenes)} cảnh dùng cache).",
            result={
                "export_dir": str(export_dir),
                "aspect": aspect,
                "renderer_mode": renderer_mode,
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
