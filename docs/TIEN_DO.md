# Tình trạng dự án (cập nhật: 29/12/2026)

## Tóm tắt
- **Mục đích & giai đoạn:** Ứng dụng Windows (`gia-nvl-khaithua`, Tauri v2 + React/TS + Supabase) lưu trữ, phát hành, tra cứu & tính bảng giá NVL/gia công (kèm kho tài liệu giá gốc), Đặt trục in và mảng mới Thu mua & Kho (tam giác Sale – Thu mua – Kho tách riêng theo vai trò).
- **Phiên bản:** `v1.0.30` (nhánh `main` đi trước `origin/main` 4 commit cục bộ; version đồng bộ ở `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`).
- **Mục tiêu gần nhất:** Thiết kế luồng & phân quyền cho mảng mới `5. Thu mua & Kho` trên nhánh sạch trước khi code, và chuẩn bị `git push` / phát hành `.exe` khi duyệt.

## Theo mảng
| Mảng | Tình trạng | Việc tiếp theo |
|---|---|---|
| 1. Bảng giá & tra cứu | Đã xong đợt sửa logic 28/12 và 5 cải thiện UI/UX 29/12: gọn đầu trang + chọn nhanh danh mục khi thu thanh trái, tô rõ giao điểm & bấm đúp copy lưới Manh PP, mở thoáng bảng danh sách + nút copy Giá CN, tự bôi đen ô số & thu gọn chi tiết phí XNK, gọn tiêu đề NVL phụ (`test:logic` 27/27 & `build` ĐẠT) | Bấm thử nghiệm thu giao diện & tính năng mới trên app |
| 2. Nhập Excel & phát hành giá | Đã sửa nhận ngày ISO, bắt lỗi công thức/trùng mã ở cả 8 parser, siết diff (ĐVT/giá 0/0 đổi/lọc/xuất Excel), thêm Lưu bản nháp, ghi chú phát hành, tải file gốc & dọn rác Storage (`test:logic` 27/27, `build`, `test:parsers` 8 file/8.121 dòng ĐẠT khi làm) | Bấm thử nghiệm thu trên tab Quản trị Admin |
| 3. Đặt trục in | Đã xong đợt gia cố 28/12 và tối ưu UI/UX 29/12: form có preview ảnh/dán `Ctrl+V`/gỡ file/chips màu/chọn nhanh ngày/xem trước Zalo 8 mục; danh sách có `#số đơn`/badge `PDF`/`Ảnh`/`Đã sửa`/`Quá hạn`/phím `↑`/`↓`/Làm mới; khung xem file có zoom/xoay 90°/cache phiên & thanh thông số đối chiếu (`test:logic` 27/27 & `build` ĐẠT) | Bấm thử nghiệm thu trên app desktop |
| 4. Sửa lỗi & ra bản mới | Đã có `release:check`/`version:set`, siết CI, release notes động, gia cố `UpdateBanner` và hoàn thiện + commit đợt UI/UX 29/12 (`release:check`, `test:logic` 27/27, `build` & xem trực quan ĐẠT) | Chờ người dùng duyệt `git push` & lệnh `phát hành` khi chốt bản mới |
| 5. Thu mua & Kho | Đã chốt phạm vi (29/12/2026): tam giác Sale – Thu mua – Kho; đăng nhập tách vai trò (mỗi bên chỉ thấy đầu việc của mình, ẩn giá mua/NCC với Sale & Kho ở Supabase); chưa viết code | Thiết kế chi tiết quy trình, bảng dữ liệu & phân quyền ở chat `5. Thu mua & Kho` trước khi tạo migration và code |

## Đang làm
- **Không có đầu việc code dang dở**; đợt sửa UI/UX ngày 29/12 (Bảng giá & tra cứu, Đặt trục in, Khung chung toàn app) và cập nhật `AGENTS.md`/`docs/TIEN_DO.md` đã kiểm tra **ĐẠT** và lưu mốc commit sạch trên `main` (chưa `git push`, chưa phát hành), sẵn sàng cho mảng `5. Thu mua & Kho`.

## Đang vướng / chờ quyết định
- **Chưa `git push` lên GitHub và chưa phát hành bản mới:** Đang chờ bạn bấm thử nghiệm thu xong và xác nhận đẩy code (`push`) / gõ `phát hành` khi muốn đóng gói `.exe` mới.
- **Đã chốt (29/12/2026) — Giữ nguyên 2 tab ngoài phạm vi, không phát triển thêm:** `Đơn hàng Sale` (`v1.0.27`–`v1.0.29`) và `Booking APAL` (`v1.0.30`, đã gắn sẵn link Google Form ở `ApalBookingView.tsx`).
- Chờ quyết định dọn hay giữ 4 nhánh remote cũ `origin/claude/project-thread-*`; chưa chạy lại CI phát hành sau khi sửa workflow.
- **Lưu ý:** Phát hành cần đồng bộ version (`npm run version:set` / `release:check`); không mở `.env` thật; `test:parsers` cần `C:\Users\NXNK\Desktop\BẢNG GIÁ`.

## Đã xong gần đây
1. Khung chung toàn app — UI/UX (29/12/2026, đã commit trên `main`): Đổi phông `Segoe UI` chuẩn Windows, đồng bộ tông xanh navy–xanh lam cho thanh 6 tab, header, `UpdateBanner`, màn hình đăng nhập (có version + cảnh báo Caps Lock) & thanh trạng thái (`test:logic` 27/27, `build` & xem trực quan ĐẠT).
2. Đặt trục in — UI/UX (29/12/2026, đã commit trên `main`): Tối ưu form tạo đơn (preview ảnh, `Ctrl+V`, gỡ file, chips màu, chọn nhanh ngày, xem trước tin nhắn 8 mục), danh sách đơn (tìm `#số đơn`, badge `PDF`/`Ảnh`/`Đã sửa`/`Quá hạn`, nút Làm mới, phím `↑`/`↓`) và khung xem file (zoom +/-/`Ctrl+Cuộn`, xoay 90°, cache phiên, thanh đối chiếu thông số); `test:logic` 27/27 & `build` ĐẠT.
3. Bảng giá & tra cứu — UI/UX (29/12/2026, đã commit trên `main`): Gọn phần đầu & chọn nhanh danh mục khi thu thanh trái, tô rõ ô giao điểm + bấm đúp/Enter copy trên lưới Manh PP, mở thoáng `PriceList` + hiện sẵn nút copy Giá CN, tự bôi đen số khi bấm ô ở máy tính Carton/XNK + thu gọn mặc định chi tiết phí XNK, gọn tiêu đề bảng NVL phụ (`test:logic` 27/27 & `build` ĐẠT).
4. Kiểm tra tổng hợp & lưu mốc Git (29/12/2026, cục bộ trên `main`): Chạy `release:check`, `test:logic` (27/27) & `build` đều **ĐẠT**; lưu 2 mốc commit `c691ea0` và `8db8141`.
5. Đợt nâng cấp 4 mảng (28/12/2026): Hoàn thiện Nhập Excel (`test:parsers` 8.121 dòng), Bảng giá & tra cứu (`shipmentCalc`, Carton, offline), Đặt trục in và Quy trình phát hành/auto-update.
