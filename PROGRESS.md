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
