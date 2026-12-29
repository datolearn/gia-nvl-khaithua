# Tình trạng dự án (cập nhật: 29/12/2026)

## Tóm tắt
- **Mục đích & giai đoạn:** Ứng dụng Windows (`gia-nvl-khaithua`, Tauri v2 + React/TS + Supabase) lưu trữ, phát hành, tra cứu & tính bảng giá NVL/gia công (kèm kho tài liệu giá gốc), Đặt trục in và Thu mua & Kho (tam giác Sale – Thu mua – Kho tách riêng theo vai trò).
- **Phiên bản:** `v1.0.32` (nâng từ `v1.0.31`; đồng bộ ở `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`).
- **Mục tiêu gần nhất:** Theo dõi GitHub Actions đóng gói `.exe`/`.msi` `v1.0.32` & đẩy tự cập nhật lên Supabase `app-releases`, sau đó kiểm thử thực tế trên bản cài Windows.

## Theo mảng
| Mảng | Tình trạng | Việc tiếp theo |
|---|---|---|
| 1. Bảng giá & tra cứu | Đã xong sửa logic 28/12, 5 UI/UX 29/12, gọn filter `Mục gia công`, ôm sát khoảng cách bảng giá, bỏ gợi ý `manh_tb`, nút "Bản gốc", tooltip/`×` lọc `Mục gia công`, nhãn danh mục khi "Tìm tất cả" & nút "Xóa" "Vừa tra" (phát hành trong `v1.0.32`) | Bấm thử nghiệm thu trên bản cài `v1.0.32` |
| 2. Nhập Excel & phát hành giá | Đã thêm `bao_th` (`8dbc22e`, 233 dòng/10 ghi chú đã phát hành), xóa `manh_tb` trên Supabase (còn 14 danh mục), thêm tùy chọn tự lưu file Excel gốc sang Kho Tài liệu gốc (phát hành trong `v1.0.32`) | Tải file gốc `.docx` 29.12.26 vào Kho Tài liệu gốc & bấm thử tự lưu file khi phát hành |
| 3. Đặt trục in | Đã xong gia cố 28/12 & tối ưu UI/UX 29/12 (đã commit `8db8141`, `08b660a`; `test:logic` 27/27 & `build` ĐẠT khi làm) | Bấm thử nghiệm thu trên app desktop |
| 4. Sửa lỗi & ra bản mới | Đã có `release:check`/`version:set`, siết CI, `UpdateBanner`, UI/UX khung chung & phát hành tag `v1.0.32` | Theo dõi CI đóng gói Windows `v1.0.32` và xác nhận tự cập nhật trên máy người dùng |
| 5. Thu mua & Kho | Đã xong trọn bộ Bước 1–5 (DB/RLS 2 chiều, `admin-users` v5, tách 4 vai trò, màn Thu mua, Kho & tab chỉ xem cho Sale), đã commit `ace7052` (`get_advisors` sạch lỗi, `test:logic` 29/29 & `build` ĐẠT khi làm) | Bấm thử nghiệm thu chéo 3 tài khoản thật (Thu mua – Kho – Sale) |

## Đang làm
- **Phát hành `v1.0.32`:** Đã đồng bộ version 3 file, chạy `release:check`, `test:logic` (31/31) & `build` **ĐẠT**, đẩy `main` và tag `v1.0.32` lên GitHub để CI đóng gói `.exe`/`.msi`.

## Đang vướng / chờ quyết định
- **Theo dõi CI `v1.0.32`:** Chờ GitHub Actions hoàn tất build Windows và cập nhật `latest.json` trên Supabase `app-releases`.
- **Đã chốt (29/12/2026) — Giữ nguyên 2 tab ngoài phạm vi, không phát triển thêm:** `Đơn hàng Sale` (`v1.0.27`–`v1.0.29`) và `Booking APAL` (`v1.0.30`, gắn sẵn link Google Form).
- Chờ quyết định dọn hay giữ 4 nhánh remote cũ `origin/claude/project-thread-*`; chưa chạy lại CI phát hành sau khi sửa workflow.
- **Lưu ý:** Phát hành cần đồng bộ version (`npm run version:set` / `release:check`); không mở `.env` thật; `test:parsers` cần `C:\Users\NXNK\Desktop\BẢNG GIÁ`.

## Đã xong gần đây
1. `v1.0.32` (29/12/2026): Gọn filter `Mục gia công`, ôm sát khoảng cách bảng giá, bỏ `manh_tb`, nút "Bản gốc", tooltip/`×`, nhãn danh mục "Tìm tất cả", nút "Xóa" "Vừa tra" & tùy chọn tự lưu file Excel gốc sang Kho Tài liệu gốc.
2. `a44a7ab` (29/12/2026): Phát hành `v1.0.31` (bổ sung `bao_th`, `Thu mua & Kho` Bước 1–5, UI/UX khung chung).
3. `1610442` (29/12/2026): Thêm mục 6 hướng dẫn chọn Model & mức suy nghĩ tối ưu quota vào `AGENTS.md`.
4. `8dbc22e` (29/12/2026): Thêm mẫu Excel chuẩn cho mục `bao_th` (đã phát hành bảng giá 29/12 gồm 233 dòng lên Supabase).
5. `ace7052` (29/12/2026): Hoàn thiện trọn bộ mảng `5. Thu mua & Kho` (Bước 1–5, DB/RLS 2 chiều, tách 4 vai trò đăng nhập).
