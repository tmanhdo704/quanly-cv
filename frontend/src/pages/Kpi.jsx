import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { Empty, ErrorBox, Field, Loading, useAction, useApi } from '../components/ui.jsx';
import { decimal, formatDate, formatDateTime, LEVEL_LABELS, LEVELS, num, percent, TASK_ROLE_LABELS } from '../labels.js';

function currentValue(type) {
  const vn = new Date(Date.now() + 7 * 3600000);
  const y = vn.getUTCFullYear();
  const m = vn.getUTCMonth() + 1;
  if (type === 'month') return `${y}-${String(m).padStart(2, '0')}`;
  if (type === 'quarter') return `${y}-Q${Math.ceil(m / 3)}`;
  return String(y);
}

// Dùng ô chọn thay cho <input type="month"> vì Safari trên máy tính không hỗ trợ kiểu đó.
function PeriodPicker({ type, value, onChange, quarterOnly = false }) {
  const year = Number(value.slice(0, 4));
  const thisYear = Number(currentValue('year'));
  const years = [];
  for (let y = thisYear + 1; y >= Math.min(2025, year); y--) years.push(y);
  const rest = value.slice(4); // '-11', '-Q4' hoặc ''

  return (
    <div className="filters period-picker">
      {!quarterOnly && (
        <select value={type} onChange={(e) => onChange(e.target.value, currentValue(e.target.value))} aria-label="Loại kỳ">
          <option value="quarter">Theo quý (kỳ đánh giá)</option>
          <option value="month">Theo tháng</option>
          <option value="year">Theo năm</option>
        </select>
      )}
      {type === 'month' && (
        <select value={value.slice(5)} onChange={(e) => onChange(type, `${year}-${e.target.value}`)} aria-label="Tháng">
          {Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0')).map((m) => (
            <option key={m} value={m}>
              Tháng {Number(m)}
            </option>
          ))}
        </select>
      )}
      {type === 'quarter' && (
        <select value={value.slice(6)} onChange={(e) => onChange(type, `${year}-Q${e.target.value}`)} aria-label="Quý">
          {[1, 2, 3, 4].map((q) => (
            <option key={q} value={q}>
              Quý {q}
            </option>
          ))}
        </select>
      )}
      <select value={year} onChange={(e) => onChange(type, `${e.target.value}${rest}`)} aria-label="Năm">
        {years.map((y) => (
          <option key={y} value={y}>
            {y}
          </option>
        ))}
      </select>
    </div>
  );
}

function downloadCsv(kpi) {
  const head = [
    'Họ tên',
    'Nhóm',
    'Số việc được tính',
    'KL giao',
    'KL hoàn thành',
    'A – Khối lượng',
    'B – Chất lượng',
    'C – Tiến độ',
    'D – Trách nhiệm',
    'KPI',
    'Điểm (/70)',
    ...LEVELS.map((lv) => `Số việc ${lv}`),
    'Tỷ lệ đúng hạn (%)',
    'Số lần trả lại',
  ];
  const rows = kpi.rows.map((r) => [
    r.name,
    r.role === 'lanh_dao' ? 'Lãnh đạo (tạm tính)' : 'Chuyên viên',
    r.counted ?? '',
    r.klGiao ?? '',
    r.klHT ?? '',
    r.A ?? '',
    r.B ?? '',
    r.C ?? '',
    r.D ?? '',
    r.kpi ?? '',
    r.officialPoints ?? '',
    ...LEVELS.map((lv) => r.byLevel?.[lv] ?? 0),
    r.onTimeRate == null ? '' : (r.onTimeRate * 100).toFixed(1),
    r.returns,
  ]);
  const esc = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const csv = '\ufeff' + [head, ...rows].map((r) => r.map(esc).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `KPI_${kpi.period.key}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

export default function Kpi() {
  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Đánh giá kết quả thực hiện nhiệm vụ (KPI)</h1>
          <p className="muted small">70 điểm kết quả nhiệm vụ, chấm theo khối lượng (A), chất lượng (B), tiến độ (C), trách nhiệm (D). Kỳ đánh giá là quý.</p>
        </div>
      </div>
      <Scores />
    </div>
  );
}

function Scores() {
  const { user, can } = useAuth();
  const isTP = can('chot_kpi');
  const [params, setParams] = useSearchParams();
  const type = params.get('period') || 'quarter';
  const value = params.get('value') || currentValue(type);
  const [selected, setSelected] = useState(params.get('user') || null);

  const kpi = useApi(() => api.get(`/kpi${qs({ period: type, value })}`), [type, value]);
  const formula = useApi(() => api.get('/kpi/formula'), []);
  const { busy, error, run } = useAction();

  const rows = kpi.data?.rows ?? [];
  useEffect(() => {
    if (!selected && rows.length === 1) setSelected(rows[0].userId);
  }, [rows, selected]);

  const change = (t, v) => {
    const next = new URLSearchParams(params);
    next.set('period', t);
    next.set('value', v);
    setParams(next, { replace: true });
  };
  const periodEnded = kpi.data && new Date(kpi.data.period.end) <= new Date();
  const legacy = kpi.data && rows.length > 0 && !('A' in rows[0]);
  const staffRows = rows.filter((r) => r.role !== 'lanh_dao');
  const leaderRows = rows.filter((r) => r.role === 'lanh_dao');

  const close = () =>
    window.confirm(`Chốt KPI ${kpi.data.period.label}? Sau khi chốt, số liệu kỳ này được lưu cố định.`) &&
    run(async () => {
      await api.post('/kpi/snapshots', { period: type, value });
      kpi.reload();
    });
  const reopen = () =>
    window.confirm(`Mở lại ${kpi.data.period.label}? Bản chốt sẽ bị xoá và số liệu tính lại theo dữ liệu hiện tại.`) &&
    run(async () => {
      await api.del(`/kpi/snapshots/${kpi.data.snapshotId}`);
      kpi.reload();
    });

  return (
    <>
      <PeriodPicker type={type} value={value} onChange={change} />
      <ErrorBox error={kpi.error || error} />
      {kpi.loading && !kpi.data ? (
        <Loading />
      ) : kpi.data ? (
        <>
          <div className="card">
            <div className="detail-head">
              <h2>{kpi.data.period.label}</h2>
              {kpi.data.closed ? (
                <span className="badge status-hoan_thanh">
                  Đã chốt {formatDateTime(kpi.data.closedAt)}
                  {kpi.data.closedBy ? ` · ${kpi.data.closedBy}` : ''}
                </span>
              ) : (
                <span className="badge status-giao">Số liệu tạm tính, chưa chốt</span>
              )}
            </div>
            {legacy ? (
              <div className="alert alert-info">Kỳ này được chốt theo cách tính cũ. Mở lại kỳ rồi chốt lại để có bảng điểm mới.</div>
            ) : staffRows.length || leaderRows.length ? (
              <>
                {staffRows.length > 0 && <ScoreTable rows={staffRows} selected={selected} onSelect={setSelected} me={user.id} />}
                {leaderRows.length > 0 && (
                  <>
                    <h3 className="subhead">
                      Lãnh đạo <span className="badge status-giao">tạm tính</span>
                    </h3>
                    <p className="muted small">Chấm theo các việc được giao; chưa có cách tính chuẩn cho lãnh đạo nên không xếp chung với chuyên viên.</p>
                    <ScoreTable rows={leaderRows} selected={selected} onSelect={setSelected} me={user.id} />
                  </>
                )}
              </>
            ) : (
              <Empty>Không có dữ liệu.</Empty>
            )}
            <div className="row">
              {rows.length > 0 && (
                <button className="btn" onClick={() => downloadCsv(kpi.data)}>
                  Tải bảng tổng hợp (CSV)
                </button>
              )}
              {isTP && !kpi.data.closed && periodEnded && (
                <button className="btn btn-primary" disabled={busy} onClick={close}>
                  Chốt số liệu kỳ
                </button>
              )}
              {isTP && kpi.data.closed && (
                <button className="btn btn-danger-outline" disabled={busy} onClick={reopen}>
                  Mở lại kỳ đã chốt
                </button>
              )}
            </div>
          </div>

          {selected && !legacy && <UserDetail userId={selected} type={type} value={value} key={`${selected}-${type}-${value}-${kpi.data.closed}`} />}
        </>
      ) : null}

      <Formula state={formula} canEdit={isTP} onSaved={() => (formula.reload(), kpi.reload())} />
    </>
  );
}

/** Bảng điểm một nhóm (chuyên viên hoặc lãnh đạo). Màn hình hẹp chỉ giữ Họ tên, KPI, Điểm. */
function ScoreTable({ rows, selected, onSelect, me }) {
  return (
    <div className="table-wrap">
      <table className="kpi-table score-table">
        <thead>
          <tr>
            <th>Họ tên</th>
            <th className="num col-detail" title="Khối lượng hoàn thành ÷ khối lượng giao">
              A
            </th>
            <th className="num col-detail" title="Chất lượng">
              B
            </th>
            <th className="num col-detail" title="Tiến độ">
              C
            </th>
            <th className="num col-detail" title="Trách nhiệm">
              D
            </th>
            <th className="num">KPI</th>
            <th className="num">Điểm</th>
            <th className="num col-detail" title="Chỉ tiêu phụ để tham khảo">
              Đúng hạn
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={r.userId}
              className={selected === r.userId ? 'selected' : ''}
              onClick={() => onSelect(r.userId)}
              tabIndex={0}
              onKeyDown={(e) => e.key === 'Enter' && onSelect(r.userId)}
            >
              <td>
                <strong>{r.name}</strong>
                {r.userId === me && <span className="muted small"> (tôi)</span>}
                <div className="muted small">{r.counted ? `${r.counted} việc · KL ${num(r.klHT)}/${num(r.klGiao)}` : 'Chưa có việc được tính'}</div>
              </td>
              <td className="num col-detail">{num(r.A, 1)}</td>
              <td className="num col-detail">{num(r.B, 1)}</td>
              <td className="num col-detail">{num(r.C, 1)}</td>
              <td className="num col-detail">{num(r.D, 1)}</td>
              <td className="num">{num(r.kpi, 1)}</td>
              <td className="num">
                {r.counted ? (
                  <>
                    <span className="kpi-total">{num(r.officialPoints)}</span>
                    <small className="muted">/70</small>
                  </>
                ) : (
                  <span className="muted small">chưa có việc</span>
                )}
              </td>
              <td className="num muted col-detail">{percent(r.onTimeRate)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function UserDetail({ userId, type, value }) {
  const d = useApi(() => api.get(`/kpi/users/${userId}${qs({ period: type, value })}`), [userId, type, value]);
  const [showAll, setShowAll] = useState(false);
  if (d.loading && !d.data) return <Loading />;
  if (d.error) return <ErrorBox error={d.error} />;
  const { row, tasks } = d.data;
  const counted = tasks.filter((t) => t.counted);
  const list = showAll ? tasks : counted;
  return (
    <section className="card">
      <div className="row-between">
        <h2>{row.name}</h2>
        <a className="btn" href={`/api/kpi/users/${userId}/export${qs({ period: type, value })}`}>
          Tải Excel
        </a>
      </div>
      <div className="score-summary">
        {[
          ['A', 'Khối lượng', row.A],
          ['B', 'Chất lượng', row.B],
          ['C', 'Tiến độ', row.C],
          ['D', 'Trách nhiệm', row.D],
          ['KPI', 'Trung bình', row.kpi],
        ].map(([k, l, v]) => (
          <div key={k}>
            <span className="muted small">
              {k} · {l}
            </span>
            <strong>{num(v, 1)}</strong>
          </div>
        ))}
        <div>
          <span className="muted small">Điểm nhiệm vụ</span>
          <strong>
            {num(row.officialPoints)}
            <small className="muted">/70</small>
          </strong>
        </div>
      </div>
      <p className="muted small">
        Khối lượng hoàn thành {num(row.klHT)} / khối lượng giao {num(row.klGiao)}.
      </p>

      <div className="row-between">
        <h3>Từng nhiệm vụ</h3>
        <label className="check small">
          <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Hiện cả việc chưa đến hạn ({tasks.length - counted.length})
        </label>
      </div>
      {list.length ? (
        <div className="table-wrap">
          <table className="kpi-table">
            <thead>
              <tr>
                <th className="col-task">Nhiệm vụ</th>
                <th className="num">SL giao</th>
                <th className="num" title="Hệ số mức độ">HS</th>
                <th className="num">Tỷ trọng</th>
                <th className="num">KL giao</th>
                <th className="num">KL HT</th>
                <th className="num">B</th>
                <th className="num">C</th>
                <th className="num">D</th>
                <th>Kết quả</th>
              </tr>
            </thead>
            <tbody>
              {list.map((t) => (
                <tr key={t.taskId} className={t.counted ? '' : 'muted'}>
                  <td>
                    <Link to={`/viec/${t.taskId}`}>{t.title}</Link>
                    <div className="muted small">
                      Hạn {formatDate(t.deadline)}
                      {t.extended && ` (gia hạn từ ${formatDate(t.originalDeadline)})`}
                      {t.completedAt && ` · báo cáo ${formatDate(t.completedAt)}`}
                      {t.role === 'phoi_hop' && ` · ${TASK_ROLE_LABELS.phoi_hop}`}
                    </div>
                  </td>
                  <td className="num">{num(t.quantity)}</td>
                  <td className="num" title={LEVEL_LABELS[t.level]}>
                    {decimal(t.weight)} <span className="muted small">{t.level}</span>
                  </td>
                  <td className="num">{t.share}%</td>
                  <td className="num">{num(t.klGiao, 3)}</td>
                  <td className="num">{num(t.klHT, 3)}</td>
                  <td className="num" title={t.returns ? `Trả lại ${t.returns} lần` : ''}>
                    {t.b ?? '—'}
                  </td>
                  <td className="num" title={t.lateDays ? `Chậm ${t.lateDays} ngày` : ''}>
                    {t.c ?? '—'}
                  </td>
                  <td className="num" title={t.dDefault ? 'Chưa chấm, tạm tính 100' : ''}>
                    {t.d ?? '—'}
                    {t.dDefault && '*'}
                  </td>
                  <td>
                    <span className={`badge outcome-${t.outcome}`}>{t.outcomeLabel}</span>
                    {t.scoreNote && <div className="muted small">{t.scoreNote}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>Không có công việc nào có hạn trong kỳ này.</Empty>
      )}
      <p className="muted small">
        * D chưa chấm, tạm tính 100.
      </p>
    </section>
  );
}

function Formula({ state, canEdit, onSaved }) {
  const [weights, setWeights] = useState(null);
  const { busy, error, run } = useAction();
  useEffect(() => {
    if (state.data) setWeights(state.data.weights);
  }, [state.data]);
  if (!state.data) return null;

  return (
    <details className="card formula">
      <summary>
        <strong>Cách tính KPI</strong> <span className="muted small">(phiên bản {state.data.version})</span>
      </summary>
      <ol>
        {state.data.rules.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ol>
      {canEdit && weights && (
        <form
          className="subsection"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await api.put('/kpi/weights', Object.fromEntries(LEVELS.map((lv) => [lv, Number(weights[lv])])));
              onSaved();
            });
          }}
        >
          <h3>Hệ số quy đổi theo mức độ phức tạp</h3>
          <p className="muted small">
            Mặc định theo bộ tiêu chí: N1 = 0,8; N2 = 1,0; N3 = 1,2; N4 = 1,5; N5 = 1,8. Áp dụng cho các kỳ chưa chốt; kỳ đã chốt giữ nguyên hệ số lúc chốt.
          </p>
          <ErrorBox error={error} />
          <div className="grid-5">
            {LEVELS.map((k) => (
              <Field key={k} label={LEVEL_LABELS[k]}>
                <input type="number" step="0.05" min="0.1" max="10" value={weights[k] ?? ''} onChange={(e) => setWeights({ ...weights, [k]: e.target.value })} required />
              </Field>
            ))}
          </div>
          <button className="btn btn-primary" disabled={busy}>
            Lưu hệ số
          </button>
        </form>
      )}
    </details>
  );
}
