# AI YouTube Studio

Khung ứng dụng local để chuẩn bị video Stickman tiếng Nhật. M0 cung cấp giao diện tiếng Việt, điều hướng quy trình, chế độ sáng/tối và kiểm tra công cụ local. Mặc định Offline, dùng được khi thiếu FFmpeg và VOICEVOX.

## Chuẩn bị

Cần Python 3 để gọi CLI, `uv` và Node.js từ 18.18. Node 18.20.8 là phiên bản kiểm thử tương thích. Khi cài mới, ưu tiên một bản Node LTS còn được hỗ trợ. Lệnh setup tải Python 3.12 vào `.python/`, tạo `.venv/` và cài gói từ hai lockfile. Setup cần Internet để tải phụ thuộc lần đầu.

### macOS

Nếu dùng Homebrew, mở Terminal trong thư mục dự án:

```sh
brew install uv node
python3 -m studio setup
python3 -m studio doctor
python3 -m studio dev
```

Sau khi setup, có thể mở `start.command` từ Finder. Launcher dùng các công cụ trong PATH của shell đăng nhập.

### Windows 10/11

Trong PowerShell, cài các công cụ còn thiếu rồi mở terminal mới:

```powershell
winget install --exact --id Python.Python.3.12
winget install --exact --id astral-sh.uv
winget install --exact --id OpenJS.NodeJS.LTS
```

Trong thư mục dự án:

```powershell
py -3 -m studio setup
py -3 -m studio doctor
py -3 -m studio dev
```

Có thể chạy `start.bat` bằng cách nhấp đúp sau khi setup. Nếu máy chỉ có lệnh `python`, dùng `python -m studio` thay cho `py -3 -m studio`.

## Địa chỉ local

`dev` mở trình duyệt tại `http://127.0.0.1:5173`. FastAPI lắng nghe tại `http://127.0.0.1:8765` và cung cấp `GET /health`. Vite chuyển tiếp yêu cầu health đến backend. Dùng Ctrl+C trong terminal để dừng. Nếu cổng 5173 hoặc 8765 đang được dùng, dừng tiến trình đang chiếm cổng trước khi thử lại.

Trang **Kiểm tra hệ thống** hiển thị tình trạng backend, AI, FFmpeg, ffprobe và VOICEVOX. Backend M0 chỉ hỗ trợ Offline. `.env.example` ghi lại mặc định dành cho các mốc sau.

## FFmpeg và font tiếng Nhật

Khi cần render ở mốc tiếp theo, cài FFmpeg thủ công bằng `brew install ffmpeg` trên macOS hoặc `winget install Gyan.FFmpeg` trên Windows. Mở lại terminal và chạy `doctor` để kiểm tra cả `ffmpeg` và `ffprobe`.

Giao diện dùng Inter cục bộ, gồm glyph tiếng Việt. Nếu máy thiếu Noto Sans JP, tải từ Google Fonts, cài vào hệ điều hành để trình duyệt dùng font và giữ giấy phép OFL đi kèm. Có thể lưu bản font và giấy phép trong `assets/fonts/` của máy. [Noto Sans JP](https://fonts.google.com/noto/specimen/Noto+Sans+JP)

## Kiểm thử M0

```sh
python3 -m studio test
```

Trên Windows dùng `py -3 -m studio test`. Lệnh chạy pytest, Vitest và kiểm tra kiểu TypeScript trước khi build vào `frontend/dist/`. CI chạy cùng lệnh trên macOS và Windows. Xem kết quả thực tế và hạng mục chờ xác minh trong [PROGRESS.md](PROGRESS.md).

## M1 · Xem trước và xuất demo

Sau khi setup, mở **Xem trước** trong sidebar hoặc đi đến `#preview` trong Studio.
Demo có 5 cảnh tiếng Nhật, dài 30 giây, không có âm thanh. Thanh timeline
tua theo khung hình. Khi vùng trình xem có focus, nhấn Space để phát hoặc
tạm dừng, ←/→ để tua một khung, Shift + ←/→ để tua một giây.

Cài Chromium Headless Shell của Playwright trong dự án. Chạy từ thư mục gốc.

**macOS**

```sh
cd frontend
PLAYWRIGHT_BROWSERS_PATH="$PWD/../.playwright-browsers" npx playwright install chromium --only-shell
cd ..
node frontend/render.mjs test fixtures/demo_m1.json
python3 -m studio render
```

**Windows PowerShell**

```powershell
Set-Location frontend
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path (Split-Path -Parent $PWD.Path) '.playwright-browsers'
npx playwright install chromium --only-shell
Set-Location ..
node frontend/render.mjs test fixtures/demo_m1.json
python -m studio render
```

Renderer dùng Chromium đã cài trong `.playwright-browsers/`. Lệnh test chạy
T10 trên pixel RGBA và in hash SHA-256 trước và sau thao tác tua. Lệnh render
kiểm tra fixture bằng Pydantic, truyền từng PNG qua pipe vào FFmpeg và dùng
ffprobe đếm số khung giải mã, kiểm tra H.264 1920×1080, 30 FPS và thời lượng.
Sau khi kiểm tra, file xuất nằm ở `projects/demo_m1/video.mp4`.

FFmpeg cần có encoder `libx264` và một binary ffprobe thật để xác minh output.
Công cụ được tìm theo thứ tự `FFMPEG_PATH`/`FFPROBE_PATH`, PATH, rồi
`.media-tools/ffmpeg` và `.media-tools/ffprobe` (thêm `.exe` trên Windows).
Thư mục `.media-tools/` được Git bỏ qua. Có thể lấy binary phù hợp với hệ
điều hành từ trang [FFmpeg Downloads](https://ffmpeg.org/download.html).
Bản có `--enable-gpl` và `libx264` dùng GPL, binary chỉ lưu cục bộ cho demo.

Preview và export ưu tiên Noto Sans JP cài trên hệ thống. Nếu thiếu, renderer
dùng Hiragino Sans trên macOS, Yu Gothic hoặc Meiryo trên Windows, rồi tới
sans-serif hệ thống. Preview và CLI đều báo khi không phát hiện được Noto Sans JP.
