# Hệ thống thiết kế giao diện

Áp dụng bộ quy tắc [ui-ux-pro-max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill), hồ sơ sản phẩm **Government/Public Service**:

- **Phong cách:** Accessible & Ethical + Minimalism (từ 26/11/2026: nền xám nhạt, thẻ trắng bo góc lớn, ít viền).
- **Bố cục:** kiểu Executive Dashboard.
- **Màu:** navy tương phản cao kèm một màu xanh nhấn.
- **Cần tránh:** trang trí cầu kỳ, tương phản thấp, chuyển động thừa, dải màu tím/hồng kiểu "AI".

Toàn bộ biến thiết kế nằm ở đầu `frontend/src/styles.css`. Khi thêm trang mới, dùng lại các biến và lớp sẵn có, không đặt màu riêng cho từng trang.

## Màu

| Biến | Giá trị | Dùng cho |
|---|---|---|
| `--primary` | `#0F172A` | Nút chính |
| `--accent` | `#0369A1` | Liên kết, mục đang chọn, viền focus |
| `--bg` / `--surface` / `--surface-2` | `#F2F4F7` / `#FFFFFF` / `#F1F3F6` | Nền trang / thẻ / vùng phụ |
| `--seg-track` | `#E6E9EE` | Nền nhóm nút chọn (segmented) |
| `--ink` / `--muted` | `#0F172A` / `#475569` | Chữ chính / chữ phụ. Chữ phụ trên nền trắng vẫn đạt tỷ lệ tương phản ≥ 7:1 |
| `--line` / `--line-strong` | `#E2E8F0` / `#CBD5E1` | Viền, đường kẻ |
| `--ok` / `--warn` / `--danger` / `--info` | xanh lá / vàng đất / đỏ / xanh dương | Trạng thái, luôn kèm chữ |

## Chữ

- **Be Vietnam Pro** cho cả tiêu đề và nội dung. Đây là bộ "Vietnamese Friendly" trong dữ liệu của ui-ux-pro-max; font tự host trong `public/fonts`.
- Cỡ chữ nội dung 16px, bảng 15px, nhãn phụ tối thiểu 12–13px. Tiêu đề trang 24px.
- Các con số dùng `tabular-nums` để thẳng cột.

## Hình khối, khoảng cách

- Lưới 4/8px (`--sp-1` … `--sp-6`).
- Bo góc 14px cho thẻ, 8px cho nút và ô nhập.
- Thẻ trắng không viền trên nền xám nhạt; ô nhập vẫn có viền. Không đổ bóng (trừ hộp thoại và ô đang chọn của nhóm nút chọn), không dải màu.

## Thành phần

- **Khung:**
  - **Thanh trên** (mọi cỡ màn hình) nền trắng:
    - bên trái: tên đơn vị (quản trị hệ thống: ô chọn đơn vị);
    - bên phải: chuông thông báo (có số chưa đọc), tên + nhóm quyền, không có ảnh đại diện; điện thoại ≤ 720px chỉ còn biểu tượng hình người (bấm mở trang Cá nhân `/ca-nhan`, đổi mật khẩu), nút đăng xuất.
    - `--head-h` là chiều cao thanh trên, dùng cho các khung dính khi cuộn.
  - **Menu trái** nền trắng, theo thứ tự:
    - logo (nút về trang chủ);
    - nút "Ghi nhận việc" (chỉ chuyên viên; lãnh đạo nhập văn bản từ trang Văn bản đến);
    - các nhóm Công việc / Theo dõi, đánh giá / Hệ thống / Trợ giúp.
    - Mục đang mở: nền xanh nhạt, chữ `--accent`.
    - Nút tròn nhỏ ở mép phải menu thu gọn menu thành cột biểu tượng (rê chuột hiện tên mục). Trình duyệt nhớ lựa chọn.
  - Không hiện đồng hồ, ngày giờ. Ghi chú "bản thử nghiệm" nằm trong Hướng dẫn sử dụng (mục 1), không hiện trên khung.
  - Lề nội dung hẹp (`--page-pad-x`: 24px máy tính, 16px màn hình vừa, 12px điện thoại); khung nội dung rộng tối đa 1680px.
  - Màn hình ≤ 1024px: menu trái thu thành ngăn kéo (nút ba gạch trên thanh trên); thanh trên có thêm logo và nút "Ghi nhận việc" (nếu có).
  - Điện thoại (≤ 720px): thanh điều hướng dưới đáy (Công việc, Đánh giá, Thông báo, Thêm = mở menu đầy đủ).
  - Không có mục "Trang chủ" riêng: bấm logo để về trang chủ.
    Khu logo trông như một nút: khung bo góc kèm biểu tượng ngôi nhà luôn hiện; rê chuột thì đổi nền, bấm thì lún nhẹ; đang ở trang chủ thì nền xanh nhạt, chữ `--accent`.
- **Trang chủ:** một thẻ tóm tắt (vòng điểm quý + một câu "còn bao nhiêu việc", các con số bấm được để mở thẻ bên dưới) thay cho hàng ô số liệu; không lặp nút đã có ở thanh trên.
- **Tab:** kiểu segmented — nền `--seg-track`, mục đang chọn là ô trắng.
- **Chi tiết công việc:** thông tin chính trong một khung xám nhạt (điện thoại: 2 cột); màn hình ≥ 1280px thì "Quá trình xử lý" thành cột bên phải, dính theo khi cuộn. Ô phê duyệt không lồng khung viền.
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
