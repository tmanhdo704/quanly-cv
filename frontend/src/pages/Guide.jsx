import { Link } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { StatusBadge } from '../components/ui.jsx';
import { ROLE_LABELS } from '../labels.js';

const B = ({ children, primary }) => <span className={`ui-btn ${primary ? 'primary' : ''}`}>{children}</span>;

const SECTIONS = [
  ['gioi-thieu', 'Giới thiệu chung'],
  ['dang-nhap', 'Đăng nhập, đổi mật khẩu'],
  ['trang-chu', 'Trang chủ'],
  ['chuyen-vien', 'Dành cho chuyên viên'],
  ['lanh-dao', 'Dành cho lãnh đạo phòng'],
  ['truong-phong', 'Việc riêng của trưởng phòng'],
  ['trang-thai', 'Ý nghĩa các trạng thái'],
  ['kpi', 'Đánh giá KPI được tính thế nào'],
  ['hoi-dap', 'Câu hỏi thường gặp'],
];

const STATUS_ROWS = [
  ['tao', 'Lãnh đạo đã soạn công việc nhưng chưa giao cho ai.'],
  ['giao', 'Đã giao, đang chờ người thực hiện bấm Tiếp nhận hoặc Từ chối tiếp nhận.'],
  ['tu_choi', 'Người thực hiện không nhận việc (có ghi lý do); chờ lãnh đạo giao lại hoặc huỷ.'],
  ['nhan', 'Người thực hiện đã nhận việc, chưa bắt đầu.'],
  ['dang_lam', 'Đang thực hiện.'],
  ['nop', 'Đã báo cáo kết quả, chờ lãnh đạo phê duyệt.'],
  ['tra_lai', 'Lãnh đạo trả lại kèm ý kiến; người thực hiện chỉnh sửa và báo cáo lại.'],
  ['hoan_thanh', 'Kết quả đã được phê duyệt. Công việc kết thúc.'],
  ['huy', 'Công việc bị huỷ, không tính vào KPI.'],
];

export default function Guide() {
  const { user, isLeader, isTP } = useAuth();
  const startAt = isTP ? '#lanh-dao' : isLeader ? '#lanh-dao' : '#chuyen-vien';

  return (
    <div className="guide-layout">
      <nav className="card guide-toc" aria-label="Mục lục hướng dẫn">
        <strong>Mục lục</strong>
        <ol>
          {SECTIONS.map(([id, label]) => (
            <li key={id}>
              <a href={`#${id}`}>{label}</a>
            </li>
          ))}
        </ol>
      </nav>

      <div className="guide">
        <div className="card">
          <h1>Hướng dẫn sử dụng</h1>
          <p>
            Đồng chí đang đăng nhập với vai trò <strong>{ROLE_LABELS[user.role]}</strong>. Nên đọc trước mục{' '}
            <a href={startAt}>{isLeader ? 'Dành cho lãnh đạo phòng' : 'Dành cho chuyên viên'}</a>
            {isTP && (
              <>
                {' '}
                và <a href="#truong-phong">Việc riêng của trưởng phòng</a>
              </>
            )}
            .
          </p>
        </div>

        <section className="card" id="gioi-thieu">
          <h2>1. Giới thiệu chung</h2>
          <p>
            Quy trình chính: lãnh đạo nhận <strong>văn bản đến</strong> (ví dụ công văn của Thành uỷ) → <strong>chia thành công việc</strong> cho từng người → người
            được giao <strong>tiếp nhận</strong>, từ chối hoặc xin ý kiến → làm xong <strong>báo cáo kết quả</strong> → lãnh đạo <strong>phê duyệt</strong>. Mọi thao tác đều
            được ghi lại thời điểm, làm căn cứ <strong>đánh giá KPI</strong> theo tháng, quý, năm.
          </p>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Vai trò</th>
                  <th>Được làm gì</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Trưởng phòng</td>
                  <td>Giao việc, phê duyệt kết quả, xem KPI cả phòng, quản lý tài khoản và danh mục sản phẩm.</td>
                </tr>
                <tr>
                  <td>Phó phòng</td>
                  <td>Như trưởng phòng: nhập văn bản, giao việc, phê duyệt, theo dõi và xem KPI cả phòng (trừ quản lý tài khoản, danh mục).</td>
                </tr>
                <tr>
                  <td>Chuyên viên</td>
                  <td>Tiếp nhận việc, báo cáo kết quả, đề nghị gia hạn, xin ý kiến, xem KPI của bản thân.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section className="card" id="dang-nhap">
          <h2>2. Đăng nhập, đổi mật khẩu</h2>
          <ol className="steps">
            <li>Nhập <strong>tên đăng nhập</strong> và <strong>mật khẩu</strong> do trưởng phòng cấp, bấm <B primary>Đăng nhập</B>.</li>
            <li>
              Để đổi mật khẩu: bấm vào tên của mình ở góc trên bên phải → <strong>Đổi mật khẩu</strong>.
            </li>
            <li>Quên mật khẩu: báo trưởng phòng để được cấp lại.</li>
          </ol>
        </section>

        <section className="card" id="trang-chu">
          <h2>3. Trang chủ</h2>
          <p>Sau khi đăng nhập, Trang chủ cho biết ngay những việc cần làm hôm nay:</p>
          <ul>
            <li>
              Các <strong>ô số liệu</strong> ở trên cùng (việc mới, đang thực hiện, quá hạn…). Bấm vào ô để mở danh sách tương ứng.
            </li>
            <li>
              <strong>Chuyên viên</strong>: việc mới được giao (có nút tiếp nhận ngay), việc cần chú ý, việc đang thực hiện, KPI tháng của mình.
            </li>
            <li>
              <strong>Lãnh đạo</strong>: văn bản đang xử lý kèm tiến độ, kết quả chờ phê duyệt, đề nghị của người thực hiện, công việc quá hạn, tình hình thực hiện của từng người, KPI của phòng.
            </li>
            <li>
              Biểu tượng <strong>chuông</strong> ở góc trên báo số thông báo chưa đọc.
            </li>
            <li>
              Trang <strong>tự cập nhật</strong> khoảng 20 giây một lần (chấm xanh cạnh ngày giờ): không cần bấm tải lại để thấy việc mới hay kết quả mới.
            </li>
          </ul>
        </section>

        <section className="card" id="chuyen-vien">
          <h2>4. Dành cho chuyên viên</h2>

          <h3>4.1. Khi được giao việc</h3>
          <p>Việc mới hiện ở mục <strong>Việc mới được giao</strong> trên Trang chủ. Với mỗi việc, chọn một trong ba nút:</p>
          <ul>
            <li>
              <B primary>✓ Tiếp nhận</B>: nhận việc.
            </li>
            <li>
              <B>Từ chối tiếp nhận</B>: khi việc không thuộc phạm vi phụ trách. <strong>Bắt buộc ghi lý do</strong>; lý do được gửi tới người giao việc.
            </li>
            <li>
              <B>Gửi đề nghị</B>: chọn <em>Xin ý kiến / làm rõ</em> (hỏi thêm thông tin) hoặc <em>Đề nghị gia hạn</em> (xin thêm thời gian).
            </li>
          </ul>

          <h3>4.2. Thực hiện và báo cáo kết quả</h3>
          <ol className="steps">
            <li>
              Mở công việc (bấm vào tên việc). Ô <strong>Bước tiếp theo</strong> màu xanh ở đầu trang luôn cho biết cần làm gì.
            </li>
            <li>
              Bấm <B>Bắt đầu thực hiện</B> khi bắt đầu xử lý.
            </li>
            <li>
              Khi xong, kéo xuống mục <strong>Báo cáo kết quả thực hiện</strong>: nhập nội dung tóm tắt, đính kèm văn bản (PDF, Word, Excel, ảnh…).
            </li>
            <li>
              Bấm <B primary>Gửi báo cáo kết quả</B>. Công việc chuyển sang <StatusBadge status="nop" /> và lãnh đạo nhận được thông báo.
            </li>
          </ol>

          <h3>4.3. Khi bị trả lại để chỉnh sửa</h3>
          <ol className="steps">
            <li>
              Đọc ý kiến của lãnh đạo ở mục <strong>Kết quả thực hiện</strong> (dưới lần báo cáo bị trả lại).
            </li>
            <li>Chỉnh sửa văn bản theo ý kiến.</li>
            <li>
              Gửi lại ở mục <strong>Báo cáo lại kết quả</strong>, bấm <B primary>Gửi báo cáo kết quả</B>.
            </li>
          </ol>

          <h3>4.4. Đề nghị gia hạn</h3>
          <p>
            Nếu không kịp hạn, mở công việc và bấm <B>Đề nghị gia hạn</B> (cuối trang), chọn hạn mới và ghi lý do. Nếu lãnh đạo đồng ý, hạn xử lý được dời và
            <strong> không bị tính trễ hạn</strong>. Mỗi lúc chỉ có một đề nghị gia hạn chờ xem xét.
          </p>

          <h3>4.5. Ý kiến trao đổi</h3>
          <p>
            Mỗi công việc có mục <strong>Ý kiến trao đổi</strong> để hỏi đáp với người giao việc. Người kia sẽ nhận được thông báo.
          </p>
        </section>

        <section className="card" id="lanh-dao">
          <h2>5. Dành cho lãnh đạo phòng (trưởng phòng, phó phòng)</h2>

          <h3>5.1. Nhập văn bản đến và chia việc (cách chính)</h3>
          <ol className="steps">
            <li>
              Ở Trang chủ bấm <B primary>+ Nhập văn bản đến</B> (hoặc vào <Link to="/van-ban">Văn bản đến</Link>).
            </li>
            <li>Nhập số, ký hiệu; ngày ban hành; cơ quan ban hành (Thành uỷ, UBND…); trích yếu; ý kiến chỉ đạo; hạn xử lý chung; đính kèm file văn bản.</li>
            <li>
              Ở phần <strong>Phân công thực hiện</strong>, mỗi dòng là một công việc: nhập nội dung, chọn người thực hiện, hạn (để trống = hạn chung), độ khó. Bấm{' '}
              <B>+ Thêm dòng công việc</B> để chia cho nhiều người.
            </li>
            <li>
              Bấm <B primary>Lưu văn bản và giao việc</B>. Mọi người được giao nhận thông báo ngay.
            </li>
            <li>
              Mở văn bản để xem <strong>thanh tiến độ</strong> (bao nhiêu việc đã xong, chờ duyệt, quá hạn) và trạng thái từng việc. Cần thêm việc thì bấm{' '}
              <B primary>+ Giao thêm việc</B>.
            </li>
          </ol>

          <h3>5.1b. Giao việc lẻ (không theo văn bản)</h3>
          <p>Có hai cách:</p>
          <ul>
            <li>
              <strong>Giao việc từ danh mục</strong> (khuyến nghị): vào <Link to="/danh-muc">Danh mục sản phẩm</Link>, tìm công việc, bấm <B>Giao việc</B>. Tên việc,
              độ khó và người phụ trách được điền sẵn.
            </li>
            <li>
              <strong>Tự nhập</strong>: bấm <B>+ Giao việc lẻ</B> ở Trang chủ hoặc <B primary>+ Giao việc mới</B> ở trang Công việc.
            </li>
          </ul>
          <ol className="steps">
            <li>Nhập tên công việc, nội dung yêu cầu, chọn người thực hiện và hạn xử lý.</li>
            <li>Chọn mức độ ưu tiên và độ khó (độ khó dùng làm trọng số khi tính KPI).</li>
            <li>Đính kèm văn bản đến / văn bản gốc nếu có.</li>
            <li>
              Bấm <B primary>Giao việc</B>. Muốn soạn trước, giao sau thì bỏ chọn "Giao ngay" và bấm <B>Lưu dự thảo</B>.
            </li>
          </ol>

          <h3>5.2. Phê duyệt kết quả</h3>
          <ol className="steps">
            <li>
              Kết quả mới hiện ở mục <strong>Kết quả chờ phê duyệt</strong> trên Trang chủ. Bấm vào tên việc để mở.
            </li>
            <li>Xem nội dung và văn bản đính kèm ở mục Kết quả thực hiện.</li>
            <li>
              Bấm <B primary>✓ Phê duyệt</B> nếu đạt, hoặc ghi ý kiến rồi bấm <B>Trả lại để chỉnh sửa</B>.
            </li>
          </ol>

          <h3>5.3. Xử lý đề nghị của người thực hiện</h3>
          <p>
            Mục <strong>Đề nghị của người thực hiện</strong> trên Trang chủ gom tất cả:
          </p>
          <ul>
            <li>
              <strong>Đề nghị gia hạn</strong>: bấm <B primary>✓ Đồng ý gia hạn</B> hoặc <B>Không đồng ý…</B> (ghi lý do) ngay tại Trang chủ.
            </li>
            <li>
              <strong>Từ chối tiếp nhận</strong>: mở công việc, bấm <B>Sửa thông tin</B> để đổi người thực hiện hoặc hạn, rồi bấm <B primary>Giao lại</B>; hoặc huỷ công việc.
            </li>
            <li>
              <strong>Xin ý kiến</strong>: bấm <B>Xem và trả lời</B>, trả lời ở mục Ý kiến trao đổi.
            </li>
          </ul>

          <h3>5.4. Theo dõi tiến độ</h3>
          <ul>
            <li>
              Trang <Link to="/viec">Công việc</Link>: bảng danh sách có lọc theo trạng thái (Đang theo dõi, Chờ phê duyệt, Quá hạn…) và theo người thực hiện.
            </li>
            <li>
              Bảng <strong>Tình hình thực hiện theo người</strong> trên Trang chủ: mỗi người đang có bao nhiêu việc, quá hạn bao nhiêu.
            </li>
          </ul>

          <h3>5.5. Đánh giá KPI</h3>
          <ol className="steps">
            <li>
              Vào <Link to="/kpi">Đánh giá KPI</Link>, chọn kỳ: theo tháng, quý hoặc năm.
            </li>
            <li>Bấm vào tên một người để xem từng công việc tạo nên số liệu của người đó.</li>
            <li>
              Bấm <B>Tải CSV (mở bằng Excel)</B> để lấy bảng số liệu làm báo cáo.
            </li>
            <li>
              Trưởng phòng bấm <B primary>Chốt số liệu kỳ</B> khi kỳ đã kết thúc; số liệu kỳ đã chốt không thay đổi về sau.
            </li>
          </ol>
        </section>

        <section className="card" id="truong-phong">
          <h2>6. Việc riêng của trưởng phòng</h2>
          <h3>6.1. Quản lý tài khoản</h3>
          <ol className="steps">
            <li>
              Vào <strong>Quản lý tài khoản</strong>, bấm <B primary>+ Thêm tài khoản</B>.
            </li>
            <li>Nhập họ tên, tên đăng nhập (chữ không dấu, viết liền, ví dụ: nguyenvana), chọn vai trò.</li>
            <li>Hệ thống hiện mật khẩu ban đầu; báo cho người dùng tên đăng nhập và mật khẩu này.</li>
            <li>
              Người nghỉ việc: bấm <B>Sửa</B>, bỏ chọn "Đang hoạt động" để khoá tài khoản.
            </li>
          </ol>
          <h3>6.2. Danh mục sản phẩm</h3>
          <p>
            Vào <Link to="/danh-muc">Danh mục sản phẩm</Link>: bấm <B primary>+ Thêm mục</B> để thêm công việc mới vào danh mục, hoặc <B>Sửa</B> ở từng mục để cập nhật
            (người thực hiện, tần suất, mức độ…). Xoá mục không ảnh hưởng tới công việc đã giao.
          </p>
        </section>

        <section className="card" id="trang-thai">
          <h2>7. Ý nghĩa các trạng thái công việc</h2>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Trạng thái</th>
                  <th>Ý nghĩa</th>
                </tr>
              </thead>
              <tbody>
                {STATUS_ROWS.map(([s, text]) => (
                  <tr key={s}>
                    <td>
                      <StatusBadge status={s} />
                    </td>
                    <td>{text}</td>
                  </tr>
                ))}
                <tr>
                  <td>
                    <span className="badge badge-danger">Quá hạn</span>
                  </td>
                  <td>Đã qua hạn xử lý mà chưa báo cáo kết quả.</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="muted small">
            Trình tự thông thường: Dự thảo → Chờ tiếp nhận → Đã tiếp nhận → Đang thực hiện → Chờ phê duyệt → Hoàn thành (hoặc Trả lại chỉnh sửa → báo cáo lại).
          </p>
        </section>

        <section className="card" id="kpi">
          <h2>8. Đánh giá KPI được tính thế nào</h2>
          <ul>
            <li>Mỗi công việc được tính vào kỳ có <strong>hạn xử lý</strong> (đã cộng gia hạn được đồng ý) rơi vào kỳ đó.</li>
            <li>
              <strong>Đúng hạn</strong> khi người thực hiện báo cáo kết quả (bản được phê duyệt) không muộn hơn hạn xử lý. Lãnh đạo phê duyệt chậm không làm người thực
              hiện bị trừ.
            </li>
            <li>
              <strong>Tỷ lệ hoàn thành đúng hạn</strong> có tính trọng số theo độ khó: Dễ 1, Trung bình 2, Khó 3 (trưởng phòng điều chỉnh được).
            </li>
            <li>Công việc bị huỷ, chưa giao hoặc bị từ chối tiếp nhận không được tính.</li>
          </ul>
          <p>
            Xem đầy đủ ở cuối trang <Link to="/kpi">Đánh giá KPI</Link>, mục <strong>Cách tính KPI</strong>.
          </p>
        </section>

        <section className="card" id="hoi-dap">
          <h2>9. Câu hỏi thường gặp</h2>
          <dl className="faq">
            <dt>Tôi lỡ bấm Tiếp nhận nhưng việc không phải của tôi?</dt>
            <dd>Gửi ý kiến ở mục Ý kiến trao đổi để người giao việc biết; lãnh đạo có thể huỷ và giao lại cho người khác.</dd>
            <dt>Đã gửi báo cáo kết quả nhưng muốn bổ sung?</dt>
            <dd>Ghi ở mục Ý kiến trao đổi, hoặc đề nghị lãnh đạo trả lại để chỉnh sửa rồi báo cáo lại.</dd>
            <dt>Vì sao tôi không thấy công việc của người khác?</dt>
            <dd>Chuyên viên chỉ thấy việc được giao cho mình (và các văn bản có việc của mình). Lãnh đạo thấy toàn bộ công việc của phòng.</dd>
            <dt>Máy chủ báo "đang khởi động"?</dt>
            <dd>Khi lâu không có ai dùng, máy chủ tạm nghỉ; lần mở đầu tiên mất khoảng 1 phút. Đợi rồi tải lại trang.</dd>
            <dt>Dùng trên điện thoại được không?</dt>
            <dd>Được. Mở trình duyệt trên điện thoại, vào cùng địa chỉ trang web và đăng nhập như trên máy tính.</dd>
          </dl>
        </section>
      </div>
    </div>
  );
}
