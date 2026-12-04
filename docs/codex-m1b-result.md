**T10 đã pass trên Chromium thật. Gate M1 còn thiếu MP4 demo 30 giây và bước xác minh bằng ffprobe.**

- Regression M0/M1 đạt 11/11 pytest và 6/6 Vitest. Kiểm tra cú pháp launcher và `git diff --check` cũng đạt.
- Chromium project-local có sẵn. Với các khung 95, 449 và 824, SHA-256 của pixel RGBA khớp giữa hai lần vẽ liên tiếp và lần vẽ lại sau khi tua về khung 0. Chromium dùng font Nhật của hệ điều hành vì thiếu Noto Sans JP.
- Build preview đạt với TypeScript và Vite. Bundle có font Inter subset tiếng Việt.
- Không tìm thấy FFmpeg hoặc ffprobe qua `PATH`, biến cấu hình hay `.media-tools/`. Vì vậy chưa có MP4 để xác minh và trích ba PNG đầu, giữa, cuối.

Đã ghi lệnh, kết quả và hash vào [PROGRESS.md](</Volumes/SSD New/Projects/ai-youtube-studio/PROGRESS.md>).