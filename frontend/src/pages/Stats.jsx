import { Link, NavLink, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api/client.js';
import { BarList, ChartCard, DataTable, LineChart, StackedBars } from '../components/charts.jsx';
import { IconAlert, IconChart, IconDone, IconTasks } from '../components/icons.jsx';
import { ErrorBox, Loading, useApi } from '../components/ui.jsx';
import { num } from '../labels.js';
import { Stat } from './Dashboard.jsx';
import { useAuth } from '../auth.jsx';

const nowVN = () => new Date(Date.now() + 7 * 3600000);
const thisYear = () => nowVN().getUTCFullYear();
const thisQuarter = () => Math.floor(nowVN().getUTCMonth() / 3) + 1;

// Màu: hai chuỗi theo bảng màu phân loại; tình trạng công việc theo bảng màu trạng thái (luôn kèm chú thích + bảng số liệu).
const SERIES = { assigned: 'var(--series-1)', completed: 'var(--series-2)' };
const OUTCOMES = [
  { key: 'onTime', label: 'Đúng hạn', color: 'var(--status-good)' },
  { key: 'late', label: 'Hoàn thành trễ hạn', color: 'var(--status-warning)', ink: '#0b0b0b' },
  { key: 'overdue', label: 'Quá hạn chưa xong', color: 'var(--status-critical)' },
  { key: 'pending', label: 'Chưa đến hạn', color: 'var(--status-neutral)', ink: '#0b0b0b' },
];
const SECTION_TOP = 10;
// Tên lĩnh vực trong danh mục viết hoa toàn bộ: đổi sang viết hoa chữ đầu cho dễ đọc.
// Giữ nguyên từ viết tắt (THCS, BHXH, ATTP, UBND…): từ không có nguyên âm, hoặc nằm trong danh sách.
const ACRONYMS = new Set(['ATTP', 'UBND', 'HĐND', 'MTTQ', 'CĐS', 'KHCN', 'VHTTDL', 'DTTG', 'TP', 'CNTT', 'NQ', 'KH', 'CV', 'GD', 'ĐT']);
const isAcronym = (w) => ACRONYMS.has(w) || (w.length >= 2 && !/[AĂÂEÊIOÔƠUƯÁÀẢÃẠẮẰẲẴẶẤẦẨẪẬÉÈẺẼẸẾỀỂỄỆÍÌỈĨỊÓÒỎÕỌỐỒỔỖỘỚỜỞỠỢÚÙỦŨỤỨỪỬỮỰ]/.test(w));
const sentence = (s) => {
  const out = s
    .split(/(\s+|[-,/()])/)
    .map((w) => (isAcronym(w) ? w : w.toLocaleLowerCase('vi')))
    .join('');
  return out.charAt(0).toLocaleUpperCase('vi') + out.slice(1);
};
const pct = (v) => (v == null ? '—' : `${num(v, 1)}%`);

/** Thống kê và Đánh giá, xếp loại là một mục trên thanh bên: hai trang chuyển qua lại bằng dòng này (người có quyền xem thống kê). */
export function StatsSwitch() {
  const { can } = useAuth();
  if (!can('xem_thong_ke')) return null;
  return (
    <nav className="section-switch" aria-label="Thống kê, đánh giá">
      <NavLink to="/thong-ke">Thống kê chung</NavLink>
      <NavLink to="/kpi">Đánh giá, xếp loại</NavLink>
    </nav>
  );
}

export default function Stats() {
  const [params, setParams] = useSearchParams();
  const period = params.get('period') === 'quarter' ? 'quarter' : 'year';
  const year = Number(params.get('year')) || thisYear();
  const quarter = Number(params.get('q')) || thisQuarter();
  const value = period === 'quarter' ? `${year}-Q${quarter}` : String(year);
  const stats = useApi(() => api.get(`/stats${qs({ period, value })}`), [period, value]);
  const { user } = useAuth();
  // Đơn vị viên chức xếp loại theo phiếu năm: không hiện điểm theo công thức công chức.
  const vc = user?.unit?.kind === 'vien_chuc';
  const set = (patch) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) next.set(k, v);
    setParams(next, { replace: true });
  };
  const years = [];
  for (let y = thisYear() + 1; y >= Math.min(2025, year); y--) years.push(y);
  const d = stats.data;
  const partial = d?.months.find((m) => m.partial);
  const staff = d ? d.people.filter((p) => !p.leader) : [];
  const leaders = d ? d.people.filter((p) => p.leader) : [];
  const restSections = d ? d.sections.slice(SECTION_TOP) : [];
  const kpiLink = (userId) => (period === 'year' ? '/kpi?tab=nam' : `/kpi${qs({ period, value, user: userId })}`);

  return (
    <div>
      <StatsSwitch />
      <div className="page-head">
        <div>
          <h1>Thống kê của phòng</h1>
          <p className="muted small">Tình hình giao việc, tiến độ và điểm KPI của cả phòng theo năm hoặc theo quý.</p>
        </div>
      </div>

      <div className="filters period-picker">
        <select value={period} onChange={(e) => set({ period: e.target.value })} aria-label="Loại kỳ">
          <option value="year">Cả năm</option>
          <option value="quarter">Theo quý</option>
        </select>
        {period === 'quarter' && (
          <select value={quarter} onChange={(e) => set({ q: e.target.value })} aria-label="Quý">
            {[1, 2, 3, 4].map((q) => (
              <option key={q} value={q}>
                Quý {q}
              </option>
            ))}
          </select>
        )}
        <select value={year} onChange={(e) => set({ year: e.target.value })} aria-label="Năm">
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      </div>

      <ErrorBox error={stats.error} />
      {stats.loading && !d ? (
        <Loading />
      ) : d ? (
        <div className={stats.loading ? 'refetching' : ''}>
          <p className="muted small">
            {d.period.label}{d.closed ? ' · số liệu đã chốt' : ''} · {d.summary.staff} chuyên viên
            {d.summary.leaders ? `, ${d.summary.leaders} lãnh đạo có việc được giao` : ''}
          </p>
          <div className="stats">
            <Stat label="Việc có hạn trong kỳ" value={num(d.summary.total)} icon={IconTasks} hint={`${num(d.summary.pending)} việc chưa đến hạn`} />
            <Stat label="Đã hoàn thành" value={num(d.summary.completed)} icon={IconDone} tone="tone-ok" />
            <Stat
              label="Tỷ lệ đúng hạn"
              value={pct(d.summary.onTimeRate)}
              icon={IconChart}
              hint={`${num(d.summary.late)} việc xong trễ hạn`}
            />
            <Stat
              label="Quá hạn chưa xong"
              value={num(d.summary.overdue)}
              icon={IconAlert}
              tone={d.summary.overdue ? 'tone-danger' : ''}
              to={d.summary.overdue ? '/viec?tab=qua-han' : undefined}
            />
            {!vc && <Stat label="Điểm trung bình" value={d.summary.avgPoints == null ? '—' : num(d.summary.avgPoints)} hint="thang 100 (tiêu chí chung + kết quả)" />}
          </div>

          <div className="chart-grid">
            <ChartCard
              title="Việc giao và việc hoàn thành theo tháng"
              subtitle={`Số việc được giao (theo ngày giao) và số việc được phê duyệt hoàn thành (theo ngày báo cáo).${
                partial ? ` Tháng ${Number(partial.key.slice(5))} chưa hết nên số liệu còn thấp.` : ''
              }`}
              legend={[
                { label: 'Việc được giao', color: SERIES.assigned, kind: 'line' },
                { label: 'Việc hoàn thành', color: SERIES.completed, kind: 'line' },
              ]}
              table={
                <DataTable
                  columns={[
                    { key: 'label', label: 'Tháng' },
                    { key: 'assigned', label: 'Được giao', num: true },
                    { key: 'completed', label: 'Hoàn thành', num: true },
                  ]}
                  rows={d.months}
                />
              }
            >
              <LineChart
                ariaLabel="Việc giao và việc hoàn thành theo tháng"
                data={d.months.map((m) => ({ label: m.label, assigned: m.future ? null : m.assigned, completed: m.future ? null : m.completed }))}
                series={[
                  { key: 'assigned', label: 'việc được giao', color: SERIES.assigned },
                  { key: 'completed', label: 'việc hoàn thành', color: SERIES.completed },
                ]}
                valueFormat={(v) => num(v)}
              />
            </ChartCard>

            <ChartCard
              title="Tỷ lệ hoàn thành đúng hạn theo tháng"
              subtitle="Trong các việc có hạn rơi vào tháng đó (đã xong hoặc đã quá hạn)."
              table={
                <DataTable
                  columns={[
                    { key: 'label', label: 'Tháng' },
                    { key: 'onTime', label: 'Đúng hạn', num: true },
                    { key: 'late', label: 'Trễ hạn', num: true },
                    { key: 'overdue', label: 'Quá hạn', num: true },
                    { key: 'onTimeRate', label: 'Tỷ lệ', num: true, format: pct },
                  ]}
                  rows={d.months}
                />
              }
            >
              <LineChart
                ariaLabel="Tỷ lệ hoàn thành đúng hạn theo tháng"
                data={d.months.map((m) => ({ label: m.label, rate: m.onTimeRate }))}
                series={[{ key: 'rate', label: 'đúng hạn', color: SERIES.assigned }]}
                yMax={100}
                yFormat={(v) => `${v}%`}
                valueFormat={pct}
              />
            </ChartCard>

            <ChartCard
              title="Tiến độ công việc theo người"
              subtitle="Các việc có hạn trong kỳ của từng người. Rê chuột vào một dòng để xem chi tiết."
              legend={OUTCOMES.map((o) => ({ label: o.label, color: o.color }))}
              table={
                <DataTable
                  columns={[
                    { key: 'name', label: 'Họ tên' },
                    ...OUTCOMES.map((o) => ({ key: o.key, label: o.label, num: true })),
                  ]}
                  rows={d.people}
                />
              }
            >
              <StackedBars
                rows={[...staff, ...leaders].map((p) => ({ key: p.userId, label: p.leader ? `${p.name} (lãnh đạo)` : p.name, values: p }))}
                series={OUTCOMES}
                renderLabel={(r) => <Link to={kpiLink(r.key)}>{r.label}</Link>}
              />
            </ChartCard>

            {!vc && (
            <ChartCard
              title="Điểm theo người"
              subtitle="Thang 100 = tiêu chí chung (30) + kết quả thực hiện nhiệm vụ (70). Theo năm là trung bình các quý. Bấm tên để xem chi tiết."
              table={
                <DataTable
                  columns={[
                    { key: 'name', label: 'Họ tên' },
                    { key: 'generalPoints', label: 'Chung /30', num: true, format: (v) => num(v) },
                    { key: 'taskPoints', label: 'Kết quả /70', num: true, format: (v) => num(v) },
                    { key: 'points', label: 'Tổng /100', num: true, format: (v) => (v == null ? 'chưa có số liệu' : num(v)) },
                  ]}
                  rows={[...leaders, ...staff]}
                />
              }
            >
              <BarList
                items={[...leaders, ...staff]
                  .sort((a, b) => Number(b.points != null) - Number(a.points != null) || (b.points ?? 0) - (a.points ?? 0))
                  .map((p) => ({ key: p.userId, label: p.leader ? `${p.name} (lãnh đạo)` : p.name, value: p.points }))}
                max={100}
                valueFormat={(v) => (v == null ? 'chưa có số liệu' : num(v))}
                suffix="/100"
                renderLabel={(it) => <Link to={kpiLink(it.key)}>{it.label}</Link>}
              />
            </ChartCard>
            )}

            <ChartCard
              className="span-2"
              title="Việc được giao theo lĩnh vực"
              subtitle={`${Math.min(SECTION_TOP, d.sections.length)} lĩnh vực có nhiều việc nhất, theo danh mục sản phẩm/công việc.`}
              table={
                <DataTable
                  columns={[
                    { key: 'name', label: 'Lĩnh vực', format: sentence },
                    { key: 'count', label: 'Số việc', num: true },
                  ]}
                  rows={d.sections}
                />
              }
            >
              {d.sections.length ? (
                <>
                  <BarList
                    items={d.sections.slice(0, SECTION_TOP).map((s) => ({ key: s.name, label: sentence(s.name), value: s.count }))}
                    valueFormat={(v) => num(v)}
                  />
                  {restSections.length > 0 && (
                    <p className="muted small">
                      Còn {restSections.length} lĩnh vực khác với {num(restSections.reduce((a, s) => a + s.count, 0))} việc (xem bảng số liệu).
                    </p>
                  )}
                </>
              ) : (
                <p className="muted small">Chưa có việc nào được giao trong kỳ.</p>
              )}
            </ChartCard>
          </div>
        </div>
      ) : null}
    </div>
  );
}
