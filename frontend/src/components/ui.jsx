import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { fileUrl } from '../api/client.js';
import { fileKind } from '../fileKind.js';
import { formatSize, STATUS_LABELS } from '../labels.js';
import { IconAttach, IconClose, IconDownload, IconInbox } from './icons.jsx';

export function StatusBadge({ status }) {
  return (
    <span className="badges">
      <span className={`badge dot status-${status}`}>{STATUS_LABELS[status] ?? status}</span>
    </span>
  );
}

export function ErrorBox({ error }) {
  if (!error) return null;
  return (
    <div className="alert alert-error" role="alert">
      {error.message || String(error)}
    </div>
  );
}

export function Loading({ text = 'Đang tải…' }) {
  return <div className="muted pad">{text}</div>;
}

export function Empty({ children }) {
  return (
    <div className="empty">
      <IconInbox size={20} />
      <span>{children}</span>
    </div>
  );
}

export function Field({ label, hint, children }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

const FileViewer = lazy(() => import('./FileViewer.jsx')); // chỉ tải khi bấm xem file

/** Danh sách file đính kèm: bấm tên để xem ngay trong phần mềm; loại không xem được (.doc, .zip…) thì tải về. */
export function FileList({ files, onRemove }) {
  const [viewing, setViewing] = useState(null);
  if (!files?.length) return null;
  const open = (e, f) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return; // mở thẻ mới như đường dẫn thường
    e.preventDefault();
    setViewing(f);
  };
  return (
    <>
    <ul className="files">
      {files.map((f) => (
        <li key={f.id}>
          <IconAttach size={16} />
          <a
            href={fileUrl(f.id)}
            target="_blank"
            rel="noreferrer"
            className="file-name"
            title={fileKind(f.name) ? 'Bấm để xem' : 'Loại file này phải tải về để mở'}
            onClick={fileKind(f.name) ? (e) => open(e, f) : undefined}
          >
            {f.name}
          </a>
          <span className="muted small">{formatSize(f.size)}</span>
          <a className="icon-btn small-btn" href={fileUrl(f.id, true)} title={`Tải về ${f.name}`} aria-label={`Tải về ${f.name}`}>
            <IconDownload size={16} />
          </a>
          {onRemove && (
            <button type="button" className="link danger small" onClick={() => onRemove(f)}>
              Xoá
            </button>
          )}
        </li>
      ))}
    </ul>
    {viewing && (
      <Suspense fallback={null}>
        <FileViewer file={viewing} onClose={() => setViewing(null)} />
      </Suspense>
    )}
    </>
  );
}

/** Tải dữ liệu từ API, trả về { data, error, loading, reload }. */
export function useApi(fn, deps) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(fn, deps);
  const reload = useCallback(async () => {
    setState((s) => ({ ...s, loading: true }));
    try {
      setState({ data: await load(), error: null, loading: false });
    } catch (error) {
      setState({ data: null, error, loading: false });
    }
  }, [load]);
  useEffect(() => {
    reload();
  }, [reload]);
  return { ...state, reload };
}

/** Bọc thao tác bất đồng bộ: khoá nút khi đang chạy và giữ lỗi để hiển thị. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const run = useCallback(async (fn) => {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (err) {
      setError(err);
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, setError, run };
}

export function Modal({ title, onClose, children, wide = false }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={wide ? 'modal modal-wide card' : 'modal card'} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Đóng">
            <IconClose />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * Bảng đánh giá: màn hình hẹp thì mỗi dòng thành một khối xếp dọc (styles.css), mỗi ô ghi kèm tên cột.
 * Tên cột lấy thẳng từ hàng tiêu đề nên không phải ghi lại ở từng ô.
 */
export function KpiTable({ className = '', children }) {
  const ref = useRef(null);
  useEffect(() => {
    const heads = [...ref.current.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    for (const tr of ref.current.querySelectorAll('tbody tr')) {
      let col = 0;
      for (const td of tr.cells) {
        if (col > 0 && td.colSpan === 1 && heads[col]) td.dataset.label = heads[col];
        col += td.colSpan;
      }
    }
  });
  return (
    <table ref={ref} className={`kpi-table ${className}`}>
      {children}
    </table>
  );
}
