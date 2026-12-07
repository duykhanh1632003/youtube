from __future__ import annotations

import io
import json
from pathlib import Path
import shutil
from typing import Any
import zipfile

from backend.config import get_exports_dir
from backend.db import get_asset, get_project
from backend.services.tts_service import scene_audio_file

CHANNEL_PRESETS: list[dict[str, Any]] = [
    {
        "id": "jp_3d_explainer",
        "name": "Kiến thức & Tâm lý 3D (Vox / Khoa học)",
        "badge": "3D WebGL + Kinetic Telop",
        "description": "Kết hợp biểu đồ 3D, mạng nơ-ron 3D, địa cầu dữ liệu cùng TV Telop nhảy chữ.",
        "aspect": "16:9",
        "visual_mode": "hybrid",
        "renderer_mode": "v2_template",
        "default_template": "three_brain_network",
        "recommended_rig_id": "business_flat",
        "channel_name": "ココロと脳の研究室",
        "style_bible": "Minimalist 3D isometric editorial illustration, glowing cyan and gold accents on deep slate dark background, clean lighting, no embedded text",
        "palette": {"background": "#0B1120", "ink": "#F8FAFC", "accent": "#F5C518", "muted": "#94A3B8"},
        "speakers": [
            {
                "id": "main", "name": "ケンジ (Host)", "role": "host",
                "engine": "gemini_tts", "style_id": 3, "voice_name": "Charon",
                "speaker_label": "Gemini Charon", "speed": 1.0, "pitch": 0.0, "intonation": 1.0, "volume": 1.0,
            }
        ],
    },
    {
        "id": "jp_duo_dialogue",
        "name": "Hội thoại 2 Nhân vật (掛け合い)",
        "badge": "Duo Chibi / Mascot",
        "description": "Phong cách dẫn chuyện 2 nhân vật Nhật đối đáp tự nhiên, biểu cảm sinh động.",
        "aspect": "16:9",
        "visual_mode": "hybrid",
        "renderer_mode": "v2_template",
        "default_template": "dialogue_duo",
        "recommended_rig_id": "anime_chibi",
        "channel_name": "なるほど雑学ラボ",
        "style_bible": "Warm bright Japanese modern flat anime studio background, clean pastel lineart, cheerful atmosphere, no embedded text",
        "palette": {"background": "#FFFFFF", "ink": "#111111", "accent": "#F5C518", "muted": "#64748B"},
        "speakers": [
            {
                "id": "main", "name": "ネコ先生 (Host)", "role": "host",
                "engine": "voicevox", "style_id": 3, "voice_name": "Kore",
                "speaker_label": "ずんだもん (ノーマル)", "speed": 1.05, "pitch": 0.0, "intonation": 1.05, "volume": 1.0,
            },
            {
                "id": "assistant", "name": "ミカ (Assistant)", "role": "assistant",
                "engine": "voicevox", "style_id": 2, "voice_name": "Aoede",
                "speaker_label": "四国めたん (ノーマル)", "speed": 1.0, "pitch": 0.0, "intonation": 1.0, "volume": 1.0,
            },
        ],
    },
    {
        "id": "jp_manga_story",
        "name": "Kể chuyện Manga & Đời sống",
        "badge": "Manga Panels + AI Video",
        "description": "Khung truyện tranh + minh họa AI đồng nhất Style Bible + hiệu ứng 集中線.",
        "aspect": "16:9",
        "visual_mode": "hybrid",
        "renderer_mode": "v2_template",
        "default_template": "manga_panels",
        "recommended_rig_id": "anime_chibi",
        "channel_name": "日常ストーリー図鑑",
        "style_bible": "Japanese emotional slice-of-life anime illustration, soft warm cinematic lighting, Makoto Shinkai inspired colors, no text",
        "palette": {"background": "#0F172A", "ink": "#F8FAFC", "accent": "#FB7185", "muted": "#94A3B8"},
        "speakers": [
            {
                "id": "main", "name": "ナレーター", "role": "narrator",
                "engine": "gemini_tts", "style_id": 3, "voice_name": "Aoede",
                "speaker_label": "Gemini Aoede", "speed": 1.0, "pitch": 0.0, "intonation": 1.0, "volume": 1.0,
            }
        ],
    },
    {
        "id": "jp_ng_ok_review",
        "name": "Review / Tài chính / So sánh NG-OK",
        "badge": "NG vs OK + 3D Chart",
        "description": "So sánh trực diện sai lầm NG vs cách đúng OK kèm biểu đồ cột 3D rõ nét.",
        "aspect": "16:9",
        "visual_mode": "hybrid",
        "renderer_mode": "v2_template",
        "default_template": "comparison_ng_ok",
        "recommended_rig_id": "business_flat",
        "channel_name": "マネー＆ライフ戦略室",
        "style_bible": "Clean modern Tokyo office & financial infographic illustration, crisp vector aesthetic, emerald and gold highlights, no text",
        "palette": {"background": "#F8FAFC", "ink": "#0F172A", "accent": "#10B981", "muted": "#64748B"},
        "speakers": [
            {
                "id": "main", "name": "プロ解説", "role": "host",
                "engine": "gemini_tts", "style_id": 3, "voice_name": "Kore",
                "speaker_label": "Gemini Kore", "speed": 1.05, "pitch": 0.0, "intonation": 1.0, "volume": 1.0,
            }
        ],
    },
    {
        "id": "jp_shorts_viral",
        "name": "YouTube Shorts 60s Viral (9:16)",
        "badge": "9:16 + Hook 3D + Kinetic",
        "description": "Video dọc cắt nhịp nhanh 60 giây, mở đầu sân khấu 3D & chữ nhảy kích cỡ lớn.",
        "aspect": "9:16",
        "visual_mode": "hybrid",
        "renderer_mode": "v2_template",
        "default_template": "three_kinetic_stage",
        "recommended_rig_id": "cyber_bot",
        "channel_name": "1分トリビア速報",
        "style_bible": "High-contrast vibrant Japanese digital neon aesthetic, dramatic rim light, vertical framing, no embedded text",
        "palette": {"background": "#070B16", "ink": "#FFFFFF", "accent": "#F5C518", "muted": "#94A3B8"},
        "speakers": [
            {
                "id": "main", "name": "NOVA (Host)", "role": "host",
                "engine": "gemini_tts", "style_id": 3, "voice_name": "Puck",
                "speaker_label": "Gemini Puck", "speed": 1.1, "pitch": 0.0, "intonation": 1.1, "volume": 1.0,
            }
        ],
    },
]

_REMOTION_PACKAGE_JSON = {
    "name": "ai-youtube-studio-remotion-export",
    "version": "1.0.0",
    "private": True,
    "scripts": {
        "start": "remotion studio",
        "build": "remotion render MainVideo out/video.mp4",
    },
    "dependencies": {
        "@react-three/fiber": "^8.17.10",
        "@remotion/cli": "^4.0.220",
        "@remotion/three": "^4.0.220",
        "react": "^18.3.1",
        "react-dom": "^18.3.1",
        "remotion": "^4.0.220",
        "three": "^0.170.0",
    },
    "devDependencies": {
        "@types/react": "^18.3.0",
        "@types/three": "^0.170.0",
        "typescript": "^5.6.0",
    },
}

_REMOTION_TSCONFIG = {
    "compilerOptions": {
        "target": "ES2022",
        "module": "ESNext",
        "moduleResolution": "bundler",
        "jsx": "react-jsx",
        "strict": True,
        "skipLibCheck": True,
    }
}

_REMOTION_INDEX_TS = """import {registerRoot} from 'remotion';
import {RemotionRoot} from './Root';

registerRoot(RemotionRoot);
"""

_REMOTION_ROOT_TSX = """import React from 'react';
import {Composition} from 'remotion';
import projectData from '../public/project.json';
import {MainVideo} from './Composition';

export const RemotionRoot: React.FC = () => {
  const sb = (projectData as any).storyboard || {fps: 30, aspect: '16:9', scenes: []};
  const fps = sb.fps || 30;
  const isVert = (sb.aspect || projectData.aspect) === '9:16';
  const totalFrames = Math.max(
    30,
    (sb.scenes || []).reduce((acc: number, s: any) => acc + (s.duration_frames || 150), 0),
  );
  return (
    <Composition
      id="MainVideo"
      component={MainVideo}
      durationInFrames={totalFrames}
      fps={fps}
      width={isVert ? 1080 : 1920}
      height={isVert ? 1920 : 1080}
    />
  );
};
"""

_REMOTION_COMPOSITION_TSX = """import React from 'react';
import {AbsoluteFill, Audio, Img, Sequence, Video, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import {ThreeCanvas} from '@remotion/three';
import projectData from '../public/project.json';

const ThreeSceneBackdrop: React.FC<{template: string; accent: string}> = ({template, accent}) => {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();
  const s = spring({frame, fps, config: {damping: 14, stiffness: 160}});
  const rotY = (frame / fps) * 0.65;

  return (
    <ThreeCanvas width={width} height={height} camera={{position: [0, 2, 7.5], fov: 42}}>
      <ambientLight intensity={0.75} />
      <directionalLight position={[5, 8, 5]} intensity={2} />
      <group rotation={[0, rotY, 0]} scale={s}>
        {template === 'three_bar_chart' ? (
          [-1.5, -0.5, 0.5, 1.5].map((x, idx) => (
            <mesh key={idx} position={[x, (idx + 1) * 0.3 - 0.8, 0]}>
              <boxGeometry args={[0.65, (idx + 1) * 0.65, 0.65]} />
              <meshStandardMaterial color={idx === 2 ? accent : '#38BDF8'} metalness={0.5} roughness={0.3} />
            </mesh>
          ))
        ) : (
          <mesh>
            <octahedronGeometry args={[1.45, template === 'three_data_globe' ? 2 : 0]} />
            <meshStandardMaterial color={accent} wireframe={template === 'three_brain_network'} metalness={0.6} roughness={0.2} />
          </mesh>
        )}
      </group>
    </ThreeCanvas>
  );
};

export const MainVideo: React.FC = () => {
  const sb = (projectData as any).storyboard || {scenes: [], palette: {accent: '#F5C518'}};
  const accent = sb.palette?.accent || '#F5C518';
  const manifest = (projectData as any)._exported_media || {};
  let cursor = 0;

  return (
    <AbsoluteFill style={{backgroundColor: '#070B16', fontFamily: '"Noto Sans JP", sans-serif'}}>
      {(sb.scenes || []).map((sc: any) => {
        const from = cursor;
        const dur = sc.duration_frames || 150;
        cursor += dur;
        const is3d = String(sc.template || '').startsWith('three_');
        const vidFile = sc.video_asset_id && manifest[sc.video_asset_id];
        const bgFile = sc.background_asset_id && manifest[sc.background_asset_id];
        const audFile = manifest[`audio_${sc.scene_id}`];

        return (
          <Sequence key={sc.scene_id} from={from} durationInFrames={dur}>
            <AbsoluteFill>
              {vidFile ? (
                <Video src={staticFile(vidFile)} style={{width: '100%', height: '100%', objectFit: 'cover'}} />
              ) : is3d ? (
                <ThreeSceneBackdrop template={sc.template} accent={accent} />
              ) : bgFile ? (
                <Img src={staticFile(bgFile)} style={{width: '100%', height: '100%', objectFit: 'cover'}} />
              ) : null}
              {audFile ? <Audio src={staticFile(audFile)} /> : null}
              <AbsoluteFill style={{justifyContent: 'flex-end', alignItems: 'center', padding: 54}}>
                <div style={{
                  background: 'rgba(11,16,32,0.88)',
                  border: `3px solid ${accent}`,
                  color: '#FFFFFF',
                  padding: '16px 32px',
                  borderRadius: 18,
                  fontSize: 40,
                  fontWeight: 900,
                  textAlign: 'center',
                }}>
                  {sc.narration_ja}
                </div>
              </AbsoluteFill>
            </AbsoluteFill>
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};
"""


def _build_agent_guide_md(project: dict[str, Any]) -> str:
    title = str(project.get("title") or project.get("id") or "YouTube Video")
    sb = project.get("storyboard") or {}
    scenes = sb.get("scenes") or []
    fps = sb.get("fps", 30)
    aspect = sb.get("aspect", project.get("aspect", "16:9"))
    scene_lines = "\n".join(
        f"- `{s.get('scene_id')}` ({s.get('duration_frames', 150)} frames, template=`{s.get('template', 'legacy_canvas')}`): {str(s.get('narration_ja') or '')[:70]}"
        for s in scenes[:40]
    )
    return (
        f"# AI Agent Remotion Studio Guide — {title}\n\n"
        "You are working inside an auto-generated **Remotion + @remotion/three** video workspace exported from `ai-youtube-studio`.\n\n"
        "## Quick Commands\n"
        "- Install dependencies: `npm install`\n"
        "- Open live Remotion Studio timeline: `npm start`\n"
        "- Render final MP4: `npm run build` (`out/video.mp4`)\n\n"
        "## Project Specs (`public/project.json`)\n"
        f"- Aspect: `{aspect}` | FPS: `{fps}` | Scenes: `{len(scenes)}`\n"
        f"- Media manifest key: `project._exported_media` maps `audio_{{scene_id}}` and asset IDs inside `public/` (always load via `staticFile(...)`).\n\n"
        "## Scene Map\n"
        f"{scene_lines or '- No scenes yet'}\n\n"
        "## Coding Rules for Antigravity (`agy`), Claude Code (`claude`), & Codex (`codex`)\n"
        "1. Keep animations 100% deterministic via `useCurrentFrame()`, `spring()`, and `interpolate()`.\n"
        "2. Never use `Math.random()`, `setTimeout`, `setInterval`, or `CSS transitions/animations` inside Remotion components.\n"
        "3. Preserve Japanese telop typography (`\"Noto Sans JP\", sans-serif`) and keep text inside safe title margins.\n"
        "4. You may split each scene into dedicated files under `src/scenes/` and import them cleanly from `src/Composition.tsx`.\n"
    )


def _prepare_remotion_bundle(project_id: str) -> tuple[dict[str, str], list[tuple[str, Path]], dict[str, Any]]:
    project = get_project(project_id)
    if not project:
        raise ValueError("Không tìm thấy dự án.")

    sb = project.get("storyboard") or {"fps": 30, "aspect": project.get("aspect", "16:9"), "scenes": []}
    exported_media: dict[str, str] = {}
    asset_files_to_copy: list[tuple[str, Path]] = []

    for sc in sb.get("scenes") or []:
        sid = sc["scene_id"]
        wav = scene_audio_file(project_id, sid)
        if wav.is_file():
            rel = f"audio/{sid}.wav"
            exported_media[f"audio_{sid}"] = rel
            asset_files_to_copy.append((f"public/{rel}", wav))
        for key in ("background_asset_id", "video_asset_id", "model_asset_id"):
            aid = sc.get(key)
            if aid and aid not in exported_media:
                asset = get_asset(aid)
                if asset and Path(asset["path"]).is_file() and Path(asset["path"]).stat().st_size <= 25 * 1024 * 1024:
                    p = Path(asset["path"])
                    rel = f"assets/{aid}{p.suffix}"
                    exported_media[aid] = rel
                    asset_files_to_copy.append((f"public/{rel}", p))

    export_proj = {**project, "_exported_media": exported_media}
    readme = (
        f"# Remotion + Three.js Export: {project.get('title')}\n\n"
        "## Cách chạy Remotion Studio & Render MP4\n"
        "1. Cài dependencies: `npm install`\n"
        "2. Mở giao diện Remotion Studio preview timeline: `npm start`\n"
        "3. Render ra MP4 hoàn chỉnh: `npm run build`\n"
        "4. Có sẵn `AGENTS.md` và `CLAUDE.md` để dùng trực tiếp `agy`, `claude` hoặc `codex` sửa scene.\n"
    )
    agent_guide = _build_agent_guide_md(project)
    text_files = {
        "README.md": readme,
        "AGENTS.md": agent_guide,
        "CLAUDE.md": agent_guide,
        "package.json": json.dumps(_REMOTION_PACKAGE_JSON, indent=2),
        "tsconfig.json": json.dumps(_REMOTION_TSCONFIG, indent=2),
        "src/index.ts": _REMOTION_INDEX_TS,
        "src/Root.tsx": _REMOTION_ROOT_TSX,
        "src/Composition.tsx": _REMOTION_COMPOSITION_TSX,
        "public/project.json": json.dumps(export_proj, ensure_ascii=False, indent=2),
    }
    return text_files, asset_files_to_copy, export_proj


def build_remotion_export_zip(project_id: str) -> bytes:
    """Bundle the project into a runnable Remotion + @remotion/three starter package."""
    text_files, asset_files_to_copy, _ = _prepare_remotion_bundle(project_id)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for rel_path, content in text_files.items():
            zf.writestr(rel_path, content)
        for zip_path, disk_path in asset_files_to_copy:
            zf.write(disk_path, zip_path)
    return buf.getvalue()


def materialize_remotion_workspace(project_id: str) -> dict[str, Any]:
    """Write an editable Remotion + AGENTS.md / CLAUDE.md workspace to disk for CLI coding agents."""
    text_files, asset_files_to_copy, _ = _prepare_remotion_bundle(project_id)
    workspace_dir = (get_exports_dir() / project_id / "remotion").resolve()
    workspace_dir.mkdir(parents=True, exist_ok=True)

    written: list[str] = []
    for rel_path, content in text_files.items():
        target = workspace_dir / rel_path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8")
        written.append(rel_path)

    for rel_path, disk_path in asset_files_to_copy:
        target = workspace_dir / rel_path
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(disk_path, target)
        written.append(rel_path)

    return {
        "project_id": project_id,
        "path": str(workspace_dir),
        "files": written,
        "commands": {
            "cd": f'cd "{workspace_dir}"',
            "install": "npm install",
            "studio": "npm start",
            "render": "npm run build",
            "agy": 'agy "Cải tiến animation mở đầu cho Composition.tsx mượt hơn"',
        },
    }
