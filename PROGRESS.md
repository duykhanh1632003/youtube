# Tiến độ M0 — 03/12/2026

Đã triển khai scaffold M0. Smoke test và build đã pass trên macOS Intel. Gate mở ứng dụng trong trình duyệt và xác nhận trên Windows còn chờ kiểm tra thực tế.

## Audit

- Repo ban đầu chỉ có đặc tả và tài liệu, nhánh main chưa có commit. Đã đọc AGENTS.md và docs/ANALYSIS.md. Không có .claude/CLAUDE.md, GitNexus hoặc Serena trong repo.
- Máy thử nghiệm dùng macOS 15.7.9, x86_64, Node 18.20.8, npm 10.8.2, uv 0.11.29 và Python hệ thống 3.9.6. uv tạo venv dự án với CPython 3.12.13. Phân vùng có khoảng 65 GiB trống khi audit. docs/ANALYSIS.md ghi RAM 32 GB. Sandbox từ chối đọc trực tiếp bằng sysctl.
- Doctor phát hiện Homebrew 7.0.15 và trình duyệt Chromium/Chrome/Edge. Không phát hiện Ollama, ffmpeg hoặc ffprobe. VOICEVOX loopback chưa kết nối được.

## Lệnh và kết quả

| Lệnh | Kết quả thực tế |
|---|---|
| git status, git log, uname, sw_vers, sysctl, df, kiểm tra PATH và phiên bản | Xác nhận repo, hệ điều hành và công cụ như trên. git log báo nhánh chưa có commit. |
| uv python list --only-installed | Lần đầu bị sandbox chặn cache uv mặc định. Đã chuyển cache, Python managed và venv vào dự án. |
| uv sync --python 3.12, npm install | Tạo uv.lock và frontend/package-lock.json từ registry công khai. npm cảnh báo gói gián tiếp whatwg-encoding đã deprecated. |
| python3 -m studio setup | Pass với uv sync --locked và npm ci trên Node 18. |
| python3 -m studio doctor | Exit 0. Báo thiếu cả ffmpeg và ffprobe, in lệnh brew install ffmpeg. |
| python3 -m studio test | Exit 0. pytest 1/1, Vitest 2/2. GET /health trả HTTP 200 qua ASGI và xác nhận OFFLINE. TypeScript pass và Vite 5.4.21 build thành công trong 2,92 giây. Bundle JS 180,17 kB, gzip 58,05 kB. Build có font Inter subset tiếng Việt. |
| zsh -n start.command | Pass kiểm tra cú pháp launcher macOS. |

Lần chạy pytest đầu có cảnh báo deprecation từ Starlette TestClient và AnyIO. Đã chuyển smoke test sang HTTPX ASGITransport và chạy lại toàn bộ CLI test. Lần cuối pytest pass, không cảnh báo.

## Quyết định triển khai

- CLI dùng Python bootstrap trong PATH, backend chạy bằng Python 3.12 từ .venv. Vite và Uvicorn bind localhost. Vite proxy /health cùng origin. Python và npm dùng lockfile riêng.
- API M0 chạy Offline cố định. Health kiểm tra phiên bản công cụ trên PATH, thăm dò VOICEVOX trực tiếp trên loopback với timeout ngắn và báo FFmpeg/ffprobe riêng. Hai công cụ media là tùy chọn cho M0.
- Sidebar, breadcrumb, stepper, cài đặt theme và trang Health/Doctor có giao diện tiếng Việt. Vitest render DOM để kiểm tra điều hướng cơ bản, trạng thái bước, theme tối và hướng dẫn khi thiếu FFmpeg.

## Còn chờ xác minh

- Chưa chạy dev server hoặc launcher theo chỉ dẫn hiện tại. Chưa kiểm tra mở tab, bố cục ở 1024 px trong trình duyệt và dừng tiến trình bằng Ctrl+C. GET /health đã thử qua ASGI trong pytest.
- Chưa chạy trên Windows hoặc macOS Apple Silicon. Đã thêm workflow CI macOS/Windows nhưng chưa có kết quả từ runner.
- FFmpeg/ffprobe chưa được cài. M1, render video và benchmark video nằm ngoài phạm vi triển khai lần này.

## M1 — 03/12/2026

Đã triển khai renderer và đường xuất demo. **Gate M1 chưa pass** vì chưa tạo
được MP4 30 giây bằng Chromium, chưa có hash T10 thực tế và chưa xác minh
được video với ffprobe thật.

- Regression M0 trước khi sửa mã gồm `.venv/bin/python -m pytest` (1/1),
  `npm --prefix frontend test` (2/2), `tsc --noEmit` và
  `zsh -n start.command`. Tất cả đạt. Chạy từng bước vì lệnh
  `python -m studio test` còn gọi Vite build.
- Renderer Canvas 2D dùng chung cho Preview và Chromium, với clock nguyên
  theo frame, rig xương phân cấp, 11 motion, blend 8 frame, zoom/pan và
  text reveal. Fixture UTF-8 gồm 5 cảnh theo mục 13, mỗi cảnh 180 frame,
  tổng cộng 900 frame ở 30 FPS. Noto Sans JP được tìm trên hệ thống,
  có cảnh báo khi fallback sang font Nhật của hệ điều hành.
- Sau triển khai, pytest đạt 11/11 và Vitest đạt 6/6. Test Preview qua
  jsdom xác nhận phím tắt tua đúng frame khi đi qua điểm cắt cảnh.
  `tsc --noEmit -p frontend` và `git diff --check` đạt.
- Playwright 1.51.1 tải Chromium Headless Shell build 1161 vào cache
  cục bộ. Lần tải đầu timeout, lượt sau có ZIP đầy đủ. Đã kiểm tra ZIP bằng
  `unzip -tq` và giải nén vào `.playwright-browsers/`. Lệnh
  `node frontend/render.mjs test fixtures/demo_m1.json` dừng khi macOS
  sandbox từ chối đăng ký `MachPortRendezvousServer` (permission denied
  1100, Chromium SIGTRAP). Chưa chạy đến phần băm pixel.
- `python3 -m studio render` trả mã 1 khi thiếu FFmpeg và ffprobe.
  URL tải release tự động của Evermeet trả HTTP 410, các lượt tải ZIP
  trực tiếp vào `.media-tools/` chưa cho hai binary chạy được tại thời
  điểm kiểm tra. Đường dẫn tùy chọn qua `FFMPEG_PATH` và `FFPROBE_PATH`
  đã có, kèm fallback PATH và thư mục dự án. Không dùng Homebrew hoặc
  cài global. [Nguồn binary macOS Intel](https://evermeet.cx/ffmpeg/)
- Export stream PNG qua pipe, xác nhận H.264 và đếm frame bằng ffprobe
  trước khi đổi tên file tạm thành output chính thức. Chưa đo thời gian
  render, RAM, dung lượng MP4 hoặc thực hiện kiểm tra hình ảnh trong
  Chromium. Chưa kiểm tra Windows hoặc Apple Silicon.
- Không khởi chạy dev server, không build và không commit.

## Kiểm chứng lại M0/M1 — 03/12/2026

**T10 đạt trên macOS Intel. Gate M1 còn thiếu demo MP4 silent 30 giây và xác minh bằng ffprobe.**

| Lệnh | Kết quả thực tế |
|---|---|
| `.venv/bin/python -m pytest` | 11/11 đạt, gồm smoke `GET /health` qua ASGI và schema M1. |
| `npm --prefix frontend test` | 6/6 đạt, gồm App M0, renderer và thao tác tua Preview. |
| `npm --prefix frontend run build` | TypeScript và Vite 5.4.21 đạt. Vite build trong 3,31 giây, có font Inter subset tiếng Việt trong `frontend/dist/`. |
| `zsh -n start.command`, `git diff --check` | Đạt. |
| `node frontend/render.mjs test fixtures/demo_m1.json` | Exit 0 với Playwright 1.51.1 và Chromium Headless Shell build 1161 có sẵn trong `.playwright-browsers/`. |
| `.venv/bin/python -m studio render` | Exit 1 ở bước kiểm tra phụ thuộc. PATH và `.media-tools/` không có binary chạy được, `FFMPEG_PATH` và `FFPROBE_PATH` chưa được đặt. Ba ZIP có sẵn đều không qua `unzip -tq`. |

T10 băm SHA-256 dữ liệu pixel RGBA từ Canvas 1920×1080. Mỗi khung được vẽ hai lần liên tiếp, sau đó tua về khung 0 và quay lại khung đang kiểm tra. Ba lần băm của mỗi khung trùng nhau và hash khung 0 khác hash của từng khung thử:

| Khung (tính từ 0) | SHA-256 |
|---|---|
| 95 | `66e5aceb1f4499c5b950cea14f48198b037281ee702c5cefd4e6e7f3ad17aaa9` |
| 449 | `fd1617ff8214605c1d67768341f6c2af4451637e85f2b5a682bb0a737ef54e16` |
| 824 | `2882251b62b6e62b9dcc69094002f7b2bc4f72fa1d64e13b0fa568a5b6d653b5` |

Chromium dùng font Nhật của hệ điều hành vì không tìm thấy Noto Sans JP. Chưa có MP4 để trích ba PNG đầu/giữa/cuối vào `docs/m1-frames/`. Chưa mở ứng dụng bằng dev server hoặc launcher và chưa kiểm chứng trên Windows hay macOS Apple Silicon. Lần chạy này chỉ cập nhật tài liệu tiến độ, dùng Chromium hiện có và không tải công cụ media.

## M1 — render thật (04/12/2026, Claude Code)

- FFmpeg/ffprobe 9.1 cài bằng Homebrew (`/usr/local/bin`, build từ source ~8 phút, Intel Tier 3).
- `PLAYWRIGHT_BROWSERS_PATH=$PWD/.playwright-browsers .venv/bin/python -m studio render`
  → 900/900 khung, `ffprobe OK: H.264 1920×1080, 30 FPS, 900 khung, 30.000000 s`, file 1,597,414 byte; wall time 36.8 s (i5-9600K).
- Frame duyệt: `docs/m1-frames/t1.png`, `t15.png`, `t29.png` (960px). Palette, chữ Nhật, nhân vật hiển thị đúng.
- **Gate M1: PASS** (MP4 thật + ffprobe + T10 hash pixel + preview/seek).
- Còn lại: Noto Sans JP chưa cài (đang dùng font Nhật hệ thống); cảnh 1 "đêm" nền phòng còn sáng — nên tối hơn ở bước asset; chưa chạy trên Windows.

## Nâng cấp Hybrid AI Studio + Gemini + TTS + Render Cache (04/12/2026)

- **Kiến trúc & Dữ liệu**:
  - `backend/config.py`, `backend/db.py`, `backend/pipeline_schemas.py`: SQLite WAL (`projects`, `assets`, `jobs`, `ai_cache`, `ai_usage`), hỗ trợ đa chủ đề/kênh, cấu hình `GEMINI_API_KEY` bảo mật (mask trên UI, không lộ trong API response).
  - `backend/providers/gemini.py`: Tích hợp Google Gemini REST (`gemini-2.5-flash` / `gemini-2.5-pro` / `gemini-2.0-flash`), JSON structured output + SHA-256 cache + daily cap guardrail + xử lý 401/429 + 1-lần tự sửa lỗi schema.
  - `backend/prompts.py`, `backend/japanese.py`: Prompt Workbench (Copy/Paste 0đ ở mọi bước), từ điển phát âm Reading Dictionary, ngắt dòng phụ đề tiếng Nhật tránh lỗi *kinsoku*, xuất SRT UTF-8, kiểm tra văn phong `です・ます` cục bộ.
  - `backend/services/tts_service.py`: Hỗ trợ `VOICEVOX` (`50021`), `AivisSpeech` (`10101`), và upload file thu âm thủ công `.wav`/`.mp3`/`.m4a`; tự căn `duration_frames`, đồng bộ `subtitle_lines` và trích biên độ sóng âm 30fps (`audio_envelope`) cho lip-sync.
  - `renderer/*`, `frontend/render.mjs`: Hybrid Canvas 2D hỗ trợ cả Stickman 2D + Tachie 2D (`tachie_v1` PNG sprite) + ảnh nền AI (`background_asset_id`) + biểu đồ động (`chart_data`) + Telop TV Nhật + khung hình dọc `9:16` Shorts + Thumbnail `1280×720`; cải thiện `bedroom_night` tối dịu hơn.
  - `backend/services/render_service.py`: Render cache theo từng cảnh (chỉ render lại cảnh thay đổi), mix voice + BGM auto-ducking + SFX chuẩn `-14 LUFS`, xuất đủ bộ Publish Kit (`video.mp4`, `subtitles.ja.srt`, `thumbnail.png`, `chapters.txt`, `script.ja.txt`, `description.ja.txt`, `credits.txt`).
  - `frontend/src/*`: Đầy đủ màn Projects, Tạo dự án mới (kèm nút Tạo dự án mẫu), Workspace 7 bước, Prompt Workbench song song Gemini/Thủ công, Script Editor song ngữ JP|VI có nghe thử từng câu, Storyboard Editor trực quan, Thumbnail Studio, Thư viện tài nguyên, Hàng đợi render, Cài đặt Gemini & TTS.

- **Kết quả kiểm tra sau chỉnh sửa cuối**:
  - `.venv/bin/python -m pytest -v`: **23/23 passed** (bao gồm `test_health`, `test_scene_schema`, `test_japanese_and_prompts`, `test_gemini_provider` mock HTTP, `test_api_workflow`, và `test_real_hybrid_render_with_audio_cache_and_thumbnail` render thật bằng Chromium + FFmpeg + ffprobe xác nhận luồng H.264 & AAC + scene cache hit).
  - `npm --prefix frontend test`: **3 files, 6/6 passed** (`renderer.test.ts`, `Preview.test.tsx`, `App.test.tsx`).
  - `npm --prefix frontend run build`: `tsc --noEmit && vite build` đạt (287.39 kB JS).
  - `node frontend/render.mjs test fixtures/demo_m1.json`: T10 pixel determinism đạt ở khung 95, 449, 824.


## Nâng cấp v2 — Nghiên cứu Đối thủ + Template Motion Engine (04/12/2026)
- **Mục tiêu đạt được**:
  1. **Nghiên cứu Thị trường & Đối thủ Nhật (`#research`)**:
     - Đào từ khóa ngách Nhật miễn phí bằng YouTube Autocomplete (`gl=JP`, `hl=ja`).
     - Quét chủ đề / từ khóa qua YouTube Data API v3 (`youtube_api_key` trong Settings, tính điểm Outlier Score, View/Sub ratio và Opportunity).
     - Theo dõi kênh đối thủ (Watchlist), đồng bộ video mới và phân tích chuyên sâu Video X-Ray bằng Gemini Vision + phụ đề + comment.
     - Tạo dự án YouTube mới chỉ với 1 click từ báo cáo X-Ray hoặc ý tưởng ngách.
  2. **Pro Template Motion Engine v2 (`renderer/v2/`)**:
     - 10 layout chuẩn YouTube Nhật: `hook_impact`, `chapter_title`, `illustrated_story`, `dialogue_duo`, `comparison_ng_ok`, `bullet_reveal`, `big_stat_counter`, `manga_panels`, `quote_study`, `broll_cinematic`.
     - Manga FX (`shuchusen`, `sparkle`, `bokeh`, `rain`, `shake`, `vignette`), Telop TV Nhật bo viền kép, reaction badge góc màn hình, progress bar và 5 preset Thumbnail v2 (`bold_jp_tv`, `vs_split`, `shock_stat`, `listicle`, `manga_flash`). Hỗ trợ 16:9 và 9:16 Shorts.
  3. **Ảnh AI Gemini & Video Clip Layer**:
     - Tạo ảnh minh họa theo từng cảnh hoặc hàng loạt với Gemini Image + Style Bible + cache SHA-256 (`backend/providers/gemini_image.py`).
     - Hỗ trợ upload video clip B-roll (`.mp4`/`.mov`/`.webm`) và ghép lớp overlay HTML/SVG nền trong suốt qua FFmpeg (`render_service.py`).
  4. **Âm thanh, Auto-SFX & Render Song song**:
     - Tự tổng hợp gói Auto-SFX 48kHz PCM WAV bản quyền sạch (`pop`, `whoosh`, `chime`, `impact`, `buzzer`, `sparkle`).
     - Bổ sung TTS Cloud tiếng Nhật (`gemini_tts`, `elevenlabs`) song song với `VOICEVOX`, `AivisSpeech` và upload thủ công.
     - Render cảnh song song bằng `ThreadPoolExecutor`, ghép chuyển cảnh mượt bằng FFmpeg `xfade` và chuẩn hóa âm lượng `-14 LUFS`.
- **Kiểm chứng sau chỉnh sửa cuối**:
  - `.venv/bin/python -m pytest -v`: **30/30 passed**.
  - `npm --prefix frontend test`: **6/6 Vitest passed**.
  - `npm --prefix frontend run build`: **`tsc --noEmit && vite build` passed**.
  - `node frontend/render.mjs test fixtures/demo_m1.json`: **T10 frames (95, 449, 824) deterministic**.
  - Đã kiểm tra trực quan PNG xuất từ engine v2 (`docs/v2-frames/v2_s1.png`, `docs/v2-frames/v2_ngok.png`, `docs/v2-frames/thumbnail.png`).


## Nâng cấp v3 — Competitor-to-Original Video Factory (05/12/2026)
- **Mục tiêu đạt được**:
  1. **Tách Script Đối thủ 3 tầng & Giải phẫu Beat (`backend/services/transcript_service.py`)**:
     - Tự động lấy phụ đề tiếng Nhật qua `yt-dlp` (`yt-dlp==2026.11.23` đã cài trong `.venv`) + TimedText XML, tự khử dòng trùng auto-caption WebVTT/SRT và giữ mốc thời gian (`start_sec`, `end_sec`).
     - Hỗ trợ fallback tải audio bằng `yt-dlp` gửi lên Gemini Multimodal khi video tắt phụ đề, hoặc dán transcript VTT/SRT thủ công.
     - Giải phẫu cấu trúc thành các Beat (`hook`, `problem`, `point`, `example`, `twist`, `cta`) kèm bản dịch Việt và điểm yếu/cơ hội làm tốt hơn.
  2. **Chuyển hóa Kịch bản Nguyên bản & Chống Bản Quyền (`backend/services/rewrite_service.py`)**:
     - 5 chiến lược chuyển hóa (`dialogue_duo`, `ng_ok_contrast`, `deep_dive_gaps`, `story_reframe`, `shorts_60s`) tạo kịch bản mới kèm `image_prompt`, `video_prompt`, `recommended_visual_source` và `voice_style_prompt`.
     - Bộ kiểm duyệt **Originality & Reused Content Guard**: tính tỷ lệ trùng 4-gram/6-gram tiếng Nhật và chuỗi trùng dài nhất từng cảnh, tô màu rủi ro trên giao diện so sánh 2 cột, nút viết lại riêng từng cảnh, copyright checklist và 1-click đổ thành Project mới.
  3. **Gen Video từng Phân cảnh & B-roll (`backend/providers/video_gen.py`)**:
     - **Google Veo** (`predictLongRunning` Text-to-Video / Image-to-Video khóa khung đầu từ ảnh nền của cảnh).
     - **Ken Burns Pro 0đ** (FFmpeg 2x-upsample `zoompan` + vignette mượt không rung lắc, cache SHA-256).
     - **Pexels Stock B-roll Search & Import** (tìm video HD miễn phí bản quyền trực tiếp trong Storyboard kèm kiểm tra HTTPS domain whitelist).
     - Quản lý **Video Takes** và hàng đợi gen hàng loạt bất đồng bộ (`scene_video_gen`).
  4. **Lồng tiếng Audio-First & Smart Clip Fit Render (`tts_service.py`, `render_service.py`)**:
     - Hỗ trợ `voice_style_prompt` / cảm xúc cho Gemini TTS, nút nghe thử nhanh từng cảnh và **Thu âm bằng Mic** trực tiếp trên trình duyệt kèm bộ lọc khử ồn FFmpeg (`highpass`, `afftdn`, `loudnorm`).
     - **Smart Clip Fit**: tự căn độ dài clip ngắn hơn cảnh bằng `slow_fit`, `pingpong`, `trim` (clone frame cuối) hoặc `loop` và xuất thêm track giọng sạch `voice_master.wav` cùng `video.mp4` + `subtitles.ja.srt`.
- **Kiểm chứng sau chỉnh sửa cuối**:
  - `.venv/bin/python -m pytest -v`: **36/36 passed** (bao gồm 6 test mới trong `tests/test_v3_factory.py`).
  - `npm --prefix frontend test`: **3 test files, 6/6 Vitest passed**.
  - `npm --prefix frontend run build`: **`tsc --noEmit && vite build` passed**.
  - `node frontend/render.mjs test fixtures/demo_m1.json`: **Passed (T10 deterministic)**.


## Nâng cấp v4 — All-in-One Hybrid 3D + Multi-Character + Cloud Bridge Studio (07/12/2026)
- **Mục tiêu đạt được**:
  1. **Three.js 3D Motion Engine + Physics Spring (`renderer/v3_3d/engine.ts`, `renderer/v2/easing.ts`)**:
     - Tích hợp `three` + `GLTFLoader` chạy deterministic từng frame trên WebGL (hỗ trợ cả live Preview lẫn Playwright SwiftShader render MP4 và nền trong suốt đè lên video).
     - 6 Template 3D WebGL dựng sẵn: `three_kinetic_stage`, `three_bar_chart`, `three_floating_cards`, `three_brain_network`, `three_data_globe`, `three_glb_showcase` (hỗ trợ upload mô hình `.glb`/`.gltf` tùy ý).
     - Bổ sung `physicsSpring()` và `interpolate()` cho chuyển động đàn hồi tự nhiên.
  2. **Nhân vật Đa phong cách & Character Studio (`renderer/v2/characters.ts`, `#characters`, `custom_characters` DB)**:
     - Mở rộng ngoài Stickman với 7 `rig_id`: `anime_chibi`, `mascot_cat` (Mèo / Shiba / Gấu / Cú), `business_flat`, `cyber_bot`, `tachie_v1` (Living 2.5D PNG hỗ trợ 3 lớp: ảnh chuẩn + ảnh nhắm mắt `blink_asset_id` + ảnh mở miệng `mouth_open_asset_id`), `custom_avatar` và `stickman_v1`.
     - Sẵn 4 nhân vật khởi tạo + giao diện `#characters` cho phép tùy biến màu/tóc/áo/phụ kiện hoặc dùng Gemini Image vẽ chân dung.
  3. **Kinetic Japanese Telop (`renderer/v2/fx.ts`)**:
     - Tách cụm từ tiếng Nhật (`splitJapaneseChunks`), highlight chữ theo năng lượng giọng nói (`audio_envelope`) và tô nổi `keyword_highlights`.
  4. **ComfyUI Bridge & fal.ai Video/Lip-Sync Hub (`backend/providers/video_gen.py`)**:
     - Thêm cầu nối `COMFYUI_URL` (`wan2_i2v`, `wan2_t2v`, `ltx_video`, `liveportrait`) và `FAL_API_KEY` (`Kling`, `Wan2.2`, `LTX-Video`, `LivePortrait`, `MuseTalk` lip-sync).
  5. **Multi-Track Timeline Studio, 5 Format Kênh Nhật & Remotion Export (`Preview.tsx`, `remotion_export.py`)**:
     - Nâng cấp `Preview.tsx` thành Timeline 4 track (Visual/3D/Video + Voice Waveform + Kinetic Telop + Auto-SFX/BGM).
     - Thêm 5 Channel Format Presets (`/api/presets/channels`) cho tất cả chủ đề và nút xuất gói **Remotion + `@remotion/three` Studio (.zip)** (`/api/projects/{id}/export-remotion`).
- **Kiểm chứng sau chỉnh sửa cuối**:
  - `.venv/bin/python -m pytest -v`: **40/40 passed** (bao gồm 4 test mới trong `tests/test_v4_studio.py` với render WebGL 3D thực tế).
  - `npm --prefix frontend test`: **3 test files, 6/6 Vitest passed**.
  - `npm --prefix frontend run build`: **`tsc --noEmit && vite build` passed**.
  - `node frontend/render.mjs test fixtures/demo_m1.json`: **Passed (T10 deterministic)**.
  - Đã kiểm tra trực quan PNG render 3D thực tế: `docs/v4-frames/v4_3d_bar.png` và `docs/v4-frames/v4_3d_brain.png`.


## Nâng cấp v5 — Agent CLI Studio (`agy` + `claude` + `codex`), AI Code-to-Scene & Remotion Workspace (07/12/2026)
- **Mục tiêu đạt được**:
  1. **Agent CLI Studio (`backend/providers/cli_agent.py`, `backend/providers/ai_router.py`)**:
     - Tích hợp 3 CLI coding agents nội bộ không cần gắn API Key trực tiếp: **Antigravity CLI (`agy`)** (an toàn với `--print=<prompt>`, `--json-schema`, `--effort`), **Claude Code CLI (`claude`)** và **Codex CLI (`codex`)**.
     - Tự động phát hiện CLI cài sẵn trên máy (`/api/providers/clis`), nút **Test CLI** trực tiếp (`POST /api/providers/cli/{cli_kind}/test`), SHA-256 response cache + đếm usage và 1-lần tự sửa JSON schema.
  2. **Multi-Agent Role Routing (`backend/providers/ai_router.py`, `#settings`)**:
     - Điều phối linh hoạt từng vai trò (`research`, `script`, `storyboard`, `rewrite`, `code_scene`) cho phép gán CLI/Gemini khác nhau (ví dụ: dùng `agy` viết code scene + `gemini`/`claude` chuyển hóa kịch bản), kế thừa tự động qua `resolve_provider_for_role()`.
  3. **AI Code-to-Scene (`custom_code_scene` + `backend/services/code_scene_service.py`)**:
     - Thêm template `custom_code_scene` hỗ trợ cả 2 chế độ **HTML/SVG Motion (`html`)** và **Three.js 3D WebGL (`three`)**.
     - API `POST /api/projects/{id}/scenes/{scene_id}/generate-code` cho phép AI tự viết animation JavaScript deterministic theo `frame`/`fps`/`progress` kèm bộ lọc tĩnh bảo mật (`fetch`, `eval`, `<script>`, `localStorage`, `process.`...) và editor trực tiếp trong `StoryboardEditor.tsx`.
  4. **Local Remotion + `AGENTS.md` / `CLAUDE.md` Workspace (`backend/services/remotion_export.py`)**:
     - Nút **Tạo Workspace Remotion + AGENTS.md** (`POST /api/projects/{id}/remotion-workspace`) sinh thư mục `projects/{id}/remotion/` sẵn sàng mở cho `agy`/`claude`/`codex` chỉnh code Remotion Studio và render.
- **Kiểm chứng sau chỉnh sửa cuối**:
  - `.venv/bin/python -m pytest -v`: **45/45 passed** (bao gồm 5 test mới trong `tests/test_v5_cli_agents.py`).
  - `npm --prefix frontend test`: **3 test files, 6/6 Vitest passed**.
  - `npm --prefix frontend run build`: **`tsc --noEmit && vite build` passed**.
  - `node frontend/render.mjs test fixtures/demo_m1.json`: **Passed (T10 deterministic)**.
  - Đã kiểm tra trực quan PNG render thật của `custom_code_scene`: `docs/v5-frames/v5_custom_html.png` và `docs/v5-frames/v5_custom_three.png`.


## Nâng cấp v6 — Cinema Transitions (22 kiểu + Chunked xfade), Living Characters & Camera Rig, Long-Form 60 Phút & Persistent Worker Pool (07/12/2026)
- **Mục tiêu đạt được**:
  1. **22 Chuyển cảnh Cinema & Unlimited Tree-Chunked `xfade` (`backend/scene_schema.py`, `backend/services/render_service.py`)**:
     - Mở rộng `TransitionType` từ 7 lên 22 hiệu ứng (`smoothleft`, `smoothright`, `smoothup`, `smoothdown`, `dissolve`, `zoomin`, `radial`, `diagtl`, `pixelize`, `hlslice`, `fadeblack`, `fadewhite`, v.v.) và khớp hiệu ứng live trong `Preview.tsx`.
     - Loại bỏ giới hạn `> 35` cảnh bằng ghép cây đệ quy `_stitch_scenes_with_xfade` (`chunk_size = 10`) kèm tính chính xác mốc thời gian `_compute_timeline_offsets` để đồng bộ khít 100% voice track, Multi-BGM từng phân đoạn, `chapters.txt` và `subtitles.ja.srt` (`build_srt`), triệt tiêu trôi A/V ở video dài.
  2. **Nhân vật sống (Living Characters) & Camera Shot Rig (`renderer/motion.ts`, `renderer/v2/characters.ts`, `renderer/v2/fx.ts`, `renderer/v2/templates.ts`)**:
     - Bổ sung 8 `Motion` diễn xuất mới (`nod`, `shake_head`, `jump_cheer`, `point_board`, `think_pose`, `shock_recoil`, `bow_jp`, `angry_stomp`), hiệu ứng vào/ra lò xo (`enter_motion` 8 kiểu gồm `walk_in`, `pop_bounce`, `drop_in`...; `exit_motion` 5 kiểu), 6 `aura` cảm xúc (`bulb`, `sweat`, `sparkle`, `anger`, `question`, `heart`), kích hoạt `events` giữa cảnh và 8 góc máy `CameraShot` (`spotlight_speaker`, `closeup_left/right`, `kenburns_drift`, `impact_punch`...).
  3. **Long-Form 60 Phút, Upfront Duration Picker & Auto-Direct (`backend/pipeline_schemas.py`, `backend/services/longform_service.py`, `NewProjectPage.tsx`, `WorkspacePage.tsx`, `StoryboardEditor.tsx`)**:
     - Nâng trần dự án lên **60 phút (`3600s`) / 30 chương / 500 cảnh**, chọn thời lượng ngay từ đầu ở nút tạo dự án (`AI tự chọn`, `1p`, `3p`, `8p`, `15p`, `30p`, `45p`, `60p` hoặc nhập phút tùy chỉnh).
     - Bổ sung Chapter-by-Chapter Long-Form Script/Storyboard Writer (`/api/projects/{id}/ai/longform-script`, `/ai/longform-storyboard`) và công cụ **Auto-Direct** (`/storyboard/auto-direct`) tự động biên đạo chuyển cảnh, góc máy, aura & biểu cảm nhân vật.
  4. **Persistent Playwright Worker Pool & Quality Presets (`frontend/render.mjs`, `backend/services/render_service.py`)**:
     - Thêm chế độ `render-worker-v2` giữ ấm Chromium liên tục qua NDJSON + tự co giãn CSS stage từ kích thước logic (`1920×1080` / `1080×1920`) cho mọi độ phân giải, cùng 3 preset chất lượng render (`draft_720p` 24fps siêu nhanh, `standard_1080p`, `high_1080p`).
- **Kiểm chứng sau chỉnh sửa cuối**:
  - `STUDIO_DATA_DIR="/tmp/studio-test-v6" .venv/bin/python -m pytest -v`: **51/51 passed** (bao gồm 4 test mới trong `tests/test_v6_cinema_longform.py`: schema 500 cảnh/60p, longform chapter writer + auto-direct, tree xfade 12/45 cảnh & real persistent worker Draft 720p render).
  - `npm --prefix frontend test`: **3 test files, 6/6 Vitest passed**.
  - `npm --prefix frontend run build`: **`tsc --noEmit && vite build` passed**.
  - `node frontend/render.mjs test fixtures/demo_m1.json`: **Passed (T10 deterministic)**.
  - Đã kiểm tra trực quan PNG render thật `720p` sau khi sửa scale: `docs/v6-frames/v6_living_char.png` và `docs/v6-frames/v6_camera_spotlight.png`.


## Nâng cấp v7 — 1-Click Full Autopilot A → Z (07/12/2026)
- **Mục tiêu đạt được**:
  1. **Autopilot Orchestrator (`backend/services/autopilot_service.py`)**:
     - Nối liền quy trình 9 bước hoàn chỉnh: `autofill` → `outline` → `script` (tự chuyển chapter writer nếu > 5 phút) → `storyboard` (fallback an toàn nếu lỗi schema) → `auto_direct` (22 chuyển cảnh + camera + nhân vật sống) → `visuals` (tùy chọn ảnh AI có cảnh báo mềm) → `tts` (`edge_tts`, tự fallback `macos_say` offline khi rớt mạng) → `seo_thumb` (SEO Nhật + Thumbnail 1280×720) → `render` (MP4 + Publish Kit + tùy chọn cắt kèm Shorts `9:16`).
     - Hỗ trợ lưu checkpoint sau từng chặng, **Smart Resume** bỏ qua các bước đã hoàn thành, khóa chống chạy trùng (`409`) và **Cancel** ngắt cả tiến trình render con.
  2. **API & Giao diện 1-Click (`backend/main.py`, `AutopilotPanel.tsx`, `NewProjectPage.tsx`, `WorkspacePage.tsx`)**:
     - Thêm `POST /api/autopilot/start`, `POST /api/projects/{id}/autopilot`, và tích hợp hủy vào `POST /api/jobs/{id}/cancel`.
     - Nút **`Autopilot A → Z (1 nút ra Video)`** ngay ở màn tạo dự án (kèm tùy chọn chất lượng render, nguồn ảnh, giọng đọc, cắt kèm Shorts) và nút **`Chạy nốt A → Z`** + bảng tiến độ 9 bước trực tiếp trong Workspace.
- **Kiểm chứng sau chỉnh sửa cuối**:
  - `STUDIO_DATA_DIR="/tmp/studio-test-v7" .venv/bin/python -m pytest -v`: **55/55 passed** (bao gồm 4 test mới trong `tests/test_v7_autopilot.py` kiểm chứng render thật A → Z, Smart Resume, Cancel và API).
  - `npm --prefix frontend test`: **3 test files, 6/6 Vitest passed**.
  - `npm --prefix frontend run build`: **`tsc --noEmit && vite build` passed**.
  - `node frontend/render.mjs test fixtures/demo_m1.json`: **Passed (T10 deterministic)**.


## Nâng cấp v8 — Chiều sâu Khoa học & Đời sống, 24 Bối cảnh Minh họa & AI Custom Character Studio 2.0 (07/12/2026)
- **Mục tiêu đạt được**:
  1. **Bộ não Biên kịch 6 Tầng (`backend/prompts.py`, `backend/services/longform_service.py`)**:
     - Thêm `story_style` (`science_explainer`, `life_psychology`, `book_framework`, `career_finance`, `balanced`) và `scene_intent` (`hook`, `everyday_case`, `mechanism`, `experiment`, `mistake_vs_fix`, `timeline`, `chat_example`, `summary_action`) vào DB & schemas.
     - Ép cấu trúc 6 tầng (Nghịch lý mở màn → Ví dụ đời thực *あるある* có tên tuổi/giờ giấc → Cơ chế khoa học kèm ẩn dụ → Đối chứng Nhóm A vs Nhóm B → Bẫy NG vs OK → Hành động nhỏ 2 phút) và tự chèn cá tính/câu cửa miệng nhân vật khi viết thoại.
  2. **24 Bối cảnh Vector Đa lớp & 36+ Icon Khoa học/Đời sống (`renderer/v2/environments.ts`, `renderer/v2/icons.ts`)**:
     - Thay thế 6 nền gradient chấm bi bằng **24 bối cảnh SVG minh họa đa lớp** có chuyển động theo frame (`science_lab`, `brain_cosmos`, `cafe_rain`, `hospital_clinic`, `space_cosmos`, `library_study`, `university_lecture`, `micro_biology`, `train`, `bedroom_night`, `office`, `izakaya`, `finance_grid`, `tech_datacenter`, ...).
  3. **7 Layout Infographic & Kể chuyện Mới (`renderer/v2/templates.ts`)**:
     - Bổ sung `case_story_spotlight`, `mechanism_flow`, `experiment_versus`, `timeline_journey`, `phone_chat_sim`, `scale_meter_gauge`, `anatomy_hotspot`.
     - Nâng cấp `auto_direct_storyboard` thành **Smart Visual Director v2** tự chọn bối cảnh + template theo ngữ cảnh, tự bù `template_data` và áp dụng luật chống lặp cứng (0 cảnh liền kề trùng template hoặc trùng phông nền).
  4. **Character Rig v2 & 3 Cơ chế Custom Nhân vật bằng AI (`renderer/v2/characters.ts`, `backend/services/character_ai_service.py`, `CharactersPage.tsx`)**:
     - Trang phục nghề nghiệp (`lab_coat`, `blazer`, `suit`, `hoodie`, `kimono`, `seifuku`, `astronaut`, ...), 11 đạo cụ cầm tay (`flask`, `coffee`, `pointer`, `book`, `phone`, ...), chi tiết khuôn mặt (`blush`, `freckles`, `beard`, `mustache`) và hỗ trợ `expression_sprites` nhiều sắc thái cho `tachie_v1`.
     - Mở khóa AI tạo nhân vật cho tất cả `claude`, `agy`, `codex` và `Gemini`: **AI Thiết kế Modular + Persona** (`POST /api/characters/ai-design`), **AI Tự Vẽ SVG Độc bản tách 10 lớp có khớp cử động** (`POST /api/characters/ai-svg-rig` qua `sanitize_svg_fragment`), **AI Chỉnh sửa theo câu lệnh** (`POST /api/characters/{id}/ai-refine`), và **Auto-Cast** (`POST /api/projects/{id}/auto-cast`).
- **Kiểm chứng sau chỉnh sửa cuối**:
  - `STUDIO_DATA_DIR="/tmp/studio-test-v8" .venv/bin/python -m pytest -v`: **59/59 passed** (gồm 4 test mới trong `tests/test_v8_story_worlds_characters.py`).
  - `npm --prefix frontend test`: **3 test files, 6/6 Vitest passed**.
  - `npm --prefix frontend run build`: **`tsc --noEmit && vite build` passed**.
  - `node frontend/render.mjs test fixtures/demo_m1.json`: **Passed (T10 deterministic)**.
  - Kiểm tra trực quan 4 khung hình render thật `720p`: `docs/v8-frames/v8_case_story.png`, `v8_mechanism_ai_svg.png`, `v8_experiment_lab.png`, `v8_phone_chat.png`.


## Nâng cấp v9 — Tư liệu Hình ảnh Thực tế An toàn Bản quyền, 5 Template Phim Tài liệu & Director v3 Chống Lặp 5 Cảnh (07/12/2026)
- **Mục tiêu đạt được**:
  1. **Copyright-Safe Web Media Hunter (`backend/services/web_media_service.py`, `backend/db.py`, `backend/main.py`)**:
     - Tích hợp tìm kiếm & tải ảnh tư liệu thực tế 0đ không cần API key từ **Wikimedia Commons** + **Openverse** và mở rộng **Pexels Photos** (khi có `PEXELS_API_KEY`).
     - Bộ lọc bản quyền 4 lớp (`classify_media_license`, `is_safe_media_url`): chỉ nhận `Public Domain`, `CC0`, `Pexels License`, `CC BY` và `CC BY-SA` (có công tắc tắt ShareAlike khi bật chế độ nghiêm ngặt); chặn tuyệt đối `NC`, `ND`, domain stock có watermark và SSRF nội bộ; chống trùng ảnh (`used_urls`) xuyên suốt dự án.
     - Tự động gắn nhãn ghi nguồn góc ảnh (`📷 Photo: Author / Wikimedia Commons · CC BY 4.0`) và tự động tổng hợp mục `【参考資料・画像クレジット】` vào `description.ja.txt` + xuất `media_credits.json` trong Publish Kit.
  2. **5 Template Tư liệu & Ví dụ Thực tế Mới + Intra-Scene Micro-Cuts (`renderer/v2/templates.ts`, `backend/scene_schema.py`, `renderer/types.ts`)**:
     - Nâng tổng số template lên **30 layouts** với 5 bố cục biên tập kiểu Vox/NHK: `documentary_evidence_card`, `visual_example_split`, `multi_example_grid` (2–3 ảnh thật riêng biệt bật sáng theo nhịp đọc), `study_paper_cutout` (quét bút dạ quang vàng trực tiếp), `photo_story_fullbleed` (tràn màn hình điện ảnh + Lower-Third).
     - Nhúng ảnh tư liệu thật vào cả `comparison_ng_ok`, `experiment_versus`, `quote_study`, `case_story_spotlight`, kèm **Intra-Scene Micro-Cuts** đổi tiêu cự nhẹ mỗi 3–4 giây theo nhịp phụ đề.
  3. **Director v3 Chống Lặp Cửa sổ 5 Cảnh & Chế độ Nhân vật Linh hoạt (`backend/services/longform_service.py`, `backend/prompts.py`, `backend/services/autopilot_service.py`)**:
     - Chặn lặp cả `template` lẫn `background_id` trong cửa sổ trượt **5 cảnh liên tiếp**, giới hạn mỗi template tối đa **15%** thời lượng video.
     - Tự động phân bổ `character_presence` (~35% `visual_only` ẩn nhân vật nhường trọn khung hình cho tư liệu/3D · ~25% `mini_pip` thu nhỏ góc · ~40% `stage_host` đảo vị trí trái/phải tự nhiên).
     - Tích hợp chiến lược mặc định mới `web_evidence_hybrid` vào **Autopilot A → Z** và nút 1-Click **`✨ Đạo diễn v3 + Lấy Ảnh Ví dụ Thực tế (0đ)`** + ô tìm ảnh hợp pháp trực tiếp trong `StoryboardEditor.tsx`.
  4. **Sửa lỗi đen màn khi bấm Phát Preview (`frontend/src/Preview.tsx`, `ThreeStageCanvas.tsx`)**:
     - Sửa lệch nhịp `requestAnimationFrame` (`frame = -1`), bổ sung lớp Underlay cảnh trước khi chạy transition, và giữ ổn định WebGL context qua `keepMounted`.
- **Kiểm chứng sau chỉnh sửa cuối**:
  - `STUDIO_DATA_DIR="/tmp/studio-test-v9" .venv/bin/python -m pytest -v`: **63/63 passed** (gồm 4 test mới trong `tests/test_v9_web_media_director.py`).
  - `npm --prefix frontend test`: **3 test files, 8/8 Vitest passed**.
  - `npm --prefix frontend run build`: **`tsc --noEmit && vite build` passed**.
  - `node frontend/render.mjs test fixtures/demo_m1.json`: **Passed (T10 deterministic)**.
  - Kiểm tra trực quan 5 khung hình 1080p render thật: `docs/v9-frames/v9_evidence_card.png`, `v9_example_split.png`, `v9_multi_grid.png`, `v9_study_paper.png`, `v9_fullbleed.png`.


## Nâng cấp v10 — 2.5D Cel-Shaded Studio Characters (12 Nhân vật), Chọn Nhân vật Trực quan 1-Click, Sân khấu Widescreen 1828px & 8 Stinger Đồ họa + 35 Chuyển cảnh Cinema (07/12/2026)
- **Mục tiêu đạt được**:
  1. **2.5D Cel-Shaded Studio Character Art Engine & 12 Nhân vật Tuyển chọn (`renderer/v2/characters.ts`, `backend/db.py`, `backend/scene_schema.py`)**:
     - Thiết kế lại toàn bộ engine vẽ nhân vật SVG với đổ bóng Cel-Shading đa lớp (`<linearGradient>` / `<radialGradient>` định danh riêng từng nhân vật), cằm/khuôn mặt tỉ lệ Anime/Editorial thanh thoát, cổ có bóng đổ, tai hai bên, mắt Anime đa lớp long lanh mặc định (con ngươi gradient + catchlight kép + lông mi + chân mày biểu cảm), miệng theo âm lượng giọng nói (khoang miệng tối, lưỡi hồng, răng trên; miệng `ω` cho Mascot).
     - Bổ sung 2 archetype chủ lực mới **`vtuber_anime`** và **`sensei_scholar`**, 8 kiểu tóc tách lớp trước/sau có vệt sáng `angel ring` (`bob`, `wavy_lob`, `long`, `twintails`, `ponytail`, `parted_sensei`, `short`, `spiky`), trang phục may đo đa lớp (`blazer`, `lab_coat`, `cardigan`, `suit`, `hoodie`, `seifuku`, `kimono`, `astronaut`, `apron`), tay áo + bàn tay cầm đạo cụ, đuôi Mascot vẫy theo nhịp và màn hình OLED Equalizer cho `cyber_bot`.
     - Seed sẵn **12 nhân vật Studio** gắn kèm giọng đọc tiếng Nhật khuyên dùng (`char_vtuber_aoi`, `char_scholar_ren`, `char_chibi_mika`, `char_pro_kenji`, `char_tech_sora`, `char_student_hinata`, `char_doctor_haruka`, `char_history_ryo`, `char_neko_sensei`, `char_shiba_maru`, `char_owl_fukuro`, `char_ai_nova`) và tự bổ sung nhân vật mới vào DB cũ mà không ghi đè nhân vật người dùng đã sửa.
  2. **Chọn Nhân vật Trực quan Ngay Từ Đầu & Đổi Cast Toàn Video 1-Click (`NewProjectPage.tsx`, `StoryboardEditor.tsx`, `CharactersPage.tsx`, `character_ai_service.py`, `autopilot_service.py`)**:
     - Thêm thanh chọn **MC Chính (`host_character_id`)** và **Bạn dẫn Đối thoại (`cohost_character_id`)** hiển thị thẻ SVG 2.5D trực tiếp ngay trên `NewProjectPage.tsx`, đồng bộ xuyên suốt vào **Autopilot A → Z**, **AI Autofill** và tạo dự án thủ công.
     - Thêm API **`POST /api/projects/{id}/apply-cast`** và thanh **`Đổi Nhân vật 2.5D Toàn Video (1-Click)`** ngay đầu `StoryboardEditor.tsx` để đổi nhân vật + giọng đọc cho toàn bộ phân cảnh tức thì.
  3. **Mở rộng Sân khấu Widescreen 1828px ("Cho nó rộng ra") & 6 Template Toàn cảnh Mới -> Tổng 36 Layouts (`renderer/v2/templates.ts`, `renderer/v2/fx.ts`)**:
     - Nới rộng khung hiển thị của toàn bộ template từ `1400–1560px` lên **`1810–1828px`** trên khung `1920×1080`, thu gọn header chương & Telop sát mép hợp lý và bố trí nhân vật 2.5D đứng ở góc VTuber/Broadcast hai bên không che nội dung.
     - Bổ sung 6 template Widescreen mới: `widescreen_map_journey`, `panoramic_data_dashboard`, `split_versus_arena`, `quote_cinematic_portrait`, `step_roadmap_horizontal`, `cinematic_chapter_bumper`.
  4. **8 Broadcast Graphic Transition Stingers & 35 Chuyển cảnh FFmpeg 9.1 (`renderer/v2/stingers.ts`, `render_service.py`, `Preview.tsx`, `longform_service.py`)**:
     - Tạo module `renderer/v2/stingers.ts` với 8 hiệu ứng chuyển cảnh đồ họa SVG (`diagonal_shutter`, `split_panels`, `radar_iris`, `neon_scanline`, `tape_flash`, `page_turn_glide`, `zoom_portal`, `chapter_curtain`).
     - Mở rộng `TransitionType` từ 22 lên **35 chuyển cảnh FFmpeg 9.1** (`hblur`, `coverleft/right`, `revealleft/right`, `vertopen`, `horzopen`, `squeezeh/v`, `hlwind/hrwind`, `fadegrays`, `rectcrop`) kèm mô phỏng mượt trên `Preview.tsx` và tự động biên đạo trong **Director v3.5**.
- **Kiểm chứng sau chỉnh sửa cuối**:
  - `STUDIO_DATA_DIR="/tmp/studio-test-v10" .venv/bin/python -m pytest -v`: **66/66 passed** (gồm 3 test mới trong `tests/test_v10_pro_characters_widescreen_stingers.py` có render MP4 1080p thực tế).
  - `npm --prefix frontend test`: **3 test files, 8/8 Vitest passed**.
  - `npm --prefix frontend run build`: **`tsc --noEmit && vite build` passed**.
  - `node frontend/render.mjs test fixtures/demo_m1.json`: **Passed (T10 deterministic)**.
  - Kiểm tra trực quan 6 khung hình 1080p render thật: `docs/v10-frames/v10_duo_dashboard.png`, `v10_map_atlas.png`, `v10_chapter_bumper.png`, `v10_versus_mascots.png`, `v10_quote_portrait.png`, `v10_roadmap_cast.png`.


## Nâng cấp v11 & v12 — AI Gợi Ý 10 Ý Tưởng Theo Chủ Đề, Character Engine v4 (Tóc Đa Lọn · 2D Anime & 3D Stylized Tùy Chọn), Khóa 1 Nhân Vật Duy Nhất & 18 Phong Cách Video (Vintage 16mm / VHS / Báo Cổ / Noir / Washi) (07/12/2026)
- **Mục tiêu đạt được**:
  1. **AI Gợi ý 10 Nội dung / Ý tưởng mới mỗi khi bấm Chủ đề (`POST /api/projects/ai-suggest-ideas`, `NewProjectPage.tsx`)**:
     - Tự động đề xuất 10 góc tiếp cận mới lạ theo chủ đề kèm nút **Làm mới 10 ý tưởng khác** chống trùng (`exclude_titles` + `refresh_nonce`) và khởi chạy Autopilot 1-Click.
  2. **Khóa Quy tắc Mặc định Chỉ Dùng 1 Nhân vật Duy nhất (`backend/main.py`, `autopilot_service.py`, `longform_service.py`, `prompts.py`, `NewProjectPage.tsx`, `StoryboardEditor.tsx`)**:
     - Chặn hoàn toàn việc AI Autofill / Autopilot / Storyboard tự ý sinh 2 nhân vật gây rối mắt; tự động cắt về 1 MC duy nhất (`characters[:1]`) và đổi `dialogue_duo` sang bố cục 1 MC.
  3. **Character Engine v4 — Tóc Đa Lọn, Khuôn mặt Tỉ lệ Vàng, Tay áo Cổ Sơ mi & 2 Chế độ `🎨 2D Anime` / `🧊 3D Stylized` (`renderer/v2/characters.ts`, `backend/db.py`, `CharactersPage.tsx`)**:
     - Viết lại toàn bộ phần tóc tách 5–7 lọn mềm mại (`束感 / Taba-kan` + tóc mai ôm má che vành tai + lọn `Ahoge` đàn hồi + vệt sáng `Angel Ring`), khuôn mặt V-line mềm, lông mi vuốt đuôi có độ dày chuyển tiếp, khẩu hình tiếng Nhật `A-I-U-E-O` mượt 5-tap Gaussian và tay áo thuôn có cổ sơ mi trắng + ngón tay chỉ bảng tự nhiên.
     - Hỗ trợ chuyển đổi tức thì bất kỳ nhân vật nào (hoặc toàn video) giữa **2D Anime Illustration** và **3D Stylized Clay/Nendoroid PBR** (không viền đen, shader khối cầu 3 chiều, Rim Light, Ambient Occlusion, mắt thủy tinh 3D), nâng thư viện lên **16 nhân vật Studio (2D + 3D)**.
  4. **18 Phong cách & Thể loại Thẩm mỹ Video kèm Chất liệu Điện ảnh (`renderer/v2/themes.ts`, `renderer/v2/templates.ts`, `longform_service.py`)**:
     - Mở rộng lên **18 phong cách** (`vintage_16mm_film`, `retro_press_archive`, `vhs_90s_analog`, `ghibli_watercolor_storybook`, `noir_detective_cinema`, `ukiyoe_washi_japan`, `blueprint_engineering`, `chalkboard_classroom` + 10 phong cách Editorial/Khoa học) kèm bộ lọc màu & lớp phủ hạt phim 16mm, chấm in Halftone, sọc CRT VHS, loang màu nước, sóng Washi Nhật, lưới CAD Blueprint, bụi phấn và cơ chế **Cross-Video Memory** tự đổi mới phong cách qua từng video.
