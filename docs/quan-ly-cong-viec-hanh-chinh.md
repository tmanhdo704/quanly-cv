# Ứng dụng quản lý công việc hành chính

> File này là bản đặc tả để Claude (trong VS Code) đọc và triển khai. Hãy đọc hết trước khi viết code, và hỏi lại nếu có điểm chưa rõ.

## 1. Mục tiêu

Web app để trưởng phòng giao việc cho chuyên viên, chuyên viên làm và nộp bài, có deadline để chấm KPI và theo dõi theo tháng, quý, năm. AI chỉ hỗ trợ ở các bước đọc văn bản và gợi ý; con người luôn là bên quyết định.

## 2. Bối cảnh

- Đơn vị: Trung tâm Dịch vụ tổng hợp, UBND xã Lộc Quang, Đồng Nai.
- Quy mô: 13 người gồm 1 trưởng phòng, 1 phó phòng, 11 chuyên viên.
- Ngôn ngữ giao diện và dữ liệu: tiếng Việt.

## 3. Công nghệ (đã chốt)

| Thành phần | Nền tảng |
|---|---|
| Giao diện | Vercel (đề xuất React hoặc Next.js) |
| API | Render (đề xuất Node.js + Express) |
| Cơ sở dữ liệu | MongoDB (đề xuất MongoDB Atlas) |
| AI (giai đoạn sau) | Claude API, gọi từ backend |

Nguyên tắc:

- Giữ kiến trúc đơn giản vì chỉ có 13 người dùng.
- Khoá Claude API chỉ đặt trong biến môi trường trên Render, tuyệt đối không đưa vào mã giao diện.
- Gói miễn phí của Render tự ngủ khi lâu không có truy cập nên lần mở đầu sẽ chậm; cần lưu ý khi triển khai.
- Đĩa của Render không giữ file lâu dài, nên file nộp phải lưu ở dịch vụ riêng (Cloudinary, Cloudflare R2 hoặc GridFS của MongoDB).

## 4. Vai trò và phân quyền

| Vai trò | Quyền |
|---|---|
| Trưởng phòng | Giao việc, duyệt/trả lại bài nộp, xem KPI toàn nhóm, quản lý người dùng |
| Phó phòng | Giao việc và duyệt trong phạm vi được uỷ quyền |
| Chuyên viên | Nhận việc, cập nhật tiến độ, nộp bài, xem KPI của chính mình |

## 5. Vòng đời công việc

Tạo → Giao → Nhận → Đang làm → Nộp → Duyệt hoặc Trả lại → Hoàn thành.

Mỗi công việc cần có: tiêu đề, mô tả, người giao, người nhận, deadline, độ ưu tiên, độ khó, văn bản gốc (nếu có), file nộp, lịch sử trao đổi và lịch sử đổi trạng thái (kèm thời điểm).

## 6. Mô hình dữ liệu (đề xuất, có thể điều chỉnh)

- `users`: tên, email, mật khẩu (băm), vai trò, trạng thái hoạt động.
- `tasks`: tiêu đề, mô tả, người giao, người nhận, deadline, ưu tiên, độ khó, trạng thái, lịch sử trạng thái, ngày tạo, ngày hoàn thành, file đính kèm.
- `submissions`: task, người nộp, nội dung, file, thời điểm nộp, kết quả duyệt (đạt/trả lại), nhận xét.
- `comments`: task, người viết, nội dung, thời điểm.
- `extensions`: task, lý do xin gia hạn, hạn mới, người duyệt, kết quả.

Với quy mô này, KPI tính trực tiếp từ `tasks` và `submissions` bằng truy vấn tổng hợp; chưa cần bảng KPI riêng. Khi chốt kỳ (tháng/quý/năm) có thể lưu bản chụp để không đổi số về sau.

## 7. KPI

Tính bằng code, không để AI tính. Mỗi con số phải truy vết được về từng công việc.

Chỉ số đề xuất:

- Tỷ lệ hoàn thành đúng hạn.
- Số lần bị trả lại.
- Thời gian xử lý trung bình.
- Khối lượng công việc theo người.

Lưu ý thiết kế:

- Có trọng số theo độ khó để không làm méo điểm của người nhận việc dễ.
- Cho phép gia hạn có lý do và được duyệt, để không phạt oan.
- Cách tính phải minh bạch, hiển thị được cho chuyên viên xem.
- Báo cáo theo tháng, quý, năm.

## 8. Nhắc việc

Cron job trên Render: nhắc trước hạn hằng ngày, báo cho lãnh đạo khi quá hạn, và chốt KPI hằng tháng.

## 9. Chức năng AI (làm sau bản đầu)

AI gợi ý, người duyệt. Không để AI tự quyết định phân công.

| Chức năng | Ghi chú |
|---|---|
| Đọc văn bản đến: tóm tắt, trích số/ký hiệu, ngày, cơ quan gửi, hạn xử lý | Tạo công việc nháp cho lãnh đạo xác nhận |
| Phân loại văn bản theo lĩnh vực, mức khẩn | |
| Gợi ý người xử lý và deadline | Dựa trên nội dung, chuyên môn, khối lượng hiện tại; lãnh đạo bấm xác nhận hoặc sửa |
| Soạn nháp công văn trả lời, báo cáo | Bắt buộc có người duyệt |
| Hỏi đáp báo cáo KPI bằng ngôn ngữ tự nhiên | AI chỉ diễn giải số liệu do code tính |

Dữ liệu nhạy cảm: văn bản hành chính có thể thuộc diện hạn chế. Trước khi gửi nội dung ra Claude API cần xác nhận quy định của đơn vị; nên chỉ gửi phần cần thiết và che thông tin cá nhân.

## 10. Lộ trình

1. **Bản đầu (khoảng 1–2 tháng):** đăng nhập và phân quyền, giao việc, nộp việc, duyệt/trả lại, deadline, nhắc việc, dashboard KPI cơ bản. Chạy thử trong nhóm nhỏ.
2. **Bản hai:** AI trích thông tin từ văn bản đến, tạo công việc nháp, gợi ý người xử lý.
3. **Bản ba:** báo cáo tự động theo tháng/quý/năm, hỏi đáp dữ liệu, soạn nháp văn bản.
4. **Về sau:** nếu cần thì tích hợp DNIS; thường vướng thủ tục và bảo mật nên không đặt làm điều kiện cho bản đầu.

## 11. Yêu cầu cho Claude khi làm việc

- Bắt đầu bằng bản đầu (mục 10, bước 1); chưa làm phần AI.
- Tách rõ thư mục frontend và backend để triển khai riêng lên Vercel và Render.
- Mọi thông tin bí mật (chuỗi kết nối MongoDB, JWT secret, API key) đặt trong biến môi trường, kèm file `.env.example`, không commit giá trị thật.
- Mật khẩu phải được băm; API phải kiểm tra quyền theo vai trò ở phía backend, không chỉ ẩn nút ở giao diện.
- Viết README hướng dẫn chạy local và triển khai.
- Trước khi code, đề xuất cấu trúc thư mục và danh sách API để người dùng xác nhận.
