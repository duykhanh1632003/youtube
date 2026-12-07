from __future__ import annotations

from array import array
import math
from pathlib import Path
import random
from typing import Any
import wave

from backend.config import get_data_dir

SAMPLE_RATE = 48000

SFX_PRESETS = [
    {"id": "pop", "label": "Pop! (Hiện ý chính / Bong bóng)", "duration_ms": 140},
    {"id": "whoosh", "label": "Whoosh (Chuyển cảnh / Lướt nhanh)", "duration_ms": 260},
    {"id": "chime", "label": "Chime ピンポーン (Đúng / Kết luận)", "duration_ms": 480},
    {"id": "impact", "label": "Impact ドドン! (Nhấn mạnh / Số liệu)", "duration_ms": 360},
    {"id": "buzzer", "label": "Buzzer ブー (Cảnh báo / NG)", "duration_ms": 340},
    {"id": "sparkle", "label": "Sparkle キラリン (Bật sáng / Ý tưởng)", "duration_ms": 420},
]


def _write_pcm_wav(path: Path, samples: list[int]) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    arr = array("h", [max(-32767, min(32767, s)) for s in samples])
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(arr.tobytes())
    return path


def _synth_preset(preset: str) -> list[int]:
    rng = random.Random(42)
    if preset == "pop":
        n = int(SAMPLE_RATE * 0.14)
        out = []
        for i in range(n):
            t = i / SAMPLE_RATE
            freq = 420 + 680 * math.exp(-t * 28)
            env = math.sin(min(1.0, t / 0.008) * math.pi / 2) * math.exp(-t * 26)
            out.append(int(18000 * env * math.sin(2 * math.pi * freq * t)))
        return out

    if preset == "whoosh":
        n = int(SAMPLE_RATE * 0.26)
        out = []
        lp = 0.0
        for i in range(n):
            t = i / SAMPLE_RATE
            env = math.sin(math.pi * (i / max(1, n - 1))) ** 1.4
            noise = rng.uniform(-1.0, 1.0)
            lp = lp * 0.85 + noise * 0.15
            tone = math.sin(2 * math.pi * (140 + 260 * (t / 0.26)) * t) * 0.25
            out.append(int(19000 * env * (lp * 1.4 + tone)))
        return out

    if preset == "chime":
        n = int(SAMPLE_RATE * 0.48)
        out = []
        for i in range(n):
            t = i / SAMPLE_RATE
            # Two-note Japanese "pin-pon" chime (C6 -> E6)
            freq = 1046.5 if t < 0.14 else 1318.5
            local_t = t if t < 0.14 else t - 0.14
            env = math.exp(-local_t * 9.5) * min(1.0, local_t / 0.004)
            sig = math.sin(2 * math.pi * freq * local_t) + 0.35 * math.sin(4 * math.pi * freq * local_t)
            out.append(int(14500 * env * sig))
        return out

    if preset == "impact":
        n = int(SAMPLE_RATE * 0.36)
        out = []
        for i in range(n):
            t = i / SAMPLE_RATE
            freq = 135 * math.exp(-t * 9) + 46
            env = math.exp(-t * 8.5) * min(1.0, t / 0.003)
            punch = rng.uniform(-0.35, 0.35) * math.exp(-t * 40)
            out.append(int(23000 * env * (math.sin(2 * math.pi * freq * t) + punch)))
        return out

    if preset == "buzzer":
        n = int(SAMPLE_RATE * 0.34)
        out = []
        for i in range(n):
            t = i / SAMPLE_RATE
            env = math.exp(-t * 6.5) * min(1.0, t / 0.005)
            sig = 0.65 * math.sin(2 * math.pi * 165 * t) + 0.45 * math.sin(2 * math.pi * 220 * t)
            out.append(int(16500 * env * sig))
        return out

    # sparkle
    n = int(SAMPLE_RATE * 0.42)
    notes = [1318.5, 1568.0, 2093.0, 2637.0]
    out = [0] * n
    for idx, freq in enumerate(notes):
        start = int(idx * 0.065 * SAMPLE_RATE)
        for i in range(start, n):
            lt = (i - start) / SAMPLE_RATE
            env = math.exp(-lt * 11.0) * min(1.0, lt / 0.003)
            out[i] += int(7500 * env * math.sin(2 * math.pi * freq * lt))
    return out


def ensure_sfx_preset(preset: str) -> Path | None:
    valid = {p["id"] for p in SFX_PRESETS}
    if preset not in valid:
        return None
    sfx_dir = get_data_dir() / "sfx_builtin"
    target = sfx_dir / f"{preset}.wav"
    if target.is_file() and target.stat().st_size > 100:
        return target
    samples = _synth_preset(preset)
    return _write_pcm_wav(target, samples)


def resolve_auto_sfx_events(scenes: list[dict[str, Any]], fps: int, auto_sfx: bool = True) -> list[tuple[int, Path, float]]:
    """Returns list of (offset_ms, wav_path, gain) for scene transitions and template beats."""
    events: list[tuple[int, Path, float]] = []
    cursor_ms = 0
    for idx, scene in enumerate(scenes):
        dur_ms = round((int(scene.get("duration_frames", fps)) / fps) * 1000)
        preset = scene.get("sfx_preset") or "none"

        if preset == "none" and auto_sfx:
            tpl = scene.get("template") or "legacy_canvas"
            if tpl in {"hook_impact", "big_stat_counter"}:
                preset = "impact"
            elif tpl in {"comparison_ng_ok", "quote_study"}:
                preset = "chime"
            elif tpl in {"bullet_reveal", "manga_panels", "dialogue_duo"}:
                preset = "pop"
            elif tpl == "chapter_title" or (idx > 0 and (scene.get("transition") or "cut") != "cut"):
                preset = "whoosh"

        if preset != "none":
            p = ensure_sfx_preset(preset)
            if p:
                events.append((cursor_ms + 30, p, 0.42))

        # Additional beat pops for multi-bullet reveal scenes
        if auto_sfx and scene.get("template") == "bullet_reveal":
            td = scene.get("template_data") or {}
            bullets = td.get("bullets") if isinstance(td, dict) else None
            if isinstance(bullets, list) and len(bullets) > 1:
                span_ms = max(400, int((dur_ms * 0.72) / len(bullets)))
                pop_wav = ensure_sfx_preset("pop")
                if pop_wav:
                    for b_idx in range(1, min(4, len(bullets))):
                        events.append((cursor_ms + b_idx * span_ms, pop_wav, 0.34))

        cursor_ms += dur_ms
    return events
