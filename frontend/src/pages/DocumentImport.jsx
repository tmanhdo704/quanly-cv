import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client.js';
import { ErrorBox, useAction } from '../components/ui.jsx';
import { parseCells, parseDnis } from '../dnisPaste.js';
import { bookmarkletHref, DNIS_ORIGIN, fetchDnisFiles, isTrustedSender, MSG, rowsFromMessage } from '../dnisBookmarklet.js';
import { isPdf, MAX_CONTENT, pdfToText } from '../pdfText.js';
import { formatDate } from '../labels.js';
import { IconBack } from '../components/icons.jsx';
import PdfAttach from '../components/PdfAttach.jsx';

/** Dán bảng "Văn bản đến" từ DNIS → tạo văn bản (chờ xử lý) trong phần mềm. */
export default function DocumentImport() {
  const navigate = useNavigate();
  const [rows, setRows] = useState(null); // [{...row, status, id, pick}]
  const [note, setNote] = useState('');
  const [imported, setImported] = useState(0);
  const [fromDnis, setFromDnis] = useState(false); // danh sách đến từ nút trên DNIS (có thể kèm file)
  const [progress, setProgress] = useState('');
  const { busy, error, setError, run } = useAction();

  const preview = (parsed, emptyMessage, okNote = '') => {
    setNote('');
    if (!parsed.length) {
      setRows(null);
      return setError(new Error(emptyMessage));
    }
    run(async () => {
      const { results } = await api.post('/documents/import', { rows: parsed, dryRun: true });
      setRows(
        parsed.map((r, i) => ({
          ...r,
          ...results[i],
          pick: results[i].status === 'new',
          // Văn bản đã có nhưng chưa có file: mặc định lấy file từ DNIS bổ sung.
          pickFiles: results[i].status === 'duplicate' && !!results[i].id && !!r.dnisFiles?.length && !results[i].hasFiles,
        })),
      );
      setNote(okNote);
    });
  };

  const onPaste = (e) => {
    e.preventDefault();
    setFromDnis(false);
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
      const list = rowsFromMessage(e.data);
      if (!list) return;
      setFromDnis(true);
      const parsed = parseCells(
        list.map((r) => r.item),
        list.map((r) => ({ dnisFiles: r.files })),
      );
      const nFiles = parsed.filter((r) => r.dnisFiles.length).length;
      previewRef.current(
        parsed,
        'Trang DNIS vừa gửi không có dòng văn bản nào đọc được. Hãy mở danh sách "Văn bản đến" trên DNIS rồi bấm lại nút "Gửi sang Quản lý", hoặc dán như cách dưới đây.',
        nFiles
          ? `Đã nhận danh sách từ DNIS, ${nFiles} văn bản có file đính kèm. Kiểm tra bảng xem trước rồi bấm Nhập: phần mềm sẽ đọc chữ trong file từ DNIS (không lưu file). Giữ trang DNIS mở trong lúc nhập.`
          : 'Đã nhận danh sách từ DNIS (không thấy link file trong bảng, file vẫn tải rồi kéo thả ở mục 2). Kiểm tra bảng xem trước rồi bấm Nhập.',
      );
    };
    window.addEventListener('message', onMessage);
    try {
      opener.postMessage({ type: MSG.READY }, import.meta.env.DEV ? '*' : DNIS_ORIGIN);
    } catch {
      /* cửa sổ mở trang này không phải DNIS */
    }
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const picked = rows?.filter((r) => r.pick) ?? [];
  const filesOnly = rows?.filter((r) => r.pickFiles) ?? []; // văn bản đã có, chỉ lấy thêm file
  const toggle = (i, key = 'pick') => setRows(rows.map((r, j) => (j === i ? { ...r, [key]: !r[key] } : r)));

  const withFiles = (list) => list.filter((r) => r.dnisFiles?.length).length;

  /** Xin DNIS tải file của các văn bản vừa tạo, đọc chữ PDF ngay trên máy và ghi tên file; không lưu file. */
  const attachDnisFiles = async (created) => {
    const opener = window.opener;
    const owner = new Map(); // id gói file trên DNIS → { docId, label }
    for (const { row, docId } of created) {
      for (const f of row.dnisFiles ?? []) owner.set(f.id, { docId, label: row.number || row.summary.slice(0, 40) });
    }
    if (!owner.size) return { ok: 0, failed: [] };
    if (!opener || opener.closed) return { ok: 0, failed: [{ name: `File của ${owner.size} văn bản`, reason: 'trang DNIS đã đóng nên không tải được' }] };
    const failed = [];
    let ok = 0;
    let done = 0;
    let chain = Promise.resolve();
    setProgress(`Đang lấy file từ DNIS (0/${owner.size} văn bản)…`);
    await fetchDnisFiles(opener, [...owner.keys()], (bundleId, files, errors) => {
      chain = chain.then(async () => {
        const { docId, label } = owner.get(bundleId);
        for (const reason of errors) if (reason !== 'Văn bản không có file đính kèm') failed.push({ name: label, reason });
        const texts = [];
        const names = [];
        for (const file of files) {
          try {
            const text = isPdf(file) ? await pdfToText(file).catch(() => '') : '';
            // Chỉ đọc chữ và ghi tên; không lưu file của văn bản DNIS.
            names.push({ name: file.name, size: file.size, text: Boolean(text) });
            if (text) texts.push(text);
            ok += 1;
          } catch (err) {
            failed.push({ name: `${file.name} (${label})`, reason: err.status === 413 ? 'file quá lớn để tải lên' : err.message });
          }
        }
        if (names.length) {
          const content = texts.length ? { content: texts.join('\n\n').slice(0, MAX_CONTENT) } : {};
          await api.patch(`/documents/${docId}`, { dnisFiles: names, ...content }).catch((err) => failed.push({ name: label, reason: err.message }));
        }
        done += 1;
        setProgress(`Đang lấy file từ DNIS (${done}/${owner.size} văn bản)…`);
      });
    });
    await chain;
    return { ok, failed };
  };

  const submit = () =>
    run(async () => {
      const payload = picked.map(({ status, id, pick, pickFiles, hasFiles, dnisFiles, ...r }) => r);
      const res = picked.length ? await api.post('/documents/import', { rows: payload }) : { results: [], created: 0, duplicates: 0 };
      const created = res.results.map((r, i) => ({ ...r, row: picked[i] })).filter((r) => r.status === 'created').map((r) => ({ row: r.row, docId: r.id }));
      const existing = filesOnly.map((r) => ({ row: r, docId: r.id }));
      let files = { ok: 0, failed: [] };
      try {
        files = await attachDnisFiles([...created, ...existing]);
      } finally {
        setProgress('');
      }
      const fileNote = files.ok ? `, đọc ${files.ok} file` : '';
      const failNote = files.failed.length ? ` Không lấy được: ${files.failed.map((f) => `${f.name} (${f.reason})`).join('; ')}.` : '';
      if (res.created === 1 && !existing.length && !files.failed.length) return navigate(`/van-ban/${created[0].docId}`);
      setRows(null);
      setImported((n) => n + 1);
      const head =
        res.created || !existing.length
          ? `Đã nhập ${res.created} văn bản${fileNote}`
          : files.ok
            ? `Đã đọc ${files.ok} file của ${existing.length} văn bản đã có`
            : `Chưa lấy được file cho ${existing.length} văn bản đã có`;
      setNote(`${head}${res.duplicates ? `, bỏ qua ${res.duplicates} văn bản đã có` : ''}.${failNote} Mở từng văn bản ở mục "Chờ xử lý" để giao việc.`);
    });

  return (
    <div className="card">
      <p>
        <Link to="/van-ban" className="back-link">
          <IconBack size={16} />
          Văn bản đến
        </Link>
      </p>
      <h1>Lấy văn bản từ DNIS</h1>
      <BookmarkletHelp />
      <h2>1. Dán danh sách văn bản</h2>
      <ol className="muted">
        <li>Trên DNIS, mở danh sách <strong>Văn bản Cá nhân chờ xử lý</strong>.</li>
        <li>Bôi đen các dòng cần lấy (kéo chuột từ cột Trích yếu dòng đầu đến cột cuối của dòng cuối), hoặc bấm <strong>Ctrl+A</strong> (⌘A trên Mac) để chọn cả trang.</li>
        <li>Bấm <strong>Ctrl+C</strong> (⌘C), rồi bấm vào ô dưới đây và <strong>Ctrl+V</strong> (⌘V).</li>
      </ol>
      <p className="muted small">Văn bản đã nhập trước đó (cùng số ký hiệu và ngày) sẽ tự bỏ qua, nên dán lại cả trang cũng không bị trùng. File PDF tải từ DNIS rồi đính kèm trong từng văn bản.</p>

      <textarea className="paste-box" rows={4} placeholder="Bấm vào đây rồi dán (Ctrl+V / ⌘V)…" onPaste={onPaste} value="" onChange={() => {}} aria-label="Ô dán bảng văn bản từ DNIS" />
      <ErrorBox error={error} />
      {note && (
        <p className="alert alert-ok">
          {note} {!rows && <Link to="/van-ban?status=chua_giao">Xem văn bản chờ xử lý</Link>}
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
                  <th>Số ký hiệu · Ngày văn bản</th>
                  <th>Trích yếu</th>
                  <th>Đơn vị ban hành</th>
                  <th>Xử lý chính (XLC)</th>
                  {fromDnis && <th>File</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className={r.status === 'duplicate' ? 'muted' : ''}>
                    <td className="stt">
                      {r.status === 'duplicate' ? (
                        r.id ? (
                          <>
                            <Link to={`/van-ban/${r.id}`} className="small">
                              Đã có
                            </Link>
                            {fromDnis && r.dnisFiles?.length > 0 && (
                              <label className="small take-files">
                                <input type="checkbox" checked={r.pickFiles} onChange={() => toggle(i, 'pickFiles')} /> Lấy file
                              </label>
                            )}
                          </>
                        ) : (
                          <span className="small">Trùng</span>
                        )
                      ) : (
                        <input type="checkbox" checked={r.pick} onChange={() => toggle(i)} aria-label={`Nhập văn bản ${r.number}`} />
                      )}
                    </td>
                    <td data-label="Số đến">{r.arrivalNumber || '—'}</td>
                    <td data-label="Số ký hiệu">
                      <strong>{r.number || '—'}</strong>
                      {r.issuedDate && <div className="muted small">{formatDate(`${r.issuedDate}T00:00:00+07:00`)}</div>}
                    </td>
                    <td className="col-title">{r.summary}</td>
                    <td data-label="Đơn vị ban hành">{r.issuer || '—'}</td>
                    <td data-label="Xử lý chính (XLC)">{r.handler || '—'}</td>
                    {fromDnis && (
                      <td data-label="File" title={(r.dnisFiles ?? []).map((f) => f.name).join('\n')}>
                        {r.dnisFiles?.length ? 'Có' : '—'}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row subsection">
            <button className="btn btn-primary" disabled={busy || (!picked.length && !filesOnly.length)} onClick={submit}>
              {progress ||
                (busy
                  ? 'Đang nhập…'
                  : picked.length
                    ? `Nhập ${picked.length} văn bản${fromDnis && withFiles(picked) ? ' kèm file' : ''}${filesOnly.length ? `, lấy file cho ${filesOnly.length} văn bản đã có` : ''}`
                    : `Lấy file cho ${filesOnly.length} văn bản đã có`)}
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
          Từ nay: đăng nhập DNIS như thường, mở danh sách <strong>Văn bản Cá nhân chờ xử lý</strong>, bấm nút <strong>Gửi sang Quản lý</strong> trên thanh dấu trang. Trang này
          sẽ tự mở với danh sách đã điền sẵn, chỉ việc kiểm tra rồi bấm Nhập.
        </li>
        <li>
          Giao việc xong, dùng thêm nút <Link to="/van-ban/dien-dnis">Điền theo Quản lý</Link> để DNIS tự tích người xử lý ở màn hình Chuyển xử lý.
        </li>
      </ol>
      <p className="muted small">
        Nút chỉ đọc bảng văn bản đang hiện trên màn hình DNIS và tải file đính kèm của các văn bản bạn chọn nhập, không lấy mật khẩu DNIS. Giữ trang DNIS mở đến khi nhập xong. Nếu DNIS chia nhiều trang, chọn hiện nhiều dòng hơn hoặc bấm nút ở từng trang.
        Không kéo được (Safari)? Tạo một dấu trang bất kỳ, sửa địa chỉ của nó thành đoạn mã{' '}
        <button type="button" className="link-button" onClick={copy}>
          {copied ? 'đã sao chép' : 'sao chép tại đây'}
        </button>
        .
      </p>
    </details>
  );
}
