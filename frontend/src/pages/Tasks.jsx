import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { Empty, ErrorBox, Loading, StatusBadge, useApi } from '../components/ui.jsx';
import { ACTIVE_STATUSES, daysUntil, DIFFICULTY_LABELS, formatDate, PRIORITY_LABELS } from '../labels.js';

const LEADER_TABS = [
  { key: 'dang-xu-ly', label: 'Đang xử lý', params: { status: [...ACTIVE_STATUSES, 'tao'].join(',') } },
  { key: 'cho-duyet', label: 'Chờ duyệt', params: { status: 'nop' } },
  { key: 'qua-han', label: 'Quá hạn', params: { overdue: '1' } },
  { key: 'toi-giao', label: 'Tôi giao', params: { scope: 'created' } },
  { key: 'hoan-thanh', label: 'Hoàn thành', params: { status: 'hoan_thanh' } },
  { key: 'tat-ca', label: 'Tất cả', params: {} },
];

const STAFF_TABS = [
  { key: 'dang-xu-ly', label: 'Cần làm', params: { status: ACTIVE_STATUSES.join(',') } },
  { key: 'cho-duyet', label: 'Đã nộp', params: { status: 'nop' } },
  { key: 'hoan-thanh', label: 'Hoàn thành', params: { status: 'hoan_thanh' } },
  { key: 'tat-ca', label: 'Tất cả', params: {} },
];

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
  const { isLeader, user } = useAuth();
  const tabs = isLeader ? LEADER_TABS : STAFF_TABS;
  const [params, setParams] = useSearchParams();
  const tabKey = params.get('tab') || tabs[0].key;
  const tab = tabs.find((t) => t.key === tabKey) || tabs[0];
  const [q, setQ] = useState(params.get('q') || '');
  const assignee = params.get('assignee') || '';

  const users = useApi(() => (isLeader ? api.get('/users') : Promise.resolve({ items: [] })), [isLeader]);
  const list = useApi(
    () => api.get(`/tasks${qs({ ...tab.params, q: params.get('q'), assignee: assignee || undefined })}`),
    [tab.key, params.toString()],
  );

  const update = (patch) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    setParams(next, { replace: true });
  };

  const assignable = (users.data?.items ?? []).filter((u) => u.role !== 'truong_phong' && u.active !== false && u.id !== user.id);

  return (
    <div>
      <div className="page-head">
        <h1>Công việc</h1>
        {isLeader && (
          <Link to="/viec/moi" className="btn btn-primary">
            + Giao việc mới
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
        <input type="search" placeholder="Tìm theo tiêu đề…" value={q} onChange={(e) => setQ(e.target.value)} />
        {isLeader && (
          <select value={assignee} onChange={(e) => update({ assignee: e.target.value })} aria-label="Lọc theo người nhận">
            <option value="">Mọi người nhận</option>
            {assignable.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        )}
        <button className="btn">Lọc</button>
      </form>

      <ErrorBox error={list.error} />
      {list.loading && !list.data ? (
        <Loading />
      ) : list.data?.items.length ? (
        <div className="card list">
          <div className="list-row list-head">
            <span>Công việc</span>
            <span>Người nhận</span>
            <span>Hạn</span>
            <span>Trạng thái</span>
          </div>
          {list.data.items.map((t) => (
            <Link key={t.id} to={`/viec/${t.id}`} className={`list-row ${t.isOverdue ? 'row-overdue' : ''}`}>
              <span className="cell-title">
                <strong>{t.title}</strong>
                <span className="muted small">
                  Ưu tiên {PRIORITY_LABELS[t.priority].toLowerCase()} · {DIFFICULTY_LABELS[t.difficulty]}
                  {t.priority === 'khan' && <span className="badge badge-danger tiny">Khẩn</span>}
                </span>
              </span>
              <span className="cell-person">{t.assignee?.name ?? <span className="muted">Chưa chọn</span>}</span>
              <DeadlineCell task={t} />
              <StatusBadge status={t.status} overdue={t.isOverdue} />
            </Link>
          ))}
        </div>
      ) : (
        <Empty>Không có công việc nào.</Empty>
      )}
      {list.data && list.data.total > list.data.items.length && (
        <p className="muted small">Đang hiện {list.data.items.length}/{list.data.total} việc. Dùng ô tìm kiếm để thu hẹp.</p>
      )}
    </div>
  );
}
