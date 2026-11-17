# Hướng dẫn đưa app lên mạng (miễn phí)

Sau khi làm xong, mọi người mở app bằng một địa chỉ web (ví dụ `https://quanly-cv.vercel.app`) trên máy tính hoặc điện thoại, không cần bật máy của bạn.

| Phần | Dịch vụ (gói miễn phí) | Việc |
|---|---|---|
| Dữ liệu + file đính kèm | MongoDB Atlas | Đã có sẵn |
| Mã nguồn | GitHub | Nơi Render và Vercel lấy code |
| Máy chủ (API) | Render | Chạy thư mục `backend` |
| Giao diện | Vercel | Chạy thư mục `frontend` |
| Nhắc việc mỗi sáng, chốt KPI | GitHub Actions | Tự chạy theo lịch |

Tổng thời gian: khoảng 30–45 phút. Làm theo đúng thứ tự.

---

## Bước 1. MongoDB Atlas: cho phép máy chủ Render kết nối

Render gói miễn phí không có địa chỉ IP cố định, nên Atlas phải cho phép mọi IP.

1. Vào https://cloud.mongodb.com → project **ManagerKPI** → menu trái **Network Access → IP Access List**.
2. Bấm **+ ADD IP ADDRESS**.
3. Ô **Access List Entry** nhập: `0.0.0.0/0`
4. Ô **Comment** nhập: `Render` (ghi chú để nhớ).
5. Để **tắt** công tắc "This entry is temporary".
6. Bấm **Confirm**. Đợi trạng thái chuyển sang **Active** (khoảng 1 phút).

Sau bước này, đổi mạng Wi-Fi ở nhà cũng không bị chặn nữa. Bảo vệ dữ liệu lúc này dựa vào mật khẩu database user, nên **không đưa mật khẩu đó cho ai** và không đưa file `.env`, `.secrets/` lên mạng.

---

## Bước 2. Đưa mã nguồn lên GitHub (để riêng tư)

Cách dễ nhất cho người không quen dòng lệnh là dùng **GitHub Desktop**.

1. Tạo tài khoản tại https://github.com (nếu chưa có).
2. Tải và cài **GitHub Desktop**: https://desktop.github.com, rồi đăng nhập bằng tài khoản GitHub.
3. Trong GitHub Desktop: **File → Add Local Repository…** → chọn thư mục `KPI-vh-xh/quanly-cv` → **Add Repository**.
4. Ở cột trái sẽ thấy danh sách file thay đổi. Ô **Summary** (góc dưới trái) gõ: `Cập nhật trước khi triển khai` → bấm **Commit to main**.
5. Bấm **Publish repository** (thanh trên cùng):
   - Name: `quanly-cv`
   - **Đánh dấu chọn "Keep this code private"** (bắt buộc: không để công khai)
   - Bấm **Publish Repository**.

Kiểm tra: vào github.com, thấy repo `quanly-cv` có ổ khoá (Private). Trong repo **không được có** file `.env`, thư mục `data/`, `.secrets/` (đã được chặn sẵn; nếu thấy thì dừng lại, báo người hỗ trợ).

Từ nay, mỗi lần sửa code: mở GitHub Desktop → Commit → **Push origin** là web tự cập nhật (sau khi xong các bước dưới).

---

## Bước 3. Render: chạy máy chủ (backend)

1. Vào https://render.com → **Get Started** → đăng nhập bằng **GitHub**, cho phép Render đọc repo `quanly-cv`.
2. Bấm **New +** → **Blueprint**.
3. Chọn repo `quanly-cv` → Render đọc file `render.yaml` và hiện dịch vụ `quanly-cv-api`.
4. Render hỏi giá trị các biến còn trống, điền:

   | Biến | Giá trị |
   |---|---|
   | `MONGODB_URI` | Mở file `quanly-cv/backend/.env` trên máy, chép nguyên phần sau `MONGODB_URI=` (bắt đầu bằng `mongodb+srv://…`) |
   | `CRON_SECRET` | Một chuỗi bí mật tự đặt, dài và khó đoán, ví dụ 30 ký tự chữ + số. **Ghi lại**, cần ở Bước 5 |

   Các biến khác (`JWT_SECRET`, `STORAGE_DRIVER=gridfs`, mật khẩu mặc định `123`…) đã có sẵn trong `render.yaml`.
5. Bấm **Apply**. Đợi 3–5 phút đến khi trạng thái là **Live**.
6. Ghi lại địa chỉ máy chủ ở đầu trang dịch vụ, dạng `https://quanly-cv-api-xxxx.onrender.com`.
7. Kiểm tra: mở `https://<địa chỉ ở trên>/api/health` trên trình duyệt → thấy `{"ok":true,…}` là được.

Nếu Render báo lỗi ở dòng `autoDeployTrigger` trong `render.yaml`: xoá dòng đó, Commit + Push lại (Bước 2 mục cuối), rồi làm lại Bước 3.

---

## Bước 4. Vercel: chạy giao diện (frontend)

1. **Sửa địa chỉ máy chủ** trước: mở file `quanly-cv/frontend/vercel.json`, ở dòng có `"destination"`, thay `https://quanly-cv-api.onrender.com` bằng **đúng địa chỉ Render ở Bước 3 mục 6** (giữ nguyên phần `/api/:path*` phía sau). Lưu file → GitHub Desktop → Commit → **Push origin**.
2. Vào https://vercel.com → đăng nhập bằng **GitHub**.
3. **Add New… → Project** → chọn repo `quanly-cv` → **Import**.
4. Mục **Root Directory** bấm **Edit** → chọn thư mục **`frontend`** → Continue. Framework sẽ tự nhận là **Vite**.
5. Không cần thêm biến môi trường nào. Bấm **Deploy**, đợi 1–2 phút.
6. Vercel cho địa chỉ web, dạng `https://quanly-cv.vercel.app`. **Đây là địa chỉ gửi cho mọi người.**
7. Kiểm tra: mở địa chỉ đó → đăng nhập `admin` / `123` → thấy Trang chủ là xong.

---

## Bước 5. GitHub Actions: nhắc việc mỗi sáng và chốt KPI đầu tháng

1. Vào github.com → repo `quanly-cv` → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**.
2. Tạo 2 secret:

   | Name | Secret |
   |---|---|
   | `API_URL` | Địa chỉ Render ở Bước 3 (không có dấu `/` ở cuối) |
   | `CRON_SECRET` | Đúng chuỗi đã đặt ở Bước 3 |

3. Kiểm tra: tab **Actions** → chọn **cron** → **Run workflow** → chọn `daily` → **Run workflow**. Sau 1–2 phút có dấu ✓ xanh là chạy được.

Từ đó: 7h00 sáng mỗi ngày tự nhắc việc sắp đến hạn và báo việc quá hạn; 7h30 ngày 1 hằng tháng tự chốt KPI tháng trước.

---

## Sau khi triển khai

- **Lần mở đầu tiên trong ngày chậm khoảng 1 phút**: Render miễn phí tự "ngủ" khi 15 phút không ai dùng. Trang sẽ báo "Máy chủ đang khởi động", cứ đợi.
- **Tạo tài khoản cho mọi người**: đăng nhập `admin` → **Quản lý tài khoản** → **+ Thêm tài khoản**. Đổi tên tài khoản `admin` thành người thật làm trưởng phòng (bấm **Sửa**).
- **Trước khi dùng chính thức**, trên Render → dịch vụ → **Environment**, đổi:
  - `DEFAULT_PASSWORD` → để trống (hệ thống tự sinh mật khẩu ngẫu nhiên)
  - `PASSWORD_MIN_LENGTH` → `8`
  - `FORCE_PASSWORD_CHANGE` → `true`

  rồi bấm **Save Changes** (Render tự khởi động lại).
- **Xoá dữ liệu mô phỏng** trước khi dùng thật (khoảng 1.400 việc giả lập): trên máy, mở Terminal trong thư mục `quanly-cv/backend` và chạy `npm run simulate -- --remove`.
- **Dung lượng**: gói Atlas miễn phí có 512MB cho cả dữ liệu lẫn file đính kèm. Xem mức dùng ở Atlas → Clusters. Khi gần đầy thì cân nhắc nâng gói hoặc chuyển file sang Cloudflare R2 (xem README).
- **File lớn**: tải file qua bản trên mạng chưa được thử với file trên 4MB. Sau khi triển khai, hãy thử nộp một file khoảng 5–10MB. Nếu lỗi, báo người hỗ trợ để điều chỉnh.

## Khi gặp lỗi

| Hiện tượng | Cách xử lý |
|---|---|
| Render báo lỗi kết nối MongoDB | Kiểm tra Bước 1 đã có `0.0.0.0/0` Active; kiểm tra `MONGODB_URI` chép đủ, không thừa dấu cách |
| Mở web thấy "Không kết nối được máy chủ" | Kiểm tra `vercel.json` đã đúng địa chỉ Render (Bước 4 mục 1) và đã Push |
| Đăng nhập xong bị thoát ra ngay | Thường do sai địa chỉ ở `vercel.json`; sửa rồi Push lại |
| Tab Actions có dấu ✗ đỏ | Kiểm tra 2 secret ở Bước 5 (đúng địa chỉ, đúng chuỗi bí mật như trên Render) |
