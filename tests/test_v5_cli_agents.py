import io
import json
from pathlib import Path
import struct
import subprocess
import wave

from fastapi.testclient import TestClient
import pytest

from backend.config import ROOT, AppSettings, SettingsPatch, save_settings
from backend.db import create_project, update_project
from backend.diagnostics import media_executable
from backend.main import app
from backend.pipeline_schemas import OutlineSchema
from backend.providers.ai_router import resolve_provider_for_role
from backend.providers.cli_agent import CliAgentProvider, detect_installed_clis
from backend.providers.gemini import GeminiProvider
from backend.scene_schema import Demo
from backend.services.code_scene_service import (
    DEFAULT_HTML_CUSTOM_CODE,
    DEFAULT_THREE_CUSTOM_CODE,
    CodeSceneError,
    generate_custom_scene_code,
    validate_custom_scene_code,
)
from backend.services.render_service import _execute_render_job, create_job, get_job
from backend.services.tts_service import sync_scene_from_wav


def _make_tone_wav(duration_ms: int = 1200) -> bytes:
    buf = io.BytesIO()
    rate = 48000
    n = int(rate * duration_ms / 1000)
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(rate)
        frames = b"".join(struct.pack("<h", 3500 if (i // 90) % 2 == 0 else -3500) for i in range(n))
        wf.writeframes(frames)
    return buf.getvalue()


def test_cli_agent_provider_agy_claude_codex_and_cache(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STUDIO_EXPORTS_DIR", str(tmp_path / "exports"))

    monkeypatch.setattr(
        "backend.providers.cli_agent.resolve_cli_binary",
        lambda kind, settings=None: f"/usr/local/bin/{kind}",
    )
    monkeypatch.setattr(
        "backend.providers.cli_agent._probe_version",
        lambda path: "1.5.25",
    )

    sample_outline = {
        "hook_ja": "3秒で眠れる科学",
        "hook_vi": "Khoa học ngủ ngon trong 3 giây",
        "chapters": [
            {
                "chapter_id": "ch1",
                "title_ja": "脳のリセット",
                "title_vi": "Reset não bộ",
                "summary_ja": "呼吸を整える",
                "summary_vi": "Điều hòa nhịp thở",
                "estimated_seconds": 60,
            }
        ],
    }

    # 1. Antigravity CLI (agy) — checks safe `--print=<prompt>` arg + JSON envelope + cache hit
    seen_cmds: list[list[str]] = []

    def agy_runner(cmd, **kwargs):
        seen_cmds.append(cmd)
        payload = {
            "status": "SUCCESS",
            "response": json.dumps(sample_outline, ensure_ascii=False),
            "usage": {"input_tokens": 120, "output_tokens": 45},
        }
        return subprocess.CompletedProcess(cmd, 0, stdout=json.dumps(payload), stderr="")

    cfg = AppSettings(ai_mode="AGY_CLI", agy_effort="high")
    agy = CliAgentProvider("agy", settings=cfg, runner=agy_runner)
    r1 = agy.generate_structured(stage="outline", prompt="Test outline", schema_cls=OutlineSchema)
    assert r1["cached"] is False
    assert r1["data"]["hook_ja"] == "3秒で眠れる科学"
    assert r1["input_tokens"] == 120
    assert r1["output_tokens"] == 45
    assert any(arg.startswith("--print=") for arg in seen_cmds[0])
    assert "--effort" in seen_cmds[0] and "high" in seen_cmds[0]

    r2 = agy.generate_structured(stage="outline", prompt="Test outline", schema_cls=OutlineSchema)
    assert r2["cached"] is True
    assert len(seen_cmds) == 1  # cache hit prevented 2nd CLI invocation

    # 2. Claude Code CLI (claude) — checks `structured_output` envelope
    def claude_runner(cmd, **kwargs):
        payload = {
            "is_error": False,
            "structured_output": sample_outline,
            "usage": {"input_tokens": 88, "output_tokens": 33},
        }
        return subprocess.CompletedProcess(cmd, 0, stdout=json.dumps(payload), stderr="")

    claude = CliAgentProvider("claude", settings=AppSettings(ai_mode="CLAUDE_CLI"), runner=claude_runner)
    rc = claude.generate_structured(stage="outline", prompt="Claude outline", schema_cls=OutlineSchema)
    assert rc["cached"] is False
    assert rc["data"]["chapters"][0]["chapter_id"] == "ch1"
    assert rc["model"].startswith("claude_cli:")

    # 3. Codex CLI (codex) — checks `-o output_path` file write
    def codex_runner(cmd, **kwargs):
        out_idx = cmd.index("-o") + 1
        Path(cmd[out_idx]).write_text(json.dumps(sample_outline, ensure_ascii=False), encoding="utf-8")
        return subprocess.CompletedProcess(cmd, 0, stdout="", stderr="")

    codex = CliAgentProvider("codex", settings=AppSettings(ai_mode="CODEX_CLI"), runner=codex_runner)
    rx = codex.generate_structured(stage="outline", prompt="Codex outline", schema_cls=OutlineSchema)
    assert rx["cached"] is False
    assert rx["data"]["hook_vi"] == "Khoa học ngủ ngon trong 3 giây"
    assert rx["model"].startswith("codex_cli:")

    detected = detect_installed_clis(cfg)
    assert [c["id"] for c in detected] == ["agy", "claude", "codex"]
    assert all(c["installed"] for c in detected)


def test_ai_router_role_overrides(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    save_settings(
        SettingsPatch(
            ai_mode="AGY_CLI",
            gemini_api_key="test-gemini-key",
            cli_role_overrides={
                "research": "GEMINI",
                "code_scene": "CLAUDE_CLI",
                "rewrite": "CODEX_CLI",
            },
        )
    )

    p_script = resolve_provider_for_role("script")
    assert isinstance(p_script, CliAgentProvider) and p_script.cli_kind == "agy"

    p_code = resolve_provider_for_role("code_scene")
    assert isinstance(p_code, CliAgentProvider) and p_code.cli_kind == "claude"

    p_rewrite = resolve_provider_for_role("rewrite")
    assert isinstance(p_rewrite, CliAgentProvider) and p_rewrite.cli_kind == "codex"

    p_research = resolve_provider_for_role("research")
    assert isinstance(p_research, GeminiProvider)
    p_research._require_ready()  # verify allow_override works even though global ai_mode is AGY_CLI


def test_code_scene_security_guard_and_generation(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STUDIO_EXPORTS_DIR", str(tmp_path / "exports"))

    # Unsafe patterns rejected
    for dangerous in [
        "fetch('https://evil.example')",
        "<script>alert(1)</script>",
        "const x = eval('1+1'); return x;",
        "return localStorage.getItem('k');",
        "return process.env.SECRET;",
    ]:
        with pytest.raises(CodeSceneError):
            validate_custom_scene_code(dangerous, "html")

    # Three.js without root.add rejected
    with pytest.raises(CodeSceneError):
        validate_custom_scene_code("const m = new THREE.Mesh();", "three")

    # Safe starter code passes
    assert validate_custom_scene_code(DEFAULT_HTML_CUSTOM_CODE, "html")
    assert validate_custom_scene_code(DEFAULT_THREE_CUSTOM_CODE, "three")

    # Mock provider generation saves cleanly to project storyboard
    proj = create_project({"title": "Code Scene Test", "topic": "AI Code Motion"})
    sb = Demo.model_validate(
        {
            "schema_version": 1,
            "fps": 30,
            "renderer_mode": "v2_template",
            "scenes": [
                {
                    "scene_id": "s001",
                    "duration_frames": 60,
                    "title_ja": "1. カスタムテスト",
                    "narration_ja": "カスタムコードのテストです。",
                    "template": "illustrated_story",
                }
            ],
        }
    ).model_dump()
    update_project(proj["id"], {"storyboard": sb})

    class FakeProvider:
        def generate_structured(self, *, stage, prompt, schema_cls, bypass_cache=False):
            return {
                "data": {
                    "title_ja": "1. AIコード生成",
                    "mode": "html",
                    "summary_vi": "Thẻ motion SVG bằng AI",
                    "custom_code": DEFAULT_HTML_CUSTOM_CODE,
                    "keyword_highlights": ["AI CODE", "SVG"],
                },
                "cached": False,
                "model": "agy_cli:default",
                "input_tokens": 50,
                "output_tokens": 110,
            }

    res = generate_custom_scene_code(
        project_id=proj["id"],
        scene_id="s001",
        mode="html",
        instruction="Tạo thẻ thông số tương lai",
        provider=FakeProvider(),
    )
    assert res["scene"]["template"] == "custom_code_scene"
    assert res["scene"]["custom_code_mode"] == "html"
    assert "CUSTOM CODE SCENE" in res["scene"]["custom_code"]


def test_custom_code_scene_real_playwright_render_html_and_three(tmp_path, monkeypatch):
    ffmpeg = media_executable("ffmpeg")
    if not ffmpeg:
        pytest.skip("FFmpeg required for real render test")

    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STUDIO_EXPORTS_DIR", str(tmp_path / "exports"))
    proj = create_project({"title": "v5 Custom Code Proof", "topic": "HTML + Three Custom Code"})

    sb = Demo.model_validate(
        {
            "schema_version": 1,
            "fps": 30,
            "aspect": "16:9",
            "renderer_mode": "v2_template",
            "channel_name": "AI Studio v5",
            "palette": {"background": "#0B1120", "ink": "#F8FAFC", "accent": "#F5C518", "muted": "#94A3B8"},
            "scenes": [
                {
                    "scene_id": "s001",
                    "duration_frames": 45,
                    "title_ja": "1. HTMLカスタム表現",
                    "narration_ja": "AIが書いたHTMLモーションカードを表示します。",
                    "template": "custom_code_scene",
                    "custom_code_mode": "html",
                    "custom_code": DEFAULT_HTML_CUSTOM_CODE,
                    "kinetic_telop": True,
                    "keyword_highlights": ["HTML/SVG", "SPRING"],
                },
                {
                    "scene_id": "s002",
                    "duration_frames": 45,
                    "title_ja": "2. Three.jsカスタム3D",
                    "narration_ja": "Three.jsのWebGL空間をコードで直接制御します。",
                    "template": "custom_code_scene",
                    "custom_code_mode": "three",
                    "custom_code": DEFAULT_THREE_CUSTOM_CODE,
                    "transition": "fade",
                    "transition_ms": 200,
                    "kinetic_telop": True,
                    "keyword_highlights": ["Three.js", "WebGL"],
                },
            ],
        }
    ).model_dump()

    wav = _make_tone_wav(1500)
    sb["scenes"][0] = sync_scene_from_wav(project_id=proj["id"], scene=sb["scenes"][0], wav_bytes=wav, fps=30)
    sb["scenes"][1] = sync_scene_from_wav(project_id=proj["id"], scene=sb["scenes"][1], wav_bytes=wav, fps=30)
    update_project(proj["id"], {"storyboard": sb})

    job = create_job(proj["id"], kind="render_video", total_steps=4, message="test v5 custom code render")
    _execute_render_job(job["id"], {"aspect": "16:9", "renderer_mode": "v2_template"})
    done = get_job(job["id"])
    assert done is not None
    assert done["status"] == "succeeded", done.get("error")
    assert done["result"]["probe"]["video"]["width"] == 1920
    assert done["result"]["probe"]["video"]["height"] == 1080
    mp4 = Path(done["result"]["export_dir"]) / "video.mp4"
    assert mp4.is_file() and mp4.stat().st_size > 10000

    frames_dir = ROOT / "docs" / "v5-frames"
    frames_dir.mkdir(parents=True, exist_ok=True)
    for sec, fname in [("0.8", "v5_custom_html.png"), ("2.2", "v5_custom_three.png")]:
        subprocess.run(
            [ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-ss", sec, "-i", str(mp4), "-frames:v", "1", str(frames_dir / fname)],
            check=True,
            timeout=20,
        )
        assert (frames_dir / fname).is_file()


def test_materialize_remotion_workspace_with_agent_guides(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STUDIO_EXPORTS_DIR", str(tmp_path / "exports"))
    client = TestClient(app)

    proj = create_project({"title": "Remotion CLI Workspace", "topic": "Agent Coding Video"})
    sb = Demo.model_validate(
        {
            "schema_version": 1,
            "fps": 30,
            "renderer_mode": "v2_template",
            "scenes": [
                {
                    "scene_id": "s001",
                    "duration_frames": 90,
                    "title_ja": "1. Intro",
                    "narration_ja": "Remotionワークスペースのテストです。",
                    "template": "custom_code_scene",
                    "custom_code_mode": "html",
                    "custom_code": DEFAULT_HTML_CUSTOM_CODE,
                }
            ],
        }
    ).model_dump()
    update_project(proj["id"], {"storyboard": sb})

    res = client.post(f"/api/projects/{proj['id']}/remotion-workspace", json={"open_folder": False})
    assert res.status_code == 200
    data = res.json()
    ws = Path(data["path"])
    assert ws.is_dir()
    assert (ws / "AGENTS.md").is_file()
    assert (ws / "CLAUDE.md").is_file()
    assert (ws / "package.json").is_file()
    assert (ws / "src" / "Composition.tsx").is_file()
    assert (ws / "public" / "project.json").is_file()
    guide = (ws / "AGENTS.md").read_text(encoding="utf-8")
    assert "useCurrentFrame()" in guide
    assert "s001" in guide


def test_ai_autofill_project_and_auto_create(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STUDIO_EXPORTS_DIR", str(tmp_path / "exports"))
    client = TestClient(app)

    fake_idea = {
        "title": "Hiệu ứng Zeigarnik & Cách não bộ Nhật ghi nhớ",
        "topic": "Giải thích vì sao những việc dang dở làm nhân viên văn phòng Nhật mất ngủ và mẹo viết to-do 3 dòng trước khi tan ca.",
        "channel_name": "ココロの法則ラボ",
        "style_preset": "psychology_office",
        "visual_mode": "hybrid",
        "renderer_mode": "v2_template",
        "aspect": "16:9",
        "target_seconds": 180,
        "dialogue_mode": "duo",
        "style_bible": "Minimalist Japanese modern office editorial anime illustration, clean warm lighting, no text",
        "source_notes": "Nghiên cứu Bluma Zeigarnik (1927)",
    }

    class FakeProvider:
        def generate_structured(self, *, stage, prompt, schema_cls, bypass_cache=False):
            return {
                "data": fake_idea,
                "cached": False,
                "model": "agy_cli:default",
                "input_tokens": 110,
                "output_tokens": 85,
            }

    monkeypatch.setattr("backend.main.resolve_provider_for_role", lambda role="default": FakeProvider())

    r1 = client.post("/api/projects/ai-autofill", json={"niche": "Tâm lý học & Công sở Nhật", "auto_create": False})
    assert r1.status_code == 200
    d1 = r1.json()
    assert d1["project"] is None
    assert d1["idea"]["title"] == fake_idea["title"]
    assert d1["idea"]["channel_name"] == "ココロの法則ラボ"

    r2 = client.post(
        "/api/projects/ai-autofill",
        json={"niche": "Shorts tâm lý 60s", "aspect": "9:16", "auto_create": True},
    )
    assert r2.status_code == 200
    d2 = r2.json()
    assert d2["project"] is not None
    assert d2["project"]["aspect"] == "9:16"
    assert d2["project"]["target_seconds"] == 55
    assert len(d2["project"]["speakers"]) == 2
    assert d2["project"]["speakers"][0]["engine"] == "edge_tts"


def test_edge_tts_and_macos_say_preview_mocked(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STUDIO_EXPORTS_DIR", str(tmp_path / "exports"))
    client = TestClient(app)

    fake_wav = _make_tone_wav(600)
    seen: list[tuple[str, str]] = []

    def fake_synth(*, engine, voice_name="", **kwargs):
        seen.append((engine, voice_name))
        return fake_wav, 600

    monkeypatch.setattr("backend.main.synthesize_tts", fake_synth)

    r_edge = client.post(
        "/api/tts/preview",
        json={"engine": "edge_tts", "voice_name": "ja-JP-KeitaNeural", "text_ja": "テスト音声です。"},
    )
    assert r_edge.status_code == 200
    assert r_edge.content == fake_wav

    r_mac = client.post(
        "/api/tts/preview",
        json={"engine": "macos_say", "voice_name": "Kyoko", "text_ja": "こんにちは。"},
    )
    assert r_mac.status_code == 200
    assert seen == [("edge_tts", "ja-JP-KeitaNeural"), ("macos_say", "Kyoko")]
