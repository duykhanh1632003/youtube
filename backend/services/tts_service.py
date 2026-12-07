from __future__ import annotations

from array import array
import asyncio
import base64
from concurrent.futures import ThreadPoolExecutor
import hashlib
import importlib.util
import io
import json
from math import ceil, sqrt
from pathlib import Path
import subprocess
import tempfile
from typing import Any, Literal
import wave

import httpx

from backend.config import get_cache_dir, load_settings
from backend.db import get_asset, get_project, record_ai_usage, update_project
from backend.diagnostics import media_executable
from backend.japanese import apply_reading_dict, split_narration_for_subtitles
from backend.providers.gemini import GEMINI_API_BASE

SAMPLE_RATE = 48000
TtsEngine = Literal["edge_tts", "voicevox", "aivisspeech", "gemini_tts", "elevenlabs", "macos_say", "manual"]

EDGE_JA_VOICES: list[dict[str, str]] = [
    {"id": "ja-JP-KeitaNeural", "label": "Keita (Nam Nhật · Rõ ràng, Giải thích)"},
    {"id": "ja-JP-NanamiNeural", "label": "Nanami (Nữ Nhật · Tự nhiên, Truyền cảm)"},
    {"id": "ja-JP-DaichiNeural", "label": "Daichi (Nam Nhật · Trầm ấm)"},
    {"id": "ja-JP-ShioriNeural", "label": "Shiori (Nữ Nhật · Nhẹ nhàng)"},
    {"id": "ja-JP-MayuNeural", "label": "Mayu (Nữ Nhật · Trẻ trung)"},
    {"id": "ja-JP-NaokiNeural", "label": "Naoki (Nam Nhật · Tin tức)"},
    {"id": "ja-JP-AoiNeural", "label": "Aoi (Nữ Nhật · Năng động)"},
]

MACOS_JA_VOICES: list[dict[str, str]] = [
    {"id": "Kyoko", "label": "Kyoko (Nữ Nhật Offline · macOS)"},
    {"id": "Eddy (Japanese (Japan))", "label": "Eddy (Nam Nhật Offline · macOS)"},
    {"id": "Flo (Japanese (Japan))", "label": "Flo (Nữ Nhật Offline · macOS)"},
    {"id": "Sandy (Japanese (Japan))", "label": "Sandy (Nữ Nhật Offline · macOS)"},
]


def edge_tts_available() -> bool:
    return bool(importlib.util.find_spec("edge_tts"))


class TTSError(RuntimeError):
    def __init__(self, message: str, status_code: int = 502):
        super().__init__(message)
        self.status_code = status_code


def _engine_url(engine: Literal["voicevox", "aivisspeech"]) -> str:
    cfg = load_settings()
    return cfg.aivis_url if engine == "aivisspeech" else cfg.voicevox_url


def fetch_speakers(engine: Literal["voicevox", "aivisspeech"] = "voicevox") -> dict[str, Any]:
    url = _engine_url(engine)
    try:
        with httpx.Client(timeout=3.0) as client:
            ver_res = client.get(f"{url}/version")
            ver_res.raise_for_status()
            version = ver_res.json()
            spk_res = client.get(f"{url}/speakers")
            spk_res.raise_for_status()
            raw_speakers = spk_res.json()
    except httpx.HTTPError as exc:
        label = "AivisSpeech" if engine == "aivisspeech" else "VOICEVOX"
        return {
            "available": False,
            "engine": engine,
            "version": None,
            "speakers": [],
            "message": f"Chưa kết nối được {label} tại {url} ({exc}). Bạn có thể dùng Gemini TTS hoặc tải file ghi âm thủ công.",
        }

    flattened: list[dict[str, Any]] = []
    prefix = "AivisSpeech" if engine == "aivisspeech" else "VOICEVOX"
    for speaker in raw_speakers:
        s_name = speaker.get("name", "Unknown")
        for style in speaker.get("styles") or []:
            st_name = style.get("name", "Default")
            flattened.append(
                {
                    "engine": engine,
                    "style_id": int(style["id"]),
                    "speaker_name": s_name,
                    "style_name": st_name,
                    "label": f"{s_name} ({st_name})",
                    "credit_text": f"{prefix}: {s_name} ({st_name})",
                }
            )
    return {
        "available": True,
        "engine": engine,
        "version": version if isinstance(version, str) else str(version),
        "speakers": flattened,
        "message": f"Đã kết nối {prefix} ({len(flattened)} giọng).",
    }


def normalize_audio_to_pcm_wav(raw_bytes: bytes, source_ext: str = ".wav") -> tuple[bytes, int]:
    ffmpeg = media_executable("ffmpeg")
    if ffmpeg:
        with tempfile.TemporaryDirectory(prefix="tts-norm-") as tmp:
            src = Path(tmp) / f"input{source_ext}"
            dst = Path(tmp) / "norm.wav"
            src.write_bytes(raw_bytes)
            subprocess.run(
                [
                    ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
                    "-i", str(src),
                    "-ar", str(SAMPLE_RATE), "-ac", "1", "-c:a", "pcm_s16le",
                    str(dst),
                ],
                check=True,
                timeout=60,
            )
            wav_bytes = dst.read_bytes()
            return wav_bytes, wav_duration_ms(wav_bytes)

    try:
        with wave.open(io.BytesIO(raw_bytes), "rb") as wf:
            frames = wf.getnframes()
            rate = wf.getframerate()
            duration_ms = round(frames * 1000 / max(1, rate))
            return raw_bytes, duration_ms
    except wave.Error as exc:
        raise TTSError("Cần FFmpeg để chuyển đổi định dạng audio không phải WAV chuẩn.", status_code=400) from exc


def clean_recorded_audio_to_pcm_wav(
    raw_bytes: bytes,
    source_ext: str = ".webm",
    *,
    denoise: bool = True,
) -> tuple[bytes, int]:
    """Normalize browser/mic recording to 48kHz mono WAV with optional noise reduction & loudness norm."""
    if not denoise:
        return normalize_audio_to_pcm_wav(raw_bytes, source_ext)
    ffmpeg = media_executable("ffmpeg")
    if not ffmpeg:
        return normalize_audio_to_pcm_wav(raw_bytes, source_ext)

    with tempfile.TemporaryDirectory(prefix="tts-denoise-") as tmp:
        src = Path(tmp) / f"input{source_ext}"
        dst = Path(tmp) / "clean.wav"
        src.write_bytes(raw_bytes)
        try:
            subprocess.run(
                [
                    ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
                    "-i", str(src),
                    "-af", "highpass=f=80,afftdn=nf=-25,loudnorm=I=-16:TP=-1.5:LRA=11",
                    "-ar", str(SAMPLE_RATE), "-ac", "1", "-c:a", "pcm_s16le",
                    str(dst),
                ],
                check=True,
                timeout=60,
            )
            wav_bytes = dst.read_bytes()
            return wav_bytes, wav_duration_ms(wav_bytes)
        except (subprocess.SubprocessError, OSError):
            return normalize_audio_to_pcm_wav(raw_bytes, source_ext)


def _pcm_24khz_to_wav(pcm_bytes: bytes, rate: int = 24000) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(rate)
        wf.writeframes(pcm_bytes)
    return buf.getvalue()


def wav_duration_ms(wav_bytes: bytes) -> int:
    with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
        return max(1, round(wf.getnframes() * 1000 / max(1, wf.getframerate())))


def make_silence_pcm(duration_ms: int, sample_rate: int = SAMPLE_RATE) -> bytes:
    num_samples = max(0, round(sample_rate * duration_ms / 1000))
    return b"\x00\x00" * num_samples


def concat_pcm_wavs(segments: list[tuple[bytes, int]]) -> tuple[bytes, list[tuple[int, int]]]:
    pcm_chunks: list[bytes] = []
    timings: list[tuple[int, int]] = []
    cursor_samples = 0

    for wav_bytes, pause_ms in segments:
        with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
            if wf.getframerate() != SAMPLE_RATE or wf.getnchannels() != 1 or wf.getsampwidth() != 2:
                wav_bytes, _ = normalize_audio_to_pcm_wav(wav_bytes, ".wav")
                with wave.open(io.BytesIO(wav_bytes), "rb") as wf2:
                    raw_frames = wf2.readframes(wf2.getnframes())
                    nframes = wf2.getnframes()
            else:
                raw_frames = wf.readframes(wf.getnframes())
                nframes = wf.getnframes()

        start_ms = round(cursor_samples * 1000 / SAMPLE_RATE)
        cursor_samples += nframes
        end_ms = round(cursor_samples * 1000 / SAMPLE_RATE)
        timings.append((start_ms, max(start_ms + 1, end_ms)))
        pcm_chunks.append(raw_frames)

        if pause_ms > 0:
            silence = make_silence_pcm(pause_ms)
            pcm_chunks.append(silence)
            cursor_samples += len(silence) // 2

    out_buf = io.BytesIO()
    with wave.open(out_buf, "wb") as out_wf:
        out_wf.setnchannels(1)
        out_wf.setsampwidth(2)
        out_wf.setframerate(SAMPLE_RATE)
        out_wf.writeframes(b"".join(pcm_chunks))
    return out_buf.getvalue(), timings


def compute_audio_envelope(wav_bytes: bytes, fps: int, total_frames: int) -> list[float]:
    if total_frames <= 0:
        return []
    with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
        rate = wf.getframerate()
        channels = wf.getnchannels()
        width = wf.getsampwidth()
        raw = wf.readframes(wf.getnframes())
    if width != 2 or not raw:
        return [0.0] * total_frames

    samples = array("h")
    samples.frombytes(raw[: len(raw) - (len(raw) % 2)])
    if channels > 1:
        samples = array("h", samples[::channels])
    if not samples:
        return [0.0] * total_frames

    samples_per_frame = max(1, round(rate / fps))
    rms_list: list[float] = []
    for frame in range(total_frames):
        s_idx = frame * samples_per_frame
        e_idx = min(len(samples), s_idx + samples_per_frame)
        if s_idx >= len(samples):
            rms_list.append(0.0)
            continue
        chunk = samples[s_idx:e_idx]
        mean_sq = sum(x * x for x in chunk) / len(chunk)
        rms_list.append(sqrt(mean_sq))

    peak = max(rms_list) if rms_list else 0.0
    if peak < 150.0:
        return [0.0] * total_frames
    norm_ref = max(peak * 0.85, 1200.0)
    return [round(min(1.0, val / norm_ref), 2) for val in rms_list]


_EMOTION_JA_CUES: dict[str, str] = {
    "neutral": "自然で聞き取りやすいアナウンス口調",
    "happy": "明るく楽しげで生き生きとした口調",
    "worried": "少し心配そうで寄り添う優しい口調",
    "angry": "力強く真剣で警告するような口調",
    "surprised": "驚いて興味を引くメリハリのある口調",
    "thinking": "考えながら落ち着いて語りかける口調",
    "serious": "真剣で説得力のある落ち着いた解説口調",
}


def _synthesize_gemini_tts(
    spoken: str,
    voice_name: str,
    *,
    style_prompt: str = "",
    emotion: str = "neutral",
    client: httpx.Client | None = None,
) -> bytes:
    cfg = load_settings()
    if cfg.ai_mode != "GEMINI" or not cfg.gemini_api_key:
        raise TTSError("Cần bật chế độ Gemini và nhập GEMINI_API_KEY trong Cài đặt để dùng Gemini TTS.", status_code=400)
    model = cfg.gemini_tts_model or "gemini-2.5-flash-preview-tts"
    voice = voice_name or cfg.gemini_tts_voice or "Kore"
    url = f"{GEMINI_API_BASE}/models/{model}:generateContent"
    headers = {"Content-Type": "application/json", "x-goog-api-key": cfg.gemini_api_key}
    cue = style_prompt.strip() or _EMOTION_JA_CUES.get(emotion, _EMOTION_JA_CUES["neutral"])
    body = {
        "contents": [
            {
                "role": "user",
                "parts": [{"text": f"次の日本語を指定の口調で自然に読んでください。口調指示: {cue}\nテキスト:\n{spoken}"}],
            }
        ],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {
                "voiceConfig": {
                    "prebuiltVoiceConfig": {"voiceName": voice},
                }
            },
        },
    }
    try:
        if client is not None:
            res = client.post(url, headers=headers, json=body, timeout=60.0)
        else:
            with httpx.Client(timeout=60.0) as c:
                res = c.post(url, headers=headers, json=body)
    except httpx.HTTPError as exc:
        raise TTSError(f"Lỗi kết nối Gemini TTS: {exc}", status_code=502) from exc

    if res.status_code in (401, 403):
        raise TTSError("GEMINI_API_KEY không hợp lệ hoặc bị từ chối cho TTS.", status_code=401)
    if res.status_code >= 400:
        raise TTSError(f"Gemini TTS lỗi HTTP {res.status_code}: {res.text[:250]}", status_code=502)

    data = res.json()
    for cand in data.get("candidates") or []:
        for part in (cand.get("content", {}).get("parts") or []):
            inline = part.get("inlineData") or part.get("inline_data")
            if inline and inline.get("data"):
                raw_audio = base64.b64decode(inline["data"])
                mime = (inline.get("mimeType") or "").lower()
                record_ai_usage("gemini", model, "tts", 0, 0, False, "ok")
                if "pcm" in mime or "l16" in mime or not raw_audio.startswith(b"RIFF"):
                    rate = 24000
                    if "rate=" in mime:
                        try:
                            rate = int(mime.split("rate=")[1].split(";")[0].strip())
                        except ValueError:
                            pass
                    return _pcm_24khz_to_wav(raw_audio, rate=rate)
                return raw_audio
    raise TTSError("Gemini TTS không trả về luồng âm thanh.", status_code=502)


def _synthesize_elevenlabs(spoken: str, voice_id: str, client: httpx.Client | None = None) -> tuple[bytes, str]:
    cfg = load_settings()
    if not cfg.elevenlabs_api_key:
        raise TTSError("Chưa nhập ELEVENLABS_API_KEY trong Cài đặt.", status_code=400)
    vid = (voice_id or cfg.elevenlabs_voice_id).strip()
    if not vid:
        raise TTSError("Chưa nhập ElevenLabs Voice ID.", status_code=400)
    url = f"https://api.elevenlabs.io/v1/text-to-speech/{vid}"
    headers = {"xi-api-key": cfg.elevenlabs_api_key, "Content-Type": "application/json"}
    body = {"text": spoken, "model_id": "eleven_multilingual_v2"}
    try:
        if client is not None:
            res = client.post(url, headers=headers, json=body, timeout=60.0)
        else:
            with httpx.Client(timeout=60.0) as c:
                res = c.post(url, headers=headers, json=body)
    except httpx.HTTPError as exc:
        raise TTSError(f"Lỗi kết nối ElevenLabs: {exc}", status_code=502) from exc
    if res.status_code >= 400:
        raise TTSError(f"ElevenLabs lỗi HTTP {res.status_code}: {res.text[:200]}", status_code=502)
    return res.content, ".mp3"


def _synthesize_edge_tts(
    spoken: str,
    voice_name: str,
    *,
    speed: float = 1.0,
    pitch: float = 0.0,
) -> tuple[bytes, str]:
    try:
        import edge_tts  # type: ignore[import-not-found]
    except ImportError as exc:
        raise TTSError("Chưa cài package `edge-tts` trong .venv.", status_code=400) from exc

    valid_ids = {v["id"] for v in EDGE_JA_VOICES}
    voice = voice_name if voice_name in valid_ids else "ja-JP-KeitaNeural"
    rate_pct = max(-50, min(100, round((speed - 1.0) * 100)))
    rate_str = f"{rate_pct:+d}%"
    pitch_hz = max(-30, min(30, round(pitch * 200)))
    pitch_str = f"{pitch_hz:+d}Hz"

    with tempfile.TemporaryDirectory(prefix="edge-tts-") as tmp:
        out_mp3 = Path(tmp) / "speech.mp3"

        async def _save() -> None:
            comm = edge_tts.Communicate(spoken, voice=voice, rate=rate_str, pitch=pitch_str)
            await comm.save(str(out_mp3))

        # Run in worker thread so it works cleanly regardless of active uvicorn event loop
        try:
            with ThreadPoolExecutor(max_workers=1) as pool:
                pool.submit(lambda: asyncio.run(_save())).result(timeout=45)
        except Exception as exc:
            raise TTSError(f"Edge Neural TTS gặp lỗi: {exc}", status_code=502) from exc

        if not out_mp3.is_file() or out_mp3.stat().st_size < 100:
            raise TTSError("Edge Neural TTS không tạo được dữ liệu âm thanh.", status_code=502)
        return out_mp3.read_bytes(), ".mp3"


def _synthesize_macos_say(
    spoken: str,
    voice_name: str,
    *,
    speed: float = 1.0,
) -> tuple[bytes, str]:
    say_bin = Path("/usr/bin/say")
    if not say_bin.is_file():
        raise TTSError("macOS `/usr/bin/say` không khả dụng trên hệ điều hành này.", status_code=400)
    voice = voice_name.strip() if voice_name.strip() in {v["id"] for v in MACOS_JA_VOICES} else "Kyoko"
    wpm = max(100, min(320, round(185 * speed)))
    with tempfile.TemporaryDirectory(prefix="macos-say-") as tmp:
        out_aiff = Path(tmp) / "speech.aiff"
        try:
            proc = subprocess.run(
                [str(say_bin), "-v", voice, "-r", str(wpm), "-o", str(out_aiff), spoken],
                check=False,
                stdin=subprocess.DEVNULL,
                capture_output=True,
                text=True,
                timeout=30,
            )
        except (OSError, subprocess.TimeoutExpired) as exc:
            raise TTSError(f"macOS say gặp lỗi: {exc}", status_code=502) from exc
        if proc.returncode != 0 or not out_aiff.is_file():
            detail = (proc.stderr or proc.stdout or f"exit={proc.returncode}")[:180]
            raise TTSError(f"macOS say không tạo được giọng `{voice}`: {detail}", status_code=502)
        return out_aiff.read_bytes(), ".aiff"


def synthesize_tts(
    *,
    engine: Literal["edge_tts", "voicevox", "aivisspeech", "gemini_tts", "elevenlabs", "macos_say"],
    style_id: int = 3,
    voice_name: str = "Kore",
    text_ja: str,
    reading_ja: str | None = None,
    reading_dict: dict[str, str] | None = None,
    speed: float = 1.0,
    pitch: float = 0.0,
    intonation: float = 1.0,
    volume: float = 1.0,
    style_prompt: str = "",
    emotion: str = "neutral",
    client: httpx.Client | None = None,
) -> tuple[bytes, int]:
    spoken = (reading_ja or "").strip() or apply_reading_dict(text_ja.strip(), reading_dict)
    if not spoken:
        raise TTSError("Nội dung thoại trống.", status_code=400)

    cache_payload = json.dumps(
        {
            "engine": engine,
            "style_id": style_id,
            "voice_name": voice_name,
            "spoken": spoken,
            "speed": round(speed, 3),
            "pitch": round(pitch, 3),
            "intonation": round(intonation, 3),
            "volume": round(volume, 3),
            "style_prompt": style_prompt.strip(),
            "emotion": emotion,
        },
        sort_keys=True,
        ensure_ascii=False,
    )
    digest = hashlib.sha256(cache_payload.encode("utf-8")).hexdigest()
    tts_cache_dir = get_cache_dir() / "tts"
    tts_cache_dir.mkdir(parents=True, exist_ok=True)
    cached_wav = tts_cache_dir / f"{digest}.wav"
    if cached_wav.is_file():
        wav_bytes = cached_wav.read_bytes()
        return wav_bytes, wav_duration_ms(wav_bytes)

    src_ext = ".wav"
    if engine == "edge_tts":
        raw_audio, src_ext = _synthesize_edge_tts(spoken, voice_name, speed=speed, pitch=pitch)
    elif engine == "macos_say":
        raw_audio, src_ext = _synthesize_macos_say(spoken, voice_name, speed=speed)
    elif engine == "gemini_tts":
        raw_audio = _synthesize_gemini_tts(
            spoken,
            voice_name,
            style_prompt=style_prompt,
            emotion=emotion,
            client=client,
        )
    elif engine == "elevenlabs":
        raw_audio, src_ext = _synthesize_elevenlabs(spoken, voice_name, client=client)
    else:
        base_url = _engine_url(engine)  # type: ignore[arg-type]
        label = "AivisSpeech" if engine == "aivisspeech" else "VOICEVOX"
        try:
            with httpx.Client(timeout=45.0) as c:
                q_res = c.post(f"{base_url}/audio_query", params={"text": spoken, "speaker": style_id})
                if q_res.status_code >= 400:
                    raise TTSError(f"{label} audio_query lỗi HTTP {q_res.status_code}: {q_res.text[:200]}")
                query_json = q_res.json()
                query_json["speedScale"] = max(0.5, min(2.0, speed))
                query_json["pitchScale"] = max(-0.15, min(0.15, pitch))
                query_json["intonationScale"] = max(0.0, min(2.0, intonation))
                query_json["volumeScale"] = max(0.0, min(2.0, volume))

                s_res = c.post(f"{base_url}/synthesis", params={"speaker": style_id}, json=query_json)
                if s_res.status_code >= 400:
                    raise TTSError(f"{label} synthesis lỗi HTTP {s_res.status_code}: {s_res.text[:200]}")
                raw_audio = s_res.content
        except httpx.HTTPError as exc:
            raise TTSError(
                f"Không kết nối được {label} tại {base_url}. Hãy đổi sang Edge Neural TTS (Miễn phí, không cần App), macOS Offline, hoặc mở {label}.",
                status_code=503,
            ) from exc

    norm_wav, dur_ms = normalize_audio_to_pcm_wav(raw_audio, src_ext)
    cached_wav.write_bytes(norm_wav)
    return norm_wav, dur_ms


def project_audio_dir(project_id: str) -> Path:
    path = get_cache_dir() / "project_audio" / project_id
    path.mkdir(parents=True, exist_ok=True)
    return path


def scene_audio_file(project_id: str, scene_id: str) -> Path:
    return project_audio_dir(project_id) / f"{scene_id}.wav"


def sync_scene_from_wav(
    *,
    project_id: str,
    scene: dict[str, Any],
    wav_bytes: bytes,
    fps: int,
    line_timings_ms: list[tuple[int, int, str, str | None]] | None = None,
) -> dict[str, Any]:
    pause_after = int(scene.get("pause_after_ms", 400))
    if pause_after > 0:
        combined_wav, _ = concat_pcm_wavs([(wav_bytes, pause_after)])
    else:
        combined_wav = wav_bytes

    out_path = scene_audio_file(project_id, scene["scene_id"])
    out_path.write_bytes(combined_wav)

    total_ms = wav_duration_ms(combined_wav)
    total_frames = max(fps, ceil(total_ms * fps / 1000))

    subtitle_lines: list[dict[str, Any]] = []
    if line_timings_ms:
        for s_ms, e_ms, txt, spk in line_timings_ms:
            s_frame = max(0, round(s_ms * fps / 1000))
            e_frame = min(total_frames, max(s_frame + 1, round(e_ms * fps / 1000)))
            subtitle_lines.extend(split_narration_for_subtitles(txt, s_frame, e_frame, speaker_id=spk))
    else:
        voice_ms = wav_duration_ms(wav_bytes)
        voice_end_frame = min(total_frames, max(2, round(voice_ms * fps / 1000)))
        subtitle_lines = split_narration_for_subtitles(scene["narration_ja"], 0, voice_end_frame)

    envelope = compute_audio_envelope(combined_wav, fps, total_frames)

    updated = dict(scene)
    updated["duration_frames"] = total_frames
    updated["subtitle_lines"] = subtitle_lines
    updated["audio_envelope"] = envelope
    return updated


def generate_project_tts(project_id: str, scene_ids: list[str] | None = None) -> dict[str, Any]:
    project = get_project(project_id)
    if not project:
        raise TTSError("Không tìm thấy dự án.", status_code=404)
    storyboard = project.get("storyboard")
    if not storyboard or not storyboard.get("scenes"):
        raise TTSError("Dự án chưa có Storyboard. Hãy tạo hoặc import Phân cảnh trước.", status_code=400)

    fps = int(storyboard.get("fps", 30))
    reading_dict = project.get("reading_dict") or {}
    speakers = {sp["id"]: sp for sp in (project.get("speakers") or []) if "id" in sp}
    default_speaker = next(iter(speakers.values()), {
        "id": "main",
        "engine": load_settings().default_tts_engine,
        "style_id": 3,
        "voice_name": load_settings().gemini_tts_voice,
        "speed": 1.0,
        "pitch": 0.0,
        "intonation": 1.0,
        "volume": 1.0,
    })

    target_set = set(scene_ids) if scene_ids else None
    new_scenes: list[dict[str, Any]] = []
    processed = 0

    for scene in storyboard["scenes"]:
        sid = scene["scene_id"]
        if target_set is not None and sid not in target_set:
            new_scenes.append(scene)
            continue

        if scene.get("audio_asset_id"):
            asset = get_asset(scene["audio_asset_id"])
            if asset and Path(asset["path"]).is_file():
                wav_bytes, _ = normalize_audio_to_pcm_wav(Path(asset["path"]).read_bytes(), Path(asset["path"]).suffix)
                new_scenes.append(sync_scene_from_wav(project_id=project_id, scene=scene, wav_bytes=wav_bytes, fps=fps))
                processed += 1
                continue

        dialogue = scene.get("dialogue") or []
        if dialogue:
            segs: list[tuple[bytes, int]] = []
            raw_meta: list[tuple[str, str | None]] = []
            for idx, line in enumerate(dialogue):
                spk = speakers.get(line.get("speaker_id", ""), default_speaker)
                engine = spk.get("engine", "voicevox")
                if line.get("audio_asset_id"):
                    asset = get_asset(line["audio_asset_id"])
                    if not asset or not Path(asset["path"]).is_file():
                        raise TTSError(f"Không tìm thấy audio thủ công của câu {line['id']}.", status_code=404)
                    wav_bytes, dur_ms = normalize_audio_to_pcm_wav(Path(asset["path"]).read_bytes(), Path(asset["path"]).suffix)
                else:
                    if engine == "manual":
                        raise TTSError(
                            f"Nhân vật '{spk.get('name', spk.get('id'))}' đang chọn chế độ thủ công nhưng câu '{line['id']}' chưa có file audio.",
                            status_code=400,
                        )
                    wav_bytes, dur_ms = synthesize_tts(
                        engine=engine,
                        style_id=int(spk.get("style_id", 3)),
                        voice_name=str(spk.get("voice_name") or load_settings().gemini_tts_voice),
                        text_ja=line["text_ja"],
                        reading_ja=line.get("reading_ja"),
                        reading_dict=reading_dict,
                        speed=float(line.get("speed") if line.get("speed") is not None else spk.get("speed", 1.0)),
                        pitch=float(line.get("pitch") if line.get("pitch") is not None else spk.get("pitch", 0.0)),
                        intonation=float(spk.get("intonation", 1.0)),
                        volume=float(spk.get("volume", 1.0)),
                        style_prompt=str(line.get("voice_style_prompt") or scene.get("voice_style_prompt") or ""),
                        emotion=str(line.get("emotion") or "neutral"),
                    )
                line["duration_ms"] = dur_ms
                pause = int(line.get("pause_ms", 350)) if idx < len(dialogue) - 1 else 0
                segs.append((wav_bytes, pause))
                raw_meta.append((line["text_ja"], line.get("speaker_id")))

            combined_voice, timings = concat_pcm_wavs(segs)
            line_timings_ms = [
                (s_ms, e_ms, txt, spk_id)
                for (s_ms, e_ms), (txt, spk_id) in zip(timings, raw_meta)
            ]
            synced = sync_scene_from_wav(
                project_id=project_id,
                scene=scene,
                wav_bytes=combined_voice,
                fps=fps,
                line_timings_ms=line_timings_ms,
            )
            synced["dialogue"] = dialogue
            new_scenes.append(synced)
        else:
            spk_id = None
            if scene.get("characters"):
                spk_id = scene["characters"][0].get("speaker_id") or scene["characters"][0].get("id")
            spk = speakers.get(spk_id or "", default_speaker)
            engine = spk.get("engine", "voicevox")
            if engine == "manual":
                raise TTSError(
                    f"Cảnh {sid} đang chọn giọng thủ công. Hãy tải lên file .wav/.mp3 cho cảnh này hoặc đổi giọng sang VOICEVOX/AivisSpeech/Gemini TTS.",
                    status_code=400,
                )
            first_emotion = str(scene["characters"][0].get("emotion") or "neutral") if scene.get("characters") else "neutral"
            wav_bytes, _ = synthesize_tts(
                engine=engine,
                style_id=int(spk.get("style_id", 3)),
                voice_name=str(spk.get("voice_name") or load_settings().gemini_tts_voice),
                text_ja=scene["narration_ja"],
                reading_ja=scene.get("narration_reading_ja"),
                reading_dict=reading_dict,
                speed=float(spk.get("speed", 1.0)),
                pitch=float(spk.get("pitch", 0.0)),
                intonation=float(spk.get("intonation", 1.0)),
                volume=float(spk.get("volume", 1.0)),
                style_prompt=str(scene.get("voice_style_prompt") or ""),
                emotion=first_emotion,
            )
            new_scenes.append(sync_scene_from_wav(project_id=project_id, scene=scene, wav_bytes=wav_bytes, fps=fps))
        processed += 1

    storyboard["scenes"] = new_scenes
    updated_project = update_project(project_id, {"storyboard": storyboard})
    return {
        "project": updated_project,
        "processed_scenes": processed,
        "total_duration_seconds": round(sum(s["duration_frames"] for s in new_scenes) / fps, 2),
    }


def generate_credits_text(project: dict[str, Any]) -> str:
    lines = [
        f"=== Credits: {project.get('title')} ===",
        f"Channel: {project.get('channel_name')}",
        "",
        "[Voice / TTS]",
    ]
    used_voices = set()
    for sp in project.get("speakers") or []:
        engine = sp.get("engine", "manual")
        label = sp.get("speaker_label") or sp.get("name")
        if engine == "edge_tts":
            used_voices.add(f"- Edge Neural TTS: {sp.get('voice_name', 'ja-JP-KeitaNeural')}")
        elif engine == "macos_say":
            used_voices.add(f"- macOS Say TTS: {sp.get('voice_name', 'Kyoko')}")
        elif engine == "voicevox":
            used_voices.add(f"- VOICEVOX: {label} (style_id={sp.get('style_id')})")
        elif engine == "aivisspeech":
            used_voices.add(f"- AivisSpeech: {label} (style_id={sp.get('style_id')})")
        elif engine == "gemini_tts":
            used_voices.add(f"- Gemini TTS: {sp.get('voice_name', 'Kore')}")
        elif engine == "elevenlabs":
            used_voices.add(f"- ElevenLabs TTS: {sp.get('name')}")
        else:
            used_voices.add(f"- Manual / Custom Audio: {sp.get('name')}")
    lines.extend(sorted(used_voices) or ["- Manual / Silent"])

    lines.extend(["", "[Assets & Music]"])
    referenced_ids: set[str] = set()
    sb = project.get("storyboard") or {}
    if sb.get("bgm_asset_id"):
        referenced_ids.add(sb["bgm_asset_id"])
    if project.get("bgm_asset_id"):
        referenced_ids.add(project["bgm_asset_id"])
    for scene in sb.get("scenes") or []:
        for key in ("background_asset_id", "evidence_asset_id", "sfx_asset_id", "audio_asset_id", "video_asset_id"):
            if scene.get(key):
                referenced_ids.add(scene[key])
        for sec_id in scene.get("secondary_asset_ids") or []:
            if sec_id:
                referenced_ids.add(sec_id)
        for ch in scene.get("characters") or []:
            if ch.get("sprite_asset_id"):
                referenced_ids.add(ch["sprite_asset_id"])

    asset_lines = []
    for aid in sorted(referenced_ids):
        asset = get_asset(aid)
        if asset:
            credit = asset.get("credit") or asset.get("name")
            lic = asset.get("license") or "user-owned"
            src = f" — {asset['source_url']}" if asset.get("source_url") else ""
            asset_lines.append(f"- [{asset['kind']}] {asset['name']}: {credit} ({lic}){src}")
    lines.extend(asset_lines or ["- Built-in procedural / v2 template assets (original)"])

    if project.get("source_notes"):
        lines.extend(["", "[Sources / References]", project["source_notes"]])
    return "\n".join(lines).strip() + "\n"
