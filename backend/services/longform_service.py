from __future__ import annotations

from collections import Counter
import hashlib
import json
from typing import Any, Literal

from backend.db import get_custom_character, get_project, list_projects, update_project
from backend.pipeline_schemas import ScriptSchema
from backend.prompts import _asset_catalog_summary
from backend.providers.ai_router import resolve_provider_for_role
from backend.providers.gemini import GeminiError
from backend.scene_schema import Demo

TRANSITION_PALETTE = [
    "hblur",
    "coverleft",
    "smoothleft",
    "revealright",
    "zoomin",
    "vertopen",
    "dissolve",
    "horzopen",
    "circleopen",
    "coverright",
    "radial",
    "revealleft",
    "smoothup",
    "fade",
]
STINGER_PALETTE = [
    "diagonal_shutter",
    "none",
    "split_panels",
    "radar_iris",
    "none",
    "zoom_portal",
    "neon_scanline",
    "page_turn_glide",
    "tape_flash",
]
ENTRANCE_PALETTE = ["slide_left", "pop_bounce", "fade_rise", "walk_in", "zoom_in", "slide_right"]
LIVING_MOTIONS = ["point_board", "nod", "think_pose", "jump_cheer", "wave", "talk"]
MIDSCENE_EVENT_MOTIONS = ["nod", "point_board", "think_pose", "jump_cheer", "wave"]
TEMPLATE_ROTATION = [
    "documentary_evidence_card",
    "widescreen_map_journey",
    "case_story_spotlight",
    "panoramic_data_dashboard",
    "mechanism_flow",
    "split_versus_arena",
    "visual_example_split",
    "quote_cinematic_portrait",
    "experiment_versus",
    "step_roadmap_horizontal",
    "multi_example_grid",
    "timeline_journey",
    "study_paper_cutout",
    "bullet_reveal",
    "three_brain_network",
    "photo_story_fullbleed",
    "phone_chat_sim",
    "scale_meter_gauge",
    "comparison_ng_ok",
    "anatomy_hotspot",
    "big_stat_counter",
    "manga_panels",
    "quote_study",
    "three_bar_chart",
    "illustrated_story",
]
ENV_ROTATION = [
    "office",
    "cafe_rain",
    "brain_cosmos",
    "science_lab",
    "history_archive",
    "train",
    "bedroom_night",
    "library_study",
    "hospital_clinic",
    "home_living",
    "city_crosswalk",
    "university_lecture",
    "space_cosmos",
    "micro_biology",
    "finance_grid",
    "tech_datacenter",
    "kitchen_morning",
    "park_sunset",
    "debate_stage",
    "konbini_night",
    "gym_health",
    "meeting",
    "izakaya",
    "whiteboard",
]
INTENT_TO_TEMPLATE = {
    "hook": "hook_impact",
    "everyday_case": "case_story_spotlight",
    "mechanism": "mechanism_flow",
    "experiment": "experiment_versus",
    "mistake_vs_fix": "comparison_ng_ok",
    "timeline": "timeline_journey",
    "chat_example": "phone_chat_sim",
    "summary_action": "bullet_reveal",
}
INTENT_ALT_TEMPLATES: dict[str, list[str]] = {
    "hook": ["hook_impact", "photo_story_fullbleed", "documentary_evidence_card", "cinematic_chapter_bumper"],
    "everyday_case": ["case_story_spotlight", "visual_example_split", "widescreen_map_journey", "multi_example_grid", "photo_story_fullbleed"],
    "mechanism": ["mechanism_flow", "panoramic_data_dashboard", "anatomy_hotspot", "three_brain_network", "scale_meter_gauge"],
    "experiment": ["experiment_versus", "split_versus_arena", "panoramic_data_dashboard", "study_paper_cutout", "documentary_evidence_card", "three_bar_chart"],
    "mistake_vs_fix": ["comparison_ng_ok", "split_versus_arena", "visual_example_split", "multi_example_grid"],
    "timeline": ["timeline_journey", "widescreen_map_journey", "step_roadmap_horizontal", "photo_story_fullbleed", "scale_meter_gauge"],
    "chat_example": ["phone_chat_sim", "case_story_spotlight", "quote_cinematic_portrait", "manga_panels"],
    "summary_action": ["bullet_reveal", "step_roadmap_horizontal", "quote_cinematic_portrait", "documentary_evidence_card", "quote_study"],
}
KEEP_SPECIAL_TEMPLATES = {
    "chapter_title",
    "cinematic_chapter_bumper",
    "broll_cinematic",
    "custom_code_scene",
    "three_glb_showcase",
}

ALL_VISUAL_THEMES: list[str] = [
    "vintage_16mm_film",
    "retro_press_archive",
    "vhs_90s_analog",
    "ghibli_watercolor_storybook",
    "noir_detective_cinema",
    "ukiyoe_washi_japan",
    "blueprint_engineering",
    "chalkboard_classroom",
    "vox_editorial_paper",
    "kurzgesagt_cosmic",
    "nhk_documentary_slate",
    "tokyo_pop_variety",
    "cyber_matrix_neon",
    "warm_cafe_sketchbook",
    "medical_clean_mint",
    "historical_parchment",
    "wallstreet_emerald",
    "minimal_nordic_glass",
]

THEME_PALETTES: dict[str, dict[str, str]] = {
    "vintage_16mm_film": {"background": "#211811", "ink": "#F5E9D0", "accent": "#E59A28", "muted": "#A8947B"},
    "retro_press_archive": {"background": "#EFE6D2", "ink": "#181512", "accent": "#B91C1C", "muted": "#6B5E4F"},
    "vhs_90s_analog": {"background": "#0E0B21", "ink": "#F8FAFC", "accent": "#FBBF24", "muted": "#94A3B8"},
    "ghibli_watercolor_storybook": {"background": "#F4F7EC", "ink": "#1E2A22", "accent": "#EA580C", "muted": "#6C7D70"},
    "noir_detective_cinema": {"background": "#09090D", "ink": "#F4F4F6", "accent": "#E11D48", "muted": "#71717A"},
    "ukiyoe_washi_japan": {"background": "#F6EFE0", "ink": "#172030", "accent": "#DC2626", "muted": "#6E6558"},
    "blueprint_engineering": {"background": "#08203E", "ink": "#F0F9FF", "accent": "#38BDF8", "muted": "#7DD3FC"},
    "chalkboard_classroom": {"background": "#142820", "ink": "#F8FAFC", "accent": "#FDE047", "muted": "#A7F3D0"},
    "vox_editorial_paper": {"background": "#F7F4EB", "ink": "#141923", "accent": "#FACC15", "muted": "#64748B"},
    "kurzgesagt_cosmic": {"background": "#0B0726", "ink": "#F8FAFC", "accent": "#22D3EE", "muted": "#94A3B8"},
    "nhk_documentary_slate": {"background": "#0E1726", "ink": "#F1F5F9", "accent": "#F59E0B", "muted": "#94A3B8"},
    "tokyo_pop_variety": {"background": "#FFFDF9", "ink": "#111827", "accent": "#EC4899", "muted": "#6B7280"},
    "cyber_matrix_neon": {"background": "#050A0E", "ink": "#ECFDF5", "accent": "#10B981", "muted": "#64748B"},
    "warm_cafe_sketchbook": {"background": "#FDF8F2", "ink": "#291D18", "accent": "#EA580C", "muted": "#8C7A6B"},
    "medical_clean_mint": {"background": "#F0FDFA", "ink": "#0F172A", "accent": "#14B8A6", "muted": "#64748B"},
    "historical_parchment": {"background": "#FBF5E8", "ink": "#231811", "accent": "#DC2626", "muted": "#78685A"},
    "wallstreet_emerald": {"background": "#071C15", "ink": "#F8FAFC", "accent": "#EAB308", "muted": "#94A3B8"},
    "minimal_nordic_glass": {"background": "#0F172A", "ink": "#F8FAFC", "accent": "#818CF8", "muted": "#94A3B8"},
}

THEME_TELOP_DEFAULTS: dict[str, str] = {
    "vintage_16mm_film": "cinema_clean",
    "retro_press_archive": "editorial_bar",
    "vhs_90s_analog": "tv_jp",
    "ghibli_watercolor_storybook": "cinema_clean",
    "noir_detective_cinema": "cinema_clean",
    "ukiyoe_washi_japan": "editorial_bar",
    "blueprint_engineering": "glass_pill",
    "chalkboard_classroom": "cinema_clean",
    "vox_editorial_paper": "editorial_bar",
    "kurzgesagt_cosmic": "glass_pill",
    "nhk_documentary_slate": "cinema_clean",
    "tokyo_pop_variety": "tv_jp",
    "cyber_matrix_neon": "glass_pill",
    "warm_cafe_sketchbook": "editorial_bar",
    "medical_clean_mint": "cinema_clean",
    "historical_parchment": "editorial_bar",
    "wallstreet_emerald": "cinema_clean",
    "minimal_nordic_glass": "glass_pill",
}

STYLE_PREFERRED_THEMES: dict[str, list[str]] = {
    "science_explainer": [
        "blueprint_engineering",
        "kurzgesagt_cosmic",
        "vintage_16mm_film",
        "chalkboard_classroom",
        "medical_clean_mint",
        "retro_press_archive",
        "vox_editorial_paper",
        "nhk_documentary_slate",
    ],
    "life_psychology": [
        "ghibli_watercolor_storybook",
        "vintage_16mm_film",
        "warm_cafe_sketchbook",
        "noir_detective_cinema",
        "vhs_90s_analog",
        "ukiyoe_washi_japan",
        "tokyo_pop_variety",
    ],
    "book_framework": [
        "retro_press_archive",
        "chalkboard_classroom",
        "ukiyoe_washi_japan",
        "vox_editorial_paper",
        "vintage_16mm_film",
        "minimal_nordic_glass",
    ],
    "career_finance": [
        "wallstreet_emerald",
        "retro_press_archive",
        "blueprint_engineering",
        "noir_detective_cinema",
        "vox_editorial_paper",
        "nhk_documentary_slate",
    ],
    "balanced": ALL_VISUAL_THEMES,
}

OPENING_HOOK_VARIATIONS: list[str] = [
    "hook_impact",
    "photo_story_fullbleed",
    "panoramic_data_dashboard",
    "quote_cinematic_portrait",
    "split_versus_arena",
]


def _collect_cross_project_memory(current_project_id: str, limit: int = 5) -> dict[str, Any]:
    others = [
        p for p in list_projects()
        if p.get("id") != current_project_id and (p.get("storyboard") or {}).get("scenes")
    ][:limit]
    recent_themes: list[str] = []
    recent_openers: list[str] = []
    pair_counts: Counter[tuple[str, str]] = Counter()
    tpl_counts: Counter[str] = Counter()
    bg_counts: Counter[str] = Counter()

    for p in others:
        sb_other = p.get("storyboard") or {}
        th = sb_other.get("visual_theme")
        if th and th != "auto":
            recent_themes.append(str(th))
        scs = sb_other.get("scenes") or []
        if scs:
            op = scs[0].get("template")
            if op:
                recent_openers.append(str(op))
        for s in scs:
            t = str(s.get("template") or "")
            b = str(s.get("background_id") or "")
            if t:
                tpl_counts[t] += 1
            if b:
                bg_counts[b] += 1
            if t and b:
                pair_counts[(t, b)] += 1

    return {
        "prior_count": len(others),
        "recent_themes": recent_themes,
        "recent_openers": recent_openers,
        "pair_counts": pair_counts,
        "tpl_counts": tpl_counts,
        "bg_counts": bg_counts,
    }


def _pick_distinct_visual_theme(project: dict[str, Any], memory: dict[str, Any], proj_hash: int) -> str:
    txt = f"{project.get('title', '')} {project.get('topic', '')}".lower()
    story_style = str(project.get("story_style") or "science_explainer")
    if any(k in txt for k in ("lịch sử", "cổ đại", "nhật bản xưa", "edo", "歴史", "江戸", "邪馬台国", "samurai")):
        pool = ["ukiyoe_washi_japan", "vintage_16mm_film", "historical_parchment", "retro_press_archive", "noir_detective_cinema"]
    elif any(k in txt for k in ("bí ẩn", "điều tra", "tội phạm", "sự thật", "đen tối", "mystery", "謎")):
        pool = ["noir_detective_cinema", "vintage_16mm_film", "retro_press_archive", "vhs_90s_analog", "nhk_documentary_slate"]
    elif any(k in txt for k in ("vintage", "hoài niệm", "thập niên", "retro", "xưa", "昭和", "90年代")):
        pool = ["vintage_16mm_film", "vhs_90s_analog", "retro_press_archive", "ukiyoe_washi_japan", "ghibli_watercolor_storybook"]
    elif any(k in txt for k in ("ai", "công nghệ", "tech", "robot", "cyber", "tương lai", "kỹ thuật", "cơ khí")):
        pool = ["blueprint_engineering", "cyber_matrix_neon", "vhs_90s_analog", "kurzgesagt_cosmic", "minimal_nordic_glass"]
    elif any(k in txt for k in ("tài chính", "tiền", "đầu tư", "lương", "kinh tế", "投資", "お金")):
        pool = ["wallstreet_emerald", "retro_press_archive", "vox_editorial_paper", "noir_detective_cinema", "nhk_documentary_slate"]
    elif any(k in txt for k in ("y học", "sức khỏe", "giấc ngủ", "bệnh", "睡眠", "健康")):
        pool = ["medical_clean_mint", "ghibli_watercolor_storybook", "chalkboard_classroom", "warm_cafe_sketchbook"]
    else:
        pool = list(STYLE_PREFERRED_THEMES.get(story_style, ALL_VISUAL_THEMES))

    full_candidates = pool + [t for t in ALL_VISUAL_THEMES if t not in pool]
    blocked_recent = set(memory["recent_themes"][:4])
    fresh = [t for t in full_candidates if t not in blocked_recent]
    candidates = fresh or full_candidates
    return candidates[(proj_hash + memory["prior_count"]) % len(candidates)]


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
            "Bạn là biên kịch bản địa YouTube tiếng Nhật (ja-JP) chuyên viết video dài Khoa học & Tâm lý đời sống giữ chân cao.\n"
            f"Hãy viết kịch bản CHI TIẾT chỉ cho CHƯƠNG {c_idx + 1}/{len(chapters)} dưới đây gồm ĐÚNG khoảng {ch_scenes_target} phân cảnh (7-10 giây/cảnh).\n"
            "BẮT BUỘC ÁP DỤNG CHIỀU SÂU KỂ CHUYỆN:\n"
            "- Mỗi chương phải có ít nhất 1 ví dụ thực tế có thật (sự kiện lịch sử, công trình, thí nghiệm có tên nhà khoa học/năm, hoặc địa điểm cụ thể) kèm `media_query_en` (từ khóa tiếng Anh cụ thể để tìm ảnh tư liệu thật trên Wikimedia/Pexels, vd `\"Sydney Opera House\"`, `\"Daniel Kahneman\"`, `\"Tokyo commuter train\"`) + `evidence_caption_ja` (chú thích tư liệu ngắn <= 34 ký tự).\n"
            "- Xen kẽ thêm tình huống đời thường gần gũi (`scene_intent: everyday_case` hoặc `chat_example`), giải thích cơ chế khoa học kèm ẩn dụ (`mechanism`), và dẫn chứng/so sánh sai-đúng (`experiment` hoặc `mistake_vs_fix`).\n"
            "- Tiếng Nhật văn phong です・ます thống nhất, tự nhiên như người Nhật nói chuyện, không lặp lại ý chương trước.\n"
            f"{dialogue_rule}\n"
            + (f"Ghi chú thêm: {extra_instruction.strip()}\n" if extra_instruction.strip() else "")
            + f"\n--- DỰ ÁN ({project.get('story_style', 'science_explainer')}) ---\nTiêu đề: {project.get('title')}\nChủ đề: {project.get('topic')}\n"
            f"--- CHƯƠNG HIỆN TẠI ({ch.get('chapter_id', f'ch{c_idx+1}')}) ---\n"
            f"Tiêu đề Nhật: {ch.get('title_ja')}\nTóm tắt: {ch.get('summary_ja')} | {ch.get('summary_vi')}\n"
            f"Mạch dẫn từ đoạn trước: {prev_tail_summary[:400]}\n\n"
            'Trả về CHỈ MỘT JSON hợp lệ: {"scenes": [{"scene_id": "s001", "scene_intent": "everyday_case", "title_ja": "...", "narration_ja": "...", "narration_vi": "...", "media_query_en": "Tokyo office deadline clock", "secondary_media_queries_en": [], "evidence_caption_ja": "締め切り直前のオフィス風景", "dialogue": [], "visual_note": "..."}]}'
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
    title = str(scene.get("title_ja") or "").strip()
    narr = str(scene.get("narration_ja") or "").strip()
    if not td.get("headline"):
        td["headline"] = title or narr[:28]
    if tpl == "bullet_reveal" and not td.get("bullets"):
        td["bullets"] = [narr[:36] or "重要ポイント"]
    if tpl == "comparison_ng_ok":
        td.setdefault("ng_title", "NG ❌")
        td.setdefault("ng_items", ["思い込みのまま行動"])
        td.setdefault("ok_title", "OK ⭕")
        td.setdefault("ok_items", [title[:24] or "正しいアプローチ"])
    if tpl == "big_stat_counter":
        td.setdefault("stat_value", 78)
        td.setdefault("stat_unit", "%")
        td.setdefault("stat_label", title[:24] or "注目データ")
    if tpl == "case_story_spotlight":
        td.setdefault("persona_name", "田中さん（29歳・会社員）")
        td.setdefault("persona_role", "日常の実例ケース")
        td.setdefault("time_label", "平日のある一日")
        td.setdefault("icon_id", "clock")
        td.setdefault("steps", [title[:24] or "普段の行動", narr[:38] or "心理的トリガー発生", "翌日のパフォーマンスに差"])
    if tpl == "mechanism_flow" and not td.get("nodes"):
        td["nodes"] = [
            {"label": "日常の刺激", "sub": title[:18] or "トリガー", "icon": "lightning"},
            {"label": "脳・心理反応", "sub": "自律神経・ホルモン", "icon": "brain"},
            {"label": "行動と結果", "sub": narr[:22] or "習慣への影響", "icon": "target"},
        ]
    if tpl == "experiment_versus":
        td.setdefault("group_a", {"title": "グループA（従来）", "detail": "普段通りの習慣", "value": 34, "unit": "%"})
        td.setdefault("group_b", {"title": "グループB（実践）", "detail": title[:22] or "新習慣を実践", "value": 82, "unit": "%"})
        td.setdefault("takeaway", narr[:44] or "科学的な検証で明確な差が確認")
    if tpl == "timeline_journey" and not td.get("milestones"):
        td["milestones"] = [
            {"time": "開始5分", "title": "変化のサイン", "detail": title[:20] or "初期反応", "icon": "sun_morning"},
            {"time": "数時間後", "title": "メカニズム作動", "detail": "集中・安定を維持", "icon": "brain"},
            {"time": "継続後", "title": "習慣の定着", "detail": narr[:22] or "長期メリット", "icon": "trophy"},
        ]
    if tpl == "phone_chat_sim" and not td.get("messages"):
        td.setdefault("app_name", "MESSAGE")
        td.setdefault("contact_name", "同僚 / 通知")
        td["messages"] = [
            {"sender": "other", "text": title[:28] or "急ぎの確認お願いします！", "time": "22:40"},
            {"sender": "me", "text": narr[:34] or "今確認して返信します…", "time": "22:43"},
        ]
    if tpl == "scale_meter_gauge":
        td.setdefault("meter_label", title[:24] or "脳エネルギー・状態指標")
        td.setdefault("start_pct", 24)
        td.setdefault("end_pct", 84)
        td.setdefault("insight", narr[:42] or "小さな習慣で状態が大きく改善")
    if tpl == "anatomy_hotspot" and not td.get("hotspots"):
        td.setdefault("icon_id", "brain")
        td["hotspots"] = [
            {"label": "前頭前野（理性）", "detail": title[:26] or "意思決定と判断力"},
            {"label": "扁桃体（感情）", "detail": "不安・ストレス反応の中枢"},
            {"label": "報酬系回路", "detail": narr[:26] or "モチベーションの源"},
        ]
    if tpl == "documentary_evidence_card":
        td.setdefault("stamp_label", "DOCUMENTARY CASE")
        if not td.get("bullets"):
            chunks = [c.strip() for c in narr.replace("。", "｜").split("｜") if c.strip()]
            td["bullets"] = (chunks[:3] if len(chunks) >= 2 else [title or "実例データ", narr[:44] or "検証ポイント"])
        td.setdefault("takeaway", narr[:48] or title)
    if tpl == "visual_example_split":
        td.setdefault("tag_label", "REAL WORLD CASE")
        td.setdefault("subhead", narr[:110] or title)
    if tpl == "multi_example_grid" and not td.get("examples"):
        chunks = [c.strip() for c in narr.replace("。", "｜").split("｜") if c.strip()]
        td["examples"] = [
            {"title": "ケース ①", "caption": (chunks[0] if len(chunks) > 0 else title or "身近な実例 1")[:42]},
            {"title": "ケース ②", "caption": (chunks[1] if len(chunks) > 1 else narr[:40] or "身近な実例 2")[:42]},
            {"title": "ケース ③", "caption": (chunks[2] if len(chunks) > 2 else "同じ構造が働く瞬間")[:42]},
        ]
    if tpl == "study_paper_cutout":
        td.setdefault("source_label", "RESEARCH & ARCHIVE · 調査報告")
        td.setdefault("quote", narr[:130] or title)
    if tpl == "photo_story_fullbleed":
        td.setdefault("tag_label", scene.get("evidence_caption_ja") or "DOCUMENTARY SCENE")
    if tpl == "widescreen_map_journey":
        td.setdefault("stamp_label", "GLOBAL ROUTE & FIELD CASE")
        if not td.get("milestones"):
            td["milestones"] = [
                {"time": "POINT 01", "title": "発端と背景", "detail": title[:24] or "現象が始まった場所", "icon": "compass"},
                {"time": "POINT 02", "title": "転換点・拡散", "detail": "社会・生活への波及", "icon": "globe"},
                {"time": "POINT 03", "title": "現在の到達点", "detail": narr[:26] or "私たちが学ぶべき教訓", "icon": "target"},
            ]
    if tpl == "cinematic_chapter_bumper":
        td.setdefault("stamp_label", "CHAPTER FOCUS")
        td.setdefault("subhead", narr[:68] or "ここから核心のメカニズムを紐解きます")
    if tpl == "panoramic_data_dashboard":
        td.setdefault("stat_value", 84)
        td.setdefault("stat_unit", "%")
        td.setdefault("stat_label", title[:26] or "実証データが示す変化率")
        if not td.get("bullets"):
            chunks = [c.strip() for c in narr.replace("。", "｜").split("｜") if c.strip()]
            td["bullets"] = chunks[:3] if len(chunks) >= 2 else [title[:30] or "主要メトリクス ①", narr[:36] or "行動変化の相関 ②", "長期パフォーマンスへの影響 ③"]
        td.setdefault("takeaway", narr[:52] or title)
    if tpl == "split_versus_arena":
        td.setdefault("group_a", {"title": "従来アプローチ", "detail": "直感と根性頼みの判断", "value": 31, "unit": "%"})
        td.setdefault("group_b", {"title": "科学的アプローチ", "detail": title[:24] or "仕組みと環境を設計", "value": 86, "unit": "%"})
        td.setdefault("takeaway", narr[:50] or "構造を変えるだけで結果が劇的に逆転する")
    if tpl == "quote_cinematic_portrait":
        td.setdefault("quote", narr[:120] or title or "本質は、日々の小さな選択の積み重ねにある。")
        td.setdefault("persona_name", scene.get("evidence_caption_ja") or "研究・歴史アーカイブ")
        td.setdefault("source_label", "DOCUMENTARY INSIGHT")
    if tpl == "step_roadmap_horizontal":
        if not td.get("steps"):
            chunks = [c.strip() for c in narr.replace("。", "｜").split("｜") if c.strip()]
            td["steps"] = [
                (chunks[0] if len(chunks) > 0 else title or "現状のトリガーを観察")[:34],
                (chunks[1] if len(chunks) > 1 else "環境とルールを1つ変える")[:34],
                (chunks[2] if len(chunks) > 2 else "小さな成功報酬を脳に刻む")[:34],
                "無理なく習慣として自動化する",
            ]
        td.setdefault("takeaway", narr[:52] or "今日から実践できる4ステップ・ロードマップ")
    if tpl == "three_bar_chart" and not scene.get("chart_data"):
        scene["chart_data"] = {
            "title": (title or "データ比較")[:30],
            "bars": [
                {"label": "従来", "value": 35, "highlight": False},
                {"label": "改善後", "value": 82, "highlight": True},
            ],
        }
    scene["template_data"] = td
    return scene


def _pick_environment_for_scene(
    scene: dict[str, Any],
    idx: int,
    recent_bgs: list[str],
    *,
    phase_offset: int = 0,
    cross_pair_counts: Counter[tuple[str, str]] | None = None,
    tpl: str = "",
) -> str:
    txt = f"{scene.get('title_ja', '')} {scene.get('narration_ja', '')} {scene.get('image_prompt', '')} {scene.get('media_query_en', '')}"
    blocked = set(recent_bgs[-4:])
    rules = [
        (("脳", "神経", "ドーパミン", "セロトニン", "前頭前野", "シナプス", "brain"), "brain_cosmos"),
        (("実験", "研究", "論文", "科学", "フラスコ", "データ分析", "lab"), "science_lab"),
        (("病院", "心臓", "自律神経", "血圧", "健康", "医師", "クリニック"), "hospital_clinic"),
        (("細胞", "ウイルス", "腸内", "ミクロ", "DNA"), "micro_biology"),
        (("電車", "通勤", "駅", "満員", "train"), "train"),
        (("カフェ", "コーヒー", "雨", "休憩", "cafe"), "cafe_rain"),
        (("夜", "寝", "睡眠", "ベッド", "23時", "深夜"), "bedroom_night"),
        (("朝", "朝食", "キッチン", "起き"), "kitchen_morning"),
        (("本", "読書", "勉強", "図書館"), "library_study"),
        (("大学", "講義", "教授", "キャンパス"), "university_lecture"),
        (("お金", "投資", "貯金", "年収", "給料", "経済", "株"), "finance_grid"),
        (("AI", "プログラム", "システム", "スマホ", "通知", "SNS"), "tech_datacenter"),
        (("会議", "プレゼン", "打ち合わせ"), "meeting"),
        (("会社", "上司", "残業", "職場", "仕事"), "office"),
        (("宇宙", "地球", "星", "未来"), "space_cosmos"),
        (("歴史", "江戸", "昔", "時代", "邪馬台国", "卑弥呼", "古墳", "遺跡"), "history_archive"),
        (("交差点", "街", "東京", "渋谷", "買い物"), "city_crosswalk"),
        (("コンビニ", "夜食"), "konbini_night"),
        (("公園", "散歩", "夕方"), "park_sunset"),
        (("運動", "筋トレ", "ジム"), "gym_health"),
    ]
    matched = [env_id for keywords, env_id in rules if any(k in txt for k in keywords) and env_id not in blocked]
    if matched:
        if cross_pair_counts and len(matched) > 1:
            matched.sort(key=lambda e: cross_pair_counts.get((tpl, e), 0))
        first = matched[0]
        # If this exact (tpl, env) pair was already overused in prior videos, try fresh phase-shifted atmosphere
        if not cross_pair_counts or cross_pair_counts.get((tpl, first), 0) < 2:
            return first

    candidates = [
        ENV_ROTATION[(idx + phase_offset + offset) % len(ENV_ROTATION)]
        for offset in range(len(ENV_ROTATION))
        if ENV_ROTATION[(idx + phase_offset + offset) % len(ENV_ROTATION)] not in blocked
    ]
    if candidates:
        if cross_pair_counts:
            candidates.sort(key=lambda e: cross_pair_counts.get((tpl, e), 0))
        return candidates[0]
    return ENV_ROTATION[(idx + phase_offset) % len(ENV_ROTATION)]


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
            if orig.get("scene_intent") and not sc.get("scene_intent"):
                sc["scene_intent"] = orig["scene_intent"]
            if orig.get("media_query_en") and not sc.get("media_query_en"):
                sc["media_query_en"] = orig["media_query_en"]
            if orig.get("secondary_media_queries_en") and not sc.get("secondary_media_queries_en"):
                sc["secondary_media_queries_en"] = orig["secondary_media_queries_en"]
            if orig.get("evidence_caption_ja") and not sc.get("evidence_caption_ja"):
                sc["evidence_caption_ja"] = orig["evidence_caption_ja"]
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
    *,
    visual_theme_override: str | None = None,
    render_style_override: str | None = None,
) -> dict[str, Any]:
    project = get_project(project_id)
    if not project:
        raise LongformError("Không tìm thấy dự án.", status_code=404)
    storyboard = project.get("storyboard")
    if not storyboard or not storyboard.get("scenes"):
        raise LongformError("Dự án chưa có Storyboard để Auto-Direct.", status_code=400)

    sb = Demo.model_validate(storyboard).model_dump()
    scenes = sb["scenes"]
    total_n = len(scenes)

    # Cross-Project Visual DNA & Anti-Repetition Memory (v12 Director v4.5)
    memory = _collect_cross_project_memory(project_id, limit=5)
    proj_hash = int(
        hashlib.sha256(f"{project_id}:{project.get('title', '')}:{project.get('topic', '')}".encode("utf-8")).hexdigest()[:8],
        16,
    )
    prior_n = int(memory["prior_count"])
    tpl_phase = ((proj_hash % len(TEMPLATE_ROTATION)) + prior_n * 5) % len(TEMPLATE_ROTATION) if prior_n > 0 else 0
    env_phase = ((proj_hash // 7) + prior_n * 7) % len(ENV_ROTATION) if prior_n > 0 else 0
    tr_phase = ((proj_hash // 13) + prior_n * 3) % len(TRANSITION_PALETTE)
    stinger_phase = ((proj_hash // 17) + prior_n * 2) % len(STINGER_PALETTE)

    if visual_theme_override and visual_theme_override != "auto" and visual_theme_override in THEME_PALETTES:
        chosen_theme = visual_theme_override
        sb["visual_theme"] = chosen_theme
    else:
        chosen_theme = str(sb.get("visual_theme") or "auto")
        if chosen_theme == "auto" or chosen_theme not in THEME_PALETTES:
            chosen_theme = _pick_distinct_visual_theme(project, memory, proj_hash)
            sb["visual_theme"] = chosen_theme
    sb["variant_seed"] = int(sb.get("variant_seed") or (proj_hash % 9973) or 1)

    # Apply theme signature palette unless user manually customized a non-default palette
    cur_pal = sb.get("palette") or project.get("palette") or {}
    if visual_theme_override and visual_theme_override in THEME_PALETTES:
        sb["palette"] = dict(THEME_PALETTES[chosen_theme])
    elif not cur_pal or cur_pal.get("accent") in (None, "#F5C518"):
        sb["palette"] = dict(THEME_PALETTES[chosen_theme])
    theme_telop = THEME_TELOP_DEFAULTS.get(chosen_theme, "tv_jp")

    # Cap any single template to <= 15% on videos with >= 8 scenes (minimum 1, or 2 for medium videos)
    max_per_tpl = max(1, (total_n * 15 + 99) // 100) if total_n >= 8 else max(1, total_n)
    tpl_counts: dict[str, int] = {}
    recent_tpls: list[str] = []
    recent_bgs: list[str] = []
    prev_tr = ""
    aura_pool = ["none", "bulb", "none", "sparkle", "none", "question", "none", "sweat"]
    outfit_pool = ["blazer", "lab_coat", "suit", "cardigan", "hoodie", "apron"]
    prop_pool = ["pointer", "none", "book", "flask", "clipboard", "coffee", "magnifier", "none"]

    visual_only_tpls = {
        "photo_story_fullbleed",
        "chapter_title",
        "cinematic_chapter_bumper",
        "broll_cinematic",
        "three_data_globe",
        "three_bar_chart",
        "three_brain_network",
        "three_floating_cards",
        "three_kinetic_stage",
    }
    pip_friendly_tpls = {
        "multi_example_grid",
        "study_paper_cutout",
        "widescreen_map_journey",
        "panoramic_data_dashboard",
        "split_versus_arena",
        "step_roadmap_horizontal",
        "comparison_ng_ok",
        "experiment_versus",
        "timeline_journey",
        "anatomy_hotspot",
        "visual_example_split",
    }

    # Resolve project-level custom character cast from project.speakers
    cast_by_idx: dict[int, dict[str, Any]] = {}
    project_speakers = list(project.get("speakers") or [])
    enforce_single_host = len(project_speakers) == 1
    speaker_render_style = (
        render_style_override
        if render_style_override in ("2d", "3d")
        else (
            project_speakers[0].get("render_style")
            if project_speakers and project_speakers[0].get("render_style") in ("2d", "3d")
            else None
        )
    )
    for s_idx, sp in enumerate(project_speakers[:2]):
        cid = sp.get("custom_character_id")
        if cid:
            found_char = get_custom_character(str(cid))
            if found_char:
                cast_by_idx[s_idx] = found_char

    def _can_use_tpl(candidate: str) -> bool:
        if candidate in recent_tpls[-4:]:
            return False
        if tpl_counts.get(candidate, 0) >= max_per_tpl:
            return False
        return True

    def _pick_next_rotation_tpl(seed_idx: int) -> str:
        # First pass: strictly obey 5-scene window AND 15% quota, preferring templates least used in prior videos
        fresh_cands: list[str] = []
        for off in range(len(TEMPLATE_ROTATION)):
            cand = TEMPLATE_ROTATION[(seed_idx + tpl_phase + off) % len(TEMPLATE_ROTATION)]
            if _can_use_tpl(cand):
                fresh_cands.append(cand)
        if fresh_cands:
            if prior_n > 0:
                fresh_cands.sort(key=lambda c: memory["tpl_counts"].get(c, 0))
            return fresh_cands[0]
        # Second pass (very long 100+ scene videos where 15% quota fills up): obey 5-scene window
        for off in range(len(TEMPLATE_ROTATION)):
            cand = TEMPLATE_ROTATION[(seed_idx + tpl_phase + off) % len(TEMPLATE_ROTATION)]
            if cand not in recent_tpls[-4:]:
                return cand
        return TEMPLATE_ROTATION[(seed_idx + tpl_phase) % len(TEMPLATE_ROTATION)]

    host_side_toggle = proj_hash % 2 if prior_n > 0 else 0
    for idx, sc in enumerate(scenes):
        intent = str(sc.get("scene_intent") or "auto")
        tpl = sc.get("template") or "illustrated_story"
        if enforce_single_host:
            if len(sc.get("characters") or []) > 1:
                sc["characters"] = (sc.get("characters") or [])[:1]
            if tpl == "dialogue_duo":
                tpl = "case_story_spotlight"

        if tpl in KEEP_SPECIAL_TEMPLATES and tpl not in recent_tpls[-1:]:
            pass
        elif idx == 0 and (intent == "hook" or tpl in {"legacy_canvas", "illustrated_story", "hook_impact"}):
            if prior_n == 0:
                tpl = "hook_impact"
            else:
                blocked_openers = set(memory["recent_openers"][:3])
                avail_openers = [op for op in OPENING_HOOK_VARIATIONS if op not in blocked_openers] or OPENING_HOOK_VARIATIONS
                tpl = avail_openers[(proj_hash + prior_n) % len(avail_openers)]
        elif intent in INTENT_TO_TEMPLATE:
            # On first video, prefer canonical primary template; across subsequent videos, rotate rich alternatives!
            base_alts = list(INTENT_ALT_TEMPLATES.get(intent, [INTENT_TO_TEMPLATE[intent]]))
            shift = ((proj_hash + prior_n + idx) % len(base_alts)) if prior_n > 0 else 0
            intent_candidates = base_alts[shift:] + base_alts[:shift]
            chosen = ""
            for cand in intent_candidates:
                if _can_use_tpl(cand):
                    chosen = cand
                    break
            tpl = chosen or _pick_next_rotation_tpl(idx)
        else:
            if tpl == "legacy_canvas" or not _can_use_tpl(tpl):
                tpl = _pick_next_rotation_tpl(idx)

        sc["template"] = tpl
        recent_tpls.append(tpl)
        tpl_counts[tpl] = tpl_counts.get(tpl, 0) + 1

        # Smart Contextual Environment Selection (24 multi-variant worlds + Cross-Video pair de-duplication)
        bg_id = _pick_environment_for_scene(
            sc,
            idx,
            recent_bgs,
            phase_offset=env_phase,
            cross_pair_counts=memory["pair_counts"] if prior_n > 0 else None,
            tpl=tpl,
        )
        sc["background_id"] = bg_id
        recent_bgs.append(bg_id)
        if sc.get("telop_style") in (None, "tv_jp"):
            sc["telop_style"] = theme_telop

        _ensure_scene_template_defaults(sc)

        # Character Presence & Blocking Choreography (~35% visual_only, ~25% mini_pip, ~40% stage_host left/right)
        chars = sc.get("characters") or []
        if sc.get("character_presence", "auto") == "auto":
            if tpl in visual_only_tpls:
                sc["character_presence"] = "visual_only"
            elif tpl in pip_friendly_tpls:
                sc["character_presence"] = "visual_only" if idx % 2 == 1 else "mini_pip"
            elif idx > 0 and idx % 5 == 3 and len(chars) <= 1 and tpl != "dialogue_duo":
                sc["character_presence"] = "mini_pip"
            else:
                sc["character_presence"] = "stage_host"

        if sc.get("character_presence") == "stage_host" and len(chars) == 1:
            # Alternate left/right blocking naturally so host doesn't stay glued to one corner all video
            on_right = (host_side_toggle % 2 == 1) or tpl in {"documentary_evidence_card", "visual_example_split"}
            host_side_toggle += 1
            chars[0]["x"] = 0.76 if on_right else 0.24
            chars[0]["facing"] = "left" if on_right else "right"
            chars[0]["travel"] = 0.0

        # Cinema Transitions & Broadcast Graphic Stingers (varied, zero cut monotony)
        if idx == 0:
            sc["transition"] = "cut"
            sc["transition_stinger"] = "none"
        elif tpl in {"chapter_title", "cinematic_chapter_bumper"}:
            sc["transition"] = "vertopen" if tpl == "cinematic_chapter_bumper" else "fadeblack"
            sc["transition_ms"] = 520 if intensity == "cinematic" else 360
            if sc.get("transition_stinger") in (None, "none"):
                sc["transition_stinger"] = "chapter_curtain"
        else:
            tr = TRANSITION_PALETTE[(idx + tr_phase) % len(TRANSITION_PALETTE)]
            if tr == prev_tr:
                tr = TRANSITION_PALETTE[(idx + tr_phase + 2) % len(TRANSITION_PALETTE)]
            sc["transition"] = tr
            sc["transition_ms"] = 440 if intensity == "cinematic" else 320
            prev_tr = tr
            if sc.get("transition_stinger") in (None, "none"):
                sc["transition_stinger"] = STINGER_PALETTE[(idx + stinger_phase) % len(STINGER_PALETTE)]
            if sc.get("transition_stinger") not in (None, "none") and sc.get("sfx_preset") in (None, "none"):
                sc["sfx_preset"] = "whoosh"

        # Camera Shot Choreography
        chars = sc.get("characters") or []
        if sc.get("camera_shot", "auto") == "auto":
            if tpl in {"hook_impact", "big_stat_counter", "scale_meter_gauge", "cinematic_chapter_bumper"}:
                sc["camera_shot"] = "impact_punch"
            elif len(chars) >= 2:
                sc["camera_shot"] = "spotlight_speaker"
            else:
                shots = ["kenburns_drift", "medium", "wide", "closeup_left"]
                sc["camera_shot"] = shots[idx % len(shots)]

        # Living Characters: cast binding, entrance, motion, aura, outfit/prop richness, mid-scene gesture events
        events = list(sc.get("events") or [])
        dur_frames = int(sc.get("duration_frames") or 150)
        for c_idx, ch in enumerate(chars):
            bound_custom = cast_by_idx.get(c_idx)
            if bound_custom and not ch.get("custom_character_id") and ch.get("rig_id") not in {"ai_svg_rig", "tachie_v1"}:
                c_cfg = dict(bound_custom.get("config") or {})
                c_cfg["archetype"] = bound_custom.get("archetype") or c_cfg.get("archetype") or "vtuber_anime"
                ch["rig_id"] = "custom_avatar"
                ch["custom_character_id"] = bound_custom["id"]
                ch["avatar_config"] = c_cfg
                if c_cfg.get("sprite_asset_id"):
                    ch["sprite_asset_id"] = c_cfg["sprite_asset_id"]
                if c_idx < len(project_speakers):
                    ch["speaker_id"] = project_speakers[c_idx].get("id") or ch.get("speaker_id")
            elif ch.get("custom_character_id") and not ch.get("avatar_config"):
                db_char = get_custom_character(str(ch["custom_character_id"]))
                if db_char:
                    c_cfg = dict(db_char.get("config") or {})
                    c_cfg["archetype"] = db_char.get("archetype") or c_cfg.get("archetype") or "vtuber_anime"
                    ch["rig_id"] = "custom_avatar"
                    ch["avatar_config"] = c_cfg
            elif ch.get("rig_id") == "stickman_v1" and not ch.get("custom_character_id"):
                ch["rig_id"] = "vtuber_anime" if c_idx == 0 else "sensei_scholar"

            if float(ch.get("scale") or 1.0) <= 1.0:
                ch["scale"] = 1.03

            if (ch.get("enter_motion") or "none") == "none":
                ch["enter_motion"] = ENTRANCE_PALETTE[(idx + c_idx) % len(ENTRANCE_PALETTE)]
            if idx == 0 or idx == len(scenes) - 1:
                ch["motion"] = "bow_jp"
            elif (ch.get("motion") or "idle") in {"idle", "talk"}:
                ch["motion"] = LIVING_MOTIONS[(idx + c_idx) % len(LIVING_MOTIONS)]
            if (ch.get("aura") or "none") == "none":
                if tpl in {"comparison_ng_ok", "split_versus_arena"}:
                    ch["aura"] = "sweat" if c_idx == 0 else "sparkle"
                elif tpl in {"bullet_reveal", "mechanism_flow", "anatomy_hotspot", "panoramic_data_dashboard"}:
                    ch["aura"] = "bulb"
                else:
                    ch["aura"] = aura_pool[(idx + c_idx) % len(aura_pool)]

            cfg = dict(ch.get("avatar_config") or {})
            eff_rstyle = speaker_render_style or ch.get("render_style") or cfg.get("render_style")
            if eff_rstyle in ("2d", "3d"):
                ch["render_style"] = eff_rstyle
                cfg["render_style"] = eff_rstyle
                ch["avatar_config"] = cfg
            if not ch.get("custom_character_id"):
                cfg.setdefault("outfit_style", outfit_pool[(idx + c_idx) % len(outfit_pool)])
                if c_idx == 0 and not cfg.get("hand_prop"):
                    cfg["hand_prop"] = "flask" if bg_id == "science_lab" else ("coffee" if bg_id == "cafe_rain" else prop_pool[idx % len(prop_pool)])
                ch["avatar_config"] = cfg

            if dur_frames >= 150 and c_idx == 0 and not any(e.get("target") == ch.get("id") and e.get("action") != "blink" for e in events):
                mid_action = MIDSCENE_EVENT_MOTIONS[(idx + 2) % len(MIDSCENE_EVENT_MOTIONS)]
                if mid_action != ch.get("motion"):
                    events.append({"target": ch["id"], "action": mid_action, "at_ratio": 0.52})
        if enforce_single_host and chars:
            valid_id = chars[0].get("id", "main")
            events = [e for e in events if e.get("target") == valid_id]
        sc["events"] = events
        sc["kinetic_telop"] = True

    validated = Demo.model_validate(sb).model_dump()
    patch_data: dict[str, Any] = {"storyboard": validated}
    if validated.get("palette"):
        patch_data["palette"] = validated["palette"]
    updated = update_project(project_id, patch_data)
    return {"project": updated, "updated_scenes": len(validated["scenes"]), "visual_theme": validated.get("visual_theme")}
