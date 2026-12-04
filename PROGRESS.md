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
