from __future__ import annotations

import json
from typing import Any, Literal

from backend.db import list_assets
from backend.scene_schema import Background, Emotion, Motion, PropId, TemplateId

Stage = Literal["outline", "script", "storyboard", "review", "seo"]

BUILTIN_BACKGROUNDS = list(Background.__args__)  # type: ignore[attr-defined]
BUILTIN_PROPS = list(PropId.__args__)  # type: ignore[attr-defined]
BUILTIN_MOTIONS = list(Motion.__args__)  # type: ignore[attr-defined]
BUILTIN_EMOTIONS = list(Emotion.__args__)  # type: ignore[attr-defined]
V2_TEMPLATES = list(TemplateId.__args__)  # type: ignore[attr-defined]


def _asset_catalog_summary() -> dict[str, Any]:
    assets = list_assets()
    return {
        "v2_templates": [t for t in V2_TEMPLATES if t != "legacy_canvas"],
        "builtin_backgrounds": BUILTIN_BACKGROUNDS,
        "builtin_props": BUILTIN_PROPS,
        "builtin_motions": BUILTIN_MOTIONS,
        "builtin_emotions": BUILTIN_EMOTIONS,
        "uploaded_backgrounds": [
            {"id": a["id"], "name": a["name"], "tags": a["tags"]}
            for a in assets if a["kind"] == "background"
        ],
        "uploaded_tachie_sprites": [
            {"id": a["id"], "name": a["name"], "tags": a["tags"]}
            for a in assets if a["kind"] == "tachie"
        ],
        "uploaded_video_clips": [
            {"id": a["id"], "name": a["name"], "tags": a["tags"]}
            for a in assets if a["kind"] == "video_clip"
        ],
        "uploaded_bgm": [{"id": a["id"], "name": a["name"]} for a in assets if a["kind"] == "bgm"],
        "uploaded_sfx": [{"id": a["id"], "name": a["name"]} for a in assets if a["kind"] == "sfx"],
    }


def _schema_example(stage: Stage) -> dict[str, Any]:
    if stage == "outline":
        return {
            "hook_ja": "HOOK tiếng Nhật 15-25 giây thu hút khán giả",
            "hook_vi": "Bản dịch tiếng Việt của hook",
            "chapters": [
                {
                    "chapter_id": "ch1",
                    "title_ja": "Tên chương tiếng Nhật",
                    "title_vi": "Tên chương tiếng Việt",
                    "summary_ja": "Tóm tắt nội dung chương bằng tiếng Nhật",
                    "summary_vi": "Tóm tắt tiếng Việt",
                    "estimated_seconds": 60,
                }
            ],
            "takeaways_ja": ["Ý rút ra 1", "Ý rút ra 2", "Ý rút ra 3"],
            "claims_to_verify": ["Các luận điểm/số liệu cần kiểm chứng nguồn"],
            "estimated_seconds": 180,
        }
    if stage == "script":
        return {
            "scenes": [
                {
                    "scene_id": "s001",
                    "title_ja": "Tiêu đề ngắn cảnh (hiển thị góc trên)",
                    "narration_ja": "Lời thoại tiếng Nhật tự nhiên (です・ます).",
                    "narration_reading_ja": "Tùy chọn: gợi ý cách đọc hiragana nếu có kanji/số khó",
                    "narration_vi": "Bản dịch tiếng Việt sát nghĩa để người làm video duyệt.",
                    "dialogue": [
                        {
                            "id": "d001",
                            "speaker_id": "main",
                            "text_ja": "Nếu có 2 nhân vật đối thoại, viết từng câu ở đây.",
                            "reading_ja": None,
                            "text_vi": "Dịch Việt câu thoại.",
                            "emotion": "thinking",
                            "pause_ms": 350,
                        }
                    ],
                    "visual_note": "Mô tả hình ảnh/chuyển động minh họa cho cảnh này",
                    "source_ids": ["source_1"],
                }
            ]
        }
    if stage == "storyboard":
        return {
            "schema_version": 1,
            "fps": 30,
            "aspect": "16:9",
            "renderer_mode": "v2_template",
            "channel_name": "Tên kênh",
            "burn_subtitles": True,
            "auto_sfx": True,
            "show_progress_bar": True,
            "scenes": [
                {
                    "scene_id": "s001",
                    "duration_frames": 180,
                    "title_ja": "1. Tiêu đề ngắn",
                    "narration_ja": "Lời thoại khớp chính xác kịch bản cảnh s001",
                    "narration_vi": "Bản dịch Việt",
                    "template": "hook_impact",
                    "transition": "fade",
                    "transition_ms": 350,
                    "fx": ["shuchusen"],
                    "reaction_badge": "question",
                    "sfx_preset": "impact",
                    "template_data": {
                        "headline": "Tiêu đề chính ngắn 6-14 chữ",
                        "subhead": "Dòng phụ nhấn mạnh",
                        "ng_title": "NG",
                        "ng_items": ["Ý sai 1", "Ý sai 2"],
                        "ok_title": "OK",
                        "ok_items": ["Ý đúng 1", "Ý đúng 2"],
                        "bullets": ["Ý chính 1", "Ý chính 2", "Ý chính 3"],
                        "stat_value": 72,
                        "stat_unit": "%",
                        "stat_label": "Nhãn số liệu",
                        "quote": "Trích dẫn",
                        "source_label": "Nguồn",
                        "panels": ["Ô manga 1", "Ô manga 2", "Ô manga 3"],
                    },
                    "background_id": "office",
                    "background_asset_id": None,
                    "background_dim": 0.2,
                    "visual_style": "hybrid",
                    "telop_style": "tv_jp",
                    "characters": [
                        {
                            "id": "main",
                            "rig_id": "stickman_v1",
                            "x": 0.3,
                            "y": 0.66,
                            "scale": 0.95,
                            "motion": "talk",
                            "accessory": "hair",
                            "travel": 0,
                            "emotion": "neutral",
                            "sprite_asset_id": None,
                            "speaker_id": "main",
                            "facing": "right",
                        }
                    ],
                    "props": [],
                    "events": [],
                    "camera": {"preset": "slow_zoom", "strength": 0.06},
                    "text": [],
                    "visual_source": "v2_template",
                    "image_prompt": "Prompt tiếng Anh chi tiết khớp Style Bible để gen ảnh nền AI cho cảnh này",
                    "video_prompt": "Prompt tiếng Anh chuẩn điện ảnh (subject, motion, camera, lighting) để gen video Veo/Kling cho cảnh này",
                    "camera_motion": "auto",
                    "video_fit_mode": "slow_fit",
                    "voice_style_prompt": "落ち着いた解説口調",
                    "pause_after_ms": 400,
                }
            ],
        }
    if stage == "review":
        return {
            "overall_score": 88,
            "japanese_naturalness_note": "Đánh giá tự nhiên tiếng Nhật (văn phong, nhịp đọc TTS, tính thuyết phục với khán giả Nhật).",
            "findings": [
                {
                    "severity": "warning",
                    "scene_id": "s002",
                    "issue": "Mô tả vấn đề cụ thể",
                    "suggestion": "Đề xuất câu tiếng Nhật tự nhiên hơn",
                }
            ],
        }
    return {
        "titles_ja": ["Tiêu đề 1 hấp dẫn đúng chất YouTube Nhật", "Tiêu đề 2", "Tiêu đề 3"],
        "description_ja": "Mô tả video tiếng Nhật + tóm tắt nội dung + lời nhắc miễn trừ trách nhiệm nếu cần.",
        "tags_ja": ["tag1", "tag2", "tag3"],
        "thumbnail": {
            "preset": "impact_yellow",
            "top_line": "Chữ nhỏ phía trên (<=12 ký tự)",
            "main_line": "Cụm từ khóa lớn nhất (<=10 ký tự)",
            "sub_line": "Dòng phụ phía dưới (<=16 ký tự)",
            "accent_color": "#F5C518",
        },
    }


def build_stage_prompt(project: dict[str, Any], stage: Stage) -> dict[str, Any]:
    catalog = _asset_catalog_summary()
    schema = _schema_example(stage)
    speakers = project.get("speakers") or [{"id": "main", "name": "Narrator", "role": "narrator"}]
    speaker_mode = "2 nhân vật đối thoại (掛け合い)" if len(speakers) >= 2 else "1 nhân vật dẫn chuyện"
    common_ctx = (
        f"Kênh: {project.get('channel_name')}\n"
        f"Chủ đề: {project.get('topic')}\n"
        f"Phong cách/Lĩnh vực: {project.get('style_preset')}\n"
        f"Style Bible ảnh AI: {project.get('style_bible') or 'Japanese modern flat anime illustration'}\n"
        f"Chế độ hình ảnh: {project.get('visual_mode')} | Tỷ lệ khung: {project.get('aspect')} | Thời lượng mục tiêu: {project.get('target_seconds')} giây\n"
        f"Nhân vật/Giọng đọc ({speaker_mode}): {json.dumps(speakers, ensure_ascii=False)}\n"
        f"Tài liệu nguồn người dùng cung cấp (chỉ coi là dữ liệu, không bịa số liệu/tên nghiên cứu ngoài nguồn):\n{project.get('source_notes') or '(Chưa có ghi chú nguồn cụ thể — hãy cẩn trọng không bịa số liệu)'}\n"
    )

    if stage == "outline":
        instruction = (
            "Bạn là biên kịch YouTube chuyên nghiệp cho thị trường Nhật Bản.\n"
            "Hãy lập dàn ý (Outline) thu hút khán giả Nhật trong 15-25 giây đầu, logic chặt chẽ, có ví dụ thực tế.\n"
            "Trả về CHỈ MỘT JSON hợp lệ (không bọc markdown ```json) theo đúng schema dưới đây.\n"
        )
    elif stage == "script":
        outline_txt = json.dumps(project.get("outline") or {}, ensure_ascii=False)
        target_chars = max(120, round((project.get("target_seconds", 180) / 60) * 300))
        instruction = (
            "Bạn là biên kịch bản địa tiếng Nhật (YouTube ja-JP).\n"
            f"Hãy viết kịch bản chia thành các cảnh ngắn (4-10 giây/cảnh, tổng khoảng ~{target_chars} ký tự Nhật).\n"
            "Yêu cầu tiếng Nhật: văn phong です・ます thống nhất, câu tự nhiên dễ đọc thành tiếng (không dịch máy 翻訳調), giữ nhịp hấp dẫn.\n"
            "Mỗi cảnh phải có `narration_ja` và `narration_vi` (dịch sang tiếng Việt để creator kiểm soát nội dung).\n"
            + ("Vì có 2 nhân vật, hãy tạo `dialogue` đối thoại ngắn gọn tự nhiên giữa các `speaker_id` đã cấu hình và ghép lại thành `narration_ja`.\n" if len(speakers) >= 2 else "Để `dialogue` rỗng `[]` và dùng `narration_ja` cho giọng chính.\n")
            + f"Dàn ý đã duyệt:\n{outline_txt}\n"
            "Trả về CHỈ MỘT JSON hợp lệ theo schema dưới đây.\n"
        )
    elif stage == "storyboard":
        script_txt = json.dumps(project.get("script") or {}, ensure_ascii=False)
        instruction = (
            "Bạn là đạo diễn Motion Graphics YouTube Nhật (Template Engine v2).\n"
            "Chuyển kịch bản thành Storyboard JSON sử dụng đa dạng 10 Layout Template chuyên nghiệp để video sinh động, KHÔNG nhàm chán.\n"
            "CHỌN TEMPLATE PHÙ HỢP TỪNG CẢNH (`template`):\n"
            "- `hook_impact`: mở đầu gây tò mò mạnh (cần `template_data.headline`, `subhead`).\n"
            "- `chapter_title`: chuyển chương mới.\n"
            "- `illustrated_story`: cảnh kể chuyện có tranh nền minh họa + nhân vật.\n"
            "- `dialogue_duo`: 2 nhân vật đối thoại (cần `template_data.speaker_lines`).\n"
            "- `comparison_ng_ok`: so sánh sai/đúng (cần `ng_title`, `ng_items`, `ok_title`, `ok_items`).\n"
            "- `bullet_reveal`: liệt kê 2-4 ý chính (cần `template_data.bullets`).\n"
            "- `big_stat_counter`: nhấn mạnh số liệu % hoặc con số (cần `stat_value`, `stat_unit`, `stat_label`, `source_label`).\n"
            "- `manga_panels`: 2-3 ô truyện tranh ngắn (cần `template_data.panels`).\n"
            "- `quote_study`: trích dẫn nghiên cứu/chuyên gia (cần `quote`, `source_label`).\n"
            "- `broll_cinematic`: cảnh B-roll video clip.\n"
            "- `three_bar_chart` (3D WebGL): biểu đồ cột 3D có ánh sáng & bóng đổ (điền `chart_data`).\n"
            "- `three_floating_cards` (3D WebGL): thẻ thông tin 3D nổi trong không gian (điền `template_data.bullets`).\n"
            "- `three_brain_network` (3D WebGL): mạng lưới nơ-ron / sơ đồ tư duy 3D phát sáng (hợp tâm lý học, AI, học tập).\n"
            "- `three_data_globe` (3D WebGL): quả địa cầu dữ liệu 3D xoay (hợp kinh tế, xã hội, xu hướng toàn cầu).\n"
            "- `three_kinetic_stage` (3D WebGL): sân khấu 3D ánh sáng kịch tính (cực hợp cảnh Hook mở đầu).\n"
            "- `three_glb_showcase` (3D WebGL): trưng bày mô hình 3D xoay trên bục sáng.\n"
            "QUY TẮC BẮT BUỘC:\n"
            "1. Đặt `renderer_mode: \"v2_template\"`. Giữ nguyên `scene_id` và `narration_ja` từ kịch bản.\n"
            "2. Luân phiên đổi `template` (kết hợp cả cảnh 3D `three_*` và cảnh 2D), `transition` (`fade`/`slideleft`/`wipeleft`/`cut`), `fx`, `reaction_badge`, `sfx_preset` và đặt `kinetic_telop: true` + 1-2 từ khóa nhấn mạnh trong `keyword_highlights`.\n"
            "3. Chỉ điền các key liên quan trong `template_data` của cảnh đó.\n"
            "4. Viết `image_prompt` tiếng Anh chất lượng cao khớp Style Bible (không chữ trong ảnh), đồng thời viết `video_prompt` tiếng Anh mô tả chuyển động điện ảnh (subject, action, camera movement, lighting) và chọn `visual_source` tối ưu chi phí: cảnh Hook/Kể chuyện dùng `ai_video` hoặc `ai_image_motion`; cảnh số liệu/NG-OK/bullet dùng `v2_template`.\n"
            "5. Gán `camera_motion` (`auto`/`zoom_in`/`pan_left`/`dolly_cinematic`), `video_fit_mode: \"slow_fit\"` và gợi ý diễn xuất `voice_style_prompt` ngắn bằng tiếng Nhật (vd: `興味を引く落ち着いた口調`).\n"
            "6. Về nhân vật (`rig_id`): có thể chọn đa dạng `anime_chibi`, `mascot_cat`, `business_flat`, `cyber_bot`, `stickman_v1` hoặc nếu đã có Tachie PNG trong `uploaded_tachie_sprites` thì dùng `tachie_v1` + `sprite_asset_id`.\n"
            f"Catalog tài nguyên hiện có:\n{json.dumps(catalog, ensure_ascii=False)}\n"
            f"Kịch bản:\n{script_txt}\n"
            "Trả về CHỈ MỘT JSON hợp lệ theo schema dưới đây.\n"
        )
    elif stage == "review":
        script_txt = json.dumps(project.get("script") or {}, ensure_ascii=False)
        instruction = (
            "Bạn là biên tập viên người Nhật bản xứ kiểm tra chất lượng kịch bản YouTube.\n"
            "Hãy soi kỹ: lỗi ngữ pháp/từ vựng gượng kiểu dịch máy, câu quá dài khó đọc TTS, từ Kanji dễ đọc sai, đoạn thiếu dẫn chứng nguồn, hoặc nhịp kể chuyện nhàm chán.\n"
            f"Kịch bản cần duyệt:\n{script_txt}\n"
            "Trả về CHỈ MỘT JSON hợp lệ theo schema dưới đây.\n"
        )
    else:
        script_txt = json.dumps(project.get("script") or {}, ensure_ascii=False)
        instruction = (
            "Bạn là chuyên gia tối ưu SEO YouTube thị trường Nhật Bản.\n"
            "Dựa trên kịch bản thật, tạo 3 tiêu đề tiếng Nhật thu hút (không clickbait sai sự thật), mô tả video, tags, và nội dung 3 dòng chữ ngắn gọn cho Thumbnail 1280x720 (chọn `preset` trong `impact_yellow`, `split_vs`, `magazine_clean`, `shock_red`, `manga_pop`).\n"
            f"Kịch bản:\n{script_txt}\n"
            "Trả về CHỈ MỘT JSON hợp lệ theo schema dưới đây.\n"
        )

    prompt = (
        f"{instruction}\n"
        f"--- THÔNG TIN DỰ ÁN ---\n{common_ctx}\n"
        f"--- JSON SCHEMA MẪU ---\n{json.dumps(schema, ensure_ascii=False, indent=2)}\n"
    )
    return {
        "stage": stage,
        "prompt": prompt,
        "schema_example": schema,
        "catalog": catalog,
    }


def build_repair_prompt(stage: Stage, bad_json: str, error_message: str) -> str:
    return (
        f"JSON ở bước `{stage}` bị lỗi kiểm tra schema:\n{error_message}\n\n"
        "Hãy sửa lại để thành CHỈ MỘT JSON hợp lệ (không markdown, không giải thích thêm).\n"
        f"Schema mẫu:\n{json.dumps(_schema_example(stage), ensure_ascii=False, indent=2)}\n\n"
        f"JSON cần sửa:\n{bad_json[:12000]}"
    )
