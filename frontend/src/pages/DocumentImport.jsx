import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client.js';
import { ErrorBox, useAction } from '../components/ui.jsx';
import { parseDnis } from '../dnisPaste.js';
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

  const onPaste = (e) => {
    e.preventDefault();
    const parsed = parseDnis({ html: e.clipboardData.getData('text/html'), text: e.clipboardData.getData('text/plain') });
    setNote('');
    if (!parsed.length) {
      setRows(null);
      return setError(new Error('Không đọc được dòng văn bản nào. Hãy bôi đen các dòng trong bảng "Văn bản đến" trên DNIS (hoặc bấm Ctrl+A cả trang), sao chép rồi dán lại.'));
    }
    run(async () => {
      const { results } = await api.post('/documents/import', { rows: parsed, dryRun: true });
      setRows(parsed.map((r, i) => ({ ...r, ...results[i], pick: results[i].status === 'new' })));
    });
  };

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
          {note} <Link to="/van-ban?status=chua_giao">Xem văn bản chưa chia việc</Link>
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
