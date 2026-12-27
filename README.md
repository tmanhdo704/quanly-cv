# Rõ Việc – Quản lý công việc hành chính

Web app để trưởng phòng giao việc, chuyên viên nhận việc và nộp bài, lãnh đạo duyệt hoặc trả lại. Đánh giá, xếp loại chất lượng theo Nghị định 335/2025/NĐ-CP (quý, năm) được tính bằng code từ dữ liệu công việc. Đây là **bản thử nghiệm (demo) cho Phòng Văn hóa – Xã hội**, chưa phải hệ thống chính thức của UBND xã.

Quy trình chính: trưởng phòng nhận **văn bản đến** (ví dụ công văn của Thành uỷ) → **chia thành công việc** cho từng người → người được giao **tự nhận việc** → làm xong **báo cáo kết quả** (việc chỉ cần đọc thì bấm **Đã xem**) → lãnh đạo **phê duyệt** hoặc trả lại. Có hạn xử lý, gia hạn, trang chủ **tự cập nhật** (khoảng 20 giây), đánh giá KPI tháng/quý/năm. Chạy được hoàn toàn trên dịch vụ miễn phí: **một project Vercel** (giao diện + API) và **MongoDB Atlas**.

| Thành phần | Công nghệ | Triển khai |
|---|---|---|
| `frontend/` | React 18 + Vite | Vercel |
| `backend/` | Node.js 22 + Express 5 + Mongoose | Vercel Functions (`api/index.js`) |
| Cơ sở dữ liệu | MongoDB | MongoDB Atlas |
| File đính kèm | Lưu trong MongoDB (GridFS), hoặc Cloudflare R2 nếu cần dung lượng lớn | |
| Nhắc việc, chốt KPI | Vercel Cron gọi `/api/cron/*` (khai báo trong `vercel.json`) | |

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
│   └── .env.example
├── api/index.js          điểm vào API trên Vercel (gọi backend/src/serverless.js)
├── vercel.json           build, chuyển /api/* về hàm API, lịch chạy (crons)
├── .github/workflows/ci.yml  chạy test + build mỗi lần đẩy code
├── docs/                 đặc tả, hướng dẫn triển khai, kết quả kiểm thử
├── data/                 file Excel gốc của đơn vị (không đưa lên git)
├── .secrets/             thông tin đăng nhập Atlas, biến môi trường Vercel (không đưa lên git)
└── docker-compose.yml    (tuỳ chọn) MongoDB local
```

## Chạy trên máy

**Cách nhanh nhất:** bấm đúp file **`Chay-ung-dung.command`** trong thư mục `quanly-cv`. Cửa sổ Terminal mở ra, app tự dựng giao diện và mở trình duyệt tại http://localhost:4000. Giữ cửa sổ đó mở trong lúc dùng; đóng cửa sổ là tắt app. (Cần `backend/.env` có `MONGODB_URI`, và Atlas phải cho phép IP của máy, xem mục Triển khai.)

Cách dành cho người phát triển (tự nạp lại khi sửa code):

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

Muốn tạo tài khoản quản trị hệ thống đầu tiên: điền `SEED_ADMIN_*` trong `.env` rồi chạy `npm run seed`; sau đó đăng nhập admin để tạo tài khoản lãnh đạo, chuyên viên.

### Dữ liệu mô phỏng một năm (để chạy thử)

```sh
cd backend
npm run simulate -- --dry-run   # xem trước số lượng
npm run simulate                # xoá dữ liệu mô phỏng cũ rồi sinh lại
npm run simulate -- --remove    # xoá toàn bộ dữ liệu mô phỏng
```

### Dữ liệu thật năm 2026 (đã nhập ngày 24/11/2026)

```sh
cd backend
npm run import:2026              # chỉ báo cáo sẽ làm gì
npm run import:2026 -- --apply   # ghi (chạy lại nhiều lần vẫn an toàn)
```

Đọc `data/nhap-2026/*.json` (gồm cả danh sách nhân sự `nhan-su.json`) (trích từ file Excel trong `Tài liệu/`, không đưa lên git): tài khoản theo họ tên (bỏ tài khoản `truongphong` thử nghiệm, trưởng phòng là Lãnh đạo), mở đơn vị Trung tâm Dịch vụ tổng hợp và tạo tài khoản từng người, nhập công việc và phiếu quý II, III/2026 của trưởng phòng (phiếu cũ theo mẫu PL4.15 được chấm lại theo Hướng dẫn của UBND xã: điểm theo loại sản phẩm của Phụ lục III, B = 0,75/0,5 → trả lại 1/2 lần, C < 1 → chậm hạn), phiếu tự đánh giá năm 2026 của Trung tâm (Phụ lục I, II, III). Mỗi công việc nhập ghi rõ điểm trong phiếu cũ ở phần mô tả.

### Xem trước rồi mới xuất Excel

Mọi nút xuất báo cáo mở bản xem trước trước; bấm **Xuất file Excel** mới tải. Bản xem trước gọi cùng đường dẫn xuất kèm `?preview=1` (`bookPreview` trong `backend/src/services/exports.js`), nên luôn khớp file sẽ tải.

Lệnh này đọc danh mục SP/CV đã nhập (tần suất, người thực hiện, định lượng thời gian) và sinh ra công việc cho 12 tháng gần nhất. Mỗi công việc có kèm bài nộp, lượt trả lại, gia hạn, việc đang làm, chờ duyệt và quá hạn.

- File Excel **không có** ngày làm hay kết quả thật. Vì vậy ngày giao, hạn và chuyện đúng hạn hay trễ đều được **sinh ngẫu nhiên**. Kết quả cố định: chạy lại ra y hệt.
- **Số KPI từ dữ liệu này chỉ để xem thử giao diện**, không phản ánh kết quả thật của ai.
- Mọi công việc mô phỏng có `seedTag: "mo-phong"`, và phần mô tả ghi rõ là dữ liệu mô phỏng.

Cách quy đổi tần suất:

| Tần suất trong file | Số việc sinh ra trong năm |
|---|---|
| "1 lần/năm", "2 lần/tháng", "3 lần/quý"… | đúng số lần quy ra năm |
| Từ 12 lần/năm trở lên (ví dụ "30 VB/ngày") | gộp thành 1 việc mỗi tháng |
| "2 năm/lần", "5 năm/lần"… | năm nay có hoặc không, theo xác suất |
| "Theo yêu cầu", "theo thực tế", "nếu có"… | 2 lần/năm |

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

### Danh mục sản phẩm/công việc

Danh mục được **quản lý trong ứng dụng**: trưởng phòng vào trang **Danh mục** để thêm (**+ Thêm mục**), sửa hoặc xoá (nút **Sửa**). Mọi người khác chỉ xem được.

- Xoá một mục không ảnh hưởng đến công việc đã giao từ mục đó, vì mỗi công việc lưu bản sao thông tin của mục.
- Định lượng thời gian chọn theo 14 mức chuẩn; số phút được lấy tự động theo bảng tiêu chí.

**Từ 23/11/2026 danh mục chính thức là Phụ lục III** (QĐ phê duyệt tiêu chí đánh giá công chức của UBND xã Lộc Quang, 11/2026): 210 sản phẩm của Phòng VHXH + 16 nhiệm vụ chung, mỗi sản phẩm có nhóm N1–N5, điểm chấm, STT theo QĐ 2935. Dữ liệu nằm trong `backend/src/data/phu-luc-3-vhxh.json`.

```sh
cd backend
npm run import:phu-luc-3 -- --dry-run    # xem trước, kể cả số mục được gợi ý người thực hiện
npm run import:phu-luc-3 -- --replace    # sao lưu danh mục cũ ra data/, thay bằng Phụ lục III
```

Người thực hiện của mỗi mục được gợi ý từ danh mục cũ (mục giống nhất trong lĩnh vực tương ứng); trưởng phòng sửa ở trang Danh mục.

File Excel khảo sát cũ (`data/PT_XÃ LỘC QUANG_…SPCV….xlsx`) chỉ dùng để **nhập lần đầu** và để lưu trữ:

- File được đặt chỉ đọc.
- Lệnh nhập **đã bị khoá**: khi database đã có danh mục, `npm run import:catalog` sẽ từ chối ghi, để không ghi đè các chỉnh sửa làm trong app.
- Lệnh chỉ còn dùng cho một database mới hoàn toàn trống:

```sh
cd backend
npm run import:catalog -- "../data/<file>.xlsx" --dry-run   # xem trước
npm run import:catalog -- "../data/<file>.xlsx"             # chỉ chạy được khi chưa có danh mục
```

Khi nhập, lệnh đọc sheet `2.Lập danh mục SP-CV` như sau:

- Chỉ lấy bảng của đơn vị ở cột J–S, bỏ qua bảng tham khảo ở cột A–H.
- Các dòng có STT là số La Mã được dùng làm tên lĩnh vực.
- Dòng nào để trống ô "Nhiệm vụ" thì lấy nhiệm vụ của dòng phía trên.
- Sửa 2 tên gõ sai theo bảng `PERFORMER_ALIASES` trong `src/services/catalog.js`.

Khi giao việc từ danh mục, độ khó được gợi ý theo mức độ phức tạp: N1 → Dễ, N2 → Trung bình, N3 trở lên → Khó. Người giao vẫn sửa được.

### Kiểm thử

```sh
cd backend && npm test
```

Lần chạy đầu sẽ tải MongoDB (khoảng 100MB) về `node_modules/.cache`. Có 64 test, bao gồm:

- công thức KPI và kỳ báo cáo theo giờ Việt Nam;
- phân quyền theo vai trò ở backend;
- toàn bộ vòng đời công việc;
- gia hạn;
- upload file có tên tiếng Việt;
- cron nhắc việc không gửi trùng;
- chốt kỳ.

## Tự động deploy

- **Chạy trên máy:** backend (`npm run dev`, chạy với `node --watch`) và frontend (Vite) tự nạp lại khi sửa code, không cần khởi động lại.
- **Trên mạng:** sau khi làm xong các bước triển khai bên dưới, mỗi lần `git push` lên nhánh `main`, Vercel tự build và triển khai cả giao diện lẫn API. Đồng thời GitHub Actions (`.github/workflows/ci.yml`) chạy test backend và build frontend; nếu bước này báo lỗi thì vào Vercel → Deployments để quay về bản trước (Instant Rollback).

## Triển khai

> Hướng dẫn từng bước bấm, dành cho người không chuyên: [docs/huong-dan-trien-khai.md](docs/huong-dan-trien-khai.md). Phần dưới đây là bản tóm tắt kỹ thuật.

### 1. MongoDB Atlas

1. Tạo cluster M0 (miễn phí), vùng Singapore.
2. Database Access: tạo user có quyền `readWrite`.
3. Network Access: cho phép `0.0.0.0/0`, vì địa chỉ IP của Vercel Functions thay đổi liên tục. Đặt mật khẩu DB mạnh để bù lại.
4. Lấy chuỗi kết nối và thêm tên DB vào, ví dụ `.../quanly-cv?retryWrites=true&w=majority`.

### 2. Vercel (một project cho cả giao diện và API)

1. Vercel → Add New → Project → chọn repo GitHub `quanly-cv`. **Root Directory để nguyên** (thư mục gốc của repo); Vercel đọc `vercel.json`:
   - cài thư viện của `backend/` và `frontend/`, build giao diện ra `frontend/dist`;
   - `api/index.js` chạy toàn bộ API Express như một hàm (Vercel Function), mọi đường dẫn `/api/*` được chuyển về đây;
   - `crons` gọi `/api/cron/daily` lúc 7h00 sáng mỗi ngày và `/api/cron/monthly-close` lúc 7h30 ngày 1 hằng tháng (giờ Việt Nam).
2. Environment Variables (dán cả khối vào ô đầu tiên, Vercel tự tách):

   | Biến | Giá trị |
   |---|---|
   | `MONGODB_URI` | chuỗi kết nối Atlas |
   | `JWT_SECRET` | chuỗi ngẫu nhiên dài |
   | `CRON_SECRET` | chuỗi ngẫu nhiên; Vercel Cron tự gửi kèm khi gọi |
   | `STORAGE_DRIVER` | `gridfs` |
   | `MAX_UPLOAD_MB` | `10` (mỗi file; file lớn hơn 3MB được web chia mảnh gửi qua `/api/uploads`) |
   | `COOKIE_SECURE` | `true` |
   | `TRUST_PROXY` | `1` |
   | `DEFAULT_PASSWORD`, `PASSWORD_MIN_LENGTH`, `FORCE_PASSWORD_CHANGE` | chạy thử: `123`, `3`, `false`; dùng thật: để trống, `8`, `true` |
   | `REMIND_DAYS_BEFORE` | `2` |

   **Không** đặt `NODE_ENV` (Vercel tự đặt khi chạy; đặt tay sẽ làm bước build bỏ qua công cụ build giao diện).
3. Bấm Deploy. Nếu database còn trống, tạo tài khoản quản trị đầu tiên từ máy: đặt `MONGODB_URI` trong `backend/.env` rồi chạy `npm run seed` trong `backend/`.

Vercel Functions không "ngủ" như máy chủ miễn phí kiểu cũ; lần gọi đầu sau một lúc không dùng chỉ chậm thêm khoảng 1–2 giây để kết nối lại cơ sở dữ liệu.

### 3. (Tuỳ chọn) Cloudflare R2

Mặc định file đính kèm được lưu ngay trong MongoDB Atlas (`STORAGE_DRIVER=gridfs`), không cần đăng ký thêm; gói Atlas miễn phí có 512MB cho cả dữ liệu và file. Khi cần nhiều dung lượng hơn mới chuyển sang R2 (đổi `STORAGE_DRIVER=r2`, thêm `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`). Gói miễn phí có 10GB; đăng ký Cloudflare cần thẻ thanh toán.

1. Cloudflare → R2 → tạo bucket (để riêng tư) → Manage API Tokens → tạo token quyền **Object Read & Write** chỉ cho bucket đó.
2. Vercel → Settings → Environment Variables: thêm 4 biến `R2_*`, đổi `STORAGE_DRIVER` thành `r2`, rồi Redeploy. File cũ trong MongoDB vẫn mở được bình thường.
3. Chuyển file cũ để trả lại dung lượng cho MongoDB: đặt `MONGODB_URI` và 4 biến `R2_*` trong `backend/.env`, rồi chạy trong `backend/`: `npm run chuyen-file-r2` (xem trước), thêm `-- --apply` (chép sang), mở thử vài file, cuối cùng `-- --xoa-cu` (chỉ xoá bản cũ của file đã có đủ trên R2).

### 4. Nhắc việc tự động

Không cần cấu hình thêm: Vercel Cron chạy theo lịch trong `vercel.json`:

- **7h00 mỗi sáng:** nhắc các việc sắp đến hạn (trong 2 ngày tới, chỉnh bằng `REMIND_DAYS_BEFORE`). Việc nào quá hạn thì báo cho người nhận, người giao và trưởng phòng.
- **7h30 ngày 10 hằng tháng:** chốt số liệu tháng trước. Đầu quý thì chốt thêm quý trước (sau hạn đánh giá quý là ngày làm việc thứ 5, để lãnh đạo kịp chấm tiêu chí chung), tháng 1 thì chốt thêm năm trước.

Gói Hobby (miễn phí) chạy mỗi lịch một lần trong ngày và có thể lệch trong vòng một giờ. Muốn chạy tay: gửi `POST /api/cron/daily` kèm header `x-cron-secret: <CRON_SECRET>`, hoặc bấm Run trong Vercel → Settings → Cron Jobs.

## Phân quyền

Mỗi tài khoản thuộc một trong ba vai trò. Chức vụ cụ thể (Trưởng phòng, Phó phòng…) chỉ để hiển thị.

| Vai trò | Ghi chú |
|---|---|
| **Quản trị hệ thống** (admin) | Chuyên viên CNTT: quản trị, bảo trì hệ thống; xem và sửa giúp như lãnh đạo nhưng **không phê duyệt** kết quả, đề nghị; thêm quản lý tài khoản, **phân quyền**. Không nhận việc, không có trong bảng KPI |
| **Lãnh đạo** | Nhóm quyền, admin bật/tắt từng chức năng |
| **Chuyên viên** | Nhóm quyền, admin bật/tắt từng chức năng |

Các chức năng bật/tắt theo nhóm (trang **Phân quyền**, có hiệu lực ngay; mặc định ghi trong `backend/src/constants.js` → `PERMISSIONS`):

| Chức năng | Mặc định Lãnh đạo | Mặc định Chuyên viên |
|---|---|---|
| Giao việc cho người khác | ✓ | |
| Tự ghi nhận việc của mình (việc được chuyển qua phần mềm văn bản của tỉnh); lãnh đạo phê duyệt kết quả mới tính KPI | | ✓ |
| Nhập văn bản đến và giao việc | ✓ | |
| Phê duyệt kết quả, cho ý kiến gia hạn, sửa/giao lại/huỷ việc | ✓ | |
| Xem công việc của cả phòng | ✓ | |
| Xem KPI của cả phòng | ✓ | |
| Chấm tiêu chí chung, xếp loại, chốt kỳ, sửa điểm gợi ý theo nhóm | ✓ | |
| Quản lý danh mục sản phẩm | ✓ | |

Người được giao việc không tự phê duyệt việc của mình. Chuyển dữ liệu cũ (trưởng/phó phòng) sang mô hình này: `npm run accounts -- migrate-roles`.

## Vòng đời công việc

```
Mới tạo → Đã giao → Đã nhận → Đang làm → Chờ duyệt ─┬─ Duyệt đạt → Hoàn thành
                                              ↑      └─ Trả lại ─┐
                                              └──────── Nộp lại ─┘
(Lãnh đạo có thể huỷ việc ở bất kỳ bước nào trước khi hoàn thành, kèm lý do.)
```

Mỗi lần đổi trạng thái hay đổi hạn đều được lưu lại: ai đổi, lúc nào, ghi chú gì.

Sau khi chuyên viên đã nhận việc, lãnh đạo không sửa hạn trực tiếp được nữa, mà phải qua yêu cầu gia hạn để lý do được lưu lại.

## Nhiều cơ quan, đơn vị

App tên **Rõ Việc** (trước đây: Quản lý công việc), dùng chung cho nhiều cơ quan, đơn vị. Mỗi tài khoản (trừ quản trị hệ thống) thuộc một đơn vị; công việc, văn bản, danh mục, đánh giá tách riêng theo đơn vị. Quản trị hệ thống thêm, sửa đơn vị ở trang **Quản lý tài khoản**, và chọn đơn vị đang hỗ trợ ở thanh đầu trang.

- **Công chức** (ví dụ Phòng Văn hóa - Xã hội): đánh giá theo NĐ 335, chấm theo quý bằng công thức (mục dưới).
- **Viên chức** (ví dụ Trung tâm Dịch vụ tổng hợp): đánh giá theo Quy chế của đơn vị sự nghiệp (NĐ 233), phiếu năm Phụ lục II, III và phiếu tập thể Phụ lục I. Tiêu chí đo được từ dữ liệu công việc tự tính (viên chức 51/70, quản lý 40/70 điểm kết quả), còn lại tự chấm và cấp có thẩm quyền chấm lại. Người chưa có công việc nào trong năm trên ứng dụng thì không tự tính: mọi tiêu chí lấy điểm tự chấm như phiếu giấy. Mã nguồn: `backend/src/services/vienchuc.js`, `vcCriteria.js`.
- Dữ liệu cũ chưa gắn đơn vị được tính là của đơn vị đầu tiên. `npm run migrate:units` gắn đơn vị cho dữ liệu cũ và đổi chỉ mục duy nhất của kỳ đã chốt, đánh giá tập thể sang (đơn vị, kỳ/năm) – cần chạy trước khi hai đơn vị cùng lập phiếu tập thể một năm.

## Cách tính điểm (phiên bản 5 – theo NĐ 335, QĐ 2935 và Hướng dẫn của UBND xã Lộc Quang)

Công thức nằm ở `backend/src/services/kpi.js` (kết quả nhiệm vụ) và `backend/src/services/criteria.js` (tiêu chí chung), có kiểm thử trong `backend/tests/kpi.test.js` và `backend/tests/evaluation.test.js`. Tài liệu gốc ở `~/Documents/Quản lý công việc/Tài liệu/` (`1. Phòng Văn hóa - Xã hội (công chức)`, `2. Trung tâm Dịch vụ tổng hợp (viên chức)`, `3. Cán bộ, lãnh đạo`, `0. Dùng chung`).

1. **Tổng điểm (100)** = tiêu chí chung (tối đa 30, Phụ lục I) + kết quả thực hiện nhiệm vụ (tối đa 70). Kỳ đánh giá là quý; điểm năm là trung bình các quý (bỏ quý "không đánh giá").
2. **Tiêu chí chung:** 3 nhóm × 10 điểm; chấm từ tối đa, chỉ trừ theo bảng mức trừ khi có minh chứng. Công chức tự chấm (cột tham khảo trong Mẫu 01); điểm chính thức = tối đa − mức trừ.
3. **Khối lượng quy đổi** = số lượng × hệ số × tỷ lệ tham gia; **hệ số = điểm chấm ÷ 5**. Điểm chấm lấy theo Phụ lục III, việc ngoài danh mục do lãnh đạo chấm theo nhóm (không vượt 100/200/300/400/500). Việc đột xuất/nhận thêm không cộng vào khối lượng giao nhưng cộng vào khối lượng hoàn thành; việc đã chuyển giao vẫn tính vào khối lượng giao của người cũ.
4. **a** = KL hoàn thành ÷ KL giao; **b**: mỗi lần trả lại do sai sót lớn trừ 25% sản phẩm đó; **c**: sản phẩm chậm hạn trừ 25% (trừ nguyên nhân khách quan đã xác nhận). Mỗi tỷ lệ tối đa 100%.
5. Công chức: (a + b + c)/3 × 70. Lãnh đạo: (a + b + c + d + đ + e)/6 × 70, a/b/c gộp khối lượng của người được phụ trách; d = 50% nếu có người dưới 50 điểm. Hợp đồng NĐ 173/NLĐ: (chất lượng + tuân thủ + hiệu quả)/3 × 70.
6. Xếp loại: ≥ 90 xuất sắc; 70–<90 tốt; 50–<70 hoàn thành; < 50 hoặc bị kỷ luật trong năm: không hoàn thành. Xuất sắc ≤ 20% (hoặc 25%) số người đạt từ tốt trong cùng nhóm, lấy phần nguyên.
7. Xuất Excel: Phụ biểu 01A, 01B, 01C, Mẫu 01 (theo quý), Mẫu 02 (năm), bảng tổng hợp của phòng, phiếu tự đánh giá của tập thể.

Trang **Danh mục › Khung vị trí việc làm** chỉ để tham khảo; dữ liệu sinh từ bộ tài liệu gốc:

```sh
cd backend
npm run extract:positions -- "<thư mục 02_Khoi_UBND_48_vi_tri_Word>" "<thư mục 04_Khoi_UBND_48_vi_tri_Excel>"  # sinh src/data/positions.json
```

## Danh sách API

Đường dẫn đều bắt đầu bằng `/api`.

| Nhóm | API |
|---|---|
| Đăng nhập | `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/change-password` |
| Người dùng | `GET /users`, `POST /users`, `PATCH /users/:id`, `POST /users/:id/reset-password` |
| Văn bản đến | `GET /documents`, `POST /documents` (kèm danh sách công việc chia cho từng người), `GET /documents/:id`, `PATCH /documents/:id`, `POST /documents/:id/tasks`, `POST /documents/:id/files`, `DELETE /documents/:id/files/:fileId` |
| Tự cập nhật | `GET /sync` (mốc thay đổi dữ liệu + số thông báo chưa đọc; giao diện hỏi khoảng 20 giây/lần) |
| Công việc | `GET /tasks`, `POST /tasks`, `GET /tasks/:id`, `PATCH /tasks/:id`, `POST /tasks/:id/assign`, `/accept`, `/start`, `/cancel`, `/transfer` |
| Văn bản gốc | `POST /tasks/:id/source-files`, `DELETE /tasks/:id/source-files/:fileId` |
| Nộp và duyệt | `POST /tasks/:id/submissions`, `POST /submissions/:id/review` |
| Trao đổi | `GET`, `POST /tasks/:id/comments` |
| Gia hạn | `POST /tasks/:id/extensions`, `GET /extensions`, `POST /extensions/:id/decide` |
| File | `GET /files/:id` (kiểm tra quyền rồi mới trả file) |
| Đánh giá | `GET /kpi?period=month\|quarter\|year&value=…`, `GET /kpi/export`, `GET /kpi/users/:userId`, `GET /kpi/users/:userId/export`, `GET /kpi/formula`, `PUT /kpi/settings`, `GET`, `POST /kpi/snapshots`, `DELETE /kpi/snapshots/:id`; phiếu quý: `PUT /kpi/assessments/:userId/:quarter/self`, `POST`, `DELETE …/deductions`, `PUT …/review`; năm: `GET /kpi/year/:year`, `PUT /kpi/year/:year/:userId`, `PUT …/self`, `GET …/export`; tập thể: `GET`, `PUT /kpi/org/:year`, `GET /kpi/org/:year/export` |
| Thống kê (quyền `xem_thong_ke`) | `GET /stats?period=year\|quarter&value=…` – số liệu cho trang biểu đồ |
| Thông báo | `GET /notifications`, `POST /notifications/:id/read`, `POST /notifications/read-all` |
| Danh mục SP/CV | `GET /catalog?q=&section=&performer=&complexity=`, `GET /catalog/meta`, `GET /catalog/:id`; trưởng phòng: `POST /catalog`, `PATCH /catalog/:id`, `DELETE /catalog/:id`; tạo công việc kèm `catalogItem` |
| Cron | `POST /cron/daily`, `POST /cron/monthly-close` (cần header `x-cron-secret`) |
| Khác | `GET /health` |

## Bảo mật

- Mật khẩu được băm bằng bcrypt. Khi `FORCE_PASSWORD_CHANGE=true`, tài khoản mới và tài khoản được cấp lại mật khẩu phải đổi mật khẩu trước khi dùng được API. Giai đoạn chạy thử đang tắt chế độ này.
- Phiên đăng nhập là JWT lưu trong cookie `httpOnly`, `SameSite=Lax`, và chỉ gửi qua HTTPS khi chạy production. Đổi mật khẩu, khoá tài khoản hoặc đổi vai trò sẽ làm mất hiệu lực các phiên cũ.
- Đăng nhập sai quá 10 lần trong 15 phút cho một tên đăng nhập thì bị chặn tạm thời.
- File chỉ tải về được sau khi kiểm tra quyền. Chỉ PDF và ảnh được mở trực tiếp trong trình duyệt; mọi loại khác đều buộc tải về. Danh sách đuôi file được phép nằm trong `backend/src/middleware/upload.js`.
- Mọi bí mật đặt trong biến môi trường. `.env` đã có trong `.gitignore`.

## Điểm cần lưu ý khi triển khai

- **Dung lượng file:** Vercel Functions nhận mỗi yêu cầu tối đa 4,5MB, nên giao diện web chia file lớn thành mảnh ≤ 3MB, gửi lần lượt vào collection tạm (`PendingUpload`/`UploadChunk`, tự xoá sau 2 giờ) rồi ghép lại khi nộp. Mỗi file tối đa 10MB (`MAX_UPLOAD_MB=10`), tối đa 10 file mỗi lần gửi.
- **Múi giờ:** toàn bộ ngày và giờ tính theo giờ Việt Nam (UTC+7). Hạn nhập dạng ngày được hiểu là hết ngày đó.
- **Thông báo** hiện chỉ có trong ứng dụng. Muốn gửi thêm qua email hoặc Zalo thì viết vào hàm `deliverExternal` trong `backend/src/services/notify.js`.
