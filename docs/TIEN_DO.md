# Tình trạng dự án (cập nhật: 29/12/2026)

## Tóm tắt
- **Mục đích & giai đoạn:** Ứng dụng Windows (`gia-nvl-khaithua`, Tauri v2 + React/TS + Supabase) lưu trữ, phát hành, tra cứu & tính bảng giá NVL/gia công (kèm kho tài liệu giá gốc) và Đặt trục in, giúp sale không phải lọc Excel.
- **Phiên bản:** `v1.0.30` trên nhánh `main` (commit `b9bea92`, tag `v1.0.30`; đồng bộ ở `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`).
- **Mục tiêu gần nhất:** Nghiệm thu thực tế trên ứng dụng và chuẩn bị `git push` / phát hành bản `.exe` mới khi bạn duyệt.

## Theo mảng
| Mảng | Tình trạng | Việc tiếp theo |
|---|---|---|
| 1. Bảng giá & tra cứu | Đã sửa phí chứng từ XNK (`shipmentCalc`), edge-case Carton 3/5 lớp, cột giá phụ lịch sử & "Vừa tra" NVL phụ, gọn IndexedDB + nhãn offline, chống lẫn file Kho tài liệu, reset lưới Manh PP (`test:logic` 24/24 & `build` ĐẠT khi làm) | Bấm thử nghiệm thu 5 mục vừa sửa trên app |
| 2. Nhập Excel & phát hành giá | Đã sửa nhận ngày ISO, bắt lỗi công thức/trùng mã ở cả 8 parser, siết diff (ĐVT/giá 0/0 đổi/lọc/xuất Excel), thêm Lưu bản nháp, ghi chú phát hành, tải file gốc & dọn rác Storage (`test:logic` 27/27, `build`, `test:parsers` 8 file/8.121 dòng ĐẠT khi làm) | Bấm thử nghiệm thu trên tab Quản trị Admin |
| 3. Đặt trục in | Đã gia cố chống ghi đè `revision`, báo `owner` khi `sender` sửa/hủy/mở lại, giãn poll `focus` 15s, nhân bản đơn, phím `Esc`, modal xác nhận, tải file trong preview & xuất Excel (`test:logic` & `build` ĐẠT khi làm) | Bấm thử nghiệm thu trên app desktop |
| 4. Sửa lỗi & ra bản mới | Đã thêm `release:check`/`version:set`, siết CI `release-windows.yml`, release notes động cho `latest.json`, gia cố `UpdateBanner` (check định kỳ/thủ công, báo lỗi + link `.exe`) & unit test; đã kiểm tra tổng hợp 29/12 (`release:check`, `test:logic` 27/27, `build` ĐẠT) | Chờ người dùng chốt nghiệm thu, duyệt `git push` và lệnh `phát hành` bản mới |

## Đang làm
- **Không có đầu việc code dang dở** ở các chat; đã kiểm tra tổng hợp 29/12 (**ĐẠT**: `release:check`, `test:logic` 27/27, `build`) và lưu 2 mốc commit cục bộ trên `main` (chưa `git push`, chưa phát hành).

## Đang vướng / chờ quyết định
- **Chưa `git push` lên GitHub và chưa phát hành bản mới:** Đang chờ bạn bấm thử nghiệm thu xong và xác nhận đẩy code (`push`) / gõ `phát hành` khi muốn đóng gói `.exe` mới.
- **Đã chốt (29/12/2026) — Giữ nguyên 2 tab ngoài phạm vi, không phát triển thêm:** `Đơn hàng Sale` (`v1.0.27`–`v1.0.29`) và `Booking APAL` (`v1.0.30`, đã gắn sẵn link Google Form ở `ApalBookingView.tsx`).
- Chờ quyết định dọn hay giữ 4 nhánh remote cũ `origin/claude/project-thread-*`; chưa chạy lại CI phát hành sau khi sửa workflow.
- **Lưu ý:** Phát hành cần đồng bộ version (`npm run version:set` / `release:check`); không mở `.env` thật; `test:parsers` cần `C:\Users\NXNK\Desktop\BẢNG GIÁ`.

## Đã xong gần đây
1. Kiểm tra tổng hợp & lưu mốc Git (29/12/2026, cục bộ trên `main`): Chạy `release:check`, `test:logic` (27/27) & `build` đều **ĐẠT**; lưu 2 mốc commit (quy trình + đợt nâng cấp 4 mảng ngày 28/12).
2. Nhập Excel & phát hành giá (28/12/2026): Sửa ngày ISO, bắt lỗi công thức/trùng mã 8 parser, siết diff & xuất Excel diff, lưu bản nháp, ghi chú phát hành, tải file gốc & dọn Storage (`test:parsers` 8.121 dòng ĐẠT).
3. Bảng giá & tra cứu (28/12/2026): Đồng bộ phí XNK (`shipmentCalc`), sửa Carton 3/5 lớp, giá phụ lịch sử & "Vừa tra" NVL phụ, gọn IndexedDB + nhãn offline, chống lẫn file Kho tài liệu & reset Manh PP.
4. Sửa lỗi & ra bản mới (28/12/2026): Thêm `release:check`/`version:set`, chặn lỗi/lệch version ở CI `release-windows.yml`, release notes động `latest.json`, gia cố `UpdateBanner` + check cập nhật thủ công.
5. Đặt trục in (28/12/2026): Chống ghi đè `revision`, báo `owner` khi `sender` đổi đơn, giãn `focus` 15s, nhân bản đơn, `Esc`, modal xác nhận, tải file preview & xuất Excel.
