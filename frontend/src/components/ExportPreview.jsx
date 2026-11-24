import { useEffect, useMemo, useState } from 'react';
import { ApiError, api, selectedUnit } from '../api/client.js';
import { ErrorBox, Loading, Modal } from './ui.jsx';

/**
 * Nút xuất báo cáo: bấm thì mở bản xem trước (dựng từ chính file Excel sẽ xuất), xem xong mới tải file.
 * `href` là đường dẫn xuất Excel dạng /api/...; bản xem trước gọi cùng đường dẫn kèm ?preview=1.
 */
export default function ExportPreview({ href, children, className = 'btn', title }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} title={title} onClick={() => setOpen(true)}>
        {children}
      </button>
      {open && <PreviewModal href={href} label={children} onClose={() => setOpen(false)} />}
    </>
  );
}

const withParam = (href, k, v) => `${href}${href.includes('?') ? '&' : '?'}${k}=${v}`;
const apiPath = (href) => href.replace(/^\/api/, '');

function PreviewModal({ href, label, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .get(withParam(apiPath(href), 'preview', '1'))
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e));
    return () => {
      alive = false;
    };
  }, [href]);

  // Tải file bằng fetch để gửi kèm đơn vị đang chọn (quản trị hệ thống) như mọi yêu cầu khác.
  async function download() {
    setSaving(true);
    setError(null);
    try {
      const headers = selectedUnit() ? { 'x-unit': selectedUnit() } : {};
      const res = await fetch(href, { credentials: 'same-origin', headers });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new ApiError(res.status, body?.error || `Máy chủ báo lỗi ${res.status}.`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = data?.fileName || 'bao-cao.xlsx';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      setError(e);
    } finally {
      setSaving(false);
    }
  }

  const sheet = data?.sheets?.[tab];
  return (
    <Modal wide title={typeof label === 'string' ? `Xem trước: ${label.replace(/^Tải\s+/, '').replace(/\s*\(Excel\)\s*$/, '')}` : 'Xem trước báo cáo'} onClose={onClose}>
      <div className="xp">
        <ErrorBox error={error} />
        {!data && !error && <Loading text="Đang dựng bản xem trước…" />}
        {data && (
          <>
            <div className="xp-bar">
              <div className="xp-tabs" role="tablist">
                {data.sheets.map((s, i) => (
                  <button key={s.name} type="button" role="tab" aria-selected={i === tab} className={i === tab ? 'xp-tab active' : 'xp-tab'} onClick={() => setTab(i)}>
                    {s.name}
                  </button>
                ))}
              </div>
              <div className="row">
                <button type="button" className="btn" onClick={onClose}>
                  Đóng
                </button>
                <button type="button" className="btn btn-primary" onClick={download} disabled={saving}>
                  {saving ? 'Đang tải…' : 'Xuất file Excel'}
                </button>
              </div>
            </div>
            <p className="muted small xp-note">Bản xem trước dựng từ đúng file sẽ xuất. Định dạng khi in (lề, cỡ giấy) xem trong Excel.</p>
            {sheet && <SheetView key={tab} sheet={sheet} />}
          </>
        )}
      </div>
    </Modal>
  );
}

/** "B3:D5" → { r1, c1, r2, c2 } (chỉ số từ 1). */
function parseRange(ref) {
  const m = String(ref).match(/^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/);
  if (!m) return null;
  const col = (s) => [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
  const r1 = +m[2];
  const c1 = col(m[1]);
  return { r1, c1, r2: m[4] ? +m[4] : r1, c2: m[3] ? col(m[3]) : c1 };
}

const PX_PER_CHAR = 7.2;

function SheetView({ sheet }) {
  const { spans, hidden } = useMemo(() => {
    const spans = new Map();
    const hidden = new Set();
    for (const ref of sheet.merges) {
      const r = parseRange(ref);
      if (!r) continue;
      spans.set(`${r.r1}:${r.c1}`, { rowSpan: r.r2 - r.r1 + 1, colSpan: r.c2 - r.c1 + 1 });
      for (let i = r.r1; i <= r.r2; i++) for (let j = r.c1; j <= r.c2; j++) if (i !== r.r1 || j !== r.c1) hidden.add(`${i}:${j}`);
    }
    return { spans, hidden };
  }, [sheet]);

  return (
    <div className="xp-sheet">
      <table className="xp-table">
        <colgroup>
          {sheet.cols.map((w, i) => (
            <col key={i} style={{ width: `${Math.max(24, Math.round(w * PX_PER_CHAR))}px` }} />
          ))}
        </colgroup>
        <tbody>
          {sheet.rows.map((row, ri) => (
            <tr key={ri} style={row.h ? { height: `${Math.round(row.h * 1.33)}px` } : undefined}>
              {row.c.map((cell, ci) => {
                const key = `${ri + 1}:${ci + 1}`;
                if (hidden.has(key)) return null;
                const span = spans.get(key);
                const s = cell.s ?? {};
                const style = {};
                if (s.b) style.fontWeight = 700;
                if (s.i) style.fontStyle = 'italic';
                if (s.sz) style.fontSize = `${Math.round(s.sz * 1.1)}px`;
                if (s.h && s.h !== 'general') style.textAlign = s.h === 'centerContinuous' ? 'center' : s.h === 'justify' ? 'justify' : s.h;
                if (s.v) style.verticalAlign = s.v === 'middle' ? 'middle' : s.v === 'bottom' ? 'bottom' : 'top';
                if (s.bg) style.background = s.bg;
                return (
                  <td key={ci} className={s.bd ? 'bd' : undefined} style={style} rowSpan={span?.rowSpan} colSpan={span?.colSpan}>
                    {cell.t}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
