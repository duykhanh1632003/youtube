from __future__ import annotations

import json
from typing import Any, Literal

from backend.db import get_project, update_project
from backend.pipeline_schemas import ScriptSchema
from backend.prompts import _asset_catalog_summary
from backend.providers.ai_router import resolve_provider_for_role
from backend.providers.gemini import GeminiError
from backend.scene_schema import Demo

TRANSITION_PALETTE = [
    "smoothleft",
    "fade",
    "zoomin",
    "smoothright",
    "dissolve",
    "wipeleft",
    "circleopen",
    "radial",
    "smoothup",
    "wiperight",
]
ENTRANCE_PALETTE = ["slide_left", "pop_bounce", "fade_rise", "walk_in", "zoom_in", "slide_right"]
LIVING_MOTIONS = ["point_board", "nod", "think_pose", "jump_cheer", "wave", "talk"]
MIDSCENE_EVENT_MOTIONS = ["nod", "point_board", "think_pose", "jump_cheer", "wave"]
TEMPLATE_ROTATION = [
    "illustrated_story",
    "bullet_reveal",
    "three_brain_network",
    "comparison_ng_ok",
    "big_stat_counter",
    "manga_panels",
    "three_floating_cards",
    "quote_study",
    "three_bar_chart",
]
KEEP_SPECIAL_TEMPLATES = {
    "hook_impact",
    "chapter_title",
    "broll_cinematic",
    "custom_code_scene",
    "three_glb_showcase",
    "three_kinetic_stage",
    "three_data_globe",
    "dialogue_duo",
}


class LongformError(RuntimeError):
    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.status_code = status_code


def _extract_speaker_ids(project: dict[str, Any]) -> list[str]:
    return [sp.get("id", "main") for sp in (project.get("speakers") or [])]


def generate_longform_script_by_chapters(
    *,
    project_id: str,
    extra_instruction: str = "",
    bypass_cache: bool = False,
    provider: Any | None = None,
) -> dict[str, Any]:
    project = get_project(project_id)
    if not project:
        raise LongformError("Không tìm thấy dự án.", status_code=404)
    outline = project.get("outline") or {}
    chapters = outline.get("chapters") or []
    if not chapters:
        raise LongformError(
            "Cần có Dàn ý (Outline) gồm danh sách các chương trước khi viết kịch bản dài theo chương.",
            status_code=400,
        )

    target_seconds = max(60, min(3600, int(project.get("target_seconds") or 600)))
    total_target_scenes = max(len(chapters) * 3, min(480, round(target_seconds / 8.0)))
    sum_est = sum(max(15, int(c.get("estimated_seconds") or 60)) for c in chapters)

    speakers = _extract_speaker_ids(project)
    dialogue_rule = (
        f"Vì có {len(speakers)} nhân vật ({', '.join(speakers)}), mỗi cảnh tạo `dialogue` 1-3 câu tự nhiên và ghép vào `narration_ja`."
        if len(speakers) >= 2
        else "Để `dialogue` rỗng `[]` và dùng `narration_ja` cho giọng chính."
    )

    active_provider = provider or resolve_provider_for_role("script")
    all_scenes: list[dict[str, Any]] = []
    prev_tail_summary = str(outline.get("hook_ja") or "")
    last_model = ""
    total_in = 0
    total_out = 0

    for c_idx, ch in enumerate(chapters):
        ch_est = max(15, int(ch.get("estimated_seconds") or 60))
        ch_scenes_target = max(3, min(30, round((ch_est / max(1, sum_est)) * total_target_scenes)))
        remaining_cap = 500 - len(all_scenes)
        if remaining_cap <= 0:
            break
        ch_scenes_target = min(ch_scenes_target, remaining_cap)

        ch_prompt = (
            "Bạn là biên kịch bản địa YouTube tiếng Nhật (ja-JP) chuyên viết video dài giữ chân cao.\n"
            f"Hãy viết kịch bản CHI TIẾT chỉ cho CHƯƠNG {c_idx + 1}/{len(chapters)} dưới đây gồm ĐÚNG khoảng {ch_scenes_target} phân cảnh (7-10 giây/cảnh).\n"
            "Yêu cầu tiếng Nhật: văn phong です・ます thống nhất, tự nhiên như người Nhật nói chuyện, ví dụ cụ thể, không lặp lại ý chương trước.\n"
            f"{dialogue_rule}\n"
            + (f"Ghi chú thêm: {extra_instruction.strip()}\n" if extra_instruction.strip() else "")
            + f"\n--- DỰ ÁN ---\nTiêu đề: {project.get('title')}\nChủ đề: {project.get('topic')}\n"
            f"--- CHƯƠNG HIỆN TẠI ({ch.get('chapter_id', f'ch{c_idx+1}')}) ---\n"
            f"Tiêu đề Nhật: {ch.get('title_ja')}\nTóm tắt: {ch.get('summary_ja')} | {ch.get('summary_vi')}\n"
            f"Mạch dẫn từ đoạn trước: {prev_tail_summary[:400]}\n\n"
            'Trả về CHỈ MỘT JSON hợp lệ: {"scenes": [{"scene_id": "s001", "title_ja": "...", "narration_ja": "...", "narration_vi": "...", "dialogue": [], "visual_note": "..."}]}'
        )
        try:
            res = active_provider.generate_structured(
                stage="script",
                prompt=ch_prompt,
                schema_cls=ScriptSchema,
                bypass_cache=bypass_cache,
            )
        except GeminiError as exc:
            raise LongformError(str(exc), status_code=exc.status_code) from exc

        last_model = str(res.get("model") or "")
        total_in += int(res.get("input_tokens") or 0)
        total_out += int(res.get("output_tokens") or 0)

        ch_items = list((res.get("data") or {}).get("scenes") or [])
        for sc in ch_items:
            if len(all_scenes) >= 500:
                break
            item = dict(sc)
            seq = len(all_scenes) + 1
            item["scene_id"] = f"s{seq:03d}"
            if not item.get("title_ja"):
                item["title_ja"] = str(ch.get("title_ja") or f"Ch.{c_idx + 1}")
            all_scenes.append(item)

        if ch_items:
            prev_tail_summary = " / ".join(str(x.get("narration_ja") or "")[:90] for x in ch_items[-2:])

        # Incremental checkpoint save after every chapter
        update_project(project_id, {"script": {"scenes": all_scenes}})

    updated = get_project(project_id)
    return {
        "project": updated,
        "chapters_generated": len(chapters),
        "total_scenes": len(all_scenes),
        "meta": {
            "cached": False,
            "model": last_model,
            "input_tokens": total_in,
            "output_tokens": total_out,
        },
    }


def _ensure_scene_template_defaults(scene: dict[str, Any]) -> dict[str, Any]:
    tpl = scene.get("template") or "illustrated_story"
    td = dict(scene.get("template_data") or {})
    if not td.get("headline"):
        td["headline"] = scene.get("title_ja") or str(scene.get("narration_ja") or "")[:28]
    if tpl == "bullet_reveal" and not td.get("bullets"):
        td["bullets"] = [str(scene.get("narration_ja") or "")[:36]]
    if tpl == "comparison_ng_ok":
        td.setdefault("ng_title", "NG ❌")
        td.setdefault("ng_items", ["思い込みのまま行動"])
        td.setdefault("ok_title", "OK ⭕")
        td.setdefault("ok_items", [str(scene.get("title_ja") or "正しいアプローチ")[:24]])
    if tpl == "big_stat_counter":
        td.setdefault("stat_value", 78)
        td.setdefault("stat_unit", "%")
        td.setdefault("stat_label", str(scene.get("title_ja") or "注目データ")[:24])
    if tpl == "three_bar_chart" and not scene.get("chart_data"):
        scene["chart_data"] = {
            "title": str(scene.get("title_ja") or "データ比較")[:30],
            "bars": [
                {"label": "従来", "value": 35, "highlight": False},
                {"label": "改善後", "value": 82, "highlight": True},
            ],
        }
    scene["template_data"] = td
    return scene


def generate_longform_storyboard_by_chapters(
    *,
    project_id: str,
    extra_instruction: str = "",
    bypass_cache: bool = False,
    provider: Any | None = None,
) -> dict[str, Any]:
    project = get_project(project_id)
    if not project:
        raise LongformError("Không tìm thấy dự án.", status_code=404)
    script = project.get("script") or {}
    script_scenes = script.get("scenes") or []
    if not script_scenes:
        raise LongformError("Dự án chưa có Kịch bản (Script). Hãy tạo kịch bản trước.", status_code=400)

    catalog = _asset_catalog_summary()
    active_provider = provider or resolve_provider_for_role("storyboard")
    batch_size = 12
    merged_scenes: list[dict[str, Any]] = []
    last_model = ""
    total_in = 0
    total_out = 0

    for start in range(0, len(script_scenes), batch_size):
        batch = script_scenes[start:start + batch_size]
        prompt = (
            "Bạn là đạo diễn Motion Graphics YouTube Nhật (Template Engine v2 + Living Characters).\n"
            f"Hãy dựng Storyboard JSON cho ĐÚNG {len(batch)} cảnh dưới đây (giữ nguyên `scene_id` và `narration_ja`).\n"
            "Luân phiên đổi đa dạng `template` (kết hợp cả cảnh 2D và 3D `three_*`), `transition` (`smoothleft`/`smoothright`/`fade`/`dissolve`/`zoomin`/`wipeleft`/`circleopen`), "
            "`camera_shot` (`kenburns_drift`/`spotlight_speaker`/`impact_punch`/`medium`), nhân vật có `enter_motion` + `motion` (`bow_jp`/`point_board`/`nod`/`think_pose`/`jump_cheer`) + `aura`.\n"
            + (f"Ghi chú thêm: {extra_instruction.strip()}\n" if extra_instruction.strip() else "")
            + f"Tài nguyên sẵn có:\n{json.dumps(catalog, ensure_ascii=False)}\n"
            f"Danh sách cảnh batch này:\n{json.dumps(batch, ensure_ascii=False)}\n\n"
            'Trả về CHỈ MỘT JSON Demo hợp lệ gồm trường `fps: 30`, `renderer_mode: "v2_template"`, và `scenes: [...]` khớp đúng số lượng batch.'
        )
        try:
            res = active_provider.generate_structured(
                stage="storyboard",
                prompt=prompt,
                schema_cls=Demo,
                bypass_cache=bypass_cache,
            )
        except GeminiError as exc:
            raise LongformError(str(exc), status_code=exc.status_code) from exc

        last_model = str(res.get("model") or "")
        total_in += int(res.get("input_tokens") or 0)
        total_out += int(res.get("output_tokens") or 0)

        gen_by_id = {
            sc["scene_id"]: sc
            for sc in ((res.get("data") or {}).get("scenes") or [])
            if sc.get("scene_id")
        }
        for orig in batch:
            sid = orig["scene_id"]
            sc = dict(gen_by_id.get(sid) or {})
            if not sc:
                sc = {
                    "scene_id": sid,
                    "duration_frames": max(90, min(300, round(max(3.0, len(orig["narration_ja"]) / 5.5) * 30))),
                    "narration_ja": orig["narration_ja"],
                    "template": "illustrated_story",
                }
            sc["scene_id"] = sid
            sc["narration_ja"] = orig["narration_ja"]
            if orig.get("title_ja") and not sc.get("title_ja"):
                sc["title_ja"] = orig["title_ja"]
            if orig.get("narration_vi"):
                sc["narration_vi"] = orig["narration_vi"]
            if orig.get("narration_reading_ja"):
                sc["narration_reading_ja"] = orig["narration_reading_ja"]
            if orig.get("dialogue"):
                sc["dialogue"] = orig["dialogue"]
            merged_scenes.append(_ensure_scene_template_defaults(sc))

        sb_payload = {
            "schema_version": 1,
            "fps": 30,
            "aspect": project.get("aspect", "16:9"),
            "renderer_mode": "v2_template",
            "palette": project.get("palette"),
            "channel_name": project.get("channel_name"),
            "bgm_asset_id": project.get("bgm_asset_id"),
            "bgm_volume": project.get("bgm_volume", 0.14),
            "burn_subtitles": project.get("burn_subtitles", True),
            "style_bible": project.get("style_bible", ""),
            "scenes": merged_scenes,
        }
        update_project(project_id, {"storyboard": Demo.model_validate(sb_payload).model_dump()})

    directed = auto_direct_storyboard(project_id, intensity="cinematic")
    return {
        "project": directed["project"],
        "batches": (len(script_scenes) + batch_size - 1) // batch_size,
        "total_scenes": len(merged_scenes),
        "meta": {
            "cached": False,
            "model": last_model,
            "input_tokens": total_in,
            "output_tokens": total_out,
        },
    }


def auto_direct_storyboard(
    project_id: str,
    intensity: Literal["balanced", "cinematic"] = "cinematic",
) -> dict[str, Any]:
    project = get_project(project_id)
    if not project:
        raise LongformError("Không tìm thấy dự án.", status_code=404)
    storyboard = project.get("storyboard")
    if not storyboard or not storyboard.get("scenes"):
        raise LongformError("Dự án chưa có Storyboard để Auto-Direct.", status_code=400)

    sb = Demo.model_validate(storyboard).model_dump()
    scenes = sb["scenes"]
    prev_tpl = ""
    prev_tr = ""
    aura_pool = ["none", "bulb", "none", "sparkle", "none", "question", "none", "sweat"]

    for idx, sc in enumerate(scenes):
        tpl = sc.get("template") or "illustrated_story"
        if idx == 0 and tpl == "legacy_canvas":
            tpl = "hook_impact"
        elif tpl not in KEEP_SPECIAL_TEMPLATES:
            if tpl == prev_tpl or tpl == "legacy_canvas":
                candidate = TEMPLATE_ROTATION[idx % len(TEMPLATE_ROTATION)]
                if candidate == prev_tpl:
                    candidate = TEMPLATE_ROTATION[(idx + 1) % len(TEMPLATE_ROTATION)]
                tpl = candidate
        sc["template"] = tpl
        prev_tpl = tpl
        _ensure_scene_template_defaults(sc)

        # Cinema Transitions (varied, zero cut monotony)
        if idx == 0:
            sc["transition"] = "cut"
        elif tpl == "chapter_title":
            sc["transition"] = "fadeblack"
            sc["transition_ms"] = 500 if intensity == "cinematic" else 350
        else:
            tr = TRANSITION_PALETTE[idx % len(TRANSITION_PALETTE)]
            if tr == prev_tr:
                tr = TRANSITION_PALETTE[(idx + 2) % len(TRANSITION_PALETTE)]
            sc["transition"] = tr
            sc["transition_ms"] = 420 if intensity == "cinematic" else 320
            prev_tr = tr

        # Camera Shot Choreography
        chars = sc.get("characters") or []
        if sc.get("camera_shot", "auto") == "auto":
            if tpl in {"hook_impact", "big_stat_counter"}:
                sc["camera_shot"] = "impact_punch"
            elif len(chars) >= 2:
                sc["camera_shot"] = "spotlight_speaker"
            else:
                shots = ["kenburns_drift", "medium", "wide", "closeup_left"]
                sc["camera_shot"] = shots[idx % len(shots)]

        # Living Characters: entrance, motion, aura, mid-scene gesture events
        events = list(sc.get("events") or [])
        dur_frames = int(sc.get("duration_frames") or 150)
        for c_idx, ch in enumerate(chars):
            if (ch.get("enter_motion") or "none") == "none":
                ch["enter_motion"] = ENTRANCE_PALETTE[(idx + c_idx) % len(ENTRANCE_PALETTE)]
            if idx == 0 or idx == len(scenes) - 1:
                ch["motion"] = "bow_jp"
            elif (ch.get("motion") or "idle") in {"idle", "talk"}:
                ch["motion"] = LIVING_MOTIONS[(idx + c_idx) % len(LIVING_MOTIONS)]
            if (ch.get("aura") or "none") == "none":
                if tpl == "comparison_ng_ok":
                    ch["aura"] = "sweat" if c_idx == 0 else "sparkle"
                elif tpl == "bullet_reveal":
                    ch["aura"] = "bulb"
                else:
                    ch["aura"] = aura_pool[(idx + c_idx) % len(aura_pool)]

            if dur_frames >= 150 and c_idx == 0 and not any(e.get("target") == ch.get("id") and e.get("action") != "blink" for e in events):
                mid_action = MIDSCENE_EVENT_MOTIONS[(idx + 2) % len(MIDSCENE_EVENT_MOTIONS)]
                if mid_action != ch.get("motion"):
                    events.append({"target": ch["id"], "action": mid_action, "at_ratio": 0.52})
        sc["events"] = events
        sc["kinetic_telop"] = True

    validated = Demo.model_validate(sb).model_dump()
    updated = update_project(project_id, {"storyboard": validated})
    return {"project": updated, "updated_scenes": len(validated["scenes"])}
