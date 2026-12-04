Đã triển khai mã M1. **Gate M1 chưa pass.**

- Renderer Canvas 2D dùng chung cho Preview và export, với rig Stickman phân cấp, 11 motion có keyframe, easing và blend, camera zoom/pan, text reveal và đạo cụ Canvas.
- Fixture Pydantic gồm 5 cảnh tiếng Nhật, tổng cộng 900 khung ở 30 FPS. Trang **Xem trước** hỗ trợ phát và tua từng khung, có cảnh báo khi dùng font Nhật của hệ thống thay cho Noto Sans JP.
- CLI export truyền PNG trực tiếp từ Playwright Chromium vào FFmpeg qua stdin. File MP4 chỉ được đưa vào đường dẫn xuất sau khi ffprobe kiểm tra thông số và số khung.

Regression M0 đã chạy trước khi sửa mã. Kết quả cuối: **pytest 11/11, Vitest 6/6**, TypeScript và `git diff --check` đều đạt. Sandbox macOS chặn Chromium lúc khởi động, nên T10 chưa chạy đến bước băm pixel. Các lượt tải công cụ media cục bộ chưa cung cấp được FFmpeg và ffprobe chạy được, nên chưa có MP4 xác minh.

Đã ghi kết quả và lỗi trong [PROGRESS.md](</Volumes/SSD New/Projects/ai-youtube-studio/PROGRESS.md>) và cập nhật hướng dẫn trong [README.md](</Volumes/SSD New/Projects/ai-youtube-studio/README.md>). Không chạy dev server, build, cài global, dùng Homebrew hay commit.