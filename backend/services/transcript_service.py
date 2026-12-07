from __future__ import annotations

import html
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from typing import Any
import xml.etree.ElementTree as ET

import httpx

from backend.config import effective_ai_mode
from backend.pipeline_schemas import AudioTranscriptSchema, CompetitorDeconstructionSchema
from backend.providers.ai_router import has_active_ai_for_role, resolve_provider_for_role
from backend.providers.gemini import GeminiError, GeminiProvider
from backend.services.research_service import ResearchError, extract_video_id, fetch_video_intel

_TIME_RANGE_RE = re.compile(
    r"(?:(\d{1,2}):)?(\d{2}):(\d{2})[.,](\d{3})\s*-->\s*(?:(\d{1,2}):)?(\d{2}):(\d{2})[.,](\d{3})"
)
_INLINE_TAG_RE = re.compile(r"<[^>]+>")


def find_yt_dlp() -> list[str] | None:
    """Locate yt-dlp binary inside current Python environment or PATH."""
    local_bin = Path(sys.executable).parent / "yt-dlp"
    if local_bin.is_file():
        return [str(local_bin)]
    which_bin = shutil.which("yt-dlp")
    if which_bin:
        return [which_bin]
    return None


def _hms_to_sec(h: str | None, m: str, s: str, ms: str) -> float:
    return int(h or 0) * 3600 + int(m) * 60 + int(s) + int(ms) / 1000.0


def _norm_caption_cmp(text: str) -> str:
    return re.sub(r"[\s、。「」『』！？,.!?・]+", "", text)


def parse_vtt_or_srt(raw_text: str) -> list[dict[str, Any]]:
    """Parse VTT/SRT subtitle text into deduplicated timestamped segments."""
    segments: list[dict[str, Any]] = []
    lines = raw_text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    idx = 0
    while idx < len(lines):
        line = lines[idx].strip()
        match = _TIME_RANGE_RE.search(line)
        if not match:
            idx += 1
            continue
        start_sec = round(_hms_to_sec(match.group(1), match.group(2), match.group(3), match.group(4)), 2)
        end_sec = round(_hms_to_sec(match.group(5), match.group(6), match.group(7), match.group(8)), 2)
        idx += 1
        cue_lines: list[str] = []
        while idx < len(lines) and lines[idx].strip():
            cleaned = _INLINE_TAG_RE.sub("", lines[idx])
            cleaned = html.unescape(cleaned).strip()
            if cleaned and not cleaned.startswith("NOTE "):
                cue_lines.append(cleaned)
            idx += 1
        text = " ".join(cue_lines).strip()
        if not text:
            continue

        norm = _norm_caption_cmp(text)
        if not norm:
            continue
        # Collapse YouTube auto-caption rolling progressive lines
        if segments:
            prev_norm = _norm_caption_cmp(segments[-1]["text"])
            if norm == prev_norm:
                segments[-1]["end_sec"] = max(segments[-1]["end_sec"], end_sec)
                continue
            if len(norm) > len(prev_norm) and norm.startswith(prev_norm) and (end_sec - segments[-1]["start_sec"]) <= 12.0:
                segments[-1]["text"] = text
                segments[-1]["end_sec"] = max(segments[-1]["end_sec"], end_sec)
                continue
            if prev_norm.endswith(norm) and len(prev_norm) >= len(norm):
                continue

        segments.append({"start_sec": start_sec, "end_sec": max(start_sec + 0.1, end_sec), "text": text})
    return segments


def _fetch_timedtext_segments(client: httpx.Client, video_id: str) -> list[dict[str, Any]]:
    for params in ({"lang": "ja", "v": video_id}, {"lang": "ja-JP", "v": video_id}, {"lang": "ja", "kind": "asr", "v": video_id}):
        try:
            res = client.get("https://www.youtube.com/api/timedtext", params=params, timeout=6.0)
            if res.status_code == 200 and "<text" in res.text:
                root = ET.fromstring(res.text)
                segs: list[dict[str, Any]] = []
                for node in root.findall(".//text"):
                    txt = html.unescape("".join(node.itertext())).replace("\n", " ").strip()
                    if not txt:
                        continue
                    start = float(node.attrib.get("start") or 0.0)
                    dur = float(node.attrib.get("dur") or 2.5)
                    segs.append({"start_sec": round(start, 2), "end_sec": round(start + max(0.2, dur), 2), "text": txt})
                if segs:
                    return segs[:400]
        except (httpx.HTTPError, ET.ParseError, ValueError):
            continue
    return []


def _extract_subs_via_yt_dlp(video_url: str, video_id: str) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    cmd_base = find_yt_dlp()
    if not cmd_base:
        return [], {}

    info_meta: dict[str, Any] = {}
    with tempfile.TemporaryDirectory(prefix="yt-sub-") as tmp:
        tmp_dir = Path(tmp)
        cmd = [
            *cmd_base,
            "--skip-download",
            "--write-subs",
            "--write-auto-subs",
            "--sub-langs", "ja,ja-orig,ja-JP",
            "--sub-format", "vtt/srt/best",
            "--write-info-json",
            "--no-playlist",
            "-o", f"{tmp_dir}/%(id)s.%(ext)s",
            video_url,
        ]
        try:
            subprocess.run(cmd, check=False, capture_output=True, text=True, timeout=45)
        except (OSError, subprocess.TimeoutExpired):
            return [], {}

        info_file = tmp_dir / f"{video_id}.info.json"
        if info_file.is_file():
            try:
                raw_info = json.loads(info_file.read_text(encoding="utf-8", errors="replace"))
                info_meta = {
                    "title": raw_info.get("title") or "",
                    "channel_title": raw_info.get("channel") or raw_info.get("uploader") or "",
                    "duration_sec": int(raw_info.get("duration") or 0),
                    "views": int(raw_info.get("view_count") or 0),
                    "likes": int(raw_info.get("like_count") or 0),
                    "description": (raw_info.get("description") or "")[:2000],
                    "tags": (raw_info.get("tags") or [])[:20],
                    "thumbnail_url": raw_info.get("thumbnail") or "",
                }
            except ValueError:
                pass

        sub_files = sorted(
            [p for p in tmp_dir.iterdir() if p.suffix.lower() in {".vtt", ".srt"}],
            key=lambda p: (0 if ".ja." in p.name else 1, p.stat().st_size * -1),
        )
        for sf in sub_files:
            parsed = parse_vtt_or_srt(sf.read_text(encoding="utf-8", errors="replace"))
            if parsed:
                return parsed[:400], info_meta
    return [], info_meta


def _transcribe_audio_via_gemini(
    video_url: str,
    video_id: str,
    *,
    gemini_provider: GeminiProvider | None = None,
) -> list[dict[str, Any]]:
    if effective_ai_mode() != "GEMINI" and gemini_provider is None:
        return []
    cmd_base = find_yt_dlp()
    if not cmd_base:
        return []

    with tempfile.TemporaryDirectory(prefix="yt-aud-") as tmp:
        tmp_dir = Path(tmp)
        out_tpl = str(tmp_dir / f"{video_id}.%(ext)s")
        cmd = [
            *cmd_base,
            "-f", "worstaudio[filesize<18M]/bestaudio[filesize<18M]/worstaudio",
            "--extract-audio",
            "--audio-format", "mp3",
            "--audio-quality", "7",
            "--no-playlist",
            "-o", out_tpl,
            video_url,
        ]
        try:
            subprocess.run(cmd, check=False, capture_output=True, text=True, timeout=90)
        except (OSError, subprocess.TimeoutExpired):
            return []

        audio_files = [p for p in tmp_dir.iterdir() if p.is_file() and p.suffix.lower() in {".mp3", ".m4a", ".webm", ".opus", ".wav"}]
        if not audio_files:
            return []
        target = audio_files[0]
        raw = target.read_bytes()
        if not raw or len(raw) > 19 * 1024 * 1024:
            return []

        mime = "audio/mpeg" if target.suffix.lower() == ".mp3" else "audio/mp4" if target.suffix.lower() == ".m4a" else "audio/webm"
        provider = gemini_provider or GeminiProvider()
        prompt = (
            "Hãy nghe file audio tiếng Nhật đính kèm và chép lại toàn bộ lời thoại tiếng Nhật theo từng câu kèm mốc thời gian.\n"
            "Trả về CHỈ MỘT JSON hợp lệ: {\"segments\": [{\"start_sec\": 0.0, \"end_sec\": 4.2, \"text\": \"...\"}]}"
        )
        try:
            res = provider.generate_structured_multimodal(
                stage="review",
                prompt=prompt,
                schema_cls=AudioTranscriptSchema,
                images=[(mime, raw)],
            )
            return list((res.get("data") or {}).get("segments") or [])
        except GeminiError:
            return []


def format_timestamp(sec: float) -> str:
    total = max(0, int(round(sec)))
    m, s = divmod(total, 60)
    h, m = divmod(m, 60)
    return f"{h}:{m:02d}:{s:02d}" if h else f"{m}:{s:02d}"


def _segments_from_plain_text(raw_text: str) -> list[dict[str, Any]]:
    raw = raw_text.strip()
    if not raw:
        return []
    parsed = parse_vtt_or_srt(raw)
    if parsed:
        return parsed
    lines = [ln.strip() for ln in re.split(r"(?:\n+|(?<=[。！？]))", raw) if ln.strip()]
    segs: list[dict[str, Any]] = []
    cursor = 0.0
    for ln in lines[:400]:
        dur = max(1.5, min(14.0, len(ln) / 5.5))
        segs.append({"start_sec": round(cursor, 2), "end_sec": round(cursor + dur, 2), "text": ln})
        cursor += dur
    return segs


def _local_deconstruct_beats(segments: list[dict[str, Any]], title: str) -> dict[str, Any]:
    if not segments:
        return {
            "summary_vi": "Chưa lấy được lời thoại video này (có thể video không có lời/phụ đề hoặc chặn tải). Bạn có thể dán thủ công vào ô transcript.",
            "hook_pattern": "",
            "beats": [],
        }
    chunk_size = max(1, (len(segments) + 5) // 6)
    beats: list[dict[str, Any]] = []
    roles = ["hook", "problem", "point", "example", "twist", "cta"]
    for i in range(0, len(segments), chunk_size):
        grp = segments[i:i + chunk_size]
        b_idx = len(beats)
        role = roles[b_idx] if b_idx < len(roles) else "point"
        beats.append(
            {
                "beat_id": f"b{b_idx + 1}",
                "time_range": f"{format_timestamp(grp[0]['start_sec'])}-{format_timestamp(grp[-1]['end_sec'])}",
                "role": role,
                "original_ja": "\n".join(s["text"] for s in grp),
                "summary_vi": "(Chế độ Offline — bật Gemini để tự động dịch Việt và phân tích kỹ thuật giữ chân)",
                "retention_technique": "",
                "weakness_or_gap": "",
            }
        )
    return {
        "summary_vi": f"Đã tách {len(segments)} câu thoại từ '{title or 'video đối thủ'}' thành {len(beats)} nhịp nội dung.",
        "hook_pattern": "Xem nhịp b1 để tham khảo cách mở đầu",
        "beats": beats,
    }


def deconstruct_competitor_script(
    segments: list[dict[str, Any]],
    *,
    title: str = "",
    comments: list[str] | None = None,
    gemini_provider: GeminiProvider | None = None,
) -> dict[str, Any]:
    if not segments:
        return _local_deconstruct_beats(segments, title)
    if not has_active_ai_for_role("research") and gemini_provider is None:
        return _local_deconstruct_beats(segments, title)

    transcript_lines = [
        f"[{format_timestamp(s['start_sec'])}-{format_timestamp(s['end_sec'])}] {s['text']}"
        for s in segments[:220]
    ]
    prompt = (
        "Bạn là biên kịch & chuyên gia phân tích cấu trúc video YouTube Nhật Bản.\n"
        "Hãy giải phẫu transcript dưới đây thành các Beat (nhịp nội dung rõ ràng như hook / problem / point / example / twist / cta), dịch tóm tắt sang tiếng Việt cho mỗi Beat và chỉ ra kỹ thuật giữ chân người xem + lỗ hổng có thể làm tốt hơn.\n"
        "Trả về CHỈ MỘT JSON khớp schema:\n"
        "{\n"
        '  "summary_vi": "Tóm tắt mạch chính toàn video (2-3 câu tiếng Việt)",\n'
        '  "hook_pattern": "Công thức mở đầu 15-30s đầu",\n'
        '  "beats": [\n'
        '    {"beat_id": "b1", "time_range": "0:00-0:22", "role": "hook", "original_ja": "Nguyên văn đoạn thoại tiếng Nhật", "summary_vi": "Tóm tắt ý chính bằng tiếng Việt", "retention_technique": "Kỹ thuật giữ chân", "weakness_or_gap": "Điểm yếu hoặc câu hỏi còn bỏ ngỏ"}\n'
        "  ]\n"
        "}\n\n"
        f"Tiêu đề video: {title}\n"
        f"Top bình luận khán giả: {chr(10).join((comments or [])[:12]) or '(Không có)'}\n\n"
        f"Transcript có mốc thời gian:\n{chr(10).join(transcript_lines)[:12000]}"
    )
    try:
        provider = gemini_provider or resolve_provider_for_role("research")
        res = provider.generate_structured(
            stage="review",
            prompt=prompt,
            schema_cls=CompetitorDeconstructionSchema,
        )
        return res["data"]
    except GeminiError:
        return _local_deconstruct_beats(segments, title)


def extract_competitor_script(
    video_url_or_id: str,
    *,
    transcript_override: str = "",
    allow_audio_fallback: bool = True,
    client: httpx.Client | None = None,
    gemini_provider: GeminiProvider | None = None,
) -> dict[str, Any]:
    vid = extract_video_id(video_url_or_id)
    meta = fetch_video_intel(vid, client=client)

    segments: list[dict[str, Any]] = []
    source = "none"

    if transcript_override.strip():
        segments = _segments_from_plain_text(transcript_override)
        source = "manual_override"
    else:
        yt_segs, ytdlp_meta = _extract_subs_via_yt_dlp(meta["url"], vid)
        for k, v in ytdlp_meta.items():
            if v and not meta.get(k):
                meta[k] = v
        if yt_segs:
            segments = yt_segs
            source = "yt_dlp_subs"
        else:
            if client is not None:
                tt_segs = _fetch_timedtext_segments(client, vid)
            else:
                with httpx.Client(timeout=8.0) as c:
                    tt_segs = _fetch_timedtext_segments(c, vid)
            if tt_segs:
                segments = tt_segs
                source = "timedtext"
            elif allow_audio_fallback:
                aud_segs = _transcribe_audio_via_gemini(meta["url"], vid, gemini_provider=gemini_provider)
                if aud_segs:
                    segments = aud_segs
                    source = "gemini_audio"

    full_text = "\n".join(s["text"] for s in segments)
    if full_text and not meta.get("transcript"):
        meta["transcript"] = full_text[:12000]

    deconstruction = deconstruct_competitor_script(
        segments,
        title=meta.get("title", ""),
        comments=meta.get("top_comments", []),
        gemini_provider=gemini_provider,
    )
    return {
        "video": meta,
        "transcript_source": source,
        "segments": segments,
        "transcript_text": full_text,
        "deconstruction": deconstruction,
    }
