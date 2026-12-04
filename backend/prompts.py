from __future__ import annotations

import json
from typing import Any, Literal

from backend.db import list_assets
from backend.scene_schema import Background, Emotion, Motion, PropId

Stage = Literal["outline", "script", "storyboard", "review", "seo"]

BUILTIN_BACKGROUNDS = list(Background.__args__)  # type: ignore[attr-defined]
BUILTIN_PROPS = list(PropId.__args__)  # type: ignore[attr-defined]
BUILTIN_MOTIONS = list(Motion.__args__)  # type: ignore[attr-defined]
BUILTIN_EMOTIONS = list(Emotion.__args__)  # type: ignore[attr-defined]


def _asset_catalog_summary() -> dict[str, Any]:
    assets = list_assets()
    return {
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
            "channel_name": "Tên kênh",
            "burn_subtitles": True,
            "scenes": [
                {
                    "scene_id": "s001",
                    "duration_frames": 180,
                    "title_ja": "1. Tiêu đề ngắn",
                    "narration_ja": "Lời thoại khớp chính xác kịch bản cảnh s001",
                    "narration_vi": "Bản dịch Việt",
                    "background_id": "office",
                    "background_asset_id": None,
                    "background_dim": 0.15,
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
                    "props": [
                        {"id": "laptop1", "asset_id": "laptop", "x": 0.72, "y": 0.6, "scale": 1.0, "reveal": 0.1}
                    ],
                    "events": [
                        {"target": "main", "action": "point", "at_ratio": 0.45}
                    ],
                    "camera": {"preset": "slow_zoom", "strength": 0.06},
                    "text": [
                        {"label": "キーワード", "x": 0.12, "y": 0.22, "reveal": 0.08}
                    ],
                    "chart_data": None,
                    "image_prompt": "Prompt tiếng Anh để người dùng tự gen ảnh nền bằng Midjourney/Flux/Gemini nếu muốn thay nền vẽ sẵn",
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
            f"Hãy viết kịch bản chia thành các cảnh ngắn (4-12 giây/cảnh, tổng khoảng ~{target_chars} ký tự Nhật).\n"
            "Yêu cầu tiếng Nhật: văn phong です・ます thống nhất, câu tự nhiên dễ đọc thành tiếng (không dịch máy 翻訳調), giữ nhịp hấp dẫn.\n"
            "Mỗi cảnh phải có `narration_ja` và `narration_vi` (dịch sang tiếng Việt để creator kiểm soát nội dung).\n"
            + ("Vì có 2 nhân vật, hãy tạo `dialogue` đối thoại ngắn gọn tự nhiên giữa các `speaker_id` đã cấu hình và ghép lại thành `narration_ja`.\n" if len(speakers) >= 2 else "Để `dialogue` rỗng `[]` và dùng `narration_ja` cho giọng chính.\n")
            + f"Dàn ý đã duyệt:\n{outline_txt}\n"
            "Trả về CHỈ MỘT JSON hợp lệ theo schema dưới đây.\n"
        )
    elif stage == "storyboard":
        script_txt = json.dumps(project.get("script") or {}, ensure_ascii=False)
        instruction = (
            "Bạn là đạo diễn hình ảnh Hybrid (Stickman 2D + Tachie 立ち絵 + ảnh nền AI + Telop truyền hình Nhật).\n"
            "Chuyển kịch bản dưới đây thành Storyboard JSON chuẩn để engine vẽ Canvas 30fps.\n"
            "QUY TẮC BẮT BUỘC:\n"
            "1. Giữ nguyên `scene_id` và `narration_ja` từ kịch bản.\n"
            "2. Chỉ sử dụng `background_id`, `asset_id` (prop), `motion`, `emotion`, `background_asset_id`, `sprite_asset_id` có trong Catalog bên dưới.\n"
            "3. Nếu scene phù hợp dùng Tachie đã upload trong `uploaded_tachie_sprites`, đặt `rig_id: \"tachie_v1\"` và `sprite_asset_id`; nếu dùng Stickman hoặc chưa có ảnh Tachie, dùng `rig_id: \"stickman_v1\"`.\n"
            "4. Mỗi cảnh viết thêm `image_prompt` tiếng Anh chất lượng cao (mô tả cảnh nền phù hợp để creator có thể tạo ảnh bằng AI nếu muốn).\n"
            "5. Nếu cảnh có so sánh số liệu, điền `chart_data` (không dùng prop `chart` nữa).\n"
            "6. Đảm bảo `x + travel` nằm trong `[0, 1]`, không trùng `id` trong cùng cảnh, `at_ratio` của các events không trùng cùng frame.\n"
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
            "Dựa trên kịch bản thật, tạo 3 tiêu đề tiếng Nhật thu hút (không clickbait sai sự thật), mô tả video, tags, và nội dung 3 dòng chữ ngắn gọn cho Thumbnail 1280x720.\n"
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
