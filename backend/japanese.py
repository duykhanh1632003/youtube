from __future__ import annotations

import re
from typing import Any

KINSOKU_START = set("。、．，！？!?・：；）」』】〉》〕］｝〜ーっぁぃぅぇぉゃゅょゎァィゥェォャュョヮッ")
PARTICLES = set("はがをにでとへもやかの")
SENTENCE_END = set("。！？!?")
CLAUSE_END = set("、，,")


def _char_class(ch: str) -> str:
    code = ord(ch)
    if 0x30A0 <= code <= 0x30FF:
        return "katakana"
    if 0x4E00 <= code <= 0x9FFF or 0x3400 <= code <= 0x4DBF:
        return "kanji"
    if 0x3040 <= code <= 0x309F:
        return "hiragana"
    if ch.isascii() and ch.isalnum():
        return "ascii"
    return "other"


def apply_reading_dict(text_ja: str, reading_dict: dict[str, str] | None) -> str:
    if not reading_dict:
        return text_ja
    result = text_ja
    for term in sorted(reading_dict.keys(), key=len, reverse=True):
        reading = reading_dict.get(term, "")
        if term and reading:
            result = result.replace(term, reading)
    return result


def _best_split_index(text: str, max_chars: int) -> int:
    n = len(text)
    if n <= max_chars:
        return n
    ideal = min(max_chars, max(6, round(n / 2)))
    best_idx = max_chars
    best_score = -10**9

    low = max(4, min(ideal - 6, max_chars - 8))
    high = min(n - 2, max_chars)
    for idx in range(low, high + 1):
        prev_ch = text[idx - 1]
        next_ch = text[idx]
        if next_ch in KINSOKU_START:
            continue
        score = -abs(idx - ideal) * 2
        if prev_ch in SENTENCE_END:
            score += 60
        elif prev_ch in CLAUSE_END:
            score += 45
        elif prev_ch in PARTICLES and _char_class(next_ch) != "hiragana":
            score += 28
        elif _char_class(prev_ch) == "hiragana" and _char_class(next_ch) in {"kanji", "katakana"}:
            score += 18
        elif prev_ch == " ":
            score += 25

        # Penalize breaking inside contiguous katakana, kanji, or ASCII runs
        c_prev = _char_class(prev_ch)
        c_next = _char_class(next_ch)
        if c_prev == c_next and c_prev in {"katakana", "ascii", "kanji"}:
            score -= 35

        if score > best_score:
            best_score = score
            best_idx = idx

    # Avoid kinsoku if fallback was hit
    while best_idx < n and text[best_idx] in KINSOKU_START and best_idx > 2:
        best_idx -= 1
    return best_idx


def wrap_japanese_subtitle(text_ja: str, max_chars: int = 20) -> str:
    clean = re.sub(r"\s+", " ", text_ja.strip())
    if not clean or len(clean) <= max_chars:
        return clean
    split = _best_split_index(clean, max_chars)
    first = clean[:split].strip()
    second = clean[split:].strip()
    if not second:
        return first
    if len(second) > max_chars + 4:
        second_split = _best_split_index(second, max_chars)
        tail = second[second_split:].strip()
        second = second[:second_split].strip() + (f" {tail}" if tail else "")
    return f"{first}\n{second}"


def split_clauses(text_ja: str, max_cue_chars: int = 36) -> list[str]:
    clean = re.sub(r"\s+", " ", text_ja.strip())
    if not clean:
        return []
    # Split on Japanese sentence endings first
    raw_parts = [p.strip() for p in re.split(r"(?<=[。！？!?])", clean) if p.strip()]
    cues: list[str] = []
    for part in raw_parts:
        if len(part) <= max_cue_chars:
            cues.append(part)
            continue
        # Sub-split on commas
        sub_parts = [s.strip() for s in re.split(r"(?<=[、，])", part) if s.strip()]
        buf = ""
        for sub in sub_parts:
            if not buf:
                buf = sub
            elif len(buf) + len(sub) <= max_cue_chars:
                buf += sub
            else:
                cues.append(buf)
                buf = sub
        if buf:
            # If a single clause is still very long, split cleanly
            while len(buf) > max_cue_chars:
                idx = _best_split_index(buf, max_cue_chars)
                cues.append(buf[:idx].strip())
                buf = buf[idx:].strip()
            if buf:
                cues.append(buf)
    return cues


def split_narration_for_subtitles(
    text_ja: str,
    start_frame: int,
    end_frame: int,
    speaker_id: str | None = None,
    max_cue_chars: int = 36,
) -> list[dict[str, Any]]:
    total = max(1, end_frame - start_frame)
    clauses = split_clauses(text_ja, max_cue_chars=max_cue_chars)
    if not clauses:
        return []
    weights = [max(1, len(c)) for c in clauses]
    total_w = sum(weights)
    cues: list[dict[str, Any]] = []
    cursor = start_frame
    for idx, (clause, w) in enumerate(zip(clauses, weights)):
        if idx == len(clauses) - 1:
            cue_end = end_frame
        else:
            span = max(1, round(total * w / total_w))
            cue_end = min(end_frame - (len(clauses) - 1 - idx), cursor + span)
        cues.append(
            {
                "start_frame": cursor,
                "end_frame": max(cursor + 1, cue_end),
                "text_ja": wrap_japanese_subtitle(clause, max_chars=20),
                "speaker_id": speaker_id,
            }
        )
        cursor = cues[-1]["end_frame"]
    return cues


def _format_srt_ts(seconds: float) -> str:
    ms_total = max(0, round(seconds * 1000))
    hours, rem = divmod(ms_total, 3_600_000)
    minutes, rem = divmod(rem, 60_000)
    secs, ms = divmod(rem, 1000)
    return f"{hours:02d}:{minutes:02d}:{secs:02d},{ms:03d}"


def build_srt(scenes: list[dict[str, Any]], fps: int, start_times_sec: list[float] | None = None) -> str:
    lines: list[str] = []
    index = 1
    scene_start_sec = 0.0
    for idx, scene in enumerate(scenes):
        if start_times_sec and idx < len(start_times_sec):
            scene_start_sec = float(start_times_sec[idx])
        dur = max(1, int(scene.get("duration_frames", fps)))
        subs = scene.get("subtitle_lines") or []
        if not subs and scene.get("narration_ja"):
            subs = split_narration_for_subtitles(scene["narration_ja"], 0, dur)
        for cue in subs:
            s_sec = scene_start_sec + int(cue["start_frame"]) / fps
            e_sec = scene_start_sec + int(cue["end_frame"]) / fps
            if e_sec <= s_sec:
                e_sec = s_sec + (1.0 / fps)
            lines.append(str(index))
            lines.append(f"{_format_srt_ts(s_sec)} --> {_format_srt_ts(e_sec)}")
            lines.append(cue["text_ja"])
            lines.append("")
            index += 1
        if not start_times_sec:
            scene_start_sec += dur / fps
    return "\n".join(lines).strip() + "\n" if lines else ""


def check_japanese_script_local(script: dict[str, Any]) -> dict[str, Any]:
    findings: list[dict[str, Any]] = []
    scenes = script.get("scenes") or []
    desu_masu_count = 0
    da_dearu_count = 0

    for scene in scenes:
        sid = scene.get("scene_id", "unknown")
        narration = (scene.get("narration_ja") or "").strip()
        if not narration:
            findings.append(
                {
                    "severity": "error",
                    "scene_id": sid,
                    "issue": "Cảnh chưa có lời thoại tiếng Nhật.",
                    "suggestion": "Thêm narration_ja hoặc dialogue cho cảnh này.",
                }
            )
            continue
        if len(narration) > 220:
            findings.append(
                {
                    "severity": "warning",
                    "scene_id": sid,
                    "issue": f"Lời thoại dài ({len(narration)} ký tự), dễ vượt 12 giây/cảnh.",
                    "suggestion": "Tách thành 2 cảnh ngắn để giữ nhịp xem YouTube tốt hơn.",
                }
            )
        sentences = [s.strip() for s in re.split(r"[。！？!?]", narration) if s.strip()]
        for sent in sentences:
            if sent.endswith(("です", "ます", "でした", "ました", "ません", "でしょう", "くださいね", "ですね", "ますね", "ますか", "ですか")):
                desu_masu_count += 1
            elif sent.endswith(("だ", "である", "だった", "ない", "る", "た")):
                da_dearu_count += 1

        if re.search(r"[0-9]{4,}", narration) and not scene.get("narration_reading_ja"):
            findings.append(
                {
                    "severity": "info",
                    "scene_id": sid,
                    "issue": "Có số lớn hoặc năm trong câu nhưng chưa có narration_reading_ja.",
                    "suggestion": "Nghe thử TTS xem số được đọc đúng chưa, hoặc bổ sung từ điển phát âm.",
                }
            )

    if desu_masu_count > 0 and da_dearu_count > 0:
        findings.append(
            {
                "severity": "warning",
                "scene_id": None,
                "issue": f"Có sự pha trộn văn phong です・ます ({desu_masu_count} câu) và thể ngắn/だ ({da_dearu_count} câu).",
                "suggestion": "Kiểm tra lại để giữ văn phong thống nhất (thường là です・ます cho video giải thích).",
            }
        )

    score = max(40, 100 - sum(15 if f["severity"] == "error" else 7 if f["severity"] == "warning" else 2 for f in findings))
    return {
        "overall_score": score,
        "japanese_naturalness_note": f"Kiểm tra cục bộ {len(scenes)} cảnh: phát hiện {len(findings)} lưu ý.",
        "findings": findings,
    }
