# Quản lý công việc hành chính

Web app để trưởng phòng giao việc, chuyên viên nhận việc và nộp bài, lãnh đạo duyệt hoặc trả lại. KPI theo tháng, quý, năm được tính bằng code từ dữ liệu công việc. Ứng dụng dùng cho Trung tâm Dịch vụ tổng hợp, UBND xã Lộc Quang (13 người).

Đây là **bản đầu**: đăng nhập và phân quyền, giao việc, nộp việc, duyệt hoặc trả lại, deadline và gia hạn, nhắc việc, dashboard KPI. Bản này chưa có phần AI.

| Thành phần | Công nghệ | Triển khai |
|---|---|---|
| `frontend/` | React 18 + Vite | Vercel |
| `backend/` | Node.js 22 + Express 5 + Mongoose | Render |
| Cơ sở dữ liệu | MongoDB | MongoDB Atlas |
| File nộp | Cloudflare R2 (bucket riêng tư) | |
| Nhắc việc, chốt KPI | GitHub Actions gọi `/api/cron/*` | |

## Cấu trúc

```
quanly-cv/
├── backend/
│   ├── src/
│   │   ├── config/       biến môi trường, kết nối DB
│   │   ├── models/       User, Task, Submission, Comment, Extension, StoredFile, Notification, KpiSnapshot, Setting
│   │   ├── middleware/   đăng nhập (JWT cookie), phân quyền, upload, xử lý lỗi
│   │   ├── services/     phân quyền, luồng trạng thái, tính KPI, lưu file, thông báo
│   │   ├── jobs/         nhắc hạn, báo quá hạn, chốt KPI
│   │   └── routes/
│   ├── scripts/          seed.js (tạo tài khoản), run-job.js
│   ├── tests/            test KPI + test API (MongoDB chạy trong bộ nhớ)
│   └── .env.example
├── frontend/
│   ├── src/pages/        các màn hình
│   ├── vercel.json       chuyển /api/* sang Render
│   └── .env.example
├── .github/workflows/cron.yml
├── render.yaml
└── docker-compose.yml    (tuỳ chọn) MongoDB local
```

## Chạy trên máy

Cần Node.js 22 trở lên và một MongoDB. Có ba cách để có MongoDB:

- `docker compose up -d` (cần Docker hoặc colima);
- hoặc dùng luôn cluster Atlas miễn phí (đặt `MONGODB_URI` là chuỗi kết nối Atlas);
- hoặc cài MongoDB Community.

```sh
# 1. Backend
cd backend
cp .env.example .env          # rồi điền JWT_SECRET (xem hướng dẫn trong file)
npm install
npm run seed:demo             # dữ liệu mẫu: truongphong / phophong / chuyenvien1..4, mật khẩu 123
npm run dev                   # http://localhost:4000

# 2. Frontend (cửa sổ terminal khác)
cd frontend
npm install
npm run dev                   # mở http://localhost:5173
```

Muốn tạo trưởng phòng thật thay cho dữ liệu mẫu: điền `SEED_ADMIN_*` trong `.env` rồi chạy `npm run seed`.

### Tài khoản (giai đoạn chạy thử)

- Đăng nhập bằng **tên đăng nhập**, không dùng email. Email chỉ là thông tin tuỳ chọn.
- Tài khoản mới và tài khoản được cấp lại mật khẩu đều dùng mật khẩu mặc định `123`. Không bắt đổi mật khẩu khi đăng nhập lần đầu.
- Ba biến môi trường điều khiển chính sách mật khẩu: `DEFAULT_PASSWORD`, `PASSWORD_MIN_LENGTH`, `FORCE_PASSWORD_CHANGE`. **Trước khi dùng thật** hãy đổi thành:
  - `DEFAULT_PASSWORD=` (để trống thì hệ thống sinh mật khẩu ngẫu nhiên);
  - `PASSWORD_MIN_LENGTH=8`;
  - `FORCE_PASSWORD_CHANGE=true`.

Các lệnh hỗ trợ, chạy trong thư mục `backend`:

| Lệnh | Tác dụng |
|---|---|
| `npm run accounts -- migrate` | Gán tên đăng nhập cho tài khoản cũ còn dùng email (lấy phần trước `@`) và đồng bộ index |
| `npm run accounts -- from-catalog` | Tạo tài khoản chuyên viên cho mọi người có tên trong danh mục SP/CV. Tên đăng nhập là họ tên viết liền không dấu, ví dụ `nguyenminh` |
| `npm run accounts -- reset-all-passwords` | Đặt lại mật khẩu mọi tài khoản về `DEFAULT_PASSWORD` (chỉ dùng khi chạy thử) |

Chạy job thủ công: `npm run job -- daily` hoặc `npm run job -- monthly-close`.

### Nhập danh mục sản phẩm/công việc từ Excel

```sh
cd backend
npm run import:catalog -- "/đường/dẫn/PT_XÃ LỘC QUANG_..._Lap danh muc SPCV.xlsx" --dry-run   # xem trước
npm run import:catalog -- "/đường/dẫn/PT_XÃ LỘC QUANG_..._Lap danh muc SPCV.xlsx"             # nhập thật
```

Cách lệnh này đọc file:

- Chỉ đọc sheet `2.Lập danh mục SP-CV`, lấy bảng của đơn vị ở **cột J–S**. Bảng tham khảo của xã ở Hà Nội (cột A–H) bị bỏ qua.
- Các dòng có STT là số La Mã được dùng làm tên lĩnh vực.
- Dòng nào để trống ô "Nhiệm vụ" thì lấy nhiệm vụ của dòng phía trên.
- Thời gian trung bình (phút) lấy từ sheet `Tiêu chí phân tích CV(CT)`.
- Hai tên gõ sai được sửa theo bảng `PERFORMER_ALIASES` trong `src/services/catalog.js`: "Phạm Quôc Chiến" thành "Phạm Quốc Chiến", "Lăm Và" thành "Lâm Và". Chữ gốc vẫn được giữ lại.
- Nhập lại cùng một file sẽ thay toàn bộ danh mục cũ của file đó. Công việc đã giao không bị ảnh hưởng, vì mỗi công việc lưu bản sao thông tin mục danh mục của nó.

Khi giao việc từ danh mục, độ khó được gợi ý theo mức độ phức tạp: N1 → Dễ, N2 → Trung bình, N3 trở lên → Khó. Người giao vẫn sửa được.

### Kiểm thử

```sh
cd backend && npm test
```

Lần chạy đầu sẽ tải MongoDB (khoảng 100MB) về `node_modules/.cache`. Có 47 test, bao gồm:

- công thức KPI và kỳ báo cáo theo giờ Việt Nam;
- phân quyền theo vai trò ở backend;
- toàn bộ vòng đời công việc;
- gia hạn;
- upload file có tên tiếng Việt;
- cron nhắc việc không gửi trùng;
- chốt kỳ.

## Tự động deploy

- **Chạy trên máy:** backend (`npm run dev`, chạy với `node --watch`) và frontend (Vite) tự nạp lại khi sửa code, không cần khởi động lại.
- **Trên mạng:** sau khi làm xong các bước triển khai bên dưới, mỗi lần `git push` lên nhánh `main` sẽ:
  1. GitHub Actions (`.github/workflows/ci.yml`) chạy test backend và build frontend;
  2. Vercel tự build và deploy frontend;
  3. Render tự deploy backend, **nhưng chỉ khi bước 1 qua** (`autoDeployTrigger: checksPass` trong `render.yaml`). Nhờ vậy code làm hỏng test sẽ không lên máy chủ.

## Triển khai

### 1. MongoDB Atlas

1. Tạo cluster M0 (miễn phí), vùng Singapore.
2. Database Access: tạo user có quyền `readWrite`.
3. Network Access: cho phép `0.0.0.0/0`, vì IP của Render gói miễn phí thay đổi liên tục. Đặt mật khẩu DB mạnh để bù lại.
4. Lấy chuỗi kết nối và thêm tên DB vào, ví dụ `.../quanly-cv?retryWrites=true&w=majority`.

### 2. Cloudflare R2 (lưu file nộp)

1. R2 → Create bucket (ví dụ `quanly-cv-files`). **Không** bật public access.
2. R2 → Manage API tokens → tạo token quyền *Object Read & Write*, giới hạn cho bucket này.
3. Ghi lại Account ID, Access Key ID và Secret Access Key.

Gói miễn phí có 10GB. Khi đăng ký Cloudflare cần thêm thẻ thanh toán.

### 3. Backend trên Render

1. Đưa thư mục `quanly-cv` lên một repo GitHub (để riêng tư).
2. Render → New → Blueprint → chọn repo. Render đọc `render.yaml` và tạo dịch vụ `quanly-cv-api`.
3. Nhập các biến còn trống: `MONGODB_URI`, `CRON_SECRET` (chuỗi ngẫu nhiên), `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`. `JWT_SECRET` do Render tự sinh.
4. Nếu database còn trống: sau khi deploy xong, mở Shell của dịch vụ và chạy `SEED_ADMIN_USERNAME=... SEED_ADMIN_NAME="..." npm run seed` để tạo tài khoản trưởng phòng đầu tiên. Nếu dùng chung database Atlas đã có dữ liệu thì bỏ qua bước này.

Gói miễn phí tự ngủ sau khoảng 15 phút không có truy cập. Lần mở đầu tiên sau đó mất khoảng 1 phút; giao diện hiện thông báo "Máy chủ đang khởi động" và tự thử lại.

### 4. Frontend trên Vercel

1. Sửa địa chỉ Render trong `frontend/vercel.json` (dòng `destination`) cho đúng URL dịch vụ của bạn.
2. Vercel → Add New Project → chọn repo, đặt **Root Directory** là `frontend`. Framework là Vite (Vercel tự nhận ra).
3. Không cần biến môi trường nào. Giao diện gọi `/api/...`, Vercel chuyển tiếp sang Render, nên cookie đăng nhập vẫn ở cùng tên miền với giao diện.

### 5. Nhắc việc tự động (GitHub Actions)

Trong repo GitHub, vào Settings → Secrets and variables → Actions và tạo:

- `API_URL`: ví dụ `https://quanly-cv-api.onrender.com`
- `CRON_SECRET`: giống với giá trị đã đặt trên Render

Workflow `cron.yml` chạy theo lịch:

- **7h00 mỗi sáng:** nhắc các việc sắp đến hạn (trong 2 ngày tới, chỉnh bằng `REMIND_DAYS_BEFORE`). Việc nào quá hạn thì báo cho người nhận, người giao và trưởng phòng.
- **7h30 ngày 1 hằng tháng:** chốt KPI tháng trước. Đầu quý thì chốt thêm quý trước, tháng 1 thì chốt thêm năm trước.

Có thể bấm chạy tay trong tab Actions. GitHub có thể chạy trễ vài phút so với lịch.

## Phân quyền

Mọi quyền đều được kiểm tra ở backend, không chỉ ẩn nút ở giao diện.

| Vai trò | Được làm |
|---|---|
| Trưởng phòng | Giao việc cho phó phòng hoặc chuyên viên; sửa, huỷ, duyệt mọi việc; duyệt gia hạn; xem KPI cả nhóm; sửa trọng số; chốt và mở lại kỳ; quản lý người dùng |
| Phó phòng | Giao việc, duyệt bài, duyệt gia hạn cho **nhóm chuyên viên được trưởng phòng uỷ quyền** (chọn ở trang Người dùng); xem KPI của bản thân và của nhóm |
| Chuyên viên | Chỉ thấy việc của mình; nhận việc, nộp bài, xin gia hạn, trao đổi; xem KPI của mình |

Người được giao việc không tự duyệt bài hay tự duyệt gia hạn cho việc của chính mình.

## Vòng đời công việc

```
Mới tạo → Đã giao → Đã nhận → Đang làm → Chờ duyệt ─┬─ Duyệt đạt → Hoàn thành
                                              ↑      └─ Trả lại ─┐
                                              └──────── Nộp lại ─┘
(Lãnh đạo có thể huỷ việc ở bất kỳ bước nào trước khi hoàn thành, kèm lý do.)
```

Mỗi lần đổi trạng thái hay đổi hạn đều được lưu lại: ai đổi, lúc nào, ghi chú gì.

Sau khi chuyên viên đã nhận việc, lãnh đạo không sửa hạn trực tiếp được nữa, mà phải qua yêu cầu gia hạn để lý do được lưu lại.

## Cách tính KPI (phiên bản 1)

Trang KPI có hiển thị đầy đủ cách tính này cho mọi người xem.

1. Một việc thuộc kỳ nếu **hạn hiện hành** của nó rơi vào kỳ đó. Hạn hiện hành là hạn đã cộng phần gia hạn được duyệt. Việc chưa giao hoặc đã huỷ không tính.
2. **Đúng hạn**: lúc chuyên viên nộp bản được duyệt đạt không muộn hơn hạn. Mốc so sánh là lúc nộp, không phải lúc lãnh đạo duyệt.
3. **Tỷ lệ đúng hạn** = tổng trọng số việc đúng hạn ÷ tổng trọng số việc đúng hạn, trễ hạn và quá hạn. Trọng số mặc định: Dễ 1, Trung bình 2, Khó 3; trưởng phòng sửa được.
4. **Số lần trả lại**, **thời gian xử lý trung bình** (tính từ lúc giao đến lúc nộp bản đạt) và **khối lượng** (số việc, tổng trọng số) hiển thị thành cột riêng.
5. Bản đầu **chưa gộp thành một điểm tổng**, chờ đơn vị chốt công thức.
6. Bấm vào tên một người để xem từng việc tạo nên con số của người đó. Kỳ đã chốt được lưu cố định, không thay đổi về sau.

## Danh sách API

Đường dẫn đều bắt đầu bằng `/api`.

| Nhóm | API |
|---|---|
| Đăng nhập | `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/change-password` |
| Người dùng | `GET /users`, `POST /users`, `PATCH /users/:id`, `POST /users/:id/reset-password` |
| Công việc | `GET /tasks`, `POST /tasks`, `GET /tasks/:id`, `PATCH /tasks/:id`, `POST /tasks/:id/assign`, `/accept`, `/start`, `/cancel` |
| Văn bản gốc | `POST /tasks/:id/source-files`, `DELETE /tasks/:id/source-files/:fileId` |
| Nộp và duyệt | `POST /tasks/:id/submissions`, `POST /submissions/:id/review` |
| Trao đổi | `GET`, `POST /tasks/:id/comments` |
| Gia hạn | `POST /tasks/:id/extensions`, `GET /extensions`, `POST /extensions/:id/decide` |
| File | `GET /files/:id` (kiểm tra quyền rồi mới trả file) |
| KPI | `GET /kpi?period=month\|quarter\|year&value=…`, `GET /kpi/users/:userId`, `GET /kpi/formula`, `PUT /kpi/weights`, `GET`, `POST /kpi/snapshots`, `DELETE /kpi/snapshots/:id` |
| Thông báo | `GET /notifications`, `POST /notifications/:id/read`, `POST /notifications/read-all` |
| Danh mục SP/CV | `GET /catalog?q=&section=&performer=&complexity=`, `GET /catalog/meta`, `GET /catalog/:id`; tạo công việc kèm `catalogItem` |
| Cron | `POST /cron/daily`, `POST /cron/monthly-close` (cần header `x-cron-secret`) |
| Khác | `GET /health` |

## Bảo mật

- Mật khẩu được băm bằng bcrypt. Khi `FORCE_PASSWORD_CHANGE=true`, tài khoản mới và tài khoản được cấp lại mật khẩu phải đổi mật khẩu trước khi dùng được API. Giai đoạn chạy thử đang tắt chế độ này.
- Phiên đăng nhập là JWT lưu trong cookie `httpOnly`, `SameSite=Lax`, và chỉ gửi qua HTTPS khi chạy production. Đổi mật khẩu, khoá tài khoản hoặc đổi vai trò sẽ làm mất hiệu lực các phiên cũ.
- Đăng nhập sai quá 10 lần trong 15 phút cho một tên đăng nhập thì bị chặn tạm thời.
- File chỉ tải về được sau khi kiểm tra quyền. Chỉ PDF và ảnh được mở trực tiếp trong trình duyệt; mọi loại khác đều buộc tải về. Danh sách đuôi file được phép nằm trong `backend/src/middleware/upload.js`.
- Mọi bí mật đặt trong biến môi trường. `.env` đã có trong `.gitignore`.

## Điểm cần lưu ý khi triển khai

- **Dung lượng file qua Vercel:** file nộp đi qua rewrite của Vercel trước khi tới Render. Tôi chưa kiểm chứng giới hạn kích thước request của rewrite ngoài trên Vercel. Sau khi deploy, hãy thử nộp một file khoảng 10–20MB. Nếu lỗi thì giảm `MAX_UPLOAD_MB`, hoặc cho frontend tải file thẳng lên Render.
- **Múi giờ:** toàn bộ ngày và giờ tính theo giờ Việt Nam (UTC+7). Hạn nhập dạng ngày được hiểu là hết ngày đó.
- **Thông báo** hiện chỉ có trong ứng dụng. Muốn gửi thêm qua email hoặc Zalo thì viết vào hàm `deliverExternal` trong `backend/src/services/notify.js`.
