import { useCallback, useEffect, useState } from 'react';
import { fileUrl } from '../api/client.js';
import { formatSize, STATUS_LABELS } from '../labels.js';
import { IconAttach, IconClose, IconDownload, IconInbox } from './icons.jsx';

export function StatusBadge({ status, overdue }) {
  return (
    <span className="badges">
      <span className={`badge dot status-${status}`}>{STATUS_LABELS[status] ?? status}</span>
      {overdue && <span className="badge dot badge-danger">Quá hạn</span>}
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

export function FileList({ files, onRemove }) {
  if (!files?.length) return null;
  return (
    <ul className="files">
      {files.map((f) => (
        <li key={f.id}>
          <IconAttach size={16} />
          <a href={fileUrl(f.id)} target="_blank" rel="noreferrer" className="file-name">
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
