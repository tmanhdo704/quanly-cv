import { Link } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { StatusBadge } from '../components/ui.jsx';
import { ROLE_LABELS } from '../labels.js';

// Hướng dẫn viết lại 12/2026 theo cách làm hiện nay: làm việc trên DNIS, tiện ích của lãnh đạo tự đồng bộ sang phần mềm.
// Cập nhật 14/12/2026: chuyên viên đề nghị ghi nhận việc (lãnh đạo duyệt), việc phối hợp theo chủ trì, thông báo Zalo.

const B = ({ children, primary }) => <span className={`ui-btn ${primary ? 'primary' : ''}`}>{children}</span>;

const SECTIONS = [
  ['cach-lam', 'Cách làm việc với phần mềm'],
  ['dang-nhap', 'Đăng nhập, màn hình chính'],
  ['lanh-dao', 'Dành cho lãnh đạo'],
  ['chuyen-vien', 'Dành cho chuyên viên'],
  ['danh-gia', 'Thống kê, đánh giá, xếp loại'],
  ['quan-tri', 'Dành cho quản trị hệ thống'],
  ['trang-thai', 'Ý nghĩa các trạng thái'],
  ['kpi', 'Điểm đánh giá được tính thế nào'],
  ['hoi-dap', 'Câu hỏi thường gặp'],
];

const STATUS_ROWS = [
  ['tao', 'Lãnh đạo đã soạn công việc nhưng chưa giao.'],
  ['de_nghi', 'Chuyên viên đề nghị ghi nhận việc lãnh đạo giao trực tiếp, chờ lãnh đạo duyệt. Chưa tính vào đánh giá.'],
  ['dang_lam', 'Đang thực hiện. Lãnh đạo giao là việc vào thẳng trạng thái này, không phải bấm tiếp nhận.'],
  ['nop', 'Đã gửi báo cáo kết quả, hoặc đã bấm Đã xem, chờ lãnh đạo phê duyệt.'],
  ['tra_lai', 'Lãnh đạo trả lại báo cáo, người thực hiện sửa rồi báo cáo lại.'],
  ['hoan_thanh', 'Lãnh đạo đã Phê duyệt báo cáo kết quả trên Rõ Việc, hoặc đã duyệt là việc chỉ cần xem (mục Đã xem, không tính vào đánh giá).'],
  ['huy', 'Đã huỷ, không tính vào đánh giá (việc đã chuyển giao vẫn tính vào khối lượng giao của người cũ).'],
];

/** Bảng "làm gì trên DNIS → phần mềm tự ghi gì". */
const AUTO_ROWS = [
  ['Văn bản đến vào hộp "Văn bản Cá nhân chờ xử lý" của lãnh đạo', 'Văn bản đến, mục Chờ xử lý'],
  ['Lãnh đạo Chuyển xử lý cho người trong phòng', 'Giao việc cho người đó (hạn theo DNIS hoặc theo văn bản)'],
  ['Lãnh đạo chuyển, chọn "Chỉ để biết"', 'Không thành việc, không lưu vào Rõ Việc'],
  ['Lãnh đạo xử lý xong mà không chuyển cho ai trong phòng (chuyển nơi khác, kết thúc)', 'Văn bản ở mục Không giao việc'],
  ['Chuyên viên Trình dự thảo, lãnh đạo Chuyển văn thư, văn thư Ban hành', 'Ghi mốc ở mục Dự thảo trên DNIS của việc, trạng thái việc không đổi. Khi trình, người thực hiện được nhắc gửi báo cáo'],
  ['Lãnh đạo hoặc văn thư Trả chuyên viên', 'Đếm một lần bị trả; trạng thái việc không đổi'],
];

export default function Guide() {
  const { user, isLeader, isAdmin } = useAuth();
  const startAt = isAdmin ? '#quan-tri' : isLeader ? '#lanh-dao' : '#chuyen-vien';
  const startLabel = isAdmin ? 'Dành cho quản trị hệ thống' : isLeader ? 'Dành cho lãnh đạo' : 'Dành cho chuyên viên';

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
          <h1>Hướng dẫn sử dụng Rõ Việc</h1>
          <p>
            Đồng chí đang đăng nhập với vai trò <strong>{ROLE_LABELS[user.role]}</strong>. Đọc mục <a href="#cach-lam">Cách làm việc với phần mềm</a> trước, rồi đến
            mục <a href={startAt}>{startLabel}</a>.
          </p>
        </div>

        <section className="card" id="cach-lam">
          <h2>1. Cách làm việc với phần mềm</h2>
          <p>
            <strong>Làm việc trên DNIS như thường ngày, phần mềm tự ghi theo.</strong> Máy của lãnh đạo cài <strong>tiện ích DNIS</strong> (một lần). Khi lãnh đạo mở DNIS,
            tiện ích đọc DNIS khoảng <strong>3 phút một lần</strong> và ghi vào phần mềm. Chuyên viên, văn thư không phải cài gì.
          </p>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Làm trên DNIS</th>
                  <th>Phần mềm tự ghi</th>
                </tr>
              </thead>
              <tbody>
                {AUTO_ROWS.map(([dnis, app]) => (
                  <tr key={dnis}>
                    <td>{dnis}</td>
                    <td>{app}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>Trong phần mềm chỉ còn làm những việc DNIS không có:</p>
          <ul>
            <li>
              Lãnh đạo <strong>giao nhiệm vụ</strong> không có văn bản trên DNIS; chuyên viên <strong>đề nghị ghi nhận việc</strong> lãnh đạo giao trực tiếp (lãnh đạo duyệt mới lưu).
            </li>
            <li>
              <strong>Báo cáo kết quả</strong> và <strong>phê duyệt</strong> mọi việc, kể cả việc từ DNIS.
            </li>
            <li>Xem tiến độ, thống kê, đánh giá, xếp loại; chấm tiêu chí chung.</li>
          </ul>
          <p className="alert alert-info">
            Việc đã giao là phải làm, hạn giao đủ dài: phần mềm <strong>không có</strong> từ chối tiếp nhận, đề nghị gia hạn hay mục quá hạn. Thấy việc chưa hợp lý thì báo trực tiếp lãnh đạo để{' '}
            sửa hạn, nội dung hoặc chuyển giao.
          </p>
        </section>

        <section className="card" id="dang-nhap">
          <h2>2. Đăng nhập, màn hình chính</h2>
          <ul>
            <li>
              Nhập <strong>tên đăng nhập</strong> và <strong>mật khẩu</strong> được cấp, bấm <B primary>Đăng nhập</B>. Quên mật khẩu: báo quản trị hệ thống.
            </li>
            <li>
              Bấm <strong>tên mình</strong> ở góc trên bên phải để mở Trang cá nhân (đánh giá, danh mục, giao diện sáng/tối, đổi mật khẩu; lãnh đạo cài tiện ích DNIS ở đây). Biểu tượng <strong>chuông</strong>{' '}
              là thông báo.
            </li>
            <li>
              <strong>Nhận mọi thông báo qua Zalo</strong> (giao việc, nhắc hạn, duyệt, trả lại, trao đổi; nên làm, để không bỏ sót việc): bấm <strong>chuông</strong> (<Link to="/thong-bao">Thông báo</Link>), ở khung{' '}
              <strong>Nhận tin Zalo</strong> bấm <B primary>Lấy mã kết nối</B>, gửi mã 6 số cho bot Zalo của phần mềm. Bot trả lời "Đã kết nối" là xong. Việc sắp đến hạn được nhắc lúc <strong>7 giờ sáng</strong>{' '}
              hôm trước và đúng ngày hạn.
            </li>
            <li>
              <strong>Menu bên trái</strong> của lãnh đạo: Văn bản đến, Giao nhiệm vụ, Chờ phê duyệt, Đang thực hiện, Tất cả công việc. <strong>Thanh trên cùng</strong> của lãnh đạo có Thống kê (gồm Đánh giá, xếp loại) và Quản lý cá
              nhân (việc của từng người); trên điện thoại hai mục này nằm trong menu <strong>Thêm</strong>. Mục Đang thực hiện có hàng nút tên từng chuyên viên kèm số việc, bấm tên để xem việc người đó đang làm. Của chuyên viên: Đang làm, Chờ phê duyệt, Đã hoàn thành, Đã xem, Lưu trữ. <Link to="/ca-nhan">Trang cá nhân</Link> có Đánh giá
              của tôi, Danh mục. Hướng dẫn sử dụng, Liên hệ ở cuối menu. Số màu vàng là việc cần mình xử lý.
            </li>
            <li>
              <strong>Trang chủ</strong>: câu tóm tắt còn bao nhiêu việc, lịch tháng (mỗi việc nằm ở ngày hạn xử lý), các thẻ việc cần xử lý. Lãnh đạo: thẻ đầu tiên là
              Văn bản đến, rồi Chờ duyệt, Ý kiến, Dự thảo chờ gắn, Theo người.
            </li>
            <li>Trang tự cập nhật, không cần tải lại. Bấm logo Rõ Việc để về Trang chủ. Dùng được trên điện thoại (thanh dưới đáy, "Thêm" để mở menu).</li>
          </ul>
        </section>

        <section className="card" id="lanh-dao">
          <h2>3. Dành cho lãnh đạo</h2>

          <h3>3.1. Cài tiện ích DNIS (làm một lần, khoảng 5 phút)</h3>
          <p>Cài trên máy tính lãnh đạo dùng DNIS hằng ngày, trình duyệt Chrome. Chuyên viên, văn thư không phải cài.</p>
          <p>
            <strong>Bước A. Tải và cài vào Chrome</strong>
          </p>
          <ol className="steps">
            <li>
              Vào <Link to="/ca-nhan">Trang cá nhân</Link> (bấm tên mình ở góc trên bên phải) → mục <strong>Tiện ích DNIS</strong> → bấm <B>Tải tiện ích</B>.
            </li>
            <li>
              Mở thư mục <strong>Tải về</strong>, bấm đúp file <strong>tien-ich-dnis.zip</strong> để giải nén, được thư mục <strong>tien-ich-dnis</strong>. Chuyển thư mục
              này vào chỗ cố định, ví dụ thư mục <strong>Tài liệu</strong>. Không xoá, không đổi tên thư mục này về sau.
            </li>
            <li>
              Trong Chrome, gõ vào ô địa chỉ <code>chrome://extensions</code> rồi Enter.
            </li>
            <li>
              Bật <strong>Chế độ dành cho nhà phát triển</strong> (công tắc ở góc trên bên phải).
            </li>
            <li>
              Bấm <strong>Tải tiện ích đã giải nén</strong>, chọn thư mục <strong>tien-ich-dnis</strong> vừa chuyển.
            </li>
            <li>
              Bấm biểu tượng <strong>mảnh ghép</strong> trên thanh công cụ Chrome, bấm ghim ở dòng <strong>Rõ Việc – DNIS</strong> (bản cũ tên Quản lý công việc – DNIS) để biểu tượng luôn hiện.
            </li>
          </ol>
          <p>
            <strong>Bước B. Kết nối với tài khoản của mình</strong>
          </p>
          <ol className="steps">
            <li>
              Mở DNIS, đăng nhập <strong>đúng tài khoản DNIS của mình</strong>, tải lại trang (⌘R hoặc F5).
            </li>
            <li>
              Ở <Link to="/ca-nhan">Trang cá nhân</Link> → <strong>Tiện ích DNIS</strong>, bấm <B primary>Tạo mã kết nối</B> → <B>Sao chép mã</B>. Mã chỉ hiện một lần,
              không gửi cho người khác.
            </li>
            <li>
              Bấm biểu tượng tiện ích → <strong>Kết nối tài khoản DNIS</strong> → dán mã → <strong>Kết nối</strong>. Tiện ích hiện tên trên DNIS và tên trong phần mềm:
              đúng là một người thì bấm <strong>Đúng, kết nối</strong>.
            </li>
            <li>
              Kiểm tra: bấm biểu tượng tiện ích → <strong>Đồng bộ ngay</strong>, rồi mở <Link to="/van-ban">Văn bản đến</Link> trong phần mềm thấy văn bản trên DNIS là
              được. Trang cá nhân cũng ghi lần gần nhất tiện ích gửi dữ liệu.
            </li>
          </ol>
          <p>
            <strong>Hằng ngày:</strong> chỉ cần <strong>mở DNIS trên máy này</strong> (để tab DNIS mở). Tiện ích tự đồng bộ khoảng 3 phút một lần; muốn ghi ngay thì bấm
            biểu tượng tiện ích → <strong>Đồng bộ ngay</strong>.
          </p>
          <p>
            <strong>Cập nhật bản mới</strong> (khi được báo; số phiên bản xem ở cuối cửa sổ tiện ích): tải lại <strong>tien-ich-dnis.zip</strong>, giải nén, chép đè vào{' '}
            <strong>đúng thư mục tien-ich-dnis cũ</strong>, rồi vào <code>chrome://extensions</code> bấm nút tải lại (↻) ở thẻ <strong>Rõ Việc – DNIS</strong> (bản cũ tên Quản lý công việc – DNIS).
            Giữ đúng thư mục cũ thì không phải kết nối lại.
          </p>
          <p className="muted small">
            Không ai phải cung cấp mật khẩu DNIS: tiện ích dùng phiên đăng nhập DNIS sẵn có trên máy, chỉ đọc, không bấm nút nghiệp vụ nào trên DNIS. Tiện ích chỉ gửi dữ
            liệu khi DNIS đăng nhập đúng tài khoản đã kết nối (máy dùng chung, đăng nhập nhờ thì không gửi gì). Biểu tượng có dấu <strong>"!" đỏ</strong> là DNIS đã hết
            phiên: đăng nhập lại DNIS, tải lại trang. Đổi máy hoặc lộ mã thì bấm <strong>Tạo mã mới</strong> (mã cũ hết hiệu lực) hoặc <strong>Thu hồi mã</strong>.
          </p>

          <h3>3.2. Văn bản đến: xử lý trên DNIS</h3>
          <ol className="steps">
            <li>
              Văn bản mới hiện ở <Link to="/van-ban">Văn bản đến</Link> → <strong>Chờ xử lý</strong> (giống hộp chờ xử lý trên DNIS).
            </li>
            <li>
              Trên DNIS, mở văn bản, bấm <strong>Chuyển xử lý</strong> như thường lệ. Tiện ích hiện bảng <strong>Gợi ý giao việc</strong> (người, hạn); bấm{' '}
              <strong>Điền vào DNIS</strong> nếu muốn điền sẵn, kiểm tra rồi tự bấm <strong>Chuyển</strong>.
            </li>
            <li>
              Sau lần đồng bộ kế tiếp, mỗi người nhận <strong>xử lý chính</strong> hoặc <strong>phối hợp</strong> có một việc. Người chỉ để biết thì không thành việc. Hạn
              lấy theo ô Hạn xử lý trên DNIS, không có thì theo văn bản; cả hai đều không có thì là <strong>hạn tạm</strong> 7 ngày, lãnh đạo xác nhận hoặc đặt lại trong
              trang việc.
            </li>
            <li>
              Người <strong>phối hợp</strong> lấy theo các ô đã tích lúc chuyển. Người phối hợp không trình riêng: việc phối hợp <strong>tự hoàn thành</strong> khi việc
              của người xử lý chính được phê duyệt trên Rõ Việc, đúng hạn hay chậm theo người xử lý chính.
            </li>
            <li>
              Văn bản lãnh đạo chuyển nơi khác hay kết thúc mà không chuyển cho ai trong phòng: tự sang mục <strong>Không giao việc</strong>. Chọn "Chỉ để biết": phần mềm không lưu văn bản đó.{' '}
              Cả hai không tính KPI.
            </li>
            <li>
              Văn bản lãnh đạo <strong>tự thực hiện hoặc tham mưu</strong>: mở văn bản, bấm <B>Giao việc</B>, ở ô Người thực hiện chọn <strong>Tôi tự làm</strong>. Việc vào mục{' '}
              <strong>Việc của tôi</strong>; làm xong bấm <B primary>Báo cáo và hoàn thành</B> là việc hoàn thành luôn, không qua phê duyệt.
            </li>
          </ol>

          <h3>3.3. Duyệt kết quả</h3>
          <ul>
            <li>
              Trình ký, chuyển văn thư trên DNIS <strong>không</strong> làm việc hoàn thành. Chuyên viên gửi báo cáo kết quả trên Rõ Việc, việc sang <StatusBadge status="nop" />;
              lãnh đạo mở việc, bấm <B primary>Phê duyệt</B> hoặc <B>Trả lại để chỉnh sửa</B>.
            </li>
            <li>
              Dự thảo phần mềm chưa biết thuộc việc nào hiện ở thẻ <strong>Dự thảo chờ gắn</strong> trên Trang chủ: chọn việc rồi bấm <B primary>Gắn</B>; dự thảo tự làm,
              không ai giao thì bấm <B>Là tham mưu</B> (tạo việc Tham mưu, được cộng điểm); không cần theo dõi thì bấm <B>Không theo dõi</B>.
            </li>
            <li>
              Mỗi lần bị trả trên DNIS (lãnh đạo hoặc văn thư) đều được đếm ở mục <strong>Các lần bị trả</strong> của việc và cột Bị trả của bảng điểm, hiện{' '}
              <strong>chưa trừ điểm</strong>. Nhắc văn thư: khi Trả chuyên viên trên DNIS phải <strong>đổi đúng người soạn</strong> (DNIS chọn sẵn người đầu danh sách);
              trả nhầm người thì phần mềm không tính lần bị trả cho người soạn.
            </li>
            <li>
              Bấm <strong>tên file</strong> trong báo cáo để xem ngay, không phải tải về: PDF, ảnh, Word (.docx), Excel (.xlsx). File đời cũ (.doc, .xls), PowerPoint, file nén thì phải
              tải về để mở.
            </li>
            <li>
              Chuyên viên bấm <strong>Đã xem</strong> (việc chỉ cần xem, không phải nộp gì) thì việc cũng vào Chờ phê duyệt. Đúng thì bấm <B primary>Duyệt: không phải nộp</B>: việc
              xong, vào mục Đã xem, không tính vào đánh giá. Không đúng thì chọn <strong>sản phẩm cần nộp</strong> (báo cáo, công văn, kế hoạch…) rồi bấm <B>Yêu cầu nộp</B>: việc trở về Đang
              thực hiện, không tính là bị trả.
            </li>
          </ul>

          <h3>3.4. Giao nhiệm vụ không có văn bản trên DNIS</h3>
          <ol className="steps">
            <li>
              Bấm <B primary>Giao nhiệm vụ</B> ở menu bên trái. Nên vào <Link to="/danh-muc">Danh mục</Link>, tìm công việc, bấm <B>Giao việc</B>: tên việc, nhóm N1–N5, điểm
              chấm được điền sẵn để chấm KPI đúng mức.
            </li>
            <li>Nhập tên, nội dung, người thực hiện, hạn xử lý. Có người phối hợp thì thêm và ghi tỷ trọng (người chủ trì được phần còn lại).</li>
            <li>
              Người chủ trì chịu trách nhiệm về kết quả. Người phối hợp không phải báo cáo: việc phối hợp tự hoàn thành khi việc chủ trì được duyệt (đúng hạn hay chậm theo
              chủ trì), chủ trì bị trả lại thì mở lại, chủ trì bị huỷ thì huỷ theo.
            </li>
            <li>
              Bấm <B primary>Giao việc</B>. Người nhận được thông báo ngay (cả qua Zalo nếu đã kết nối). Việc này chuyên viên báo cáo kết quả trong phần mềm; lãnh đạo bấm <B primary>Phê duyệt</B> hoặc
              ghi ý kiến rồi bấm <B>Trả lại để chỉnh sửa</B> (chọn sai sót lớn: trừ 25% chất lượng, hay chỉnh sửa nhỏ: không trừ).
            </li>
          </ol>
          <p>
            <strong>Việc chuyên viên đề nghị:</strong> việc lãnh đạo giao trực tiếp, giao riêng mà chưa nhập vào phần mềm, chuyên viên tự gửi đề nghị. Đề nghị hiện ở mục{' '}
            <strong>Chờ duyệt</strong> (có thông báo, cả qua Zalo). Mở việc, cần thì <B>Sửa thông tin</B> (hạn, nhóm, điểm), rồi bấm <B primary>Duyệt</B>: việc được lưu, vào
            Đang thực hiện. Không đúng thì bấm <B>Không duyệt</B> và ghi lý do: việc không được lưu, không tính vào đánh giá.
          </p>

          <h3>3.5. Khi phần mềm chưa ghi (đồng bộ lỗi)</h3>
          <p>
            Đã làm trên DNIS mà sau 5–10 phút phần mềm vẫn chưa ghi: trước hết bấm <strong>Đồng bộ ngay</strong> ở tiện ích. Vẫn chưa được thì ghi tay ở trang việc (Phê
            duyệt, Trả lại) hoặc trang văn bản (Giao việc). Phần mềm hỏi lại <strong>"đã làm trên DNIS chưa"</strong> trước khi ghi; ghi tay rồi thì lần
            đồng bộ sau không ghi trùng.
          </p>

          <h3>3.6. Văn bản không có trên DNIS</h3>
          <p>
            Bản giấy, email…: vào <Link to="/van-ban">Văn bản đến</Link>, bấm <B>Nhập thủ công</B>, nhập thông tin, đính kèm file, chia việc rồi bấm{' '}
            <B primary>Lưu văn bản và giao việc</B>.
          </p>

          <h3>3.7. Theo dõi</h3>
          <ul>
            <li>
              <strong>Đang thực hiện</strong>: mọi việc đã giao chưa xong. <strong>Chờ phê duyệt</strong>: việc đã trình, đã báo cáo, và việc chuyên viên đề nghị chờ duyệt. Mỗi danh sách tìm được theo tên việc,
              lọc theo người.
            </li>
            <li>
              Mở một văn bản đến để xem thanh tiến độ và trạng thái từng việc. Thẻ <strong>Theo người</strong> ở Trang chủ: mỗi người đang có bao nhiêu việc.
            </li>
            <li>
              Việc không muốn thấy ở mục đang làm: bấm nút <strong>Lưu trữ</strong> ở đầu dòng. Việc chuyển sang mục <strong>Lưu trữ</strong> của riêng mình, lấy lại được;
              trạng thái, hạn và đánh giá không đổi.
            </li>
            <li>
              Người đang làm không hoàn thành được: mở việc, bấm <B>Chuyển giao…</B>. Việc không còn cần làm: <B>Huỷ công việc</B> (ghi lý do).
            </li>
          </ul>
        </section>

        <section className="card" id="chuyen-vien">
          <h2>4. Dành cho chuyên viên</h2>
          <p>
            Việc có văn bản trên DNIS thì soạn, trình ký trên DNIS như thường, <strong>làm xong phải vào Rõ Việc gửi báo cáo kết quả</strong> và chờ lãnh đạo phê duyệt mới
            tính là hoàn thành. Ngoài ra dùng phần mềm để nhận việc lãnh đạo giao trực tiếp, ghi nhận việc đột xuất và xem, tự chấm <strong>đánh giá</strong>.
          </p>

          <h3>4.1. Việc có văn bản trên DNIS</h3>
          <ol className="steps">
            <li>
              Lãnh đạo chuyển văn bản trên DNIS: phần mềm tự ghi việc cho đồng chí ở mục <strong>Đang làm</strong>.
            </li>
            <li>
              Soạn dự thảo văn bản đi trên DNIS. Khi soạn, ở mục <strong>Văn bản liên quan</strong> bấm <strong>+ Thêm</strong> và chọn văn bản đến được giao (hoặc soạn
              bằng nút trả lời văn bản đến): phần mềm nhờ đó tự biết dự thảo thuộc việc nào.
            </li>
            <li>
              <strong>Trình</strong> lãnh đạo trên DNIS. Bị trả thì sửa rồi trình lại trên DNIS.
            </li>
            <li>
              Làm xong: mở việc trong Rõ Việc, nhập nội dung hoặc đính kèm file, bấm <B primary>Gửi báo cáo kết quả</B>. Lãnh đạo phê duyệt thì việc mới hoàn thành; đúng hạn
              hay chậm tính theo lúc gửi báo cáo.
            </li>
          </ol>
          <p>
            Được giao <strong>phối hợp</strong>: làm phần của mình và gửi cho người chủ trì (người xử lý chính). Đồng chí không phải trình, không phải báo cáo: việc phối hợp
            tự hoàn thành khi việc chủ trì được duyệt; chủ trì bị trả lại thì việc phối hợp mở lại. Chỉ cần xem, không phải làm phần nào thì bấm <strong>Đã xem</strong> (mục 4.4).
          </p>

          <h3>4.2. Việc lãnh đạo giao trực tiếp, việc đột xuất (không có trên DNIS)</h3>
          <ol className="steps">
            <li>
              Lãnh đạo giao miệng, giao riêng mà chưa nhập vào phần mềm: bấm <B primary>Ghi nhận việc</B> ở Trang chủ hoặc trang Đang làm. Nhập tên việc, hạn xử lý; ở phần nội dung ghi
              rõ lãnh đạo nào giao, giao ngày nào. Việc có trong <Link to="/danh-muc">Danh mục</Link> thì bấm <B>Ghi nhận việc</B> ngay ở mục đó để có sẵn nhóm, điểm. Bấm <B primary>Gửi đề nghị</B>.
            </li>
            <li>
              Đề nghị nằm ở mục <strong>Chờ phê duyệt</strong> tới khi lãnh đạo duyệt. Được duyệt thì việc vào <strong>Đang làm</strong>; không được duyệt thì có thông báo
              kèm lý do và nằm ở mục <strong>Đã huỷ, không duyệt</strong>.
            </li>
            <li>
              Làm xong: mở việc, ở mục <strong>Báo cáo kết quả thực hiện</strong> nhập tóm tắt, đính kèm văn bản, bấm <B primary>Gửi báo cáo kết quả</B>. Lãnh đạo phê
              duyệt thì việc mới được tính vào đánh giá.
            </li>
          </ol>

          <h3>4.3. Nhiệm vụ lãnh đạo giao trong phần mềm</h3>
          <p>
            Việc vào thẳng mục <strong>Đang làm</strong> (có thông báo), không phải bấm tiếp nhận. Người phối hợp không phải báo cáo, chỉ cần xem thì bấm <strong>Đã xem</strong>. Làm xong thì báo cáo kết
            quả như việc đột xuất. Bị trả lại thì đọc ý kiến, sửa rồi gửi lại ở mục Báo cáo lại kết quả.
          </p>

          <h3>4.4. Việc chỉ cần xem</h3>
          <p>
            Việc chỉ cần đọc để biết, không phải nộp gì: ở mục Đang làm bấm nút <strong>Đã xem</strong> (trên nút Lưu trữ, đầu dòng). Lãnh đạo duyệt thì việc xong, nằm ở mục{' '}
            <strong>Đã xem</strong> và không tính vào đánh giá. Lãnh đạo thấy phải nộp thì việc trở lại Đang làm, ghi rõ <strong>cần nộp</strong> văn bản gì; khi đó gửi báo cáo kết quả như thường.
            Việc <strong>phối hợp</strong> cũng bấm được; nếu lãnh đạo yêu cầu nộp thì gửi cho người xử lý chính, việc hoàn thành theo người xử lý chính.
          </p>

          <h3>4.5. Đánh giá</h3>
          <p>
            Vào <Link to="/kpi">Đánh giá của tôi</Link> để xem điểm từng quý, tự chấm và tự nhận xét <strong>tiêu chí chung</strong>.
          </p>
        </section>

        <section className="card" id="danh-gia">
          <h2>5. Thống kê, đánh giá, xếp loại</h2>
          <ul>
            <li>
              <Link to="/thong-ke">Thống kê</Link> ở thanh trên cùng (người có quyền xem thống kê, mặc định là lãnh đạo; quản trị mở ở menu trái): hàng thẻ đầu trang chuyển giữa <strong>Thống kê chung</strong> và{' '}
              <strong>Đánh giá, xếp loại</strong>. Thống kê xem theo năm hoặc quý: việc giao, hoàn thành, tỷ lệ đúng hạn, điểm từng người.
            </li>
            <li>
              <Link to="/kpi">Đánh giá, xếp loại</Link> → <strong>Theo quý</strong>: mỗi người một dòng (tiêu chí chung /30, a, b, c, kết quả /70, tổng /100). Bấm tên để
              xem chi tiết từng việc.
            </li>
            <li>
              <strong>Tiêu chí chung</strong>: chuyên viên tự chấm, tự nhận xét; lãnh đạo thêm mức trừ có minh chứng, nhận xét rồi bấm <B primary>Lưu và xác nhận</B>.
            </li>
            <li>
              Khi <strong>phê duyệt</strong> trong phần mềm: báo cáo sau hạn vì nguyên nhân khách quan thì đánh dấu và ghi rõ để không bị trừ tiến độ.
            </li>
            <li>
              Tải <B>Phiếu đánh giá (Excel)</B> từng người, <B>Bảng tổng hợp (Excel)</B> cả phòng. Trưởng phòng bấm <B primary>Chốt số liệu kỳ</B> trước ngày làm việc thứ
              5 của tháng đầu quý sau (quên thì hệ thống tự chốt ngày 10).
            </li>
            <li>
              Cuối năm, thẻ <strong>Xếp loại năm</strong>: điểm trung bình các quý, mức đề xuất (tỷ lệ Hoàn thành xuất sắc không quá 20%). Lãnh đạo chọn mức chính thức, tải
              Mẫu 02. Thẻ <strong>Tập thể phòng</strong>: phiếu tự đánh giá của phòng.
            </li>
            <li>
              Đơn vị sự nghiệp (viên chức): chấm <strong>phiếu hằng quý</strong>, cuối năm lấy trung bình các quý để xếp loại, theo Quy chế của đơn vị, trên cùng trang Đánh giá, xếp loại.
            </li>
          </ul>
        </section>

        <section className="card" id="quan-tri">
          <h2>6. Dành cho quản trị hệ thống</h2>
          <p>Quản trị hệ thống bảo trì phần mềm, xem và sửa giúp khi lãnh đạo thao tác sai; <strong>không phê duyệt</strong> kết quả công việc, không duyệt đề nghị ghi nhận việc. Mọi thao tác đều ghi tên người làm trong Quá trình xử lý của công việc.</p>
          <ul>
            <li>
              <strong>Quản lý tài khoản</strong>: <B primary>Thêm tài khoản</B>, chọn cơ quan, đơn vị, nhập họ tên, tên đăng nhập, nhóm quyền (Lãnh đạo hoặc Chuyên viên),
              chức vụ. Ô <strong>Tên đăng nhập DNIS</strong> thường tự ghép theo họ tên; tên trên DNIS khác thì sửa cho đúng để tiện ích nhận đúng người. Người nghỉ việc:{' '}
              <B>Sửa</B>, bỏ chọn "Đang hoạt động".
            </li>
            <li>
              <strong>Cơ quan, đơn vị</strong> (cuối trang Quản lý tài khoản): thêm, đổi tên, tạm ẩn; chọn loại đánh giá công chức (NĐ 335, theo quý) hoặc viên chức (phiếu
              năm). Ô đầu trang để chọn đơn vị đang hỗ trợ.
            </li>
            <li>
              <Link to="/phan-quyen">Phân quyền</Link>: bật/tắt từng chức năng cho nhóm Lãnh đạo, nhóm Chuyên viên, bấm <B primary>Lưu phân quyền</B>.
            </li>
            <li>
              <Link to="/danh-muc">Danh mục</Link>: thêm, sửa công việc trong danh mục (nhóm, điểm chấm, người thực hiện). Xoá mục không ảnh hưởng việc đã giao.
            </li>
          </ul>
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
              </tbody>
            </table>
          </div>
          <p className="muted small">Trình tự thông thường: Đang thực hiện → Chờ phê duyệt → Hoàn thành (hoặc Trả lại → báo cáo lại). Việc chuyên viên đề nghị: Chờ duyệt đề nghị → Đang thực hiện (lãnh đạo duyệt) hoặc Đã huỷ (không duyệt).</p>
        </section>

        <section className="card" id="kpi">
          <h2>8. Điểm đánh giá được tính thế nào</h2>
          <p className="muted small">
            Theo Nghị định 335/2025/NĐ-CP, QĐ 2935/QĐ-UBND ngày 22/9/2026 của UBND TP Đồng Nai và Hướng dẫn đánh giá, xếp loại của UBND xã Lộc Quang.
          </p>
          <ul>
            <li>
              <strong>Tổng điểm (thang 100)</strong> = tiêu chí chung (tối đa 30) + kết quả thực hiện nhiệm vụ (tối đa 70). Kỳ đánh giá là quý; điểm năm là trung bình
              các quý.
            </li>
            <li>Mỗi công việc tính vào kỳ có <strong>hạn xử lý</strong> rơi vào kỳ đó.</li>
            <li>
              <strong>Khối lượng quy đổi</strong> = số lượng × hệ số × tỷ lệ tham gia; <strong>hệ số = điểm chấm ÷ 5</strong>. Việc đột xuất, nhận thêm, tham mưu cộng vào
              khối lượng hoàn thành, không cộng vào khối lượng giao.
            </li>
            <li>
              <strong>a – số lượng</strong> = khối lượng hoàn thành ÷ khối lượng giao. <strong>b – chất lượng</strong>: mỗi lần trả lại do sai sót lớn trừ 25% sản phẩm
              đó. <strong>c – tiến độ</strong>: sản phẩm xong trễ hạn hoặc trễ hạn chưa xong trừ 25% (trừ nguyên nhân khách quan đã xác nhận). Mỗi tỷ lệ tối đa 100%.
            </li>
            <li>
              Công chức: điểm kết quả = (a + b + c) ÷ 3 × 70. Lãnh đạo phòng: (a + b + c + d + đ + e) ÷ 6 × 70. Hợp đồng, người lao động: (chất lượng + tuân thủ + hiệu
              quả) ÷ 3 × 70.
            </li>
            <li>
              <strong>Xếp loại</strong>: từ 90 điểm Hoàn thành xuất sắc; 70 đến dưới 90 Hoàn thành tốt; 50 đến dưới 70 Hoàn thành; dưới 50 Không hoàn thành.
            </li>
          </ul>
          <p>
            Xem đầy đủ ở cuối trang <Link to="/kpi">Đánh giá, xếp loại</Link>, mục <strong>Cách tính điểm</strong>.
          </p>
        </section>

        <section className="card" id="hoi-dap">
          <h2>9. Câu hỏi thường gặp</h2>
          <dl className="faq">
            <dt>Lãnh đạo đã chuyển trên DNIS mà phần mềm chưa có việc?</dt>
            <dd>
              Tiện ích chỉ chạy khi DNIS đang mở trên máy lãnh đạo, khoảng 3 phút một lần. Mở DNIS, bấm biểu tượng tiện ích → Đồng bộ ngay. Biểu tượng có dấu "!" đỏ thì
              đăng nhập lại DNIS, tải lại trang.
            </dd>
            <dt>Lãnh đạo tắt máy, nghỉ vài ngày thì sao?</dt>
            <dd>Lần mở DNIS tiếp theo, tiện ích đọc lại các văn bản, dự thảo đã xử lý trong thời gian đó và ghi bù (có thể mất vài lượt đồng bộ).</dd>
            <dt>Tôi đã trình ký trên DNIS sao việc vẫn Đang thực hiện?</dt>
            <dd>Trình ký không tính là hoàn thành. Mở việc trong Rõ Việc, gửi báo cáo kết quả và chờ lãnh đạo phê duyệt.</dd>
            <dt>Lãnh đạo giao miệng, chưa nhập vào phần mềm thì làm sao để việc được tính?</dt>
            <dd>
              Chuyên viên bấm Ghi nhận việc, ghi rõ lãnh đạo nào giao, giao ngày nào, rồi bấm Gửi đề nghị. Lãnh đạo bấm Duyệt thì việc được lưu và tính vào đánh giá khi
              kết quả được phê duyệt. Đề nghị chưa duyệt hoặc không được duyệt thì không tính.
            </dd>
            <dt>Việc phối hợp của tôi sao không có chỗ báo cáo kết quả?</dt>
            <dd>Người phối hợp không báo cáo riêng: việc tự hoàn thành khi việc chủ trì được duyệt. Phần của mình thì gửi cho người chủ trì. Chỉ cần xem thì bấm Đã xem.</dd>
            <dt>Việc giao nhầm cho tôi thì sao?</dt>
            <dd>Báo trực tiếp lãnh đạo: giao nhầm thì lãnh đạo huỷ rồi giao lại cho đúng người (việc đã huỷ không tính vào đánh giá).</dd>
            <dt>Vì sao tôi không thấy công việc của người khác?</dt>
            <dd>Chuyên viên chỉ thấy việc được giao cho mình. Lãnh đạo thấy toàn bộ công việc của phòng.</dd>
          </dl>
        </section>
      </div>
    </div>
  );
}
