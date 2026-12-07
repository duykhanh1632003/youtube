import io
import json
from pathlib import Path
import struct
import threading
import wave

from fastapi.testclient import TestClient
import pytest

from backend.config import ROOT
from backend.db import create_job, create_project, get_job, get_project, update_project
from backend.diagnostics import media_executable
from backend.main import app
from backend.scene_schema import Demo
from backend.services.autopilot_service import (
    _AUTOPILOT_CANCEL_FLAGS,
    _execute_autopilot_job,
    cancel_autopilot_job,
)
from backend.services.tts_service import TTSError, sync_scene_from_wav


def _make_tone_wav(duration_ms: int = 1600) -> bytes:
    buf = io.BytesIO()
    rate = 48000
    n = int(rate * duration_ms / 1000)
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(rate)
        frames = b"".join(struct.pack("<h", 3200 if (i // 90) % 2 == 0 else -3200) for i in range(n))
        wf.writeframes(frames)
    return buf.getvalue()


def _has_playwright_chromium() -> bool:
    cache_dir = ROOT / ".playwright-browsers"
    if not cache_dir.is_dir():
        return False
    return any("chromium" in p.name for p in cache_dir.iterdir())


class _FakeAutopilotProvider:
    def __init__(self, fail_stages: set[str] | None = None):
        self.calls: list[str] = []
        self.fail_stages = fail_stages or set()

    def generate_structured(self, *, stage, prompt, schema_cls, bypass_cache=False):
        sname = schema_cls.__name__
        self.calls.append(sname)
        if sname in self.fail_stages:
            raise AssertionError(f"Unexpected AI call to already-completed schema {sname}")

        if sname == "ProjectIdeaSchema":
            return {
                "cached": False,
                "model": "fake-v7",
                "input_tokens": 30,
                "output_tokens": 60,
                "data": {
                    "title": "Vì sao 5 phút sáng quyết định cả ngày",
                    "topic": "Giải thích cơ chế dopamine buổi sáng theo tâm lý học Nhật Bản.",
                    "channel_name": "朝の脳ラボ",
                    "style_preset": "psychology_office",
                    "visual_mode": "hybrid",
                    "renderer_mode": "v2_template",
                    "aspect": "16:9",
                    "target_seconds": 180,
                    "dialogue_mode": "single",
                    "style_bible": "Clean Japanese studio illustration",
                    "source_notes": "",
                },
            }

        if sname == "OutlineSchema":
            return {
                "cached": False,
                "model": "fake-v7",
                "input_tokens": 40,
                "output_tokens": 80,
                "data": {
                    "hook_ja": "朝の最初の5分で、その日の集中力が決まります。",
                    "hook_vi": "5 phút đầu buổi sáng quyết định khả năng tập trung cả ngày.",
                    "chapters": [
                        {
                            "chapter_id": "ch1",
                            "title_ja": "第1章 朝の脳科学",
                            "title_vi": "Chương 1: Khoa học não buổi sáng",
                            "summary_ja": "起床直後の注意力の仕組み。",
                            "summary_vi": "Cơ chế chú ý ngay sau khi thức dậy.",
                            "estimated_seconds": 90,
                        }
                    ],
                    "cta_ja": "ぜひ明日の朝から試してみてください！",
                    "estimated_seconds": 120,
                },
            }

        if sname == "ScriptSchema":
            return {
                "cached": False,
                "model": "fake-v7",
                "input_tokens": 50,
                "output_tokens": 110,
                "data": {
                    "scenes": [
                        {
                            "scene_id": "s001",
                            "title_ja": "朝の5分ルール",
                            "narration_ja": "朝起きた直後の5分間は、脳のゴールデンタイムです。",
                            "narration_vi": "5 phút ngay sau khi thức dậy là giờ vàng của não bộ.",
                            "visual_note": "whiteboard",
                            "dialogue": [],
                        },
                        {
                            "scene_id": "s002",
                            "title_ja": "スマホより深呼吸",
                            "narration_ja": "通知を見る前に深呼吸をすることで、集中力が大きく保てます。",
                            "narration_vi": "Hít thở sâu trước khi xem thông báo giúp giữ sự tập trung.",
                            "visual_note": "office",
                            "dialogue": [],
                        },
                    ]
                },
            }

        if sname == "Demo":
            return {
                "cached": False,
                "model": "fake-v7",
                "input_tokens": 60,
                "output_tokens": 140,
                "data": Demo.model_validate(
                    {
                        "renderer_mode": "v2_template",
                        "fps": 30,
                        "aspect": "16:9",
                        "scenes": [
                            {
                                "scene_id": "s001",
                                "duration_frames": 60,
                                "template": "hook_impact",
                                "template_data": {"headline": "朝の5分ルール"},
                                "narration_ja": "朝起きた直後の5分間は、脳のゴールデンタイムです。",
                                "characters": [
                                    {"id": "main", "rig_id": "anime_chibi", "x": 0.25, "y": 0.66, "scale": 1.0, "motion": "point_board"}
                                ],
                            },
                            {
                                "scene_id": "s002",
                                "duration_frames": 60,
                                "template": "illustrated_story",
                                "template_data": {"headline": "深呼吸で集中力UP"},
                                "narration_ja": "通知を見る前に深呼吸をすることで、集中力が大きく保てます。",
                                "characters": [
                                    {"id": "main", "rig_id": "business_flat", "x": 0.72, "y": 0.66, "scale": 1.0, "motion": "nod"}
                                ],
                            },
                        ],
                    }
                ).model_dump(),
            }

        if sname == "SeoSchema":
            return {
                "cached": False,
                "model": "fake-v7",
                "input_tokens": 30,
                "output_tokens": 60,
                "data": {
                    "titles_ja": ["【脳科学】朝の5分で集中力が激変する理由"],
                    "description_ja": "朝の習慣を変えるだけで集中力が劇的に向上します。",
                    "tags_ja": ["脳科学", "集中力", "朝習慣"],
                    "thumbnail_texts": ["朝の5分", "集中力2倍"],
                },
            }

        raise ValueError(f"Unsupported mock schema {sname}")


def _fake_tts_sync(project_id: str, scene_ids=None):
    proj = get_project(project_id)
    assert proj is not None
    sb = dict(proj["storyboard"])
    wav = _make_tone_wav(1600)
    fps = int(sb.get("fps", 30))
    synced = [sync_scene_from_wav(project_id=project_id, scene=sc, wav_bytes=wav, fps=fps) for sc in sb["scenes"]]
    sb["scenes"] = synced
    updated = update_project(project_id, {"storyboard": sb})
    return {
        "project": updated,
        "processed_scenes": len(synced),
        "total_duration_seconds": round(sum(s["duration_frames"] for s in synced) / fps, 2),
    }


@pytest.mark.skipif(
    not (media_executable("ffmpeg") and media_executable("ffprobe") and _has_playwright_chromium()),
    reason="FFmpeg, ffprobe, and Playwright Chromium required for real A->Z Autopilot render test",
)
def test_autopilot_a_to_z_full_pipeline_real_render(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STUDIO_EXPORTS_DIR", str(tmp_path / "exports"))
    monkeypatch.setattr("backend.services.autopilot_service.generate_project_tts", _fake_tts_sync)

    project = create_project({"title": "Init", "topic": "Tâm lý buổi sáng", "target_seconds": 120})
    job = create_job(project["id"], kind="autopilot", total_steps=9, message="Init autopilot")
    provider = _FakeAutopilotProvider()

    _execute_autopilot_job(
        job["id"],
        {
            "run_autofill": True,
            "niche": "Tâm lý buổi sáng Nhật",
            "target_seconds": 120,
            "quality": "draft_720p",
            "visual_strategy": "template_only",
            "voice_mode": "edge_tts",
            "resume": True,
        },
        provider_override=provider,
    )

    done = get_job(job["id"])
    assert done is not None
    assert done["status"] == "succeeded", done.get("error")
    assert done["progress"] == 9
    res = done["result"]
    assert len(res["steps"]) == 9
    assert provider.calls == ["ProjectIdeaSchema", "OutlineSchema", "ScriptSchema", "Demo", "SeoSchema"]

    export_dir = Path(res["export_dir"])
    assert (export_dir / "video.mp4").is_file()
    assert (export_dir / "subtitles.ja.srt").is_file()
    assert (export_dir / "thumbnail.png").is_file()
    assert (export_dir / "chapters.txt").is_file()
    assert (export_dir / "description.ja.txt").is_file()
    assert res["probe"]["video"]["width"] == 1280
    assert res["probe"]["video"]["height"] == 720
    assert res["probe"]["video"]["fps"] == 24


def test_autopilot_smart_resume_skips_completed_steps(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STUDIO_EXPORTS_DIR", str(tmp_path / "exports"))

    outline = {
        "hook_ja": "テストフック",
        "hook_vi": "Hook test",
        "chapters": [{"chapter_id": "ch1", "title_ja": "第1章", "summary_ja": "要約", "estimated_seconds": 60}],
        "cta_ja": "登録お願いします",
        "estimated_seconds": 60,
    }
    script = {
        "scenes": [
            {"scene_id": "s001", "title_ja": "Cảnh 1", "narration_ja": "これはテストのセリフです。", "dialogue": []}
        ]
    }
    storyboard = Demo.model_validate(
        {
            "renderer_mode": "v2_template",
            "fps": 30,
            "scenes": [
                {
                    "scene_id": "s001",
                    "duration_frames": 60,
                    "template": "illustrated_story",
                    "narration_ja": "これはテストのセリフです。",
                    "characters": [{"id": "main", "rig_id": "anime_chibi", "x": 0.25, "y": 0.65, "scale": 1.0, "motion": "talk"}],
                }
            ],
        }
    ).model_dump()

    project = create_project({"title": "Resume Test", "topic": "Test", "target_seconds": 60})
    update_project(project["id"], {"outline": outline, "script": script, "storyboard": storyboard})

    def _failing_tts(project_id: str, scene_ids=None):
        raise TTSError("Simulated network drop", status_code=503)

    monkeypatch.setattr("backend.services.autopilot_service.generate_project_tts", _failing_tts)

    job1 = create_job(project["id"], kind="autopilot", total_steps=9, message="Run 1")
    strict_provider = _FakeAutopilotProvider(fail_stages={"OutlineSchema", "ScriptSchema", "Demo"})
    _execute_autopilot_job(
        job1["id"],
        {"quality": "draft_720p", "allow_macos_fallback": False, "resume": True},
        provider_override=strict_provider,
    )
    done1 = get_job(job1["id"])
    assert done1 is not None and done1["status"] == "failed"
    step_map1 = {s["id"]: s["status"] for s in done1["result"]["steps"]}
    assert step_map1["outline"] == "skipped"
    assert step_map1["script"] == "skipped"
    assert step_map1["storyboard"] == "skipped"
    assert step_map1["tts"] == "failed"

    # Now fix TTS + mock render job synchronously -> Resume must finish cleanly without calling Outline/Script/Storyboard
    monkeypatch.setattr("backend.services.autopilot_service.generate_project_tts", _fake_tts_sync)
    monkeypatch.setattr(
        "backend.services.autopilot_service.render_thumbnail_png",
        lambda proj, override, out_png: out_png.parent.mkdir(parents=True, exist_ok=True) or out_png.write_bytes(b"PNG"),
    )

    from backend.db import update_job as _db_update_job

    def _fast_render_job(child_job_id: str, options: dict):
        ex_dir = tmp_path / "exports" / project["id"] / "exports" / child_job_id
        ex_dir.mkdir(parents=True, exist_ok=True)
        (ex_dir / "video.mp4").write_bytes(b"mp4")
        _db_update_job(
            child_job_id,
            status="succeeded",
            progress=3,
            message="OK",
            result={"export_dir": str(ex_dir), "files": ["video.mp4"], "probe": {"video": {"width": 1280, "height": 720, "duration_sec": 2.0}}},
        )

    monkeypatch.setattr("backend.services.autopilot_service._execute_render_job", _fast_render_job)

    job2 = create_job(project["id"], kind="autopilot", total_steps=9, message="Run 2")
    _execute_autopilot_job(
        job2["id"],
        {"quality": "draft_720p", "resume": True},
        provider_override=strict_provider,
    )
    done2 = get_job(job2["id"])
    assert done2 is not None and done2["status"] == "succeeded", done2.get("error")
    step_map2 = {s["id"]: s["status"] for s in done2["result"]["steps"]}
    assert step_map2["outline"] == "skipped"
    assert step_map2["script"] == "skipped"
    assert step_map2["storyboard"] == "skipped"
    assert step_map2["tts"] == "succeeded"
    assert strict_provider.calls == ["SeoSchema"]


def test_autopilot_cancel_stops_pipeline(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STUDIO_EXPORTS_DIR", str(tmp_path / "exports"))

    project = create_project({"title": "Cancel Test", "topic": "Cancel", "target_seconds": 60})
    job = create_job(project["id"], kind="autopilot", total_steps=9, message="Queued")
    ev = threading.Event()
    ev.set()
    _AUTOPILOT_CANCEL_FLAGS[job["id"]] = ev

    _execute_autopilot_job(job["id"], {"resume": True}, provider_override=_FakeAutopilotProvider())
    done = get_job(job["id"])
    assert done is not None
    assert done["status"] == "cancelled"


def test_autopilot_api_start_resume_and_cancel(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("STUDIO_EXPORTS_DIR", str(tmp_path / "exports"))

    # Keep background worker harmless in API unit test so we can verify duplicate lock & cancel
    gate = threading.Event()

    def _fake_bg_exec(job_id: str, cfg: dict):
        gate.wait(timeout=3.0)
        flag = _AUTOPILOT_CANCEL_FLAGS.get(job_id)
        from backend.db import update_job

        if flag and flag.is_set():
            update_job(job_id, status="cancelled", message="Cancelled by test")
        else:
            update_job(job_id, status="succeeded", progress=9, message="Done")

    monkeypatch.setattr("backend.services.autopilot_service._execute_autopilot_job", _fake_bg_exec)

    with TestClient(app) as client:
        res = client.post(
            "/api/autopilot/start",
            json={
                "niche": "Tâm lý học công sở Nhật",
                "target_seconds": 480,
                "quality": "draft_720p",
                "visual_strategy": "template_only",
                "voice_mode": "edge_tts",
                "include_shorts": True,
            },
        )
        assert res.status_code == 200, res.text
        data = res.json()
        pid = data["project"]["id"]
        jid = data["job"]["id"]
        assert data["project"]["target_seconds"] == 480
        assert data["job"]["kind"] == "autopilot"

        # Duplicate active autopilot must return 409
        dup = client.post(f"/api/projects/{pid}/autopilot", json={"quality": "draft_720p"})
        assert dup.status_code == 409

        # Cancel autopilot via shared /api/jobs/{job_id}/cancel endpoint
        can = client.post(f"/api/jobs/{jid}/cancel")
        assert can.status_code == 200
        gate.set()

        # Verify cancel helper works cleanly on unknown jobs too
        assert cancel_autopilot_job("job_missing") is None
