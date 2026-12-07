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
    delete_custom_character,
    delete_project,
    delete_research_report,
    delete_watchlist_channel,
    get_asset,
    get_custom_character,
    get_job,
    get_project,
    get_research_report,
    get_usage_summary,
    init_db,
    list_assets,
    list_custom_characters,
    list_jobs,
    list_projects,
    list_research_reports,
    list_watchlist,
    save_asset_record,
    update_project,
    upsert_custom_character,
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
    ProjectIdeaSchema,
    ProjectUpdate,
    ReviewSchema,
    ScriptSchema,
    SeoSchema,
    TopicIdeasSchema,
)
from backend.prompts import Stage, build_stage_prompt
from backend.providers.ai_router import resolve_provider_for_role, stage_to_role
from backend.providers.cli_agent import CliAgentProvider, detect_installed_clis
from backend.providers.gemini import GeminiError, GeminiProvider
from backend.providers.gemini_image import generate_image_asset
from backend.providers.video_gen import (
    VideoGenError,
    attach_video_to_scene,
    enqueue_video_gen_job,
    ensure_video_worker_started,
    generate_kenburns_video_asset,
    import_pexels_video_asset,
    search_pexels_videos,
    test_comfyui_connection,
)
from backend.scene_schema import Demo
from backend.services.autopilot_service import (
    AutopilotError,
    cancel_autopilot_job,
    enqueue_project_autopilot,
    start_autopilot_from_topic,
)
from backend.services.character_ai_service import (
    CharacterAiError,
    apply_cast_to_project,
    auto_cast_characters_for_project,
    build_speakers_from_cast,
    design_character_with_ai,
    generate_svg_rig_character_with_ai,
    refine_character_with_ai,
)
from backend.services.code_scene_service import CodeSceneError, generate_custom_scene_code
from backend.services.web_media_service import (
    WebMediaError,
    auto_enrich_project_web_media,
    import_web_media_asset,
    search_web_media,
)
from backend.services.longform_service import (
    LongformError,
    auto_direct_storyboard,
    generate_longform_script_by_chapters,
    generate_longform_storyboard_by_chapters,
)
from backend.services.remotion_export import (
    CHANNEL_PRESETS,
    build_remotion_export_zip,
    materialize_remotion_workspace,
)
from backend.services.render_service import (
    RenderError,
    cancel_render_job,
    enqueue_render_job,
    ensure_worker_started,
    list_project_exports,
    render_thumbnail_png,
)
from backend.services.research_service import (
    ResearchError,
    analyze_competitor_video,
    create_project_from_report,
    mine_japanese_keywords,
    search_niche_and_outliers,
    sync_watchlist_channel,
    test_youtube_connection,
)
from backend.services.rewrite_service import (
    compute_originality_report,
    create_project_from_rewrite,
    rewrite_competitor_to_original,
    rewrite_single_scene_for_originality,
)
from backend.services.sfx_pack import SFX_PRESETS, ensure_sfx_preset
from backend.services.transcript_service import extract_competitor_script
from backend.services.tts_service import (
    TTSError,
    clean_recorded_audio_to_pcm_wav,
    edge_tts_available,
    fetch_speakers,
    generate_project_tts,
    normalize_audio_to_pcm_wav,
    scene_audio_file,
    sync_scene_from_wav,
    synthesize_tts,
)

SAFE_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")
MAX_UPLOAD_BYTES = 100 * 1024 * 1024


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    ensure_worker_started()
    ensure_video_worker_started()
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
    tpls = ["hook_impact", "illustrated_story", "bullet_reveal", "comparison_ng_ok", "quote_study"]
    return {
        "scene_id": item["scene_id"],
        "duration_frames": est_sec * 30,
        "title_ja": item.get("title_ja") or f"{idx + 1}. Scene",
        "narration_ja": item["narration_ja"],
        "narration_reading_ja": item.get("narration_reading_ja"),
        "narration_vi": item.get("narration_vi"),
        "dialogue": item.get("dialogue") or [],
        "template": "dialogue_duo" if len(chars) >= 2 else (tpls[0] if idx == 0 else tpls[(idx % (len(tpls) - 1)) + 1]),
        "transition": "cut" if idx == 0 else "fade",
        "transition_ms": 350,
        "fx": ["shuchusen"] if idx == 0 else [],
        "reaction_badge": "question" if idx == 0 else "none",
        "sfx_preset": "impact" if idx == 0 else "pop",
        "template_data": {"headline": item.get("title_ja") or item["narration_ja"][:18], "bullets": [item["narration_ja"][:30]]},
        "background_id": bgs[idx % len(bgs)],
        "background_asset_id": None,
        "background_dim": 0.15,
        "visual_style": project.get("visual_mode", "hybrid"),
        "telop_style": "tv_jp",
        "characters": chars,
        "props": [],
        "events": [],
        "camera": {"preset": "slow_zoom" if idx % 2 == 0 else "static", "strength": 0.06 if idx % 2 == 0 else 0},
        "text": [],
        "image_prompt": item.get("visual_note") or "",
        "pause_after_ms": 400,
    }


def _save_stage_data(project: dict[str, Any], stage: Stage, validated_data: dict[str, Any]) -> dict[str, Any]:
    patch: dict[str, Any] = {stage: validated_data}
    if stage == "script" and project.get("storyboard"):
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
        "cli_agents": [{"id": c["id"], "installed": c["installed"]} for c in detect_installed_clis(settings, include_models=False)],
        "youtube_configured": bool(settings.youtube_api_key),
        "ffmpeg": ffmpeg,
        "ffprobe": ffprobe,
        "ffmpeg_install": ffmpeg_install_hint() if not (ffmpeg and ffprobe) else None,
        "voicevox": voicevox,
        "aivisspeech": aivis,
        "edge_tts": edge_tts_available(),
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
    return GeminiProvider().test_connection()


@app.post("/api/providers/youtube/test")
def api_test_youtube():
    return test_youtube_connection()


@app.post("/api/providers/comfyui/test")
def api_test_comfyui():
    return test_comfyui_connection()


@app.get("/api/providers/clis")
def api_list_cli_agents(refresh: bool = False):
    return {"clis": detect_installed_clis(include_models=True, refresh_models=refresh)}


@app.post("/api/providers/cli/{cli_kind}/test")
def api_test_cli_agent(cli_kind: Literal["agy", "claude", "codex"]):
    return CliAgentProvider(cli_kind).test_connection()


# ---- Custom Characters & Presets Studio ----

@app.get("/api/presets/channels")
def api_channel_presets():
    return {"presets": CHANNEL_PRESETS}


@app.get("/api/characters")
def api_list_custom_characters():
    return {"characters": list_custom_characters()}


class CustomCharacterRequest(BaseModel):
    id: str | None = Field(default=None, max_length=64)
    name: str = Field(min_length=1, max_length=80)
    archetype: Literal[
        "vtuber_anime",
        "sensei_scholar",
        "anime_chibi",
        "mascot_cat",
        "business_flat",
        "cyber_bot",
        "stickman_v1",
        "tachie_v1",
        "ai_svg_rig",
    ] = "vtuber_anime"
    config: dict[str, Any] = Field(default_factory=dict)


@app.post("/api/characters")
def api_save_custom_character(body: CustomCharacterRequest):
    if body.id:
        _check_id(body.id, "char_id")
    return upsert_custom_character(body.model_dump())


@app.delete("/api/characters/{char_id}")
def api_delete_custom_character(char_id: str):
    _check_id(char_id, "char_id")
    if not delete_custom_character(char_id):
        raise HTTPException(status_code=404, detail="Không tìm thấy nhân vật.")
    return {"deleted": True}


class CharacterPortraitRequest(BaseModel):
    prompt: str = Field(min_length=3, max_length=600)
    name: str = Field(default="AI Character", min_length=1, max_length=80)
    style_bible: str = Field(default="Japanese clean anime character sheet portrait, bright studio lighting", max_length=600)


@app.post("/api/characters/generate-portrait")
def api_generate_character_portrait(body: CharacterPortraitRequest):
    try:
        return generate_image_asset(
            prompt=body.prompt,
            style_bible=body.style_bible,
            aspect="16:9",
            kind="tachie",
            name=body.name,
        )
    except GeminiError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


class CharacterAiDesignRequest(BaseModel):
    prompt: str = Field(min_length=3, max_length=800)
    preferred_archetype: str = Field(default="auto", max_length=40)
    save: bool = False
    bypass_cache: bool = False


class CharacterSvgRigRequest(BaseModel):
    prompt: str = Field(min_length=3, max_length=800)
    name: str = Field(default="", max_length=80)
    save: bool = False
    bypass_cache: bool = False


class CharacterRefineRequest(BaseModel):
    instruction: str = Field(min_length=2, max_length=600)


@app.post("/api/characters/ai-design")
def api_ai_design_character(body: CharacterAiDesignRequest):
    try:
        return design_character_with_ai(
            prompt=body.prompt,
            preferred_archetype=body.preferred_archetype,
            save=body.save,
            bypass_cache=body.bypass_cache,
        )
    except CharacterAiError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@app.post("/api/characters/ai-svg-rig")
def api_ai_svg_rig_character(body: CharacterSvgRigRequest):
    try:
        return generate_svg_rig_character_with_ai(
            prompt=body.prompt,
            name=body.name,
            save=body.save,
            bypass_cache=body.bypass_cache,
        )
    except CharacterAiError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@app.post("/api/characters/{char_id}/ai-refine")
def api_ai_refine_character(char_id: str, body: CharacterRefineRequest):
    _check_id(char_id, "char_id")
    try:
        return refine_character_with_ai(char_id=char_id, instruction=body.instruction)
    except CharacterAiError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@app.post("/api/projects/{project_id}/auto-cast")
def api_auto_cast_project(project_id: str):
    _require_project(project_id)
    try:
        return auto_cast_characters_for_project(project_id)
    except CharacterAiError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


class ApplyCastRequest(BaseModel):
    host_character_id: str = Field(min_length=1, max_length=64)
    cohost_character_id: str | None = Field(default=None, max_length=64)
    voice_mode: Literal["edge_tts", "macos_say"] = "edge_tts"
    render_style: Literal["2d", "3d"] | None = None


@app.post("/api/projects/{project_id}/apply-cast")
def api_apply_project_cast(project_id: str, body: ApplyCastRequest):
    _require_project(project_id)
    _check_id(body.host_character_id, "host_character_id")
    if body.cohost_character_id:
        _check_id(body.cohost_character_id, "cohost_character_id")
    try:
        return apply_cast_to_project(
            project_id,
            host_character_id=body.host_character_id,
            cohost_character_id=body.cohost_character_id,
            voice_mode=body.voice_mode,
            render_style=body.render_style,
        )
    except CharacterAiError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@app.get("/api/usage")
def api_usage():
    return get_usage_summary()


# ---- Research & Competitor Intelligence ----

class KeywordMineRequest(BaseModel):
    seed: str = Field(min_length=1, max_length=200)
    expand_modifiers: bool = True


@app.post("/api/research/keywords")
def api_research_keywords(body: KeywordMineRequest):
    try:
        return mine_japanese_keywords(body.seed, expand_modifiers=body.expand_modifiers)
    except ResearchError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


class NicheScanRequest(BaseModel):
    query: str = Field(min_length=1, max_length=200)
    max_results: int = Field(default=20, ge=5, le=30)
    published_days: int = Field(default=180, ge=7, le=1825)
    duration: Literal["any", "short", "medium", "long"] = "any"
    max_subs: int | None = Field(default=None, ge=100)


@app.post("/api/research/niche-scan")
def api_research_niche_scan(body: NicheScanRequest):
    try:
        return search_niche_and_outliers(
            body.query,
            max_results=body.max_results,
            published_days=body.published_days,
            duration=body.duration,
            max_subs=body.max_subs,
        )
    except ResearchError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@app.get("/api/research/watchlist")
def api_list_watchlist():
    return {"channels": list_watchlist()}


class WatchlistAddRequest(BaseModel):
    channel: str = Field(min_length=1, max_length=200)
    niche_tag: str = Field(default="", max_length=60)
    notes: str = Field(default="", max_length=500)


@app.post("/api/research/watchlist")
def api_add_watchlist(body: WatchlistAddRequest):
    try:
        return sync_watchlist_channel(body.channel, niche_tag=body.niche_tag, notes=body.notes)
    except ResearchError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@app.post("/api/research/watchlist/{channel_id}/sync")
def api_sync_watchlist(channel_id: str):
    _check_id(channel_id, "channel_id")
    try:
        return sync_watchlist_channel(channel_id)
    except ResearchError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@app.delete("/api/research/watchlist/{channel_id}")
def api_delete_watchlist(channel_id: str):
    _check_id(channel_id, "channel_id")
    if not delete_watchlist_channel(channel_id):
        raise HTTPException(status_code=404, detail="Không tìm thấy kênh trong watchlist.")
    return {"deleted": True}


class VideoXRayRequest(BaseModel):
    video: str = Field(min_length=5, max_length=300)
    transcript_override: str = Field(default="", max_length=16000)
    comments_override: str = Field(default="", max_length=8000)
    title_override: str = Field(default="", max_length=200)


@app.post("/api/research/video-xray")
def api_video_xray(body: VideoXRayRequest):
    try:
        return analyze_competitor_video(
            body.video,
            transcript_override=body.transcript_override,
            comments_override=body.comments_override,
            title_override=body.title_override,
        )
    except ResearchError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@app.get("/api/research/reports")
def api_list_reports(kind: str | None = None):
    return {"reports": list_research_reports(kind=kind)}


@app.get("/api/research/reports/{report_id}")
def api_get_report(report_id: str):
    _check_id(report_id, "report_id")
    rep = get_research_report(report_id)
    if not rep:
        raise HTTPException(status_code=404, detail="Không tìm thấy báo cáo.")
    return rep


@app.delete("/api/research/reports/{report_id}")
def api_delete_report(report_id: str):
    _check_id(report_id, "report_id")
    if not delete_research_report(report_id):
        raise HTTPException(status_code=404, detail="Không tìm thấy báo cáo.")
    return {"deleted": True}


@app.post("/api/research/reports/{report_id}/to-project")
def api_report_to_project(report_id: str):
    _check_id(report_id, "report_id")
    try:
        return create_project_from_report(report_id)
    except ResearchError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


class ExtractScriptRequest(BaseModel):
    video: str = Field(min_length=5, max_length=300)
    transcript_override: str = Field(default="", max_length=24000)
    allow_audio_fallback: bool = True


@app.post("/api/research/extract-script")
def api_research_extract_script(body: ExtractScriptRequest):
    try:
        return extract_competitor_script(
            body.video,
            transcript_override=body.transcript_override,
            allow_audio_fallback=body.allow_audio_fallback,
        )
    except ResearchError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


class RewriteOriginalRequest(BaseModel):
    source_title: str = Field(default="", max_length=300)
    source_url: str = Field(default="", max_length=300)
    source_transcript: str = Field(min_length=10, max_length=24000)
    source_beats: list[dict[str, Any]] = Field(default_factory=list)
    top_comments: list[str] = Field(default_factory=list)
    strategy: Literal["dialogue_duo", "ng_ok_contrast", "deep_dive_gaps", "story_reframe", "shorts_60s"] = "dialogue_duo"
    new_angle_note: str = Field(default="", max_length=2000)
    target_seconds: int = Field(default=180, ge=45, le=900)


@app.post("/api/research/rewrite-original")
def api_research_rewrite_original(body: RewriteOriginalRequest):
    try:
        return rewrite_competitor_to_original(
            source_title=body.source_title,
            source_url=body.source_url,
            source_transcript=body.source_transcript,
            source_beats=body.source_beats,
            top_comments=body.top_comments,
            strategy=body.strategy,
            new_angle_note=body.new_angle_note,
            target_seconds=body.target_seconds,
        )
    except ResearchError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


class CheckOriginalityRequest(BaseModel):
    source_transcript: str = Field(default="", max_length=24000)
    scenes: list[dict[str, Any]] = Field(min_length=1, max_length=120)


@app.post("/api/research/check-originality")
def api_research_check_originality(body: CheckOriginalityRequest):
    return compute_originality_report(body.source_transcript, body.scenes)


class RewriteSceneRequest(BaseModel):
    source_transcript: str = Field(min_length=10, max_length=24000)
    scene: dict[str, Any]
    instruction: str = Field(default="", max_length=600)


@app.post("/api/research/rewrite-scene")
def api_research_rewrite_scene(body: RewriteSceneRequest):
    try:
        return rewrite_single_scene_for_originality(
            source_transcript=body.source_transcript,
            scene=body.scene,
            instruction=body.instruction,
        )
    except ResearchError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


class RewriteToProjectRequest(BaseModel):
    rewrite: dict[str, Any]
    originality: dict[str, Any] | None = None
    source_title: str = Field(default="", max_length=300)
    source_url: str = Field(default="", max_length=300)
    strategy: str = Field(default="dialogue_duo", max_length=60)


@app.post("/api/research/rewrite-to-project")
def api_research_rewrite_to_project(body: RewriteToProjectRequest):
    try:
        return create_project_from_rewrite(body.model_dump())
    except ResearchError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


# ---- Projects & AI Production ----

@app.get("/api/projects")
def api_list_projects():
    return {"projects": list_projects()}


@app.post("/api/projects")
def api_create_project(body: ProjectCreate):
    payload = body.model_dump()
    host_cid = payload.pop("host_character_id", None)
    cohost_cid = payload.pop("cohost_character_id", None)
    if host_cid or cohost_cid:
        payload["speakers"] = build_speakers_from_cast(
            host_cid,
            cohost_cid,
            dialogue_mode="duo" if cohost_cid else "single",
        )
    elif not payload.get("speakers"):
        payload["speakers"] = build_speakers_from_cast("char_vtuber_aoi", None, dialogue_mode="single")
    return create_project(payload)


@app.post("/api/projects/demo")
def api_create_demo_project():
    return create_demo_project()


class ProjectAutofillRequest(BaseModel):
    niche: str = Field(min_length=1, max_length=200)
    seed_idea: str = Field(default="", max_length=400)
    aspect: Literal["16:9", "9:16"] | None = None
    target_seconds: int | None = Field(default=None, ge=15, le=3600)
    story_style: Literal["science_explainer", "life_psychology", "book_framework", "career_finance", "balanced"] | None = None
    preset_id: str = Field(default="", max_length=60)
    host_character_id: str | None = Field(default=None, max_length=64)
    cohost_character_id: str | None = Field(default=None, max_length=64)
    character_render_style: Literal["2d", "3d"] | None = None
    visual_theme: str | None = Field(default=None, max_length=64)
    auto_create: bool = False
    bypass_cache: bool = False


@app.post("/api/projects/ai-autofill")
def api_ai_autofill_project(body: ProjectAutofillRequest):
    niche_txt = body.niche.strip()
    seed_txt = body.seed_idea.strip()
    preset_hint = f"\n- Preset kênh tham khảo: {body.preset_id}" if body.preset_id.strip() else ""
    aspect_hint = (
        f"\n- BẮT BUỘC giữ aspect: {body.aspect}"
        if body.aspect
        else ""
    )
    duration_hint = (
        f"\n- BẮT BUỘC mục tiêu thời lượng video (`target_seconds`): {body.target_seconds} giây (~{max(1, round(body.target_seconds / 60))} phút)"
        if body.target_seconds
        else ""
    )
    prompt = (
        "Bạn là Giám đốc Sáng tạo kênh YouTube thị trường Nhật Bản.\n"
        "Creator chỉ chọn CHỦ ĐỀ / NGÁCH bên dưới. Hãy nghĩ ra MỘT dự án video hoàn chỉnh, mới lạ, hấp dẫn khán giả Nhật (CTR cao, giữ chân tốt) và trả về CHỈ MỘT JSON hợp lệ khớp schema:\n"
        "{\n"
        '  "title": "Tên dự án ngắn gọn dễ quản lý (tiếng Việt, kèm góc nhìn cụ thể)",\n'
        '  "topic": "Ý tưởng chi tiết 2-4 câu: hook gây tò mò, nỗi đau/câu hỏi người Nhật quan tâm và giá trị rút ra",\n'
        '  "channel_name": "Tên kênh tiếng Nhật ấn tượng (vd: ココロと脳の研究所)",\n'
        '  "style_preset": "psychology_office | science_weather | storytelling | tech_business | custom",\n'
        '  "visual_mode": "hybrid",\n'
        '  "renderer_mode": "v2_template",\n'
        '  "aspect": "16:9 hoặc 9:16",\n'
        '  "target_seconds": 180,\n'
        '  "dialogue_mode": "single",\n'
        '  "style_bible": "English visual style prompt for consistent anime/3D editorial art, no embedded text",\n'
        '  "source_notes": "Gợi ý hướng dẫn chứng / nghiên cứu hoặc ví dụ thực tế Nhật Bản"\n'
        "}\n\n"
        f"- Chủ đề / Ngách được chọn: {niche_txt}\n"
        + (f"- Ý tưởng gợi ý thêm từ creator: {seed_txt}\n" if seed_txt else "")
        + preset_hint
        + aspect_hint
        + duration_hint
    )
    provider = resolve_provider_for_role("script")
    try:
        res = provider.generate_structured(
            stage="outline",
            prompt=prompt,
            schema_cls=ProjectIdeaSchema,
            bypass_cache=body.bypass_cache,
        )
    except GeminiError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    idea = dict(res["data"])
    if body.target_seconds is not None:
        idea["target_seconds"] = int(body.target_seconds)
    if body.story_style:
        idea["story_style"] = body.story_style
    if body.aspect:
        idea["aspect"] = body.aspect
        if body.aspect == "9:16" and body.target_seconds is None and int(idea.get("target_seconds", 180)) > 90:
            idea["target_seconds"] = 55

    # Strictly lock single-host mode unless creator explicitly picked a cohost
    idea["dialogue_mode"] = "duo" if body.cohost_character_id else "single"

    created_project = None
    if body.auto_create:
        speakers = build_speakers_from_cast(
            body.host_character_id or "char_vtuber_aoi",
            body.cohost_character_id if body.cohost_character_id else None,
            dialogue_mode="duo" if body.cohost_character_id else "single",
        )
        if body.character_render_style in ("2d", "3d"):
            for sp in speakers:
                sp["render_style"] = body.character_render_style
        proj_payload = ProjectCreate(
            title=idea["title"],
            topic=idea["topic"],
            channel_name=idea["channel_name"],
            style_preset=idea["style_preset"],
            story_style=idea.get("story_style", "science_explainer"),
            visual_mode=idea["visual_mode"],
            renderer_mode=idea["renderer_mode"],
            style_bible=idea["style_bible"],
            aspect=idea["aspect"],
            target_seconds=int(idea["target_seconds"]),
            source_notes=idea.get("source_notes", ""),
            speakers=speakers,
        )
        created_project = create_project(proj_payload.model_dump())

    return {
        "idea": idea,
        "project": created_project,
        "meta": {
            "cached": res["cached"],
            "model": res["model"],
            "input_tokens": res["input_tokens"],
            "output_tokens": res["output_tokens"],
        },
    }


class SuggestTopicIdeasRequest(BaseModel):
    niche: str = Field(min_length=1, max_length=200)
    story_style: Literal["science_explainer", "life_psychology", "book_framework", "career_finance", "balanced"] = "science_explainer"
    aspect: Literal["16:9", "9:16"] | None = None
    count: int = Field(default=10, ge=5, le=12)
    exclude_titles: list[str] = Field(default_factory=list, max_length=40)
    refresh_nonce: int = Field(default=0, ge=0, le=100000)
    bypass_cache: bool = False


@app.post("/api/projects/ai-suggest-ideas")
def api_ai_suggest_topic_ideas(body: SuggestTopicIdeasRequest):
    niche_txt = body.niche.strip()
    is_shorts = body.aspect == "9:16" or "9:16" in niche_txt or "shorts" in niche_txt.lower()
    format_hint = (
        "Định dạng YouTube Shorts 9:16 (thời lượng gợi ý 1 phút, câu mở đầu sốc/nhanh trong 3 giây đầu)."
        if is_shorts
        else "Định dạng Video dài 16:9 chuẩn YouTube Nhật (thời lượng gợi ý 5–15 phút, giàu ví dụ thực tế & cơ chế sâu)."
    )
    exclude_clean = [t.strip()[:120] for t in body.exclude_titles if t and t.strip()][:30]
    exclude_block = (
        "\n- TUYỆT ĐỐI KHÔNG lặp lại hoặc gần giống các ý tưởng đã gợi ý trước đây:\n"
        + "\n".join(f"  * {t}" for t in exclude_clean)
        if exclude_clean
        else ""
    )
    nonce_hint = f"\n- Phiên làm mới #{body.refresh_nonce}: hãy đổi hoàn toàn góc tiếp cận sang những câu chuyện, hiện tượng, thí nghiệm và nghịch lý mới lạ hơn." if body.refresh_nonce > 0 else ""

    prompt = (
        "Bạn là Giám đốc Nội dung YouTube thị trường Nhật Bản (kiểu Kurzgesagt / NHK / フェルミ漫画大学 / リベ大).\n"
        f"Creator vừa chọn CHỦ ĐỀ: \"{niche_txt}\" (Phong cách kể chuyện: {body.story_style}).\n"
        f"{format_hint}\n"
        f"Hãy đề xuất ĐÚNG {body.count} ý tưởng nội dung video KHÁC BIỆT HOÀN TOÀN, có chiều sâu, có móc câu tò mò cực mạnh (CTR cao), xoay vòng đa dạng góc tiếp cận (Nghịch lý, Thí nghiệm nổi tiếng, Tình huống đời thường あるある, So sánh NG vs OK, Bí ẩn khoa học/lịch sử có thật, Mẹo thực chiến).\n"
        + exclude_block
        + nonce_hint
        + "\n\nTrả về CHỈ MỘT JSON hợp lệ khớp TopicIdeasSchema:\n"
        "{\n"
        f'  "niche": "{niche_txt}",\n'
        '  "ideas": [\n'
        "    {\n"
        '      "id": "idea_1",\n'
        '      "title_vi": "Tiêu đề hấp dẫn tiếng Việt rõ ràng để creator chọn nhanh (8-18 từ)",\n'
        '      "title_ja": "Tiêu đề YouTube tiếng Nhật hút click (vd: 【脳科学】なぜ寝る前のスマホは...)",\n'
        '      "hook_vi": "1 câu giải thích góc nhìn độc đáo & ví dụ thực tế sẽ đưa vào video",\n'
        '      "angle_tag": "Nghịch lý | Thí nghiệm | Đời thường | NG vs OK | Lịch sử thật | Khoa học não bộ",\n'
        '      "seed_prompt": "Câu mô tả chi tiết 1-2 câu làm đầu vào tạo kịch bản video cho ý tưởng này",\n'
        '      "estimated_minutes": 8,\n'
        '      "ctr_score": 92\n'
        "    }\n"
        "  ]\n"
        "}"
    )

    provider = resolve_provider_for_role("script")
    try:
        res = provider.generate_structured(
            stage="outline",
            prompt=prompt,
            schema_cls=TopicIdeasSchema,
            bypass_cache=body.bypass_cache or body.refresh_nonce > 0 or bool(exclude_clean),
        )
    except GeminiError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    raw_ideas = list((res.get("data") or {}).get("ideas") or [])
    normalized: list[dict[str, Any]] = []
    for idx, item in enumerate(raw_ideas[: body.count], start=1):
        d = dict(item)
        d["id"] = f"idea_{idx}"
        if not d.get("seed_prompt"):
            d["seed_prompt"] = f"{d.get('title_vi', '')}. {d.get('hook_vi', '')}".strip()
        if is_shorts:
            d["estimated_minutes"] = 1
        normalized.append(d)

    return {
        "niche": niche_txt,
        "ideas": normalized,
        "meta": {
            "cached": bool(res.get("cached", False)),
            "model": str(res.get("model", "")),
            "input_tokens": int(res.get("input_tokens") or 0),
            "output_tokens": int(res.get("output_tokens") or 0),
        },
    }


class AutopilotStartRequest(BaseModel):
    niche: str = Field(min_length=1, max_length=200)
    seed_idea: str = Field(default="", max_length=400)
    aspect: Literal["16:9", "9:16"] | None = None
    target_seconds: int | None = Field(default=None, ge=15, le=3600)
    story_style: Literal["science_explainer", "life_psychology", "book_framework", "career_finance", "balanced"] = "science_explainer"
    preset_id: str = Field(default="", max_length=60)
    host_character_id: str | None = Field(default=None, max_length=64)
    cohost_character_id: str | None = Field(default=None, max_length=64)
    character_render_style: Literal["2d", "3d"] | None = None
    visual_theme: str | None = Field(default=None, max_length=64)
    quality: Literal["draft_720p", "standard_1080p", "high_1080p"] = "standard_1080p"
    visual_strategy: Literal["web_evidence_hybrid", "web_plus_ai", "template_only", "ai_images"] = "template_only"
    allow_share_alike: bool = True
    voice_mode: Literal["edge_tts", "macos_say", "project"] = "edge_tts"
    include_shorts: bool = False
    bypass_cache: bool = False


class AutopilotResumeRequest(BaseModel):
    quality: Literal["draft_720p", "standard_1080p", "high_1080p"] = "standard_1080p"
    visual_strategy: Literal["web_evidence_hybrid", "web_plus_ai", "template_only", "ai_images"] = "template_only"
    allow_share_alike: bool = True
    voice_mode: Literal["edge_tts", "macos_say", "project"] = "edge_tts"
    include_shorts: bool = False
    resume: bool = True
    bypass_cache: bool = False


@app.post("/api/autopilot/start")
def api_start_autopilot(body: AutopilotStartRequest):
    try:
        return start_autopilot_from_topic(body.model_dump())
    except AutopilotError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@app.post("/api/projects/{project_id}/autopilot")
def api_run_project_autopilot(project_id: str, body: AutopilotResumeRequest | None = None):
    project = _require_project(project_id)
    try:
        job = enqueue_project_autopilot(project_id, body.model_dump() if body else {})
        return {"project": get_project(project_id) or project, "job": job}
    except AutopilotError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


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
    scenes = [_default_scene_from_script(item, idx, project) for idx, item in enumerate(script["scenes"])]
    storyboard = Demo.model_validate(
        {
            "schema_version": 1,
            "fps": 30,
            "aspect": project.get("aspect", "16:9"),
            "renderer_mode": project.get("renderer_mode", "v2_template"),
            "style_bible": project.get("style_bible", ""),
            "palette": project.get("palette"),
            "channel_name": project.get("channel_name"),
            "bgm_asset_id": project.get("bgm_asset_id"),
            "bgm_volume": project.get("bgm_volume", 0.14),
            "burn_subtitles": project.get("burn_subtitles", True),
            "auto_sfx": True,
            "show_progress_bar": True,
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

    provider = resolve_provider_for_role(stage_to_role(stage))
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


class SceneImageRequest(BaseModel):
    prompt_override: str | None = Field(default=None, max_length=800)
    kind: Literal["background", "tachie"] = "background"
    bypass_cache: bool = False


@app.post("/api/projects/{project_id}/scenes/{scene_id}/generate-image")
def api_generate_scene_image(project_id: str, scene_id: str, body: SceneImageRequest | None = None):
    project = _require_project(project_id)
    _check_id(scene_id, "scene_id")
    storyboard = project.get("storyboard")
    if not storyboard or not storyboard.get("scenes"):
        raise HTTPException(status_code=400, detail="Dự án chưa có Storyboard.")

    target_scene = next((s for s in storyboard["scenes"] if s["scene_id"] == scene_id), None)
    if not target_scene:
        raise HTTPException(status_code=404, detail=f"Không tìm thấy cảnh {scene_id}.")

    prompt_txt = (body.prompt_override if body and body.prompt_override else None) or target_scene.get("image_prompt") or target_scene.get("narration_ja")
    kind = body.kind if body else "background"
    try:
        res = generate_image_asset(
            prompt=prompt_txt,
            style_bible=project.get("style_bible") or storyboard.get("style_bible") or "",
            aspect=storyboard.get("aspect", project.get("aspect", "16:9")),
            kind=kind,
            name=f"{project['title'][:28]} · {scene_id}",
            bypass_cache=bool(body and body.bypass_cache),
        )
    except GeminiError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    asset_id = res["asset"]["id"]
    if kind == "background":
        target_scene["background_asset_id"] = asset_id
    elif target_scene.get("characters"):
        target_scene["characters"][0]["rig_id"] = "tachie_v1"
        target_scene["characters"][0]["sprite_asset_id"] = asset_id

    updated = update_project(project_id, {"storyboard": storyboard})
    return {"project": updated, "asset": res["asset"], "cached": res["cached"], "model": res["model"]}


class GenerateSceneCodeRequest(BaseModel):
    mode: Literal["html", "three"] = "html"
    instruction: str = Field(default="", max_length=1500)
    bypass_cache: bool = False


class AutoDirectRequest(BaseModel):
    intensity: Literal["balanced", "cinematic"] = "cinematic"


@app.post("/api/projects/{project_id}/ai/longform-script")
def api_ai_longform_script(project_id: str, body: AiGenerateRequest | None = None):
    _require_project(project_id)
    try:
        return generate_longform_script_by_chapters(
            project_id=project_id,
            extra_instruction=body.extra_instruction if body else "",
            bypass_cache=bool(body and body.bypass_cache),
        )
    except LongformError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@app.post("/api/projects/{project_id}/ai/longform-storyboard")
def api_ai_longform_storyboard(project_id: str, body: AiGenerateRequest | None = None):
    _require_project(project_id)
    try:
        return generate_longform_storyboard_by_chapters(
            project_id=project_id,
            extra_instruction=body.extra_instruction if body else "",
            bypass_cache=bool(body and body.bypass_cache),
        )
    except LongformError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@app.post("/api/projects/{project_id}/storyboard/auto-direct")
def api_auto_direct_storyboard(project_id: str, body: AutoDirectRequest | None = None):
    _require_project(project_id)
    try:
        return auto_direct_storyboard(
            project_id=project_id,
            intensity=body.intensity if body else "cinematic",
        )
    except LongformError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@app.post("/api/projects/{project_id}/scenes/{scene_id}/generate-code")
def api_generate_scene_code(project_id: str, scene_id: str, body: GenerateSceneCodeRequest | None = None):
    _require_project(project_id)
    _check_id(scene_id, "scene_id")
    payload = body or GenerateSceneCodeRequest()
    try:
        return generate_custom_scene_code(
            project_id=project_id,
            scene_id=scene_id,
            mode=payload.mode,
            instruction=payload.instruction,
            bypass_cache=payload.bypass_cache,
        )
    except CodeSceneError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@app.post("/api/projects/{project_id}/generate-images")
def api_generate_missing_images(project_id: str):
    project = _require_project(project_id)
    storyboard = project.get("storyboard")
    if not storyboard or not storyboard.get("scenes"):
        raise HTTPException(status_code=400, detail="Dự án chưa có Storyboard.")

    generated = 0
    for scene in storyboard["scenes"]:
        if scene.get("background_asset_id") or scene.get("video_asset_id"):
            continue
        prompt_txt = scene.get("image_prompt") or scene.get("narration_ja")
        try:
            res = generate_image_asset(
                prompt=prompt_txt,
                style_bible=project.get("style_bible") or storyboard.get("style_bible") or "",
                aspect=storyboard.get("aspect", project.get("aspect", "16:9")),
                kind="background",
                name=f"{project['title'][:28]} · {scene['scene_id']}",
            )
            scene["background_asset_id"] = res["asset"]["id"]
            generated += 1
        except GeminiError as exc:
            if generated == 0:
                raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
            break

    updated = update_project(project_id, {"storyboard": storyboard})
    return {"project": updated, "generated": generated}


class GenerateSceneVideoRequest(BaseModel):
    provider: Literal["veo", "kenburns", "comfyui", "fal_video", "fal_lipsync"] = "kenburns"
    prompt_override: str | None = Field(default=None, max_length=1000)
    fal_model: str | None = Field(default=None, max_length=120)
    comfyui_workflow: str | None = Field(default=None, max_length=60)
    use_first_frame: bool = True
    bypass_cache: bool = False
    sync: bool = False


@app.post("/api/projects/{project_id}/scenes/{scene_id}/generate-video")
def api_generate_scene_video(project_id: str, scene_id: str, body: GenerateSceneVideoRequest | None = None):
    project = _require_project(project_id)
    _check_id(scene_id, "scene_id")
    storyboard = project.get("storyboard")
    if not storyboard or not storyboard.get("scenes"):
        raise HTTPException(status_code=400, detail="Dự án chưa có Storyboard.")
    scene = next((sc for sc in storyboard["scenes"] if sc["scene_id"] == scene_id), None)
    if not scene:
        raise HTTPException(status_code=404, detail=f"Không tìm thấy cảnh {scene_id}.")

    req = body or GenerateSceneVideoRequest()
    if req.provider == "kenburns" and req.sync:
        fps = int(storyboard.get("fps", 30))
        dur_sec = max(2.0, min(25.0, int(scene.get("duration_frames", 150)) / fps))
        aspect: Literal["16:9", "9:16"] = "9:16" if (storyboard.get("aspect") or project.get("aspect")) == "9:16" else "16:9"
        ref_id = scene.get("reference_image_asset_id") or scene.get("background_asset_id")
        ref_asset = get_asset(ref_id) if ref_id else None
        ref_path = Path(ref_asset["path"]) if ref_asset and Path(ref_asset["path"]).is_file() else None
        try:
            res = generate_kenburns_video_asset(
                image_path=ref_path,
                duration_sec=dur_sec,
                fps=fps,
                aspect=aspect,
                camera_motion=str(scene.get("camera_motion") or "zoom_in"),
                name=f"{scene_id} Ken Burns",
                bypass_cache=req.bypass_cache,
            )
            updated = attach_video_to_scene(project_id, scene_id, res["asset"]["id"], visual_source="ai_image_motion")
            return {"mode": "sync", "project": updated, "asset": res["asset"], "cached": res["cached"]}
        except VideoGenError as exc:
            raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    job = enqueue_video_gen_job(
        project_id,
        {
            "provider": req.provider,
            "scene_ids": [scene_id],
            "prompt_override": req.prompt_override,
            "fal_model": req.fal_model,
            "comfyui_workflow": req.comfyui_workflow,
            "use_first_frame": req.use_first_frame,
            "bypass_cache": req.bypass_cache,
        },
    )
    return {"mode": "async", "job": job}


class BatchGenerateVideosRequest(BaseModel):
    provider: Literal["veo", "kenburns", "comfyui", "fal_video", "fal_lipsync"] = "kenburns"
    scene_ids: list[str] | None = None
    fal_model: str | None = Field(default=None, max_length=120)
    comfyui_workflow: str | None = Field(default=None, max_length=60)
    use_first_frame: bool = True
    bypass_cache: bool = False


@app.post("/api/projects/{project_id}/generate-videos")
def api_generate_batch_videos(project_id: str, body: BatchGenerateVideosRequest | None = None):
    project = _require_project(project_id)
    storyboard = project.get("storyboard")
    if not storyboard or not storyboard.get("scenes"):
        raise HTTPException(status_code=400, detail="Dự án chưa có Storyboard.")
    req = body or BatchGenerateVideosRequest()
    return enqueue_video_gen_job(
        project_id,
        {
            "provider": req.provider,
            "scene_ids": req.scene_ids,
            "fal_model": req.fal_model,
            "comfyui_workflow": req.comfyui_workflow,
            "use_first_frame": req.use_first_frame,
            "bypass_cache": req.bypass_cache,
        },
    )


class PexelsSearchRequest(BaseModel):
    query: str = Field(min_length=1, max_length=200)
    aspect: Literal["16:9", "9:16"] = "16:9"
    per_page: int = Field(default=8, ge=1, le=15)


@app.post("/api/media/pexels/search")
def api_search_pexels_videos(body: PexelsSearchRequest):
    try:
        return {"videos": search_pexels_videos(body.query, aspect=body.aspect, per_page=body.per_page)}
    except VideoGenError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


class ImportStockVideoRequest(BaseModel):
    download_url: str = Field(min_length=8, max_length=800)
    title: str = Field(default="Pexels B-roll", max_length=120)
    author: str = Field(default="", max_length=120)
    pexels_id: int | str = ""


@app.post("/api/projects/{project_id}/scenes/{scene_id}/import-stock-video")
def api_import_stock_video(project_id: str, scene_id: str, body: ImportStockVideoRequest):
    _require_project(project_id)
    _check_id(scene_id, "scene_id")
    try:
        asset = import_pexels_video_asset(
            body.download_url,
            title=body.title,
            author=body.author,
            pexels_id=body.pexels_id,
        )
        updated = attach_video_to_scene(project_id, scene_id, asset["id"], visual_source="stock_broll")
        return {"project": updated, "asset": asset}
    except VideoGenError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


class WebMediaSearchRequest(BaseModel):
    query: str = Field(min_length=2, max_length=200)
    aspect: Literal["16:9", "9:16"] = "16:9"
    limit: int = Field(default=8, ge=1, le=20)
    allow_share_alike: bool = True


@app.post("/api/media/web/search")
def api_search_web_media(body: WebMediaSearchRequest):
    return {
        "candidates": search_web_media(
            body.query,
            limit=body.limit,
            allow_share_alike=body.allow_share_alike,
            aspect=body.aspect,
        )
    }


class ImportWebMediaRequest(BaseModel):
    provider: Literal["wikimedia", "openverse", "pexels"] = "wikimedia"
    source_id: str = Field(default="", max_length=120)
    title: str = Field(default="Web Evidence", max_length=160)
    thumbnail_url: str = Field(default="", max_length=1000)
    download_url: str = Field(min_length=8, max_length=1000)
    page_url: str = Field(default="", max_length=1000)
    author: str = Field(default="", max_length=120)
    license_code: str = Field(min_length=2, max_length=80)
    license_url: str = Field(default="", max_length=300)
    attribution_required: bool = False
    allow_share_alike: bool = True
    slot: Literal["primary", "secondary"] = "primary"
    caption_ja: str = Field(default="", max_length=240)


@app.post("/api/projects/{project_id}/scenes/{scene_id}/import-web-media")
def api_import_scene_web_media(project_id: str, scene_id: str, body: ImportWebMediaRequest):
    project = _require_project(project_id)
    _check_id(scene_id, "scene_id")
    storyboard = project.get("storyboard")
    if not storyboard or not storyboard.get("scenes"):
        raise HTTPException(status_code=400, detail="Dự án chưa có Storyboard.")

    try:
        imp = import_web_media_asset(body.model_dump(), allow_share_alike=body.allow_share_alike)
    except WebMediaError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    asset = imp["asset"]
    sb = Demo.model_validate(storyboard).model_dump()
    found = False
    for sc in sb["scenes"]:
        if sc["scene_id"] == scene_id:
            found = True
            if body.slot == "secondary":
                sec = [aid for aid in (sc.get("secondary_asset_ids") or []) if aid != asset["id"]]
                sec.append(asset["id"])
                sc["secondary_asset_ids"] = sec[:6]
            else:
                sc["evidence_asset_id"] = asset["id"]
                sc["evidence_credit"] = str(asset.get("credit") or "")[:220]
                if body.caption_ja.strip():
                    sc["evidence_caption_ja"] = body.caption_ja.strip()[:240]
                elif not sc.get("evidence_caption_ja"):
                    sc["evidence_caption_ja"] = (sc.get("title_ja") or asset.get("name") or "")[:120]
            break

    if not found:
        raise HTTPException(status_code=404, detail=f"Không tìm thấy cảnh {scene_id}.")
    updated = update_project(project_id, {"storyboard": Demo.model_validate(sb).model_dump()})
    return {"project": updated, "asset": asset, "cached": imp["cached"]}


class AutoEnrichMediaRequest(BaseModel):
    allow_share_alike: bool = True
    force_refresh: bool = False
    run_director_v3: bool = True
    use_ai_queries: bool = True


@app.post("/api/projects/{project_id}/storyboard/auto-enrich-media")
def api_auto_enrich_storyboard_media(project_id: str, body: AutoEnrichMediaRequest | None = None):
    _require_project(project_id)
    req = body or AutoEnrichMediaRequest()
    directed_scenes = 0
    try:
        if req.run_director_v3:
            dres = auto_direct_storyboard(project_id, intensity="cinematic")
            directed_scenes = int(dres.get("updated_scenes") or 0)
        mres = auto_enrich_project_web_media(
            project_id,
            allow_share_alike=req.allow_share_alike,
            force_refresh=req.force_refresh,
            use_ai_queries=req.use_ai_queries,
        )
        return {
            "project": mres["project"],
            "directed_scenes": directed_scenes,
            "enriched_scenes": mres["enriched_scenes"],
            "imported_assets": mres["imported_assets"],
        }
    except (LongformError, WebMediaError) as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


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


# ---- TTS & SFX ----

@app.get("/api/sfx/presets")
def api_sfx_presets():
    return {"presets": SFX_PRESETS}


@app.get("/api/sfx/presets/{preset_name}.wav")
def api_get_sfx_preset(preset_name: str):
    _check_id(preset_name, "preset_name")
    path = ensure_sfx_preset(preset_name)
    if not path:
        raise HTTPException(status_code=404, detail="Không tìm thấy SFX preset.")
    return FileResponse(path, media_type="audio/wav")


@app.get("/api/tts/speakers")
def api_tts_speakers(engine: Literal["voicevox", "aivisspeech"] = "voicevox"):
    return fetch_speakers(engine)


class TtsPreviewRequest(BaseModel):
    engine: Literal["edge_tts", "voicevox", "aivisspeech", "gemini_tts", "elevenlabs", "macos_say"] = "edge_tts"
    style_id: int = Field(default=3, ge=0, le=100000)
    voice_name: str = Field(default="Kore", max_length=80)
    text_ja: str = Field(min_length=1, max_length=600)
    reading_ja: str | None = None
    reading_dict: dict[str, str] | None = None
    speed: float = Field(default=1.0, ge=0.5, le=2.0)
    pitch: float = Field(default=0.0, ge=-0.15, le=0.15)
    intonation: float = Field(default=1.0, ge=0.0, le=2.0)
    volume: float = Field(default=1.0, ge=0.0, le=2.0)
    emotion: str = Field(default="neutral", max_length=40)
    style_prompt: str = Field(default="", max_length=200)


@app.post("/api/tts/preview")
def api_tts_preview(body: TtsPreviewRequest):
    try:
        wav_bytes, _ = synthesize_tts(
            engine=body.engine,
            style_id=body.style_id,
            voice_name=body.voice_name,
            text_ja=body.text_ja,
            reading_ja=body.reading_ja,
            reading_dict=body.reading_dict,
            speed=body.speed,
            pitch=body.pitch,
            intonation=body.intonation,
            volume=body.volume,
            style_prompt=body.style_prompt,
            emotion=body.emotion,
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
    denoise: bool = Query(default=False),
):
    project = _require_project(project_id)
    _check_id(scene_id, "scene_id")
    raw = await request.body()
    if not raw or len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=400, detail="File audio rỗng hoặc vượt quá 100MB.")
    storyboard = project.get("storyboard")
    if not storyboard or not storyboard.get("scenes"):
        raise HTTPException(status_code=400, detail="Dự án chưa có Storyboard.")

    ext = Path(filename).suffix.lower() or ".wav"
    if ext not in {".wav", ".mp3", ".m4a", ".ogg", ".flac", ".aac", ".webm"}:
        raise HTTPException(status_code=400, detail="Định dạng audio không hỗ trợ (hỗ trợ wav/mp3/m4a/ogg/flac/webm).")

    try:
        if denoise:
            wav_bytes, dur_ms = clean_recorded_audio_to_pcm_wav(raw, ext, denoise=True)
        else:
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


# ---- Assets ----

@app.get("/api/assets")
def api_list_assets(kind: str | None = None):
    return {"assets": list_assets(kind=kind)}


@app.post("/api/assets")
async def api_upload_asset(
    request: Request,
    kind: Literal["background", "tachie", "bgm", "sfx", "video_clip", "model_3d"] = Query(...),
    name: str = Query(..., min_length=1, max_length=120),
    filename: str = Query(default="asset.png", max_length=120),
    credit: str = Query(default="", max_length=200),
    license_name: str = Query(default="user-owned", alias="license", max_length=80),
    tags: str = Query(default="", max_length=300),
):
    raw = await request.body()
    if not raw or len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=400, detail="File rỗng hoặc vượt quá giới hạn 100MB.")

    ext = Path(filename).suffix.lower()
    allowed_images = {".png", ".jpg", ".jpeg", ".webp"}
    allowed_audio = {".wav", ".mp3", ".m4a", ".ogg", ".flac"}
    allowed_video = {".mp4", ".mov", ".webm"}
    allowed_models = {".glb", ".gltf"}
    dur_ms = None

    if kind in {"background", "tachie"}:
        if ext not in allowed_images:
            raise HTTPException(status_code=400, detail="Ảnh nền/Tachie chỉ hỗ trợ PNG, JPG, WEBP.")
        mime = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp"}[ext]
        out_bytes = raw
        out_ext = ext
    elif kind == "video_clip":
        if ext not in allowed_video:
            raise HTTPException(status_code=400, detail="Video clip chỉ hỗ trợ MP4, MOV, WEBM.")
        mime = {".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm"}[ext]
        out_bytes = raw
        out_ext = ext
    elif kind == "model_3d":
        if ext not in allowed_models:
            raise HTTPException(status_code=400, detail="Mô hình 3D chỉ hỗ trợ .glb hoặc .gltf.")
        mime = "model/gltf-binary" if ext == ".glb" else "model/gltf+json"
        out_bytes = raw
        out_ext = ext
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


# ---- Render & Export ----

class RenderRequest(BaseModel):
    aspect: Literal["16:9", "9:16"] | None = None
    renderer_mode: Literal["v1_canvas", "v2_template"] | None = None
    quality: Literal["draft_720p", "standard_1080p", "high_1080p"] = "standard_1080p"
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
    preset: Literal["impact_yellow", "split_vs", "magazine_clean", "shock_red", "manga_pop"] = "impact_yellow"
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
    existing = get_job(job_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Không tìm thấy tác vụ.")
    job = cancel_autopilot_job(job_id) if existing.get("kind") == "autopilot" else cancel_render_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Không tìm thấy tác vụ.")
    return job


@app.get("/api/projects/{project_id}/exports")
def api_list_exports(project_id: str):
    _require_project(project_id)
    return {"exports": list_project_exports(project_id)}


@app.get("/api/projects/{project_id}/export-remotion")
def api_export_remotion_zip(project_id: str):
    _require_project(project_id)
    try:
        zip_bytes = build_remotion_export_zip(project_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{project_id}-remotion.zip"'},
    )


class RemotionWorkspaceRequest(BaseModel):
    open_folder: bool = False


@app.post("/api/projects/{project_id}/remotion-workspace")
def api_materialize_remotion_workspace(project_id: str, body: RemotionWorkspaceRequest | None = None):
    _require_project(project_id)
    try:
        res = materialize_remotion_workspace(project_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    if body and body.open_folder:
        system = platform.system()
        if system == "Darwin":
            subprocess.Popen(["open", res["path"]])
        elif system == "Windows":
            subprocess.Popen(["explorer", res["path"]])
    return res


@app.get("/api/projects/{project_id}/exports/{job_id}/{filename}")
def api_download_export_file(project_id: str, job_id: str, filename: str, download: bool = False):
    _require_project(project_id)
    _check_id(job_id, "job_id")
    if "/" in filename or "\\" in filename or ".." in filename:
        raise HTTPException(status_code=400, detail="Tên file không hợp lệ.")
    target = get_exports_dir() / project_id / "exports" / job_id / filename
    if not target.is_file():
        raise HTTPException(status_code=404, detail="Không tìm thấy file xuất.")
    inline_exts = {".mp4", ".webm", ".mov", ".png", ".jpg", ".jpeg", ".webp", ".wav", ".mp3"}
    if not download and target.suffix.lower() in inline_exts:
        return FileResponse(target, filename=filename, content_disposition_type="inline")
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
