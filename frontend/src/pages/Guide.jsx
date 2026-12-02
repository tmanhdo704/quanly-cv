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
  ['kpi', 'Điểm đánh giá được tính thế nào'],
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
  ['huy', 'Công việc bị huỷ, không tính vào đánh giá (trừ việc đã chuyển giao: vẫn tính vào khối lượng giao của người cũ).'],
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
            được ghi lại thời điểm, làm căn cứ <strong>đánh giá, xếp loại chất lượng</strong> theo quý và năm (Nghị định 335/2025/NĐ-CP).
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
                  <td>Nhập văn bản đến, giao việc, phê duyệt kết quả, cho ý kiến gia hạn, theo dõi công việc và kết quả đánh giá cả phòng, chấm tiêu chí chung, xếp loại, chốt kỳ, quản lý danh mục.</td>
                </tr>
                <tr>
                  <td>Chuyên viên</td>
                  <td>Tiếp nhận việc, tự ghi nhận việc được chuyển qua phần mềm khác, báo cáo kết quả, đề nghị gia hạn, xin ý kiến, tự chấm tiêu chí chung và xem kết quả đánh giá của bản thân.</td>
                </tr>
                <tr>
                  <td>Quản trị hệ thống</td>
                  <td>Chuyên viên CNTT của phòng. Có mọi quyền của lãnh đạo để hỗ trợ, sửa giúp trưởng phòng khi thao tác sai; thêm quản lý tài khoản, phân quyền. Không nhận việc, không có trong bảng đánh giá.</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="muted small">Quyền của nhóm Lãnh đạo và nhóm Chuyên viên do quản trị hệ thống bật/tắt ở trang Phân quyền.</p>
          <p className="alert alert-info">
            <strong>Bản thử nghiệm.</strong> Phần mềm đang chạy thử tại UBND xã Lộc Quang; dữ liệu và điểm đánh giá trong phần mềm chưa phải kết quả chính thức. Thấy lỗi
            hoặc chỗ chưa hợp lý, đồng chí báo cho quản trị hệ thống.
          </p>
        </section>

        <section className="card" id="dang-nhap">
          <h2>2. Đăng nhập, đổi mật khẩu</h2>
          <ol className="steps">
            <li>Nhập <strong>tên đăng nhập</strong> và <strong>mật khẩu</strong> được cấp, bấm <B primary>Đăng nhập</B>.</li>
            <li>
              Để xem thông tin tài khoản và đổi mật khẩu: bấm vào <strong>tên của mình</strong> ở góc trên bên phải để mở <strong>Trang cá nhân</strong> (trên điện thoại là biểu tượng hình người). Nút bên cạnh tên là <strong>Đăng xuất</strong>.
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
              <strong>Chuyên viên</strong>: việc mới được giao (có nút tiếp nhận ngay), việc cần chú ý, việc đang thực hiện, điểm quý (tạm tính) của mình.
            </li>
            <li>
              <strong>Lãnh đạo</strong>: văn bản đang xử lý kèm tiến độ, kết quả chờ phê duyệt, đề nghị của người thực hiện, công việc quá hạn, tình hình thực hiện của từng người, điểm trung bình quý của phòng.
            </li>
            <li>
              <strong>Thanh bên trái</strong> có sẵn các mục hay dùng kèm <strong>số đếm</strong>: chuyên viên thấy Việc mới, Đang làm, Quá hạn, Chờ phê duyệt,
              Đã hoàn thành; lãnh đạo thấy Chờ phê duyệt, Đề nghị gia hạn, Từ chối tiếp nhận, Quá hạn, Đang theo dõi, Tất cả công việc, Văn bản đến. Số màu
              đỏ là việc quá hạn, màu vàng là việc cần mình xử lý. Biểu tượng <strong>chuông</strong> ở góc trên bên phải (cạnh tên mình) báo mọi thông báo chung; bấm vào tên mình để mở trang Cá nhân (đổi mật khẩu). Trên điện thoại:
              dùng thanh dưới đáy (Công việc, Đánh giá, Thông báo); bấm "Thêm" để mở menu đầy đủ.
            </li>
            <li>
              Trang <strong>tự cập nhật</strong> khoảng 20 giây một lần: không cần bấm tải lại để thấy việc mới hay kết quả mới.
            </li>
            <li>
              Bấm logo <strong>Quản lý công việc</strong> (có hình ngôi nhà) ở đầu menu bên trái để về Trang chủ.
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
            Khi trưởng phòng chuyển văn bản cho đồng chí qua phần mềm văn bản của tỉnh, hãy ghi lại việc đó vào hệ thống để được tính vào kết quả thực hiện nhiệm vụ:
          </p>
          <ol className="steps">
            <li>
              Bấm <B primary>Ghi nhận việc</B> ở đầu menu bên trái (điện thoại: thanh trên cùng). Nếu việc có trong danh mục, vào <Link to="/danh-muc">Danh mục sản phẩm</Link>{' '}
              tìm mục tương ứng để điền sẵn.
            </li>
            <li>Nhập tên công việc, số/ký hiệu văn bản ở phần nội dung, hạn xử lý; chọn nhóm N1–N5 và điểm chấm (hoặc chọn từ danh mục để có sẵn điểm).</li>
            <li>
              Bấm <B primary>Ghi nhận việc</B>. Việc chuyển ngay sang "Đang thực hiện"; lãnh đạo nhận được thông báo và có thể điều chỉnh hạn, nhóm, điểm nếu chưa phù hợp.
            </li>
            <li>
              Làm xong thì <B primary>Gửi báo cáo kết quả</B>; lãnh đạo phê duyệt thì việc mới được tính hoàn thành.
            </li>
          </ol>
        </section>

        <section className="card" id="lanh-dao">
          <h2>5. Dành cho lãnh đạo phòng (trưởng phòng, phó phòng)</h2>

          <h3>5.1. Nhập văn bản đến và giao việc</h3>
          <ol className="steps">
            <li>
              Văn bản không có trên DNIS (bản giấy, email…): vào <Link to="/van-ban">Văn bản đến</Link>, bấm <B>Nhập thủ công</B>.
            </li>
            <li>Nhập số ký hiệu; ngày văn bản; đơn vị ban hành (Thành uỷ, UBND…); trích yếu; ý kiến chỉ đạo; hạn xử lý; đính kèm file văn bản.</li>
            <li>
              Ở phần <strong>Giao việc</strong>, mỗi dòng là một công việc: nhập nội dung, chọn người thực hiện, hạn (để trống = hạn chung), độ khó. Bấm{' '}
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

          <h3>5.1a. Nhận văn bản từ DNIS (hệ thống quản lý văn bản của tỉnh)</h3>
          <p>Không phải gõ lại văn bản đã có trên DNIS:</p>
          <ol className="steps">
            <li>
              Trên DNIS, mở danh sách <strong>Văn bản Cá nhân chờ xử lý</strong>, bôi đen các dòng cần lấy (kéo từ cột STT đến hết cột cuối) hoặc bấm ⌘A / Ctrl+A cả trang, rồi
              sao chép (⌘C / Ctrl+C).
            </li>
            <li>
              Trong phần mềm, vào <Link to="/van-ban">Văn bản đến</Link>, bấm <B primary>Lấy từ DNIS</B>, bấm vào ô viền nét đứt và dán (⌘V / Ctrl+V). Xem trước rồi bấm{' '}
              <B primary>Nhập</B>. Văn bản đã nhập trước đó tự bỏ qua, không bị trùng.
              <br />
              <span className="muted small">
                Nhanh hơn: trong trang Lấy từ DNIS, mở mục <strong>Cách nhanh</strong> và kéo nút <strong>Gửi sang Quản lý</strong> lên thanh dấu trang của trình
                duyệt (làm một lần). Từ đó, đang xem danh sách văn bản chờ xử lý trên DNIS chỉ cần bấm nút này, phần mềm tự mở với danh sách đã điền sẵn, không cần bôi đen
                và dán. Khi bấm Nhập, phần mềm đọc chữ trong file PDF từ DNIS để tìm hạn và gợi ý giao việc, không lưu file (giữ trang DNIS mở đến khi
                xong). Xem file thì mở trên DNIS.
              </span>
            </li>
            <li>
              Tải file PDF của các văn bản từ DNIS, kéo thả tất cả vào mục <strong>Gắn file PDF vào văn bản</strong>: phần mềm đọc số ký hiệu trong file và tự gắn vào
              đúng văn bản (file đọc ngay trên máy, không gửi đi đâu).
            </li>
            <li>
              Trang <Link to="/van-ban">Văn bản đến</Link> mở sẵn mục <strong>Chờ xử lý</strong> (giống DNIS). Bấm <B primary>Giao việc</B> ở dòng văn bản. Phần mềm đề xuất sẵn người thực hiện (theo người xử lý chính (XLC) hoặc danh mục), mục
              danh mục, nhóm, hạn xử lý tìm trong văn bản, kèm lý do dưới mỗi dòng. Văn bản yêu cầu gửi báo cáo với hạn riêng thì có thêm dòng{' '}
              <strong>Báo cáo kết quả</strong> (tính điểm riêng). Xem lại, sửa nếu cần rồi bấm <B primary>Giao việc</B>.
            </li>
            <li>
              Chuyển cho chuyên viên trên DNIS: máy có cài tiện ích DNIS (<Link to="/ca-nhan">Trang cá nhân</Link>) thì mở văn bản trên DNIS, bấm{' '}
              <strong>Chuyển xử lý</strong>, xem và sửa bảng <strong>Gợi ý giao việc</strong>, bấm <strong>Điền vào DNIS</strong>, kiểm tra rồi tự bấm{' '}
              <strong>Chuyển</strong>. Phần mềm chỉ giao việc sau khi DNIS ghi nhận đã chuyển. Hạn lấy theo ô Hạn xử lý trên DNIS, không có thì theo văn bản; cả hai đều không ghi thì là <strong>Hạn tạm</strong> 7 ngày: chưa tính chậm tới khi lãnh đạo bấm Xác nhận hạn này hoặc đặt hạn khác. Người chỉ <strong>Xem để biết</strong> thì không thành việc. Máy không cài tiện ích thì giao việc trong phần mềm rồi dùng nút{' '}
              <Link to="/van-ban/dien-dnis">Điền theo Quản lý</Link>.
            </li>
          </ol>
          <p className="muted small">
            Đề xuất chỉ dựa trên quy tắc và danh mục của phòng, không dùng AI; phần mềm không tự giao việc. Bản scan (ảnh chụp) không đọc được chữ nên hạn xử lý phải
            tự chọn.
          </p>

          <h3>5.1b. Giao việc lẻ (không theo văn bản)</h3>
          <p>Có hai cách:</p>
          <ul>
            <li>
              <strong>Giao việc từ danh mục</strong> (khuyến nghị): vào <Link to="/danh-muc">Danh mục sản phẩm</Link>, tìm công việc, bấm <B>Giao việc</B>. Tên việc,
              nhóm, điểm chấm theo Phụ lục III và người phụ trách (gợi ý) được điền sẵn.
            </li>
            <li>
              <strong>Tự nhập</strong>: bấm <B>Giao việc lẻ</B> ở Trang chủ hoặc <B primary>Giao việc mới</B> ở đầu các trang danh sách công việc.
            </li>
          </ul>
          <ol className="steps">
            <li>Nhập tên công việc, nội dung yêu cầu, chọn người thực hiện và hạn xử lý.</li>
            <li>Chọn mức độ ưu tiên, nhóm sản phẩm N1–N5 và <strong>điểm chấm</strong> (không vượt điểm tối đa của nhóm: N1 100, N2 200, N3 300, N4 400, N5 500). Hệ số quy đổi = điểm ÷ 5. Việc phát sinh ngoài kế hoạch thì đánh dấu <strong>Nhiệm vụ đột xuất</strong>.</li>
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
            và hoàn thành từng tháng, tỷ lệ đúng hạn, tiến độ và điểm đánh giá của từng người, việc theo lĩnh vực. Rê chuột vào biểu đồ để xem số; bấm{' '}
            <B>Xem bảng số liệu</B> dưới mỗi biểu đồ để xem dạng bảng; bấm tên một người để mở bảng điểm của người đó.
          </p>

          <h3>5.5. Đánh giá, xếp loại</h3>
          <ol className="steps">
            <li>
              <strong>Khi phê duyệt kết quả</strong>: ghi số lượng hoàn thành (chỉ tính sản phẩm đạt). Nếu báo cáo sau hạn vì nguyên nhân khách quan (cơ quan khác chậm
              cung cấp số liệu dù đã đề nghị đúng hạn, cấp trên đổi yêu cầu…), đánh dấu <strong>Chậm do nguyên nhân khách quan</strong> và ghi rõ để không bị trừ
              tiến độ.
            </li>
            <li>
              <strong>Khi trả lại</strong>: chọn <strong>Sai sót lớn về nội dung</strong> (sai căn cứ, thẩm quyền, số liệu, thiếu nội dung bắt buộc… – trừ 25% chất
              lượng của sản phẩm đó) hoặc <strong>Chỉnh sửa nhỏ</strong> (câu chữ, thể thức, theo chỉ đạo mới – không trừ).
              <br />
              <strong>Bị trả trên DNIS</strong> (văn thư, lúc trình ký…): phần mềm không tự biết, lãnh đạo mở công việc, mục <strong>Các lần bị trả</strong>, bấm{' '}
              <strong>Ghi lần bị trả trên DNIS</strong> (ghi được cả khi việc đã duyệt). Văn bản đã về lại chuyên viên thì chọn <strong>làm tiếp</strong>: việc trở về Trả lại,
              chuyên viên sửa rồi báo cáo lại. Mọi lần bị trả đều được đếm ở cột <strong>Bị trả</strong> của bảng điểm, chỉ sai
              sót lớn mới trừ điểm. Việc phải chỉnh nhiều lần theo tính chất thì đánh dấu <strong>Việc cập nhật liên tục</strong>: vẫn đếm, không trừ.
            </li>
            <li>
              Người đang làm không hoàn thành được: mở việc, bấm <B>Chuyển giao…</B>, chọn người nhận. Việc cũ vẫn tính vào khối lượng giao của người cũ; người nhận được
              tính là nhiệm vụ nhận thêm.
            </li>
            <li>
              Vào <Link to="/kpi">Đánh giá, xếp loại</Link> → <strong>Theo quý</strong>. Mỗi người một dòng: tiêu chí chung (/30), a, b, c, kết quả (/70), tổng (/100),
              mức tương ứng. Bấm vào tên để mở chi tiết.
            </li>
            <li>
              Trong chi tiết từng người, mục <strong>Tiêu chí chung</strong>: chuyên viên tự chấm, tự nhận xét ưu điểm, hạn chế; lãnh đạo thêm{' '}
              <strong>mức trừ có minh chứng</strong> theo bảng mức trừ (Phụ lục I), ghi nhận xét rồi bấm <B primary>Lưu và xác nhận</B>. Với lãnh đạo phòng: chọn đ, e
              (100% hoặc 50%); với hợp đồng/người lao động: chấm chất lượng, tuân thủ, hiệu quả. Người nghỉ dài ngày thì đánh dấu{' '}
              <strong>Không theo dõi, đánh giá kỳ này</strong>.
            </li>
            <li>
              Bấm <B>Tải phiếu đánh giá (Excel)</B> để có Phụ biểu 01A, 01B, (01C cho lãnh đạo) và Mẫu 01 đã điền sẵn; <B>Tải bảng tổng hợp (Excel)</B> cho cả phòng.
            </li>
            <li>
              Hoàn thành đánh giá quý trước ngày làm việc thứ 5 của tháng đầu quý sau. Trưởng phòng bấm <B primary>Chốt số liệu kỳ</B>; nếu quên, hệ thống tự chốt ngày
              10. Kỳ đã chốt thì điểm, phiếu đánh giá không đổi.
            </li>
            <li>
              Cuối năm (trước 15/12), vào thẻ <strong>Xếp loại năm</strong>: hệ thống tính điểm trung bình các quý, mức theo điểm và mức đề xuất sau khi áp tỷ lệ
              Hoàn thành xuất sắc (20%, chỉ lấy phần nguyên). Lãnh đạo bấm <strong>Xếp loại</strong> để chọn mức chính thức (khác đề xuất phải ghi lý do); mỗi người
              tự xếp loại ở dòng của mình. Tải Mẫu 02 cho từng người.
            </li>
            <li>
              Thẻ <strong>Tập thể phòng</strong>: chấm phiếu tự đánh giá của phòng (30 + 70 điểm), ghi tài liệu kiểm chứng, giải thích, rồi tải phiếu Excel để nộp hồ sơ
              trước 05/12.
            </li>
          </ol>
        </section>

        <section className="card" id="quan-tri">
          <h2>6. Dành cho quản trị hệ thống</h2>
          <p>Tài khoản quản trị dùng được mọi chức năng của lãnh đạo (giao việc, sửa, phê duyệt, chấm điểm, chốt kỳ…) để hỗ trợ trưởng phòng. Mọi thao tác đều ghi tên người làm trong mục Quá trình xử lý của công việc.</p>
          <h3>6.1. Quản lý tài khoản</h3>
          <ol className="steps">
            <li>
              Vào <strong>Quản lý tài khoản</strong>, bấm <B primary>Thêm tài khoản</B>.
            </li>
            <li>
              Chọn <strong>Cơ quan, đơn vị</strong> của tài khoản (bắt buộc), nhập họ tên, tên đăng nhập (chữ không dấu, viết liền, ví dụ: nguyenvana), chọn nhóm quyền
              (Lãnh đạo hoặc Chuyên viên) và ghi chức vụ. Người dùng chỉ thấy và được giao việc trong đơn vị của mình.
            </li>
            <li>Hệ thống hiện mật khẩu ban đầu; báo cho người dùng tên đăng nhập và mật khẩu này.</li>
            <li>
              Người nghỉ việc: bấm <B>Sửa</B>, bỏ chọn "Đang hoạt động" để khoá tài khoản.
            </li>
          </ol>
          <h3>Cơ quan, đơn vị</h3>
          <p>
            Cuối trang <strong>Quản lý tài khoản</strong> có danh sách cơ quan, đơn vị: thêm đơn vị mới, đổi tên, <B>Tạm ẩn</B> hoặc <B>Bật sử dụng</B>. Mỗi đơn vị chọn loại
            đánh giá: <strong>công chức</strong> (NĐ 335, chấm theo quý) hoặc <strong>viên chức</strong> (NĐ 233, phiếu năm theo Quy chế của đơn vị sự nghiệp). Quản trị hệ
            thống chọn đơn vị đang hỗ trợ ở ô đầu trang; mọi màn hình hiện dữ liệu của đơn vị đó.
          </p>
          <h3>6.2. Phân quyền</h3>
          <p>
            Vào <Link to="/phan-quyen">Phân quyền</Link>: tick bật/tắt từng chức năng cho nhóm Lãnh đạo và nhóm Chuyên viên (giao việc, tự ghi nhận việc, nhập văn bản,
            phê duyệt, xem cả phòng, xem kết quả đánh giá cả phòng, chấm tiêu chí chung/xếp loại/chốt kỳ, quản lý danh mục), rồi bấm <B primary>Lưu phân quyền</B>. Có hiệu lực ngay.
          </p>
          <h3>6.3. Danh mục sản phẩm</h3>
          <p>
            Vào <Link to="/danh-muc">Danh mục sản phẩm</Link>: bấm <B primary>Thêm mục</B> để thêm công việc mới vào danh mục, hoặc <B>Sửa</B> ở từng mục để cập nhật
            (nhóm, điểm chấm, người thực hiện…). Xoá mục không ảnh hưởng tới công việc đã giao.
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
          <h2>8. Điểm đánh giá được tính thế nào</h2>
          <p className="muted small">
            Theo Nghị định 335/2025/NĐ-CP, QĐ 2935/QĐ-UBND ngày 22/9/2026 của UBND TP Đồng Nai và Hướng dẫn đánh giá, xếp loại của UBND xã Lộc Quang.
          </p>
          <ul>
            <li>
              <strong>Tổng điểm (thang 100)</strong> = tiêu chí chung (tối đa 30) + kết quả thực hiện nhiệm vụ (tối đa 70). Kỳ đánh giá là quý; điểm năm là trung
              bình các quý.
            </li>
            <li>
              <strong>Tiêu chí chung</strong>: 3 nhóm, mỗi nhóm 10 điểm. Chấm từ điểm tối đa, chỉ trừ khi có minh chứng (ví dụ vi phạm nội quy có biên bản: trừ 0,5
              điểm/lần; báo cáo không trung thực: trừ 2 điểm/lần).
            </li>
            <li>Mỗi công việc được tính vào kỳ có <strong>hạn xử lý</strong> (đã cộng gia hạn được đồng ý) rơi vào kỳ đó.</li>
            <li>
              <strong>Khối lượng quy đổi</strong> = số lượng × hệ số × tỷ lệ tham gia; <strong>hệ số = điểm chấm ÷ 5</strong> (ví dụ báo cáo 110 điểm có hệ số 22).
              Việc đột xuất, nhận thêm không cộng vào khối lượng giao nhưng được cộng vào khối lượng hoàn thành.
            </li>
            <li>
              <strong>a – số lượng</strong> = khối lượng hoàn thành ÷ khối lượng giao. <strong>b – chất lượng</strong>: mỗi lần trả lại do sai sót lớn trừ 25% sản phẩm
              đó. <strong>c – tiến độ</strong>: sản phẩm chậm hạn trừ 25% (trừ nguyên nhân khách quan đã xác nhận). Mỗi tỷ lệ tối đa 100%.
            </li>
            <li>
              Công chức: điểm kết quả = (a + b + c) ÷ 3 × 70. Lãnh đạo phòng: (a + b + c + d + đ + e) ÷ 6 × 70, trong đó a, b, c gộp khối lượng của cả người được
              phụ trách; d = 100% nếu không ai dưới 50 điểm. Hợp đồng/người lao động: (chất lượng + tuân thủ + hiệu quả) ÷ 3 × 70.
            </li>
            <li>
              <strong>Xếp loại</strong>: từ 90 điểm Hoàn thành xuất sắc; 70 đến dưới 90 Hoàn thành tốt; 50 đến dưới 70 Hoàn thành; dưới 50 hoặc bị kỷ luật trong
              năm: Không hoàn thành. Số người xuất sắc không quá 20% số người đạt từ Hoàn thành tốt trong cùng nhóm, chỉ lấy phần nguyên.
            </li>
          </ul>
          <p>
            Xem đầy đủ ở cuối trang <Link to="/kpi">Đánh giá, xếp loại</Link>, mục <strong>Cách tính điểm</strong>.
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
