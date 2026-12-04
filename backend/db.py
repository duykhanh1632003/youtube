from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime, timezone
import json
from pathlib import Path
import sqlite3
from typing import Any
import uuid

from backend.config import ROOT, get_db_path


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _connect() -> sqlite3.Connection:
    db_path = get_db_path()
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(db_path, timeout=15, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


@contextmanager
def db_conn():
    conn = _connect()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    with db_conn() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS projects (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                topic TEXT NOT NULL,
                channel_name TEXT NOT NULL DEFAULT 'ココロの研究室',
                style_preset TEXT NOT NULL DEFAULT 'psychology_office',
                visual_mode TEXT NOT NULL DEFAULT 'hybrid',
                aspect TEXT NOT NULL DEFAULT '16:9',
                target_seconds INTEGER NOT NULL DEFAULT 180,
                source_notes TEXT NOT NULL DEFAULT '',
                palette_json TEXT NOT NULL DEFAULT '{}',
                speakers_json TEXT NOT NULL DEFAULT '[]',
                reading_dict_json TEXT NOT NULL DEFAULT '{}',
                outline_json TEXT,
                script_json TEXT,
                storyboard_json TEXT,
                review_json TEXT,
                seo_json TEXT,
                bgm_asset_id TEXT,
                bgm_volume REAL NOT NULL DEFAULT 0.14,
                burn_subtitles INTEGER NOT NULL DEFAULT 1,
                revision INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS assets (
                id TEXT PRIMARY KEY,
                kind TEXT NOT NULL,
                name TEXT NOT NULL,
                filename TEXT NOT NULL,
                mime_type TEXT NOT NULL,
                path TEXT NOT NULL,
                sha256 TEXT NOT NULL,
                size_bytes INTEGER NOT NULL,
                duration_ms INTEGER,
                credit TEXT NOT NULL DEFAULT '',
                license TEXT NOT NULL DEFAULT 'user-owned',
                tags_json TEXT NOT NULL DEFAULT '[]',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS jobs (
                id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL,
                kind TEXT NOT NULL,
                status TEXT NOT NULL,
                progress INTEGER NOT NULL DEFAULT 0,
                total_steps INTEGER NOT NULL DEFAULT 0,
                message TEXT NOT NULL DEFAULT '',
                result_json TEXT,
                error TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS ai_cache (
                cache_key TEXT PRIMARY KEY,
                provider TEXT NOT NULL,
                model TEXT NOT NULL,
                stage TEXT NOT NULL,
                response_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS ai_usage (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                day_utc TEXT NOT NULL,
                provider TEXT NOT NULL,
                model TEXT NOT NULL,
                stage TEXT NOT NULL,
                input_tokens INTEGER NOT NULL DEFAULT 0,
                output_tokens INTEGER NOT NULL DEFAULT 0,
                cached INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            """
        )


def recover_stale_jobs() -> int:
    init_db()
    with db_conn() as conn:
        cur = conn.execute(
            "UPDATE jobs SET status = 'failed', error = COALESCE(error, 'Tiến trình bị gián đoạn khi khởi động lại'), updated_at = ? "
            "WHERE status IN ('queued', 'running')",
            (utc_now(),),
        )
        return cur.rowcount


def _row_to_project(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "title": row["title"],
        "topic": row["topic"],
        "channel_name": row["channel_name"],
        "style_preset": row["style_preset"],
        "visual_mode": row["visual_mode"],
        "aspect": row["aspect"],
        "target_seconds": row["target_seconds"],
        "source_notes": row["source_notes"],
        "palette": json.loads(row["palette_json"] or "{}"),
        "speakers": json.loads(row["speakers_json"] or "[]"),
        "reading_dict": json.loads(row["reading_dict_json"] or "{}"),
        "outline": json.loads(row["outline_json"]) if row["outline_json"] else None,
        "script": json.loads(row["script_json"]) if row["script_json"] else None,
        "storyboard": json.loads(row["storyboard_json"]) if row["storyboard_json"] else None,
        "review": json.loads(row["review_json"]) if row["review_json"] else None,
        "seo": json.loads(row["seo_json"]) if row["seo_json"] else None,
        "bgm_asset_id": row["bgm_asset_id"],
        "bgm_volume": row["bgm_volume"],
        "burn_subtitles": bool(row["burn_subtitles"]),
        "revision": row["revision"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def list_projects() -> list[dict[str, Any]]:
    init_db()
    with db_conn() as conn:
        rows = conn.execute("SELECT * FROM projects ORDER BY updated_at DESC").fetchall()
        return [_row_to_project(row) for row in rows]


def get_project(project_id: str) -> dict[str, Any] | None:
    init_db()
    with db_conn() as conn:
        row = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
        return _row_to_project(row) if row else None


def create_project(data: dict[str, Any]) -> dict[str, Any]:
    init_db()
    project_id = data.get("id") or f"proj_{uuid.uuid4().hex[:10]}"
    now = utc_now()
    with db_conn() as conn:
        conn.execute(
            """
            INSERT INTO projects (
                id, title, topic, channel_name, style_preset, visual_mode, aspect, target_seconds,
                source_notes, palette_json, speakers_json, reading_dict_json,
                outline_json, script_json, storyboard_json, review_json, seo_json,
                bgm_asset_id, bgm_volume, burn_subtitles, revision, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
            """,
            (
                project_id,
                data["title"],
                data["topic"],
                data.get("channel_name", "ココロの研究室"),
                data.get("style_preset", "psychology_office"),
                data.get("visual_mode", "hybrid"),
                data.get("aspect", "16:9"),
                data.get("target_seconds", 180),
                data.get("source_notes", ""),
                json.dumps(data.get("palette") or {"background": "#FFFFFF", "ink": "#111111", "accent": "#F5C518", "muted": "#9A9A9A"}, ensure_ascii=False),
                json.dumps(data.get("speakers") or [], ensure_ascii=False),
                json.dumps(data.get("reading_dict") or {}, ensure_ascii=False),
                json.dumps(data["outline"], ensure_ascii=False) if data.get("outline") is not None else None,
                json.dumps(data["script"], ensure_ascii=False) if data.get("script") is not None else None,
                json.dumps(data["storyboard"], ensure_ascii=False) if data.get("storyboard") is not None else None,
                json.dumps(data["review"], ensure_ascii=False) if data.get("review") is not None else None,
                json.dumps(data["seo"], ensure_ascii=False) if data.get("seo") is not None else None,
                data.get("bgm_asset_id"),
                float(data.get("bgm_volume", 0.14)),
                1 if data.get("burn_subtitles", True) else 0,
                now,
                now,
            ),
        )
    return get_project(project_id)  # type: ignore[return-value]


def update_project(project_id: str, patch: dict[str, Any]) -> dict[str, Any] | None:
    existing = get_project(project_id)
    if not existing:
        return None
    mapping: dict[str, tuple[str, Any]] = {}
    simple_fields = ("title", "topic", "channel_name", "style_preset", "visual_mode", "aspect", "target_seconds", "source_notes", "bgm_volume")
    for key in simple_fields:
        if key in patch and patch[key] is not None:
            mapping[key] = (key, patch[key])
    if patch.get("clear_bgm"):
        mapping["bgm_asset_id"] = ("bgm_asset_id", None)
    elif "bgm_asset_id" in patch and patch["bgm_asset_id"] is not None:
        mapping["bgm_asset_id"] = ("bgm_asset_id", patch["bgm_asset_id"])
    if "burn_subtitles" in patch and patch["burn_subtitles"] is not None:
        mapping["burn_subtitles"] = ("burn_subtitles", 1 if patch["burn_subtitles"] else 0)

    json_fields = {
        "palette": "palette_json",
        "speakers": "speakers_json",
        "reading_dict": "reading_dict_json",
        "outline": "outline_json",
        "script": "script_json",
        "storyboard": "storyboard_json",
        "review": "review_json",
        "seo": "seo_json",
    }
    for key, col in json_fields.items():
        if key in patch and patch[key] is not None:
            mapping[col] = (col, json.dumps(patch[key], ensure_ascii=False))

    if not mapping:
        return existing

    assignments = ", ".join(f"{col} = ?" for col, _ in mapping.values())
    values = [val for _, val in mapping.values()]
    values.extend([utc_now(), project_id])
    with db_conn() as conn:
        conn.execute(
            f"UPDATE projects SET {assignments}, revision = revision + 1, updated_at = ? WHERE id = ?",
            values,
        )
    return get_project(project_id)


def delete_project(project_id: str) -> bool:
    init_db()
    with db_conn() as conn:
        cur = conn.execute("DELETE FROM projects WHERE id = ?", (project_id,))
        return cur.rowcount > 0


def create_demo_project() -> dict[str, Any]:
    demo_path = ROOT / "fixtures" / "demo_m1.json"
    demo = json.loads(demo_path.read_text(encoding="utf-8"))
    vi_notes = [
        "Đêm Chủ nhật. Công việc ngày mai bất giác hiện lên trong đầu.",
        "Cuộc họp ngày mai không biết mình sẽ bị nói gì đây...",
        "Trong nghiên cứu tâm lý, người ta tách các điều kiện để so sánh sự khác biệt.",
        "Hãy thử viết ra từng điều bạn đang suy nghĩ lúc này thành lời.",
        "Nhận ra. Viết xuống. Quyết định bước đầu tiên cho ngày mai.",
    ]
    titles = [
        "1. 日曜日の夜",
        "2. 頭の中の会議",
        "3. 実験で比べる",
        "4. 言葉にする効果",
        "5. 明日の小さな一歩",
    ]
    img_prompts = [
        "Cozy Japanese apartment bedroom at 23:00 night, soft moonlit window, minimal flat illustration style, clean dark navy ambient",
        "Japanese modern office meeting room seen through worried daydream vignette, minimal 2D illustration",
        "Clean psychology lab whiteboard presentation room, minimal bright studio illustration",
        "Minimal bright studio backdrop with soft warm yellow spotlight on thought clarity concept",
        "Bright Japanese morning train station walkway symbolizing fresh start, minimal 2D illustration",
    ]
    for idx, scene in enumerate(demo["scenes"]):
        scene["title_ja"] = titles[idx]
        scene["narration_vi"] = vi_notes[idx]
        scene["visual_style"] = "hybrid"
        scene["telop_style"] = "tv_jp"
        scene["image_prompt"] = img_prompts[idx]
        scene["pause_after_ms"] = 400
        if idx == 2:
            scene["chart_data"] = {
                "title": "不安の軽減率（模式図）",
                "bars": [
                    {"label": "頭で考えるだけ", "value": 34, "highlight": False},
                    {"label": "紙に書き出す", "value": 72, "highlight": True},
                ],
            }
            # Replace hardcoded chart prop with dynamic chart_data for clean demo
            scene["props"] = [p for p in scene["props"] if p["asset_id"] != "chart"]

    demo["aspect"] = "16:9"
    demo["channel_name"] = "ココロの研究室"
    demo["palette"] = {"background": "#FFFFFF", "ink": "#111111", "accent": "#F5C518", "muted": "#9A9A9A"}
    demo["burn_subtitles"] = True
    demo["bgm_volume"] = 0.14

    script_scenes = [
        {
            "scene_id": s["scene_id"],
            "title_ja": s["title_ja"],
            "narration_ja": s["narration_ja"],
            "narration_reading_ja": None,
            "narration_vi": s["narration_vi"],
            "dialogue": [],
            "visual_note": s["image_prompt"],
            "source_ids": ["sample_study"],
        }
        for s in demo["scenes"]
    ]

    outline = {
        "hook_ja": "日曜日の夜23時。布団に入ったのに、明日の仕事が頭から離れませんか？",
        "hook_vi": "23h đêm Chủ nhật, nằm lên giường rồi mà công việc ngày mai vẫn không rời khỏi đầu?",
        "chapters": [
            {"chapter_id": "ch1", "title_ja": "サザエさん症候群の正体", "title_vi": "Bản chất nỗi lo đêm Chủ nhật", "summary_ja": "日曜夜の不安は未完了タスクへの脳の警戒反応。", "summary_vi": "Nỗi lo đêm Chủ nhật là phản ứng cảnh giác của não với việc chưa hoàn tất.", "estimated_seconds": 12},
            {"chapter_id": "ch2", "title_ja": "紙に書き出す外在化", "title_vi": "Viết ra giấy để giải tỏa", "summary_ja": "頭の中の曖昧な不安を言語化すると整理が進む。", "summary_vi": "Ngôn ngữ hóa nỗi lo mơ hồ giúp não bớt quá tải.", "estimated_seconds": 18},
        ],
        "takeaways_ja": ["気づく", "書き出す", "明日の一歩を決める"],
        "claims_to_verify": ["Expressive writing / externalization reduces rumination"],
        "estimated_seconds": 30,
    }

    seo = {
        "titles_ja": [
            "日曜の夜に仕事が頭から離れない本当の理由【心理学】",
            "23時のモヤモヤを3分で整理する科学的な書き出し法",
            "明日の会議が怖い夜に試したい、たった1つの習慣",
        ],
        "description_ja": "日曜日の夜、なぜか翌日の仕事や会議のことばかり考えてしまう理由と、気持ちを軽くするシンプルな対処法をわかりやすく解説します。",
        "tags_ja": ["心理学", "仕事術", "メンタルケア", "日曜の夜", "習慣化"],
        "thumbnail": {
            "top_line": "日曜23時の悩み",
            "main_line": "不安が消えない理由",
            "sub_line": "科学が示す3ステップ",
            "accent_color": "#F5C518",
        },
    }

    return create_project(
        {
            "title": "Mẫu: Nỗi lo đêm Chủ nhật (ココロの研究室)",
            "topic": "Vì sao tối Chủ nhật hay lo lắng chuyện công việc ngày mai & cách viết ra giấy để giảm căng thẳng (tâm lý học hành vi cho dân văn phòng Nhật)",
            "channel_name": "ココロの研究室",
            "style_preset": "psychology_office",
            "visual_mode": "hybrid",
            "aspect": "16:9",
            "target_seconds": 30,
            "source_notes": "Tham khảo khái niệm Zeigarnik effect & Expressive Writing (Pennebaker).",
            "speakers": [
                {
                    "id": "main",
                    "name": "ケンジ (Host)",
                    "role": "host",
                    "engine": "voicevox",
                    "style_id": 3,
                    "speaker_label": "ずんだもん (ノーマル)",
                    "speed": 1.0,
                    "pitch": 0.0,
                    "intonation": 1.0,
                    "volume": 1.0,
                },
                {
                    "id": "boss",
                    "name": "ミサキ (Assistant)",
                    "role": "assistant",
                    "engine": "voicevox",
                    "style_id": 2,
                    "speaker_label": "四国めたん (ノーマル)",
                    "speed": 1.0,
                    "pitch": 0.0,
                    "intonation": 1.0,
                    "volume": 1.0,
                },
            ],
            "reading_dict": {"模式図": "もしきず", "明日の": "あしたの"},
            "outline": outline,
            "script": {"scenes": script_scenes},
            "storyboard": demo,
            "seo": seo,
        }
    )


def save_asset_record(record: dict[str, Any]) -> dict[str, Any]:
    init_db()
    now = utc_now()
    with db_conn() as conn:
        conn.execute(
            """
            INSERT INTO assets (id, kind, name, filename, mime_type, path, sha256, size_bytes, duration_ms, credit, license, tags_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                record["id"],
                record["kind"],
                record["name"],
                record["filename"],
                record["mime_type"],
                record["path"],
                record["sha256"],
                record["size_bytes"],
                record.get("duration_ms"),
                record.get("credit", ""),
                record.get("license", "user-owned"),
                json.dumps(record.get("tags") or [], ensure_ascii=False),
                now,
            ),
        )
    return get_asset(record["id"])  # type: ignore[return-value]


def _row_to_asset(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "kind": row["kind"],
        "name": row["name"],
        "filename": row["filename"],
        "mime_type": row["mime_type"],
        "path": row["path"],
        "sha256": row["sha256"],
        "size_bytes": row["size_bytes"],
        "duration_ms": row["duration_ms"],
        "credit": row["credit"],
        "license": row["license"],
        "tags": json.loads(row["tags_json"] or "[]"),
        "created_at": row["created_at"],
    }


def list_assets(kind: str | None = None) -> list[dict[str, Any]]:
    init_db()
    with db_conn() as conn:
        if kind:
            rows = conn.execute("SELECT * FROM assets WHERE kind = ? ORDER BY created_at DESC", (kind,)).fetchall()
        else:
            rows = conn.execute("SELECT * FROM assets ORDER BY created_at DESC").fetchall()
        return [_row_to_asset(row) for row in rows]


def get_asset(asset_id: str) -> dict[str, Any] | None:
    init_db()
    with db_conn() as conn:
        row = conn.execute("SELECT * FROM assets WHERE id = ?", (asset_id,)).fetchone()
        return _row_to_asset(row) if row else None


def delete_asset(asset_id: str) -> bool:
    asset = get_asset(asset_id)
    if not asset:
        return False
    Path(asset["path"]).unlink(missing_ok=True)
    with db_conn() as conn:
        conn.execute("DELETE FROM assets WHERE id = ?", (asset_id,))
    return True


def create_job(project_id: str, kind: str, total_steps: int = 1, message: str = "Đang chờ xử lý") -> dict[str, Any]:
    init_db()
    job_id = f"job_{uuid.uuid4().hex[:10]}"
    now = utc_now()
    with db_conn() as conn:
        conn.execute(
            """
            INSERT INTO jobs (id, project_id, kind, status, progress, total_steps, message, created_at, updated_at)
            VALUES (?, ?, ?, 'queued', 0, ?, ?, ?, ?)
            """,
            (job_id, project_id, kind, total_steps, message, now, now),
        )
    return get_job(job_id)  # type: ignore[return-value]


def update_job(
    job_id: str,
    *,
    status: str | None = None,
    progress: int | None = None,
    total_steps: int | None = None,
    message: str | None = None,
    result: dict[str, Any] | None = None,
    error: str | None = None,
) -> dict[str, Any] | None:
    init_db()
    fields: list[str] = []
    values: list[Any] = []
    if status is not None:
        fields.append("status = ?")
        values.append(status)
    if progress is not None:
        fields.append("progress = ?")
        values.append(progress)
    if total_steps is not None:
        fields.append("total_steps = ?")
        values.append(total_steps)
    if message is not None:
        fields.append("message = ?")
        values.append(message)
    if result is not None:
        fields.append("result_json = ?")
        values.append(json.dumps(result, ensure_ascii=False))
    if error is not None:
        fields.append("error = ?")
        values.append(error)
    if not fields:
        return get_job(job_id)
    fields.append("updated_at = ?")
    values.append(utc_now())
    values.append(job_id)
    with db_conn() as conn:
        conn.execute(f"UPDATE jobs SET {', '.join(fields)} WHERE id = ?", values)
    return get_job(job_id)


def _row_to_job(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "project_id": row["project_id"],
        "kind": row["kind"],
        "status": row["status"],
        "progress": row["progress"],
        "total_steps": row["total_steps"],
        "message": row["message"],
        "result": json.loads(row["result_json"]) if row["result_json"] else None,
        "error": row["error"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def get_job(job_id: str) -> dict[str, Any] | None:
    init_db()
    with db_conn() as conn:
        row = conn.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone()
        return _row_to_job(row) if row else None


def list_jobs(project_id: str | None = None) -> list[dict[str, Any]]:
    init_db()
    with db_conn() as conn:
        if project_id:
            rows = conn.execute("SELECT * FROM jobs WHERE project_id = ? ORDER BY created_at DESC LIMIT 50", (project_id,)).fetchall()
        else:
            rows = conn.execute("SELECT * FROM jobs ORDER BY created_at DESC LIMIT 50").fetchall()
        return [_row_to_job(row) for row in rows]


def get_ai_cache(cache_key: str) -> dict[str, Any] | None:
    init_db()
    with db_conn() as conn:
        row = conn.execute("SELECT response_json FROM ai_cache WHERE cache_key = ?", (cache_key,)).fetchone()
        return json.loads(row["response_json"]) if row else None


def save_ai_cache(cache_key: str, provider: str, model: str, stage: str, response: dict[str, Any]) -> None:
    init_db()
    with db_conn() as conn:
        conn.execute(
            """
            INSERT OR REPLACE INTO ai_cache (cache_key, provider, model, stage, response_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (cache_key, provider, model, stage, json.dumps(response, ensure_ascii=False), utc_now()),
        )


def record_ai_usage(
    provider: str,
    model: str,
    stage: str,
    input_tokens: int,
    output_tokens: int,
    cached: bool,
    status: str,
) -> None:
    init_db()
    day = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    with db_conn() as conn:
        conn.execute(
            """
            INSERT INTO ai_usage (day_utc, provider, model, stage, input_tokens, output_tokens, cached, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (day, provider, model, stage, input_tokens, output_tokens, 1 if cached else 0, status, utc_now()),
        )


def get_usage_summary() -> dict[str, Any]:
    init_db()
    day = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    with db_conn() as conn:
        today_row = conn.execute(
            "SELECT COUNT(*) AS requests, COALESCE(SUM(input_tokens), 0) AS in_tok, COALESCE(SUM(output_tokens), 0) AS out_tok "
            "FROM ai_usage WHERE day_utc = ? AND cached = 0 AND status = 'ok'",
            (day,),
        ).fetchone()
        total_row = conn.execute(
            "SELECT COUNT(*) AS requests, COALESCE(SUM(cached), 0) AS cache_hits, "
            "COALESCE(SUM(input_tokens), 0) AS in_tok, COALESCE(SUM(output_tokens), 0) AS out_tok "
            "FROM ai_usage",
        ).fetchone()
        return {
            "day_utc": day,
            "today_requests": int(today_row["requests"]),
            "today_input_tokens": int(today_row["in_tok"]),
            "today_output_tokens": int(today_row["out_tok"]),
            "total_requests": int(total_row["requests"]),
            "total_cache_hits": int(total_row["cache_hits"]),
            "total_input_tokens": int(total_row["in_tok"]),
            "total_output_tokens": int(total_row["out_tok"]),
        }
