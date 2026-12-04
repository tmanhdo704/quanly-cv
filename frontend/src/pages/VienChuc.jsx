import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { Empty, ErrorBox, Field, Loading, useAction, useApi } from '../components/ui.jsx';
import { formatDate, formatDateTime, num, RATING_LABELS } from '../labels.js';
import { currentValue, PeriodPicker, RatingBadge } from './Kpi.jsx';
import ExportPreview from '../components/ExportPreview.jsx';
import { StatsSwitch } from './Stats.jsx';

/**
 * Đánh giá, xếp loại viên chức (Quy chế của đơn vị sự nghiệp, NĐ 233/2026/NĐ-CP). Cùng khung với trang của đơn vị công chức:
 * Theo quý | Xếp loại năm | Tập thể. Khác ở nội dung đặc thù: tiêu chí Phụ lục II/III của Quy chế (tự tính phần đo được từ
 * công việc, còn lại tự chấm và cấp có thẩm quyền chấm lại) và mẫu phiếu xuất ra.
 */
const thisYear = () => Number(currentValue('year'));
const GROUP_ORDER = ['lanh_dao', 'vien_chuc', 'hop_dong'];
const TABS = [
  ['quy', 'Theo quý'],
  ['nam', 'Xếp loại năm'],
  ['tap-the', 'Tập thể đơn vị'],
];

export default function VienChuc() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'quy';
  const leader = can('xem_kpi_phong');
  const tabs = TABS.filter(([k]) => k !== 'tap-the' || leader);
  const setTab = (k) => setParams(k === 'quy' ? {} : { tab: k }, { replace: true });
  return (
    <div>
      <StatsSwitch />
      <div className="page-head">
        <div>
          <h1>Đánh giá, xếp loại chất lượng</h1>
          <p className="muted small">
            Theo Quy chế đánh giá viên chức của đơn vị (Nghị định 233/2026/NĐ-CP): tiêu chí chung 30 điểm + kết quả thực hiện nhiệm vụ 70 điểm. Theo dõi, đánh giá hằng quý;
            điểm năm là trung bình các quý.
          </p>
        </div>
      </div>
      <nav className="tabs" aria-label="Đánh giá">
        {tabs.map(([k, label]) => (
          <button key={k} type="button" className={`tab ${tab === k ? 'active' : ''}`} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </nav>
      {tab === 'nam' ? <VcYearView /> : tab === 'tap-the' && leader ? <VcOrgTab /> : <VcScores />}
    </div>
  );
}

function YearSelect({ year, onChange }) {
  const years = [];
  for (let y = thisYear(); y >= 2025; y--) years.push(y);
  return (
    <div className="filters period-picker">
      <select value={year} onChange={(e) => onChange(Number(e.target.value))} aria-label="Năm">
        {years.map((y) => (
          <option key={y} value={y}>
            Năm {y}
          </option>
        ))}
      </select>
    </div>
  );
}

// ───────────────────────── Theo quý ─────────────────────────

function VcScores() {
  const { user, can } = useAuth();
  const isTP = can('chot_kpi');
  const [params, setParams] = useSearchParams();
  const value = /^\d{4}-Q[1-4]$/.test(params.get('value') ?? '') ? params.get('value') : currentValue('quarter');
  const [selected, setSelected] = useState(params.get('user') || null);
  const d = useApi(() => api.get(`/kpi/vc-q/${value}`), [value]);
  const { busy, error, run } = useAction();
  const rows = d.data?.rows ?? [];
  useEffect(() => {
    if (!selected && rows.length === 1) setSelected(rows[0].userId);
  }, [rows, selected]);

  const change = (_t, v) => {
    const next = new URLSearchParams(params);
    next.set('value', v);
    setParams(next, { replace: true });
  };
  const openSheet = (id) => {
    setSelected(id);
    setTimeout(() => document.getElementById('vc-sheet')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
  };
  const periodEnded = d.data && new Date(d.data.period.end) <= new Date();
  const close = () =>
    window.confirm(`Chốt số liệu ${d.data.period.label}? Sau khi chốt, điểm và phiếu đánh giá quý này được lưu cố định.`) &&
    run(async () => {
      await api.post(`/kpi/vc-q/${value}/close`);
      d.reload();
    });
  const reopen = () =>
    window.confirm(`Mở lại ${d.data.period.label}? Bản chốt sẽ bị xoá và số liệu tính lại theo dữ liệu hiện tại.`) &&
    run(async () => {
      await api.del(`/kpi/snapshots/${d.data.snapshotId}`);
      d.reload();
    });

  return (
    <>
      <PeriodPicker type="quarter" value={value} onChange={change} types={['quarter']} />
      <ErrorBox error={d.error || error} />
      {d.loading && !d.data ? (
        <Loading />
      ) : d.data ? (
        <>
          <div className="card">
            <div className="detail-head">
              <h2>{d.data.period.label}</h2>
              {d.data.closed && (
                <span className="badge status-hoan_thanh">
                  Đã chốt {formatDateTime(d.data.closedAt)}
                  {d.data.closedBy ? ` · ${d.data.closedBy}` : ''}
                </span>
              )}
            </div>
            {rows.length ? (
              GROUP_ORDER.map((g) => {
                const list = rows.filter((r) => r.group === g);
                if (!list.length) return null;
                return (
                  <div key={g}>
                    {rows.some((r) => r.group !== g) && <h3 className="subhead">{d.data.groupLabels[g]}</h3>}
                    <VcScoreTable rows={list} selected={selected} onSelect={openSheet} me={user.id} value={value} />
                  </div>
                );
              })
            ) : (
              <Empty>Không có dữ liệu.</Empty>
            )}
            <div className="row">
              {can('xem_kpi_phong') && rows.length > 0 && (
                <ExportPreview className="btn" href={`/api/kpi/vc-q/${value}/export`}>
                  Xem, xuất bảng tổng hợp
                </ExportPreview>
              )}
              {isTP && !d.data.closed && periodEnded && (
                <button className="btn btn-primary" disabled={busy} onClick={close}>
                  Chốt số liệu kỳ
                </button>
              )}
              {isTP && d.data.closed && (
                <button className="btn btn-danger-outline" disabled={busy} onClick={reopen}>
                  Mở lại kỳ đã chốt
                </button>
              )}
            </div>
          </div>
          {selected && (
            <div id="vc-sheet">
              <VcQuarterSheet value={value} userId={selected} key={`${selected}-${value}-${d.data.closed}`} onSaved={d.reload} />
            </div>
          )}
        </>
      ) : null}
    </>
  );
}

/** Bảng điểm quý một nhóm, cùng bố cục bảng theo quý của đơn vị công chức. */
function VcScoreTable({ rows, selected, onSelect, me, value }) {
  return (
    <div className="table-wrap">
      <table className="kpi-table score-table">
        <thead>
          <tr>
            <th>Họ tên</th>
            <th className="num col-detail" title="Tiêu chí chung, tối đa 30 điểm">
              Chung
            </th>
            <th className="num col-detail" title="Kết quả thực hiện nhiệm vụ, tối đa 70 điểm">
              Kết quả
            </th>
            <th className="num">Tổng</th>
            <th>Mức tương ứng</th>
            <th>Phiếu</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.userId} className={selected === r.userId ? 'selected' : ''} onClick={() => onSelect(r.userId)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onSelect(r.userId)}>
              <td>
                <strong>{r.name}</strong>
                {r.userId === me && <span className="muted small"> (tôi)</span>}
                <div className="muted small">
                  {r.position ? `${r.position} · ` : ''}
                  {r.tasks} việc trong quý
                  {!r.hasSheet ? ' · chưa lập phiếu quý' : r.missing ? ` · còn ${r.missing} tiêu chí chưa chấm` : ''}
                </div>
              </td>
              <td className="num col-detail">{num(r.generalPoints)}</td>
              <td className="num col-detail">{num(r.resultPoints)}</td>
              <td className="num">{r.missing ? <span className="muted small">—</span> : <span className="kpi-total">{num(r.total)}</span>}</td>
              <td className="nowrap">
                <RatingBadge rating={r.rating} short />
              </td>
              <td onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                <ExportPreview className="btn btn-small" href={`/api/kpi/vc-q/${value}/${r.userId}/export`} title="Phụ lục II/III của quý">
                  Xem phiếu
                </ExportPreview>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small">Bấm Xem phiếu để xem, tải phiếu đánh giá của từng người; bấm vào tên để xem chi tiết điểm.</p>
    </div>
  );
}

// ───────────────────────── Phiếu quý một người (Phụ lục II/III) ─────────────────────────

function VcQuarterSheet({ value, userId, onSaved }) {
  const d = useApi(() => api.get(`/kpi/vc-q/${value}/${userId}`), [value, userId]);
  if (d.loading && !d.data) return <Loading />;
  if (d.error) return <ErrorBox error={d.error} />;
  return <VcSheetForm data={d.data} value={value} key={d.data.updatedAt ?? 'new'} onSaved={() => (d.reload(), onSaved())} />;
}

function VcSheetForm({ data, value, onSaved }) {
  const { user, criteria, sheet, row, canSelfAssess, canReview, closed, period } = data;
  const by = useMemo(() => Object.fromEntries(sheet.items.map((x) => [x.code, x])), [sheet]);
  const [items, setItems] = useState(() => Object.fromEntries(sheet.items.map((x) => [x.code, { self: x.auto && x.autoScore != null ? '' : (x.self ?? ''), note: x.note ?? '', official: x.official ?? '' }])));
  const { busy, error, run } = useAction();
  const setItem = (code, k, v) => setItems((x) => ({ ...x, [code]: { ...x[code], [k]: v } }));
  const n = (v) => (v === '' || v == null ? null : Number(v));

  // Điểm tạm tính ngay khi nhập (máy chủ tính lại khi lưu).
  const live = useMemo(() => {
    const t = { I: 0, II: 0, missing: 0 };
    for (const x of sheet.items) {
      const used = n(items[x.code].official) ?? x.autoScore ?? n(items[x.code].self);
      if (used == null) t.missing++;
      t[x.code.startsWith('II') ? 'II' : 'I'] += used ?? 0;
    }
    const r2 = (v) => Math.round(v * 100) / 100;
    return { general: r2(t.I), result: r2(t.II), total: r2(t.I + t.II), missing: t.missing };
  }, [items, sheet]);
  const ratingOf = (t) => (t >= 90 ? 'htxs' : t >= 70 ? 'htt' : t >= 50 ? 'ht' : 'kht');

  const saveSelf = () =>
    run(async () => {
      const payload = Object.fromEntries(
        sheet.items.map((x) => [x.code, x.autoScore != null ? { note: items[x.code].note } : { self: n(items[x.code].self), note: items[x.code].note }]),
      );
      await api.put(`/kpi/vc-q/${value}/${user.id}/self`, { items: payload });
      onSaved();
    });
  const saveReview = () =>
    run(async () => {
      await api.put(`/kpi/vc-q/${value}/${user.id}/review`, { items: Object.fromEntries(sheet.items.map((x) => [x.code, { official: n(items[x.code].official) }])) });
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
    const score = (k, label) => (
      <input
        className="input-score"
        type="number"
        min="0"
        max={node.max}
        step="0.25"
        value={items[node.code][k]}
        placeholder={k === 'official' ? (auto ? num(x.autoScore) : x.self != null ? num(x.self) : '') : ''}
        onChange={(e) => setItem(node.code, k, e.target.value)}
        aria-label={`${label} ${node.code}`}
      />
    );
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
            score('self', 'Tự chấm')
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
        <td className="num">{canReview ? score('official', 'Điểm đánh giá') : num(x.official)}</td>
      </tr>,
    ];
  };

  const tiles = [
    ['Tiêu chí chung', live.general, '/30'],
    ['Kết quả nhiệm vụ', live.result, '/70'],
    ['Tổng điểm', live.total, '/100'],
  ];
  return (
    <section className="card">
      <div className="row-between">
        <div>
          <h2>{user.name}</h2>
          <span className="muted small">
            {user.role === 'lanh_dao' ? 'Phụ lục II – viên chức giữ chức vụ quản lý' : 'Phụ lục III – viên chức không giữ chức vụ quản lý, người lao động'}
            {user.position ? ` · ${user.position}` : ''} · {period.label}
          </span>
        </div>
        <ExportPreview className="btn" href={`/api/kpi/vc-q/${value}/${user.id}/export`} title="Phụ lục II/III của quý">
          Xem, xuất phiếu đánh giá
        </ExportPreview>
      </div>
      {closed && <div className="alert alert-info">Quý đã chốt: phiếu được lưu cố định, không sửa được nữa.</div>}
      <div className="score-summary">
        {tiles.map(([k, v, unit]) => (
          <div key={k}>
            <span className="muted small">{k}</span>
            <strong>
              {num(v)}
              <small className="muted">{unit}</small>
            </strong>
          </div>
        ))}
        <div>
          <span className="muted small">Mức tương ứng</span>
          {live.missing ? <span className="muted small">Còn {live.missing} tiêu chí chưa chấm</span> : <RatingBadge rating={ratingOf(live.total)} />}
        </div>
      </div>
      <p className="muted small">
        Tiêu chí "tự tính" lấy theo các công việc có hạn trong quý ({row?.tasks ?? 0} việc). Điểm dùng để xếp loại = điểm cấp có thẩm quyền chấm (cột cuối); chưa chấm thì lấy
        điểm tự tính/tự chấm.
        {data.updatedAt && ` Cập nhật ${formatDateTime(data.updatedAt)}${data.updatedBy ? ` · ${data.updatedBy}` : ''}.`}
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
              <td className="num">{num(sheet.selfTotal)}</td>
              <td />
              <td className="num">{num(live.total)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {(canSelfAssess || canReview) && (
        <div className="row">
          {canSelfAssess && (
            <button className="btn btn-primary" disabled={busy} onClick={saveSelf}>
              Lưu phần tự chấm
            </button>
          )}
          {canReview && (
            <button className={canSelfAssess ? 'btn' : 'btn btn-primary'} disabled={busy} onClick={saveReview}>
              Lưu điểm đánh giá
            </button>
          )}
        </div>
      )}
    </section>
  );
}

// ───────────────────────── Xếp loại năm ─────────────────────────

function VcYearView() {
  const { user, can } = useAuth();
  const isTP = can('chot_kpi');
  const [year, setYear] = useState(thisYear());
  const d = useApi(() => api.get(`/kpi/vc/${year}`), [year]);
  return (
    <>
      <YearSelect year={year} onChange={setYear} />
      <ErrorBox error={d.error} />
      {d.loading && !d.data ? (
        <Loading />
      ) : d.data ? (
        <div className="card">
          <p className="muted small">
            Điểm năm = trung bình cộng điểm các quý đã chấm đủ. Số người Hoàn thành xuất sắc tối đa {d.data.percent}% số người đạt từ Hoàn thành tốt trong cùng nhóm, chỉ lấy
            phần nguyên; Giám đốc do Chủ tịch UBND xã xếp loại, không cao hơn mức của tập thể ({d.data.org.rating ? RATING_LABELS[d.data.org.rating] : 'chưa xếp loại'},{' '}
            {num(d.data.org.total)} điểm). Làm việc chưa đủ 06 tháng thì không xếp loại.
          </p>
          {GROUP_ORDER.map((g) => {
            const list = d.data.rows.filter((r) => r.group === g);
            if (!list.length) return null;
            const q = d.data.quotas[g];
            return (
              <div key={g}>
                <h3 className="subhead">
                  {d.data.groupLabels[g]}
                  {q && isTP && (
                    <span className="muted small">
                      {' '}
                      · tối đa {q.max} người xuất sắc ({q.eligible} người đạt từ Hoàn thành tốt)
                    </span>
                  )}
                </h3>
                <div className="table-wrap">
                  <table className="kpi-table">
                    <thead>
                      <tr>
                        <th>Họ tên</th>
                        {d.data.quarters.map((x) => (
                          <th key={x.key} className="num col-detail">
                            {x.label.replace(/\/\d{4}$/, '')}
                          </th>
                        ))}
                        <th className="num">Trung bình</th>
                        <th>Đề xuất</th>
                        <th>Xếp loại</th>
                        <th>Phiếu</th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.map((r) => (
                        <VcYearRow key={r.userId} r={r} year={year} cols={d.data.quarters.length + 5} isTP={isTP} isMe={r.userId === user.id} onSaved={d.reload} />
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
          {can('xem_kpi_phong') && (
            <div className="row">
              <ExportPreview className="btn" href={`/api/kpi/vc/${year}/export`}>
                Xem, xuất bảng tổng hợp xếp loại
              </ExportPreview>
            </div>
          )}
        </div>
      ) : null}
    </>
  );
}

function VcYearRow({ r, year, cols, isTP, isMe, onSaved }) {
  const { busy, error, run } = useAction();
  const [open, setOpen] = useState(null); // 'review' | 'self'
  const [form, setForm] = useState({
    finalRating: r.finalRating ?? '',
    reason: r.reason ?? '',
    proposal: r.proposal ?? '',
    comment: r.comment ?? '',
    months: r.months ?? 12,
    discipline: Boolean(r.discipline),
  });
  const [self, setSelf] = useState({ strengths: r.strengths ?? '', weaknesses: r.weaknesses ?? '', selfRating: r.selfRating ?? '' });
  const toggle = (k) => setOpen(open === k ? null : k);
  const saveReview = () =>
    run(async () => {
      await api.put(`/kpi/vc/${year}/${r.userId}/review`, {
        finalRating: form.finalRating || null,
        reason: form.reason.trim() || undefined,
        proposal: form.proposal.trim() || undefined,
        comment: form.comment,
        months: Number(form.months),
        discipline: form.discipline,
      });
      setOpen(null);
      onSaved();
    });
  const saveSelf = () =>
    run(async () => {
      await api.put(`/kpi/vc/${year}/${r.userId}/self`, { strengths: self.strengths, weaknesses: self.weaknesses, selfRating: self.selfRating || null });
      setOpen(null);
      onSaved();
    });
  const ratingSelect = (value, onChange, empty, suggested) => (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{empty}</option>
      {Object.entries(RATING_LABELS).map(([k, l]) => (
        <option key={k} value={k}>
          {l}
          {k === suggested ? ' (đề xuất)' : ''}
        </option>
      ))}
    </select>
  );
  return (
    <>
      <tr>
        <td>
          <strong>{r.name}</strong>
          {isMe && <span className="muted small"> (tôi)</span>}
          <div className="muted small">
            {r.position}
            {r.selfRating ? ` · tự xếp loại: ${RATING_LABELS[r.selfRating]}` : ''}
          </div>
        </td>
        {r.quarterScores.map((q) => (
          <td key={q.key} className="num col-detail" title={!q.hasSheet ? 'Chưa lập phiếu quý' : q.missing ? `Còn ${q.missing} tiêu chí chưa chấm` : ''}>
            {q.counted ? num(q.total) : <span className="muted small">—</span>}
          </td>
        ))}
        <td className="num" title={r.source === 'year' ? 'Chưa có phiếu quý chấm đủ: lấy theo phiếu năm' : ''}>
          {r.notRated ? <span className="muted small">—</span> : <strong>{num(r.total)}</strong>}
        </td>
        {/* Chỉ ghi mức (một chữ); lý do hiện khi rê chuột. */}
        <td className="nowrap" title={r.suggestNote ?? ''}>
          {r.notRated ? <span className="muted small">Không xếp loại</span> : <RatingBadge rating={r.suggested} short />}
        </td>
        <td className="nowrap" title={r.decidedBy ? `Chốt bởi ${r.decidedBy} · ${formatDate(r.decidedAt)}${r.reason ? ` · ${r.reason}` : ''}` : 'Cấp có thẩm quyền chưa chốt mức xếp loại'}>
          {r.finalRating ? <RatingBadge rating={r.finalRating} short /> : <span className="muted small">{r.notRated ? '' : 'Chưa chốt'}</span>}
        </td>
        <td>
          <div className="cell-actions">
            <ExportPreview className="btn btn-small" href={`/api/kpi/vc/${year}/${r.userId}/export`} title="Phụ lục II/III (trung bình các quý) và Mẫu phiếu xếp loại">
              Xem phiếu
            </ExportPreview>
            {isMe && (
              <button type="button" className="link small" onClick={() => toggle('self')}>
                Tự đánh giá
              </button>
            )}
            {isTP && (
              <button type="button" className="link small" onClick={() => toggle('review')}>
                Xếp loại
              </button>
            )}
          </div>
        </td>
      </tr>
      {open === 'self' && (
        <tr>
          <td colSpan={cols}>
            <ErrorBox error={error} />
            <div className="grid-2">
              <Field label="Ưu điểm">
                <textarea rows={3} value={self.strengths} onChange={(e) => setSelf({ ...self, strengths: e.target.value })} maxLength={5000} />
              </Field>
              <Field label="Hạn chế">
                <textarea rows={3} value={self.weaknesses} onChange={(e) => setSelf({ ...self, weaknesses: e.target.value })} maxLength={5000} />
              </Field>
              <Field label="Tự nhận mức xếp loại">{ratingSelect(self.selfRating, (v) => setSelf({ ...self, selfRating: v }), '— Chưa chọn —')}</Field>
            </div>
            <div className="row">
              <button className="btn btn-primary btn-small" disabled={busy} onClick={saveSelf}>
                Lưu
              </button>
              <button className="btn btn-small" onClick={() => setOpen(null)}>
                Đóng
              </button>
            </div>
          </td>
        </tr>
      )}
      {open === 'review' && (
        <tr>
          <td colSpan={cols}>
            <ErrorBox error={error} />
            <div className="grid-2">
              <Field label="Mức xếp loại chính thức">{ratingSelect(form.finalRating, (v) => setForm({ ...form, finalRating: v }), '— Chưa quyết định —', r.suggested)}</Field>
              <Field label="Lý do" hint="Bắt buộc khi khác mức đề xuất.">
                <input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} maxLength={2000} />
              </Field>
              {form.finalRating === 'kht' && (
                <Field label="Đề xuất phương án xử lý">
                  <input value={form.proposal} onChange={(e) => setForm({ ...form, proposal: e.target.value })} maxLength={2000} />
                </Field>
              )}
              <Field label="Số tháng công tác trong năm" hint="Dưới 06 tháng: không xếp loại.">
                <input className="input-narrow" type="number" min="0" max="12" value={form.months} onChange={(e) => setForm({ ...form, months: e.target.value })} />
              </Field>
            </div>
            <label className="check">
              <input type="checkbox" checked={form.discipline} onChange={(e) => setForm({ ...form, discipline: e.target.checked })} /> Thuộc điểm b, c khoản 4 Điều 11 (suy thoái; bị
              kỷ luật từ khiển trách trở lên trong năm)
            </label>
            <Field label="Ý kiến nhận xét của cấp có thẩm quyền">
              <textarea rows={2} value={form.comment} onChange={(e) => setForm({ ...form, comment: e.target.value })} maxLength={5000} />
            </Field>
            <div className="row">
              <button className="btn btn-primary btn-small" disabled={busy} onClick={saveReview}>
                Lưu
              </button>
              <button className="btn btn-small" onClick={() => setOpen(null)}>
                Đóng
              </button>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function VcOrgTab() {
  const [year, setYear] = useState(thisYear());
  return (
    <>
      <YearSelect year={year} onChange={setYear} />
      <VcOrg year={year} key={year} />
    </>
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
