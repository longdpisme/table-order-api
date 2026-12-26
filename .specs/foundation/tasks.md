# Tasks

- [ ] Dựng khung server nhỏ nhất chạy được: Fastify, `GET /health`, đọc và kiểm tra biến môi trường, dừng ngay khi thiếu hoặc sai. Kèm `.env.example`.
- [ ] Thêm lint, format, type check, test và build. Thêm `.github/workflows/ci.yml` chạy tất cả trên mọi PR.
- [ ] Điền phần Commands của [AGENTS.md](../../AGENTS.md), rồi thử lại từ một bản clone mới.
- [ ] Mở database: file SQLite khi chạy trên máy, Turso khi có `DATABASE_URL`. Tạo bảng khi khởi động, chạy lại nhiều lần vẫn an toàn.
- [ ] Thêm `Dockerfile` và `render.yaml` để deploy lên Render. CI build thử Docker image.
