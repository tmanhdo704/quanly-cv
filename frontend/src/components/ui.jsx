import { lazy, Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { cacheGeneration, recall, remember } from '../api/cache.js';
import { api, fileUrl } from '../api/client.js';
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

const RETRY_MS = 10_000; // tải dữ liệu lỗi do mạng, máy chủ: chờ chừng này rồi tự tải lại

export function ErrorBox({ error }) {
  if (!error) return null;
  return (
    <div className="alert alert-error" role="alert">
      {error.message || String(error)}
    </div>
  );
}

export function Loading({ text = 'Đang tải…' }) {
  return (
    <div className="muted pad loading-text" role="status">
      <Spinner />
      {text}
    </div>
  );
}

/** Vòng quay báo đang tải. */
export const Spinner = () => <span className="spinner" aria-hidden="true" />;

// Số chỗ đang tải ngầm (trang đã có nội dung, đang lấy bản mới).
let refreshing = 0;
const refreshListeners = new Set();
const changeRefreshing = (n) => {
  refreshing += n;
  refreshListeners.forEach((fn) => fn());
};
let outdated = 0; // số phần đang hiện dữ liệu cũ vì lượt tải mới bị lỗi
const changeOutdated = (n) => {
  outdated += n;
  refreshListeners.forEach((fn) => fn());
};
const onRefreshing = (fn) => {
  refreshListeners.add(fn);
  return () => refreshListeners.delete(fn);
};

/** Nhãn nhỏ có vòng quay ở góc dưới bên phải: nội dung đang hiện là bản vừa có, bản mới đang tải. Chờ dưới 0,4 giây thì không hiện (CSS). */
export function RefreshHint() {
  const count = useSyncExternalStore(onRefreshing, () => refreshing);
  const old = useSyncExternalStore(onRefreshing, () => outdated);
  if (old)
    return (
      <div className="refresh-hint" role="status">
        Chưa tải được số liệu mới, đang thử lại…
      </div>
    );
  if (!count) return null;
  return (
    <div className="refresh-hint">
      <Spinner />
      Đang cập nhật…
    </div>
  );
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

const pathOf = (url) => url?.split('?')[0];
const sameData = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * Tải dữ liệu GET từ API, trả về { data, error, loading, switching, reload }.
 * Mục đã xem gần đây hiện ngay dữ liệu vừa có, bản mới tải ngầm rồi thay vào (không hiện lại "Đang tải").
 *
 * - Địa chỉ rỗng: không gọi máy chủ.
 * - Đổi bộ lọc (cùng đường dẫn, khác phần sau dấu ?) thì giữ dữ liệu đang hiện tới khi có dữ liệu mới, `switching` = true.
 *   Truyền `scope` để tách các mục dùng chung đường dẫn: khác `scope` thì không giữ, tránh hiện danh sách của mục trước.
 * - `version` đổi thì tải lại dù url không đổi.
 */
export function useApi(address, { scope = '', version } = {}) {
  const url = address || null;
  const key = `${pathOf(url)}|${scope}`;
  const [state, setState] = useState(() => ({ url, key, data: url ? recall(url) : null, error: null, loading: Boolean(url) }));
  const latest = useRef(0);
  const retry = useRef(0);
  const current = useRef(url);
  current.current = url;
  const reload = useCallback(async (quiet) => {
    // `reload` của mục trước còn được gọi muộn (vừa lưu xong thì đã chuyển mục): bỏ qua.
    if (!url || current.current !== url) return;
    const turn = ++latest.current;
    const gen = cacheGeneration();
    // Tự tải lại sau lỗi (quiet): giữ nguyên lời báo lỗi, không chớp vòng quay.
    if (quiet !== true) setState((s) => (s.url === url ? { ...s, key, loading: true } : switchTo(s, url, key)));
    let next;
    clearTimeout(retry.current);
    try {
      const data = await api.get(url);
      remember(url, data, gen);
      next = { data, error: null };
    } catch (error) {
      next = { data: null, error };
      // Lỗi thoáng qua của máy chủ, mạng: giữ dữ liệu đang hiện (và phần đang gõ), ít giây sau tự tải lại.
      if (error.status === 0 || error.status >= 500) {
        next.keep = true;
        if (turn === latest.current) retry.current = setTimeout(() => reload(true), RETRY_MS);
      }
    }
    // Đã chuyển sang mục khác hoặc đã có lượt tải mới hơn: bỏ câu trả lời cũ.
    if (turn !== latest.current) return;
    // Dữ liệu không đổi thì giữ nguyên đối tượng cũ để trang (và biểu mẫu đang nhập) không bị dựng lại.
    setState((s) => {
      if (next.keep && s.url === url && s.data) return { ...s, key, loading: false, failed: true };
      return { url, key, error: next.error, data: s.url === url && sameData(s.data, next.data) ? s.data : next.data, loading: false };
    });
  }, [url, key]);
  useEffect(() => {
    reload();
    return () => {
      latest.current += 1;
      clearTimeout(retry.current);
    };
  }, [reload, version]);
  // Vừa đổi url, hiệu ứng tải chưa chạy: tính luôn để không nháy dữ liệu của mục trước.
  const { data, error, loading, switching = false, failed = false } = state.url === url ? state : switchTo(state, url, key);
  const refreshingNow = loading && Boolean(data);
  useEffect(() => {
    if (!refreshingNow) return undefined;
    changeRefreshing(1);
    return () => changeRefreshing(-1);
  }, [refreshingNow]);
  useEffect(() => {
    if (!failed) return undefined;
    changeOutdated(1);
    return () => changeOutdated(-1);
  }, [failed]);
  return { data, error, loading, switching, reload };
}

function switchTo(prev, url, key) {
  const known = url ? recall(url) : null;
  const kept = known || prev.key !== key ? null : prev.data;
  return { url, key, data: known ?? kept, error: null, loading: Boolean(url), switching: Boolean(kept) };
}

/** Bọc thao tác bất đồng bộ: khoá nút khi đang chạy và giữ lỗi để hiển thị. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);
  const run = useCallback(async (fn) => {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (err) {
      setError(err);
      // Đã sang mục khác thì không còn chỗ hiện lỗi: báo bằng hộp thoại, kẻo tưởng là đã gửi xong (hết phiên thì trang đăng nhập tự báo).
      if (!shown.current && err.status !== 401) window.alert(`Thao tác vừa rồi chưa thực hiện được: ${err.message}`);
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, setError, run };
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Modal({ title, onClose, children, wide = false }) {
  const box = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement;
    if (!box.current.contains(before)) box.current.focus();
    document.body.classList.add('modal-open');
    const onKey = (e) => {
      if (e.key === 'Escape') return close.current();
      if (e.key !== 'Tab') return undefined;
      // Phím Tab chỉ đi vòng trong hộp, không lọt ra trang phía sau.
      const items = [...box.current.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      if (!items.length) return undefined;
      const inside = box.current.contains(document.activeElement);
      const edge = e.shiftKey ? items[0] : items.at(-1);
      if (inside && document.activeElement !== edge && !(e.shiftKey && document.activeElement === box.current)) return undefined;
      e.preventDefault();
      (e.shiftKey ? items.at(-1) : items[0]).focus();
      return undefined;
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (!document.querySelector('.modal-backdrop')) document.body.classList.remove('modal-open');
      before?.focus?.();
    };
  }, []);
  // Hộp có ô nhập: bấm nhầm ra ngoài không đóng, tránh mất chữ đang gõ (vẫn đóng bằng nút ✕, Huỷ, phím Esc).
  const onBackdrop = (e) => e.target === e.currentTarget && !box.current.querySelector('textarea, select, input') && onClose();
  return (
    <div className="modal-backdrop" onMouseDown={onBackdrop}>
      <div ref={box} tabIndex={-1} className={wide ? 'modal modal-wide card' : 'modal card'} role="dialog" aria-modal="true" aria-label={title}>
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
