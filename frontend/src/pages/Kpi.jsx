import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { Empty, ErrorBox, Field, Loading, useAction, useApi } from '../components/ui.jsx';
import { decimal, DIFFICULTY_LABELS, formatDate, formatDateTime, percent, ROLE_LABELS } from '../labels.js';

function currentValue(type) {
  const vn = new Date(Date.now() + 7 * 3600000);
  const y = vn.getUTCFullYear();
  const m = vn.getUTCMonth() + 1;
  if (type === 'month') return `${y}-${String(m).padStart(2, '0')}`;
  if (type === 'quarter') return `${y}-Q${Math.ceil(m / 3)}`;
  return String(y);
}

// Dùng ô chọn thay cho <input type="month"> vì Safari trên máy tính không hỗ trợ kiểu đó.
function PeriodPicker({ type, value, onChange }) {
  const year = Number(value.slice(0, 4));
  const thisYear = Number(currentValue('year'));
  const years = [];
  for (let y = thisYear + 1; y >= Math.min(2025, year); y--) years.push(y);
  const rest = value.slice(4); // '-11', '-Q4' hoặc ''

  return (
    <div className="filters period-picker">
      <select value={type} onChange={(e) => onChange(e.target.value, currentValue(e.target.value))} aria-label="Loại kỳ">
        <option value="month">Theo tháng</option>
        <option value="quarter">Theo quý</option>
        <option value="year">Theo năm</option>
      </select>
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
  const head = ['Họ tên', 'Vai trò', 'Số việc', 'Tổng trọng số', 'Đúng hạn', 'Trễ hạn', 'Quá hạn', 'Chưa đến hạn', 'Tỷ lệ đúng hạn (%)', 'Số lần trả lại', 'Thời gian xử lý TB (ngày)'];
  const rows = kpi.rows.map((r) => [
    r.name,
    ROLE_LABELS[r.role] ?? r.role,
    r.total,
    r.totalWeight,
    r.onTime,
    r.late,
    r.overdue,
    r.pending,
    r.onTimeRate == null ? '' : (r.onTimeRate * 100).toFixed(1),
    r.returns,
    r.avgProcessingDays ?? '',
  ]);
  const esc = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const csv = '﻿' + [head, ...rows].map((r) => r.map(esc).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `KPI_${kpi.period.key}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

export default function Kpi() {
  const { user, isTP } = useAuth();
  const [params, setParams] = useSearchParams();
  const type = params.get('period') || 'month';
  const value = params.get('value') || currentValue(type);
  const [selected, setSelected] = useState(params.get('user') || null);

  const kpi = useApi(() => api.get(`/kpi${qs({ period: type, value })}`), [type, value]);
  const formula = useApi(() => api.get('/kpi/formula'), []);
  const { busy, error, run } = useAction();

  // Chuyên viên chỉ có một dòng: mở sẵn chi tiết của chính mình.
  const rows = kpi.data?.rows ?? [];
  useEffect(() => {
    if (!selected && rows.length === 1) setSelected(rows[0].userId);
  }, [rows, selected]);

  const change = (t, v) => setParams({ period: t, value: v }, { replace: true });
  const periodEnded = kpi.data && new Date(kpi.data.period.end) <= new Date();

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
    <div>
      <div className="page-head">
        <h1>Đánh giá kết quả thực hiện nhiệm vụ (KPI)</h1>
        <PeriodPicker type={type} value={value} onChange={change} />
      </div>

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
                <span className="badge status-giao">Số liệu tính trực tiếp, chưa chốt</span>
              )}
            </div>
            <p className="muted small">
              Trọng số: Dễ {kpi.data.weights.de} · Trung bình {kpi.data.weights.trung_binh} · Khó {kpi.data.weights.kho}. Bấm vào một dòng để xem từng công việc tạo nên số liệu.
            </p>
            {rows.length ? (
              <div className="table-wrap">
                <table className="kpi-table">
                  <thead>
                    <tr>
                      <th>Họ tên</th>
                      <th title="Số công việc / tổng trọng số">Khối lượng</th>
                      <th>Đúng hạn</th>
                      <th>Trễ hạn</th>
                      <th>Quá hạn</th>
                      <th>Chưa đến hạn</th>
                      <th>Tỷ lệ hoàn thành đúng hạn</th>
                      <th>Lần trả lại</th>
                      <th title="Từ lúc giao việc đến lúc báo cáo kết quả được phê duyệt">Thời gian xử lý TB (ngày)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.userId} className={selected === r.userId ? 'selected' : ''} onClick={() => setSelected(r.userId)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setSelected(r.userId)}>
                        <td>
                          <strong>{r.name}</strong>
                          {r.userId === user.id && <span className="muted small"> (tôi)</span>}
                        </td>
                        <td>
                          {r.total} <span className="muted small">/ {decimal(r.totalWeight)}</span>
                        </td>
                        <td>{r.onTime}</td>
                        <td className={r.late ? 'warn' : ''}>{r.late}</td>
                        <td className={r.overdue ? 'danger' : ''}>{r.overdue}</td>
                        <td className="muted">{r.pending}</td>
                        <td>
                          <strong>{percent(r.onTimeRate)}</strong>
                          {r.onTimeRate != null && (
                            <span className="meter" aria-hidden="true">
                              <span style={{ width: `${r.onTimeRate * 100}%` }} />
                            </span>
                          )}
                        </td>
                        <td>{r.returns}</td>
                        <td>{decimal(r.avgProcessingDays)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty>Không có dữ liệu.</Empty>
            )}
            <div className="row">
              {rows.length > 0 && (
                <button className="btn" onClick={() => downloadCsv(kpi.data)}>
                  Tải CSV (mở bằng Excel)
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

          {selected && <UserDetail userId={selected} type={type} value={value} key={`${selected}-${type}-${value}-${kpi.data.closed}`} />}
        </>
      ) : null}

      <Formula state={formula} canEdit={isTP} onSaved={() => (formula.reload(), kpi.reload())} />
    </div>
  );
}

function UserDetail({ userId, type, value }) {
  const d = useApi(() => api.get(`/kpi/users/${userId}${qs({ period: type, value })}`), [userId, type, value]);
  if (d.loading && !d.data) return <Loading />;
  if (d.error) return <ErrorBox error={d.error} />;
  const { row, tasks } = d.data;
  return (
    <section className="card">
      <h2>Chi tiết: {row.name}</h2>
      <p className="muted small">
        Tỷ lệ đúng hạn = {decimal(row.onTimeWeight)} (trọng số việc đúng hạn) ÷ {decimal(row.evaluatedWeight)} (trọng số việc đã đến hạn hoặc đã xong) = <strong>{percent(row.onTimeRate)}</strong>
      </p>
      {tasks.length ? (
        <div className="table-wrap">
          <table className="kpi-table">
            <thead>
              <tr>
                <th>Tên công việc</th>
                <th>Độ khó (trọng số)</th>
                <th>Hạn xử lý</th>
                <th>Ngày báo cáo (bản được duyệt)</th>
                <th>Kết quả</th>
                <th>Lần trả lại</th>
                <th>Thời gian xử lý (ngày)</th>
              </tr>
            </thead>
            <tbody>
              {tasks.map((t) => (
                <tr key={t.taskId}>
                  <td>
                    <Link to={`/viec/${t.taskId}`}>{t.title}</Link>
                  </td>
                  <td>
                    {DIFFICULTY_LABELS[t.difficulty]} ({decimal(t.weight)})
                  </td>
                  <td>
                    {formatDate(t.deadline)}
                    {t.extended && <span className="muted small block">đã gia hạn từ {formatDate(t.originalDeadline)}</span>}
                  </td>
                  <td>{formatDateTime(t.completedAt)}</td>
                  <td>
                    <span className={`badge outcome-${t.outcome}`}>{t.outcomeLabel}</span>
                  </td>
                  <td>{t.returns}</td>
                  <td>{decimal(t.processingDays)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>Không có công việc nào có hạn trong kỳ này.</Empty>
      )}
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
              await api.put('/kpi/weights', {
                de: Number(weights.de),
                trung_binh: Number(weights.trung_binh),
                kho: Number(weights.kho),
              });
              onSaved();
            });
          }}
        >
          <h3>Trọng số theo độ khó</h3>
          <p className="muted small">Áp dụng cho các kỳ chưa chốt. Kỳ đã chốt giữ nguyên trọng số lúc chốt.</p>
          <ErrorBox error={error} />
          <div className="grid-3">
            {['de', 'trung_binh', 'kho'].map((k) => (
              <Field key={k} label={DIFFICULTY_LABELS[k]}>
                <input type="number" step="0.5" min="0.5" max="10" value={weights[k]} onChange={(e) => setWeights({ ...weights, [k]: e.target.value })} required />
              </Field>
            ))}
          </div>
          <button className="btn btn-primary" disabled={busy}>
            Lưu trọng số
          </button>
        </form>
      )}
    </details>
  );
}
