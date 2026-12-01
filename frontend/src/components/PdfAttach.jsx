import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { isPdf, matchPdf, MAX_CONTENT, pdfToText } from '../pdfText.js';
import { ErrorBox, useAction, useApi } from './ui.jsx';

const docOption = (d) => `${d.number || '(không số)'} – ${d.summary.slice(0, 70)}${d.summary.length > 70 ? '…' : ''}`;

/**
 * Kéo thả nhiều file PDF tải từ DNIS: đọc chữ trong file, tìm số ký hiệu để gắn vào đúng văn bản,
 * lưu chữ đọc được làm "nội dung văn bản" (để đề xuất giao việc, tìm hạn).
 */
export default function PdfAttach({ refreshKey }) {
  const docs = useApi(() => api.get('/documents'), [refreshKey]);
  const [rows, setRows] = useState([]); // { key, file, text, docId, how, reading }
  const [over, setOver] = useState(false);
  const [done, setDone] = useState(null);
  const { busy, error, setError, run } = useAction();
  const list = docs.data?.items ?? [];

  const addFiles = async (files) => {
    const pdfs = [...files].filter(isPdf);
    if (!pdfs.length) return setError(new Error('Chỉ nhận file PDF.'));
    setDone(null);
    const fresh = pdfs.map((file) => ({ key: `${file.name}-${file.size}-${Math.random()}`, file, text: '', docId: '', how: '', reading: true }));
    setRows((r) => [...r, ...fresh]);
    for (const row of fresh) {
      let text = '';
      try {
        text = await pdfToText(row.file);
      } catch {
        text = '';
      }
      const m = matchPdf({ name: row.file.name, text }, list);
      setRows((r) => r.map((x) => (x.key === row.key ? { ...x, text, reading: false, docId: m ? m.doc.id : '', how: m?.how ?? '' } : x)));
    }
  };

  const ready = rows.filter((r) => r.docId && !r.reading);
  const submit = () =>
    run(async () => {
      const byDoc = new Map();
      for (const r of ready) byDoc.set(r.docId, [...(byDoc.get(r.docId) ?? []), r]);
      for (const [docId, items] of byDoc) {
        const fd = new FormData();
        items.forEach((r) => fd.append('files', r.file));
        await api.post(`/documents/${docId}/files`, fd);
        // File khớp theo số ký hiệu trong nội dung là bản chính → đặt lên đầu nội dung.
        const texts = [...items].sort((a, b) => (b.how.includes('nội dung') ? 1 : 0) - (a.how.includes('nội dung') ? 1 : 0)).map((r) => r.text).filter(Boolean);
        if (texts.length) await api.patch(`/documents/${docId}`, { content: texts.join('\n\n').slice(0, MAX_CONTENT) });
      }
      setDone([...byDoc.keys()].map((id) => list.find((d) => d.id === id)).filter(Boolean));
      setRows((r) => r.filter((x) => !x.docId));
    });

  return (
    <section className="subsection">
      <h2>2. Gắn file PDF vào văn bản</h2>
      <p className="muted small">
        Tải file PDF của văn bản từ DNIS (biểu tượng ở cột Files), rồi kéo thả tất cả vào đây. Phần mềm đọc chữ trong file ngay trên máy này, tìm số ký hiệu để gắn
        vào đúng văn bản. Nội dung đọc được dùng để đề xuất giao việc và tìm hạn xử lý.
      </p>
      <label
        className={`drop-zone ${over ? 'over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          addFiles(e.dataTransfer.files);
        }}
      >
        Kéo thả file PDF vào đây, hoặc bấm để chọn file
        <input
          type="file"
          accept="application/pdf,.pdf"
          multiple
          hidden
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </label>
      <ErrorBox error={error || docs.error} />
      {done && (
        <div className="alert alert-ok">
          Đã gắn file vào {done.length} văn bản:{' '}
          {done.map((d, i) => (
            <span key={d.id}>
              {i ? ', ' : ''}
              <Link to={`/van-ban/${d.id}`}>{d.number || d.summary.slice(0, 30)}</Link>
            </span>
          ))}
          . Mở văn bản để xem đề xuất giao việc.
        </div>
      )}
      {rows.length > 0 && (
        <>
          <div className="table-wrap">
            <table className="data-table responsive">
              <thead>
                <tr>
                  <th>File</th>
                  <th>Đọc chữ</th>
                  <th>Gắn vào văn bản</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key}>
                    <td className="col-title">{r.file.name}</td>
                    <td data-label="Đọc chữ" className="small">
                      {r.reading ? 'Đang đọc…' : r.text ? `${r.text.length.toLocaleString('vi-VN')} ký tự` : <span className="danger">Bản scan, không đọc được chữ</span>}
                    </td>
                    <td data-label="Gắn vào văn bản">
                      <select value={r.docId} onChange={(e) => setRows(rows.map((x) => (x.key === r.key ? { ...x, docId: e.target.value, how: 'chọn tay' } : x)))} disabled={r.reading}>
                        <option value="">— Chọn văn bản —</option>
                        {list.map((d) => (
                          <option key={d.id} value={d.id}>
                            {docOption(d)}
                          </option>
                        ))}
                      </select>
                      {r.how && <div className="muted small">Theo {r.how}</div>}
                      {!r.reading && !r.docId && <div className="danger small">Không tìm thấy văn bản khớp, chọn giúp hoặc nhập văn bản trước.</div>}
                    </td>
                    <td>
                      <button type="button" className="btn btn-small" onClick={() => setRows(rows.filter((x) => x.key !== r.key))}>
                        Bỏ
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row">
            <button type="button" className="btn btn-primary" disabled={busy || !ready.length || rows.some((r) => r.reading)} onClick={submit}>
              {busy ? 'Đang gắn file…' : `Gắn ${ready.length} file`}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
