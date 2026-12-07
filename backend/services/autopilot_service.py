from __future__ import annotations

from pathlib import Path
import threading
import time
from typing import Any

from pydantic import ValidationError

from backend.config import get_exports_dir
from backend.db import (
    create_job,
    create_project,
    get_custom_character,
    get_job,
    get_project,
    list_jobs,
    update_job,
    update_project,
)
from backend.pipeline_schemas import (
    OutlineSchema,
    ProjectIdeaSchema,
    ScriptSchema,
    SeoSchema,
)
from backend.prompts import build_stage_prompt
from backend.providers.ai_router import resolve_provider_for_role, stage_to_role
from backend.providers.gemini import GeminiError
from backend.providers.gemini_image import generate_image_asset
from backend.scene_schema import Demo
from backend.services.character_ai_service import (
    EDGE_VOICE_LABELS,
    build_speakers_from_cast,
    make_scene_character_from_custom,
)
from backend.services.longform_service import (
    LongformError,
    auto_direct_storyboard,
    generate_longform_script_by_chapters,
    generate_longform_storyboard_by_chapters,
)
from backend.services.render_service import (
    RenderError,
    _execute_render_job,
    cancel_render_job,
    render_thumbnail_png,
)
from backend.services.tts_service import TTSError, generate_project_tts, scene_audio_file
from backend.services.web_media_service import WebMediaError, auto_enrich_project_web_media


AUTOPILOT_STEPS: list[tuple[str, str]] = [
    ("autofill", "1. Khởi tạo dự án & Style Bible"),
    ("outline", "2. Sinh Dàn ý chương mục"),
    ("script", "3. Viết Kịch bản song ngữ JP | VI"),
    ("storyboard", "4. Dựng Phân cảnh (Storyboard v2)"),
    ("auto_direct", "5. Đạo diễn điện ảnh v3 (Chống lặp 5 cảnh · Nhịp Micro-Cut)"),
    ("visuals", "6. Tư liệu Ảnh/Ví dụ Thực tế (An toàn Bản quyền) & Ảnh AI"),
    ("tts", "7. Giọng đọc Nhật & Lip-Sync"),
    ("seo_thumb", "8. SEO YouTube Nhật & Thumbnail 1280×720"),
    ("render", "9. Render MP4 & Publish Kit"),
]

_AUTOPILOT_CANCEL_FLAGS: dict[str, threading.Event] = {}
_CHILD_RENDER_JOBS: dict[str, str] = {}
_AUTOPILOT_LOCK = threading.Lock()


class AutopilotError(RuntimeError):
    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.status_code = status_code


class AutopilotCancelled(RuntimeError):
    pass


def _initial_steps() -> list[dict[str, Any]]:
    return [
        {
            "id": sid,
            "label": label,
            "status": "pending",
            "detail": "",
            "duration_ms": 0,
        }
        for sid, label in AUTOPILOT_STEPS
    ]


def _build_speakers_for_mode(
    dialogue_mode: str,
    voice_mode: str,
    host_character_id: str | None = None,
    cohost_character_id: str | None = None,
) -> list[dict[str, Any]]:
    if host_character_id or cohost_character_id:
        return build_speakers_from_cast(
            host_character_id,
            cohost_character_id,
            dialogue_mode="duo" if (cohost_character_id or dialogue_mode == "duo") else "single",
            voice_mode=voice_mode,
        )
    # Default to studio curated cast when seeded in DB
    default_host = get_custom_character("char_vtuber_aoi")
    if default_host:
        return build_speakers_from_cast(
            "char_vtuber_aoi",
            "char_student_hinata" if dialogue_mode == "duo" else None,
            dialogue_mode=dialogue_mode,
            voice_mode=voice_mode,
        )
    is_macos = voice_mode == "macos_say"
    speakers: list[dict[str, Any]] = [
        {
            "id": "main",
            "name": "ケンジ",
            "role": "host" if dialogue_mode == "duo" else "narrator",
            "engine": "macos_say" if is_macos else "edge_tts",
            "style_id": 3,
            "voice_name": "Kyoko" if is_macos else "ja-JP-KeitaNeural",
            "speaker_label": "macOS Kyoko (Offline)" if is_macos else "Edge Keita (Nam Nhật)",
            "speed": 1.0,
            "pitch": 0.0,
            "intonation": 1.0,
            "volume": 1.0,
        }
    ]
    if dialogue_mode == "duo":
        speakers.append(
            {
                "id": "assistant",
                "name": "ミサキ",
                "role": "assistant",
                "engine": "macos_say" if is_macos else "edge_tts",
                "style_id": 2,
                "voice_name": "Eddy (Japanese (Japan))" if is_macos else "ja-JP-NanamiNeural",
                "speaker_label": "macOS Eddy (Offline)" if is_macos else "Edge Nanami (Nữ Nhật)",
                "speed": 1.0,
                "pitch": 0.0,
                "intonation": 1.0,
                "volume": 1.0,
            }
        )
    return speakers


def _apply_voice_mode_to_speakers(project: dict[str, Any], voice_mode: str) -> list[dict[str, Any]]:
    existing = list(project.get("speakers") or [])
    if voice_mode not in ("edge_tts", "macos_say"):
        return existing or _build_speakers_for_mode("single", "edge_tts")
    if not existing:
        return _build_speakers_for_mode("single", voice_mode)

    is_macos = voice_mode == "macos_say"
    updated: list[dict[str, Any]] = []
    for idx, sp in enumerate(existing):
        item = dict(sp)
        item["engine"] = "macos_say" if is_macos else "edge_tts"
        if is_macos:
            item["voice_name"] = "Kyoko" if idx == 0 else "Eddy (Japanese (Japan))"
            item["speaker_label"] = "macOS Kyoko (Offline)" if idx == 0 else "macOS Eddy (Offline)"
        else:
            cur_v = str(item.get("voice_name") or "")
            if not cur_v.startswith("ja-JP-"):
                cur_v = "ja-JP-NanamiNeural" if idx % 2 == 0 else "ja-JP-KeitaNeural"
            item["voice_name"] = cur_v
            item["speaker_label"] = EDGE_VOICE_LABELS.get(cur_v, f"Edge Neural ({cur_v})")
        updated.append(item)
    return updated


def _default_storyboard_from_script(project: dict[str, Any]) -> dict[str, Any]:
    script_scenes = list((project.get("script") or {}).get("scenes") or [])
    speakers = project.get("speakers") or [{"id": "main"}]
    first_spk = speakers[0]
    bgs = ["office", "cafe_rain", "science_lab", "history_archive", "train", "bedroom_night", "brain_cosmos", "library_study"]
    tpls = [
        "hook_impact",
        "documentary_evidence_card",
        "mechanism_flow",
        "visual_example_split",
        "experiment_versus",
        "multi_example_grid",
        "comparison_ng_ok",
        "study_paper_cutout",
    ]
    scenes: list[dict[str, Any]] = []

    first_custom = get_custom_character(str(first_spk.get("custom_character_id"))) if first_spk.get("custom_character_id") else None
    second_custom = (
        get_custom_character(str(speakers[1].get("custom_character_id")))
        if len(speakers) >= 2 and speakers[1].get("custom_character_id")
        else None
    )

    for idx, item in enumerate(script_scenes):
        narration = str(item.get("narration_ja") or "テスト")
        est_sec = max(4, min(14, round(len(narration) / 5.5)))
        if first_custom:
            c0 = make_scene_character_from_custom(
                first_custom,
                speaker_id=first_spk.get("id", "main"),
                x=0.26,
                y=0.68,
                facing="right",
                scale=1.04,
            )
            c0["motion"] = "talk"
            chars: list[dict[str, Any]] = [c0]
        else:
            chars = [
                {
                    "id": first_spk.get("id", "main"),
                    "rig_id": "tachie_v1" if first_spk.get("default_sprite_asset_id") else "vtuber_anime",
                    "x": 0.26,
                    "y": 0.68,
                    "scale": 1.03,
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
            if second_custom:
                c1 = make_scene_character_from_custom(
                    second_custom,
                    speaker_id=second_spk.get("id", "assistant"),
                    x=0.74,
                    y=0.68,
                    facing="left",
                    scale=1.04,
                )
                c1["motion"] = "nod"
                chars.append(c1)
            else:
                chars.append(
                    {
                        "id": second_spk.get("id", "assistant"),
                        "rig_id": "tachie_v1" if second_spk.get("default_sprite_asset_id") else "sensei_scholar",
                        "x": 0.74,
                        "y": 0.68,
                        "scale": 1.03,
                        "motion": "nod",
                        "accessory": "tie",
                        "travel": 0,
                        "emotion": "neutral",
                        "sprite_asset_id": second_spk.get("default_sprite_asset_id"),
                        "speaker_id": second_spk.get("id", "assistant"),
                        "facing": "left",
                    }
                )
        scenes.append(
            {
                "scene_id": item["scene_id"],
                "duration_frames": est_sec * 30,
                "title_ja": item.get("title_ja") or f"{idx + 1}. Scene",
                "narration_ja": narration,
                "narration_reading_ja": item.get("narration_reading_ja"),
                "narration_vi": item.get("narration_vi"),
                "dialogue": item.get("dialogue") or [],
                "template": "dialogue_duo" if len(chars) >= 2 else (tpls[0] if idx == 0 else tpls[(idx % (len(tpls) - 1)) + 1]),
                "transition": "cut" if idx == 0 else "fade",
                "transition_ms": 350,
                "fx": ["shuchusen"] if idx == 0 else [],
                "reaction_badge": "question" if idx == 0 else "none",
                "sfx_preset": "impact" if idx == 0 else "pop",
                "template_data": {"headline": item.get("title_ja") or narration[:22], "bullets": [narration[:32]]},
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
        )

    payload = {
        "schema_version": 1,
        "fps": 30,
        "aspect": project.get("aspect", "16:9"),
        "renderer_mode": "v2_template",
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
    return Demo.model_validate(payload).model_dump()


def _fallback_seo(project: dict[str, Any]) -> dict[str, Any]:
    title = str(project.get("title") or "YouTube Video")
    outline = project.get("outline") or {}
    hook_ja = str(outline.get("hook_ja") or title)
    chapters = outline.get("chapters") or []
    ch_lines = "\n".join(
        f"・{c.get('title_ja', '')}" for c in chapters if c.get("title_ja")
    )
    return {
        "titles_ja": [f"{hook_ja[:55]}", f"【解説】{title[:50]}"],
        "description_ja": f"{hook_ja}\n\n{ch_lines}\n\nチャンネル登録・高評価よろしくお願いします！".strip(),
        "tags_ja": ["解説", "心理学", "雑学", "勉強"],
        "thumbnail_texts": [hook_ja[:14] or "注目ポイント", "徹底解説"],
    }


def start_autopilot_from_topic(config: dict[str, Any]) -> dict[str, Any]:
    niche = str(config.get("niche") or "").strip()
    seed_idea = str(config.get("seed_idea") or "").strip()
    if not niche and not seed_idea:
        raise AutopilotError("Vui lòng chọn chủ đề hoặc nhập ý tưởng để chạy Autopilot.", status_code=400)

    req_aspect = config.get("aspect")
    inferred_shorts = "9:16" in niche or "shorts" in niche.lower() or "shorts" in seed_idea.lower()
    aspect = req_aspect if req_aspect in ("16:9", "9:16") else ("9:16" if inferred_shorts else "16:9")

    raw_target = config.get("target_seconds")
    if raw_target is not None:
        target_seconds = max(15, min(3600, int(raw_target)))
    else:
        target_seconds = 55 if aspect == "9:16" else 180

    voice_mode = str(config.get("voice_mode") or "edge_tts")
    host_cid = config.get("host_character_id")
    cohost_cid = config.get("cohost_character_id")
    render_style_pref = config.get("character_render_style")
    init_mode = "duo" if cohost_cid else "single"
    init_speakers = _build_speakers_for_mode(init_mode, voice_mode, host_cid, cohost_cid)
    if render_style_pref in ("2d", "3d"):
        for sp in init_speakers:
            sp["render_style"] = render_style_pref
    project = create_project(
        {
            "title": f"Autopilot · {(seed_idea or niche)[:48]}",
            "topic": seed_idea or niche,
            "channel_name": "ココロの研究室",
            "style_preset": "psychology_office",
            "story_style": config.get("story_style") or "science_explainer",
            "visual_mode": "hybrid",
            "renderer_mode": "v2_template",
            "aspect": aspect,
            "target_seconds": target_seconds,
            "source_notes": "",
            "speakers": init_speakers,
        }
    )
    run_cfg = {
        **config,
        "aspect": aspect,
        "target_seconds": target_seconds,
        "run_autofill": True,
        "resume": True,
    }
    job = enqueue_project_autopilot(project["id"], run_cfg)
    return {"project": get_project(project["id"]) or project, "job": job}


def enqueue_project_autopilot(project_id: str, config: dict[str, Any] | None = None) -> dict[str, Any]:
    project = get_project(project_id)
    if not project:
        raise AutopilotError("Không tìm thấy dự án.", status_code=404)

    with _AUTOPILOT_LOCK:
        active = next(
            (
                j
                for j in list_jobs(project_id=project_id)
                if j["kind"] == "autopilot" and j["status"] in ("queued", "running")
            ),
            None,
        )
        if active:
            raise AutopilotError("Dự án này đang chạy Autopilot rồi.", status_code=409)

        cfg = dict(config or {})
        cfg.setdefault("quality", "standard_1080p")
        cfg.setdefault("visual_strategy", "template_only")
        cfg.setdefault("voice_mode", "edge_tts")
        cfg.setdefault("include_shorts", False)
        cfg.setdefault("resume", True)
        cfg.setdefault("bypass_cache", False)

        job = create_job(
            project_id,
            kind="autopilot",
            total_steps=len(AUTOPILOT_STEPS),
            message="Đang khởi động Autopilot A → Z...",
        )
        job_id = job["id"]
        _AUTOPILOT_CANCEL_FLAGS[job_id] = threading.Event()
        update_job(
            job_id,
            result={
                "project_id": project_id,
                "steps": _initial_steps(),
                "warnings": [],
                "config": cfg,
            },
        )
        thread = threading.Thread(
            target=_execute_autopilot_job,
            args=(job_id, cfg),
            name=f"autopilot-{job_id}",
            daemon=True,
        )
        thread.start()
        return get_job(job_id) or job


def cancel_autopilot_job(job_id: str) -> dict[str, Any] | None:
    job = get_job(job_id)
    if not job:
        return None
    flag = _AUTOPILOT_CANCEL_FLAGS.get(job_id)
    if flag:
        flag.set()
    child_id = _CHILD_RENDER_JOBS.get(job_id)
    if child_id:
        cancel_render_job(child_id)
    if job["status"] == "queued":
        return update_job(job_id, status="cancelled", message="Đã hủy Autopilot trước khi chạy.")
    return job


def _execute_autopilot_job(
    job_id: str,
    config: dict[str, Any],
    *,
    provider_override: Any | None = None,
) -> None:
    cancel_event = _AUTOPILOT_CANCEL_FLAGS.setdefault(job_id, threading.Event())
    job = get_job(job_id)
    if not job:
        return
    project_id = job["project_id"]
    project = get_project(project_id)
    if not project:
        update_job(job_id, status="failed", error="Không tìm thấy dự án.")
        return

    cfg = dict(config or {})
    quality = str(cfg.get("quality") or "standard_1080p")
    visual_strategy = str(cfg.get("visual_strategy") or "template_only")
    voice_mode = str(cfg.get("voice_mode") or "edge_tts")
    include_shorts = bool(cfg.get("include_shorts", False))
    resume = bool(cfg.get("resume", True))
    bypass_cache = bool(cfg.get("bypass_cache", False))

    steps = _initial_steps()
    warnings: list[str] = []
    extra_meta: dict[str, Any] = {}

    def _sync(progress: int, message: str, *, status: str | None = "running", error: str | None = None) -> None:
        kwargs: dict[str, Any] = {
            "progress": progress,
            "message": message,
            "result": {
                "project_id": project_id,
                "steps": steps,
                "warnings": warnings,
                "config": cfg,
                **extra_meta,
            },
        }
        if status is not None:
            kwargs["status"] = status
        if error is not None:
            kwargs["error"] = error
        update_job(job_id, **kwargs)

    def _check_cancel() -> None:
        if cancel_event.is_set():
            raise AutopilotCancelled("Người dùng đã dừng Autopilot.")

    def _run_step(idx: int, fn) -> None:
        _check_cancel()
        step = steps[idx]
        step["status"] = "running"
        step["detail"] = "Đang xử lý..."
        _sync(idx, step["label"])
        t0 = time.monotonic()
        try:
            outcome = fn() or {}
            step["status"] = str(outcome.get("status") or "succeeded")
            step["detail"] = str(outcome.get("detail") or "Hoàn tất")
        except AutopilotCancelled:
            step["status"] = "failed"
            step["detail"] = "Đã hủy"
            raise
        except Exception as exc:
            step["status"] = "failed"
            step["detail"] = str(exc)[:220]
            raise
        finally:
            step["duration_ms"] = int((time.monotonic() - t0) * 1000)

    def _get_provider(role: str):
        return provider_override if provider_override is not None else resolve_provider_for_role(role)

    try:
        # 1. Autofill project metadata & style bible
        def _step_autofill():
            nonlocal project
            if not cfg.get("run_autofill") or (resume and (project.get("outline") or project.get("script"))):
                return {"status": "skipped", "detail": "Giữ nguyên cấu hình dự án hiện có"}
            niche_txt = str(cfg.get("niche") or project.get("topic") or project.get("title") or "").strip()
            seed_txt = str(cfg.get("seed_idea") or "").strip()
            req_aspect = cfg.get("aspect") if cfg.get("aspect") in ("16:9", "9:16") else None
            req_target = cfg.get("target_seconds")
            preset_hint = f"\n- Preset kênh tham khảo: {cfg.get('preset_id')}" if cfg.get("preset_id") else ""
            aspect_hint = f"\n- BẮT BUỘC giữ aspect: {req_aspect}" if req_aspect else ""
            duration_hint = (
                f"\n- BẮT BUỘC mục tiêu thời lượng video (`target_seconds`): {int(req_target)} giây"
                if req_target
                else ""
            )
            prompt = (
                "Bạn là Giám đốc Sáng tạo kênh YouTube thị trường Nhật Bản.\n"
                "Creator chỉ chọn CHỦ ĐỀ / NGÁCH bên dưới. Hãy nghĩ ra MỘT dự án video hoàn chỉnh, hấp dẫn khán giả Nhật và trả về CHỈ MỘT JSON hợp lệ khớp ProjectIdeaSchema:\n"
                '{"title": "...", "topic": "...", "channel_name": "...", "style_preset": "psychology_office", '
                '"visual_mode": "hybrid", "renderer_mode": "v2_template", "aspect": "16:9", "target_seconds": 180, '
                '"dialogue_mode": "single", "style_bible": "...", "source_notes": ""}\n\n'
                f"- Chủ đề / Ngách: {niche_txt}\n"
                + (f"- Ý tưởng gợi ý thêm: {seed_txt}\n" if seed_txt else "")
                + preset_hint
                + aspect_hint
                + duration_hint
            )
            res = _get_provider("script").generate_structured(
                stage="outline",
                prompt=prompt,
                schema_cls=ProjectIdeaSchema,
                bypass_cache=bypass_cache,
            )
            idea = dict(res["data"])
            final_aspect = req_aspect or idea.get("aspect") or project.get("aspect") or "16:9"
            final_target = int(req_target) if req_target is not None else int(idea.get("target_seconds") or 180)
            if req_aspect == "9:16" and req_target is None and final_target > 90:
                final_target = 55
            host_cid = cfg.get("host_character_id")
            cohost_cid = cfg.get("cohost_character_id")
            # Strictly keep single-character video unless user explicitly selected a cohost!
            effective_dialogue = "duo" if cohost_cid else "single"
            speakers = _build_speakers_for_mode(effective_dialogue, voice_mode, host_cid, cohost_cid)
            if cfg.get("character_render_style") in ("2d", "3d"):
                for sp in speakers:
                    sp["render_style"] = cfg["character_render_style"]
            project = update_project(
                project_id,
                {
                    "title": idea["title"],
                    "topic": idea["topic"],
                    "channel_name": idea["channel_name"],
                    "style_preset": idea["style_preset"],
                    "story_style": cfg.get("story_style") or idea.get("story_style") or project.get("story_style", "science_explainer"),
                    "visual_mode": idea["visual_mode"],
                    "renderer_mode": "v2_template",
                    "style_bible": idea["style_bible"],
                    "aspect": final_aspect,
                    "target_seconds": final_target,
                    "source_notes": idea.get("source_notes") or "",
                    "speakers": speakers,
                },
            ) or project
            return {"status": "succeeded", "detail": f"{project['title']} ({res.get('model', 'ai')})"}

        _run_step(0, _step_autofill)

        # 2. Outline
        def _step_outline():
            nonlocal project
            project = get_project(project_id) or project
            if resume and (project.get("outline") or {}).get("chapters"):
                ch_count = len(project["outline"]["chapters"])
                return {"status": "skipped", "detail": f"Đã có sẵn {ch_count} chương"}
            prompt_bundle = build_stage_prompt(project, "outline")
            res = _get_provider(stage_to_role("outline")).generate_structured(
                stage="outline",
                prompt=prompt_bundle["prompt"],
                schema_cls=OutlineSchema,
                bypass_cache=bypass_cache,
            )
            project = update_project(project_id, {"outline": res["data"]}) or project
            ch_count = len((project.get("outline") or {}).get("chapters") or [])
            return {"status": "succeeded", "detail": f"Đã tạo {ch_count} chương ({res.get('model', 'ai')})"}

        _run_step(1, _step_outline)

        # 3. Script
        def _step_script():
            nonlocal project
            project = get_project(project_id) or project
            if resume and (project.get("script") or {}).get("scenes"):
                return {"status": "skipped", "detail": f"Đã có sẵn {len(project['script']['scenes'])} cảnh"}
            chapters = (project.get("outline") or {}).get("chapters") or []
            target_sec = int(project.get("target_seconds") or 180)
            if target_sec > 300 and len(chapters) >= 2:
                lf = generate_longform_script_by_chapters(
                    project_id=project_id,
                    bypass_cache=bypass_cache,
                    provider=_get_provider("script"),
                )
                project = lf["project"] or project
                return {
                    "status": "succeeded",
                    "detail": f"Long-form {lf['total_scenes']} cảnh / {lf['chapters_generated']} chương",
                }
            prompt_bundle = build_stage_prompt(project, "script")
            res = _get_provider(stage_to_role("script")).generate_structured(
                stage="script",
                prompt=prompt_bundle["prompt"],
                schema_cls=ScriptSchema,
                bypass_cache=bypass_cache,
            )
            project = update_project(project_id, {"script": res["data"]}) or project
            sc_count = len((project.get("script") or {}).get("scenes") or [])
            return {"status": "succeeded", "detail": f"Đã viết {sc_count} cảnh ({res.get('model', 'ai')})"}

        _run_step(2, _step_script)

        # 4. Storyboard
        def _step_storyboard():
            nonlocal project
            project = get_project(project_id) or project
            if resume and (project.get("storyboard") or {}).get("scenes"):
                return {"status": "skipped", "detail": f"Đã có sẵn {len(project['storyboard']['scenes'])} phân cảnh"}
            script_scenes = list((project.get("script") or {}).get("scenes") or [])
            if not script_scenes:
                raise AutopilotError("Chưa có Kịch bản để dựng phân cảnh.", status_code=400)
            try:
                if len(script_scenes) > 14:
                    lf_sb = generate_longform_storyboard_by_chapters(
                        project_id=project_id,
                        bypass_cache=bypass_cache,
                        provider=_get_provider("storyboard"),
                    )
                    project = lf_sb["project"] or project
                    return {
                        "status": "succeeded",
                        "detail": f"Đã dựng {lf_sb['total_scenes']} phân cảnh ({lf_sb['batches']} lượt)",
                    }
                prompt_bundle = build_stage_prompt(project, "storyboard")
                res = _get_provider(stage_to_role("storyboard")).generate_structured(
                    stage="storyboard",
                    prompt=prompt_bundle["prompt"],
                    schema_cls=Demo,
                    bypass_cache=bypass_cache,
                )
                project = update_project(project_id, {"storyboard": res["data"]}) or project
                return {"status": "succeeded", "detail": f"Đã dựng {len(res['data']['scenes'])} phân cảnh"}
            except (GeminiError, LongformError, ValidationError, KeyError, TypeError) as exc:
                fallback_sb = _default_storyboard_from_script(project)
                project = update_project(project_id, {"storyboard": fallback_sb}) or project
                warnings.append(f"Storyboard AI fallback sang chuyển đổi tự động: {exc}")
                return {
                    "status": "warning",
                    "detail": f"Dùng khung Template tự động ({len(fallback_sb['scenes'])} cảnh)",
                }

        _run_step(3, _step_storyboard)

        # 5. Auto-Direct
        def _step_auto_direct():
            nonlocal project
            ad = auto_direct_storyboard(
                project_id,
                intensity="cinematic",
                visual_theme_override=cfg.get("visual_theme"),
                render_style_override=cfg.get("character_render_style"),
            )
            project = ad["project"] or project
            return {"status": "succeeded", "detail": f"Đã đạo diễn {ad['updated_scenes']} cảnh"}

        _run_step(4, _step_auto_direct)

        # 6. Visuals (Copyright-Safe Web Evidence Photos / AI Backgrounds / Hybrid)
        def _step_visuals():
            nonlocal project
            if visual_strategy == "template_only":
                return {"status": "skipped", "detail": "Dùng Template 2D/3D + Nhân vật sống 0đ"}

            allow_sa = bool(cfg.get("allow_share_alike", True))
            web_enriched = 0
            if visual_strategy in ("web_evidence_hybrid", "web_plus_ai"):
                try:
                    enrich_res = auto_enrich_project_web_media(
                        project_id,
                        allow_share_alike=allow_sa,
                        use_ai_queries=True,
                    )
                    project = enrich_res["project"] or project
                    web_enriched = int(enrich_res.get("enriched_scenes") or 0)
                except WebMediaError as exc:
                    warnings.append(f"Săn ảnh tư liệu mạng gặp lỗi nhẹ ({exc}); tiếp tục với Template.")

                if visual_strategy == "web_evidence_hybrid":
                    return {
                        "status": "succeeded",
                        "detail": f"Đã gắn {web_enriched} cảnh ảnh tư liệu thật an toàn bản quyền (Wikimedia/Openverse/Pexels)",
                    }

            project = get_project(project_id) or project
            sb = dict(project.get("storyboard") or {})
            scenes = list(sb.get("scenes") or [])
            gen_count = 0
            for idx, sc in enumerate(scenes):
                _check_cancel()
                if sc.get("background_asset_id") or sc.get("video_asset_id") or sc.get("evidence_asset_id"):
                    continue
                if sc.get("template") in {
                    "chapter_title",
                    "big_stat_counter",
                    "bullet_reveal",
                    "comparison_ng_ok",
                    "phone_chat_sim",
                    "three_bar_chart",
                    "three_brain_network",
                    "three_data_globe",
                    "three_kinetic_stage",
                    "three_floating_cards",
                }:
                    continue
                prompt_txt = sc.get("image_prompt") or sc.get("narration_ja") or ""
                if not prompt_txt:
                    continue
                try:
                    res = generate_image_asset(
                        prompt=prompt_txt,
                        style_bible=project.get("style_bible") or sb.get("style_bible") or "",
                        aspect=sb.get("aspect", project.get("aspect", "16:9")),
                        kind="background",
                        name=f"{project['title'][:24]} · {sc['scene_id']}",
                        bypass_cache=bypass_cache,
                    )
                    scenes[idx]["background_asset_id"] = res["asset"]["id"]
                    sb["scenes"] = scenes
                    project = update_project(project_id, {"storyboard": sb}) or project
                    gen_count += 1
                except GeminiError as exc:
                    warnings.append(f"Bỏ qua ảnh AI từ cảnh {sc['scene_id']} ({exc}); dùng tư liệu mạng & Template.")
                    return {
                        "status": "warning",
                        "detail": f"Tư liệu mạng: {web_enriched} cảnh · Ảnh AI: {gen_count} cảnh",
                    }
            detail_msg = (
                f"Tư liệu mạng: {web_enriched} cảnh + Ảnh AI: {gen_count} cảnh"
                if web_enriched
                else f"Đã gắn {gen_count} ảnh AI cho Storyboard"
            )
            return {"status": "succeeded", "detail": detail_msg}

        _run_step(5, _step_visuals)

        # 7. Japanese TTS & Lip-Sync
        def _step_tts():
            nonlocal project
            project = get_project(project_id) or project
            if voice_mode in ("edge_tts", "macos_say"):
                next_speakers = _apply_voice_mode_to_speakers(project, voice_mode)
                project = update_project(project_id, {"speakers": next_speakers}) or project

            sb = project.get("storyboard") or {}
            scenes = sb.get("scenes") or []
            missing_ids = [
                sc["scene_id"]
                for sc in scenes
                if not sc.get("audio_envelope") or not scene_audio_file(project_id, sc["scene_id"]).is_file()
            ]
            if resume and not missing_ids:
                return {"status": "skipped", "detail": f"Đã có sẵn âm thanh cho {len(scenes)}/{len(scenes)} cảnh"}

            try:
                tts_res = generate_project_tts(project_id, scene_ids=missing_ids if resume else None)
                project = tts_res["project"] or project
                return {
                    "status": "succeeded",
                    "detail": f"{tts_res['processed_scenes']} cảnh · {tts_res['total_duration_seconds']}s",
                }
            except TTSError as exc:
                if voice_mode != "macos_say" and Path("/usr/bin/say").is_file() and cfg.get("allow_macos_fallback", True):
                    fallback_speakers = _apply_voice_mode_to_speakers(project, "macos_say")
                    project = update_project(project_id, {"speakers": fallback_speakers}) or project
                    tts_res = generate_project_tts(project_id, scene_ids=missing_ids if resume else None)
                    project = tts_res["project"] or project
                    warnings.append(f"TTS chuyển dự phòng sang macOS Say Offline do lỗi: {exc}")
                    return {
                        "status": "warning",
                        "detail": f"macOS Offline · {tts_res['processed_scenes']} cảnh",
                    }
                raise

        _run_step(6, _step_tts)

        # 8. SEO & Thumbnail
        def _step_seo_thumb():
            nonlocal project
            project = get_project(project_id) or project
            warned = False
            if not (resume and project.get("seo")):
                try:
                    prompt_bundle = build_stage_prompt(project, "seo")
                    res = _get_provider(stage_to_role("seo")).generate_structured(
                        stage="seo",
                        prompt=prompt_bundle["prompt"],
                        schema_cls=SeoSchema,
                        bypass_cache=bypass_cache,
                    )
                    project = update_project(project_id, {"seo": res["data"]}) or project
                except Exception as exc:
                    fb = _fallback_seo(project)
                    project = update_project(project_id, {"seo": fb}) or project
                    warnings.append(f"SEO fallback tự động: {exc}")
                    warned = True

            try:
                out_png = get_exports_dir() / project_id / "thumbnail_preview.png"
                render_thumbnail_png(project, None, out_png)
            except (RenderError, OSError, Exception) as exc:
                warnings.append(f"Không render trước được thumbnail: {exc}")
                warned = True

            return {
                "status": "warning" if warned else "succeeded",
                "detail": "Đã tạo Tiêu đề SEO & Thumbnail 1280×720",
            }

        _run_step(7, _step_seo_thumb)

        # 9. Render Final MP4 & Publish Kit
        def _step_render():
            nonlocal project
            project = get_project(project_id) or project
            sb = project.get("storyboard") or {}
            scenes = sb.get("scenes") or []
            if not scenes:
                raise AutopilotError("Không có cảnh nào để render.", status_code=400)

            aspect = str(sb.get("aspect") or project.get("aspect") or "16:9")
            child = create_job(
                project_id,
                kind="render_shorts" if aspect == "9:16" else "render_video",
                total_steps=len(scenes) + 2,
                message="Autopilot đang render MP4...",
            )
            _CHILD_RENDER_JOBS[job_id] = child["id"]
            _execute_render_job(
                child["id"],
                {
                    "aspect": aspect,
                    "renderer_mode": sb.get("renderer_mode") or project.get("renderer_mode") or "v2_template",
                    "quality": quality,
                },
            )
            _CHILD_RENDER_JOBS.pop(job_id, None)

            done = get_job(child["id"])
            if not done:
                raise AutopilotError("Mất trạng thái job render.", status_code=500)
            if done["status"] == "cancelled":
                raise AutopilotCancelled("Người dùng đã dừng render.")
            if done["status"] != "succeeded":
                raise AutopilotError(done.get("error") or done.get("message") or "Render thất bại.", status_code=500)

            child_res = done.get("result") or {}
            extra_meta["export_job_id"] = child["id"]
            extra_meta["export_dir"] = child_res.get("export_dir")
            extra_meta["files"] = child_res.get("files") or []
            extra_meta["probe"] = child_res.get("probe")

            if include_shorts and aspect == "16:9" and len(scenes) >= 2:
                try:
                    _check_cancel()
                    shorts_ids = [s["scene_id"] for s in scenes[: min(4, len(scenes))]]
                    sh_job = create_job(
                        project_id,
                        kind="render_shorts",
                        total_steps=len(shorts_ids) + 2,
                        message="Autopilot đang cắt kèm Shorts 9:16...",
                    )
                    _CHILD_RENDER_JOBS[job_id] = sh_job["id"]
                    _execute_render_job(
                        sh_job["id"],
                        {
                            "aspect": "9:16",
                            "renderer_mode": sb.get("renderer_mode") or "v2_template",
                            "quality": quality,
                            "scene_ids": shorts_ids,
                        },
                    )
                    _CHILD_RENDER_JOBS.pop(job_id, None)
                    sh_done = get_job(sh_job["id"])
                    if sh_done and sh_done["status"] == "succeeded":
                        extra_meta["shorts_export_job_id"] = sh_job["id"]
                    elif sh_done:
                        warnings.append(f"Shorts 9:16 không thành công ({sh_done.get('error')}), video 16:9 chính vẫn hoàn tất.")
                except AutopilotCancelled:
                    raise
                except Exception as exc:
                    warnings.append(f"Cắt Shorts 9:16 gặp lỗi nhỏ: {exc}")

            vid_probe = (extra_meta.get("probe") or {}).get("video") or {}
            dur_txt = f"{vid_probe.get('duration_sec', 0):.1f}s" if vid_probe else "xong"
            return {
                "status": "succeeded",
                "detail": f"video.mp4 ({vid_probe.get('width', '')}×{vid_probe.get('height', '')} · {dur_txt})",
            }

        _run_step(8, _step_render)
        _sync(
            len(AUTOPILOT_STEPS),
            "Hoàn tất Autopilot A → Z! Video & Publish Kit đã sẵn sàng.",
            status="succeeded",
        )
    except AutopilotCancelled as exc:
        _sync(
            sum(1 for s in steps if s["status"] in ("succeeded", "skipped", "warning")),
            str(exc),
            status="cancelled",
            error=str(exc),
        )
    except Exception as exc:
        _sync(
            sum(1 for s in steps if s["status"] in ("succeeded", "skipped", "warning")),
            f"Autopilot tạm dừng ở bước lỗi: {exc}",
            status="failed",
            error=str(exc),
        )
    finally:
        _AUTOPILOT_CANCEL_FLAGS.pop(job_id, None)
        _CHILD_RENDER_JOBS.pop(job_id, None)
