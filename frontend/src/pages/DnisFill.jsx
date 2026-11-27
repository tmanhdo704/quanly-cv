import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { ErrorBox } from '../components/ui.jsx';
import { BookmarkletLink, CopyBookmarklet } from '../components/BookmarkletLink.jsx';
import { IconBack } from '../components/icons.jsx';
import { DNIS_ORIGIN, isTrustedSender } from '../dnisBookmarklet.js';
import { askFromMessage, doneFromMessage, FILL_MSG, fillBookmarkletHref } from '../dnisFill.js';

const target = () => (import.meta.env.DEV ? '*' : DNIS_ORIGIN);

/**
 * Trang mở bằng nút "Điền theo Quản lý" trên màn hình Chuyển xử lý của DNIS: tìm văn bản, lấy việc đã chia,
 * gửi bản điền về DNIS. Mở trực tiếp (không từ DNIS) thì là trang hướng dẫn cài nút.
 */
export default function DnisFill() {
  const [ask, setAsk] = useState(null); // văn bản đang mở trên DNIS
  const [plan, setPlan] = useState(null);
  const [done, setDone] = useState(null);
  const [error, setError] = useState(null);
  const [waiting, setWaiting] = useState(false);
  const opener = typeof window !== 'undefined' ? window.opener : null;

  const send = (p) => {
    setDone(null);
    opener.postMessage({ type: FILL_MSG.PLAN, xlc: p.xlc?.u ?? '', ph: p.ph.map((x) => x.u), comment: p.comment, deadline: p.deadline }, target());
  };
  const handled = useRef(false);
  const sendRef = useRef(send);
  sendRef.current = send;

  useEffect(() => {
    if (!opener) return undefined;
    setWaiting(true);
    const onMessage = async (e) => {
      if (e.source !== opener || !isTrustedSender(e.origin)) return;
      const result = doneFromMessage(e.data);
      if (result) return setDone(result);
      const a = askFromMessage(e.data);
      if (!a || handled.current) return;
      handled.current = true; // mỗi lần bấm nút trên DNIS chỉ điền một lần
      setWaiting(false);
      setAsk(a);
      setError(null);
      try {
        const p = await api.post('/documents/dnis-fill', { doc: a.doc, people: a.people });
        setPlan(p);
        sendRef.current(p);
      } catch (err) {
        setError(err);
      }
    };
    window.addEventListener('message', onMessage);
    try {
      opener.postMessage({ type: FILL_MSG.READY }, target());
    } catch {
      /* cửa sổ mở trang này không phải DNIS */
    }
    const t = setTimeout(() => setWaiting(false), 8000);
    return () => {
      window.removeEventListener('message', onMessage);
      clearTimeout(t);
    };
  }, [opener]);

  return (
    <div className="card">
      <p>
        <Link to="/van-ban" className="back-link">
          <IconBack size={16} />
          Danh sách văn bản
        </Link>
      </p>
      <h1>Điền Chuyển xử lý trên DNIS</h1>

      {waiting && <p className="muted">Đang chờ trang DNIS…</p>}
      {ask && (
        <p>
          Văn bản trên DNIS: <strong>{ask.doc.number || '—'}</strong> {ask.summary && <span className="muted">· {ask.summary}</span>}
        </p>
      )}
      <ErrorBox error={error} />
      {error && (
        <p className="muted small">
          Văn bản phải được nhập vào phần mềm (nút <Link to="/van-ban/nhap-dnis">Gửi sang Quản lý</Link>) và chia việc trước, rồi mới điền sang DNIS được.
        </p>
      )}

      {plan && (
        <>
          <table className="data-table plan-table">
            <tbody>
              <tr>
                <th>Văn bản trong phần mềm</th>
                <td>
                  <Link to={`/van-ban/${plan.document.id}`}>{plan.document.number || plan.document.summary}</Link>
                </td>
              </tr>
              <tr>
                <th>Xử lý chính</th>
                <td>{plan.xlc?.name ?? '—'}</td>
              </tr>
              <tr>
                <th>Phối hợp</th>
                <td>{plan.ph.length ? plan.ph.map((p) => p.name).join(', ') : '—'}</td>
              </tr>
              <tr>
                <th>Hạn xử lý</th>
                <td>{plan.deadline || '—'}</td>
              </tr>
              <tr>
                <th>Nội dung xử lý</th>
                <td className="pre-wrap">{plan.comment}</td>
              </tr>
            </tbody>
          </table>
          {plan.missing.length > 0 && (
            <p className="alert alert-warn">
              Chưa tìm thấy trên DNIS: <strong>{plan.missing.join(', ')}</strong>. Đồng chí tự chọn người này trên DNIS (hoặc nhờ quản trị ghi tên đăng nhập DNIS trong
              Quản lý tài khoản).
            </p>
          )}
          {done ? (
            <p className="alert alert-ok">
              Đã điền vào DNIS: {done.filled.join('; ') || 'không có gì'}.{done.problems.length > 0 && ` Lưu ý: ${done.problems.join('; ')}.`}{' '}
              <strong>Quay lại tab DNIS, kiểm tra rồi tự bấm Chuyển.</strong>
            </p>
          ) : (
            <p className="muted">Đang điền vào DNIS…</p>
          )}
          <button className="btn" onClick={() => send(plan)} disabled={!opener || opener.closed}>
            Điền lại
          </button>
        </>
      )}

      {!opener && <FillHelp />}
    </div>
  );
}

/** Hướng dẫn cài nút "Điền theo Quản lý". */
export function FillHelp() {
  const href = fillBookmarkletHref(window.location.origin);
  return (
    <div className="bookmarklet-help">
      <h2>Cài nút “Điền theo Quản lý” (một lần)</h2>
      <ol className="muted">
        <li>
          Hiện thanh dấu trang: <strong>Ctrl+Shift+B</strong> (⌘⇧B trên Mac).
        </li>
        <li>
          Kéo nút này thả lên thanh dấu trang: <BookmarkletLink href={href} label="Điền theo Quản lý" />
        </li>
      </ol>
      <h2>Cách dùng</h2>
      <ol className="muted">
        <li>Chia việc cho văn bản trong phần mềm như thường lệ.</li>
        <li>
          Trên DNIS, mở văn bản đó, bấm <strong>Chuyển xử lý</strong>.
        </li>
        <li>
          Bấm nút <strong>Điền theo Quản lý</strong> trên thanh dấu trang. DNIS được tích sẵn người xử lý chính, phối hợp, điền nội dung và hạn (các dòng đã điền tô
          vàng).
        </li>
        <li>
          Kiểm tra lại rồi <strong>tự bấm Chuyển</strong> trên DNIS. Nút không bao giờ tự bấm Chuyển.
        </li>
      </ol>
      <p className="muted small">
        Lần đầu, phần mềm tự ghép mỗi tài khoản với tên đăng nhập DNIS theo họ tên. Không kéo được (Safari)? Tạo một dấu trang bất kỳ, sửa địa chỉ thành đoạn mã{' '}
        <CopyBookmarklet href={href} />.
      </p>
    </div>
  );
}
