# Ứng dụng Tra cứu Bảng giá NVL & Gia công — Công ty TNHH Khải Thừa Việt Nam

Ứng dụng Windows (`.exe`) xây dựng bằng **Tauri v2 + React/TypeScript + Supabase**, hỗ trợ tra cứu tức thì (tiếng Việt không dấu & tiếng Trung), lưu cache offline, theo dõi lịch sử & biểu đồ biến động giá, xem trực tiếp kho tài liệu gốc (PDF ký duyệt / Word / Ảnh / Excel) và tự động cập nhật phần mềm (**Auto-Update**).

---

## 1. Tính năng chính

- **Tra cứu số liệu thông minh (Lớp 1)**:
  - **Giá Manh PP** (`GIÁ MANH XK` 14 loại manh + `Manh Trắng TB`): Lọc nhanh theo **Loại manh → Định lượng (`g/m²`) → Khổ rộng (`cm`)**, hiển thị `%` tăng/giảm so với kỳ trước.
  - **Đơn giá Gia công** (`May túi NM`, `May ngoài`, `Cắt manh`, `Cắt quai`): Hiển thị đầy đủ **Đơn giá CN + ĐG Tổ trưởng + Giá bán** cùng bảng ghi chú phụ phí (`+5%`, `+10%`, `+20%`, trợ cấp ca...).
  - **NVL phụ trợ** (`Quai túi`, `VKD & Bóng PE/LDPE`, `Màng BOPP`): Có sẵn nút tải Excel mẫu chuẩn và bảng nhập/chỉnh sửa trực tiếp trong tab Admin.
  - **Biểu đồ lịch sử giá**: Bấm vào bất kỳ dòng NVL nào để xem biểu đồ & bảng biến động giá qua các đợt cập nhật.
- **Kho Tài liệu gốc (Lớp 2)**:
  - Xem trực tiếp bản scan **PDF có chữ ký duyệt**, **Ảnh** (`Gía in flexo.jpg`), **Word** (`ĐƠN GIÁ GIA CÔNG BAO TH.docx`), và **Excel quy định** ngay trong app (tự động ẩn các sheet nội bộ).
- **Đặt trục in** (chỉ những người được chỉ định mới thấy):
  - Người gửi nhập thông tin túi, mã màu và file thiết kế (PDF hoặc ảnh JPG, PNG); người phụ trách mua trục nhận đơn và cập nhật trạng thái (`Mới gửi → Đã nhận → Đã đặt trục → Trục đã về`).
  - Người quản lý và người phụ trách xem mọi đơn. Nhân viên được gửi đơn chỉ xem đơn của mình.
  - Quyền xem nằm ở bảng `cylinder_access` và `cylinder_senders` trên Supabase, không theo vai trò Admin. Người quản lý chọn người ngay trong tab **Đặt trục in**; đổi người quản lý thì sửa dòng `owner` trong Supabase.
  - Admin khác không đổi được mật khẩu của người quản lý và người phụ trách (chặn trong Edge Function `admin-users`).
  - Đơn và file không lưu vào cache offline.
- **Bảo mật & Offline thông minh**:
  - Phân quyền **Admin** & **Nhân viên** (tắt tự đăng ký). Khi Admin khóa tài khoản, hệ thống lập tức chặn phiên đăng nhập và xóa cache cục bộ ở lần mở app có mạng tiếp theo.
  - Hỗ trợ xem offline tối đa 30 ngày gần nhất bằng bộ nhớ cache trên máy.
- **Quản trị Admin (ẩn với nhân viên)**:
  - Upload thẳng file Excel gốc (tự động loại bỏ toàn bộ sheet ẩn chứa giá vốn nội bộ).
  - Màn hình **Preview Diff** báo số mã mới / tăng / giảm / bị gỡ và phát hiện lỗi công thức (`#VALUE!`) trước khi bấm **Phát hành**.
  - **Rollback** 1 chạm về phiên bản cũ nếu lỡ upload nhầm.
  - Quản lý tài khoản nhân viên (tạo mới, đổi mật khẩu, khóa/mở khóa ngay trong app).

---

## 2. Tạo tài khoản Admin đầu tiên (chỉ làm 1 lần)

1. Mở [Supabase Dashboard — Project `gia-nvl-khaithua`](https://supabase.com/dashboard/project/sqqqgzpzubfiuuzhntzc/auth/users).
2. Vào **Authentication → Users → Add user → Create new user** (tích chọn **Auto Confirm User**).
3. Chạy câu SQL sau trong **SQL Editor** để nâng tài khoản đó lên quyền Admin:
   ```sql
   UPDATE public.profiles
   SET role = 'admin', full_name = 'Quản trị viên', department = 'Ban Quản trị'
   WHERE email = 'EMAIL_CUA_BAN@khaithua.vn';
   ```
4. Tắt tự đăng ký công khai tại **Authentication → Sign In / Providers → Email → Disable "Allow new users to sign up"**.
5. Từ lần sau trở đi, bạn tạo và quản lý mọi tài khoản nhân viên ngay trong tab **Quản trị (Admin)** của app.

---

## 3. Chạy thử giao diện trên máy (Development)

```powershell
npm run dev
```
Sau đó mở `http://localhost:1420` để kiểm tra giao diện web, hoặc kiểm thử bộ đọc Excel trên các file thật:
```powershell
npm run test:parsers
```

---

## 4. Đóng gói file cài Windows (`.exe`) & Bật Auto-Update

### Cách A: Tự động build bằng GitHub Actions (Khuyên dùng — không cần cài Rust trên máy)

1. Tạo cặp khóa ký Auto-Update của Tauri (chạy 1 lần):
   ```powershell
   npx tauri signer generate -w ~/.tauri/gia-nvl.key
   ```
   - Chép **Public Key** dán vào trường `plugins.updater.pubkey` trong `src-tauri/tauri.conf.json`.
2. Push mã nguồn lên GitHub repo (ví dụ `datolearn/gia-nvl-khaithua`).
3. Trong GitHub Repo → **Settings → Secrets and variables → Actions**, thêm 4 Secrets:
   - `VITE_SUPABASE_URL` (`https://sqqqgzpzubfiuuzhntzc.supabase.co`)
   - `VITE_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`)
   - `TAURI_SIGNING_PRIVATE_KEY` (nội dung file `~/.tauri/gia-nvl.key`)
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (mật khẩu khóa nếu đặt, hoặc để trống)
4. Đẩy tag phát hành:
   ```powershell
   git tag v1.0.0
   git push origin v1.0.0
   ```
5. Gửi nhân viên link cài đặt cố định (luôn là bản mới nhất), chỉ cần cài 1 lần: `https://sqqqgzpzubfiuuzhntzc.supabase.co/storage/v1/object/public/app-releases/KHO-GIA-NGUYEN-LIEU-setup.exe`. Các phiên bản sau (`v1.0.1`, `v1.1.0`...), app trên máy nhân viên sẽ tự hiện thông báo **Cập nhật ngay**!

**Nơi app tải bản cập nhật:** bucket công khai `app-releases` trên Supabase, không phải GitHub, nên repo có thể để riêng tư. Workflow tự đưa file lên qua Edge Function `publish-release` (xác thực bằng token OIDC của GitHub, không cần thêm Secret). Các bản v1.0.20 trở về trước vẫn đọc GitHub Releases: chỉ chuyển repo sang riêng tư khi các máy đã lên bản mới hơn.

**Không ghi đơn giá vào code.** Đơn giá công đóng thùng và giá thùng carton nằm trong bảng `app_settings` (khóa `carton_rates`) trên Supabase.

### Cách B: Build trực tiếp trên máy Windows
1. Cài [Rust (rustup)](https://rustup.rs/) và [Visual Studio C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/).
2. Chạy lệnh:
   ```powershell
   npx tauri build
   ```
   File cài đặt `.exe` sẽ xuất hiện tại `src-tauri\target\release\bundle\nsis\`.
