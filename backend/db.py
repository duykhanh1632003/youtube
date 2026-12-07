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
                renderer_mode TEXT NOT NULL DEFAULT 'v2_template',
                style_bible TEXT NOT NULL DEFAULT '',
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

            CREATE TABLE IF NOT EXISTS watchlist_channels (
                channel_id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                handle TEXT NOT NULL DEFAULT '',
                thumbnail_url TEXT NOT NULL DEFAULT '',
                subscribers INTEGER NOT NULL DEFAULT 0,
                total_views INTEGER NOT NULL DEFAULT 0,
                video_count INTEGER NOT NULL DEFAULT 0,
                avg_views INTEGER NOT NULL DEFAULT 0,
                median_views INTEGER NOT NULL DEFAULT 0,
                niche_tag TEXT NOT NULL DEFAULT '',
                notes TEXT NOT NULL DEFAULT '',
                top_videos_json TEXT NOT NULL DEFAULT '[]',
                last_synced_at TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS research_reports (
                id TEXT PRIMARY KEY,
                kind TEXT NOT NULL,
                query TEXT NOT NULL,
                source_id TEXT NOT NULL DEFAULT '',
                payload_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS custom_characters (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                archetype TEXT NOT NULL DEFAULT 'anime_chibi',
                config_json TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            """
        )
        cols = {row["name"] for row in conn.execute("PRAGMA table_info(projects)").fetchall()}
        if "renderer_mode" not in cols:
            conn.execute("ALTER TABLE projects ADD COLUMN renderer_mode TEXT NOT NULL DEFAULT 'v2_template'")
        if "style_bible" not in cols:
            conn.execute("ALTER TABLE projects ADD COLUMN style_bible TEXT NOT NULL DEFAULT ''")
        if "story_style" not in cols:
            conn.execute("ALTER TABLE projects ADD COLUMN story_style TEXT NOT NULL DEFAULT 'science_explainer'")
        asset_cols = {row["name"] for row in conn.execute("PRAGMA table_info(assets)").fetchall()}
        if "source_url" not in asset_cols:
            conn.execute("ALTER TABLE assets ADD COLUMN source_url TEXT NOT NULL DEFAULT ''")
        if "license_url" not in asset_cols:
            conn.execute("ALTER TABLE assets ADD COLUMN license_url TEXT NOT NULL DEFAULT ''")
        if "author" not in asset_cols:
            conn.execute("ALTER TABLE assets ADD COLUMN author TEXT NOT NULL DEFAULT ''")
        if "attribution_required" not in asset_cols:
            conn.execute("ALTER TABLE assets ADD COLUMN attribution_required INTEGER NOT NULL DEFAULT 0")
        _seed_default_characters(conn)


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
        "story_style": row["story_style"] if "story_style" in row.keys() else "science_explainer",
        "visual_mode": row["visual_mode"],
        "renderer_mode": row["renderer_mode"] if "renderer_mode" in row.keys() else "v2_template",
        "style_bible": row["style_bible"] if "style_bible" in row.keys() else "",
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
                id, title, topic, channel_name, style_preset, story_style, visual_mode, renderer_mode, style_bible,
                aspect, target_seconds, source_notes, palette_json, speakers_json, reading_dict_json,
                outline_json, script_json, storyboard_json, review_json, seo_json,
                bgm_asset_id, bgm_volume, burn_subtitles, revision, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
            """,
            (
                project_id,
                data["title"],
                data["topic"],
                data.get("channel_name", "ココロの研究室"),
                data.get("style_preset", "psychology_office"),
                data.get("story_style", "science_explainer"),
                data.get("visual_mode", "hybrid"),
                data.get("renderer_mode", "v2_template"),
                data.get("style_bible", ""),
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
    simple_fields = (
        "title", "topic", "channel_name", "style_preset", "story_style", "visual_mode",
        "renderer_mode", "style_bible", "aspect", "target_seconds", "source_notes", "bgm_volume",
    )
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
        "23 giờ đêm Chủ nhật. Vừa đặt lưng xuống giường thì công việc ngày mai lại ùa về trong đầu.",
        "Cuộc họp sáng mai không biết sếp sẽ hỏi gì đây? Tim cứ đập thình thịch...",
        "Thử so sánh: chỉ nghĩ trong đầu thì não quá tải, còn viết ra giấy thì giảm hẳn áp lực!",
        "Nghiên cứu cho thấy viết ra giấy giúp giảm tới 72% cảm giác rối bời trước khi ngủ.",
        "Hãy nhớ 3 bước: Nhận ra nỗi lo, viết xuống giấy, và chốt đúng 1 việc nhỏ cho ngày mai.",
    ]
    titles = [
        "1. 日曜23時の不安",
        "2. 頭の中の会議",
        "3. NGとOKの違い",
        "4. 実験データ",
        "5. 今夜できる3ステップ",
    ]
    templates = ["hook_impact", "case_story_spotlight", "comparison_ng_ok", "big_stat_counter", "bullet_reveal"]
    transitions = ["cut", "fade", "slideleft", "wipeleft", "fade"]
    fx_list = [["shuchusen", "vignette"], ["bokeh"], ["sparkle"], ["shuchusen"], ["sparkle"]]
    badges = ["question", "sweat", "bulb", "bang", "fire"]
    sfx_list = ["impact", "pop", "chime", "impact", "sparkle"]
    template_data_list = [
        {"headline": "日曜23時に眠れない理由", "subhead": "脳の「未完了タスク」警告", "highlight": "23時"},
        {"speaker_lines": ["また明日の会議のことを考えてる…", "それ、脳がまだ仕事中と勘違いしてるんです！"]},
        {
            "ng_title": "NG · 頭で考え続ける",
            "ng_items": ["不安がループして眠れない", "同じ心配を何度も再生する"],
            "ok_title": "OK · 紙に3行だけ書く",
            "ok_items": ["思考を外に出して脳を解放", "翌朝のタスクが1つに絞れる"],
        },
        {"stat_value": 72, "stat_unit": "%", "stat_label": "書き出し習慣による不安の軽減率（模式）", "source_label": "Expressive Writing Study"},
        {"bullets": ["① モヤモヤに「気づく」", "② 頭の外へ「書き出す」", "③ 明日の最初の「1歩を決める」"]},
    ]
    img_prompts = [
        "Japanese modern flat anime illustration, tired office worker lying in cozy dark bedroom at 23:00 night, soft moonlight through window, calm navy tones, no text",
        "Japanese flat anime style office meeting room inside thought cloud, boss pointing at presentation board, clean modern lighting, no text",
        "Split-mood Japanese office desk illustration, cluttered dark desk vs clean organized notebook and coffee cup, flat anime style, no text",
        "Clean Japanese psychology laboratory whiteboard background with soft warm yellow accent lighting, modern minimalist illustration, no text",
        "Bright hopeful Japanese morning train platform bathed in golden sunrise light, fresh start feeling, modern anime background art, no text",
    ]

    for idx, scene in enumerate(demo["scenes"]):
        scene["title_ja"] = titles[idx]
        scene["narration_vi"] = vi_notes[idx]
        scene["visual_style"] = "hybrid"
        scene["telop_style"] = "tv_jp"
        scene["image_prompt"] = img_prompts[idx]
        scene["pause_after_ms"] = 400
        scene["template"] = templates[idx]
        scene["transition"] = transitions[idx]
        scene["transition_ms"] = 350
        scene["fx"] = fx_list[idx]
        scene["reaction_badge"] = badges[idx]
        scene["sfx_preset"] = sfx_list[idx]
        scene["template_data"] = template_data_list[idx]
        if len(scene.get("characters") or []) > 1:
            scene["characters"] = scene["characters"][:1]
        if scene.get("characters"):
            scene["characters"][0]["rig_id"] = "vtuber_anime"
            scene["characters"][0]["id"] = "main"
        scene["events"] = [e for e in (scene.get("events") or []) if e.get("target") == "main"]
        if idx == 2:
            scene["props"] = [p for p in scene["props"] if p["asset_id"] != "chart"]

    demo["aspect"] = "16:9"
    demo["renderer_mode"] = "v2_template"
    demo["style_bible"] = "Japanese modern flat anime illustration, crisp clean lineart, warm studio lighting, expressive atmosphere, no embedded text"
    demo["auto_sfx"] = True
    demo["show_progress_bar"] = True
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
            "preset": "impact_yellow",
            "top_line": "日曜23時の悩み",
            "main_line": "不安が消えない理由",
            "sub_line": "科学が示す3ステップ",
            "accent_color": "#F5C518",
        },
    }

    return create_project(
        {
            "title": "Mẫu v2: Nỗi lo đêm Chủ nhật (ココロの研究室)",
            "topic": "Vì sao tối Chủ nhật hay lo lắng chuyện công việc ngày mai & cách viết ra giấy để giảm căng thẳng (tâm lý học hành vi cho dân văn phòng Nhật)",
            "channel_name": "ココロの研究室",
            "style_preset": "psychology_office",
            "visual_mode": "hybrid",
            "renderer_mode": "v2_template",
            "style_bible": demo["style_bible"],
            "aspect": "16:9",
            "target_seconds": 30,
            "source_notes": "Tham khảo khái niệm Zeigarnik effect & Expressive Writing (Pennebaker).",
            "speakers": [
                {
                    "id": "main",
                    "name": "アオイ (Host)",
                    "role": "narrator",
                    "engine": "edge_tts",
                    "style_id": 3,
                    "voice_name": "ja-JP-NanamiNeural",
                    "speaker_label": "Edge Nanami (Nữ Nhật · Sáng rõ)",
                    "speed": 1.0,
                    "pitch": 0.0,
                    "intonation": 1.0,
                    "volume": 1.0,
                    "custom_character_id": "char_vtuber_aoi",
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
            INSERT INTO assets (
                id, kind, name, filename, mime_type, path, sha256, size_bytes, duration_ms,
                credit, license, source_url, license_url, author, attribution_required, tags_json, created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
                record.get("source_url", ""),
                record.get("license_url", ""),
                record.get("author", ""),
                1 if record.get("attribution_required") else 0,
                json.dumps(record.get("tags") or [], ensure_ascii=False),
                now,
            ),
        )
    return get_asset(record["id"])  # type: ignore[return-value]


def _row_to_asset(row: sqlite3.Row) -> dict[str, Any]:
    keys = row.keys()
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
        "source_url": row["source_url"] if "source_url" in keys else "",
        "license_url": row["license_url"] if "license_url" in keys else "",
        "author": row["author"] if "author" in keys else "",
        "attribution_required": bool(row["attribution_required"]) if "attribution_required" in keys else False,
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


def _row_to_watchlist(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "channel_id": row["channel_id"],
        "title": row["title"],
        "handle": row["handle"],
        "thumbnail_url": row["thumbnail_url"],
        "subscribers": int(row["subscribers"]),
        "total_views": int(row["total_views"]),
        "video_count": int(row["video_count"]),
        "avg_views": int(row["avg_views"]),
        "median_views": int(row["median_views"]),
        "niche_tag": row["niche_tag"],
        "notes": row["notes"],
        "top_videos": json.loads(row["top_videos_json"] or "[]"),
        "last_synced_at": row["last_synced_at"],
        "created_at": row["created_at"],
    }


def list_watchlist() -> list[dict[str, Any]]:
    init_db()
    with db_conn() as conn:
        rows = conn.execute("SELECT * FROM watchlist_channels ORDER BY last_synced_at DESC").fetchall()
        return [_row_to_watchlist(r) for r in rows]


def upsert_watchlist_channel(ch: dict[str, Any]) -> dict[str, Any]:
    init_db()
    now = utc_now()
    with db_conn() as conn:
        existing = conn.execute("SELECT created_at FROM watchlist_channels WHERE channel_id = ?", (ch["channel_id"],)).fetchone()
        created = existing["created_at"] if existing else now
        conn.execute(
            """
            INSERT OR REPLACE INTO watchlist_channels (
                channel_id, title, handle, thumbnail_url, subscribers, total_views,
                video_count, avg_views, median_views, niche_tag, notes, top_videos_json,
                last_synced_at, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                ch["channel_id"],
                ch["title"],
                ch.get("handle", ""),
                ch.get("thumbnail_url", ""),
                int(ch.get("subscribers", 0)),
                int(ch.get("total_views", 0)),
                int(ch.get("video_count", 0)),
                int(ch.get("avg_views", 0)),
                int(ch.get("median_views", 0)),
                ch.get("niche_tag", ""),
                ch.get("notes", ""),
                json.dumps(ch.get("top_videos") or [], ensure_ascii=False),
                now,
                created,
            ),
        )
        row = conn.execute("SELECT * FROM watchlist_channels WHERE channel_id = ?", (ch["channel_id"],)).fetchone()
        return _row_to_watchlist(row)


def delete_watchlist_channel(channel_id: str) -> bool:
    init_db()
    with db_conn() as conn:
        cur = conn.execute("DELETE FROM watchlist_channels WHERE channel_id = ?", (channel_id,))
        return cur.rowcount > 0


def save_research_report(kind: str, query: str, source_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    init_db()
    report_id = f"rep_{uuid.uuid4().hex[:10]}"
    now = utc_now()
    with db_conn() as conn:
        conn.execute(
            "INSERT INTO research_reports (id, kind, query, source_id, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            (report_id, kind, query, source_id, json.dumps(payload, ensure_ascii=False), now),
        )
    return get_research_report(report_id)  # type: ignore[return-value]


def _row_to_report(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "kind": row["kind"],
        "query": row["query"],
        "source_id": row["source_id"],
        "payload": json.loads(row["payload_json"]),
        "created_at": row["created_at"],
    }


def list_research_reports(kind: str | None = None) -> list[dict[str, Any]]:
    init_db()
    with db_conn() as conn:
        if kind:
            rows = conn.execute("SELECT * FROM research_reports WHERE kind = ? ORDER BY created_at DESC LIMIT 40", (kind,)).fetchall()
        else:
            rows = conn.execute("SELECT * FROM research_reports ORDER BY created_at DESC LIMIT 40").fetchall()
        return [_row_to_report(r) for r in rows]


def get_research_report(report_id: str) -> dict[str, Any] | None:
    init_db()
    with db_conn() as conn:
        row = conn.execute("SELECT * FROM research_reports WHERE id = ?", (report_id,)).fetchone()
        return _row_to_report(row) if row else None


def delete_research_report(report_id: str) -> bool:
    init_db()
    with db_conn() as conn:
        cur = conn.execute("DELETE FROM research_reports WHERE id = ?", (report_id,))
        return cur.rowcount > 0


# ---- Custom Characters Studio ----

_DEFAULT_CHARACTERS: list[dict[str, Any]] = [
    {
        "id": "char_vtuber_aoi",
        "name": "アオイ (VTuber Khoa học)",
        "archetype": "vtuber_anime",
        "config": {
            "v10_upgraded": True,
            "archetype": "vtuber_anime",
            "hair_style": "long",
            "hair_color": "#1E3A8A",
            "skin_color": "#FFE6D5",
            "outfit_style": "blazer",
            "outfit_color": "#F8FAFC",
            "accent_color": "#F5C518",
            "eye_color": "#2563EB",
            "eye_style": "anime",
            "facial_detail": "blush",
            "accessory": "ribbon",
            "hand_prop": "pointer",
            "species": "cat",
            "recommended_voice": "ja-JP-NanamiNeural",
            "persona_bio": "MC VTuber Khoa học trẻ trung, thông minh, dẫn dắt mạch lạc bằng câu hỏi ngược và ví dụ trực quan.",
            "speech_style": "明るく知的なです・ます調",
            "catchphrase_ja": "実はこれ、科学的にすごく面白い理由があるんです！",
        },
    },
    {
        "id": "char_scholar_ren",
        "name": "レン博士 (Giáo sư Thần kinh)",
        "archetype": "sensei_scholar",
        "config": {
            "v10_upgraded": True,
            "archetype": "sensei_scholar",
            "hair_style": "parted_sensei",
            "hair_color": "#475569",
            "skin_color": "#FDE2CC",
            "outfit_style": "lab_coat",
            "outfit_color": "#1E293B",
            "accent_color": "#0EA5E9",
            "eye_color": "#0F172A",
            "eye_style": "anime",
            "facial_detail": "none",
            "accessory": "glasses",
            "hand_prop": "flask",
            "species": "cat",
            "recommended_voice": "ja-JP-KeitaNeural",
            "persona_bio": "Giáo sư thần kinh học điềm đạm, chuyên trích dẫn thí nghiệm đối chứng và giải thích cơ chế não bộ dễ hiểu.",
            "speech_style": "落ち着いた信頼感のある研究者口調",
            "catchphrase_ja": "データと実験から冷静に見ていきましょう。",
        },
    },
    {
        "id": "char_chibi_mika",
        "name": "ミカ (MC Tâm lý Đời sống)",
        "archetype": "vtuber_anime",
        "config": {
            "v10_upgraded": True,
            "archetype": "vtuber_anime",
            "hair_style": "bob",
            "hair_color": "#5C3A21",
            "skin_color": "#FFE4D1",
            "outfit_style": "cardigan",
            "outfit_color": "#F59E0B",
            "accent_color": "#EF4444",
            "eye_color": "#92400E",
            "eye_style": "anime",
            "facial_detail": "blush",
            "accessory": "ribbon",
            "hand_prop": "coffee",
            "species": "cat",
            "recommended_voice": "ja-JP-ShioriNeural",
            "persona_bio": "Người dẫn chuyện tâm lý học ấm áp, đồng cảm sâu sắc với áp lực công sở và thói quen hàng ngày.",
            "speech_style": "優しく共感する丁寧な話し方",
            "catchphrase_ja": "そんな経験、きっと誰にでもありますよね。",
        },
    },
    {
        "id": "char_pro_kenji",
        "name": "ケンジ (Chuyên gia Kinh tế PIVOT)",
        "archetype": "business_flat",
        "config": {
            "v10_upgraded": True,
            "archetype": "business_flat",
            "hair_style": "short",
            "hair_color": "#0F172A",
            "skin_color": "#FDE2CC",
            "outfit_style": "suit",
            "outfit_color": "#1E3A5F",
            "accent_color": "#F5C518",
            "eye_color": "#1E293B",
            "eye_style": "anime",
            "facial_detail": "none",
            "accessory": "glasses",
            "hand_prop": "tablet",
            "species": "cat",
            "recommended_voice": "ja-JP-DaichiNeural",
            "persona_bio": "Chuyên gia phân tích kinh tế & hiệu suất công việc kiểu PIVOT, sắc bén, giàu số liệu thực tế.",
            "speech_style": "論理的で歯切れの良いビジネス解説調",
            "catchphrase_ja": "結論から言うと、鍵は「仕組み化」にあります。",
        },
    },
    {
        "id": "char_tech_sora",
        "name": "ソラ (Tech & AI Creator)",
        "archetype": "vtuber_anime",
        "config": {
            "v10_upgraded": True,
            "archetype": "vtuber_anime",
            "hair_style": "spiky",
            "hair_color": "#0F172A",
            "skin_color": "#FFE5D4",
            "outfit_style": "hoodie",
            "outfit_color": "#2563EB",
            "accent_color": "#22D3EE",
            "eye_color": "#0284C7",
            "eye_style": "anime",
            "facial_detail": "none",
            "accessory": "headphones",
            "hand_prop": "phone",
            "species": "cat",
            "recommended_voice": "ja-JP-NaokiNeural",
            "persona_bio": "Creator công nghệ năng động, giải thích hệ thống phức tạp bằng góc nhìn đời thường dễ nhớ.",
            "speech_style": "テンポが良く親しみやすい解説調",
            "catchphrase_ja": "ここが一番のブレイクスルーなんです！",
        },
    },
    {
        "id": "char_student_hinata",
        "name": "ヒナタ (Bạn dẫn Phản biện)",
        "archetype": "anime_chibi",
        "config": {
            "v10_upgraded": True,
            "archetype": "anime_chibi",
            "hair_style": "twintails",
            "hair_color": "#7C2D12",
            "skin_color": "#FFE8D9",
            "outfit_style": "seifuku",
            "outfit_color": "#1E3A8A",
            "accent_color": "#F43F5E",
            "eye_color": "#EA580C",
            "eye_style": "anime",
            "facial_detail": "blush",
            "accessory": "ribbon",
            "hand_prop": "book",
            "species": "cat",
            "recommended_voice": "ja-JP-MayuNeural",
            "persona_bio": "Bạn dẫn đóng vai khán giả tò mò, hay đặt đúng những câu hỏi thắc mắc đời thường nhất.",
            "speech_style": "素直でリアクション豊かな会話調",
            "catchphrase_ja": "えっ、どうしてそうなるんですか！？",
        },
    },
    {
        "id": "char_doctor_haruka",
        "name": "ハルカ医師 (Bác sĩ Y khoa)",
        "archetype": "sensei_scholar",
        "config": {
            "v10_upgraded": True,
            "archetype": "sensei_scholar",
            "hair_style": "ponytail",
            "hair_color": "#1E293B",
            "skin_color": "#FFE6D6",
            "outfit_style": "lab_coat",
            "outfit_color": "#0284C7",
            "accent_color": "#10B981",
            "eye_color": "#0F766E",
            "eye_style": "anime",
            "facial_detail": "blush",
            "accessory": "none",
            "hand_prop": "clipboard",
            "species": "cat",
            "recommended_voice": "ja-JP-AoiNeural",
            "persona_bio": "Bác sĩ chuyên khoa giải thích giấc ngủ, dinh dưỡng, hormone và sức khỏe chuẩn y học thực chứng.",
            "speech_style": "安心感のある丁寧な医療解説口調",
            "catchphrase_ja": "体のサインを正しく読み解いていきましょう。",
        },
    },
    {
        "id": "char_history_ryo",
        "name": "リョウ (Dẫn chuyện Lịch sử)",
        "archetype": "sensei_scholar",
        "config": {
            "v10_upgraded": True,
            "archetype": "sensei_scholar",
            "hair_style": "wavy_lob",
            "hair_color": "#1C1917",
            "skin_color": "#FDE2CC",
            "outfit_style": "kimono",
            "outfit_color": "#1E293B",
            "accent_color": "#D97706",
            "eye_color": "#44403C",
            "eye_style": "anime",
            "facial_detail": "none",
            "accessory": "none",
            "hand_prop": "book",
            "species": "cat",
            "recommended_voice": "ja-JP-KeitaNeural",
            "persona_bio": "Người kể chuyện lịch sử & bí ẩn văn hóa cuốn hút như phim tài liệu NHK.",
            "speech_style": "物語に引き込む重厚なドキュメンタリー口調",
            "catchphrase_ja": "歴史の舞台裏には、もう一つの真実が眠っています。",
        },
    },
    {
        "id": "char_neko_sensei",
        "name": "タマ先生 (Mèo Giáo sư Kawaii)",
        "archetype": "mascot_cat",
        "config": {
            "v10_upgraded": True,
            "archetype": "mascot_cat",
            "hair_style": "short",
            "hair_color": "#F59E0B",
            "skin_color": "#FFFBEB",
            "outfit_style": "suit",
            "outfit_color": "#1E293B",
            "accent_color": "#EF4444",
            "eye_color": "#059669",
            "eye_style": "anime",
            "facial_detail": "blush",
            "accessory": "bowtie",
            "hand_prop": "pointer",
            "species": "cat",
            "recommended_voice": "ja-JP-NanamiNeural",
            "persona_bio": "Thầy giáo Mèo đáng yêu nhưng cực kỳ uyên bác, hay tóm tắt quy luật khó thành câu cực ngắn.",
            "speech_style": "親しみやすくユーモアのある先生口調",
            "catchphrase_ja": "ここテストに出るくらい大事ですよ！",
        },
    },
    {
        "id": "char_shiba_maru",
        "name": "シバ丸 (Shiba Năng động)",
        "archetype": "mascot_cat",
        "config": {
            "v10_upgraded": True,
            "archetype": "mascot_cat",
            "hair_style": "short",
            "hair_color": "#EA580C",
            "skin_color": "#FFF7ED",
            "outfit_style": "hoodie",
            "outfit_color": "#0284C7",
            "accent_color": "#FACC15",
            "eye_color": "#1E293B",
            "eye_style": "anime",
            "facial_detail": "blush",
            "accessory": "bowtie",
            "hand_prop": "magnifier",
            "species": "shiba",
            "recommended_voice": "ja-JP-NaokiNeural",
            "persona_bio": "Chú chó Shiba bạn dẫn nhiệt huyết, chuyên đi săn lùng ví dụ đời thực.",
            "speech_style": "元気いっぱいの相棒口調",
            "catchphrase_ja": "なるほど！そういうカラクリだったんですね！",
        },
    },
    {
        "id": "char_owl_fukuro",
        "name": "フクロウ博士 (Cú Thông Thái)",
        "archetype": "mascot_cat",
        "config": {
            "v10_upgraded": True,
            "archetype": "mascot_cat",
            "hair_style": "short",
            "hair_color": "#78350F",
            "skin_color": "#FEF3C7",
            "outfit_style": "blazer",
            "outfit_color": "#312E81",
            "accent_color": "#F59E0B",
            "eye_color": "#D97706",
            "eye_style": "round",
            "facial_detail": "none",
            "accessory": "glasses",
            "hand_prop": "book",
            "species": "owl",
            "recommended_voice": "ja-JP-DaichiNeural",
            "persona_bio": "Bác học Cú đêm chuyên giải mã sách hay, triết lý sống và khoa học hành vi.",
            "speech_style": "博識で穏やかな解説調",
            "catchphrase_ja": "古今東西の知恵をひもといてみましょう。",
        },
    },
    {
        "id": "char_ai_nova",
        "name": "NOVA-X (Hologram AI Host)",
        "archetype": "cyber_bot",
        "config": {
            "v10_upgraded": True,
            "archetype": "cyber_bot",
            "hair_style": "short",
            "hair_color": "#0EA5E9",
            "skin_color": "#F1F5F9",
            "outfit_style": "astronaut",
            "outfit_color": "#0F172A",
            "accent_color": "#22D3EE",
            "eye_color": "#22D3EE",
            "eye_style": "anime",
            "facial_detail": "none",
            "accessory": "headphones",
            "hand_prop": "tablet",
            "species": "cat",
            "recommended_voice": "ja-JP-KeitaNeural",
            "persona_bio": "Trợ lý AI tương lai phân tích dữ liệu lớn, công nghệ, vũ trụ và xu hướng tương lai.",
            "speech_style": "クールで明快な次世代AIナビゲーター口調",
            "catchphrase_ja": "最新データから最適解をスキャンします。",
        },
    },
    {
        "id": "char_3d_haru",
        "name": "🧊 ハル 3D (3D Stylized Host · Đời sống & Khoa học)",
        "archetype": "vtuber_anime",
        "config": {
            "v10_upgraded": True,
            "render_style": "3d",
            "archetype": "vtuber_anime",
            "hair_style": "wavy_lob",
            "hair_color": "#4C1D95",
            "skin_color": "#FFE4D1",
            "outfit_style": "cardigan",
            "outfit_color": "#F59E0B",
            "accent_color": "#FB7185",
            "eye_color": "#7C3AED",
            "eye_style": "anime",
            "facial_detail": "blush",
            "accessory": "ribbon",
            "hand_prop": "pointer",
            "species": "cat",
            "recommended_voice": "ja-JP-NanamiNeural",
            "persona_bio": "MC 3D Stylized phong cách Nendoroid/Pixar ấm áp, mắt thủy tinh 3D sống động và biểu cảm thân thiện.",
            "speech_style": "明るく温かみのある親しみやすい解説口調",
            "catchphrase_ja": "3つのポイントでスッキリ解き明かしましょう！",
        },
    },
    {
        "id": "char_3d_leo",
        "name": "🧊 レオ博士 3D (3D Clay Scholar · Giải mã & Lịch sử)",
        "archetype": "sensei_scholar",
        "config": {
            "v10_upgraded": True,
            "render_style": "3d",
            "archetype": "sensei_scholar",
            "hair_style": "parted_sensei",
            "hair_color": "#334155",
            "skin_color": "#FDE2CC",
            "outfit_style": "blazer",
            "outfit_color": "#0F766E",
            "accent_color": "#FACC15",
            "eye_color": "#0369A1",
            "eye_style": "anime",
            "facial_detail": "none",
            "accessory": "glasses",
            "hand_prop": "magnifier",
            "species": "cat",
            "recommended_voice": "ja-JP-KeitaNeural",
            "persona_bio": "Giáo sư 3D Clay điềm đạm, chuyên dẫn dắt các video giải mã bí ẩn, vintage, lịch sử và tâm lý chuyên sâu.",
            "speech_style": "落ち着きと知性のあるドキュメンタリー解説口調",
            "catchphrase_ja": "実は、目に見えない裏の法則があるのです。",
        },
    },
    {
        "id": "char_3d_mochi",
        "name": "🧊 モチ丸 3D (3D Plush Cat · Mèo Bông 3D)",
        "archetype": "mascot_cat",
        "config": {
            "v10_upgraded": True,
            "render_style": "3d",
            "archetype": "mascot_cat",
            "hair_style": "short",
            "hair_color": "#FB923C",
            "skin_color": "#FFFBEB",
            "outfit_style": "hoodie",
            "outfit_color": "#2563EB",
            "accent_color": "#FACC15",
            "eye_color": "#0D9488",
            "eye_style": "anime",
            "facial_detail": "blush",
            "accessory": "bowtie",
            "hand_prop": "coffee",
            "species": "cat",
            "recommended_voice": "ja-JP-MayuNeural",
            "persona_bio": "Mascot Mèo 3D Toy tròn trịa mịn màng như tượng Vinyl cao cấp, siêu hợp kênh tóm tắt kiến thức nhẹ nhàng.",
            "speech_style": "かわいくて聞き取りやすいテンポ口調",
            "catchphrase_ja": "ここだけ覚えればバッチリですニャ！",
        },
    },
    {
        "id": "char_3d_astro",
        "name": "🧊 アストロ 3D (3D Vinyl Bot · AI & Công nghệ)",
        "archetype": "cyber_bot",
        "config": {
            "v10_upgraded": True,
            "render_style": "3d",
            "archetype": "cyber_bot",
            "hair_style": "short",
            "hair_color": "#38BDF8",
            "skin_color": "#F8FAFC",
            "outfit_style": "astronaut",
            "outfit_color": "#1E1B4B",
            "accent_color": "#22D3EE",
            "eye_color": "#22D3EE",
            "eye_style": "anime",
            "facial_detail": "none",
            "accessory": "headphones",
            "hand_prop": "tablet",
            "species": "cat",
            "recommended_voice": "ja-JP-NaokiNeural",
            "persona_bio": "Robot phi hành gia 3D Vinyl bóng bẩy với màn hình OLED phát sáng 3 chiều.",
            "speech_style": "スマートで明快なテック解説口調",
            "catchphrase_ja": "未来の視点からデータを可視化します。",
        },
    },
]


def _seed_default_characters(conn: sqlite3.Connection) -> None:
    existing_rows = {
        r["id"]: json.loads(r["config_json"] or "{}")
        for r in conn.execute("SELECT id, config_json FROM custom_characters").fetchall()
    }
    now = utc_now()
    for ch in _DEFAULT_CHARACTERS:
        cid = ch["id"]
        if cid not in existing_rows:
            conn.execute(
                "INSERT INTO custom_characters (id, name, archetype, config_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
                (cid, ch["name"], ch["archetype"], json.dumps(ch["config"], ensure_ascii=False), now, now),
            )
        else:
            old_cfg = existing_rows[cid]
            # Smoothly upgrade untouched v4 seed presets to v10 studio art without overwriting user uploads
            if not old_cfg.get("v10_upgraded") and not old_cfg.get("sprite_asset_id") and not old_cfg.get("custom_svg_parts") and not old_cfg.get("persona_bio"):
                conn.execute(
                    "UPDATE custom_characters SET name = ?, archetype = ?, config_json = ?, updated_at = ? WHERE id = ?",
                    (ch["name"], ch["archetype"], json.dumps(ch["config"], ensure_ascii=False), now, cid),
                )


def _row_to_custom_character(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "name": row["name"],
        "archetype": row["archetype"],
        "config": json.loads(row["config_json"] or "{}"),
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def list_custom_characters() -> list[dict[str, Any]]:
    init_db()
    with db_conn() as conn:
        rows = conn.execute("SELECT * FROM custom_characters ORDER BY updated_at DESC").fetchall()
        return [_row_to_custom_character(r) for r in rows]


def get_custom_character(char_id: str) -> dict[str, Any] | None:
    init_db()
    with db_conn() as conn:
        row = conn.execute("SELECT * FROM custom_characters WHERE id = ?", (char_id,)).fetchone()
        return _row_to_custom_character(row) if row else None


def upsert_custom_character(data: dict[str, Any]) -> dict[str, Any]:
    init_db()
    cid = (data.get("id") or "").strip() or f"char_{uuid.uuid4().hex[:8]}"
    now = utc_now()
    archetype = str(data.get("archetype") or (data.get("config") or {}).get("archetype") or "anime_chibi")
    cfg = dict(data.get("config") or {})
    cfg["archetype"] = archetype
    with db_conn() as conn:
        existing = conn.execute("SELECT created_at FROM custom_characters WHERE id = ?", (cid,)).fetchone()
        created = existing["created_at"] if existing else now
        conn.execute(
            """
            INSERT OR REPLACE INTO custom_characters (id, name, archetype, config_json, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (cid, str(data.get("name") or cid)[:80], archetype, json.dumps(cfg, ensure_ascii=False), created, now),
        )
    return get_custom_character(cid)  # type: ignore[return-value]


def delete_custom_character(char_id: str) -> bool:
    init_db()
    with db_conn() as conn:
        cur = conn.execute("DELETE FROM custom_characters WHERE id = ?", (char_id,))
        return cur.rowcount > 0
