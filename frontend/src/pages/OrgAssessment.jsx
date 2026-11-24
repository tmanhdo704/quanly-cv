import { useEffect, useMemo, useState } from 'react';
import { api } from '../api/client.js';
import { ErrorBox, Field, Loading, useAction, useApi } from '../components/ui.jsx';
import { formatDateTime, num, RATING_LABELS } from '../labels.js';
import ExportPreview from '../components/ExportPreview.jsx';

/**
 * Tự đánh giá, chấm điểm của tập thể phòng (hồ sơ đề xuất mức xếp loại phòng chuyên môn) theo phiếu
 * của QĐ 73/2026/QĐ-UBND: tiêu chí chung 30 điểm + kết quả thực hiện nhiệm vụ 70 điểm. Chỉ chấm các tiêu chí lá; cấp trên tự cộng.
 */
const thisYear = () => new Date(Date.now() + 7 * 3600000).getUTCFullYear();
const ratingOf = (t) => (t >= 90 ? 'htxs' : t >= 70 ? 'htt' : t >= 50 ? 'ht' : 'kht');

export default function OrgAssessment() {
  const [year, setYear] = useState(thisYear());
  const d = useApi(() => api.get(`/kpi/org/${year}`), [year]);
  const years = [];
  for (let y = thisYear(); y >= 2025; y--) years.push(y);
  return (
    <>
      <div className="filters period-picker">
        <select value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Năm">
          {years.map((y) => (
            <option key={y} value={y}>
              Năm {y}
            </option>
          ))}
        </select>
      </div>
      <ErrorBox error={d.error} />
      {d.loading && !d.data ? <Loading /> : d.data && <OrgForm key={`${year}-${d.data.doc.updatedAt ?? ''}`} year={year} data={d.data} onSaved={d.reload} />}
    </>
  );
}

function OrgForm({ year, data, onSaved }) {
  const { criteria, doc, hints, canEdit } = data;
  const [items, setItems] = useState(() => doc.items ?? {});
  const [report, setReport] = useState(doc.report ?? '');
  const [proposed, setProposed] = useState(doc.proposedRating ?? '');
  const [dirty, setDirty] = useState(false);
  const { busy, error, run } = useAction();

  // Cộng điểm lá lên các cấp trên ngay khi nhập (máy chủ cũng tính lại khi lưu).
  const totals = useMemo(() => {
    const t = {};
    const sorted = [...criteria].sort((a, b) => b.code.split('.').length - a.code.split('.').length);
    for (const c of sorted) {
      if (c.leaf) {
        const v = items[c.code]?.score;
        t[c.code] = v == null || v === '' ? 0 : Math.min(c.max, Math.max(0, Number(v)));
      } else {
        t[c.code] = criteria
          .filter((k) => k.code.startsWith(`${c.code}.`) && k.code.split('.').length === c.code.split('.').length + 1)
          .reduce((s, k) => s + (t[k.code] ?? 0), 0);
      }
    }
    t.total = (t.A ?? 0) + (t.B ?? 0);
    return t;
  }, [criteria, items]);

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const setItem = (code, patch) => {
    setDirty(true);
    setItems((x) => ({ ...x, [code]: { ...(x[code] ?? {}), ...patch } }));
  };
  const save = () =>
    run(async () => {
      const payload = Object.fromEntries(
        Object.entries(items).map(([k, v]) => [k, { score: v.score === '' || v.score == null ? null : Number(v.score), evidence: v.evidence ?? '' }]),
      );
      await api.put(`/kpi/org/${year}`, { items: payload, report, proposedRating: proposed || null });
      setDirty(false);
      onSaved();
    });

  const filled = criteria.filter((c) => c.leaf && items[c.code]?.score != null && items[c.code]?.score !== '').length;
  const leaves = criteria.filter((c) => c.leaf).length;
  return (
    <div className="card">
      <div className="detail-head">
        <h2>
          Tự đánh giá, chấm điểm của {doc.unitName} năm {year}
        </h2>
        <span className="badge status-giao">
          {num(totals.total)} điểm · {RATING_LABELS[ratingOf(totals.total)]}
        </span>
      </div>
      <p className="muted small">
        Theo phiếu kèm Kế hoạch đánh giá, xếp loại chất lượng các cơ quan chuyên môn của UBND xã (QĐ 73/2026/QĐ-UBND của UBND thành phố). Đã chấm {filled}/{leaves} tiêu chí.
        Hồ sơ nộp về UBND xã chậm nhất ngày 05/12.
        {doc.updatedAt && ` Cập nhật ${formatDateTime(doc.updatedAt)}${doc.updatedBy?.name ? ` · ${doc.updatedBy.name}` : ''}.`}
      </p>
      <ErrorBox error={error} />
      <div className="table-wrap">
        <table className="kpi-table criteria-table">
          <thead>
            <tr>
              <th>Tiêu chí</th>
              <th className="num">Tối đa</th>
              <th className="num">Tự chấm</th>
              <th>Tài liệu kiểm chứng</th>
            </tr>
          </thead>
          <tbody>
            {criteria.map((c) => (
              <tr key={c.code} className={c.leaf ? '' : c.depth <= 1 ? 'group-row' : 'subgroup-row'}>
                <td style={{ paddingLeft: `${0.5 + Math.max(0, c.depth - 1) * 1}rem` }}>
                  <span className="muted small">{c.depth === 0 ? c.code : c.code.slice(2)}</span> {c.title}
                  {c.leaf && c.rules?.length > 0 && (
                    <details className="small">
                      <summary className="muted">Cách chấm</summary>
                      {c.rules.map((r) => (
                        <div key={r}>{r}</div>
                      ))}
                    </details>
                  )}
                  {hints?.[c.code]?.total > 0 && (
                    <div className="muted small">
                      Gợi ý: {hints[c.code].label}: {hints[c.code].onTime}/{hints[c.code].total} việc đúng hạn ({num(hints[c.code].rate)}%) → {num((hints[c.code].onTime / hints[c.code].total) * c.max)}{' '}
                      điểm
                    </div>
                  )}
                </td>
                <td className="num">{num(c.max)}</td>
                <td className="num">
                  {c.leaf ? (
                    canEdit ? (
                      <input
                        className="input-score"
                        type="number"
                        min="0"
                        max={c.max}
                        step="0.1"
                        value={items[c.code]?.score ?? ''}
                        onChange={(e) => setItem(c.code, { score: e.target.value })}
                        aria-label={`Điểm tiêu chí ${c.code.slice(2)}`}
                      />
                    ) : (
                      num(items[c.code]?.score)
                    )
                  ) : (
                    <strong>{num(totals[c.code])}</strong>
                  )}
                </td>
                <td>
                  {c.leaf &&
                    (canEdit ? (
                      <input value={items[c.code]?.evidence ?? ''} onChange={(e) => setItem(c.code, { evidence: e.target.value })} maxLength={3000} placeholder="Số, ngày văn bản…" />
                    ) : (
                      <span className="small">{items[c.code]?.evidence}</span>
                    ))}
                </td>
              </tr>
            ))}
            <tr className="total-row">
              <td>Tổng cộng</td>
              <td className="num">100</td>
              <td className="num">
                <strong>{num(totals.total)}</strong>
              </td>
              <td>{RATING_LABELS[ratingOf(totals.total)]}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <Field label="Giải thích cách chấm (đưa vào Báo cáo kết quả tự đánh giá)" hint="Giải thích các tiêu chí không có hoặc thiếu tài liệu kiểm chứng; tóm tắt, trích dẫn tài liệu khi có nhiều tài liệu.">
        <textarea
          rows={5}
          value={report}
          onChange={(e) => {
            setDirty(true);
            setReport(e.target.value);
          }}
          readOnly={!canEdit}
          maxLength={20000}
        />
      </Field>
      <Field label="Mức đề xuất">
        <select
          value={proposed}
          onChange={(e) => {
            setDirty(true);
            setProposed(e.target.value);
          }}
          disabled={!canEdit}
        >
          <option value="">— Theo điểm ({RATING_LABELS[ratingOf(totals.total)]}) —</option>
          {Object.entries(RATING_LABELS).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      </Field>
      <div className="row">
        {canEdit && (
          <button className="btn btn-primary" disabled={busy || !dirty} onClick={save}>
            {busy ? 'Đang lưu…' : dirty ? 'Lưu' : 'Đã lưu'}
          </button>
        )}
        <ExportPreview className="btn" href={`/api/kpi/org/${year}/export`}>
          Xem, xuất phiếu tự đánh giá
        </ExportPreview>
      </div>
    </div>
  );
}
