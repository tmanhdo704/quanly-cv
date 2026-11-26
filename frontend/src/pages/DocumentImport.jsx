import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client.js';
import { ErrorBox, useAction } from '../components/ui.jsx';
import { parseCells, parseDnis } from '../dnisPaste.js';
import { bookmarkletHref, cellsFromMessage, DNIS_ORIGIN, isTrustedSender, MSG_READY } from '../dnisBookmarklet.js';
import { formatDate } from '../labels.js';
import { IconBack } from '../components/icons.jsx';
import PdfAttach from '../components/PdfAttach.jsx';

/** Dán bảng "Văn bản đến" từ DNIS → tạo văn bản (chưa chia việc) trong phần mềm. */
export default function DocumentImport() {
  const navigate = useNavigate();
  const [rows, setRows] = useState(null); // [{...row, status, id, pick}]
  const [note, setNote] = useState('');
  const [imported, setImported] = useState(0);
  const { busy, error, setError, run } = useAction();

  const preview = (parsed, emptyMessage, okNote = '') => {
    setNote('');
    if (!parsed.length) {
      setRows(null);
      return setError(new Error(emptyMessage));
    }
    run(async () => {
      const { results } = await api.post('/documents/import', { rows: parsed, dryRun: true });
      setRows(parsed.map((r, i) => ({ ...r, ...results[i], pick: results[i].status === 'new' })));
      setNote(okNote);
    });
  };

  const onPaste = (e) => {
    e.preventDefault();
    preview(
      parseDnis({ html: e.clipboardData.getData('text/html'), text: e.clipboardData.getData('text/plain') }),
      'Không đọc được dòng văn bản nào. Hãy bôi đen các dòng trong bảng "Văn bản đến" trên DNIS (hoặc bấm Ctrl+A cả trang), sao chép rồi dán lại.',
    );
  };

  // Trang được mở bằng nút "Gửi sang Quản lý" trên DNIS: báo sẵn sàng cho trang DNIS, nhận các dòng bảng.
  const previewRef = useRef(preview);
  previewRef.current = preview;
  useEffect(() => {
    const opener = window.opener;
    if (!opener) return undefined;
    const onMessage = (e) => {
      if (e.source !== opener || !isTrustedSender(e.origin)) return;
      const cells = cellsFromMessage(e.data);
      if (!cells) return;
      previewRef.current(
        parseCells(cells),
        'Trang DNIS vừa gửi không có dòng văn bản nào đọc được. Hãy mở danh sách "Văn bản đến" trên DNIS rồi bấm lại nút "Gửi sang Quản lý", hoặc dán như cách dưới đây.',
        'Đã nhận danh sách từ DNIS. Kiểm tra bảng xem trước rồi bấm Nhập.',
      );
    };
    window.addEventListener('message', onMessage);
    try {
      opener.postMessage({ type: MSG_READY }, import.meta.env.DEV ? '*' : DNIS_ORIGIN);
    } catch {
      /* cửa sổ mở trang này không phải DNIS */
    }
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const picked = rows?.filter((r) => r.pick) ?? [];
  const toggle = (i) => setRows(rows.map((r, j) => (j === i ? { ...r, pick: !r.pick } : r)));

  const submit = () =>
    run(async () => {
      const payload = picked.map(({ status, id, pick, ...r }) => r);
      const res = await api.post('/documents/import', { rows: payload });
      if (res.created === 1) return navigate(`/van-ban/${res.results.find((r) => r.status === 'created').id}`);
      setRows(null);
      setImported((n) => n + 1);
      setNote(`Đã nhập ${res.created} văn bản${res.duplicates ? `, bỏ qua ${res.duplicates} văn bản đã có` : ''}. Mở từng văn bản ở mục "Chưa chia việc" để giao việc.`);
    });

  return (
    <div className="card">
      <p>
        <Link to="/van-ban" className="back-link">
          <IconBack size={16} />
          Danh sách văn bản
        </Link>
      </p>
      <h1>Nhận văn bản đến từ DNIS</h1>
      <BookmarkletHelp />
      <h2>1. Dán danh sách văn bản</h2>
      <ol className="muted">
        <li>Trên DNIS, mở danh sách <strong>Văn bản đến</strong>.</li>
        <li>Bôi đen các dòng cần lấy (kéo chuột từ cột Trích yếu dòng đầu đến cột XLC dòng cuối), hoặc bấm <strong>Ctrl+A</strong> (⌘A trên Mac) để chọn cả trang.</li>
        <li>Bấm <strong>Ctrl+C</strong> (⌘C), rồi bấm vào ô dưới đây và <strong>Ctrl+V</strong> (⌘V).</li>
      </ol>
      <p className="muted small">Văn bản đã nhập trước đó (cùng số ký hiệu và ngày) sẽ tự bỏ qua, nên dán lại cả trang cũng không bị trùng. File PDF tải từ DNIS rồi đính kèm trong từng văn bản.</p>

      <textarea className="paste-box" rows={4} placeholder="Bấm vào đây rồi dán (Ctrl+V / ⌘V)…" onPaste={onPaste} value="" onChange={() => {}} aria-label="Ô dán bảng văn bản từ DNIS" />
      <ErrorBox error={error} />
      {note && (
        <p className="alert alert-ok">
          {note} {!rows && <Link to="/van-ban?status=chua_giao">Xem văn bản chưa chia việc</Link>}
        </p>
      )}

      {rows && (
        <>
          <h3>Xem trước ({rows.length} văn bản)</h3>
          <div className="table-wrap">
            <table className="data-table responsive">
              <thead>
                <tr>
                  <th className="stt">Nhập</th>
                  <th>Số đến</th>
                  <th>Số, ký hiệu · Ngày</th>
                  <th>Trích yếu</th>
                  <th>Đơn vị ban hành</th>
                  <th>XLC</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className={r.status === 'duplicate' ? 'muted' : ''}>
                    <td className="stt">
                      {r.status === 'duplicate' ? (
                        r.id ? (
                          <Link to={`/van-ban/${r.id}`} className="small">
                            Đã có
                          </Link>
                        ) : (
                          <span className="small">Trùng</span>
                        )
                      ) : (
                        <input type="checkbox" checked={r.pick} onChange={() => toggle(i)} aria-label={`Nhập văn bản ${r.number}`} />
                      )}
                    </td>
                    <td data-label="Số đến">{r.arrivalNumber || '—'}</td>
                    <td data-label="Số, ký hiệu">
                      <strong>{r.number || '—'}</strong>
                      {r.issuedDate && <div className="muted small">{formatDate(`${r.issuedDate}T00:00:00+07:00`)}</div>}
                    </td>
                    <td className="col-title">{r.summary}</td>
                    <td data-label="Đơn vị ban hành">{r.issuer || '—'}</td>
                    <td data-label="XLC">{r.handler || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row subsection">
            <button className="btn btn-primary" disabled={busy || !picked.length} onClick={submit}>
              {busy ? 'Đang nhập…' : `Nhập ${picked.length} văn bản`}
            </button>
            <button className="btn" onClick={() => setRows(null)}>
              Huỷ
            </button>
          </div>
        </>
      )}

      <PdfAttach refreshKey={imported} />
    </div>
  );
}

/** Hướng dẫn cài nút "Gửi sang Quản lý" lên thanh dấu trang của trình duyệt. */
function BookmarkletHelp() {
  const linkRef = useRef(null);
  const [copied, setCopied] = useState(false);
  const href = bookmarkletHref(window.location.origin);
  // Gán href qua DOM: React cảnh báo khi đặt địa chỉ javascript: trực tiếp trong JSX.
  useEffect(() => {
    linkRef.current?.setAttribute('href', href);
  }, [href]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(href);
      setCopied(true);
    } catch {
      window.prompt('Sao chép đoạn mã này:', href);
    }
  };
  return (
    <details className="bookmarklet-help">
      <summary>
        <strong>Cách nhanh: nút “Gửi sang Quản lý” trên DNIS</strong> (cài một lần)
      </summary>
      <ol className="muted">
        <li>
          Hiện thanh dấu trang của trình duyệt: <strong>Ctrl+Shift+B</strong> (⌘⇧B trên Mac).
        </li>
        <li>
          Dùng chuột kéo nút này thả lên thanh dấu trang:{' '}
          <a
            ref={linkRef}
            className="btn btn-primary bookmarklet-link"
            onClick={(e) => {
              e.preventDefault();
              window.alert('Hãy kéo nút này lên thanh dấu trang (không bấm ở đây). Sau đó bấm nút đó khi đang ở trang DNIS.');
            }}
          >
            Gửi sang Quản lý
          </a>
        </li>
        <li>
          Từ nay: đăng nhập DNIS như thường, mở danh sách <strong>Văn bản đến</strong>, bấm nút <strong>Gửi sang Quản lý</strong> trên thanh dấu trang. Trang này
          sẽ tự mở với danh sách đã điền sẵn, chỉ việc kiểm tra rồi bấm Nhập.
        </li>
      </ol>
      <p className="muted small">
        Nút chỉ đọc bảng văn bản đang hiện trên màn hình DNIS, không lấy mật khẩu DNIS. Nếu DNIS chia nhiều trang, chọn hiện nhiều dòng hơn hoặc bấm nút ở từng trang.
        Không kéo được (Safari)? Tạo một dấu trang bất kỳ, sửa địa chỉ của nó thành đoạn mã{' '}
        <button type="button" className="link-button" onClick={copy}>
          {copied ? 'đã sao chép' : 'sao chép tại đây'}
        </button>
        .
      </p>
    </details>
  );
}
