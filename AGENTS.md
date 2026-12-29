# AGENTS.md — Hướng dẫn dùng chung (Antigravity & Claude Code)

## Lệnh nhanh
Người dùng không biết code. Trả lời bằng tiếng Việt dễ hiểu, thuật ngữ thì kèm giải thích ngắn. Lệnh có thể gõ không dấu, viết hoa hay thường.

**`việc`**: đọc code mới nhất của mảng thuộc chat này, liệt kê tối đa 5 việc còn thiếu, đánh số, mỗi việc 1-2 dòng: người dùng app sẽ thấy gì khác, kèm **gợi ý Model + mức suy nghĩ** phù hợp (theo mục 6). Bỏ danh sách cũ. Cuối cùng ghi: Gõ "làm 1" để bắt đầu.

**`làm <số>`**: nêu kế hoạch ngắn bằng lời dễ hiểu (sửa gì, ảnh hưởng gì, cách kiểm tra) và ghi 1 dòng **gợi ý Model + mức suy nghĩ** nên chuyển sang trước khi gõ `ok` (theo mục 6). Chưa sửa code. Cuối cùng ghi: Gõ "ok" để mình làm.

**`ok`** (chỉ tính cho kế hoạch vừa nêu ngay trước đó): sửa code, chạy kiểm tra có sẵn của dự án, rồi báo ĐẠT hoặc CHƯA ĐẠT, chỉ cách bấm thử từng bước và nhắc ngắn nếu có thể hạ model cho việc nhẹ kế tiếp (như `soát`). Cập nhật docs/TIEN_DO.md. Không push, không phát hành bản mới. Muốn phát hành thì người dùng phải gõ riêng "phát hành", và phải nêu số phiên bản, thay đổi chính rồi chờ xác nhận lần nữa.

**`soát`**: tạo MỘT khối ```text để người dùng sao chép nhờ Claude soát lại, tối đa 30 dòng: việc vừa làm, file đã sửa, đoạn code quan trọng, điều còn lo ngại. Phía trên ghi dòng "DÁN VÀO: ...". Nếu là GIA NVL thì Project PRICEBASE, việc mới tên `Soát - <việc>`; dự án khác thì một chat mới trên Claude, ngoài Project. Không đưa mật khẩu, khóa bí mật hay giá nội bộ vào khối này.

Nếu dự án chưa có Git: khi gặp lệnh `ok` lần đầu, nhắc người dùng một câu là chưa có mốc để quay lại và hỏi có bật Git trên máy trước không.

## 1. Dự án & Công nghệ
- **Dự án:** `gia-nvl-khaithua` (KHO GIÁ NGUYÊN LIỆU — Công ty TNHH Khải Thừa Việt Nam), ứng dụng Windows (`.exe`, auto-update qua Supabase Storage `app-releases`).
- **Mục đích & Phạm vi:** Lưu trữ và phát hành bảng giá các mục hiện có (NVL & gia công, tính giá, kho tài liệu giá gốc, cache offline), kèm **Đặt trục in**, **Thu mua & Kho** (tam giác Sale gửi yêu cầu mua – Thu mua đặt hàng với giá gia công/NCC – Kho kiểm & xác nhận nhập hàng; tách giao diện và dữ liệu theo vai trò để mỗi bên chỉ thấy đầu việc của mình) và Quản trị Admin (upload Excel, diff, rollback, user), giúp sale cập nhật giá, tra giá và tính giá mà không phải lọc bảng Excel. **Đơn hàng Sale** và **Booking APAL** không thuộc phạm vi phát triển thêm (đã chốt giữ nguyên 2 tab hiện có — Booking APAL gắn link Google Form).
- **Công nghệ:** Tauri v2 (Rust), React/TypeScript, Vite 6, Tailwind CSS v4, Supabase (Auth/Postgres/Storage/Edge Functions), `xlsx`, `mammoth`, `recharts`.

## 2. Lệnh chạy, test & build (từ `package.json`)
- Chạy giao diện web dev (`http://localhost:1420`): `npm run dev`
- Chạy ứng dụng desktop Tauri: `npm run tauri -- dev`
- Kiểm tra TypeScript & build frontend: `npm run build` (`tsc && vite build`)
- Chạy unit test logic: `npm run test:logic` (`npx tsx scripts/test-logic.ts`)
- Test đọc Excel thật (cần thư mục Excel trên máy): `npm run test:parsers`
- Đóng gói Windows `.exe`/`.msi`: `npx tauri build` (CI phát hành theo tag `v*` trong `.github/workflows/release-windows.yml`)

## 3. Bản đồ thư mục chính
- `src/App.tsx`: Đăng nhập, đồng bộ dữ liệu, cache offline và điều hướng các tab.
- `src/components/`: Màn hình trong phạm vi (`LookupView`, `DocumentVaultView`, `AdminView`, bộ tính carton/shipment, `admin/`, `cylinder/`) và phần ngoài phạm vi hiện còn trong repo (`orders/`, `ApalBookingView.tsx` — không phát triển thêm).
- `src/lib/`: Service Supabase (`dataService`, `cylinderService`), parser/template Excel, `diffEngine`, `cylinder`, `cartonRates`, `bopp`, `offlineCache` (và `saleOrder*` ngoài phạm vi).
- `src/types/index.ts`: Kiểu dữ liệu dùng chung.
- `src-tauri/`: Vỏ ứng dụng Tauri v2 (`tauri.conf.json`, `Cargo.toml`, `src/lib.rs`, `src/main.rs`).
- `supabase/`: SQL migrations (`migrations/`) và Edge Functions (`functions/admin-users/`, `functions/publish-release/`).
- `scripts/`: Test (`test-logic.ts`, `test-parsers.ts`), seed giá và `publish-release.mjs`.
- `templates/`: File Excel mẫu chuẩn nhập liệu và ảnh tài nguyên.

## 4. Quy tắc bắt buộc
- Trả lời bằng **tiếng Việt ngắn gọn, dễ hiểu**; nếu dùng thuật ngữ thì kèm giải thích ngắn.
- **Nêu kế hoạch và chờ duyệt** trước khi sửa code.
- **Chỉ đọc file liên quan**; tuyệt đối không mở file `.env` thật (chỉ đọc `.env.example`).
- Sửa code xong **phải chạy `npm run test:logic` và `npm run build`** (kèm lệnh kiểm tra phù hợp khác nếu cần) và báo **kết quả thật** (ĐẠT / CHƯA ĐẠT).
- **Hỏi trước** khi đổi database/migrations, biến môi trường, `git push` hoặc deploy; riêng **phát hành bản mới** chỉ làm khi người dùng gõ riêng `phát hành`, sau đó nêu số phiên bản, thay đổi chính và chờ xác nhận lần nữa.
- **Không ghi mật khẩu, API key hay đơn giá cố định vào code** (đơn giá carton lưu ở `app_settings` trên Supabase).
- **Không phát triển thêm tính năng ngoài phạm vi** (chỉ làm trong phạm vi lưu trữ/phát hành/tra cứu/tính giá bảng giá, kho tài liệu giá gốc, Đặt trục in và Thu mua & Kho; không mở rộng Đơn hàng Sale hay Booking APAL).
- Nếu gặp **lỗi lặp lại**, thêm test vào `scripts/test-logic.ts` để chặn tái diễn.

## 5. Quy trình phiên làm việc
- **Mỗi cuộc trò chuyện chỉ làm một việc** rõ phạm vi.
- **Danh sách chat của dự án (chỉ dùng đúng tên này, không tự đặt tên chat mới):**
  - `0. Tổng quan`
  - `1. Bảng giá & tra cứu` (gồm tính giá và kho tài liệu giá gốc)
  - `2. Nhập Excel & phát hành giá`
  - `3. Đặt trục in`
  - `4. Sửa lỗi & ra bản mới`
  - `5. Thu mua & Kho` (tam giác Sale – Thu mua – Kho; tách giao diện & phân quyền dữ liệu theo từng phòng ban)
- **Không để hai agent (Antigravity / Claude Code) sửa repo cùng lúc.**
- **Đầu buổi:** đọc `docs/TIEN_DO.md` để nắm tình trạng hiện tại. Các file kế hoạch hoặc bàn giao cũ trong `docs/` (nếu có) chỉ để tham khảo; tình trạng hiện tại xem ở `docs/TIEN_DO.md`.
- **Cuối buổi:** chat nào làm xong việc thì chat đó tự cập nhật `docs/TIEN_DO.md` theo kết quả test thật (**tối đa 40 dòng**).

## 6. Chọn Model & mức suy nghĩ trên Antigravity (tối ưu quota)
*Giải thích nhanh: **Quota** là hạn mức sử dụng AI trong gói; **mức suy nghĩ (thinking effort: Low / Medium / High / Extra)** càng cao thì AI nghĩ càng kỹ nhưng tốn quota hơn; **Orchestrator** là chế độ tự ghép 2 model (model mạnh lập kế hoạch, model nhanh tự sửa file & chạy test).*

| Loại việc | Model & mức suy nghĩ nên chọn | Khi nào dùng |
|---|---|---|
| Hỏi tiến độ (`0. Tổng quan`), cập nhật `TIEN_DO.md`/`AGENTS.md`, lệnh `soát`, hỏi đáp nhanh | **Gemini Helium (`Low` / `Medium`)** | Việc nhẹ, không cần suy luận sâu — tiết kiệm quota nhất |
| Lệnh `việc`, sửa nhỏ 1–2 file, chỉnh câu chữ/màu UI, chạy test & lưu commit Git | **Gemini Helium (`Medium` / `High`)** | Nhanh, gọn, đủ chuẩn cho tác vụ rõ ràng |
| Code tính năng vừa, sửa nhiều file, tối ưu UI/UX cả màn hình, chạy `ok` | **Orchestrator** *(Neon + Helium)* | **Khuyên dùng mặc định khi code:** giữ chất lượng cao mà ít tốn quota hơn chạy model lớn suốt phiên |
| Thiết kế kiến trúc/DB/RLS (vd: khởi tạo `5. Thu mua & Kho`), sửa công thức giá/parser Excel khó | **Gemini Neon (`High`)** *(hoặc **Carbon `High`**)* | Việc quan trọng dễ sai dây chuyền — suy nghĩ kỹ từ đầu để khỏi sửa đi sửa lại |
| Lỗi cực khó (sửa 2 lần vẫn chưa hết, lỗi đồng bộ/dữ liệu phức tạp) | **Gemini Neon (`Extra`)** | Chỉ bật khi thật sự bí; xong bước khó nhớ hạ về **Orchestrator** hoặc **Helium** ngay |

- **Quy tắc tự nhắc đổi model:** Ở mọi chat, mỗi khi liệt kê task (`việc`), đề xuất việc tiếp theo (kể cả ở `0. Tổng quan`), lập kế hoạch (`làm <số>`) hoặc hoàn tất bước nặng (`ok`), agent **luôn ghi kèm 1 dòng ngắn "Gợi ý model: ..."** theo bảng trên để người dùng chủ động nâng/hạ model cho tiết kiệm quota.
- **Mẹo tiết kiệm quota:** (1) Có thể đổi model ngay trong cùng chat (ví dụ: chốt thiết kế bằng `Neon High`, xong chuyển sang `Orchestrator` để gõ `ok`); (2) Chat quá dài sẽ tốn nhiều quota mỗi lượt, nên dùng `/compact` hoặc mở chat mới sau khi đã lưu kết quả vào `docs/TIEN_DO.md`; (3) Nếu dùng gói Free/Plus chưa có `Neon`/`Orchestrator`, dùng **Gemini Helium** và chỉ tăng mức suy nghĩ (`Low → Medium → High → Extra`) theo độ khó của việc.
