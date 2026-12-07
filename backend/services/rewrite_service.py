from __future__ import annotations

from difflib import SequenceMatcher
from math import ceil
import re
from typing import Any
import unicodedata

from backend.config import effective_ai_mode
from backend.db import create_project
from backend.pipeline_schemas import OriginalRewriteSchema, RewriteSceneItem
from backend.providers.ai_router import has_active_ai_for_role, resolve_provider_for_role
from backend.providers.gemini import GeminiError, GeminiProvider
from backend.scene_schema import Demo
from backend.services.research_service import ResearchError

_STRIP_RE = re.compile(r"[\s、。「」『』！？・…,.!?()（）\[\]【】\"'\-—〜～\n\r\t]+")
_QUOTE_RE = re.compile(r"「([^」]{35,})」")
_CLAIM_RE = re.compile(r"(?:\d+(?:\.\d+)?%|研究|調査|大学|論文|統計)")

TRANSFORMATION_STRATEGIES: dict[str, dict[str, str]] = {
    "dialogue_duo": {
        "label": "Đối thoại 2 nhân vật (掛け合い)",
        "instruction": "Biến nội dung thành cuộc trò chuyện tự nhiên giữa 2 nhân vật Nhật (main = Host giải thích sâu sắc, assistant = người thắc mắc/phản biện). Không giữ giọng độc thoại giống bản gốc.",
    },
    "ng_ok_contrast": {
        "label": "Tương phản ❌ NG vs ⭕ OK",
        "instruction": "Tái cấu trúc kịch bản xoay quanh chuỗi sai lầm phổ biến (NG) vs giải pháp thực tế (OK), ưu tiên layout `comparison_ng_ok` và `bullet_reveal`.",
    },
    "deep_dive_gaps": {
        "label": "Đào sâu lỗ hổng & Comment khán giả",
        "instruction": "Tập trung giải đáp kỹ những câu hỏi khán giả Nhật còn thắc mắc trong Top Comments của video đối thủ, bổ sung góc nhìn thực hành mới.",
    },
    "story_reframe": {
        "label": "Đổi bối cảnh & Ví dụ mới 100%",
        "instruction": "Chỉ giữ mạch tâm lý giữ chân, thay hoàn toàn ví dụ minh họa, câu chuyện đời sống Nhật và phép ẩn dụ bằng góc nhìn hoàn toàn mới.",
    },
    "shorts_60s": {
        "label": "Cắt gọn thành Shorts 45-60s",
        "instruction": "Chắt lọc ý đắt giá nhất thành 4-6 cảnh ngắn nhịp cực nhanh (tổng ~45-60 giây), câu Hook 3 giây đầu phải đánh thẳng tâm lý người xem Nhật.",
    },
}


def normalize_jp_text(text: str) -> str:
    nfkc = unicodedata.normalize("NFKC", text or "")
    return _STRIP_RE.sub("", nfkc).lower()


def _char_ngrams(text: str, n: int) -> set[str]:
    if len(text) < n:
        return {text} if text else set()
    return {text[i:i + n] for i in range(len(text) - n + 1)}


def _longest_shared_snippet(src_norm: str, target_norm: str) -> str:
    if not src_norm or not target_norm:
        return ""
    match = SequenceMatcher(None, src_norm, target_norm, autojunk=False).find_longest_match(0, len(src_norm), 0, len(target_norm))
    if match.size <= 0:
        return ""
    return target_norm[match.b:match.b + match.size]


def _scene_jp_text(scene: dict[str, Any]) -> str:
    parts = [str(scene.get("narration_ja") or "")]
    for d in scene.get("dialogue") or []:
        t = str(d.get("text_ja") or "")
        if t and t not in parts[0]:
            parts.append(t)
    return " ".join(p for p in parts if p).strip()


def compute_originality_report(source_transcript: str, scenes: list[dict[str, Any]]) -> dict[str, Any]:
    src_norm = normalize_jp_text(source_transcript)
    src_4g = _char_ngrams(src_norm, 4)
    src_6g = _char_ngrams(src_norm, 6)

    scene_checks: list[dict[str, Any]] = []
    high_risk = 0
    review_count = 0
    total_sim = 0.0
    long_quotes: list[str] = []
    claim_scenes: list[str] = []

    for idx, scene in enumerate(scenes):
        sid = str(scene.get("scene_id") or f"s{idx + 1:03d}")
        raw_jp = _scene_jp_text(scene)
        sc_norm = normalize_jp_text(raw_jp)
        sc_4g = _char_ngrams(sc_norm, 4)
        sc_6g = _char_ngrams(sc_norm, 6)

        ov4 = (len(sc_4g & src_4g) / max(1, len(sc_4g))) if src_norm and sc_4g else 0.0
        ov6 = (len(sc_6g & src_6g) / max(1, len(sc_6g))) if src_norm and sc_6g else 0.0
        sim_pct = round(min(100.0, (ov4 * 0.45 + ov6 * 0.55) * 100.0), 1)
        shared = _longest_shared_snippet(src_norm, sc_norm) if src_norm else ""
        shared_len = len(shared)

        if sim_pct >= 28.0 or shared_len >= 18:
            risk = "high_risk"
            high_risk += 1
        elif sim_pct >= 15.0 or shared_len >= 12:
            risk = "review"
            review_count += 1
        else:
            risk = "safe"

        total_sim += sim_pct
        scene_checks.append(
            {
                "scene_id": sid,
                "similarity_pct": sim_pct,
                "longest_shared_chars": shared_len,
                "longest_shared_snippet": shared[:40] if shared_len >= 10 else "",
                "risk": risk,
            }
        )

        if _QUOTE_RE.search(raw_jp):
            long_quotes.append(sid)
        if _CLAIM_RE.search(raw_jp):
            claim_scenes.append(sid)

    avg_sim = total_sim / max(1, len(scene_checks))
    originality_score = max(0, min(100, round(100.0 - avg_sim)))
    passed = originality_score >= 82 and high_risk == 0

    checklist = [
        {
            "id": "ngram_overlap",
            "status": "pass" if high_risk == 0 else "warn",
            "label": "Kiểm tra trùng lặp câu chữ (N-gram tiếng Nhật)",
            "detail": (
                f"Đạt {originality_score}% nguyên bản, không có cảnh sao chép câu dài."
                if high_risk == 0
                else f"Phát hiện {high_risk} cảnh có độ giống cao với transcript gốc — hãy bấm 'Viết lại cảnh này'."
            ),
        },
        {
            "id": "quotes_check",
            "status": "warn" if long_quotes else "pass",
            "label": "Kiểm tra trích dẫn nguyên văn dài 「...」",
            "detail": (
                f"Cảnh {', '.join(long_quotes)} có đoạn trích >35 ký tự — nên tóm lược lại bằng lời của bạn."
                if long_quotes
                else "Không có đoạn trích nguyên văn dài gây rủi ro bản quyền."
            ),
        },
        {
            "id": "facts_citations",
            "status": "warn" if claim_scenes else "pass",
            "label": "Rà soát số liệu / nghiên cứu cần kiểm chứng nguồn",
            "detail": (
                f"Cảnh {', '.join(claim_scenes[:6])} có nhắc số liệu/nghiên cứu — xác nhận nguồn trước khi xuất bản."
                if claim_scenes
                else "Không có số liệu nghiên cứu cần xác minh thêm."
            ),
        },
        {
            "id": "av_original",
            "status": "pass",
            "label": "Hình ảnh, Video & Âm thanh nguyên bản",
            "detail": "Video tạo bằng Template v2 / Ảnh AI Gemini / Veo / Pexels miễn phí + Auto-SFX + Giọng đọc mới 100%.",
        },
    ]

    return {
        "originality_score": originality_score,
        "passed": passed,
        "high_risk_count": high_risk,
        "review_count": review_count,
        "scenes": scene_checks,
        "copyright_checklist": checklist,
    }


def rewrite_competitor_to_original(
    *,
    source_title: str,
    source_url: str = "",
    source_transcript: str,
    source_beats: list[dict[str, Any]] | None = None,
    top_comments: list[str] | None = None,
    strategy: str = "dialogue_duo",
    new_angle_note: str = "",
    target_seconds: int = 180,
    gemini_provider: GeminiProvider | None = None,
) -> dict[str, Any]:
    if not source_transcript.strip():
        raise ResearchError("Cần có transcript gốc của video đối thủ trước khi chuyển hóa kịch bản.", status_code=400)
    if not has_active_ai_for_role("rewrite") and gemini_provider is None:
        raise ResearchError("Cần bật Gemini API hoặc CLI Agent (Antigravity `agy` / Claude / Codex) trong Cài đặt để chuyển hóa kịch bản.", status_code=400)

    strat = TRANSFORMATION_STRATEGIES.get(strategy, TRANSFORMATION_STRATEGIES["dialogue_duo"])
    eff_seconds = 55 if strategy == "shorts_60s" else max(45, min(900, int(target_seconds or 180)))
    scene_count_hint = "4-6" if strategy == "shorts_60s" else f"{max(5, min(14, round(eff_seconds / 22)))}-{max(7, min(18, round(eff_seconds / 15)))}"

    beats_txt = "\n".join(
        f"- [{b.get('time_range', '')}] ({b.get('role', '')}) {b.get('summary_vi', '')} | Gap: {b.get('weakness_or_gap', '')}"
        for b in (source_beats or [])
    )
    comments_txt = "\n".join(f"- {c}" for c in (top_comments or [])[:15])

    prompt = (
        "Bạn là Tổng biên kịch YouTube Nhật Bản chuyên tạo nội dung NGUYÊN BẢN (Transformative Content), tuyệt đối KHÔNG vi phạm Reused Content hay bản quyền.\n"
        f"CHIẾN LƯỢC CHUYỂN HÓA: {strat['label']}\n"
        f"CHỈ DẪN CHIẾN LƯỢC: {strat['instruction']}\n"
        + (f"GÓC NHÌN RIÊNG TỪ CREATOR: {new_angle_note.strip()}\n" if new_angle_note.strip() else "")
        + "\nQUY TẮC CHỐNG BẢN QUYỀN BẮT BUỘC:\n"
        "1. TUYỆT ĐỐI KHÔNG chép lại cụm từ >= 8 ký tự liên tiếp từ transcript đối thủ. Phải diễn đạt lại bằng cấu trúc câu, phép ẩn dụ và ví dụ đời sống Nhật HOÀN TOÀN MỚI.\n"
        "2. Giữ mục tiêu thời lượng ~"
        f"{eff_seconds} giây, chia thành khoảng {scene_count_hint} phân cảnh (`s001`, `s002`...).\n"
        "3. Với mỗi cảnh:\n"
        "   - Nếu chiến lược là hội thoại 2 người, điền `dialogue` gồm 1-3 câu của `main` và `assistant`, và ghép thành `narration_ja`.\n"
        "   - Dịch `narration_vi` tự nhiên để creator Việt kiểm soát chính xác nghĩa từng cảnh.\n"
        "   - Chọn `recommended_visual_source`: cảnh mở đầu Hook hoặc kể chuyện cảm xúc chọn `ai_video` hoặc `ai_image_motion`; cảnh giải thích/so sánh/liệt kê/số liệu chọn `v2_template` để tiết kiệm chi phí.\n"
        "   - Chọn `recommended_template` trong: `hook_impact`, `chapter_title`, `illustrated_story`, `dialogue_duo`, `comparison_ng_ok`, `bullet_reveal`, `big_stat_counter`, `manga_panels`, `quote_study`, `broll_cinematic`.\n"
        "   - Viết `image_prompt` tiếng Anh (khớp flat Japanese anime art, no text) và `video_prompt` tiếng Anh điện ảnh (subject, action, camera, lighting, no text).\n"
        "   - Viết `voice_style_prompt` ngắn bằng tiếng Nhật (vd: `明るく興味を引く口調` hoặc `落ち着いた解説口調`).\n\n"
        "Trả về CHỈ MỘT JSON khớp schema:\n"
        "{\n"
        '  "title_ja": "Tiêu đề tiếng Nhật mới hấp dẫn",\n'
        '  "topic_vi": "Mô tả ngắn chủ đề mới bằng tiếng Việt",\n'
        '  "angle_summary_vi": "Tóm tắt góc nhìn mới & lý do khác biệt hoàn toàn với đối thủ",\n'
        '  "differentiation_points": ["Điểm khác biệt 1", "Điểm khác biệt 2", "Điểm khác biệt 3"],\n'
        '  "scenes": [{\n'
        '    "scene_id": "s001", "beat_ref": "b1", "title_ja": "1. フック",\n'
        '    "narration_ja": "...", "narration_vi": "...", "dialogue": [],\n'
        '    "visual_note": "...", "image_prompt": "...", "video_prompt": "...",\n'
        '    "recommended_visual_source": "ai_video", "recommended_template": "hook_impact",\n'
        '    "voice_style_prompt": "緊迫感のある落ち着いた口調"\n'
        "  }]\n"
        "}\n\n"
        f"--- THAM KHẢO ĐỐI THỦ ---\nTiêu đề gốc: {source_title}\n"
        f"Sơ đồ Beat đối thủ:\n{beats_txt or '(Chưa có)'}\n\n"
        f"Top bình luận khán giả Nhật:\n{comments_txt or '(Chưa có)'}\n\n"
        f"Transcript gốc (chỉ dùng để hiểu ý & TRÁNH trùng câu chữ):\n{source_transcript[:9000]}\n"
    )

    try:
        provider = gemini_provider or resolve_provider_for_role("rewrite")
        res = provider.generate_structured(stage="script", prompt=prompt, schema_cls=OriginalRewriteSchema)
    except GeminiError as exc:
        raise ResearchError(str(exc), status_code=exc.status_code) from exc

    data = res["data"]
    originality = compute_originality_report(source_transcript, data["scenes"])
    return {
        "rewrite": data,
        "originality": originality,
        "source_title": source_title,
        "source_url": source_url,
        "strategy": strategy,
        "meta": {
            "cached": res["cached"],
            "model": res["model"],
        },
    }


def rewrite_single_scene_for_originality(
    *,
    source_transcript: str,
    scene: dict[str, Any],
    instruction: str = "",
    gemini_provider: GeminiProvider | None = None,
) -> dict[str, Any]:
    if not has_active_ai_for_role("rewrite") and gemini_provider is None:
        raise ResearchError("Cần bật Gemini API hoặc CLI Agent trong Cài đặt để viết lại cảnh.", status_code=400)

    prompt = (
        "Hãy viết lại DUY NHẤT 1 cảnh kịch bản YouTube tiếng Nhật dưới đây để diễn đạt hoàn toàn mới, KHÁC BIỆT 100% về câu chữ, phép ẩn dụ và cấu trúc câu so với transcript gốc (tránh Reused Content).\n"
        "Giữ nguyên `scene_id`.\n"
        + (f"Yêu cầu thêm: {instruction}\n" if instruction.strip() else "")
        + f"\nCảnh hiện tại:\n{scene}\n\nTranscript đối thủ cần tránh trùng lặp:\n{source_transcript[:6000]}\n"
        "Trả về CHỈ MỘT JSON khớp schema của 1 RewriteSceneItem."
    )
    try:
        provider = gemini_provider or resolve_provider_for_role("rewrite")
        res = provider.generate_structured(stage="script", prompt=prompt, schema_cls=RewriteSceneItem)
    except GeminiError as exc:
        raise ResearchError(str(exc), status_code=exc.status_code) from exc

    updated_scene = res["data"]
    updated_scene["scene_id"] = scene.get("scene_id") or updated_scene["scene_id"]
    check_report = compute_originality_report(source_transcript, [updated_scene])
    return {
        "scene": updated_scene,
        "scene_check": check_report["scenes"][0],
    }


_VALID_TEMPLATES = {
    "hook_impact", "chapter_title", "illustrated_story", "dialogue_duo",
    "comparison_ng_ok", "bullet_reveal", "big_stat_counter", "manga_panels",
    "quote_study", "broll_cinematic",
}


def create_project_from_rewrite(payload: dict[str, Any]) -> dict[str, Any]:
    rewrite = payload.get("rewrite") or {}
    scenes_in = rewrite.get("scenes") or []
    if not scenes_in:
        raise ResearchError("Kịch bản chuyển hóa chưa có phân cảnh nào.", status_code=400)

    strategy = str(payload.get("strategy") or "dialogue_duo")
    source_url = str(payload.get("source_url") or "")
    source_title = str(payload.get("source_title") or "")
    orig_score = (payload.get("originality") or {}).get("originality_score")
    diff_points = rewrite.get("differentiation_points") or []

    has_multi_speaker = strategy == "dialogue_duo" or any(
        len({d.get("speaker_id") for d in (sc.get("dialogue") or []) if d.get("speaker_id")}) >= 2
        for sc in scenes_in
    )
    speakers = [
        {
            "id": "main",
            "name": "ケンジ (Host)",
            "role": "host",
            "engine": "gemini_tts",
            "style_id": 3,
            "voice_name": "Kore",
            "speaker_label": "Gemini Kore",
            "speed": 1.0,
            "pitch": 0.0,
            "intonation": 1.0,
            "volume": 1.0,
        }
    ]
    if has_multi_speaker:
        speakers.append(
            {
                "id": "assistant",
                "name": "ミカ (Assistant)",
                "role": "assistant",
                "engine": "gemini_tts",
                "style_id": 2,
                "voice_name": "Aoede",
                "speaker_label": "Gemini Aoede",
                "speed": 1.0,
                "pitch": 0.0,
                "intonation": 1.0,
                "volume": 1.0,
            }
        )

    aspect = "9:16" if strategy == "shorts_60s" else "16:9"
    fps = 30
    script_scenes: list[dict[str, Any]] = []
    sb_scenes: list[dict[str, Any]] = []
    total_sec = 0

    for idx, sc in enumerate(scenes_in):
        sid = str(sc.get("scene_id") or f"s{idx + 1:03d}")
        narration_ja = str(sc.get("narration_ja") or "").strip() or "..."
        dur_sec = max(3.5, min(35.0, len(narration_ja) / 5.5))
        total_sec += ceil(dur_sec)
        dur_frames = max(90, round(dur_sec * fps))

        tpl = str(sc.get("recommended_template") or "illustrated_story")
        if tpl not in _VALID_TEMPLATES:
            tpl = "hook_impact" if idx == 0 else ("dialogue_duo" if has_multi_speaker else "illustrated_story")
        vsrc = str(sc.get("recommended_visual_source") or "v2_template")
        if vsrc not in {"v2_template", "ai_image_motion", "ai_video", "stock_broll", "manual_clip"}:
            vsrc = "v2_template"

        dialogue = sc.get("dialogue") or []
        script_scenes.append(
            {
                "scene_id": sid,
                "title_ja": sc.get("title_ja") or f"{idx + 1}. シーン",
                "narration_ja": narration_ja,
                "narration_reading_ja": sc.get("narration_reading_ja"),
                "narration_vi": sc.get("narration_vi") or "",
                "dialogue": dialogue,
                "visual_note": sc.get("visual_note") or "",
                "source_ids": [source_url] if source_url else [],
            }
        )

        chars = [
            {
                "id": "main",
                "rig_id": "stickman_v1",
                "x": 0.25 if has_multi_speaker else 0.3,
                "y": 0.66,
                "scale": 0.95,
                "motion": "talk",
                "accessory": "hair",
                "travel": 0,
                "emotion": "neutral",
                "speaker_id": "main",
                "facing": "right",
            }
        ]
        if has_multi_speaker:
            chars.append(
                {
                    "id": "assistant",
                    "rig_id": "stickman_v1",
                    "x": 0.75,
                    "y": 0.66,
                    "scale": 0.92,
                    "motion": "idle",
                    "accessory": "glasses",
                    "travel": 0,
                    "emotion": "thinking",
                    "speaker_id": "assistant",
                    "facing": "left",
                }
            )

        tpl_data: dict[str, Any] = {
            "headline": sc.get("title_ja") or rewrite.get("title_ja", "")[:18],
            "subhead": (sc.get("narration_ja") or "")[:28],
        }
        if tpl == "bullet_reveal":
            parts = [p.strip() for p in re.split(r"[。！？\n]", narration_ja) if p.strip()][:3]
            tpl_data["bullets"] = parts or [narration_ja[:24]]

        sb_scenes.append(
            {
                "scene_id": sid,
                "duration_frames": dur_frames,
                "title_ja": sc.get("title_ja") or f"{idx + 1}. シーン",
                "narration_ja": narration_ja,
                "narration_vi": sc.get("narration_vi") or "",
                "narration_reading_ja": sc.get("narration_reading_ja"),
                "dialogue": dialogue,
                "template": tpl,
                "transition": "fade" if idx > 0 else "cut",
                "transition_ms": 350,
                "fx": ["shuchusen"] if idx == 0 else [],
                "reaction_badge": "question" if idx == 0 else "none",
                "sfx_preset": "impact" if idx == 0 else "pop",
                "template_data": tpl_data,
                "background_id": "office",
                "background_dim": 0.18,
                "visual_style": "hybrid",
                "telop_style": "tv_jp",
                "characters": chars,
                "props": [],
                "events": [],
                "camera": {"preset": "slow_zoom" if idx == 0 else "static", "strength": 0.05 if idx == 0 else 0},
                "text": [],
                "image_prompt": sc.get("image_prompt") or sc.get("visual_note") or "",
                "video_prompt": sc.get("video_prompt") or sc.get("image_prompt") or sc.get("visual_note") or "",
                "visual_source": vsrc,
                "camera_motion": "dolly_cinematic" if vsrc == "ai_video" else "auto",
                "video_fit_mode": "slow_fit",
                "voice_style_prompt": sc.get("voice_style_prompt") or "",
                "pause_after_ms": 400,
            }
        )

    storyboard = Demo.model_validate(
        {
            "schema_version": 1,
            "fps": fps,
            "aspect": aspect,
            "renderer_mode": "v2_template",
            "channel_name": "ココロの研究室",
            "burn_subtitles": True,
            "auto_sfx": True,
            "show_progress_bar": True,
            "scenes": sb_scenes,
        }
    ).model_dump()

    notes = (
        f"Tham khảo cấu trúc giữ chân từ: {source_url or source_title}\n"
        f"Chiến lược chuyển hóa: {strategy} | Originality Score: {orig_score if orig_score is not None else 'N/A'}%\n"
        f"Góc nhìn mới: {rewrite.get('angle_summary_vi', '')}\n"
        f"Điểm khác biệt: {', '.join(diff_points)}"
    ).strip()

    return create_project(
        {
            "title": rewrite.get("title_ja") or f"Original: {source_title[:50]}",
            "topic": rewrite.get("topic_vi") or f"Kịch bản nguyên bản chuyển hóa từ {source_title}",
            "channel_name": "ココロの研究室",
            "style_preset": "psychology_office",
            "visual_mode": "hybrid",
            "renderer_mode": "v2_template",
            "style_bible": "Japanese modern flat anime illustration, crisp clean lineart, warm studio lighting, expressive atmosphere, no embedded text",
            "aspect": aspect,
            "target_seconds": max(30, min(1800, total_sec)),
            "source_notes": notes,
            "speakers": speakers,
            "script": {"scenes": script_scenes},
            "storyboard": storyboard,
        }
    )
