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
  ['quan-tri', 'Dành cho quản trị hệ thống'],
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
  const { user, isLeader, isAdmin } = useAuth();
  const startAt = isAdmin ? '#quan-tri' : isLeader ? '#lanh-dao' : '#chuyen-vien';
  const startLabel = isAdmin ? 'Dành cho quản trị hệ thống' : isLeader ? 'Dành cho lãnh đạo phòng' : 'Dành cho chuyên viên';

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
            <a href={startAt}>{startLabel}</a>. Nếu không thấy một nút hay mục nào được nhắc tới, có thể nhóm quyền của đồng chí chưa được bật chức năng đó (hỏi người
            quản trị hệ thống).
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
                  <th>Nhóm</th>
                  <th>Được làm gì (mặc định)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Lãnh đạo (trưởng phòng, phó phòng)</td>
                  <td>Nhập văn bản đến, giao việc, phê duyệt kết quả, cho ý kiến gia hạn, theo dõi công việc và KPI cả phòng, chốt KPI, quản lý danh mục.</td>
                </tr>
                <tr>
                  <td>Chuyên viên</td>
                  <td>Tiếp nhận việc, tự ghi nhận việc được chuyển qua phần mềm khác, báo cáo kết quả, đề nghị gia hạn, xin ý kiến, xem KPI của bản thân.</td>
                </tr>
                <tr>
                  <td>Quản trị hệ thống</td>
                  <td>Chuyên viên CNTT của phòng. Có mọi quyền của lãnh đạo để hỗ trợ, sửa giúp trưởng phòng khi thao tác sai; thêm quản lý tài khoản, phân quyền. Không nhận việc, không có trong bảng KPI.</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="muted small">Quyền của nhóm Lãnh đạo và nhóm Chuyên viên do quản trị hệ thống bật/tắt ở trang Phân quyền.</p>
        </section>

        <section className="card" id="dang-nhap">
          <h2>2. Đăng nhập, đổi mật khẩu</h2>
          <ol className="steps">
            <li>Nhập <strong>tên đăng nhập</strong> và <strong>mật khẩu</strong> được cấp, bấm <B primary>Đăng nhập</B>.</li>
            <li>
              Để đổi mật khẩu: bấm nút <strong>chìa khoá</strong> cạnh tên của mình ở góc dưới menu bên trái. Nút bên cạnh là <strong>Đăng xuất</strong>.
            </li>
            <li>Quên mật khẩu: báo quản trị hệ thống (cán bộ CNTT) để được cấp lại.</li>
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
              <strong>Thanh bên trái</strong> có sẵn các mục hay dùng kèm <strong>số đếm</strong>: chuyên viên thấy Việc mới, Đang làm, Quá hạn, Chờ phê duyệt,
              Đã hoàn thành; lãnh đạo thấy Chờ phê duyệt, Đề nghị gia hạn, Từ chối tiếp nhận, Quá hạn, Đang theo dõi, Tất cả công việc, Văn bản đến. Số màu
              đỏ là việc quá hạn, màu vàng là việc cần mình xử lý. Biểu tượng <strong>chuông</strong> ở góc trên báo mọi thông báo chung. Trên điện thoại:
              bấm nút ba gạch ở góc trên để mở thanh bên.
            </li>
            <li>
              Trang <strong>tự cập nhật</strong> khoảng 20 giây một lần (chữ "Đã đồng bộ" có chấm xanh ở thanh trên): không cần bấm tải lại để thấy việc mới hay kết quả mới.
            </li>
            <li>
              <strong>Đồng hồ</strong> ở thanh trên cùng (giờ Việt Nam, thứ, ngày); bấm vào để về Trang chủ.
            </li>
          </ul>
          <h3>Lịch công việc trên Trang chủ</h3>
          <p>
            Trang chủ gói trong một màn hình: hàng ô số liệu ở trên; <strong>lịch tháng</strong> bên trái; bên phải là các việc đến hạn của ngày đang chọn và
            các việc cần xử lý chia theo thẻ (bấm ô số liệu để mở thẻ tương ứng). Mỗi việc nằm trên lịch ở ngày <strong>hạn xử lý</strong>, tô màu: đỏ quá
            hạn, vàng chờ duyệt, xanh dương đang làm, xám chờ nhận, xanh lá hoàn thành. Lãnh đạo xem lịch cả phòng hoặc chọn từng người.
          </p>
        </section>

        <section className="card" id="chuyen-vien">
          <h2>4. Dành cho chuyên viên</h2>

          <h3>4.1. Khi được giao việc</h3>
          <p>Việc mới hiện ở mục <strong>Việc mới được giao</strong> trên Trang chủ. Với mỗi việc, chọn một trong ba nút:</p>
          <ul>
            <li>
              <B primary>Tiếp nhận</B>: nhận việc.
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

          <h3>4.6. Tự ghi nhận việc (được chuyển văn bản qua phần mềm của tỉnh)</h3>
          <p>
            Khi trưởng phòng chuyển văn bản cho đồng chí qua phần mềm văn bản của tỉnh, hãy ghi lại việc đó vào hệ thống để được tính KPI:
          </p>
          <ol className="steps">
            <li>
              Bấm <B primary>Ghi nhận việc</B> ở thanh trên cùng (hoặc ở Trang chủ). Nếu việc có trong danh mục, vào <Link to="/danh-muc">Danh mục sản phẩm</Link>{' '}
              tìm mục tương ứng để điền sẵn.
            </li>
            <li>Nhập tên công việc, số/ký hiệu văn bản ở phần nội dung, hạn xử lý và chọn mức độ N1–N5.</li>
            <li>
              Bấm <B primary>Ghi nhận việc</B>. Việc chuyển ngay sang "Đang thực hiện"; lãnh đạo nhận được thông báo và có thể điều chỉnh hạn, mức độ nếu chưa phù hợp.
            </li>
            <li>
              Làm xong thì <B primary>Gửi báo cáo kết quả</B>; lãnh đạo phê duyệt thì việc mới được tính vào KPI.
            </li>
          </ol>
        </section>

        <section className="card" id="lanh-dao">
          <h2>5. Dành cho lãnh đạo phòng (trưởng phòng, phó phòng)</h2>

          <h3>5.1. Nhập văn bản đến và chia việc (cách chính)</h3>
          <ol className="steps">
            <li>
              Bấm <B primary>Nhập văn bản</B> ở thanh trên cùng (hoặc vào <Link to="/van-ban">Văn bản đến</Link>).
            </li>
            <li>Nhập số, ký hiệu; ngày ban hành; cơ quan ban hành (Thành uỷ, UBND…); trích yếu; ý kiến chỉ đạo; hạn xử lý chung; đính kèm file văn bản.</li>
            <li>
              Ở phần <strong>Phân công thực hiện</strong>, mỗi dòng là một công việc: nhập nội dung, chọn người thực hiện, hạn (để trống = hạn chung), độ khó. Bấm{' '}
              <B>Thêm dòng công việc</B> để chia cho nhiều người.
            </li>
            <li>
              Bấm <B primary>Lưu văn bản và giao việc</B>. Mọi người được giao nhận thông báo ngay.
            </li>
            <li>
              Mở văn bản để xem <strong>thanh tiến độ</strong> (bao nhiêu việc đã xong, chờ duyệt, quá hạn) và trạng thái từng việc. Cần thêm việc thì bấm{' '}
              <B primary>Giao thêm việc</B>.
            </li>
          </ol>

          <h3>5.1b. Giao việc lẻ (không theo văn bản)</h3>
          <p>Có hai cách:</p>
          <ul>
            <li>
              <strong>Giao việc từ danh mục</strong> (khuyến nghị): vào <Link to="/danh-muc">Danh mục sản phẩm</Link>, tìm công việc, bấm <B>Giao việc</B>. Tên việc,
              mức độ và người phụ trách được điền sẵn.
            </li>
            <li>
              <strong>Tự nhập</strong>: bấm <B>Giao việc lẻ</B> ở Trang chủ hoặc <B primary>Giao việc mới</B> ở đầu các trang danh sách công việc.
            </li>
          </ul>
          <ol className="steps">
            <li>Nhập tên công việc, nội dung yêu cầu, chọn người thực hiện và hạn xử lý.</li>
            <li>Chọn mức độ ưu tiên và mức độ phức tạp N1–N5 (hệ số quy đổi khối lượng khi chấm KPI).</li>
            <li>
              Nhập <strong>số lượng</strong> hồ sơ/sản phẩm nếu giao nhiều cái một lần (mặc định 1).
            </li>
            <li>
              Có người phối hợp: bấm <B>Thêm người phối hợp</B>, nhập tỷ trọng (ví dụ 30%). Mỗi người phối hợp nhận một việc riêng; người chủ trì được phần còn lại,
              tổng không quá 100%.
            </li>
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
              Bấm <B primary>Phê duyệt</B> nếu đạt, hoặc ghi ý kiến rồi bấm <B>Trả lại để chỉnh sửa</B>.
            </li>
          </ol>

          <h3>5.3. Xử lý đề nghị của người thực hiện</h3>
          <p>
            Mục <strong>Đề nghị của người thực hiện</strong> trên Trang chủ gom tất cả:
          </p>
          <ul>
            <li>
              <strong>Đề nghị gia hạn</strong>: bấm <B primary>Đồng ý gia hạn</B> hoặc <B>Không đồng ý…</B> (ghi lý do) ngay tại Trang chủ.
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
              Các mục công việc ở thanh bên (Đang theo dõi, Chờ phê duyệt, Quá hạn, Tất cả công việc…): mỗi mục là một danh sách, tìm được theo tên việc và lọc theo người thực hiện.
            </li>
            <li>
              Bảng <strong>Tình hình thực hiện theo người</strong> trên Trang chủ: mỗi người đang có bao nhiêu việc, quá hạn bao nhiêu.
            </li>
          </ul>

          <h3>5.4b. Thống kê bằng biểu đồ</h3>
          <p>
            Mục <Link to="/thong-ke">Thống kê</Link> (nhóm được bật quyền "Xem thống kê", mặc định là lãnh đạo) cho xem nhanh theo năm hoặc theo quý: số việc giao
            và hoàn thành từng tháng, tỷ lệ đúng hạn, tiến độ và điểm KPI của từng người, việc theo lĩnh vực. Rê chuột vào biểu đồ để xem số; bấm{' '}
            <B>Xem bảng số liệu</B> dưới mỗi biểu đồ để xem dạng bảng; bấm tên một người để mở bảng KPI của người đó.
          </p>

          <h3>5.5. Đánh giá KPI</h3>
          <ol className="steps">
            <li>
              <strong>Khi phê duyệt kết quả</strong>: ghi số lượng hoàn thành (chỉ tính sản phẩm đạt) và chấm <strong>D – trách nhiệm, phối hợp</strong>. Điểm B (chất
              lượng) và C (tiến độ) hệ thống tự tính theo số lần trả lại và số ngày chậm; muốn điều chỉnh thì đánh dấu "Điều chỉnh điểm B, C" và ghi lý do.
            </li>
            <li>
              Vào <Link to="/kpi">Đánh giá KPI</Link>, chọn quý. Mỗi người một dòng: A, B, C, D, KPI và điểm (tối đa 70). Bấm vào tên một người để xem từng
              công việc tạo nên số điểm đó.
            </li>
            <li>
              Bấm <B>Tải Excel</B> trong phần chi tiết của từng người, hoặc <B>Tải bảng tổng hợp (CSV)</B> cho cả phòng.
            </li>
            <li>
              Sửa số lượng, mức độ, tỷ trọng của một việc (kể cả đã hoàn thành): mở việc, bấm <B>Sửa thông tin KPI</B>. Kỳ đã chốt thì không sửa được.
            </li>
            <li>
              Trưởng phòng bấm <B primary>Chốt số liệu kỳ</B> khi kỳ đã kết thúc; số liệu kỳ đã chốt không thay đổi về sau.
            </li>
          </ol>
        </section>

        <section className="card" id="quan-tri">
          <h2>6. Dành cho quản trị hệ thống</h2>
          <p>Tài khoản quản trị dùng được mọi chức năng của lãnh đạo (giao việc, sửa, phê duyệt, chốt KPI…) để hỗ trợ trưởng phòng. Mọi thao tác đều ghi tên người làm trong mục Quá trình xử lý của công việc.</p>
          <h3>6.1. Quản lý tài khoản</h3>
          <ol className="steps">
            <li>
              Vào <strong>Quản lý tài khoản</strong>, bấm <B primary>Thêm tài khoản</B>.
            </li>
            <li>Nhập họ tên, tên đăng nhập (chữ không dấu, viết liền, ví dụ: nguyenvana), chọn nhóm quyền (Lãnh đạo hoặc Chuyên viên) và ghi chức vụ.</li>
            <li>Hệ thống hiện mật khẩu ban đầu; báo cho người dùng tên đăng nhập và mật khẩu này.</li>
            <li>
              Người nghỉ việc: bấm <B>Sửa</B>, bỏ chọn "Đang hoạt động" để khoá tài khoản.
            </li>
          </ol>
          <h3>6.2. Phân quyền</h3>
          <p>
            Vào <Link to="/phan-quyen">Phân quyền</Link>: tick bật/tắt từng chức năng cho nhóm Lãnh đạo và nhóm Chuyên viên (giao việc, tự ghi nhận việc, nhập văn bản,
            phê duyệt, xem cả phòng, xem KPI cả phòng, chốt KPI, quản lý danh mục), rồi bấm <B primary>Lưu phân quyền</B>. Có hiệu lực ngay.
          </p>
          <h3>6.3. Danh mục sản phẩm</h3>
          <p>
            Vào <Link to="/danh-muc">Danh mục sản phẩm</Link>: bấm <B primary>Thêm mục</B> để thêm công việc mới vào danh mục, hoặc <B>Sửa</B> ở từng mục để cập nhật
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
              Lấy ý tưởng từ <strong>Bộ tiêu chí đánh giá theo vị trí việc làm</strong> nhưng chấm chung một bảng: tối đa <strong>70 điểm</strong> kết quả nhiệm
              vụ, kỳ đánh giá là quý.
            </li>
            <li>
              <strong>Khối lượng</strong> của một việc = số lượng × hệ số mức độ (N1 = 0,8; N2 = 1,0; N3 = 1,2; N4 = 1,5; N5 = 1,8) × tỷ trọng (chủ trì/phối hợp).
            </li>
            <li>
              Mỗi việc đã xong có <strong>B</strong> – chất lượng (đạt ngay 100; trả lại 1 lần 95; 2 lần 85; từ 3 lần 70), <strong>C</strong> – tiến độ (đúng hạn
              100; chậm 1–2 ngày 95; 3–5 ngày 85; 6–10 ngày 70; trên 10 ngày 50), <strong>D</strong> – trách nhiệm (lãnh đạo chấm).
            </li>
            <li>
              <strong>A</strong> = khối lượng hoàn thành ÷ khối lượng giao. B, C, D là trung bình của các việc (việc nặng ảnh hưởng nhiều hơn).{' '}
              <strong>KPI</strong> = (A + B + C + D) ÷ 4; <strong>điểm</strong> = KPI × 70 ÷ 100.
            </li>
            <li>30 điểm tiêu chí chung (phẩm chất, đạo đức…) do cá nhân tự đánh giá, sẽ bổ sung ở giai đoạn sau.</li>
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
