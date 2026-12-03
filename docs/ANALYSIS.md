# Phân tích bổ sung trước khi code (03/12/2026)

## Máy dev thực tế (đã đo)
- macOS Intel i5-9600K, RAM 32 GB, ổ trống 65 GB trên /Volumes/SSD New.
- Node 18.20.8 (EOL) → dùng Vite 5 (tương thích Node 18); khuyến nghị Node 20/22 LTS, ghi `engines`.
- Python hệ thống 3.9 → dùng `uv` tạo venv Python 3.12 project-local (không đổi Python global).
- Chưa có ffmpeg/ffprobe → `doctor` phải báo thiếu + hướng dẫn (`brew install ffmpeg` / `winget install Gyan.FFmpeg`); không tự cài global. M1 gate (MP4 thật) chưa pass được tới khi user cài.
- Không có GPU Apple Silicon → Ollama chậm; mặc định OFFLINE import JSON.

## Rủi ro & quyết định
1. Một CLI đa nền tảng `python -m studio <setup|dev|test|doctor|render>` thay cho cặp .sh/.ps1 → ít trùng lặp; launcher `start.command`/`start.bat` chỉ gọi CLI này.
2. Renderer TS dùng chung: package `renderer/` build bằng Vite thành bundle; frontend import trực tiếp; Playwright mở trang `render.html` nội bộ để export. Một nguồn code → T27 dễ pass.
3. Frame capture: bắt đầu `canvas.toDataURL('image/png')` → pipe vào ffmpeg `image2pipe` (đúng trước, nhanh sau).
4. Clock: integer frame; audio dùng sample index 48 kHz; không cộng float.
5. SQLite WAL trên Windows: đặt DB trong thư mục dữ liệu local, không trên ổ mạng.
6. Bảo mật: bind 127.0.0.1, CORS chỉ origin dev; API "mở thư mục" chỉ nhận artifact id, không nhận path.
7. Font Noto Sans JP: không commit file font; `setup` hướng dẫn tải từ Google Fonts (OFL) vào assets/fonts, ghi license.
8. Thứ tự: M0 → M1 (renderer + silent MP4) mang giá trị nhìn thấy sớm nhất; UI đẹp làm khung ở M0, hoàn thiện ở M3.

## Phạm vi lần chạy Codex này
M0 đầy đủ theo gate + khung UI (layout, sidebar, stepper, theme sáng/tối, trang Health/Doctor). Không làm M1 trong lần này.
