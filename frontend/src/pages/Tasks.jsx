import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { useOnDataChange } from '../live.js';
import { Empty, ErrorBox, Loading, StatusBadge, useApi } from '../components/ui.jsx';
import { ACTIVE_STATUSES, daysUntil, formatDate, levelOf, PRIORITY_LABELS } from '../labels.js';
import { IconPlus } from '../components/icons.jsx';

const LEADER_TABS = [
  { key: 'dang-xu-ly', label: 'Đang theo dõi', params: { status: [...ACTIVE_STATUSES, 'tao', 'tu_choi'].join(',') } },
  { key: 'cho-duyet', label: 'Chờ phê duyệt', params: { status: 'nop' } },
  { key: 'tu-choi', label: 'Từ chối tiếp nhận', params: { status: 'tu_choi' } },
  { key: 'qua-han', label: 'Quá hạn', params: { overdue: '1' } },
  { key: 'toi-giao', label: 'Do tôi giao', params: { scope: 'created', sort: '-deadline' } },
  { key: 'hoan-thanh', label: 'Hoàn thành', params: { status: 'hoan_thanh', sort: '-deadline' } },
  { key: 'tat-ca', label: 'Tất cả', params: { sort: '-deadline' } },
];

const STAFF_TABS = [
  { key: 'dang-xu-ly', label: 'Cần xử lý', params: { status: ACTIVE_STATUSES.join(',') } },
  { key: 'cho-duyet', label: 'Chờ phê duyệt', params: { status: 'nop' } },
  { key: 'hoan-thanh', label: 'Hoàn thành', params: { status: 'hoan_thanh', sort: '-deadline' } },
  { key: 'tat-ca', label: 'Tất cả', params: { sort: '-deadline' } },
];

const PAGE = 100;

function DeadlineCell({ task }) {
  const open = ACTIVE_STATUSES.includes(task.status);
  const d = daysUntil(task.deadline);
  let note = null;
  if (open && task.isOverdue) note = <span className="danger small">quá {Math.max(1, -d)} ngày</span>;
  else if (open && d === 0) note = <span className="warn small">hôm nay</span>;
  else if (open && d > 0 && d <= 2) note = <span className="warn small">còn {d} ngày</span>;
  return (
    <span className="deadline">
      {formatDate(task.deadline)} {note}
    </span>
  );
}

export default function Tasks() {
  const { isLeader, user, can } = useAuth();
  const tabs = isLeader ? LEADER_TABS : STAFF_TABS;
  const [params, setParams] = useSearchParams();
  const tabKey = params.get('tab') || tabs[0].key;
  const tab = tabs.find((t) => t.key === tabKey) || tabs[0];
  const [q, setQ] = useState(params.get('q') || '');
  const assignee = params.get('assignee') || '';

  const users = useApi(() => (isLeader ? api.get('/users') : Promise.resolve({ items: [] })), [isLeader]);
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => setLimit(PAGE), [tab.key, params.toString()]);
  const list = useApi(
    () => api.get(`/tasks${qs({ ...tab.params, q: params.get('q'), assignee: assignee || undefined, limit })}`),
    [tab.key, params.toString(), limit],
  );
  useOnDataChange(list.reload);

  const update = (patch) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    setParams(next, { replace: true });
  };

  const assignable = (users.data?.items ?? []).filter((u) => u.role !== 'admin' && u.active !== false && u.id !== user.id);

  return (
    <div>
      <div className="page-head">
        <h1>Danh sách công việc</h1>
        {(can('giao_viec') || can('tu_ghi_nhan')) && (
          <Link to={can('giao_viec') ? '/viec/moi' : '/viec/moi?self=1'} className="btn btn-primary">
            <IconPlus size={16} />
            {can('giao_viec') ? 'Giao việc mới' : 'Ghi nhận việc'}
          </Link>
        )}
      </div>

      <div className="tabs" role="tablist">
        {tabs.map((t) => (
          <button key={t.key} role="tab" aria-selected={t.key === tab.key} className={t.key === tab.key ? 'tab active' : 'tab'} onClick={() => update({ tab: t.key })}>
            {t.label}
          </button>
        ))}
      </div>

      <form
        className="filters"
        onSubmit={(e) => {
          e.preventDefault();
          update({ q: q.trim() });
        }}
      >
        <input type="search" placeholder="Tìm theo tên công việc…" value={q} onChange={(e) => setQ(e.target.value)} />
        {isLeader && (
          <select value={assignee} onChange={(e) => update({ assignee: e.target.value })} aria-label="Lọc theo người thực hiện">
            <option value="">Tất cả người thực hiện</option>
            {assignable.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        )}
        <button className="btn">Tìm kiếm</button>
      </form>

      <ErrorBox error={list.error} />
      {list.loading && !list.data ? (
        <Loading />
      ) : list.data?.items.length ? (
        <div className="table-wrap">
          <table className="data-table responsive">
            <thead>
              <tr>
                <th className="stt">STT</th>
                <th>Tên công việc</th>
                <th>Người thực hiện</th>
                {isLeader && <th>Người giao việc</th>}
                <th>Hạn xử lý</th>
                <th>Mức độ</th>
                <th>Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {list.data.items.map((t, i) => (
                <tr key={t.id} className={t.isOverdue ? 'row-overdue' : ''}>
                  <td className="stt">{i + 1}</td>
                  <td className="col-title">
                    <Link to={`/viec/${t.id}`} className="task-title">
                      {t.title}
                    </Link>
                    {t.document && (
                      <div className="small">
                        Văn bản:{' '}
                        <Link to={`/van-ban/${t.document.id}`}>{t.document.number || t.document.summary}</Link>
                      </div>
                    )}
                    {t.catalog?.section && <div className="muted small">{t.catalog.section}</div>}
                  </td>
                  <td data-label="Người thực hiện">{t.assignee?.name ?? <span className="muted">Chưa phân công</span>}</td>
                  {isLeader && <td data-label="Người giao việc">{t.createdBy?.name}</td>}
                  <td data-label="Hạn xử lý">
                    <DeadlineCell task={t} />
                  </td>
                  <td data-label="Mức độ" className="col-level">
                    {t.priority === 'khan' || t.priority === 'cao' ? (
                      <span className={`badge ${t.priority === 'khan' ? 'badge-danger' : 'status-nop'}`}>{PRIORITY_LABELS[t.priority]}</span>
                    ) : (
                      <span className="small">{PRIORITY_LABELS[t.priority]}</span>
                    )}
                    <div className="muted small">
                      Mức {levelOf(t)}
                      {t.selfReported ? ' · tự ghi nhận' : ''}
                    </div>
                  </td>
                  <td data-label="Trạng thái" className="col-status">
                    <StatusBadge status={t.status} overdue={t.isOverdue} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>Không có công việc nào.</Empty>
      )}
      {list.data && list.data.total > list.data.items.length && (
        <div className="row">
          <span className="muted small">
            Đang hiển thị {list.data.items.length}/{list.data.total} công việc.
          </span>
          {limit < 500 && (
            <button className="btn btn-small" disabled={list.loading} onClick={() => setLimit((l) => Math.min(500, l + PAGE))}>
              {list.loading ? 'Đang tải…' : 'Xem thêm 100 công việc'}
            </button>
          )}
          {limit >= 500 && <span className="muted small">Dùng ô tìm kiếm hoặc lọc người nhận để thu hẹp.</span>}
        </div>
      )}
    </div>
  );
}
