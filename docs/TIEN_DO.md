# Tình trạng dự án (cập nhật: 29/12/2026)

## Tóm tắt
- **Mục đích & giai đoạn:** Ứng dụng Windows (`gia-nvl-khaithua`, Tauri v2 + React/TS + Supabase) lưu trữ, phát hành, tra cứu & tính bảng giá NVL/gia công (kèm kho tài liệu giá gốc), Đặt trục in và mảng mới Thu mua & Kho (tam giác Sale – Thu mua – Kho tách riêng theo vai trò).
- **Phiên bản:** `v1.0.30` (nhánh `main` đi trước `origin/main` 4 commit cục bộ; version đồng bộ ở `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`).
- **Mục tiêu gần nhất:** Bấm thử nghiệm thu chéo 3 vai trò (Thu mua – Kho – Sale) cho mảng `5. Thu mua & Kho`, sau đó commit cục bộ và chuẩn bị `git push` / phát hành `.exe` khi duyệt.

## Theo mảng
| Mảng | Tình trạng | Việc tiếp theo |
|---|---|---|
| 1. Bảng giá & tra cứu | Đã xong đợt sửa logic 28/12 và 5 cải thiện UI/UX 29/12: gọn đầu trang + chọn nhanh danh mục khi thu thanh trái, tô rõ giao điểm & bấm đúp copy lưới Manh PP, mở thoáng bảng danh sách + nút copy Giá CN, tự bôi đen ô số & thu gọn chi tiết phí XNK, gọn tiêu đề NVL phụ (`test:logic` 27/27 & `build` ĐẠT) | Bấm thử nghiệm thu giao diện & tính năng mới trên app |
| 2. Nhập Excel & phát hành giá | Đã thêm danh mục mới `bao_th` (Đơn giá Gia công Bao Tổng Hợp, mẫu chuẩn 11 cột) và phát hành **`Bảng giá 29/12/2026`** lên Supabase (233 dòng, 10 ghi chú, đã kích hoạt); xuất sẵn `Mau_Chuan_bao_th_2026-12-29.xlsx` ngoài Git (`test:logic` 29/29 & `build` ĐẠT) | Admin tải file gốc `.docx` 29.12.26 vào Kho Tài liệu gốc & bấm thử tra cứu `bao_th` |
| 3. Đặt trục in | Đã xong đợt gia cố 28/12 và tối ưu UI/UX 29/12: form có preview ảnh/dán `Ctrl+V`/gỡ file/chips màu/chọn nhanh ngày/xem trước Zalo 8 mục; danh sách có `#số đơn`/badge `PDF`/`Ảnh`/`Đã sửa`/`Quá hạn`/phím `↑`/`↓`/Làm mới; khung xem file có zoom/xoay 90°/cache phiên & thanh thông số đối chiếu (`test:logic` 27/27 & `build` ĐẠT) | Bấm thử nghiệm thu trên app desktop |
| 4. Sửa lỗi & ra bản mới | Đã có `release:check`/`version:set`, siết CI, release notes động, gia cố `UpdateBanner` và hoàn thiện + commit đợt UI/UX 29/12 (`release:check`, `test:logic` 27/27, `build` & xem trực quan ĐẠT) | Chờ người dùng duyệt `git push` & lệnh `phát hành` khi chốt bản mới |
| 5. Thu mua & Kho | Đã xong trọn bộ Bước 1–5 (29/12/2026): DB/RLS 2 chiều/`admin-users` v5, tách 4 vai trò đăng nhập (Thu mua & Kho không tải bảng giá Sale), màn hình **Thu mua** (`PurchaseView`/`PurchaseOrderForm`), màn hình **Kho** (`WarehouseView`/`PurchaseReceiptModal` nhập nhiều đợt + ảnh phiếu + xóa 24h) và tab **Theo dõi thu mua** chỉ xem cho **Sale** (`SalePurchaseView` chỉ thấy đơn gắn tên mình, ẩn giá/NCC); `get_advisors` sạch lỗi RLS, `test:logic` 29/29 & `build` ĐẠT | Bấm thử nghiệm thu chéo 3 tài khoản thật (Thu mua – Kho – Sale), rồi commit & phát hành khi duyệt |

## Đang làm
- **Không có đầu việc code dang dở:** Mảng `5. Thu mua & Kho` đã hoàn thành trọn 5 bước (`test:logic` 29/29, `build` & `get_advisors` ĐẠT), đang chờ bấm thử nghiệm thu chéo 3 vai trò rồi commit cục bộ trên `main` (chưa `git push`, chưa phát hành).

## Đang vướng / chờ quyết định
- **Chưa `git push` lên GitHub và chưa phát hành bản mới:** Đang chờ bạn bấm thử nghiệm thu xong và xác nhận đẩy code (`push`) / gõ `phát hành` khi muốn đóng gói `.exe` mới.
- **Đã chốt (29/12/2026) — Giữ nguyên 2 tab ngoài phạm vi, không phát triển thêm:** `Đơn hàng Sale` (`v1.0.27`–`v1.0.29`) và `Booking APAL` (`v1.0.30`, đã gắn sẵn link Google Form ở `ApalBookingView.tsx`).
- Chờ quyết định dọn hay giữ 4 nhánh remote cũ `origin/claude/project-thread-*`; chưa chạy lại CI phát hành sau khi sửa workflow.
- **Lưu ý:** Phát hành cần đồng bộ version (`npm run version:set` / `release:check`); không mở `.env` thật; `test:parsers` cần `C:\Users\NXNK\Desktop\BẢNG GIÁ`.

## Đã xong gần đây
1. Thu mua & Kho — Bước 5 (29/12/2026, chưa commit): Tạo `SalePurchaseView.tsx` (chỉ xem tiến độ đơn gắn tên mình, ẩn giá/NCC), mở tab `Theo dõi thu mua` cho `staff` trong `roles.ts`/`App.tsx`/`PurchaseWorkspace.tsx`, dọn `PurchaseHome.tsx`, cập nhật test phân quyền; `get_advisors` sạch lỗi RLS, `test:logic` 29/29 & `build` đều **ĐẠT**.
2. Thu mua & Kho — Bước 4 (29/12/2026, chưa commit): Thêm `recordPurchaseReceipt`/`deletePurchaseReceipt`, `PurchaseReceiptModal.tsx`, `WarehouseView.tsx`, `PurchaseWorkspace.tsx` (chuyển góc nhìn Thu mua/Kho cho Admin), mở rộng unit test Kho (24h & bộ lọc chờ về); `test:logic` 29/29 & `build` đều **ĐẠT**.
3. Thu mua & Kho — Bước 3 (29/12/2026, chưa commit): Thêm types, `src/lib/purchase.ts`, `src/lib/purchaseService.ts`, `PurchaseAttachmentPreview.tsx`, `PurchaseOrderForm.tsx`, `PurchaseView.tsx`, nối `App.tsx` cho Thu mua/Admin và thêm unit test; `test:logic` 29/29 & `build` đều **ĐẠT**.
4. Thu mua & Kho — Bước 1–2 (29/12/2026, chưa commit): Áp dụng 2 migration RLS 2 chiều + bảng Thu mua/Kho, cập nhật `admin-users` v5, `roles.ts`, `UsersAdminTab.tsx` (4 vai trò) và tách luồng đăng nhập/offline cache ở `App.tsx`.
