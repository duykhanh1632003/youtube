from __future__ import annotations

import re
from typing import Any, Literal

from backend.pipeline_schemas import CustomSceneCodeSchema
from backend.prompts import Stage
from backend.providers.ai_router import resolve_provider_for_role
from backend.providers.gemini import GeminiError
from backend.db import get_project, update_project

CustomMode = Literal["html", "three"]

FORBIDDEN_CODE_PATTERNS: tuple[tuple[str, str], ...] = (
    (r"\bfetch\s*\(", "fetch()"),
    (r"\bXMLHttpRequest\b", "XMLHttpRequest"),
    (r"\bWebSocket\b", "WebSocket"),
    (r"\bwindow\s*\.\s*location", "window.location"),
    (r"\bdocument\s*\.\s*cookie", "document.cookie"),
    (r"\blocalStorage\b", "localStorage"),
    (r"\bsessionStorage\b", "sessionStorage"),
    (r"\bindexedDB\b", "indexedDB"),
    (r"\beval\s*\(", "eval()"),
    (r"\bnew\s+Function\b", "new Function"),
    (r"\bimport\s*\(", "dynamic import()"),
    (r"<\s*script\b", "<script>"),
    (r"\bonerror\s*=", "onerror="),
    (r"\bonload\s*=", "onload="),
    (r"javascript\s*:", "javascript:"),
    (r"\brequire\s*\(", "require()"),
    (r"\bprocess\s*\.", "process."),
)

DEFAULT_HTML_CUSTOM_CODE = """// ctx = { frame, fps, progress, w, h, scene, pal, spring, interpolate, easeOutCubic, easeOutBack, escapeHtml }
const s1 = easeOutBack(spring(frame, fps, 2, 175, 14));
const s2 = easeOutCubic(spring(frame, fps, 12, 160, 16));
const pulse = (0.5 + 0.5 * Math.sin(progress * Math.PI * 4)).toFixed(2);
const title = escapeHtml(scene.title_ja || scene.narration_ja.slice(0, 32));
const highlights = (scene.keyword_highlights && scene.keyword_highlights.length)
  ? scene.keyword_highlights
  : ['KEY INSIGHT', 'STEP 01', 'PRO LEVEL'];
return `
  <div style="position:absolute; inset:0; background:radial-gradient(circle at 22% 20%, #1E293B 0%, #090D16 70%); display:flex; align-items:center; justify-content:center; padding:88px;">
    <div style="width:100%; max-width:1420px; border:3px solid ${pal.accent}; border-radius:28px; padding:54px; background:rgba(15,23,42,0.88); box-shadow:0 24px 70px rgba(0,0,0,0.55); transform:scale(${(0.9 + 0.1 * s1).toFixed(3)});">
      <div style="display:inline-block; background:${pal.accent}; color:#111111; font-weight:900; font-size:24px; padding:6px 18px; border-radius:999px; letter-spacing:1px;">CUSTOM CODE SCENE · ${(progress * 100).toFixed(0)}%</div>
      <div style="margin-top:26px; font-size:56px; font-weight:900; line-height:1.3; color:#F8FAFC;">${title}</div>
      <div style="margin-top:28px; display:flex; flex-wrap:wrap; gap:14px; opacity:${s2.toFixed(2)};">
        ${highlights.slice(0, 4).map((tag, i) => `<span style="background:rgba(56,189,248,${i === 0 ? 0.25 : 0.14}); border:2px solid #38BDF8; color:#E0F2FE; padding:10px 22px; border-radius:14px; font-size:28px; font-weight:800;">0${i + 1} · ${escapeHtml(String(tag))}</span>`).join('')}
      </div>
      <div style="margin-top:34px; height:10px; background:#1E293B; border-radius:999px; overflow:hidden;">
        <div style="width:${(progress * 100).toFixed(1)}%; height:100%; background:linear-gradient(90deg, ${pal.accent}, #38BDF8); opacity:${0.75 + 0.25 * Number(pulse)};"></div>
      </div>
    </div>
  </div>
`;"""

DEFAULT_THREE_CUSTOM_CODE = """// ctx = { THREE, root, camera, frame, fps, t, progress, width, height, palette, sceneData, spring, interpolate, easeOutBack }
const s = easeOutBack(spring(frame, fps, 0, 170, 14));
const ring = new THREE.Mesh(
  new THREE.TorusKnotGeometry(1.15, 0.34, 108, 22),
  new THREE.MeshStandardMaterial({
    color: palette.accent || '#F5C518',
    emissive: palette.accent || '#F5C518',
    emissiveIntensity: 0.28,
    metalness: 0.82,
    roughness: 0.16,
  })
);
ring.scale.setScalar(Math.max(0.05, s));
ring.rotation.y = t * 0.95;
ring.rotation.x = Math.sin(t * 0.6) * 0.35;
root.add(ring);

for (let i = 0; i < 6; i++) {
  const angle = t * 0.8 + (i * Math.PI * 2) / 6;
  const orb = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.24, 0),
    new THREE.MeshStandardMaterial({ color: '#38BDF8', emissive: '#0284C7', emissiveIntensity: 0.4, metalness: 0.7, roughness: 0.2 })
  );
  orb.position.set(Math.cos(angle) * 2.9, Math.sin(t * 1.4 + i) * 0.65, Math.sin(angle) * 2.9);
  orb.rotation.y = t * 1.6;
  root.add(orb);
}"""


class CodeSceneError(RuntimeError):
    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.status_code = status_code


def validate_custom_scene_code(code: str, mode: CustomMode = "html") -> str:
    cleaned = (code or "").strip()
    if not cleaned:
        raise CodeSceneError("Code của cảnh tùy chỉnh đang trống.", status_code=400)
    if len(cleaned) > 16000:
        raise CodeSceneError("Code cảnh tùy chỉnh vượt quá giới hạn 16,000 ký tự.", status_code=400)
    for pattern, label in FORBIDDEN_CODE_PATTERNS:
        if re.search(pattern, cleaned, re.IGNORECASE):
            raise CodeSceneError(
                f"Code chứa API không được phép trong sandbox ({label}). Chỉ dùng HTML/CSS/SVG hoặc Three.js thuần.",
                status_code=400,
            )
    if mode == "three" and "root" not in cleaned:
        raise CodeSceneError(
            "Three.js custom scene cần gắn mesh vào `root.add(...)` để hiển thị.",
            status_code=400,
        )
    return cleaned


def build_code_scene_prompt(
    project: dict[str, Any],
    scene: dict[str, Any],
    mode: CustomMode,
    instruction: str = "",
) -> str:
    storyboard = project.get("storyboard") or {}
    palette = storyboard.get("palette") or {"background": "#FFFFFF", "ink": "#111111", "accent": "#F5C518", "muted": "#9A9A9A"}
    aspect = storyboard.get("aspect", "16:9")
    fps = storyboard.get("fps", 30)
    duration_frames = scene.get("duration_frames", 120)

    if mode == "html":
        runtime_spec = (
            "Hãy viết THÂN HÀM JavaScript (không bọc `export`, không dùng `<script>`, không dùng `fetch`/`eval`/`new Function`/`localStorage`) nhận object `ctx` gồm:\n"
            "`{ frame, fps, progress, w, h, scene, pal, spring, interpolate, easeOutCubic, easeOutBack, escapeHtml }`\n"
            "và `return` MỘT chuỗi HTML/SVG `div` full-bleed (`position:absolute; inset:0; overflow:hidden;`) với chuyển động mượt tính theo `frame` / `progress` (0 -> 1).\n"
            "Gợi ý helper: `spring(frame, fps, delayFrames, stiffness, damping)`, `interpolate(progress, [0, 1], [from, to])`, `escapeHtml(text)`."
        )
    else:
        runtime_spec = (
            "Hãy viết THÂN HÀM JavaScript Three.js (chỉ dùng `THREE` & `ctx`, không dùng `<script>`, không `import`, không `fetch`/`eval`) nhận object `ctx` gồm:\n"
            "`{ THREE, root, camera, frame, fps, t, progress, width, height, palette, sceneData, spring, interpolate, easeOutBack }`\n"
            "Tạo hình khối 3D / biểu đồ / sơ đồ mạng / chuyển động theo `frame`, `t`, `progress` và gắn vào `root.add(...)`. Luôn dùng `Math.max(0.02, ...)` cho `scale`."
        )

    return (
        "Bạn là Creative Motion Developer chuyên dựng scene Remotion / Three.js đẳng cấp editorial cho YouTube Nhật Bản.\n"
        f"Hãy tạo 1 `custom_code` chế độ `{mode}` cho phân cảnh dưới đây.\n\n"
        f"{runtime_spec}\n\n"
        f"Thông tin cảnh:\n"
        f"- Tiêu đề cảnh (`title_ja`): {scene.get('title_ja') or ''}\n"
        f"- Lời thoại tiếng Nhật (`narration_ja`): {scene.get('narration_ja') or ''}\n"
        f"- Nghĩa tiếng Việt (`narration_vi`): {scene.get('narration_vi') or ''}\n"
        f"- Khổ khung hình: {aspect} | FPS: {fps} | Tổng frame: {duration_frames}\n"
        f"- Bảng màu palette: {palette}\n"
        + (f"- Yêu cầu thiết kế từ creator: {instruction.strip()}\n" if instruction.strip() else "")
        + "\nTrả về CHỈ MỘT JSON khớp schema:\n"
        "{\n"
        '  "title_ja": "Tiêu đề ngắn tiếng Nhật",\n'
        f'  "mode": "{mode}",\n'
        '  "summary_vi": "Mô tả ngắn hiệu ứng hình ảnh đã code",\n'
        '  "custom_code": "const s = ...; return `<div>...</div>`;",\n'
        '  "keyword_highlights": ["từ khóa 1", "từ khóa 2"]\n'
        "}\n"
    )


def generate_custom_scene_code(
    *,
    project_id: str,
    scene_id: str,
    mode: CustomMode = "html",
    instruction: str = "",
    bypass_cache: bool = False,
    provider: Any | None = None,
) -> dict[str, Any]:
    project = get_project(project_id)
    if not project:
        raise CodeSceneError("Không tìm thấy dự án.", status_code=404)
    storyboard = project.get("storyboard")
    if not storyboard or not storyboard.get("scenes"):
        raise CodeSceneError("Dự án chưa có storyboard.", status_code=400)

    target_idx = -1
    for i, sc in enumerate(storyboard["scenes"]):
        if sc.get("scene_id") == scene_id:
            target_idx = i
            break
    if target_idx < 0:
        raise CodeSceneError(f"Không tìm thấy cảnh `{scene_id}`.", status_code=404)

    scene = storyboard["scenes"][target_idx]
    prompt = build_code_scene_prompt(project, scene, mode, instruction=instruction)
    active_provider = provider or resolve_provider_for_role("code_scene")

    stage: Stage = "storyboard"
    try:
        res = active_provider.generate_structured(
            stage=stage,
            prompt=prompt,
            schema_cls=CustomSceneCodeSchema,
            bypass_cache=bypass_cache,
        )
    except GeminiError as exc:
        raise CodeSceneError(str(exc), status_code=exc.status_code) from exc

    data = res["data"]
    chosen_mode: CustomMode = "three" if data.get("mode") == "three" or mode == "three" else "html"
    validated_code = validate_custom_scene_code(data["custom_code"], chosen_mode)

    scene["template"] = "custom_code_scene"
    scene["custom_code_mode"] = chosen_mode
    scene["custom_code"] = validated_code
    if data.get("title_ja"):
        scene["title_ja"] = data["title_ja"]
    if data.get("keyword_highlights"):
        scene["keyword_highlights"] = list(data["keyword_highlights"])[:8]

    storyboard["scenes"][target_idx] = scene
    updated = update_project(project_id, {"storyboard": storyboard})
    return {
        "project": updated,
        "scene": scene,
        "summary_vi": data.get("summary_vi", ""),
        "meta": {
            "cached": res.get("cached", False),
            "model": res.get("model", ""),
            "input_tokens": res.get("input_tokens", 0),
            "output_tokens": res.get("output_tokens", 0),
        },
    }
