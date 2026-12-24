# Hệ thống thiết kế giao diện

Áp dụng bộ quy tắc [ui-ux-pro-max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill), hồ sơ sản phẩm **Government/Public Service**:

- **Phong cách:** Accessible & Ethical + Minimalism (từ 24/12/2026: tông xanh dương sáng, thẻ trắng bo góc lớn, nút tròn hai đầu, ít viền).
- **Bố cục:** kiểu Executive Dashboard.
- **Màu:** xanh dương tươi trên nền xanh dương rất nhạt, xanh da trời nhạt cho nhãn.
- **Cần tránh:** trang trí cầu kỳ, tương phản thấp, chuyển động thừa, dải màu tím/hồng kiểu "AI".

Toàn bộ biến thiết kế nằm ở đầu `frontend/src/styles.css`. Khi thêm trang mới, dùng lại các biến và lớp sẵn có, không đặt màu riêng cho từng trang.

## Màu

| Biến | Giá trị | Dùng cho |
|---|---|---|
| `--primary` | `#1A62DC` | Nút chính, mục đang mở ở menu trái |
| `--accent` / `--accent-soft` | `#1450B8` / `#CBDFFC` | Liên kết, viền focus / nền nhãn, biểu tượng |
| `--side-bg` | `#D3E4FC` | Khung: menu trái và thanh trên |
| `--bg` / `--surface` / `--surface-2` | `#F2F7FE` / `#FFFFFF` / `#E8F0FC` | Nền trang / thẻ / vùng phụ |
| `--seg-track` | `#D3E2F8` | Nền nhóm nút chọn (segmented) |
| `--ink` / `--muted` | `#0B1220` / `#3C4A60` | Chữ chính / chữ phụ. Chữ phụ trên nền trắng vẫn đạt tỷ lệ tương phản ≥ 7:1 |
| `--line` / `--line-strong` | `#CFDEF3` / `#6B87AD` | Viền, đường kẻ |
| `--ok` / `--warn` / `--danger` / `--info` | xanh lá / vàng đất / đỏ / xanh dương | Trạng thái, luôn kèm chữ |

### Chế độ tối

- Chọn ở Trang cá nhân → Giao diện (Sáng / Tối / Theo máy), nhớ theo trình duyệt, mặc định Sáng. `public/theme.js` đặt `data-theme="dark"` lên `<html>` trước khi vẽ trang.
- Cùng một thiết kế với bản sáng: giữ nguyên hình khối, bo góc; chỉ đổi màu. Chỉ dùng đen, xám, trắng: khung `#252525`, nền nội dung `#323232`, thẻ `#3E3E3E`, vùng phụ `#4B4B4B`, chữ `#F5F5F5` (không dùng đen tuyền); logo giữ màu xanh dương gốc.
- Nút chính, mục menu đang mở: nền `#F5F5F5` chữ `#141414`; liên kết trắng gạch chân. Màu chỉ còn ở trạng thái, mức độ N1–N5 và cảnh báo.
- Màu nằm ở khối "Chế độ tối" cuối `styles.css`. Thêm màu mới thì dùng biến; viết màu thẳng phải kèm bản tối.

## Chữ

- **Be Vietnam Pro** cho cả tiêu đề và nội dung. Đây là bộ "Vietnamese Friendly" trong dữ liệu của ui-ux-pro-max; font tự host trong `public/fonts`.
- Cỡ chữ nội dung 16px, bảng 15px, nhãn phụ tối thiểu 12–13px. Tiêu đề trang 28px, chữ sít.
- Các con số dùng `tabular-nums` để thẳng cột.

## Hình khối, khoảng cách

- Lưới 4/8px (`--sp-1` … `--sp-6`).
- Bo góc 20px cho thẻ, 12px cho ô nhập; nút, thẻ chọn, mục menu tròn hai đầu.
- Thẻ trắng trên nền xanh dương nhạt; ô nhập vẫn có viền. Thẻ có viền mảnh và bóng rất nhẹ (`--card-shadow`) để tách khỏi nền; ngoài ra không đổ bóng (trừ hộp thoại và ô đang chọn của nhóm nút chọn), không dải màu.

## Thành phần

- **Khung:**
  - Menu trái và thanh trên là một khối liền màu `--side-bg`, không kẻ đường; góc giáp nội dung bo cong 24px.
  - **Thanh trên** (mọi cỡ màn hình):
    - bên trái: nút "Quay lại" (chỉ khi đang xem bên trong một mục), tên đơn vị (quản trị hệ thống: ô chọn đơn vị);
    - bên phải: tên + nhóm quyền (bấm mở Trang cá nhân), chuông thông báo, đăng xuất; điện thoại ≤ 720px tên thu thành biểu tượng hình người.
    - riêng lãnh đạo: Thống kê, Quản lý cá nhân nằm ngay trên thanh này (`.topbar-nav`), trước tên người dùng.
    - `--head-h` là chiều cao thanh trên, dùng cho các khung dính khi cuộn.
  - **Menu trái**, theo thứ tự:
    - nút ba gạch (thu gọn thành cột biểu tượng, trình duyệt nhớ lựa chọn) và logo kèm chữ (về trang chủ);
    - các nhóm Công việc / Theo dõi, đánh giá (quản trị; lãnh đạo chỉ thấy trên điện thoại) / Quản trị hệ thống / Tài khoản; nhóm Trợ giúp (Hướng dẫn, Liên hệ) nằm sát đáy.
    - Mục đang mở: viên thuốc xanh dương, chữ trắng.
    - Rộng 216px (`--sidebar-w`), vừa đủ mục dài nhất.
  - **Trang cá nhân** kiểu Cài đặt: Giao diện, Đánh giá, Danh mục, Đổi mật khẩu, Nhận tin Zalo, Tiện ích DNIS.
  - Không hiện đồng hồ, ngày giờ. Ghi chú "bản thử nghiệm" nằm trong Hướng dẫn sử dụng (mục 1), không hiện trên khung.
  - Lề nội dung hẹp (`--page-pad-x`: 24px máy tính, 16px màn hình vừa, 12px điện thoại); khung nội dung rộng tối đa 1680px.
  - Màn hình ≤ 1024px: menu trái thu thành ngăn kéo (nút ba gạch trên thanh trên); thanh trên có thêm logo kèm chữ.
  - Điện thoại (≤ 720px): thanh điều hướng dưới đáy (Công việc, Cá nhân hoặc Thống kê, Thông báo, Thêm = mở menu đầy đủ).
  - Không có mục "Trang chủ" riêng: bấm logo để về trang chủ.
- **Trang chủ:** một thẻ tóm tắt (vòng điểm quý + một câu "còn bao nhiêu việc", các con số bấm được để mở thẻ bên dưới) thay cho hàng ô số liệu; không lặp nút đã có ở thanh trên.
- **Bảng đánh giá** (`KpiTable`): không kéo ngang; cột đầu được xuống dòng, màn hình ≤ 900px thì mỗi dòng thành một khối, số ghi kèm tên cột.
- **Tab:** kiểu segmented — nền `--seg-track`, mục đang chọn là ô trắng.
- **Chi tiết công việc:** thông tin chính trong một khung nền `--surface-2` (điện thoại: 2 cột); màn hình ≥ 1280px thì "Quá trình xử lý" thành cột bên phải, dính theo khi cuộn. Ô phê duyệt không lồng khung viền.
- **Danh sách công việc:** mỗi việc một dòng: chấm trạng thái, tên việc, một dòng phụ (người thực hiện · hạn · khẩn/văn bản), nhãn trạng thái bên phải (điện thoại: xuống dưới). Các khung hẹp ở trang chủ dùng cùng kiểu dòng, trạng thái ghi bằng chữ trong dòng phụ.
- **Biểu tượng:**
  - Chỉ dùng một bộ: Lucide, nét 1.75px, khai báo trong `src/components/icons.jsx`.
  - Không dùng emoji hay ký tự (✓ → 📎) để thay biểu tượng.
  - Biểu tượng đi kèm chữ thì gắn `aria-hidden`.
- **Nhãn trạng thái:** chấm màu kèm chữ, để không phụ thuộc vào màu.
- **Bảng:** có cột STT. Trên điện thoại, mỗi dòng chuyển thành thẻ, các ô ngắn xếp 2 cột.

## Hỗ trợ người dùng (bắt buộc với cơ quan nhà nước)

- Viền focus 3px màu `--accent` cho mọi phần tử bấm được.
- Có liên kết "Bỏ qua menu, tới nội dung chính" khi bấm phím Tab đầu tiên.
- Vùng bấm tối thiểu 44×44px trên điện thoại.
- Tôn trọng chế độ giảm chuyển động (`prefers-reduced-motion`).
- Nhãn ô nhập luôn hiển thị (không chỉ dùng chữ gợi ý trong ô); lỗi báo ngay tại form.
