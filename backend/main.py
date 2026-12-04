from __future__ import annotations

from contextlib import asynccontextmanager
import hashlib
import json
from pathlib import Path
import platform
import re
import subprocess
from typing import Any, Literal
import uuid

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field, ValidationError

from backend.config import (
    SettingsPatch,
    effective_ai_mode,
    get_assets_dir,
    get_exports_dir,
    load_settings,
    public_settings,
    save_settings,
)
from backend.db import (
    create_demo_project,
    create_project,
    delete_asset,
    delete_project,
    get_asset,
    get_job,
    get_project,
    get_usage_summary,
    init_db,
    list_assets,
    list_jobs,
    list_projects,
    save_asset_record,
    update_project,
)
from backend.diagnostics import (
    aivisspeech_version,
    ffmpeg_install_hint,
    tool_version,
    voicevox_version,
)
from backend.japanese import check_japanese_script_local
from backend.pipeline_schemas import (
    ImportStageRequest,
    OutlineSchema,
    ProjectCreate,
    ProjectUpdate,
    ReviewSchema,
    ScriptSchema,
    SeoSchema,
)
from backend.prompts import Stage, build_stage_prompt
from backend.providers.gemini import GeminiError, GeminiProvider
from backend.scene_schema import Demo
from backend.services.render_service import (
    RenderError,
    cancel_render_job,
    enqueue_render_job,
    ensure_worker_started,
    list_project_exports,
    render_thumbnail_png,
)
from backend.services.tts_service import (
    TTSError,
    fetch_speakers,
    generate_project_tts,
    normalize_audio_to_pcm_wav,
    scene_audio_file,
    sync_scene_from_wav,
    synthesize_tts,
)

SAFE_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")
MAX_UPLOAD_BYTES = 50 * 1024 * 1024


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    ensure_worker_started()
    yield


app = FastAPI(title="AI YouTube Studio", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:5173",
        "http://localhost:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _check_id(value: str, label: str = "ID") -> str:
    if not SAFE_ID_RE.match(value):
        raise HTTPException(status_code=400, detail=f"{label} không hợp lệ.")
    return value


def _require_project(project_id: str) -> dict[str, Any]:
    _check_id(project_id, "project_id")
    project = get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Không tìm thấy dự án.")
    return project


def _stage_schema(stage: Stage):
    return {
        "outline": OutlineSchema,
        "script": ScriptSchema,
        "storyboard": Demo,
        "review": ReviewSchema,
        "seo": SeoSchema,
    }[stage]


def _save_stage_data(project: dict[str, Any], stage: Stage, validated_data: dict[str, Any]) -> dict[str, Any]:
    patch: dict[str, Any] = {stage: validated_data}
    if stage == "script" and project.get("storyboard"):
        # Keep existing visual storyboard synced with edited script lines
        sb = dict(project["storyboard"])
        by_id = {s["scene_id"]: s for s in sb.get("scenes") or []}
        synced_scenes = []
        for idx, item in enumerate(validated_data.get("scenes") or []):
            sid = item["scene_id"]
            if sid in by_id:
                existing = dict(by_id[sid])
                existing["narration_ja"] = item["narration_ja"]
                existing["narration_reading_ja"] = item.get("narration_reading_ja")
                existing["narration_vi"] = item.get("narration_vi")
                existing["title_ja"] = item.get("title_ja") or existing.get("title_ja")
                if item.get("dialogue"):
                    existing["dialogue"] = item["dialogue"]
                synced_scenes.append(existing)
            else:
                synced_scenes.append(_default_scene_from_script(item, idx, project))
        sb["scenes"] = synced_scenes
        patch["storyboard"] = sb
    return update_project(project["id"], patch)  # type: ignore[return-value]


def _default_scene_from_script(item: dict[str, Any], idx: int, project: dict[str, Any]) -> dict[str, Any]:
    char_count = len(item.get("narration_ja", ""))
    est_sec = max(4, min(14, round(char_count / 5.5)))
    speakers = project.get("speakers") or [{"id": "main"}]
    first_spk = speakers[0]
    chars = [
        {
            "id": first_spk.get("id", "main"),
            "rig_id": "tachie_v1" if first_spk.get("default_sprite_asset_id") else "stickman_v1",
            "x": 0.28,
            "y": 0.66,
            "scale": 0.95,
            "motion": "talk",
            "accessory": "hair",
            "travel": 0,
            "emotion": "neutral",
            "sprite_asset_id": first_spk.get("default_sprite_asset_id"),
            "speaker_id": first_spk.get("id", "main"),
            "facing": "right",
        }
    ]
    if len(speakers) >= 2 and item.get("dialogue"):
        second_spk = speakers[1]
        chars.append(
            {
                "id": second_spk.get("id", "boss"),
                "rig_id": "tachie_v1" if second_spk.get("default_sprite_asset_id") else "stickman_v1",
                "x": 0.72,
                "y": 0.66,
                "scale": 0.95,
                "motion": "idle",
                "accessory": "tie",
                "travel": 0,
                "emotion": "neutral",
                "sprite_asset_id": second_spk.get("default_sprite_asset_id"),
                "speaker_id": second_spk.get("id", "boss"),
                "facing": "left",
            }
        )
    bgs = ["office", "whiteboard", "meeting", "train", "bedroom_night"]
    return {
        "scene_id": item["scene_id"],
        "duration_frames": est_sec * 30,
        "title_ja": item.get("title_ja") or f"{idx + 1}. Scene",
        "narration_ja": item["narration_ja"],
        "narration_reading_ja": item.get("narration_reading_ja"),
        "narration_vi": item.get("narration_vi"),
        "dialogue": item.get("dialogue") or [],
        "background_id": bgs[idx % len(bgs)],
        "background_asset_id": None,
        "background_dim": 0.1,
        "visual_style": project.get("visual_mode", "hybrid"),
        "telop_style": "tv_jp",
        "characters": chars,
        "props": [],
        "events": [],
        "camera": {"preset": "slow_zoom" if idx % 2 == 0 else "static", "strength": 0.06 if idx % 2 == 0 else 0},
        "text": [{"label": item.get("title_ja") or "", "x": 0.12, "y": 0.22, "reveal": 0.05}] if item.get("title_ja") else [],
        "image_prompt": item.get("visual_note") or "",
        "pause_after_ms": 400,
    }


@app.get("/health")
def health():
    settings = load_settings()
    ffmpeg = tool_version("ffmpeg", "-version")
    ffprobe = tool_version("ffprobe", "-version")
    voicevox = voicevox_version()
    aivis = aivisspeech_version()
    return {
        "status": "ok",
        "ai_mode": effective_ai_mode(settings),
        "gemini_configured": bool(settings.gemini_api_key),
        "gemini_model": settings.gemini_model,
        "ffmpeg": ffmpeg,
        "ffprobe": ffprobe,
        "ffmpeg_install": ffmpeg_install_hint() if not (ffmpeg and ffprobe) else None,
        "voicevox": voicevox,
        "aivisspeech": aivis,
    }


@app.get("/api/settings")
def api_get_settings():
    return public_settings()


@app.patch("/api/settings")
def api_patch_settings(patch: SettingsPatch):
    updated = save_settings(patch)
    return public_settings(updated)


@app.post("/api/providers/gemini/test")
def api_test_gemini():
    provider = GeminiProvider()
    return provider.test_connection()


@app.get("/api/usage")
def api_usage():
    return get_usage_summary()


@app.get("/api/projects")
def api_list_projects():
    return {"projects": list_projects()}


@app.post("/api/projects")
def api_create_project(body: ProjectCreate):
    data = body.model_dump()
    return create_project(data)


@app.post("/api/projects/demo")
def api_create_demo_project():
    return create_demo_project()


@app.get("/api/projects/{project_id}")
def api_get_project(project_id: str):
    return _require_project(project_id)


@app.patch("/api/projects/{project_id}")
def api_update_project(project_id: str, body: ProjectUpdate):
    _require_project(project_id)
    patch = body.model_dump(exclude_unset=True)
    if "storyboard" in patch and patch["storyboard"] is not None:
        try:
            patch["storyboard"] = Demo.model_validate(patch["storyboard"]).model_dump()
        except ValidationError as exc:
            raise HTTPException(status_code=422, detail=f"Storyboard không hợp lệ: {exc}") from exc
    if "outline" in patch and patch["outline"] is not None:
        try:
            patch["outline"] = OutlineSchema.model_validate(patch["outline"]).model_dump()
        except ValidationError as exc:
            raise HTTPException(status_code=422, detail=f"Outline không hợp lệ: {exc}") from exc
    if "script" in patch and patch["script"] is not None:
        try:
            patch["script"] = ScriptSchema.model_validate(patch["script"]).model_dump()
        except ValidationError as exc:
            raise HTTPException(status_code=422, detail=f"Kịch bản không hợp lệ: {exc}") from exc
    if "seo" in patch and patch["seo"] is not None:
        try:
            patch["seo"] = SeoSchema.model_validate(patch["seo"]).model_dump()
        except ValidationError as exc:
            raise HTTPException(status_code=422, detail=f"SEO không hợp lệ: {exc}") from exc
    return update_project(project_id, patch)


@app.delete("/api/projects/{project_id}")
def api_delete_project(project_id: str):
    _check_id(project_id, "project_id")
    if not delete_project(project_id):
        raise HTTPException(status_code=404, detail="Không tìm thấy dự án.")
    return {"deleted": True}


@app.post("/api/projects/{project_id}/import")
def api_import_stage(project_id: str, body: ImportStageRequest):
    project = _require_project(project_id)
    raw = body.payload
    if isinstance(raw, str):
        try:
            parsed = json.loads(raw)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=f"JSON không đúng cú pháp: {exc}") from exc
    else:
        parsed = raw

    schema_cls = _stage_schema(body.stage)
    try:
        validated = schema_cls.model_validate(parsed).model_dump()
    except ValidationError as exc:
        raise HTTPException(status_code=422, detail=exc.errors()) from exc

    updated = _save_stage_data(project, body.stage, validated)
    return {"project": updated, "imported": validated}


@app.post("/api/projects/{project_id}/script-to-storyboard")
def api_script_to_storyboard(project_id: str):
    project = _require_project(project_id)
    script = project.get("script")
    if not script or not script.get("scenes"):
        raise HTTPException(status_code=400, detail="Chưa có kịch bản để chuyển sang phân cảnh.")
    scenes = [
        _default_scene_from_script(item, idx, project)
        for idx, item in enumerate(script["scenes"])
    ]
    storyboard = Demo.model_validate(
        {
            "schema_version": 1,
            "fps": 30,
            "aspect": project.get("aspect", "16:9"),
            "palette": project.get("palette"),
            "channel_name": project.get("channel_name"),
            "bgm_asset_id": project.get("bgm_asset_id"),
            "bgm_volume": project.get("bgm_volume", 0.14),
            "burn_subtitles": project.get("burn_subtitles", True),
            "scenes": scenes,
        }
    ).model_dump()
    updated = update_project(project_id, {"storyboard": storyboard})
    return {"project": updated, "storyboard": storyboard}


@app.post("/api/projects/{project_id}/prompts/{stage}")
def api_build_prompt(project_id: str, stage: Stage):
    project = _require_project(project_id)
    return build_stage_prompt(project, stage)


class AiGenerateRequest(BaseModel):
    bypass_cache: bool = False
    extra_instruction: str = Field(default="", max_length=2000)


@app.post("/api/projects/{project_id}/ai/{stage}")
def api_ai_generate(project_id: str, stage: Stage, body: AiGenerateRequest | None = None):
    project = _require_project(project_id)
    prompt_bundle = build_stage_prompt(project, stage)
    prompt_text = prompt_bundle["prompt"]
    if body and body.extra_instruction.strip():
        prompt_text += f"\n--- YÊU CẦU BỔ SUNG CỦA CREATOR ---\n{body.extra_instruction.strip()}\n"

    provider = GeminiProvider()
    try:
        res = provider.generate_structured(
            stage=stage,
            prompt=prompt_text,
            schema_cls=_stage_schema(stage),
            bypass_cache=bool(body and body.bypass_cache),
        )
    except GeminiError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    updated = _save_stage_data(project, stage, res["data"])
    return {
        "project": updated,
        "result": res["data"],
        "meta": {
            "cached": res["cached"],
            "model": res["model"],
            "input_tokens": res["input_tokens"],
            "output_tokens": res["output_tokens"],
        },
    }


@app.post("/api/projects/{project_id}/qc/local")
def api_local_qc(project_id: str):
    project = _require_project(project_id)
    script = project.get("script")
    if not script:
        sb = project.get("storyboard")
        if sb and sb.get("scenes"):
            script = {"scenes": sb["scenes"]}
        else:
            raise HTTPException(status_code=400, detail="Chưa có kịch bản hoặc phân cảnh để kiểm tra.")
    review = check_japanese_script_local(script)
    updated = update_project(project_id, {"review": review})
    return {"project": updated, "review": review}


@app.get("/api/tts/speakers")
def api_tts_speakers(engine: Literal["voicevox", "aivisspeech"] = "voicevox"):
    return fetch_speakers(engine)


class TtsPreviewRequest(BaseModel):
    engine: Literal["voicevox", "aivisspeech"] = "voicevox"
    style_id: int = Field(default=3, ge=0, le=100000)
    text_ja: str = Field(min_length=1, max_length=600)
    reading_ja: str | None = None
    reading_dict: dict[str, str] | None = None
    speed: float = Field(default=1.0, ge=0.5, le=2.0)
    pitch: float = Field(default=0.0, ge=-0.15, le=0.15)
    intonation: float = Field(default=1.0, ge=0.0, le=2.0)
    volume: float = Field(default=1.0, ge=0.0, le=2.0)


@app.post("/api/tts/preview")
def api_tts_preview(body: TtsPreviewRequest):
    try:
        wav_bytes, _ = synthesize_tts(
            engine=body.engine,
            style_id=body.style_id,
            text_ja=body.text_ja,
            reading_ja=body.reading_ja,
            reading_dict=body.reading_dict,
            speed=body.speed,
            pitch=body.pitch,
            intonation=body.intonation,
            volume=body.volume,
        )
        return Response(content=wav_bytes, media_type="audio/wav")
    except TTSError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


class GenerateTtsRequest(BaseModel):
    scene_ids: list[str] | None = None


@app.post("/api/projects/{project_id}/tts/generate")
def api_generate_project_tts(project_id: str, body: GenerateTtsRequest | None = None):
    _require_project(project_id)
    try:
        return generate_project_tts(project_id, scene_ids=body.scene_ids if body else None)
    except TTSError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@app.post("/api/projects/{project_id}/scenes/{scene_id}/audio")
async def api_upload_scene_audio(
    project_id: str,
    scene_id: str,
    request: Request,
    filename: str = Query(default="voice.wav", max_length=120),
):
    project = _require_project(project_id)
    _check_id(scene_id, "scene_id")
    raw = await request.body()
    if not raw or len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=400, detail="File audio rỗng hoặc vượt quá 50MB.")
    storyboard = project.get("storyboard")
    if not storyboard or not storyboard.get("scenes"):
        raise HTTPException(status_code=400, detail="Dự án chưa có Storyboard.")

    ext = Path(filename).suffix.lower() or ".wav"
    if ext not in {".wav", ".mp3", ".m4a", ".ogg", ".flac", ".aac"}:
        raise HTTPException(status_code=400, detail="Định dạng audio không hỗ trợ (chỉ hỗ trợ wav/mp3/m4a/ogg/flac).")

    try:
        wav_bytes, dur_ms = normalize_audio_to_pcm_wav(raw, ext)
    except TTSError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    asset_id = f"aud_{uuid.uuid4().hex[:10]}"
    asset_path = get_assets_dir() / f"{asset_id}.wav"
    asset_path.write_bytes(wav_bytes)
    sha = hashlib.sha256(wav_bytes).hexdigest()
    save_asset_record(
        {
            "id": asset_id,
            "kind": "voice_manual",
            "name": f"{scene_id} · {Path(filename).name}",
            "filename": f"{asset_id}.wav",
            "mime_type": "audio/wav",
            "path": str(asset_path),
            "sha256": sha,
            "size_bytes": len(wav_bytes),
            "duration_ms": dur_ms,
            "credit": "Manual recording",
            "license": "user-owned",
        }
    )

    fps = int(storyboard.get("fps", 30))
    found = False
    new_scenes = []
    for scene in storyboard["scenes"]:
        if scene["scene_id"] == scene_id:
            found = True
            scene_copy = dict(scene)
            scene_copy["audio_asset_id"] = asset_id
            synced = sync_scene_from_wav(project_id=project_id, scene=scene_copy, wav_bytes=wav_bytes, fps=fps)
            new_scenes.append(synced)
        else:
            new_scenes.append(scene)
    if not found:
        raise HTTPException(status_code=404, detail=f"Không tìm thấy cảnh {scene_id}.")

    storyboard["scenes"] = new_scenes
    updated = update_project(project_id, {"storyboard": storyboard})
    return {"project": updated, "asset_id": asset_id, "duration_ms": dur_ms}


@app.get("/api/projects/{project_id}/scenes/{scene_id}/audio")
def api_get_scene_audio(project_id: str, scene_id: str):
    _require_project(project_id)
    _check_id(scene_id, "scene_id")
    wav_path = scene_audio_file(project_id, scene_id)
    if not wav_path.is_file():
        raise HTTPException(status_code=404, detail="Cảnh này chưa có file audio.")
    return FileResponse(wav_path, media_type="audio/wav")


@app.get("/api/assets")
def api_list_assets(kind: str | None = None):
    return {"assets": list_assets(kind=kind)}


@app.post("/api/assets")
async def api_upload_asset(
    request: Request,
    kind: Literal["background", "tachie", "bgm", "sfx"] = Query(...),
    name: str = Query(..., min_length=1, max_length=120),
    filename: str = Query(default="asset.png", max_length=120),
    credit: str = Query(default="", max_length=200),
    license_name: str = Query(default="user-owned", alias="license", max_length=80),
    tags: str = Query(default="", max_length=300),
):
    raw = await request.body()
    if not raw or len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=400, detail="File rỗng hoặc vượt quá giới hạn 50MB.")

    ext = Path(filename).suffix.lower()
    allowed_images = {".png", ".jpg", ".jpeg", ".webp"}
    allowed_audio = {".wav", ".mp3", ".m4a", ".ogg", ".flac"}
    if kind in {"background", "tachie"}:
        if ext not in allowed_images:
            raise HTTPException(status_code=400, detail="Ảnh nền/Tachie chỉ hỗ trợ PNG, JPG, WEBP.")
        mime = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp"}[ext]
        out_bytes = raw
        out_ext = ext
        dur_ms = None
    else:
        if ext not in allowed_audio:
            raise HTTPException(status_code=400, detail="BGM/SFX chỉ hỗ trợ WAV, MP3, M4A, OGG, FLAC.")
        try:
            out_bytes, dur_ms = normalize_audio_to_pcm_wav(raw, ext)
            out_ext = ".wav"
            mime = "audio/wav"
        except TTSError:
            out_bytes = raw
            out_ext = ext
            mime = "audio/mpeg" if ext == ".mp3" else "audio/wav"
            dur_ms = None

    asset_id = f"ast_{uuid.uuid4().hex[:10]}"
    out_path = get_assets_dir() / f"{asset_id}{out_ext}"
    out_path.write_bytes(out_bytes)
    sha = hashlib.sha256(out_bytes).hexdigest()
    tag_list = [t.strip() for t in tags.split(",") if t.strip()]
    saved = save_asset_record(
        {
            "id": asset_id,
            "kind": kind,
            "name": name.strip(),
            "filename": Path(filename).name,
            "mime_type": mime,
            "path": str(out_path),
            "sha256": sha,
            "size_bytes": len(out_bytes),
            "duration_ms": dur_ms,
            "credit": credit.strip(),
            "license": license_name.strip() or "user-owned",
            "tags": tag_list,
        }
    )
    return saved


@app.get("/api/assets/{asset_id}/file")
def api_get_asset_file(asset_id: str):
    _check_id(asset_id, "asset_id")
    asset = get_asset(asset_id)
    if not asset or not Path(asset["path"]).is_file():
        raise HTTPException(status_code=404, detail="Không tìm thấy tài nguyên.")
    return FileResponse(asset["path"], media_type=asset["mime_type"])


@app.delete("/api/assets/{asset_id}")
def api_delete_asset(asset_id: str):
    _check_id(asset_id, "asset_id")
    if not delete_asset(asset_id):
        raise HTTPException(status_code=404, detail="Không tìm thấy tài nguyên.")
    return {"deleted": True}


class RenderRequest(BaseModel):
    aspect: Literal["16:9", "9:16"] | None = None
    scene_ids: list[str] | None = None
    burn_subtitles: bool | None = None


@app.post("/api/projects/{project_id}/render")
def api_enqueue_render(project_id: str, body: RenderRequest | None = None):
    project = _require_project(project_id)
    if not project.get("storyboard") or not project["storyboard"].get("scenes"):
        raise HTTPException(status_code=400, detail="Dự án chưa có Storyboard.")
    opts = body.model_dump(exclude_none=True) if body else {}
    return enqueue_render_job(project_id, opts)


class ThumbnailRequest(BaseModel):
    top_line: str = Field(default="", max_length=40)
    main_line: str = Field(default="", max_length=40)
    sub_line: str = Field(default="", max_length=60)
    accent_color: str = Field(default="#F5C518", pattern=r"^#[0-9A-Fa-f]{6}$")
    background_asset_id: str | None = None
    character_asset_id: str | None = None


@app.post("/api/projects/{project_id}/thumbnail")
def api_render_thumbnail(project_id: str, body: ThumbnailRequest | None = None):
    project = _require_project(project_id)
    override = body.model_dump() if body else None
    out_png = get_exports_dir() / project_id / "thumbnail_preview.png"
    try:
        render_thumbnail_png(project, override, out_png)
    except (RenderError, subprocess.SubprocessError, OSError) as exc:
        raise HTTPException(status_code=500, detail=f"Không xuất được thumbnail: {exc}") from exc
    return FileResponse(out_png, media_type="image/png")


@app.get("/api/jobs")
def api_list_jobs(project_id: str | None = None):
    if project_id:
        _check_id(project_id, "project_id")
    return {"jobs": list_jobs(project_id=project_id)}


@app.get("/api/jobs/{job_id}")
def api_get_job(job_id: str):
    _check_id(job_id, "job_id")
    job = get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Không tìm thấy tác vụ.")
    return job


@app.post("/api/jobs/{job_id}/cancel")
def api_cancel_job(job_id: str):
    _check_id(job_id, "job_id")
    job = cancel_render_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Không tìm thấy tác vụ.")
    return job


@app.get("/api/projects/{project_id}/exports")
def api_list_exports(project_id: str):
    _require_project(project_id)
    return {"exports": list_project_exports(project_id)}


@app.get("/api/projects/{project_id}/exports/{job_id}/{filename}")
def api_download_export_file(project_id: str, job_id: str, filename: str):
    _require_project(project_id)
    _check_id(job_id, "job_id")
    if "/" in filename or "\\" in filename or ".." in filename:
        raise HTTPException(status_code=400, detail="Tên file không hợp lệ.")
    target = get_exports_dir() / project_id / "exports" / job_id / filename
    if not target.is_file():
        raise HTTPException(status_code=404, detail="Không tìm thấy file xuất.")
    return FileResponse(target, filename=filename)


@app.post("/api/projects/{project_id}/exports/{job_id}/open-folder")
def api_open_export_folder(project_id: str, job_id: str):
    _require_project(project_id)
    _check_id(job_id, "job_id")
    folder = get_exports_dir() / project_id / "exports" / job_id
    if not folder.is_dir():
        raise HTTPException(status_code=404, detail="Không tìm thấy thư mục xuất.")
    system = platform.system()
    if system == "Darwin":
        subprocess.Popen(["open", str(folder)])
    elif system == "Windows":
        subprocess.Popen(["explorer", str(folder)])
    return {"opened": True, "path": str(folder)}
