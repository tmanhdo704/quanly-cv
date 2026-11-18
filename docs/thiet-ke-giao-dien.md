# Hệ thống thiết kế giao diện

Áp dụng bộ quy tắc [ui-ux-pro-max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill), hồ sơ sản phẩm **Government/Public Service**:

- **Phong cách:** Accessible & Ethical + Minimalism & Swiss Style.
- **Bố cục:** kiểu Executive Dashboard.
- **Màu:** navy tương phản cao kèm một màu xanh nhấn.
- **Cần tránh:** trang trí cầu kỳ, tương phản thấp, chuyển động thừa, dải màu tím/hồng kiểu "AI".

Toàn bộ biến thiết kế nằm ở đầu `frontend/src/styles.css`. Khi thêm trang mới, dùng lại các biến và lớp sẵn có, không đặt màu riêng cho từng trang.

## Màu

| Biến | Giá trị | Dùng cho |
|---|---|---|
| `--primary` | `#0F172A` | Nút chính, menu trái |
| `--accent` | `#0369A1` | Liên kết, mục đang chọn, viền focus |
| `--bg` / `--surface` / `--surface-2` | `#F8FAFC` / `#FFFFFF` / `#F1F5F9` | Nền trang / thẻ / vùng phụ |
| `--ink` / `--muted` | `#0F172A` / `#475569` | Chữ chính / chữ phụ. Chữ phụ trên nền trắng vẫn đạt tỷ lệ tương phản ≥ 7:1 |
| `--line` / `--line-strong` | `#E2E8F0` / `#CBD5E1` | Viền, đường kẻ |
| `--ok` / `--warn` / `--danger` / `--info` | xanh lá / vàng đất / đỏ / xanh dương | Trạng thái, luôn kèm chữ |

## Chữ

- **Be Vietnam Pro** cho cả tiêu đề và nội dung. Đây là bộ "Vietnamese Friendly" trong dữ liệu của ui-ux-pro-max; font tự host trong `public/fonts`.
- Cỡ chữ nội dung 16px, bảng 15px, nhãn phụ tối thiểu 12–13px. Tiêu đề trang 24px.
- Các con số dùng `tabular-nums` để thẳng cột.

## Hình khối, khoảng cách

- Lưới 4/8px (`--sp-1` … `--sp-6`).
- Bo góc 8px cho thẻ, 6px cho nút và ô nhập.
- **Phẳng:** chỉ dùng viền mảnh, không đổ bóng (trừ hộp thoại), không dải màu.

## Thành phần

- **Khung:**
  - Menu trái màu navy, chia nhóm: Công việc / Theo dõi, đánh giá / Hệ thống.
  - Thanh trên màu trắng: tên đơn vị, trạng thái "Đã đồng bộ", nút "Nhập văn bản", chuông thông báo.
  - Trên màn hình ≤ 1024px, menu trái thu thành ngăn kéo mở bằng nút menu.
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
