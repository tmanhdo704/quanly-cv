import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { Empty, ErrorBox, Field, Loading, useAction, useApi } from '../components/ui.jsx';
import { formatDate, formatDateTime, num, RATING_LABELS } from '../labels.js';
import { RatingBadge } from './Kpi.jsx';
import ExportPreview from '../components/ExportPreview.jsx';

/**
 * Đánh giá, xếp loại viên chức theo năm (Quy chế của đơn vị sự nghiệp, NĐ 233/2026/NĐ-CP).
 * Tiêu chí đo được từ dữ liệu công việc thì tự tính; tiêu chí còn lại tự chấm, cấp có thẩm quyền chấm lại.
 */
const thisYear = () => new Date(Date.now() + 7 * 3600000).getUTCFullYear();
const GROUP_ORDER = ['lanh_dao', 'vien_chuc', 'hop_dong'];

export default function VienChuc() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'tap-the' && can('xem_kpi_phong') ? 'tap-the' : 'ca-nhan';
  const [year, setYear] = useState(thisYear());
  const years = [];
  for (let y = thisYear(); y >= 2025; y--) years.push(y);
  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Đánh giá, xếp loại chất lượng viên chức</h1>
          <p className="muted small">
            Theo Quy chế đánh giá của đơn vị (NĐ 233/2026/NĐ-CP): tiêu chí chung 30 điểm + kết quả thực hiện nhiệm vụ 70 điểm, đánh giá theo năm. Tiêu chí đo được từ dữ liệu
            công việc thì phần mềm tự tính; tiêu chí còn lại tự chấm và cấp có thẩm quyền chấm lại.
          </p>
        </div>
      </div>
      <nav className="tabs" aria-label="Đánh giá">
        <button type="button" className={`tab ${tab === 'ca-nhan' ? 'active' : ''}`} onClick={() => setParams({}, { replace: true })}>
          Viên chức, người lao động
        </button>
        {can('xem_kpi_phong') && (
          <button type="button" className={`tab ${tab === 'tap-the' ? 'active' : ''}`} onClick={() => setParams({ tab: 'tap-the' }, { replace: true })}>
            Tập thể đơn vị
          </button>
        )}
      </nav>
      <div className="filters period-picker">
        <select value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Năm">
          {years.map((y) => (
            <option key={y} value={y}>
              Năm {y}
            </option>
          ))}
        </select>
      </div>
      {tab === 'tap-the' ? <VcOrg year={year} key={`org-${year}`} /> : <People year={year} key={`p-${year}`} />}
    </div>
  );
}

// ───────────────────────── Bảng xếp loại ─────────────────────────

function People({ year }) {
  const { user, can } = useAuth();
  const d = useApi(() => api.get(`/kpi/vc/${year}`), [year]);
  const [selected, setSelected] = useState(null);
  if (d.loading && !d.data) return <Loading />;
  if (d.error) return <ErrorBox error={d.error} />;
  const { rows, quotas, org, groupLabels, percent } = d.data;
  const sel = selected ?? (rows.length === 1 ? rows[0].userId : null);
  // Mở phiếu chấm chi tiết của một người và cuộn xuống chỗ phiếu.
  const openSheet = (id) => {
    setSelected(id);
    setTimeout(() => document.getElementById('vc-sheet')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
  };
  return (
    <>
      <div className="card">
        <p className="muted small">
          Tập thể đơn vị: {org.rating ? <RatingBadge rating={org.rating} /> : 'chưa xếp loại'} ({num(org.total)} điểm). Số người Hoàn thành xuất sắc tối đa {percent}% số người
          đạt từ Hoàn thành tốt trong từng nhóm (lấy phần nguyên); người đứng đầu không xếp cao hơn mức của tập thể.
        </p>
        <p className="small">
          Bấm <strong>Xem phiếu</strong> ở từng dòng để xem, tải phiếu đánh giá của người đó; bấm vào tên để mở phiếu chấm chi tiết bên dưới.
        </p>
        {rows.length ? (
          GROUP_ORDER.map((g) => {
            const list = rows.filter((r) => r.group === g);
            if (!list.length) return null;
            const q = quotas[g];
            return (
              <div key={g}>
                <h3 className="subhead">
                  {groupLabels[g]}
                  {q && can('xem_kpi_phong') && <span className="muted small"> · tối đa {q.max} người xuất sắc ({q.eligible} người đạt từ Hoàn thành tốt)</span>}
                </h3>
                <div className="table-wrap">
                  <table className="kpi-table score-table">
                    <thead>
                      <tr>
                        <th>Họ tên</th>
                        <th className="num col-detail">Chung</th>
                        <th className="num col-detail">Kết quả</th>
                        <th className="num">Tổng</th>
                        <th>Đề xuất</th>
                        <th>Xếp loại</th>
                        <th>Phiếu</th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.map((r) => (
                        <tr key={r.userId} className={sel === r.userId ? 'selected' : ''} onClick={() => openSheet(r.userId)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && openSheet(r.userId)}>
                          <td>
                            <strong>{r.name}</strong>
                            {r.userId === user.id && <span className="muted small"> (tôi)</span>}
                            <div className="muted small">
                              {r.position ? `${r.position} · ` : ''}
                              {r.tasks} việc trong năm
                              {r.missing && !r.notRated ? ` · còn ${r.missing} tiêu chí chưa chấm` : ''}
                            </div>
                          </td>
                          <td className="num col-detail">{num(r.generalPoints)}</td>
                          <td className="num col-detail">{num(r.resultPoints)}</td>
                          <td className="num">
                            <span className="kpi-total">{num(r.total)}</span>
                          </td>
                          {/* Chỉ ghi mức (một chữ); lý do (vượt tỷ lệ, giới hạn của người đứng đầu…) hiện khi rê chuột và trong phiếu chi tiết. */}
                          <td className="nowrap" title={r.suggestNote ?? ''}>
                            {r.notRated ? <span className="muted small">Không xếp loại</span> : <RatingBadge rating={r.suggested} short />}
                          </td>
                          <td className="nowrap" title={r.decidedBy ? `Chốt bởi ${r.decidedBy}` : 'Cấp có thẩm quyền chưa chốt mức xếp loại'}>
                            {r.finalRating ? <RatingBadge rating={r.finalRating} short /> : <span className="muted small">{r.notRated ? '' : 'Chưa chốt'}</span>}
                          </td>
                          <td onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                            <ExportPreview className="btn btn-small" href={`/api/kpi/vc/${year}/${r.userId}/export`}>
                              Xem phiếu
                            </ExportPreview>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })
        ) : (
          <Empty>Đơn vị chưa có viên chức, người lao động nào.</Empty>
        )}
        {can('xem_kpi_phong') && rows.length > 0 && (
          <div className="row">
            <ExportPreview className="btn" href={`/api/kpi/vc/${year}/export`}>
              Xem, xuất bảng tổng hợp xếp loại
            </ExportPreview>
          </div>
        )}
      </div>
      {sel && (
        <div id="vc-sheet">
          <Sheet year={year} userId={sel} key={`${sel}-${year}`} onSaved={d.reload} />
        </div>
      )}
    </>
  );
}

// ───────────────────────── Phiếu một người (Phụ lục II/III + Mẫu phiếu) ─────────────────────────

function Sheet({ year, userId, onSaved }) {
  const d = useApi(() => api.get(`/kpi/vc/${year}/${userId}`), [year, userId]);
  if (d.loading && !d.data) return <Loading />;
  if (d.error) return <ErrorBox error={d.error} />;
  return <SheetForm data={d.data} year={year} key={d.data.evaluation?.updatedAt ?? 'new'} onSaved={() => (d.reload(), onSaved())} />;
}

function SheetForm({ data, year, onSaved }) {
  const { user, criteria, sheet, evaluation: ev, row, canSelfAssess, canReview } = data;
  const by = useMemo(() => Object.fromEntries(sheet.items.map((x) => [x.code, x])), [sheet]);
  const [items, setItems] = useState(() => Object.fromEntries(sheet.items.map((x) => [x.code, { self: x.auto && x.autoScore != null ? '' : (x.self ?? ''), note: x.note ?? '', official: x.official ?? '' }])));
  const [self, setSelf] = useState({ strengths: ev?.strengths ?? '', weaknesses: ev?.weaknesses ?? '', selfRating: ev?.selfRating ?? '' });
  const [review, setReview] = useState({
    comment: ev?.comment ?? '',
    months: ev?.months ?? 12,
    discipline: Boolean(ev?.discipline),
    finalRating: ev?.finalRating ?? '',
    reason: ev?.reason ?? '',
    proposal: ev?.proposal ?? '',
  });
  const { busy, error, run } = useAction();
  const setItem = (code, k, v) => setItems((x) => ({ ...x, [code]: { ...x[code], [k]: v } }));
  const n = (v) => (v === '' || v == null ? null : Number(v));

  // Tổng tạm tính ngay khi nhập (máy chủ tính lại khi lưu).
  const live = useMemo(() => {
    let selfT = 0;
    let usedT = 0;
    for (const x of sheet.items) {
      const sv = x.autoScore ?? n(items[x.code].self);
      const used = n(items[x.code].official) ?? sv;
      selfT += sv ?? 0;
      usedT += used ?? 0;
    }
    return { self: Math.round(selfT * 100) / 100, used: Math.round(usedT * 100) / 100 };
  }, [items, sheet]);

  const saveSelf = () =>
    run(async () => {
      const payload = Object.fromEntries(
        sheet.items.map((x) => [x.code, x.autoScore != null ? { note: items[x.code].note } : { self: n(items[x.code].self), note: items[x.code].note }]),
      );
      await api.put(`/kpi/vc/${year}/${user.id}/self`, { items: payload, ...self, selfRating: self.selfRating || null });
      onSaved();
    });
  const saveReview = () =>
    run(async () => {
      const payload = Object.fromEntries(sheet.items.map((x) => [x.code, { official: n(items[x.code].official) }]));
      await api.put(`/kpi/vc/${year}/${user.id}/review`, {
        items: payload,
        comment: review.comment,
        months: Number(review.months),
        discipline: review.discipline,
        finalRating: review.finalRating || null,
        reason: review.reason.trim() || undefined,
        proposal: review.proposal.trim() || undefined,
      });
      onSaved();
    });

  const renderNode = (node, depth) => {
    if (node.children) {
      return [
        <tr key={node.code} className={depth === 0 ? 'group-row' : 'subgroup-row'}>
          <td style={{ paddingLeft: `${0.5 + depth}rem` }}>
            <span className="muted small">{node.code.split('.').at(-1)}</span> {node.title}
          </td>
          <td className="num">{num(node.max)}</td>
          <td className="num">{num(sheet.groups[node.code]?.self)}</td>
          <td />
          <td className="num">{num(sheet.groups[node.code]?.used)}</td>
        </tr>,
        ...node.children.flatMap((c) => renderNode(c, depth + 1)),
      ];
    }
    const x = by[node.code];
    const auto = x.autoScore != null;
    return [
      <tr key={node.code}>
        <td style={{ paddingLeft: `${0.5 + depth}rem` }}>
          <span className="muted small">{node.code.split('.').at(-1)}</span> {node.title}
          {x.basis && <div className="muted small">{x.basis}</div>}
        </td>
        <td className="num">{num(node.max)}</td>
        <td className="num">
          {auto ? (
            <span title="Tự tính từ dữ liệu công việc">
              {num(x.autoScore)} <span className="badge outcome-dung_han">tự tính</span>
            </span>
          ) : canSelfAssess ? (
            <input
              className="input-score"
              type="number"
              min="0"
              max={node.max}
              step="0.25"
              value={items[node.code].self}
              onChange={(e) => setItem(node.code, 'self', e.target.value)}
              aria-label={`Tự chấm ${node.code}`}
            />
          ) : (
            num(x.self)
          )}
        </td>
        <td>
          {canSelfAssess ? (
            <input value={items[node.code].note} onChange={(e) => setItem(node.code, 'note', e.target.value)} placeholder="Thuyết minh, minh chứng" maxLength={2000} />
          ) : (
            <span className="small">{x.note}</span>
          )}
        </td>
        <td className="num">
          {canReview ? (
            <input
              className="input-score"
              type="number"
              min="0"
              max={node.max}
              step="0.25"
              value={items[node.code].official}
              placeholder={auto ? num(x.autoScore) : x.self != null ? num(x.self) : ''}
              onChange={(e) => setItem(node.code, 'official', e.target.value)}
              aria-label={`Điểm đánh giá ${node.code}`}
            />
          ) : (
            num(x.official)
          )}
        </td>
      </tr>,
    ];
  };

  return (
    <section className="card">
      <div className="row-between">
        <div>
          <h2>{user.name}</h2>
          <span className="muted small">
            {user.role === 'lanh_dao' ? 'Phụ lục II – viên chức giữ chức vụ quản lý' : 'Phụ lục III – viên chức không giữ chức vụ quản lý, người lao động'}
            {user.position ? ` · ${user.position}` : ''}
          </span>
        </div>
        <ExportPreview className="btn" href={`/api/kpi/vc/${year}/${user.id}/export`}>
          Xem, xuất phiếu
        </ExportPreview>
      </div>
      <div className="score-summary">
        <div>
          <span className="muted small">Tự chấm</span>
          <strong>
            {num(live.self)}
            <small className="muted">/100</small>
          </strong>
        </div>
        <div>
          <span className="muted small">Điểm dùng để xếp loại</span>
          <strong>
            {num(live.used)}
            <small className="muted">/100</small>
          </strong>
        </div>
        <div>
          <span className="muted small">Mức theo điểm</span>
          {row?.notRated ? <span className="muted">Không xếp loại</span> : <RatingBadge rating={row?.byScore} />}
        </div>
        <div>
          <span className="muted small">Xếp loại chính thức</span>
          <RatingBadge rating={ev?.finalRating} />
        </div>
      </div>
      <p className="muted small">
        Điểm dùng để xếp loại = điểm cấp có thẩm quyền chấm (cột cuối); chưa chấm thì lấy điểm tự tính/tự chấm. Tiêu chí "tự tính" lấy theo các công việc có hạn trong năm
        {sheet.missing ? `. Còn ${sheet.missing} tiêu chí chưa chấm.` : '.'}
      </p>
      <ErrorBox error={error} />
      <div className="table-wrap">
        <table className="kpi-table criteria-table">
          <thead>
            <tr>
              <th>Nội dung đánh giá</th>
              <th className="num">Tối đa</th>
              <th className="num">Tự chấm</th>
              <th>Thuyết minh</th>
              <th className="num">Điểm đánh giá</th>
            </tr>
          </thead>
          <tbody>
            {criteria.flatMap((c) => renderNode(c, 0))}
            <tr className="total-row">
              <td>Tổng cộng</td>
              <td className="num">100</td>
              <td className="num">{num(live.self)}</td>
              <td />
              <td className="num">{num(live.used)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      {canSelfAssess && (
        <div className="subsection">
          <h3>Tự đánh giá</h3>
          <div className="grid-2">
            <Field label="Ưu điểm">
              <textarea rows={3} value={self.strengths} onChange={(e) => setSelf({ ...self, strengths: e.target.value })} maxLength={5000} />
            </Field>
            <Field label="Hạn chế">
              <textarea rows={3} value={self.weaknesses} onChange={(e) => setSelf({ ...self, weaknesses: e.target.value })} maxLength={5000} />
            </Field>
            <Field label="Tự nhận mức xếp loại">
              <select value={self.selfRating} onChange={(e) => setSelf({ ...self, selfRating: e.target.value })}>
                <option value="">— Chưa chọn —</option>
                {Object.entries(RATING_LABELS).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <button className="btn btn-primary" disabled={busy} onClick={saveSelf}>
            Lưu phần tự đánh giá
          </button>
        </div>
      )}
      {!canSelfAssess && (ev?.strengths || ev?.weaknesses) && (
        <dl className="meta">
          <div>
            <dt>Ưu điểm</dt>
            <dd>{ev.strengths || '—'}</dd>
          </div>
          <div>
            <dt>Hạn chế</dt>
            <dd>{ev.weaknesses || '—'}</dd>
          </div>
          <div>
            <dt>Tự nhận mức</dt>
            <dd>{ev.selfRating ? RATING_LABELS[ev.selfRating] : '—'}</dd>
          </div>
        </dl>
      )}

      {canReview && (
        <div className="review-box">
          <h3>Cấp có thẩm quyền</h3>
          <div className="grid-2">
            <Field label="Số tháng công tác trong năm" hint="Dưới 06 tháng: không xếp loại.">
              <input className="input-narrow" type="number" min="0" max="12" value={review.months} onChange={(e) => setReview({ ...review, months: e.target.value })} />
            </Field>
            <label className="check">
              <input type="checkbox" checked={review.discipline} onChange={(e) => setReview({ ...review, discipline: e.target.checked })} /> Thuộc điểm b, c khoản 4 Điều 11
              (suy thoái; bị kỷ luật từ khiển trách trở lên trong năm)
            </label>
          </div>
          <Field label="Ý kiến nhận xét của cấp có thẩm quyền">
            <textarea rows={3} value={review.comment} onChange={(e) => setReview({ ...review, comment: e.target.value })} maxLength={5000} />
          </Field>
          <div className="grid-2">
            <Field label="Mức xếp loại chính thức" hint={row?.suggested ? `Đề xuất: ${RATING_LABELS[row.suggested]}${row.suggestNote ? ` – ${row.suggestNote}` : ''}` : row?.suggestNote}>
              <select value={review.finalRating} onChange={(e) => setReview({ ...review, finalRating: e.target.value })}>
                <option value="">— Chưa quyết định —</option>
                {Object.entries(RATING_LABELS).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Lý do (khi khác mức đề xuất)">
              <input value={review.reason} onChange={(e) => setReview({ ...review, reason: e.target.value })} maxLength={2000} />
            </Field>
            {review.finalRating === 'kht' && (
              <Field label="Đề xuất phương án xử lý">
                <input value={review.proposal} onChange={(e) => setReview({ ...review, proposal: e.target.value })} maxLength={2000} />
              </Field>
            )}
          </div>
          <button className="btn btn-primary" disabled={busy} onClick={saveReview}>
            Lưu điểm đánh giá và xếp loại
          </button>
          {ev?.decidedAt && (
            <p className="muted small">
              Đã xếp loại: {ev.decidedBy?.name} · {formatDate(ev.decidedAt)}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

// ───────────────────────── Tập thể đơn vị (Phụ lục I) ─────────────────────────

function VcOrg({ year }) {
  const d = useApi(() => api.get(`/kpi/vc-org/${year}`), [year]);
  if (d.loading && !d.data) return <Loading />;
  if (d.error) return <ErrorBox error={d.error} />;
  return <VcOrgForm data={d.data} year={year} key={d.data.doc.updatedAt ?? 'new'} onSaved={d.reload} />;
}

function VcOrgForm({ data, year, onSaved }) {
  const { criteria, doc, sheet, hints, canEdit } = data;
  const by = Object.fromEntries(sheet.items.map((x) => [x.code, x]));
  const [items, setItems] = useState(() => Object.fromEntries(sheet.items.map((x) => [x.code, { score: x.self ?? '', official: x.official ?? '', evidence: x.evidence ?? '' }])));
  const [noUrgent, setNoUrgent] = useState(Boolean(doc.noUrgent));
  const c0 = doc.conditions ?? {};
  const [cond, setCond] = useState({
    completionRate: c0.completionRate ?? '',
    exceedRate: c0.exceedRate ?? '',
    lateRate: c0.lateRate ?? '',
    allOnTime: c0.allOnTime ?? true,
    fixedAll: c0.fixedAll ?? true,
    violation: c0.violation ?? false,
  });
  const [rating, setRating] = useState({ proposedRating: doc.proposedRating ?? '', recognizedRating: doc.recognizedRating ?? '', report: doc.report ?? '' });
  const { busy, error, run } = useAction();
  const n = (v) => (v === '' || v == null ? null : Number(v));
  const maxOf = (code, base) => (noUrgent && code === 'II.1.a' ? 25 : noUrgent && code === 'II.1.b' ? 0 : base);
  const setItem = (code, k, v) => setItems((x) => ({ ...x, [code]: { ...x[code], [k]: v } }));

  const save = () =>
    run(async () => {
      await api.put(`/kpi/vc-org/${year}`, {
        noUrgent,
        items: Object.fromEntries(Object.entries(items).map(([k, v]) => [k, { score: n(v.score), official: n(v.official), evidence: v.evidence }])),
        conditions: {
          completionRate: n(cond.completionRate),
          exceedRate: n(cond.exceedRate),
          lateRate: n(cond.lateRate),
          allOnTime: cond.allOnTime,
          fixedAll: cond.fixedAll,
          violation: cond.violation,
        },
        proposedRating: rating.proposedRating || null,
        recognizedRating: rating.recognizedRating || null,
        report: rating.report,
      });
      onSaved();
    });

  const renderNode = (node, depth) => {
    if (node.children) {
      return [
        <tr key={node.code} className={depth === 0 ? 'group-row' : 'subgroup-row'}>
          <td style={{ paddingLeft: `${0.5 + depth}rem` }}>
            <span className="muted small">{node.code.split('.').at(-1)}</span> {node.title}
          </td>
          <td className="num">{num(node.max)}</td>
          <td className="num">{num(sheet.groups[node.code]?.self)}</td>
          <td className="num">{num(sheet.groups[node.code]?.used)}</td>
          <td />
        </tr>,
        ...node.children.flatMap((c) => renderNode(c, depth + 1)),
      ];
    }
    const max = maxOf(node.code, node.max);
    const input = (k) =>
      canEdit ? (
        <input className="input-score" type="number" min="0" max={max} step="0.25" value={items[node.code][k]} onChange={(e) => setItem(node.code, k, e.target.value)} disabled={max === 0} />
      ) : (
        num(by[node.code]?.[k === 'score' ? 'self' : 'official'])
      );
    return [
      <tr key={node.code}>
        <td style={{ paddingLeft: `${0.5 + depth}rem` }}>
          <span className="muted small">{node.code.split('.').at(-1)}</span> {node.title}
          {node.hint && <div className="muted small">{node.hint}</div>}
        </td>
        <td className="num">{num(max)}</td>
        <td className="num">{input('score')}</td>
        <td className="num">{input('official')}</td>
        <td>
          {canEdit ? (
            <input value={items[node.code].evidence} onChange={(e) => setItem(node.code, 'evidence', e.target.value)} placeholder="Tài liệu, số liệu chứng minh" maxLength={3000} />
          ) : (
            <span className="small">{by[node.code]?.evidence}</span>
          )}
        </td>
      </tr>,
    ];
  };

  return (
    <div className="card">
      <div className="detail-head">
        <h2>Tập thể đơn vị năm {year}</h2>
        <span className="badge status-giao">
          {num(sheet.total)} điểm · đề xuất {RATING_LABELS[sheet.suggestion.rating]}
        </span>
      </div>
      <p className="muted small">
        Phụ lục I Quy chế. Gợi ý từ phần mềm: {hints.tasks} việc đã đến hạn trong năm ({hints.urgent} việc đột xuất), hoàn thành {num(hints.completionRate)}%, chậm hạn{' '}
        {num(hints.lateRate)}% số việc đã xong.
        {doc.updatedAt && ` Cập nhật ${formatDateTime(doc.updatedAt)}${doc.updatedBy?.name ? ` · ${doc.updatedBy.name}` : ''}.`}
      </p>
      <ErrorBox error={error} />
      <label className="check">
        <input type="checkbox" checked={noUrgent} onChange={(e) => setNoUrgent(e.target.checked)} disabled={!canEdit} /> Trong năm không có nhiệm vụ đột xuất (mục II.1.a tính
        tối đa 25 điểm, mục II.1.b không chấm)
      </label>
      <div className="table-wrap">
        <table className="kpi-table criteria-table">
          <thead>
            <tr>
              <th>Nội dung đánh giá</th>
              <th className="num">Tối đa</th>
              <th className="num">Tự chấm</th>
              <th className="num">Điểm đánh giá</th>
              <th>Thuyết minh, số liệu chứng minh</th>
            </tr>
          </thead>
          <tbody>
            {criteria.flatMap((c) => renderNode(c, 0))}
            <tr className="total-row">
              <td>Tổng cộng</td>
              <td className="num">100</td>
              <td className="num">{num(sheet.selfTotal)}</td>
              <td className="num">{num(sheet.total)}</td>
              <td />
            </tr>
          </tbody>
        </table>
      </div>

      <fieldset className="fieldset">
        <legend>Điều kiện xếp loại (Điều 6 Quy chế)</legend>
        <div className="grid-3">
          <Field label="Tỷ lệ hoàn thành nhiệm vụ (%)" hint={hints.completionRate != null ? `Theo phần mềm: ${num(hints.completionRate)}%` : ''}>
            <input type="number" min="0" max="100" value={cond.completionRate} onChange={(e) => setCond({ ...cond, completionRate: e.target.value })} disabled={!canEdit} />
          </Field>
          <Field label="Tỷ lệ nhiệm vụ vượt mức (%)">
            <input type="number" min="0" max="100" value={cond.exceedRate} onChange={(e) => setCond({ ...cond, exceedRate: e.target.value })} disabled={!canEdit} />
          </Field>
          <Field label="Tỷ lệ nhiệm vụ chậm tiến độ (%)" hint={hints.lateRate != null ? `Theo phần mềm: ${num(hints.lateRate)}%` : ''}>
            <input type="number" min="0" max="100" value={cond.lateRate} onChange={(e) => setCond({ ...cond, lateRate: e.target.value })} disabled={!canEdit} />
          </Field>
        </div>
        {[
          ['allOnTime', 'Mọi nhiệm vụ hoàn thành đúng thời hạn'],
          ['fixedAll', 'Đã khắc phục toàn bộ hạn chế, khuyết điểm được chỉ ra (nếu có)'],
          ['violation', 'Bị kết luận có sai phạm công tác cán bộ, mất đoàn kết nội bộ, bè phái…'],
        ].map(([k, l]) => (
          <label key={k} className="check">
            <input type="checkbox" checked={cond[k]} onChange={(e) => setCond({ ...cond, [k]: e.target.checked })} disabled={!canEdit} /> {l}
          </label>
        ))}
        {sheet.suggestion.notes.length > 0 && <p className="muted small">{sheet.suggestion.notes.join(' ')}</p>}
      </fieldset>

      <div className="grid-2">
        <Field label="Tự đề xuất mức xếp loại">
          <select value={rating.proposedRating} onChange={(e) => setRating({ ...rating, proposedRating: e.target.value })} disabled={!canEdit}>
            <option value="">— Theo điểm và điều kiện ({RATING_LABELS[sheet.suggestion.rating]}) —</option>
            {Object.entries(RATING_LABELS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Mức được Chủ tịch UBND xã công nhận" hint="Ghi sau khi có quyết định. Được công nhận xuất sắc thì tỷ lệ cá nhân xuất sắc lên tối đa 25%.">
          <select value={rating.recognizedRating} onChange={(e) => setRating({ ...rating, recognizedRating: e.target.value })} disabled={!canEdit}>
            <option value="">— Chưa có —</option>
            {Object.entries(RATING_LABELS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="row">
        {canEdit && (
          <button className="btn btn-primary" disabled={busy} onClick={save}>
            {busy ? 'Đang lưu…' : 'Lưu'}
          </button>
        )}
        <ExportPreview className="btn" href={`/api/kpi/vc-org/${year}/export`}>
          Xem, xuất phiếu Phụ lục I
        </ExportPreview>
      </div>
    </div>
  );
}
