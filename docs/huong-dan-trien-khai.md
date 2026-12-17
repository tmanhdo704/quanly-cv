# Hướng dẫn đưa app lên mạng (miễn phí)

Sau khi làm xong, mọi người mở app bằng một địa chỉ web (ví dụ `https://quanly-cv.vercel.app`) trên máy tính hoặc điện thoại, không cần bật máy của bạn.

| Phần | Dịch vụ (gói miễn phí) | Việc |
|---|---|---|
| Dữ liệu + file đính kèm | MongoDB Atlas | Đã có sẵn |
| Mã nguồn | GitHub (repo riêng tư `quanly-cv`) | Đã có sẵn; Vercel lấy code ở đây |
| Giao diện + máy chủ (API) + nhắc việc theo lịch | Vercel | Một project duy nhất |

Không cần Render hay dịch vụ nào khác. Tổng thời gian: khoảng 15–20 phút. Làm theo đúng thứ tự.

---

## Bước 1. MongoDB Atlas: cho phép Vercel kết nối

Vercel không có địa chỉ IP cố định, nên Atlas phải cho phép mọi IP.

1. Vào https://cloud.mongodb.com → project **ManagerKPI** → menu trái **Network Access → IP Access List**.
2. Nếu đã có dòng `0.0.0.0/0` trạng thái **Active** thì bỏ qua bước này.
3. Bấm **+ ADD IP ADDRESS**.
4. Ô **Access List Entry** nhập: `0.0.0.0/0`. Ô **Comment** nhập: `Vercel`.
5. Để **tắt** công tắc "This entry is temporary". Bấm **Confirm**, đợi trạng thái chuyển sang **Active** (khoảng 1 phút).

Bảo vệ dữ liệu lúc này dựa vào mật khẩu database user, nên **không đưa mật khẩu đó cho ai** và không đưa file `.env`, thư mục `.secrets/` lên mạng.

---

## Bước 2. Vercel: tạo project

1. Vào https://vercel.com → đăng nhập bằng **GitHub** (tài khoản có repo `quanly-cv`). Lần đầu Vercel hỏi quyền đọc repo: cho phép repo `quanly-cv`.
2. **Add New… → Project** → tìm repo `quanly-cv` → **Import**.
3. **Project Name**: đặt tên dễ nhớ, ví dụ `vhxh-quanlycv`. Địa chỉ web sẽ là `https://<tên>.vercel.app`.
4. **Root Directory: để nguyên** (`./`). **Framework Preset: Other**. Không sửa Build/Output/Install (đã ghi sẵn trong file `vercel.json`).
5. Mở mục **Environment Variables**:
   - Mở file `quanly-cv/.secrets/vercel.env` trên máy (bằng TextEdit), **chọn tất cả → sao chép**.
   - Bấm vào ô **Key** đầu tiên rồi **dán**: Vercel tự tách thành từng biến (khoảng 11 dòng: `MONGODB_URI`, `JWT_SECRET`, `CRON_SECRET`…).
   - Kiểm tra **không có** biến `NODE_ENV` (nếu có thì xoá).
6. Bấm **Deploy**, đợi 2–3 phút đến khi thấy màn hình chúc mừng.
7. Bấm **Continue to Dashboard** → ghi lại địa chỉ ở mục **Domains**, dạng `https://vhxh-quanlycv.vercel.app`. **Đây là địa chỉ gửi cho mọi người.**

---

## Bước 3. Kiểm tra

1. Mở `https://<địa chỉ>/api/health` → thấy `{"ok":true,…}` là máy chủ chạy được.
2. Mở `https://<địa chỉ>` → đăng nhập `truongphong` / `123` → thấy Trang chủ có lịch và số liệu là xong.
3. Nhắc việc tự động: vào Vercel → project → **Settings → Cron Jobs**, thấy 2 lịch `/api/cron/daily` và `/api/cron/monthly-close`. Bấm **Run** ở dòng `daily` để chạy thử; xem kết quả ở **Logs**.

Từ đó: khoảng 7h sáng mỗi ngày tự nhắc việc sắp đến hạn và báo việc quá hạn; ngày 1 hằng tháng tự chốt KPI tháng trước (gói miễn phí có thể chạy lệch trong vòng một giờ).

Mỗi lần đẩy code mới lên nhánh `main` của GitHub, Vercel tự build và cập nhật web sau 2–3 phút.

---

## Sau khi triển khai

- **Lần mở đầu tiên sau một lúc không ai dùng** chậm thêm khoảng 1–2 giây (máy chủ kết nối lại cơ sở dữ liệu). Không còn cảnh chờ cả phút như máy chủ miễn phí kiểu cũ.
- **File đính kèm**: mỗi file tối đa **10MB**, tối đa 10 file mỗi lần nộp (file lớn được tự chia mảnh để vượt giới hạn 4,5MB của Vercel). File lớn hơn thì nén (PDF nén, ảnh giảm cỡ).
- **Tạo tài khoản cho mọi người**: đăng nhập `admin` → **Quản lý tài khoản** → **+ Thêm tài khoản**.
- **Trước khi dùng chính thức** (dữ liệu thật):
  1. Vercel → project → **Settings → Environment Variables**, đổi: `DEFAULT_PASSWORD` → để trống (hệ thống tự sinh mật khẩu ngẫu nhiên), `PASSWORD_MIN_LENGTH` → `8`, `FORCE_PASSWORD_CHANGE` → `true`. Sau đó vào **Deployments** → bản mới nhất → **Redeploy** để áp dụng.
  2. **Xoá dữ liệu mô phỏng** (khoảng 1.400 việc giả lập): trên máy, mở Terminal trong thư mục `quanly-cv/backend` và chạy `npm run simulate -- --remove`.
- **Dung lượng**: gói Atlas miễn phí có 512MB cho cả dữ liệu lẫn file đính kèm. Xem mức dùng ở Atlas → Clusters.

## Khi gặp lỗi

| Hiện tượng | Cách xử lý |
|---|---|
| Mở web báo "Máy chủ chưa kết nối được cơ sở dữ liệu" | Kiểm tra Bước 1 đã có `0.0.0.0/0` Active; kiểm tra biến `MONGODB_URI` trên Vercel chép đủ, không thừa dấu cách. Sửa xong vào **Deployments → Redeploy** |
| Build báo lỗi `vite: not found` | Trên Vercel có biến `NODE_ENV`: xoá đi rồi Redeploy |
| Đăng nhập xong bị thoát ra ngay | Kiểm tra có biến `JWT_SECRET`; mở bằng địa chỉ `https://…` |
| Nộp file báo "File đính kèm quá lớn" | Có file quá 10MB; nén hoặc chia nhỏ |
| Cron Jobs chạy báo lỗi 401 | Biến `CRON_SECRET` trên Vercel bị trống hoặc sai; đặt lại rồi Redeploy |
