from __future__ import annotations

import base64
import hashlib
import json
from pathlib import Path
import queue
import subprocess
import tempfile
import threading
import time
from typing import Any, Literal
from urllib.parse import urlparse
import uuid

import httpx

from backend.config import AppSettings, get_assets_dir, load_settings
from backend.db import (
    create_job,
    get_ai_cache,
    get_asset,
    get_project,
    record_ai_usage,
    save_ai_cache,
    save_asset_record,
    update_job,
    update_project,
)
from backend.diagnostics import media_executable
from backend.providers.gemini import GEMINI_API_BASE, _today_requests_count


class VideoGenError(RuntimeError):
    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.status_code = status_code


def _probe_duration_ms(mp4_path: Path) -> int | None:
    ffprobe = media_executable("ffprobe")
    if not ffprobe or not mp4_path.is_file():
        return None
    try:
        res = subprocess.run(
            [
                ffprobe, "-v", "error", "-show_entries", "format=duration",
                "-of", "default=noprint_wrappers=1:nokey=1", str(mp4_path),
            ],
            check=True,
            capture_output=True,
            text=True,
            timeout=15,
        )
        sec = float(res.stdout.strip() or "0")
        return max(1, round(sec * 1000)) if sec > 0 else None
    except (subprocess.SubprocessError, ValueError, OSError):
        return None


def _save_video_asset(
    mp4_bytes: bytes,
    *,
    name: str,
    credit: str,
    license_name: str,
    tags: list[str],
) -> dict[str, Any]:
    asset_id = f"vid_{uuid.uuid4().hex[:10]}"
    out_path = get_assets_dir() / f"{asset_id}.mp4"
    out_path.write_bytes(mp4_bytes)
    dur_ms = _probe_duration_ms(out_path)
    sha = hashlib.sha256(mp4_bytes).hexdigest()
    return save_asset_record(
        {
            "id": asset_id,
            "kind": "video_clip",
            "name": name[:120],
            "filename": f"{asset_id}.mp4",
            "mime_type": "video/mp4",
            "path": str(out_path),
            "sha256": sha,
            "size_bytes": len(mp4_bytes),
            "duration_ms": dur_ms,
            "credit": credit[:200],
            "license": license_name[:80],
            "tags": tags[:10],
        }
    )


def generate_kenburns_video_asset(
    *,
    image_path: Path | None,
    duration_sec: float = 6.0,
    fps: int = 30,
    aspect: Literal["16:9", "9:16"] = "16:9",
    camera_motion: str = "zoom_in",
    name: str = "Ken Burns Clip",
    bypass_cache: bool = False,
) -> dict[str, Any]:
    """Turn a static image into a smooth, anti-jitter 2x-upsampled Ken Burns MP4 offline."""
    if not image_path or not image_path.is_file():
        raise VideoGenError(
            "Cảnh này chưa có ảnh nền. Hãy bấm 'Gen ảnh AI' hoặc tải ảnh nền trước khi tạo video Ken Burns 0đ.",
            status_code=400,
        )
    ffmpeg = media_executable("ffmpeg")
    if not ffmpeg:
        raise VideoGenError("Thiếu FFmpeg trong hệ thống. Hãy cài FFmpeg để tạo video Ken Burns.", status_code=400)

    dur = max(2.0, min(25.0, float(duration_sec)))
    fps_val = max(15, min(60, int(fps)))
    frames = max(30, round(dur * fps_val))
    width, height = (1080, 1920) if aspect == "9:16" else (1920, 1080)
    up_w, up_h = width * 2, height * 2

    img_sha = hashlib.sha256(image_path.read_bytes()).hexdigest()[:16]
    cache_key = hashlib.sha256(
        json.dumps(
            {
                "provider": "kenburns_v1",
                "img_sha": img_sha,
                "frames": frames,
                "fps": fps_val,
                "aspect": aspect,
                "motion": camera_motion,
            },
            sort_keys=True,
        ).encode("utf-8")
    ).hexdigest()

    if not bypass_cache:
        cached = get_ai_cache(cache_key)
        if cached and cached.get("asset_id"):
            existing = get_asset(cached["asset_id"])
            if existing and Path(existing["path"]).is_file():
                return {"asset": existing, "cached": True, "provider": "kenburns", "model": "ffmpeg-kenburns-pro"}

    # Build zoompan expression with 2x intermediate frame size to avoid jitter
    t_norm = f"(on/{max(1, frames - 1)})"
    if camera_motion == "zoom_out":
        zp = f"zoompan=z='1.18-0.18*{t_norm}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={frames}:s={width}x{height}:fps={fps_val}"
    elif camera_motion == "pan_left":
        zp = f"zoompan=z='1.16':x='(iw-iw/zoom)*(1-{t_norm})':y='ih/2-(ih/zoom/2)':d={frames}:s={width}x{height}:fps={fps_val}"
    elif camera_motion == "pan_right":
        zp = f"zoompan=z='1.16':x='(iw-iw/zoom)*{t_norm}':y='ih/2-(ih/zoom/2)':d={frames}:s={width}x{height}:fps={fps_val}"
    elif camera_motion == "static":
        zp = f"zoompan=z='1.03':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={frames}:s={width}x{height}:fps={fps_val}"
    else:  # zoom_in / auto / dolly_cinematic
        zp = f"zoompan=z='1.0+0.18*{t_norm}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={frames}:s={width}x{height}:fps={fps_val}"

    vf = (
        f"scale={up_w}:{up_h}:force_original_aspect_ratio=increase,"
        f"crop={up_w}:{up_h},setsar=1,{zp},vignette=PI/7,format=yuv420p"
    )

    with tempfile.TemporaryDirectory(prefix="kb-pro-") as tmp:
        out_mp4 = Path(tmp) / "kenburns.mp4"
        try:
            subprocess.run(
                [
                    ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
                    "-loop", "1", "-i", str(image_path),
                    "-vf", vf,
                    "-t", f"{dur:.3f}",
                    "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-movflags", "+faststart",
                    str(out_mp4),
                ],
                check=True,
                capture_output=True,
                text=True,
                timeout=90,
            )
        except subprocess.CalledProcessError as exc:
            err = (exc.stderr or str(exc))[:240]
            raise VideoGenError(f"FFmpeg Ken Burns lỗi: {err}", status_code=500) from exc

        asset = _save_video_asset(
            out_mp4.read_bytes(),
            name=name,
            credit="Ken Burns Pro (Local FFmpeg)",
            license_name="user-owned",
            tags=["kenburns", camera_motion],
        )

    save_ai_cache(cache_key, "kenburns", "ffmpeg-kenburns-pro", "video", {"asset_id": asset["id"]})
    return {"asset": asset, "cached": False, "provider": "kenburns", "model": "ffmpeg-kenburns-pro"}


def _extract_veo_video_bytes(op_data: dict[str, Any], client: httpx.Client, api_key: str) -> bytes:
    resp = op_data.get("response") or {}
    samples = (
        (resp.get("generateVideoResponse") or {}).get("generatedSamples")
        or resp.get("generatedSamples")
        or resp.get("predictions")
        or []
    )
    if not samples:
        raise VideoGenError("Google Veo hoàn tất nhưng không trả về video nào (có thể bị bộ lọc an toàn chặn).", status_code=502)

    first = samples[0]
    vid_obj = first.get("video") if isinstance(first, dict) and isinstance(first.get("video"), dict) else first
    if isinstance(vid_obj, dict):
        if vid_obj.get("bytesBase64Encoded"):
            return base64.b64decode(vid_obj["bytesBase64Encoded"])
        uri = vid_obj.get("uri") or vid_obj.get("url")
        if uri:
            dl = client.get(uri, headers={"x-goog-api-key": api_key}, follow_redirects=True, timeout=120.0)
            if dl.status_code >= 400:
                raise VideoGenError(f"Tải video Veo thất bại (HTTP {dl.status_code}).", status_code=502)
            return dl.content
    raise VideoGenError("Không đọc được luồng video từ phản hồi của Google Veo.", status_code=502)


def generate_veo_video_asset(
    *,
    prompt: str,
    style_bible: str = "",
    aspect: Literal["16:9", "9:16"] = "16:9",
    duration_sec: int = 6,
    camera_motion: str = "auto",
    reference_image_path: Path | None = None,
    use_first_frame: bool = True,
    name: str = "Veo AI Clip",
    settings: AppSettings | None = None,
    client: httpx.Client | None = None,
    bypass_cache: bool = False,
    poll_interval: float = 3.0,
    max_polls: int = 100,
    cancel_event: threading.Event | None = None,
) -> dict[str, Any]:
    cfg = settings or load_settings()
    if cfg.ai_mode != "GEMINI" or not cfg.gemini_api_key:
        raise VideoGenError("Cần bật chế độ Gemini và nhập GEMINI_API_KEY trong Cài đặt để gen video Veo.", status_code=400)
    if _today_requests_count() >= cfg.max_daily_requests:
        raise VideoGenError(f"Đã chạm giới hạn {cfg.max_daily_requests} request/ngày.", status_code=429)

    clean_prompt = prompt.strip()
    if not clean_prompt:
        raise VideoGenError("Cần nhập Video Prompt tiếng Anh để gen video AI.", status_code=400)

    motion_hint = f", camera {camera_motion.replace('_', ' ')}" if camera_motion and camera_motion != "auto" else ""
    style_prefix = f"{style_bible.strip()}. " if style_bible.strip() else ""
    full_prompt = f"{style_prefix}{clean_prompt}{motion_hint}. Smooth natural motion, crisp detail, no text, no subtitles, no watermark."

    dur = max(5, min(8, int(round(duration_sec))))
    model = cfg.gemini_video_model or "veo-2.0-generate-001"
    ref_sha = ""
    ref_bytes: bytes | None = None
    ref_mime = "image/png"
    if use_first_frame and reference_image_path and reference_image_path.is_file():
        ref_bytes = reference_image_path.read_bytes()
        ref_sha = hashlib.sha256(ref_bytes).hexdigest()[:16]
        ext = reference_image_path.suffix.lower()
        ref_mime = "image/jpeg" if ext in {".jpg", ".jpeg"} else "image/webp" if ext == ".webp" else "image/png"

    cache_key = hashlib.sha256(
        json.dumps(
            {
                "provider": "veo",
                "model": model,
                "prompt": full_prompt,
                "aspect": aspect,
                "duration": dur,
                "ref_sha": ref_sha,
            },
            sort_keys=True,
        ).encode("utf-8")
    ).hexdigest()

    if not bypass_cache:
        cached = get_ai_cache(cache_key)
        if cached and cached.get("asset_id"):
            existing = get_asset(cached["asset_id"])
            if existing and Path(existing["path"]).is_file():
                record_ai_usage("gemini", model, "video", 0, 0, True, "ok")
                return {"asset": existing, "cached": True, "provider": "veo", "model": model}

    headers = {"Content-Type": "application/json", "x-goog-api-key": cfg.gemini_api_key}
    instance: dict[str, Any] = {"prompt": full_prompt}
    if ref_bytes is not None:
        instance["image"] = {
            "bytesBase64Encoded": base64.b64encode(ref_bytes).decode("ascii"),
            "mimeType": ref_mime,
        }
    body = {
        "instances": [instance],
        "parameters": {
            "aspectRatio": "9:16" if aspect == "9:16" else "16:9",
            "durationSeconds": dur,
        },
    }

    def _run(c: httpx.Client) -> bytes:
        start_url = f"{GEMINI_API_BASE}/models/{model}:predictLongRunning"
        res = c.post(start_url, headers=headers, json=body, timeout=60.0)
        if res.status_code in (401, 403):
            raise VideoGenError("GEMINI_API_KEY không hợp lệ hoặc tài khoản chưa được mở quyền Google Veo.", status_code=401)
        if res.status_code == 404:
            raise VideoGenError(
                f"Model {model} chưa khả dụng trên API tier hiện tại. Hãy thử đổi model Veo trong Cài đặt, hoặc dùng 'Video chuyển động 0đ (Ken Burns)' / Pexels B-roll.",
                status_code=400,
            )
        if res.status_code == 429:
            raise VideoGenError("Google Veo đang giới hạn quota (429). Bạn có thể dùng Ken Burns Pro 0đ hoặc thử lại sau.", status_code=429)
        if res.status_code >= 400:
            raise VideoGenError(f"Google Veo lỗi HTTP {res.status_code}: {res.text[:250]}", status_code=502)

        op_data = res.json()
        op_name = op_data.get("name")
        if op_data.get("done"):
            return _extract_veo_video_bytes(op_data, c, cfg.gemini_api_key)
        if not op_name:
            raise VideoGenError("Google Veo không trả về operation ID.", status_code=502)

        poll_url = f"{GEMINI_API_BASE}/{op_name.lstrip('/')}"
        for _ in range(max_polls):
            if cancel_event and cancel_event.is_set():
                raise VideoGenError("Đã hủy tác vụ gen video Veo.", status_code=499)
            if poll_interval > 0:
                time.sleep(poll_interval)
            pres = c.get(poll_url, headers={"x-goog-api-key": cfg.gemini_api_key}, timeout=30.0)
            if pres.status_code >= 400:
                raise VideoGenError(f"Lỗi kiểm tra tiến độ Veo (HTTP {pres.status_code}): {pres.text[:200]}", status_code=502)
            pdata = pres.json()
            if pdata.get("done"):
                if pdata.get("error"):
                    err_msg = pdata["error"].get("message", str(pdata["error"]))
                    raise VideoGenError(f"Google Veo tạo video thất bại: {err_msg}", status_code=502)
                return _extract_veo_video_bytes(pdata, c, cfg.gemini_api_key)
        raise VideoGenError("Google Veo quá thời gian chờ tạo video.", status_code=504)

    try:
        if client is not None:
            mp4_bytes = _run(client)
        else:
            with httpx.Client(timeout=120.0) as c:
                mp4_bytes = _run(c)
    except httpx.HTTPError as exc:
        raise VideoGenError(f"Lỗi kết nối Google Veo: {exc}", status_code=502) from exc

    asset = _save_video_asset(
        mp4_bytes,
        name=name,
        credit=f"AI Video ({model})",
        license_name="ai-generated",
        tags=["ai-video", "veo", model],
    )
    save_ai_cache(cache_key, "gemini", model, "video", {"asset_id": asset["id"]})
    record_ai_usage("gemini", model, "video", 0, 0, False, "ok")
    return {"asset": asset, "cached": False, "provider": "veo", "model": model}


def search_pexels_videos(
    query: str,
    *,
    aspect: Literal["16:9", "9:16"] = "16:9",
    per_page: int = 8,
    client: httpx.Client | None = None,
) -> list[dict[str, Any]]:
    cfg = load_settings()
    if not cfg.pexels_api_key:
        raise VideoGenError(
            "Chưa nhập PEXELS_API_KEY trong Cài đặt (đăng ký miễn phí tại pexels.com/api để tìm kho B-roll HD).",
            status_code=400,
        )
    clean_q = query.strip()
    if not clean_q:
        raise VideoGenError("Cần nhập từ khóa tìm B-roll (khuyên dùng tiếng Anh).", status_code=400)

    orientation = "portrait" if aspect == "9:16" else "landscape"
    params = {"query": clean_q, "orientation": orientation, "per_page": max(1, min(15, per_page))}
    headers = {"Authorization": cfg.pexels_api_key}

    try:
        if client is not None:
            res = client.get("https://api.pexels.com/videos/search", params=params, headers=headers, timeout=15.0)
        else:
            with httpx.Client(timeout=15.0) as c:
                res = c.get("https://api.pexels.com/videos/search", params=params, headers=headers)
    except httpx.HTTPError as exc:
        raise VideoGenError(f"Lỗi kết nối Pexels API: {exc}", status_code=502) from exc

    if res.status_code in (401, 403):
        raise VideoGenError("PEXELS_API_KEY không hợp lệ hoặc bị từ chối.", status_code=401)
    if res.status_code >= 400:
        raise VideoGenError(f"Pexels API lỗi HTTP {res.status_code}: {res.text[:200]}", status_code=502)

    results: list[dict[str, Any]] = []
    for v in res.json().get("videos") or []:
        files = [f for f in (v.get("video_files") or []) if f.get("file_type") == "video/mp4" and f.get("link")]
        # Pick best HD MP4 <= 1920px wide
        hd_files = [f for f in files if int(f.get("width") or 0) <= 1920] or files
        hd_files.sort(key=lambda f: int(f.get("width") or 0), reverse=True)
        if not hd_files:
            continue
        best = hd_files[0]
        user = v.get("user") or {}
        results.append(
            {
                "pexels_id": v.get("id"),
                "duration_sec": int(v.get("duration") or 5),
                "thumbnail_url": v.get("image") or "",
                "author": user.get("name") or "Pexels Creator",
                "page_url": v.get("url") or "",
                "download_url": best["link"],
                "width": int(best.get("width") or 1280),
                "height": int(best.get("height") or 720),
            }
        )
    return results


def _validate_pexels_download_url(url: str) -> None:
    parsed = urlparse(url.strip())
    host = (parsed.hostname or "").lower()
    allowed = host.endswith("pexels.com") or host.endswith("vimeo.com")
    if parsed.scheme != "https" or not allowed:
        raise VideoGenError("URL tải stock video không hợp lệ (chỉ cho phép HTTPS từ pexels.com / vimeo.com).", status_code=400)


def import_pexels_video_asset(
    download_url: str,
    *,
    title: str = "Pexels B-roll",
    author: str = "",
    pexels_id: int | str = "",
    client: httpx.Client | None = None,
) -> dict[str, Any]:
    _validate_pexels_download_url(download_url)
    try:
        if client is not None:
            res = client.get(download_url, follow_redirects=True, timeout=60.0)
        else:
            with httpx.Client(timeout=60.0) as c:
                res = c.get(download_url, follow_redirects=True)
    except httpx.HTTPError as exc:
        raise VideoGenError(f"Không tải được video Pexels: {exc}", status_code=502) from exc

    if res.status_code >= 400 or not res.content:
        raise VideoGenError(f"Tải video Pexels thất bại (HTTP {res.status_code}).", status_code=502)
    if len(res.content) > 85 * 1024 * 1024:
        raise VideoGenError("Video B-roll vượt quá giới hạn 85MB.", status_code=400)

    return _save_video_asset(
        res.content,
        name=title[:120],
        credit=f"Pexels: {author or 'Free Stock'} (ID {pexels_id})".strip(),
        license_name="pexels-free",
        tags=["stock_broll", "pexels"],
    )


def _mime_for_path(path: Path, default: str = "image/png") -> str:
    ext = path.suffix.lower()
    return {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
        ".wav": "audio/wav",
        ".mp3": "audio/mpeg",
    }.get(ext, default)


def _file_data_uri(path: Path) -> str:
    mime = _mime_for_path(path)
    b64 = base64.b64encode(path.read_bytes()).decode("ascii")
    return f"data:{mime};base64,{b64}"


def _build_comfyui_workflow(
    workflow_kind: str,
    *,
    prompt: str,
    image_filename: str | None,
    width: int,
    height: int,
    seed: int = 42,
) -> dict[str, Any]:
    if workflow_kind == "ltx_video":
        return {
            "1": {"class_type": "LTXVConditioning", "inputs": {"positive": prompt, "width": width, "height": height, "length": 97}},
            "2": {"class_type": "SamplerCustomAdvanced", "inputs": {"seed": seed, "steps": 24, "cfg": 3.5}},
            "3": {"class_type": "VHS_VideoCombine", "inputs": {"images": ["2", 0], "frame_rate": 24, "format": "video/h264-mp4"}},
        }
    if workflow_kind == "liveportrait":
        return {
            "1": {"class_type": "LoadImage", "inputs": {"image": image_filename or "portrait.png"}},
            "2": {"class_type": "LivePortraitProcess", "inputs": {"source_image": ["1", 0], "prompt": prompt}},
            "3": {"class_type": "VHS_VideoCombine", "inputs": {"images": ["2", 0], "frame_rate": 30, "format": "video/h264-mp4"}},
        }
    if workflow_kind == "wan2_t2v" or not image_filename:
        return {
            "1": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt}},
            "2": {"class_type": "EmptyHunyuanLatentVideo", "inputs": {"width": width, "height": height, "length": 81}},
            "3": {"class_type": "KSampler", "inputs": {"seed": seed, "steps": 25, "cfg": 6.0, "latent_image": ["2", 0]}},
            "4": {"class_type": "VHS_VideoCombine", "inputs": {"images": ["3", 0], "frame_rate": 24, "format": "video/h264-mp4"}},
        }
    return {
        "1": {"class_type": "LoadImage", "inputs": {"image": image_filename}},
        "2": {"class_type": "WanImageToVideo", "inputs": {"positive": prompt, "start_image": ["1", 0], "width": width, "height": height, "length": 81}},
        "3": {"class_type": "KSampler", "inputs": {"seed": seed, "steps": 25, "cfg": 6.0, "latent_image": ["2", 0]}},
        "4": {"class_type": "VHS_VideoCombine", "inputs": {"images": ["3", 0], "frame_rate": 24, "format": "video/h264-mp4"}},
    }


def test_comfyui_connection(client: httpx.Client | None = None) -> dict[str, Any]:
    url = load_settings().comfyui_url.strip().rstrip("/")
    if not url:
        return {"ok": False, "message": "Chưa cấu hình COMFYUI_URL (vd: http://127.0.0.1:8188 hoặc URL RunPod/Vast.ai)."}
    try:
        if client is not None:
            res = client.get(f"{url}/system_stats", timeout=6.0)
        else:
            with httpx.Client(timeout=6.0) as c:
                res = c.get(f"{url}/system_stats")
        if res.status_code >= 400:
            return {"ok": False, "message": f"ComfyUI trả lỗi HTTP {res.status_code}."}
        data = res.json()
        devices = [d.get("name", "GPU") for d in (data.get("devices") or [])]
        return {
            "ok": True,
            "devices": devices,
            "message": f"Kết nối ComfyUI thành công! ({', '.join(devices) or 'Ready'})",
        }
    except (httpx.HTTPError, ValueError) as exc:
        return {"ok": False, "message": f"Không kết nối được ComfyUI tại {url}: {exc}"}


def generate_comfyui_video_asset(
    *,
    prompt: str,
    workflow_kind: str | None = None,
    style_bible: str = "",
    aspect: Literal["16:9", "9:16"] = "16:9",
    reference_image_path: Path | None = None,
    name: str = "ComfyUI Video",
    settings: AppSettings | None = None,
    client: httpx.Client | None = None,
    bypass_cache: bool = False,
    poll_interval: float = 2.0,
    max_polls: int = 150,
    cancel_event: threading.Event | None = None,
) -> dict[str, Any]:
    cfg = settings or load_settings()
    base_url = cfg.comfyui_url.strip().rstrip("/")
    if not base_url:
        raise VideoGenError("Chưa cấu hình COMFYUI_URL trong Cài đặt.", status_code=400)

    wf_kind = workflow_kind or cfg.comfyui_workflow or "wan2_i2v"
    clean_prompt = f"{style_bible.strip()}. {prompt.strip()}".strip(". ") or "Cinematic Japanese animation scene"
    width, height = (720, 1280) if aspect == "9:16" else (1280, 720)
    ref_sha = hashlib.sha256(reference_image_path.read_bytes()).hexdigest()[:16] if (reference_image_path and reference_image_path.is_file()) else ""
    cache_key = hashlib.sha256(
        json.dumps(
            {"provider": "comfyui", "wf": wf_kind, "prompt": clean_prompt, "aspect": aspect, "ref_sha": ref_sha},
            sort_keys=True,
        ).encode("utf-8")
    ).hexdigest()

    if not bypass_cache:
        cached = get_ai_cache(cache_key)
        if cached and cached.get("asset_id"):
            existing = get_asset(cached["asset_id"])
            if existing and Path(existing["path"]).is_file():
                return {"asset": existing, "cached": True, "provider": "comfyui", "model": wf_kind}

    def _run(c: httpx.Client) -> bytes:
        uploaded_name: str | None = None
        if reference_image_path and reference_image_path.is_file():
            up = c.post(
                f"{base_url}/upload/image",
                files={"image": (reference_image_path.name, reference_image_path.read_bytes(), _mime_for_path(reference_image_path))},
                timeout=30.0,
            )
            if up.status_code >= 400:
                raise VideoGenError(f"ComfyUI upload ảnh thất bại (HTTP {up.status_code}).", status_code=502)
            uploaded_name = up.json().get("name") or reference_image_path.name

        wf_json = _build_comfyui_workflow(
            wf_kind,
            prompt=clean_prompt,
            image_filename=uploaded_name,
            width=width,
            height=height,
        )
        sub = c.post(f"{base_url}/prompt", json={"prompt": wf_json}, timeout=30.0)
        if sub.status_code >= 400:
            raise VideoGenError(f"ComfyUI từ chối workflow (HTTP {sub.status_code}): {sub.text[:200]}", status_code=502)
        prompt_id = sub.json().get("prompt_id")
        if not prompt_id:
            raise VideoGenError("ComfyUI không trả về prompt_id.", status_code=502)

        for _ in range(max_polls):
            if cancel_event and cancel_event.is_set():
                raise VideoGenError("Đã hủy tác vụ ComfyUI.", status_code=499)
            if poll_interval > 0:
                time.sleep(poll_interval)
            hres = c.get(f"{base_url}/history/{prompt_id}", timeout=20.0)
            if hres.status_code >= 400:
                continue
            hist = hres.json().get(prompt_id) or {}
            outputs = hist.get("outputs") or {}
            for node_out in outputs.values():
                vids = node_out.get("videos") or node_out.get("gifs") or []
                if vids:
                    vinfo = vids[0]
                    view_params = {
                        "filename": vinfo["filename"],
                        "subfolder": vinfo.get("subfolder", ""),
                        "type": vinfo.get("type", "output"),
                    }
                    dl = c.get(f"{base_url}/view", params=view_params, timeout=120.0)
                    if dl.status_code == 200 and dl.content:
                        return dl.content
            if (hist.get("status") or {}).get("status_str") == "error":
                raise VideoGenError("ComfyUI chạy workflow bị lỗi.", status_code=502)
        raise VideoGenError("ComfyUI quá thời gian chờ tạo video.", status_code=504)

    try:
        if client is not None:
            mp4_bytes = _run(client)
        else:
            with httpx.Client(timeout=120.0) as c:
                mp4_bytes = _run(c)
    except httpx.HTTPError as exc:
        raise VideoGenError(f"Lỗi kết nối ComfyUI ({base_url}): {exc}", status_code=502) from exc

    asset = _save_video_asset(
        mp4_bytes,
        name=name,
        credit=f"ComfyUI ({wf_kind})",
        license_name="ai-generated",
        tags=["ai-video", "comfyui", wf_kind],
    )
    save_ai_cache(cache_key, "comfyui", wf_kind, "video", {"asset_id": asset["id"]})
    return {"asset": asset, "cached": False, "provider": "comfyui", "model": wf_kind}


def _validate_fal_output_url(url: str) -> None:
    parsed = urlparse(url.strip())
    host = (parsed.hostname or "").lower()
    allowed = (
        host.endswith("fal.media")
        or host.endswith("fal.ai")
        or host.endswith("cloudfront.net")
        or host.endswith("storage.googleapis.com")
    )
    if parsed.scheme != "https" or not allowed:
        raise VideoGenError("URL video trả về từ fal.ai không thuộc tên miền an toàn hợp lệ.", status_code=502)


def generate_fal_video_asset(
    *,
    prompt: str = "",
    model_id: str | None = None,
    aspect: Literal["16:9", "9:16"] = "16:9",
    reference_image_path: Path | None = None,
    audio_path: Path | None = None,
    name: str = "fal.ai Video",
    settings: AppSettings | None = None,
    client: httpx.Client | None = None,
    bypass_cache: bool = False,
    poll_interval: float = 2.0,
    max_polls: int = 120,
    cancel_event: threading.Event | None = None,
) -> dict[str, Any]:
    cfg = settings or load_settings()
    if not cfg.fal_api_key:
        raise VideoGenError("Chưa nhập FAL_API_KEY trong Cài đặt để chạy Kling / Wan2.2 / LivePortrait / MuseTalk.", status_code=400)

    model = (model_id or cfg.fal_video_model or "fal-ai/wan/v2.2-a14b/image-to-video").strip("/")
    ref_sha = hashlib.sha256(reference_image_path.read_bytes()).hexdigest()[:16] if (reference_image_path and reference_image_path.is_file()) else ""
    aud_sha = hashlib.sha256(audio_path.read_bytes()).hexdigest()[:16] if (audio_path and audio_path.is_file()) else ""
    cache_key = hashlib.sha256(
        json.dumps(
            {"provider": "fal", "model": model, "prompt": prompt.strip(), "aspect": aspect, "ref_sha": ref_sha, "aud_sha": aud_sha},
            sort_keys=True,
        ).encode("utf-8")
    ).hexdigest()

    if not bypass_cache:
        cached = get_ai_cache(cache_key)
        if cached and cached.get("asset_id"):
            existing = get_asset(cached["asset_id"])
            if existing and Path(existing["path"]).is_file():
                return {"asset": existing, "cached": True, "provider": "fal", "model": model}

    payload: dict[str, Any] = {}
    if prompt.strip():
        payload["prompt"] = prompt.strip()
    if "musetalk" in model or "live-portrait" in model:
        if not reference_image_path or not reference_image_path.is_file():
            raise VideoGenError("LivePortrait / MuseTalk cần có ảnh nhân vật hoặc ảnh nền cho cảnh này.", status_code=400)
        img_uri = _file_data_uri(reference_image_path)
        payload["source_image_url" if "musetalk" in model else "image_url"] = img_uri
        if "musetalk" in model:
            if not audio_path or not audio_path.is_file():
                raise VideoGenError("MuseTalk cần file giọng đọc cảnh (.wav) — hãy tạo TTS ở Bước 5 trước.", status_code=400)
            payload["audio_url"] = _file_data_uri(audio_path)
    else:
        payload["aspect_ratio"] = aspect
        if reference_image_path and reference_image_path.is_file():
            payload["image_url"] = _file_data_uri(reference_image_path)
        elif not prompt.strip():
            raise VideoGenError("Cần nhập Video Prompt để gen video fal.ai.", status_code=400)

    headers = {"Authorization": f"Key {cfg.fal_api_key}", "Content-Type": "application/json"}

    def _run(c: httpx.Client) -> bytes:
        sub = c.post(f"https://queue.fal.run/{model}", headers=headers, json=payload, timeout=60.0)
        if sub.status_code in (401, 403):
            raise VideoGenError("FAL_API_KEY không hợp lệ hoặc hết số dư.", status_code=401)
        if sub.status_code >= 400:
            raise VideoGenError(f"fal.ai lỗi HTTP {sub.status_code}: {sub.text[:250]}", status_code=502)

        qdata = sub.json()
        result_data: dict[str, Any] = qdata
        status_url = qdata.get("status_url")
        response_url = qdata.get("response_url")
        if status_url and response_url and qdata.get("status") != "COMPLETED":
            done = False
            for _ in range(max_polls):
                if cancel_event and cancel_event.is_set():
                    raise VideoGenError("Đã hủy tác vụ fal.ai.", status_code=499)
                if poll_interval > 0:
                    time.sleep(poll_interval)
                sres = c.get(status_url, headers=headers, timeout=30.0)
                if sres.status_code >= 400:
                    raise VideoGenError(f"Lỗi kiểm tra tiến độ fal.ai (HTTP {sres.status_code}).", status_code=502)
                st = sres.json()
                if st.get("status") == "COMPLETED":
                    rres = c.get(response_url, headers=headers, timeout=30.0)
                    if rres.status_code >= 400:
                        raise VideoGenError(f"Không lấy được kết quả fal.ai (HTTP {rres.status_code}).", status_code=502)
                    result_data = rres.json()
                    done = True
                    break
                if st.get("status") in {"FAILED", "ERROR"}:
                    raise VideoGenError(f"fal.ai tạo video thất bại: {st.get('error', 'Unknown')}", status_code=502)
            if not done:
                raise VideoGenError("fal.ai quá thời gian chờ tạo video.", status_code=504)

        vid_url = (result_data.get("video") or {}).get("url") or result_data.get("video_url")
        if not vid_url:
            raise VideoGenError("fal.ai không trả về đường dẫn video.", status_code=502)
        _validate_fal_output_url(vid_url)
        dl = c.get(vid_url, follow_redirects=True, timeout=120.0)
        if dl.status_code >= 400 or not dl.content:
            raise VideoGenError(f"Tải video từ fal.ai thất bại (HTTP {dl.status_code}).", status_code=502)
        return dl.content

    try:
        if client is not None:
            mp4_bytes = _run(client)
        else:
            with httpx.Client(timeout=120.0) as c:
                mp4_bytes = _run(c)
    except httpx.HTTPError as exc:
        raise VideoGenError(f"Lỗi kết nối fal.ai: {exc}", status_code=502) from exc

    asset = _save_video_asset(
        mp4_bytes,
        name=name,
        credit=f"fal.ai ({model})",
        license_name="ai-generated",
        tags=["ai-video", "fal", model.split("/")[-1]],
    )
    save_ai_cache(cache_key, "fal", model, "video", {"asset_id": asset["id"]})
    return {"asset": asset, "cached": False, "provider": "fal", "model": model}


def attach_video_to_scene(
    project_id: str,
    scene_id: str,
    asset_id: str,
    *,
    visual_source: str | None = None,
) -> dict[str, Any]:
    project = get_project(project_id)
    if not project:
        raise VideoGenError("Không tìm thấy dự án.", status_code=404)
    storyboard = project.get("storyboard")
    if not storyboard or not storyboard.get("scenes"):
        raise VideoGenError("Dự án chưa có Storyboard.", status_code=400)

    found = False
    new_scenes = []
    for sc in storyboard["scenes"]:
        if sc["scene_id"] == scene_id:
            found = True
            sc_copy = dict(sc)
            sc_copy["video_asset_id"] = asset_id
            takes = [t for t in (sc_copy.get("video_takes") or []) if t != asset_id]
            takes.insert(0, asset_id)
            sc_copy["video_takes"] = takes[:10]
            if visual_source:
                sc_copy["visual_source"] = visual_source
            if sc_copy.get("template", "legacy_canvas") == "legacy_canvas":
                sc_copy["template"] = "broll_cinematic"
            new_scenes.append(sc_copy)
        else:
            new_scenes.append(sc)

    if not found:
        raise VideoGenError(f"Không tìm thấy cảnh {scene_id}.", status_code=404)

    storyboard["scenes"] = new_scenes
    updated = update_project(project_id, {"storyboard": storyboard})
    return updated  # type: ignore[return-value]


# ---- Background Video Job Queue ----

_VIDEO_QUEUE: queue.Queue[tuple[str, dict[str, Any]]] = queue.Queue()
_VIDEO_WORKER_LOCK = threading.Lock()
_VIDEO_WORKER_STARTED = False


def _execute_video_gen_job(job_id: str, opts: dict[str, Any]) -> None:
    job = get_job(job_id)
    if not job:
        return
    project_id = job["project_id"]
    project = get_project(project_id)
    if not project:
        update_job(job_id, status="failed", error="Không tìm thấy dự án.")
        return

    storyboard = project.get("storyboard") or {}
    scenes = storyboard.get("scenes") or []
    wanted_ids = set(opts.get("scene_ids") or [])
    provider = opts.get("provider") or "kenburns"
    use_first_frame = bool(opts.get("use_first_frame", True))
    bypass_cache = bool(opts.get("bypass_cache", False))
    fps = int(storyboard.get("fps", 30))
    aspect: Literal["16:9", "9:16"] = "9:16" if (storyboard.get("aspect") or project.get("aspect")) == "9:16" else "16:9"
    style_bible = project.get("style_bible") or storyboard.get("style_bible") or ""

    targets = [
        sc for sc in scenes
        if (sc["scene_id"] in wanted_ids if wanted_ids else sc.get("visual_source") in {"ai_video", "ai_image_motion"})
    ]
    if not targets:
        update_job(job_id, status="succeeded", progress=1, message="Không có cảnh nào cần gen video AI.")
        return

    update_job(job_id, status="running", progress=0, total_steps=len(targets), message=f"Đang gen video ({provider}) cho {len(targets)} cảnh...")
    done = 0
    errors: list[str] = []

    for sc in targets:
        sid = sc["scene_id"]
        dur_sec = max(5.0, min(18.0, int(sc.get("duration_frames", 150)) / fps))
        ref_id = sc.get("reference_image_asset_id") or sc.get("background_asset_id")
        if provider == "fal_lipsync" and sc.get("characters"):
            sp_id = sc["characters"][0].get("sprite_asset_id")
            if sp_id:
                ref_id = sp_id
        ref_asset = get_asset(ref_id) if ref_id else None
        ref_path = Path(ref_asset["path"]) if ref_asset and Path(ref_asset["path"]).is_file() else None
        cam_motion = sc.get("camera_motion") or "auto"
        vprompt = opts.get("prompt_override") or sc.get("video_prompt") or sc.get("image_prompt") or sc.get("narration_vi") or ""

        try:
            if provider == "veo":
                res = generate_veo_video_asset(
                    prompt=vprompt,
                    style_bible=style_bible,
                    aspect=aspect,
                    duration_sec=round(dur_sec),
                    camera_motion=cam_motion,
                    reference_image_path=ref_path,
                    use_first_frame=use_first_frame,
                    name=f"{sid} Veo Clip",
                    bypass_cache=bypass_cache,
                )
                attach_video_to_scene(project_id, sid, res["asset"]["id"], visual_source="ai_video")
            elif provider == "comfyui":
                res = generate_comfyui_video_asset(
                    prompt=vprompt,
                    workflow_kind=opts.get("comfyui_workflow"),
                    style_bible=style_bible,
                    aspect=aspect,
                    reference_image_path=ref_path if use_first_frame else None,
                    name=f"{sid} ComfyUI Clip",
                    bypass_cache=bypass_cache,
                )
                attach_video_to_scene(project_id, sid, res["asset"]["id"], visual_source="ai_video")
            elif provider in {"fal_video", "fal_lipsync"}:
                aud_path: Path | None = None
                model_id = opts.get("fal_model")
                if provider == "fal_lipsync":
                    from backend.services.tts_service import scene_audio_file
                    candidate_wav = scene_audio_file(project_id, sid)
                    if candidate_wav.is_file():
                        aud_path = candidate_wav
                        model_id = model_id or "fal-ai/musetalk"
                    else:
                        model_id = model_id or "fal-ai/live-portrait"
                res = generate_fal_video_asset(
                    prompt=vprompt,
                    model_id=model_id,
                    aspect=aspect,
                    reference_image_path=ref_path if use_first_frame or provider == "fal_lipsync" else None,
                    audio_path=aud_path,
                    name=f"{sid} fal.ai Clip",
                    bypass_cache=bypass_cache,
                )
                attach_video_to_scene(project_id, sid, res["asset"]["id"], visual_source="ai_video")
            else:
                res = generate_kenburns_video_asset(
                    image_path=ref_path,
                    duration_sec=dur_sec,
                    fps=fps,
                    aspect=aspect,
                    camera_motion=cam_motion,
                    name=f"{sid} Ken Burns",
                    bypass_cache=bypass_cache,
                )
                attach_video_to_scene(project_id, sid, res["asset"]["id"], visual_source="ai_image_motion")
        except Exception as exc:
            errors.append(f"{sid}: {exc}")

        done += 1
        update_job(job_id, progress=done, message=f"Đã xử lý video {done}/{len(targets)} cảnh ({provider})")

    if errors and done == len(errors):
        update_job(job_id, status="failed", error=" | ".join(errors[:3]), message=f"Gen video lỗi: {errors[0]}")
    else:
        summary = f"Hoàn tất gen {done - len(errors)}/{len(targets)} clip video."
        if errors:
            summary += f" (Lỗi {len(errors)} cảnh: {errors[0]})"
        update_job(job_id, status="succeeded", progress=done, message=summary, result={"generated": done - len(errors), "errors": errors})


def _video_worker_loop() -> None:
    while True:
        job_id, opts = _VIDEO_QUEUE.get()
        try:
            _execute_video_gen_job(job_id, opts)
        finally:
            _VIDEO_QUEUE.task_done()


def ensure_video_worker_started() -> None:
    global _VIDEO_WORKER_STARTED
    with _VIDEO_WORKER_LOCK:
        if not _VIDEO_WORKER_STARTED:
            t = threading.Thread(target=_video_worker_loop, name="studio-video-gen-worker", daemon=True)
            t.start()
            _VIDEO_WORKER_STARTED = True


def enqueue_video_gen_job(project_id: str, opts: dict[str, Any]) -> dict[str, Any]:
    ensure_video_worker_started()
    job = create_job(project_id, kind="scene_video_gen", total_steps=max(1, len(opts.get("scene_ids") or [1])), message="Đang xếp hàng gen video AI...")
    _VIDEO_QUEUE.put((job["id"], opts))
    return job
