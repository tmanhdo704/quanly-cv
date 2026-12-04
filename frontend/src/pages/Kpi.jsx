import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { Empty, ErrorBox, Field, Loading, useAction, useApi } from '../components/ui.jsx';
import {
  formatDate,
  formatDateTime,
  GROUP_LABELS,
  LEVEL_LABELS,
  LEVEL_MAX_POINTS,
  LEVELS,
  num,
  RATING_LABELS,
  RATING_SHORT,
  TASK_ROLE_LABELS,
} from '../labels.js';
import OrgAssessment from './OrgAssessment.jsx';
import VienChuc from './VienChuc.jsx';
import { StatsSwitch } from './Stats.jsx';
import ExportPreview from '../components/ExportPreview.jsx';

export function currentValue(type) {
  const vn = new Date(Date.now() + 7 * 3600000);
  const y = vn.getUTCFullYear();
  const m = vn.getUTCMonth() + 1;
  if (type === 'month') return `${y}-${String(m).padStart(2, '0')}`;
  if (type === 'quarter') return `${y}-Q${Math.ceil(m / 3)}`;
  return String(y);
}

// Dùng ô chọn thay cho <input type="month"> vì Safari trên máy tính không hỗ trợ kiểu đó.
export function PeriodPicker({ type, value, onChange, types = ['quarter', 'month'] }) {
  const year = Number(value.slice(0, 4));
  const thisYear = Number(currentValue('year'));
  const years = [];
  for (let y = thisYear + 1; y >= Math.min(2025, year); y--) years.push(y);
  const rest = value.slice(4);
  return (
    <div className="filters period-picker">
      {types.length > 1 && (
        <select value={type} onChange={(e) => onChange(e.target.value, currentValue(e.target.value))} aria-label="Loại kỳ">
          {types.includes('quarter') && <option value="quarter">Theo quý (kỳ đánh giá)</option>}
          {types.includes('month') && <option value="month">Theo tháng (tham khảo)</option>}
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

export function RatingBadge({ rating, short = false }) {
  if (!rating) return <span className="muted small">—</span>;
  return <span className={`badge rating-${rating}`}>{short ? RATING_SHORT[rating] : RATING_LABELS[rating]}</span>;
}

const TABS = [
  ['quy', 'Theo quý'],
  ['nam', 'Xếp loại năm'],
  ['tap-the', 'Tập thể phòng'],
];

export default function Kpi() {
  const { user } = useAuth();
  // Đơn vị sự nghiệp: đánh giá viên chức theo phiếu năm (Quy chế của đơn vị).
  if (user?.unit?.kind === 'vien_chuc') return <VienChuc />;
  return <CongChuc />;
}

function CongChuc() {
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
            Theo Nghị định 335/2025/NĐ-CP và hướng dẫn của UBND xã Lộc Quang: tiêu chí chung 30 điểm + kết quả thực hiện nhiệm vụ 70 điểm. Kỳ đánh giá là quý; điểm năm là
            trung bình các quý.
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
      {tab === 'nam' ? <YearView /> : tab === 'tap-the' && leader ? <OrgAssessment /> : <Scores />}
    </div>
  );
}

// ───────────────────────── Theo quý ─────────────────────────

function Scores() {
  const { user, can } = useAuth();
  const isTP = can('chot_kpi');
  const [params, setParams] = useSearchParams();
  const type = params.get('period') === 'month' ? 'month' : 'quarter';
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
  const legacy = kpi.data && (kpi.data.formulaVersion ?? 5) < 5;

  const close = () =>
    window.confirm(`Chốt số liệu ${kpi.data.period.label}? Sau khi chốt, điểm và phiếu đánh giá kỳ này được lưu cố định.`) &&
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
              {kpi.data.closed && (
                <span className="badge status-hoan_thanh">
                  Đã chốt {formatDateTime(kpi.data.closedAt)}
                  {kpi.data.closedBy ? ` · ${kpi.data.closedBy}` : ''}
                </span>
              )}
            </div>
            {type === 'month' && <p className="muted small">Theo tháng chỉ để theo dõi; tiêu chí chung lấy theo phiếu đánh giá của quý chứa tháng này.</p>}
            {legacy ? (
              <div className="alert alert-info">Kỳ này được chốt theo cách tính cũ. Mở lại kỳ rồi chốt lại để có bảng điểm theo quy định mới.</div>
            ) : rows.length ? (
              ['lanh_dao', 'cong_chuc', 'hop_dong'].map((g) => {
                const list = rows.filter((r) => r.group === g);
                if (!list.length) return null;
                return (
                  <div key={g}>
                    {rows.some((r) => r.group !== g) && <h3 className="subhead">{GROUP_LABELS[g]}</h3>}
                    <ScoreTable rows={list} selected={selected} onSelect={setSelected} me={user.id} type={type} value={value} />
                  </div>
                );
              })
            ) : (
              <Empty>Không có dữ liệu.</Empty>
            )}
            <div className="row">
              {can('xem_kpi_phong') && rows.length > 0 && (
                <ExportPreview className="btn" href={`/api/kpi/export${qs({ period: type, value })}`}>
                  Xem, xuất bảng tổng hợp
                </ExportPreview>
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

          {selected && !legacy && (
            <UserDetail userId={selected} type={type} value={value} key={`${selected}-${type}-${value}-${kpi.data.closed}`} onChanged={kpi.reload} formula={formula.data} />
          )}
        </>
      ) : null}

      <Formula state={formula} canEdit={isTP} onSaved={() => (formula.reload(), kpi.reload())} />
    </>
  );
}

/** Bảng điểm một nhóm. Màn hình hẹp chỉ giữ Họ tên, Tổng, Mức. */
function ScoreTable({ rows, selected, onSelect, me, type, value }) {
  return (
    <div className="table-wrap">
      <table className="kpi-table score-table">
        <thead>
          <tr>
            <th>Họ tên</th>
            <th className="num col-detail" title="Tiêu chí chung, tối đa 30 điểm">
              Chung
            </th>
            <th className="num col-detail" title="a – số lượng">
              a
            </th>
            <th className="num col-detail" title="b – chất lượng">
              b
            </th>
            <th className="num col-detail" title="c – tiến độ">
              c
            </th>
            <th className="num col-detail" title="Kết quả thực hiện nhiệm vụ, tối đa 70 điểm">
              Kết quả
            </th>
            <th className="num col-detail" title="Tổng số lần bị trả (trong phần mềm và trên DNIS); chỉ sai sót lớn mới trừ điểm">
              Bị trả
            </th>
            <th className="num">Tổng</th>
            <th>Mức tương ứng</th>
            <th>Phiếu</th>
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
                <div className="muted small">
                  {r.position ? `${r.position} · ` : ''}
                  {r.skipped ? 'Không đánh giá kỳ này' : r.counted ? `${r.counted} việc · KL ${num(r.klHT)}/${num(r.klGiao)}` : 'Chưa có việc được tính'}
                </div>
              </td>
              <td className="num col-detail">
                {r.skipped ? '—' : num(r.generalPoints)}
                {r.generalDefault && !r.skipped && (
                  <span className="muted" title="Chưa có mức trừ, chưa xác nhận: tạm tính 30">
                    *
                  </span>
                )}
              </td>
              <td className="num col-detail">{num(r.a, 1)}</td>
              <td className="num col-detail">{num(r.b, 1)}</td>
              <td className="num col-detail">{num(r.c, 1)}</td>
              <td className="num col-detail">{num(r.taskPoints)}</td>
              <td className="num col-detail">
                {r.returns || 0}
                {r.majorReturns > 0 && <div className="muted small">{r.majorReturns} lớn</div>}
              </td>
              <td className="num">{r.totalPoints == null ? <span className="muted small">—</span> : <span className="kpi-total">{num(r.totalPoints)}</span>}</td>
              <td>
                <RatingBadge rating={r.rating} short />
              </td>
              <td onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                <ExportPreview className="btn btn-small" href={`/api/kpi/users/${r.userId}/export${qs({ period: type, value })}`} title="Phụ biểu 01A, 01B, (01C) và Mẫu 01">
                  Xem phiếu
                </ExportPreview>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small">a, b, c tính theo %; Bị trả là tổng số lần bị trả, chỉ sai sót lớn mới trừ điểm; * tiêu chí chung chưa chấm, tạm tính 30 điểm. Bấm Xem phiếu để xem, tải phiếu đánh giá của từng người; bấm vào tên để xem chi tiết điểm.</p>
    </div>
  );
}

function UserDetail({ userId, type, value, onChanged, formula }) {
  const d = useApi(() => api.get(`/kpi/users/${userId}${qs({ period: type, value })}`), [userId, type, value]);
  const [showAll, setShowAll] = useState(false);
  if (d.loading && !d.data) return <Loading />;
  if (d.error) return <ErrorBox error={d.error} />;
  const { row, tasks } = d.data;
  const counted = tasks.filter((t) => t.counted);
  const list = showAll ? tasks : counted;
  const reload = () => {
    d.reload();
    onChanged();
  };
  const leader = row.group === 'lanh_dao';
  const tiles = [
    ['Tiêu chí chung', row.skipped ? null : row.generalPoints, '/30'],
    ...(row.group === 'hop_dong'
      ? [
          ['Chất lượng', row.contract?.quality, '%'],
          ['Tuân thủ', row.contract?.compliance, '%'],
          ['Hiệu quả', row.contract?.efficiency, '%'],
        ]
      : [
          ['a · Số lượng', row.a, '%'],
          ['b · Chất lượng', row.b, '%'],
          ['c · Tiến độ', row.c, '%'],
        ]),
    ...(leader
      ? [
          ['d · Kết quả lĩnh vực', row.d, '%'],
          ['đ · Tổ chức triển khai', row.dd, '%'],
          ['e · Đoàn kết', row.e, '%'],
        ]
      : []),
    ['Kết quả nhiệm vụ', row.taskPoints, '/70'],
    ['Tổng điểm', row.totalPoints, '/100'],
  ];
  return (
    <section className="card">
      <div className="row-between">
        <div>
          <h2>{row.name}</h2>
          <span className="muted small">
            {GROUP_LABELS[row.group]}
            {row.position ? ` · ${row.position}` : ''}
          </span>
        </div>
        <ExportPreview className="btn" href={`/api/kpi/users/${userId}/export${qs({ period: type, value })}`} title="Phụ biểu 01A, 01B, (01C) và Mẫu 01">
          Xem, xuất phiếu đánh giá
        </ExportPreview>
      </div>
      {row.skipped && <div className="alert alert-info">Không theo dõi, đánh giá kỳ này: {row.skipReason}</div>}
      <div className="score-summary">
        {tiles.map(([k, v, unit]) => (
          <div key={k}>
            <span className="muted small">{k}</span>
            <strong>
              {num(v, unit === '%' ? 1 : 2)}
              {v != null && <small className="muted">{unit}</small>}
            </strong>
          </div>
        ))}
        <div>
          <span className="muted small">Mức tương ứng</span>
          <RatingBadge rating={row.rating} />
        </div>
      </div>
      <p className="muted small">
        {leader
          ? `Tỷ lệ kết quả = (a + b + c + d + đ + e)/6 = ${num(row.taskRate)}%. a, b, c tính gộp khối lượng của bản thân và ${row.managed?.length ?? 0} người thuộc phạm vi phụ trách.`
          : row.group === 'hop_dong'
            ? `Tỷ lệ kết quả = (chất lượng + tuân thủ + hiệu quả)/3 = ${num(row.taskRate)}%.${row.contract?.manual ? '' : ' Lãnh đạo chưa chấm: đang gợi ý theo b, c, a.'}`
            : `Khối lượng quy đổi: giao ${num(row.klGiao)}, hoàn thành ${num(row.klHT)} (trong đó nhận thêm ${num(row.klExtra)}), đạt chất lượng ${num(row.klCL)}, đúng hạn ${num(row.klTD)}. Tỷ lệ kết quả = (a + b + c)/3 = ${num(row.taskRate)}%.`}
      </p>

      {d.data.quarterKey && <Assessment data={d.data} onSaved={reload} formula={formula} />}

      {leader && row.managed?.length > 0 && (
        <>
          <h3>Khối lượng chỉ đạo, kiểm tra (Phụ biểu 01C)</h3>
          <div className="table-wrap">
            <table className="kpi-table">
              <thead>
                <tr>
                  <th>Công chức</th>
                  <th className="num">KL giao</th>
                  <th className="num">KL hoàn thành</th>
                  <th className="num">Đúng hạn</th>
                  <th className="num">Đạt chất lượng</th>
                  <th className="num">Điểm</th>
                </tr>
              </thead>
              <tbody>
                {row.managed.map((m) => (
                  <tr key={m.userId}>
                    <td>{m.name}</td>
                    <td className="num">{num(m.klGiao)}</td>
                    <td className="num">{num(m.klHT)}</td>
                    <td className="num">{num(m.klTD)}</td>
                    <td className="num">{num(m.klCL)}</td>
                    <td className={`num ${m.totalPoints != null && m.totalPoints < 50 ? 'danger' : ''}`}>{num(m.totalPoints)}</td>
                  </tr>
                ))}
                <tr>
                  <td>Nhiệm vụ trực tiếp</td>
                  <td className="num">{num(row.ownKl?.klGiao)}</td>
                  <td className="num">{num(row.ownKl?.klHT)}</td>
                  <td className="num">{num(row.ownKl?.klTD)}</td>
                  <td className="num">{num(row.ownKl?.klCL)}</td>
                  <td />
                </tr>
              </tbody>
            </table>
          </div>
          {row.belowStandard?.length > 0 && <p className="muted small">Dưới 50 điểm: {row.belowStandard.join(', ')} → d = 50%.</p>}
        </>
      )}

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
                <th className="num" title="Nhóm và điểm chấm">
                  Điểm
                </th>
                <th className="num" title="Hệ số quy đổi = điểm ÷ 5">
                  HS
                </th>
                <th className="num">SL</th>
                <th className="num" title="Tỷ lệ tham gia">
                  Tỷ lệ
                </th>
                <th className="num">KL giao</th>
                <th className="num">KL HT</th>
                <th className="num" title="Khối lượng đạt chất lượng">
                  Đạt CL
                </th>
                <th className="num" title="Khối lượng đúng hạn">
                  Đúng hạn
                </th>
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
                      {t.deadlineTentative && ' (hạn tạm, không tính chậm)'}
                      {t.extended && ` (gia hạn từ ${formatDate(t.originalDeadline)})`}
                      {t.completedAt && ` · báo cáo ${formatDate(t.completedAt)}`}
                      {t.role === 'phoi_hop' && ` · ${TASK_ROLE_LABELS.phoi_hop}`}
                      {t.unplanned && ' · đột xuất/nhận thêm'}
                    </div>
                  </td>
                  <td className="num" title={LEVEL_LABELS[t.level]}>
                    {num(t.points)} <span className="muted small">{t.level}</span>
                  </td>
                  <td className="num">{num(t.coef)}</td>
                  <td className="num">{num(t.quantity)}</td>
                  <td className="num">{t.share}%</td>
                  <td className="num">{t.unplanned ? <span className="muted">0</span> : num(t.klGiao)}</td>
                  <td className="num">{num(t.klHT)}</td>
                  <td className="num" title={t.majorReturns ? `Trả lại do sai sót lớn ${t.majorReturns} lần` : ''}>
                    {num(t.klCL)}
                  </td>
                  <td className="num" title={t.late ? `Chậm ${t.lateDays} ngày` : ''}>
                    {num(t.klTD)}
                  </td>
                  <td>
                    <span className={`badge outcome-${t.outcome}`}>{t.outcomeLabel}</span>
                    {t.returns > 0 && (
                      <div className="muted small">
                        Bị trả {t.returns} lần{t.continuous ? ' (cập nhật liên tục, không trừ)' : t.majorReturns > 0 ? ` (sai sót lớn ${t.majorReturns})` : ''}
                      </div>
                    )}
                    {t.objectiveDelay && <div className="muted small">Chậm do khách quan: {t.objectiveDelay}</div>}
                  </td>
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

// ───────────────────────── Phiếu đánh giá quý (Mẫu 01) ─────────────────────────

function Assessment({ data, onSaved, formula }) {
  const { row, assessment, quarterKey, quarterClosed, canSelfAssess, canReview } = data;
  const criteria = formula?.criteria ?? [];
  const rules = formula?.deductionRules ?? [];
  const base = `/kpi/assessments/${row.userId}/${quarterKey}`;
  const { busy, error, run } = useAction();
  const selfScores = assessment?.self?.scores ?? {};
  const [self, setSelf] = useState({
    scores: Object.fromEntries(criteria.flatMap((g) => g.children).map((c) => [c.code, selfScores[c.code] ?? ''])),
    strengths: assessment?.self?.strengths ?? '',
    weaknesses: assessment?.self?.weaknesses ?? '',
  });
  const deductions = assessment?.deductions ?? [];
  const qLabel = `Quý ${quarterKey.slice(6)}/${quarterKey.slice(0, 4)}`;

  const saveSelf = () =>
    run(async () => {
      const scores = Object.fromEntries(Object.entries(self.scores).map(([k, v]) => [k, v === '' ? null : Number(v)]));
      await api.put(`${base}/self`, { scores, strengths: self.strengths, weaknesses: self.weaknesses });
      onSaved();
    });
  const removeDeduction = (id) =>
    window.confirm('Xoá mức trừ này?') &&
    run(async () => {
      await api.del(`${base}/deductions/${id}`);
      onSaved();
    });
  const ruleLabel = (key) => rules.find((r) => r.key === key)?.label ?? key;
  const dedFor = (code) => deductions.filter((x) => x.criterion === code || (x.rule === 'ky_luat_canh_cao' && code.startsWith('1.')));

  return (
    <div className="subsection">
      <div className="row-between">
        <h3>Tiêu chí chung (tối đa 30 điểm) · {qLabel}</h3>
        {assessment?.confirmedAt ? (
          <span className="badge status-hoan_thanh">
            Đã xác nhận · {assessment.confirmedBy?.name} {formatDate(assessment.confirmedAt)}
          </span>
        ) : (
          <span className="badge status-giao">Chưa xác nhận</span>
        )}
      </div>
      <p className="muted small">
        Mỗi tiêu chí chấm từ điểm tối đa, chỉ trừ khi có minh chứng (văn bản nhắc nhở, biên bản, kết luận, phản ánh đã xác minh). {quarterClosed && 'Kỳ đã chốt: không sửa được.'}
      </p>
      <ErrorBox error={error} />
      <div className="table-wrap">
        <table className="kpi-table criteria-table">
          <thead>
            <tr>
              <th>Tiêu chí</th>
              <th className="num">Tối đa</th>
              <th className="num">Tự chấm</th>
              <th className="num">Điểm đánh giá</th>
              <th>Căn cứ trừ điểm</th>
            </tr>
          </thead>
          <tbody>
            {criteria.map((g) => (
              <CriteriaGroup
                key={g.code}
                g={g}
                row={row}
                self={self}
                setSelf={setSelf}
                canSelf={canSelfAssess}
                dedFor={dedFor}
                ruleLabel={ruleLabel}
                canReview={canReview}
                onRemove={removeDeduction}
              />
            ))}
            <tr className="total-row">
              <td>Tổng cộng</td>
              <td className="num">30</td>
              <td className="num">{num(row.selfGeneral)}</td>
              <td className="num">
                <strong>{row.skipped ? '—' : num(row.generalPoints)}</strong>
              </td>
              <td />
            </tr>
          </tbody>
        </table>
      </div>

      {canSelfAssess ? (
        <div className="grid-2">
          <Field label="Ưu điểm (tự nhận xét)">
            <textarea rows={3} value={self.strengths} onChange={(e) => setSelf({ ...self, strengths: e.target.value })} maxLength={5000} />
          </Field>
          <Field label="Hạn chế, khuyết điểm">
            <textarea rows={3} value={self.weaknesses} onChange={(e) => setSelf({ ...self, weaknesses: e.target.value })} maxLength={5000} />
          </Field>
          <div className="span-2">
            <button className="btn btn-primary" disabled={busy} onClick={saveSelf}>
              Lưu phần tự đánh giá
            </button>
          </div>
        </div>
      ) : (
        (assessment?.self?.strengths || assessment?.self?.weaknesses) && (
          <dl className="meta">
            <div>
              <dt>Ưu điểm</dt>
              <dd>{assessment.self.strengths || '—'}</dd>
            </div>
            <div>
              <dt>Hạn chế, khuyết điểm</dt>
              <dd>{assessment.self.weaknesses || '—'}</dd>
            </div>
          </dl>
        )
      )}

      {canReview ? (
        <ReviewForm row={row} assessment={assessment} base={base} rules={rules} criteria={criteria} onSaved={onSaved} />
      ) : (
        assessment?.comment && (
          <p>
            <span className="muted small">Nhận xét của cấp có thẩm quyền:</span> {assessment.comment}
          </p>
        )
      )}
    </div>
  );
}

function CriteriaGroup({ g, row, self, setSelf, canSelf, dedFor, ruleLabel, canReview, onRemove }) {
  const official = (code, max) => (row.skipped ? null : (row.generalScores?.[code] ?? max));
  const groupScore = g.children.reduce((s, c) => s + (official(c.code, c.max) ?? 0), 0);
  return (
    <>
      <tr className="group-row">
        <td>
          {g.code}. {g.title}
        </td>
        <td className="num">{g.max}</td>
        <td />
        <td className="num">{row.skipped ? '—' : num(groupScore)}</td>
        <td />
      </tr>
      {g.children.map((c) => (
        <tr key={c.code}>
          <td>
            {c.code}. {c.title}
            {c.hint && <div className="muted small">{c.hint}</div>}
          </td>
          <td className="num">{num(c.max)}</td>
          <td className="num">
            {canSelf ? (
              <input
                className="input-score"
                type="number"
                min="0"
                max={c.max}
                step="0.25"
                value={self.scores[c.code] ?? ''}
                onChange={(e) => setSelf({ ...self, scores: { ...self.scores, [c.code]: e.target.value } })}
                aria-label={`Tự chấm tiêu chí ${c.code}`}
              />
            ) : (
              num(self.scores[c.code] === '' || self.scores[c.code] == null ? null : self.scores[c.code])
            )}
          </td>
          <td className="num">
            <strong>{num(official(c.code, c.max))}</strong>
          </td>
          <td>
            {dedFor(c.code).map((x) => (
              <div key={x._id} className="small">
                − {ruleLabel(x.rule)}
                {x.times > 1 ? ` (${x.times} lần)` : ''}: <em>{x.evidence}</em>
                {canReview && (
                  <button type="button" className="link danger small" onClick={() => onRemove(x._id)}>
                    {' '}
                    Xoá
                  </button>
                )}
              </div>
            ))}
          </td>
        </tr>
      ))}
    </>
  );
}

/** Phần của lãnh đạo: thêm mức trừ, nhận xét, xác nhận; đ/e (lãnh đạo); chấm hợp đồng; kỳ không đánh giá. */
function ReviewForm({ row, assessment, base, rules, criteria, onSaved }) {
  const { busy, error, run } = useAction();
  const [ded, setDed] = useState({ rule: '', criterion: '', times: 1, evidence: '' });
  const rule = rules.find((r) => r.key === ded.rule);
  const leafTitle = Object.fromEntries(criteria.flatMap((g) => g.children).map((c) => [c.code, c.title]));
  const [review, setReview] = useState({
    comment: assessment?.comment ?? '',
    dd: assessment?.leadership?.dd ?? 100,
    e: assessment?.leadership?.e ?? 100,
    leadershipNote: assessment?.leadership?.note ?? '',
    quality: assessment?.contract?.quality ?? '',
    compliance: assessment?.contract?.compliance ?? '',
    efficiency: assessment?.contract?.efficiency ?? '',
    skip: Boolean(assessment?.skip),
    skipReason: assessment?.skip?.reason ?? '',
  });
  const set = (k) => (e) => setReview({ ...review, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  const addDeduction = (e) => {
    e.preventDefault();
    run(async () => {
      await api.post(`${base}/deductions`, { rule: ded.rule, criterion: ded.criterion || rule.criteria[0], times: Number(ded.times) || 1, evidence: ded.evidence });
      setDed({ rule: '', criterion: '', times: 1, evidence: '' });
      onSaved();
    });
  };
  const save = (confirm) =>
    run(async () => {
      const body = { comment: review.comment };
      if (confirm !== undefined) body.confirm = confirm;
      if (row.group === 'lanh_dao') body.leadership = { dd: Number(review.dd), e: Number(review.e), note: review.leadershipNote };
      if (row.group === 'hop_dong') {
        const v = (x) => (x === '' ? null : Number(x));
        body.contract = { quality: v(review.quality), compliance: v(review.compliance), efficiency: v(review.efficiency) };
      }
      body.skip = review.skip ? { reason: review.skipReason } : null;
      await api.put(`${base}/review`, body);
      onSaved();
    });

  return (
    <div className="review-box">
      <ErrorBox error={error} />
      <form className="fieldset" onSubmit={addDeduction}>
        <legend>Thêm mức trừ điểm (có minh chứng)</legend>
        <div className="grid-2">
          <Field label="Hành vi">
            <select value={ded.rule} onChange={(e) => setDed({ ...ded, rule: e.target.value, criterion: '' })} required>
              <option value="">— Chọn theo bảng mức trừ —</option>
              {rules.map((r) => (
                <option key={r.key} value={r.key}>
                  {r.label}
                  {r.perTime ? ` (−${num(r.perTime)} điểm/lần)` : ''}
                </option>
              ))}
            </select>
          </Field>
          {rule && rule.criteria.length > 1 && !rule.zeroGroup ? (
            <Field label="Trừ ở tiêu chí">
              <select value={ded.criterion || rule.criteria[0]} onChange={(e) => setDed({ ...ded, criterion: e.target.value })}>
                {rule.criteria.map((c) => (
                  <option key={c} value={c}>
                    {c}. {leafTitle[c]}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            rule && <p className="muted small">Trừ ở tiêu chí {rule.zeroGroup ? '1.1 và 1.2 (cả nhóm 1)' : rule.criteria[0]}.</p>
          )}
          {rule?.perTime && (
            <Field label="Số lần">
              <input className="input-narrow" type="number" min="1" max="50" value={ded.times} onChange={(e) => setDed({ ...ded, times: e.target.value })} />
            </Field>
          )}
          <Field label="Minh chứng *" hint="Số, ngày văn bản nhắc nhở, biên bản, kết luận…">
            <input value={ded.evidence} onChange={(e) => setDed({ ...ded, evidence: e.target.value })} required minLength={3} maxLength={2000} />
          </Field>
        </div>
        <button className="btn" disabled={busy || !ded.rule}>
          Thêm mức trừ
        </button>
      </form>

      {row.group === 'lanh_dao' && (
        <fieldset className="fieldset">
          <legend>Tiêu chí của lãnh đạo, quản lý</legend>
          <p className="muted small">
            d (kết quả lĩnh vực phụ trách) tự tính: {row.d}%. đ và e ghi theo đánh giá của cấp có thẩm quyền: 100%, hoặc 50% khi có chậm trễ kéo dài bị nhắc nhở bằng văn bản / mất
            đoàn kết đã được xác minh.
          </p>
          <div className="grid-2">
            <Field label="đ – Khả năng tổ chức triển khai thực hiện nhiệm vụ">
              <select value={review.dd} onChange={set('dd')}>
                <option value={100}>100%</option>
                <option value={50}>50%</option>
              </select>
            </Field>
            <Field label="e – Năng lực tập hợp, đoàn kết công chức">
              <select value={review.e} onChange={set('e')}>
                <option value={100}>100%</option>
                <option value={50}>50%</option>
              </select>
            </Field>
          </div>
          <Field label="Căn cứ (nếu 50%)">
            <input value={review.leadershipNote} onChange={set('leadershipNote')} maxLength={2000} />
          </Field>
        </fieldset>
      )}

      {row.group === 'hop_dong' && (
        <fieldset className="fieldset">
          <legend>Kết quả công việc (hợp đồng, người lao động)</legend>
          <p className="muted small">Để trống thì gợi ý theo dữ liệu công việc: chất lượng {num(row.contract?.suggested?.quality, 1)}%, tuân thủ {num(row.contract?.suggested?.compliance, 1)}%, hiệu quả {num(row.contract?.suggested?.efficiency, 1)}%.</p>
          <div className="grid-3">
            <Field label="Chất lượng (%)">
              <input type="number" min="0" max="100" value={review.quality} onChange={set('quality')} />
            </Field>
            <Field label="Tuân thủ quy định, quy trình (%)">
              <input type="number" min="0" max="100" value={review.compliance} onChange={set('compliance')} />
            </Field>
            <Field label="Hiệu quả (%)">
              <input type="number" min="0" max="100" value={review.efficiency} onChange={set('efficiency')} />
            </Field>
          </div>
        </fieldset>
      )}

      <Field label="Ý kiến nhận xét của cấp có thẩm quyền theo dõi, đánh giá">
        <textarea rows={3} value={review.comment} onChange={set('comment')} maxLength={5000} />
      </Field>
      <label className="check">
        <input type="checkbox" checked={review.skip} onChange={set('skip')} /> Không theo dõi, đánh giá kỳ này (đào tạo tập trung, nghỉ ốm, thai sản… từ 2/3 thời gian của kỳ)
      </label>
      {review.skip && (
        <Field label="Lý do *">
          <input value={review.skipReason} onChange={set('skipReason')} required minLength={5} maxLength={1000} />
        </Field>
      )}
      <div className="row">
        <button className="btn btn-primary" disabled={busy || (review.skip && review.skipReason.trim().length < 5)} onClick={() => save(true)}>
          Lưu và xác nhận
        </button>
        <button className="btn" disabled={busy} onClick={() => save(undefined)}>
          Lưu
        </button>
        {assessment?.confirmedAt && (
          <button className="btn btn-danger-outline" disabled={busy} onClick={() => save(false)}>
            Bỏ xác nhận
          </button>
        )}
      </div>
    </div>
  );
}

// ───────────────────────── Cách tính, điểm gợi ý theo nhóm ─────────────────────────

function Formula({ state, canEdit, onSaved }) {
  const [form, setForm] = useState(null);
  const { busy, error, run } = useAction();
  useEffect(() => {
    if (state.data) setForm({ groupPoints: state.data.groupPoints, excellentPercent: state.data.excellentPercent });
  }, [state.data]);
  if (!state.data) return null;

  return (
    <details className="card formula">
      <summary>
        <strong>Cách tính điểm</strong> <span className="muted small">(phiên bản {state.data.version})</span>
      </summary>
      <ol>
        {state.data.rules.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ol>
      {canEdit && form && (
        <form
          className="subsection"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await api.put('/kpi/settings', {
                groupPoints: Object.fromEntries(LEVELS.map((lv) => [lv, Number(form.groupPoints[lv])])),
                excellentPercent: Number(form.excellentPercent),
              });
              onSaved();
            });
          }}
        >
          <h3>Điểm gợi ý cho việc ngoài danh mục</h3>
          <p className="muted small">Khi giao việc không có trong danh mục Phụ lục III, điểm chấm điền sẵn theo nhóm (người giao vẫn sửa được, không vượt điểm tối đa của nhóm).</p>
          <ErrorBox error={error} />
          <div className="grid-5">
            {LEVELS.map((k) => (
              <Field key={k} label={`${k} (tối đa ${LEVEL_MAX_POINTS[k]})`}>
                <input
                  type="number"
                  min="1"
                  max={LEVEL_MAX_POINTS[k]}
                  value={form.groupPoints[k] ?? ''}
                  onChange={(e) => setForm({ ...form, groupPoints: { ...form.groupPoints, [k]: e.target.value } })}
                  required
                />
              </Field>
            ))}
          </div>
          <Field label="Tỷ lệ tối đa xếp loại Hoàn thành xuất sắc" hint="25% chỉ áp dụng khi tập thể có thành tích xuất sắc, nổi trội.">
            <select value={form.excellentPercent} onChange={(e) => setForm({ ...form, excellentPercent: e.target.value })}>
              <option value={20}>20% số người Hoàn thành tốt trở lên</option>
              <option value={25}>25% (thành tích nổi trội)</option>
            </select>
          </Field>
          <button className="btn btn-primary" disabled={busy}>
            Lưu
          </button>
        </form>
      )}
    </details>
  );
}

// ───────────────────────── Xếp loại năm ─────────────────────────

function YearView() {
  const { user, can } = useAuth();
  const isTP = can('chot_kpi');
  const [year, setYear] = useState(Number(currentValue('year')));
  const d = useApi(() => api.get(`/kpi/year/${year}`), [year]);
  const thisYear = Number(currentValue('year'));
  const years = [];
  for (let y = thisYear; y >= 2025; y--) years.push(y);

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
      {d.loading && !d.data ? (
        <Loading />
      ) : d.data ? (
        <div className="card">
          <p className="muted small">
            Điểm năm = trung bình cộng điểm các quý (bỏ quý không đánh giá). Số người Hoàn thành xuất sắc tối đa {d.data.percent}% số người đạt từ Hoàn thành tốt trong cùng
            nhóm, chỉ lấy phần nguyên. Bị kỷ luật trong năm thì xếp loại Không hoàn thành nhiệm vụ.
          </p>
          {['lanh_dao', 'cong_chuc', 'hop_dong'].map((g) => {
            const list = d.data.rows.filter((r) => r.group === g);
            if (!list.length) return null;
            const q = d.data.quotas[g];
            return (
              <div key={g}>
                <h3 className="subhead">
                  {GROUP_LABELS[g]}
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
                            {x.label}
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
                        <YearRow key={r.userId} r={r} year={year} isTP={isTP} isMe={r.userId === user.id} onSaved={d.reload} />
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
          {isTP && (
            <div className="row">
              <ExportPreview className="btn" href={`/api/kpi/year/${year}/export`}>
                Xem, xuất bảng tổng hợp xếp loại
              </ExportPreview>
            </div>
          )}
        </div>
      ) : null}
    </>
  );
}

function YearRow({ r, year, isTP, isMe, onSaved }) {
  const { busy, error, run } = useAction();
  const [form, setForm] = useState({ finalRating: r.finalRating ?? '', reason: r.reason ?? '', proposal: r.proposal ?? '' });
  const [open, setOpen] = useState(false);
  const save = () =>
    run(async () => {
      await api.put(`/kpi/year/${year}/${r.userId}`, {
        finalRating: form.finalRating || null,
        reason: form.reason.trim() || undefined,
        proposal: form.proposal.trim() || undefined,
      });
      setOpen(false);
      onSaved();
    });
  const saveSelf = (selfRating) =>
    run(async () => {
      await api.put(`/kpi/year/${year}/${r.userId}/self`, { selfRating: selfRating || null });
      onSaved();
    });
  return (
    <>
      <tr>
        <td>
          <strong>{r.name}</strong>
          {r.position && <div className="muted small">{r.position}</div>}
          {isMe && (
            <div className="small">
              Tự xếp loại:{' '}
              <select value={r.selfRating ?? ''} onChange={(e) => saveSelf(e.target.value)} disabled={busy} aria-label="Tự xếp loại">
                <option value="">— Chưa chọn —</option>
                {Object.entries(RATING_LABELS).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
          )}
        </td>
        {r.quarterScores.map((q) => (
          <td key={q.key} className="num col-detail">
            {q.skipped ? <span className="muted small" title="Không theo dõi, đánh giá kỳ này">K.Đ.G</span> : num(q.totalPoints)}
          </td>
        ))}
        <td className="num">
          <strong>{num(r.average)}</strong>
        </td>
        {/* Chỉ ghi mức (một chữ); lý do hiện khi rê chuột. */}
        <td className="nowrap" title={r.suggestNote ?? ''}>
          <RatingBadge rating={r.suggested} short />
        </td>
        <td className="nowrap" title={r.decidedBy ? `Chốt bởi ${r.decidedBy} · ${formatDate(r.decidedAt)}${r.reason ? ` · ${r.reason}` : ''}` : 'Cấp có thẩm quyền chưa chốt mức xếp loại'}>
          {r.finalRating ? <RatingBadge rating={r.finalRating} short /> : <span className="muted small">Chưa chốt</span>}
        </td>
        <td>
          <div className="cell-actions">
            <ExportPreview className="btn btn-small" href={`/api/kpi/year/${year}/${r.userId}/export`} title="Mẫu 02 – Phiếu xếp loại năm">
              Xem phiếu
            </ExportPreview>
            {isTP && (
              <button type="button" className="link small" onClick={() => setOpen(!open)}>
                Xếp loại
              </button>
            )}
          </div>
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={9}>
            <ErrorBox error={error} />
            <div className="grid-2">
              <Field label="Mức xếp loại chính thức">
                <select value={form.finalRating} onChange={(e) => setForm({ ...form, finalRating: e.target.value })}>
                  <option value="">— Chưa quyết định —</option>
                  {Object.entries(RATING_LABELS).map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                      {k === r.suggested ? ' (đề xuất)' : ''}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Lý do" hint="Bắt buộc khi khác mức đề xuất.">
                <input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} maxLength={2000} />
              </Field>
              {form.finalRating === 'kht' && (
                <Field label="Đề xuất phương án xử lý">
                  <input value={form.proposal} onChange={(e) => setForm({ ...form, proposal: e.target.value })} maxLength={2000} />
                </Field>
              )}
            </div>
            <div className="row">
              <button className="btn btn-primary btn-small" disabled={busy} onClick={save}>
                Lưu
              </button>
              <button className="btn btn-small" onClick={() => setOpen(false)}>
                Đóng
              </button>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

