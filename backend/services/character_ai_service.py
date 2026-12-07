from __future__ import annotations

import json
import re
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from backend.db import get_custom_character, get_project, list_custom_characters, update_project, upsert_custom_character
from backend.scene_schema import Demo
from backend.providers.ai_router import resolve_provider_for_role
from backend.providers.gemini import GeminiError


class CharacterAiError(RuntimeError):
    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.status_code = status_code


class CharacterDesignSchema(BaseModel):
    model_config = ConfigDict(extra="ignore")

    name: str = Field(min_length=1, max_length=80)
    archetype: str = Field(default="anime_chibi", max_length=40)
    hair_style: str = Field(default="bob", max_length=30)
    hair_color: str = Field(default="#1E293B", pattern=r"^#[0-9A-Fa-f]{6}$")
    skin_color: str = Field(default="#FFE4D1", pattern=r"^#[0-9A-Fa-f]{6}$")
    outfit_style: str = Field(default="blazer", max_length=40)
    outfit_color: str = Field(default="#2563EB", pattern=r"^#[0-9A-Fa-f]{6}$")
    accent_color: str = Field(default="#F5C518", pattern=r"^#[0-9A-Fa-f]{6}$")
    eye_color: str = Field(default="#1E3A8A", pattern=r"^#[0-9A-Fa-f]{6}$")
    eye_style: str = Field(default="anime", max_length=20)
    facial_detail: str = Field(default="blush", max_length=30)
    accessory: str = Field(default="none", max_length=30)
    hand_prop: str = Field(default="none", max_length=30)
    species: str = Field(default="cat", max_length=20)
    recommended_voice: str = Field(default="ja-JP-KeitaNeural", max_length=80)
    persona_bio: str = Field(default="", max_length=400)
    speech_style: str = Field(default="丁寧なです・ます解説調", max_length=160)
    catchphrase_ja: str = Field(default="", max_length=120)


class CustomSvgRigPartsSchema(BaseModel):
    model_config = ConfigDict(extra="ignore")

    back: str = Field(default="", max_length=4000)
    body: str = Field(min_length=4, max_length=6000)
    arm_left: str = Field(default="", max_length=3000)
    arm_right: str = Field(default="", max_length=3000)
    head: str = Field(min_length=4, max_length=6000)
    eyes_open: str = Field(default="", max_length=3000)
    eyes_blink: str = Field(default="", max_length=3000)
    mouth_closed: str = Field(default="", max_length=2000)
    mouth_open: str = Field(default="", max_length=2000)
    prop: str = Field(default="", max_length=3000)


class CustomSvgCharacterSchema(BaseModel):
    model_config = ConfigDict(extra="ignore")

    name: str = Field(min_length=1, max_length=80)
    persona_bio: str = Field(default="", max_length=400)
    speech_style: str = Field(default="親しみやすい解説口調", max_length=160)
    catchphrase_ja: str = Field(default="", max_length=120)
    recommended_voice: str = Field(default="ja-JP-NanamiNeural", max_length=80)
    accent_color: str = Field(default="#F5C518", pattern=r"^#[0-9A-Fa-f]{6}$")
    svg_parts: CustomSvgRigPartsSchema


_FORBIDDEN_SVG_BLOCKS = [
    re.compile(r"<\s*script\b[^>]*>.*?<\s*/\s*script\s*>", re.IGNORECASE | re.DOTALL),
    re.compile(r"<\s*foreignObject\b[^>]*>.*?<\s*/\s*foreignObject\s*>", re.IGNORECASE | re.DOTALL),
    re.compile(r"<\s*iframe\b[^>]*>.*?<\s*/\s*iframe\s*>", re.IGNORECASE | re.DOTALL),
    re.compile(r"<\s*(?:script|foreignObject|iframe|object|embed)\b[^>]*/>", re.IGNORECASE),
]
_FORBIDDEN_ATTRS = [
    re.compile(r"""\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)""", re.IGNORECASE),
    re.compile(r"""javascript\s*:""", re.IGNORECASE),
    re.compile(r"""(?:xlink:)?href\s*=\s*(?:"\s*https?:|'\s*https?:)""", re.IGNORECASE),
]


def sanitize_svg_fragment(svg: str) -> str:
    cleaned = str(svg or "").strip()
    for pat in _FORBIDDEN_SVG_BLOCKS:
        cleaned = pat.sub("", cleaned)
    for pat in _FORBIDDEN_ATTRS:
        cleaned = pat.sub("", cleaned)
    return cleaned


def _sanitize_parts(parts: dict[str, Any]) -> dict[str, str]:
    keys = (
        "back", "body", "arm_left", "arm_right", "head",
        "eyes_open", "eyes_blink", "mouth_closed", "mouth_open", "prop",
    )
    return {k: sanitize_svg_fragment(str(parts.get(k) or "")) for k in keys}


def design_character_with_ai(
    *,
    prompt: str,
    preferred_archetype: str = "auto",
    save: bool = False,
    bypass_cache: bool = False,
    provider: Any | None = None,
) -> dict[str, Any]:
    desc = prompt.strip()
    if not desc:
        raise CharacterAiError("Hãy nhập mô tả nhân vật để AI thiết kế.", status_code=400)

    active_provider = provider or resolve_provider_for_role("script")
    arch_hint = (
        f"- Ưu tiên archetype `{preferred_archetype}`.\n"
        if preferred_archetype and preferred_archetype != "auto"
        else "- Chọn archetype phù hợp nhất trong: `vtuber_anime` (Anime VTuber 2.5D thanh lịch), `sensei_scholar` (Giáo sư/Bác sĩ trí thức), `anime_chibi`, `mascot_cat`, `business_flat`, `cyber_bot`.\n"
    )
    full_prompt = (
        "Bạn là Giám đốc Thiết kế Nhân vật YouTube (Nhật Bản).\n"
        "Từ mô tả dưới đây, hãy thiết kế nhân vật có hồn, trang phục nghề nghiệp, đạo cụ cầm tay, giọng Edge TTS tiếng Nhật phù hợp và tính cách phát ngôn nhất quán.\n"
        f"{arch_hint}"
        "- `hair_style`: chọn 1 trong `bob`, `long`, `short`, `ponytail`, `spiky`, `twintails`, `wavy_lob`, `parted_sensei`, `none`.\n"
        "- `outfit_style`: chọn 1 trong `casual`, `cardigan`, `blazer`, `lab_coat`, `suit`, `hoodie`, `seifuku`, `kimono`, `apron`, `astronaut`, `detective`.\n"
        "- `hand_prop`: chọn 1 trong `none`, `pointer`, `coffee`, `flask`, `magnifier`, `book`, `clipboard`, `mic`, `tablet`, `phone`, `stopwatch`.\n"
        "- `accessory`: chọn 1 trong `none`, `glasses`, `headphones`, `tie`, `bowtie`, `ribbon`, `hat`.\n"
        "- `recommended_voice`: chọn 1 trong `ja-JP-KeitaNeural`, `ja-JP-NanamiNeural`, `ja-JP-DaichiNeural`, `ja-JP-ShioriNeural`, `ja-JP-MayuNeural`, `ja-JP-NaokiNeural`, `ja-JP-AoiNeural`.\n"
        f"\nMô tả nhân vật:\n{desc}\n\n"
        "Trả về CHỈ MỘT JSON hợp lệ khớp CharacterDesignSchema."
    )
    try:
        res = active_provider.generate_structured(
            stage="script",
            prompt=full_prompt,
            schema_cls=CharacterDesignSchema,
            bypass_cache=bypass_cache,
        )
    except GeminiError as exc:
        raise CharacterAiError(str(exc), status_code=exc.status_code) from exc

    data = dict(res["data"])
    arch = data.get("archetype") or "vtuber_anime"
    if arch not in ("vtuber_anime", "sensei_scholar", "anime_chibi", "mascot_cat", "business_flat", "cyber_bot", "stickman_v1"):
        arch = "vtuber_anime"
    cfg = {
        "archetype": arch,
        "hair_style": data.get("hair_style", "bob"),
        "hair_color": data.get("hair_color", "#1E293B"),
        "skin_color": data.get("skin_color", "#FFE4D1"),
        "outfit_style": data.get("outfit_style", "blazer"),
        "outfit_color": data.get("outfit_color", "#2563EB"),
        "accent_color": data.get("accent_color", "#F5C518"),
        "eye_color": data.get("eye_color", "#1E3A8A"),
        "eye_style": data.get("eye_style", "anime"),
        "facial_detail": data.get("facial_detail", "blush"),
        "accessory": data.get("accessory", "none"),
        "hand_prop": data.get("hand_prop", "none"),
        "species": data.get("species", "cat"),
        "recommended_voice": data.get("recommended_voice", "ja-JP-KeitaNeural"),
        "persona_bio": data.get("persona_bio", ""),
        "speech_style": data.get("speech_style", ""),
        "catchphrase_ja": data.get("catchphrase_ja", ""),
    }
    saved_char = None
    if save:
        saved_char = upsert_custom_character({"name": data["name"], "archetype": arch, "config": cfg})

    return {
        "name": data["name"],
        "archetype": arch,
        "config": cfg,
        "character": saved_char,
        "model": res.get("model", ""),
    }


def generate_svg_rig_character_with_ai(
    *,
    prompt: str,
    name: str = "",
    save: bool = False,
    bypass_cache: bool = False,
    provider: Any | None = None,
) -> dict[str, Any]:
    desc = prompt.strip()
    if not desc:
        raise CharacterAiError("Hãy mô tả nhân vật độc bản bạn muốn AI tự vẽ SVG.", status_code=400)

    active_provider = provider or resolve_provider_for_role("code_scene")
    full_prompt = (
        "Bạn là Họa sĩ Vector SVG chuyên vẽ nhân vật hoạt hình cho YouTube Motion Graphics.\n"
        "Hãy vẽ MỘT nhân vật tách 10 lớp SVG tương thích trực tiếp với hệ tọa độ viewBox=`-130 -150 260 360` (tâm đầu quanh `0,-58`, thân từ `y=0` đến `y=130`, tay trái quanh `x=-45`, tay phải quanh `x=45`).\n"
        "TUYỆT ĐỐI KHÔNG dùng `<script>`, `<foreignObject>`, `onload/onerror`, hay link `http`.\n"
        "Mỗi trường trong `svg_parts` CHỈ chứa các thẻ SVG (`<path>`, `<circle>`, `<ellipse>`, `<rect>`, `<polygon>`), có nét viền `#0F172A` rõ đẹp.\n"
        f"- Tên gợi ý: {name or '(tự đặt)'}\n"
        f"- Mô tả nhân vật:\n{desc}\n\n"
        "Trả về CHỈ MỘT JSON hợp lệ khớp CustomSvgCharacterSchema."
    )
    try:
        res = active_provider.generate_structured(
            stage="storyboard",
            prompt=full_prompt,
            schema_cls=CustomSvgCharacterSchema,
            bypass_cache=bypass_cache,
        )
    except GeminiError as exc:
        raise CharacterAiError(str(exc), status_code=exc.status_code) from exc

    data = dict(res["data"])
    final_name = (name.strip() or data.get("name") or "AI SVG Character")[:80]
    parts = _sanitize_parts(data.get("svg_parts") or {})
    if not parts.get("body") or not parts.get("head"):
        raise CharacterAiError("SVG do AI tạo thiếu phần thân hoặc đầu hợp lệ.", status_code=422)

    cfg = {
        "archetype": "ai_svg_rig",
        "accent_color": data.get("accent_color", "#F5C518"),
        "recommended_voice": data.get("recommended_voice", "ja-JP-NanamiNeural"),
        "persona_bio": data.get("persona_bio", ""),
        "speech_style": data.get("speech_style", ""),
        "catchphrase_ja": data.get("catchphrase_ja", ""),
        "custom_svg_parts": parts,
    }
    saved_char = None
    if save:
        saved_char = upsert_custom_character({"name": final_name, "archetype": "ai_svg_rig", "config": cfg})

    return {
        "name": final_name,
        "archetype": "ai_svg_rig",
        "config": cfg,
        "character": saved_char,
        "model": res.get("model", ""),
    }


def refine_character_with_ai(
    *,
    char_id: str,
    instruction: str,
    provider: Any | None = None,
) -> dict[str, Any]:
    existing = get_custom_character(char_id)
    if not existing:
        raise CharacterAiError("Không tìm thấy nhân vật.", status_code=404)
    instr = instruction.strip()
    if not instr:
        raise CharacterAiError("Hãy nhập yêu cầu chỉnh sửa nhân vật.", status_code=400)

    cfg = dict(existing.get("config") or {})
    if existing.get("archetype") == "ai_svg_rig" or cfg.get("custom_svg_parts"):
        active_provider = provider or resolve_provider_for_role("code_scene")
        prompt = (
            "Chỉnh sửa bộ phận SVG nhân vật dưới đây theo đúng yêu cầu của creator (giữ nguyên viewBox `-130 -150 260 360`, không dùng script).\n"
            f"Cấu hình hiện tại:\n{json.dumps(existing, ensure_ascii=False)}\n"
            f"Yêu cầu sửa:\n{instr}\n"
            "Trả về CHỈ MỘT JSON hợp lệ khớp CustomSvgCharacterSchema."
        )
        res = active_provider.generate_structured(stage="storyboard", prompt=prompt, schema_cls=CustomSvgCharacterSchema)
        data = dict(res["data"])
        next_cfg = {
            **cfg,
            "archetype": "ai_svg_rig",
            "accent_color": data.get("accent_color", cfg.get("accent_color", "#F5C518")),
            "recommended_voice": data.get("recommended_voice", cfg.get("recommended_voice", "ja-JP-NanamiNeural")),
            "persona_bio": data.get("persona_bio", cfg.get("persona_bio", "")),
            "speech_style": data.get("speech_style", cfg.get("speech_style", "")),
            "catchphrase_ja": data.get("catchphrase_ja", cfg.get("catchphrase_ja", "")),
            "custom_svg_parts": _sanitize_parts(data.get("svg_parts") or {}),
        }
        updated = upsert_custom_character({"id": char_id, "name": data.get("name") or existing["name"], "archetype": "ai_svg_rig", "config": next_cfg})
        return {"character": updated, "model": res.get("model", "")}

    active_provider = provider or resolve_provider_for_role("script")
    prompt = (
        "Chỉnh sửa cấu hình ngoại hình & tính cách nhân vật dưới đây theo yêu cầu creator.\n"
        f"Hiện tại:\n{json.dumps(existing, ensure_ascii=False)}\n"
        f"Yêu cầu sửa:\n{instr}\n"
        "Trả về CHỈ MỘT JSON hợp lệ khớp CharacterDesignSchema."
    )
    res = active_provider.generate_structured(stage="script", prompt=prompt, schema_cls=CharacterDesignSchema)
    data = dict(res["data"])
    arch = data.get("archetype") or existing["archetype"]
    next_cfg = {
        **cfg,
        "archetype": arch,
        "hair_style": data.get("hair_style", cfg.get("hair_style", "bob")),
        "hair_color": data.get("hair_color", cfg.get("hair_color", "#1E293B")),
        "skin_color": data.get("skin_color", cfg.get("skin_color", "#FFE4D1")),
        "outfit_style": data.get("outfit_style", cfg.get("outfit_style", "blazer")),
        "outfit_color": data.get("outfit_color", cfg.get("outfit_color", "#2563EB")),
        "accent_color": data.get("accent_color", cfg.get("accent_color", "#F5C518")),
        "eye_color": data.get("eye_color", cfg.get("eye_color", "#1E3A8A")),
        "eye_style": data.get("eye_style", cfg.get("eye_style", "anime")),
        "facial_detail": data.get("facial_detail", cfg.get("facial_detail", "blush")),
        "accessory": data.get("accessory", cfg.get("accessory", "none")),
        "hand_prop": data.get("hand_prop", cfg.get("hand_prop", "none")),
        "species": data.get("species", cfg.get("species", "cat")),
        "recommended_voice": data.get("recommended_voice", cfg.get("recommended_voice", "ja-JP-KeitaNeural")),
        "persona_bio": data.get("persona_bio", cfg.get("persona_bio", "")),
        "speech_style": data.get("speech_style", cfg.get("speech_style", "")),
        "catchphrase_ja": data.get("catchphrase_ja", cfg.get("catchphrase_ja", "")),
    }
    updated = upsert_custom_character({"id": char_id, "name": data.get("name") or existing["name"], "archetype": arch, "config": next_cfg})
    return {"character": updated, "model": res.get("model", "")}


def auto_cast_characters_for_project(project_id: str, provider: Any | None = None) -> dict[str, Any]:
    project = get_project(project_id)
    if not project:
        raise CharacterAiError("Không tìm thấy dự án.", status_code=404)
    topic = f"{project.get('title', '')} — {project.get('topic', '')}"
    story_style = project.get("story_style", "science_explainer")
    host_desc = (
        f"Host chính cho kênh chủ đề: {topic}. Phong cách {story_style}. "
        "Tạo nhân vật trí thức gần gũi mặc áo blouse hoặc blazer, cầm que chỉ hoặc kính lúp."
    )
    res = design_character_with_ai(prompt=host_desc, preferred_archetype="vtuber_anime", save=True, provider=provider)
    return {"project_id": project_id, "cast": [res["character"]], "model": res.get("model", "")}


EDGE_VOICE_LABELS: dict[str, str] = {
    "ja-JP-NanamiNeural": "Edge Nanami (Nữ Nhật · Sáng rõ)",
    "ja-JP-KeitaNeural": "Edge Keita (Nam Nhật · Trầm ấm)",
    "ja-JP-ShioriNeural": "Edge Shiori (Nữ Nhật · Dịu dàng)",
    "ja-JP-DaichiNeural": "Edge Daichi (Nam Nhật · Chuyên gia)",
    "ja-JP-MayuNeural": "Edge Mayu (Nữ Nhật · Trẻ trung)",
    "ja-JP-NaokiNeural": "Edge Naoki (Nam Nhật · Năng động)",
    "ja-JP-AoiNeural": "Edge Aoi (Nữ Nhật · Thanh lịch)",
}


def build_speakers_from_cast(
    host_character_id: str | None,
    cohost_character_id: str | None = None,
    *,
    dialogue_mode: str = "single",
    voice_mode: str = "edge_tts",
) -> list[dict[str, Any]]:
    is_macos = voice_mode == "macos_say"
    roster = {c["id"]: c for c in list_custom_characters()}
    host_char = roster.get(host_character_id or "") or roster.get("char_vtuber_aoi")
    cohost_char = roster.get(cohost_character_id or "") if (cohost_character_id or dialogue_mode == "duo") else None
    if dialogue_mode == "duo" and not cohost_char:
        # Pick a contrasting second character automatically
        for fallback_id in ("char_student_hinata", "char_neko_sensei", "char_scholar_ren", "char_shiba_maru"):
            if fallback_id in roster and (not host_char or fallback_id != host_char["id"]):
                cohost_char = roster[fallback_id]
                break

    def _make_speaker(slot_id: str, role: str, ch_obj: dict[str, Any] | None, idx: int) -> dict[str, Any]:
        cfg = (ch_obj.get("config") or {}) if ch_obj else {}
        raw_name = (ch_obj.get("name") if ch_obj else ("ケンジ" if idx == 0 else "ミサキ")) or "Host"
        short_name = raw_name.split("(")[0].strip()[:40] or raw_name[:40]
        rec_voice = str(cfg.get("recommended_voice") or ("ja-JP-NanamiNeural" if idx == 0 else "ja-JP-KeitaNeural"))
        if is_macos:
            v_name = "Kyoko" if idx == 0 else "Eddy (Japanese (Japan))"
            v_label = f"macOS {v_name} (Offline)"
        else:
            v_name = rec_voice if rec_voice.startswith("ja-JP-") else ("ja-JP-NanamiNeural" if idx == 0 else "ja-JP-KeitaNeural")
            v_label = EDGE_VOICE_LABELS.get(v_name, f"Edge Neural ({v_name})")
        return {
            "id": slot_id,
            "name": short_name,
            "role": role,
            "engine": "macos_say" if is_macos else "edge_tts",
            "style_id": 3 if idx == 0 else 2,
            "voice_name": v_name,
            "speaker_label": v_label,
            "speed": 1.0,
            "pitch": 0.0,
            "intonation": 1.0,
            "volume": 1.0,
            "default_sprite_asset_id": cfg.get("sprite_asset_id"),
            "custom_character_id": ch_obj["id"] if ch_obj else None,
            "render_style": cfg.get("render_style") if cfg.get("render_style") in ("2d", "3d") else None,
        }

    has_duo = bool(cohost_char) or dialogue_mode == "duo"
    speakers = [_make_speaker("main", "host" if has_duo else "narrator", host_char, 0)]
    if has_duo:
        speakers.append(_make_speaker("assistant", "assistant", cohost_char, 1))
    return speakers


def make_scene_character_from_custom(
    custom_char: dict[str, Any],
    *,
    speaker_id: str = "main",
    x: float = 0.76,
    y: float = 0.68,
    facing: str = "left",
    scale: float = 1.04,
    render_style: str | None = None,
) -> dict[str, Any]:
    cfg = dict(custom_char.get("config") or {})
    cfg["archetype"] = custom_char.get("archetype") or cfg.get("archetype") or "vtuber_anime"
    resolved_style = render_style if render_style in ("2d", "3d") else (cfg.get("render_style") if cfg.get("render_style") in ("2d", "3d") else None)
    if resolved_style:
        cfg["render_style"] = resolved_style
    return {
        "id": speaker_id,
        "rig_id": "custom_avatar",
        "custom_character_id": custom_char["id"],
        "avatar_config": cfg,
        "sprite_asset_id": cfg.get("sprite_asset_id"),
        "blink_asset_id": cfg.get("blink_asset_id"),
        "mouth_open_asset_id": cfg.get("mouth_open_asset_id"),
        "expression_sprites": cfg.get("expression_sprites"),
        "speaker_id": speaker_id,
        "x": x,
        "y": y,
        "scale": scale,
        "facing": facing,
        "motion": "point_board",
        "accessory": "none",
        "travel": 0.0,
        "emotion": "neutral",
        "render_style": resolved_style,
    }


def apply_cast_to_project(
    project_id: str,
    *,
    host_character_id: str,
    cohost_character_id: str | None = None,
    voice_mode: str = "edge_tts",
    render_style: str | None = None,
) -> dict[str, Any]:
    project = get_project(project_id)
    if not project:
        raise CharacterAiError("Không tìm thấy dự án.", status_code=404)
    host_char = get_custom_character(host_character_id)
    if not host_char:
        raise CharacterAiError("Không tìm thấy nhân vật chính đã chọn.", status_code=404)
    cohost_char = get_custom_character(cohost_character_id) if cohost_character_id else None

    speakers = build_speakers_from_cast(
        host_character_id,
        cohost_character_id,
        dialogue_mode="duo" if cohost_char else "single",
        voice_mode=voice_mode,
    )
    if render_style in ("2d", "3d"):
        for sp in speakers:
            sp["render_style"] = render_style
    patch: dict[str, Any] = {"speakers": speakers}

    storyboard = project.get("storyboard")
    updated_scenes = 0
    if storyboard and storyboard.get("scenes"):
        sb = Demo.model_validate(storyboard).model_dump()
        for idx, sc in enumerate(sb["scenes"]):
            old_chars = sc.get("characters") or []
            on_right = (idx % 2 == 0) or sc.get("template") in {"documentary_evidence_card", "visual_example_split"}
            if cohost_char and (len(old_chars) >= 2 or sc.get("template") == "dialogue_duo" or len(sc.get("dialogue") or []) >= 2):
                c0 = make_scene_character_from_custom(host_char, speaker_id="main", x=0.25, y=0.68, facing="right", scale=1.02, render_style=render_style)
                c1 = make_scene_character_from_custom(cohost_char, speaker_id="assistant", x=0.75, y=0.68, facing="left", scale=1.02, render_style=render_style)
                if old_chars:
                    c0["motion"] = old_chars[0].get("motion") or "talk"
                    c0["enter_motion"] = old_chars[0].get("enter_motion") or "slide_left"
                    c0["aura"] = old_chars[0].get("aura") or "none"
                if len(old_chars) >= 2:
                    c1["motion"] = old_chars[1].get("motion") or "nod"
                    c1["enter_motion"] = old_chars[1].get("enter_motion") or "slide_right"
                    c1["aura"] = old_chars[1].get("aura") or "none"
                sc["characters"] = [c0, c1]
                sc["events"] = [e for e in (sc.get("events") or []) if e.get("target") in {"main", "assistant"}]
            else:
                if not cohost_char and sc.get("template") == "dialogue_duo":
                    sc["template"] = "case_story_spotlight"
                prev0 = old_chars[0] if old_chars else {}
                x_pos = float(prev0.get("x") or (0.76 if on_right else 0.24))
                facing_dir = prev0.get("facing") or ("left" if x_pos >= 0.5 else "right")
                c0 = make_scene_character_from_custom(
                    host_char,
                    speaker_id="main",
                    x=max(0.12, min(0.88, x_pos)),
                    y=float(prev0.get("y") or 0.68),
                    facing=facing_dir,
                    scale=float(prev0.get("scale") or 1.04),
                    render_style=render_style,
                )
                if prev0.get("motion"):
                    c0["motion"] = prev0["motion"]
                if prev0.get("enter_motion"):
                    c0["enter_motion"] = prev0["enter_motion"]
                if prev0.get("aura"):
                    c0["aura"] = prev0["aura"]
                if prev0.get("emotion"):
                    c0["emotion"] = prev0["emotion"]
                sc["characters"] = [c0]
                sc["events"] = [e for e in (sc.get("events") or []) if e.get("target") == "main"]
            updated_scenes += 1
        patch["storyboard"] = Demo.model_validate(sb).model_dump()

    updated = update_project(project_id, patch)
    return {
        "project": updated,
        "host": host_char,
        "cohost": cohost_char,
        "updated_scenes": updated_scenes,
    }
