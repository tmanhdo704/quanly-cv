import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { useOnDataChange } from '../live.js';
import { Empty, ErrorBox, Loading, useApi } from '../components/ui.jsx';
import { ACTIVE_STATUSES, daysUntil, formatDate, PRIORITY_LABELS, STATUS_LABELS } from '../labels.js';
import { defaultView, viewsFor } from '../taskViews.js';
import { IconPlus } from '../components/icons.jsx';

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

// Các mã cũ của thẻ (đường dẫn đã lưu, nút ở trang khác) → mục mới.
const LEGACY = { 'dang-xu-ly': 'dang-lam', 'toi-giao': 'tat-ca' };

export default function Tasks() {
  const { isLeader, user, can } = useAuth();
  const views = viewsFor(isLeader);
  const [params, setParams] = useSearchParams();
  const raw = params.get('tab') || defaultView(isLeader);
  const view = views.find((v) => v.key === raw) ?? views.find((v) => v.key === (isLeader ? raw : LEGACY[raw])) ?? views.find((v) => v.key === defaultView(isLeader));
  const [q, setQ] = useState(params.get('q') || '');
  const assignee = params.get('assignee') || '';
  // Lãnh đạo xem việc của người khác thì cần cột "Người thực hiện"; xem việc của mình thì không.
  const showAssignee = isLeader && view.params.scope !== 'assigned';

  const users = useApi(() => (isLeader ? api.get('/users?scope=unit') : Promise.resolve({ items: [] })), [isLeader]);
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => setLimit(PAGE), [view.key, params.toString()]);
  const list = useApi(
    () => api.get(`/tasks${qs({ ...view.params, q: params.get('q'), assignee: showAssignee ? assignee || undefined : undefined, limit })}`),
    [view.key, params.toString(), limit],
  );
  useOnDataChange(list.reload);

  const update = (patch) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    setParams(next, { replace: true });
  };

  const assignable = (users.data?.items ?? []).filter((u) => u.role !== 'admin' && u.active !== false && u.id !== user.id);
  const filtered = Boolean(params.get('q') || (showAssignee && assignee));

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>{view.label}</h1>
          {list.data && (
            <p className="muted small">
              {list.data.total} công việc
              {showAssignee && assignee ? ` của ${assignable.find((u) => u.id === assignee)?.name ?? 'người đã chọn'}` : ''}
            </p>
          )}
        </div>
        {(can('giao_viec') || can('tu_ghi_nhan')) && (
          <Link to={can('giao_viec') ? '/viec/moi' : '/viec/moi?self=1'} className="btn btn-primary">
            <IconPlus size={16} />
            {can('giao_viec') ? 'Giao việc mới' : 'Ghi nhận việc'}
          </Link>
        )}
      </div>

      <form
        className="filters"
        onSubmit={(e) => {
          e.preventDefault();
          update({ q: q.trim() });
        }}
      >
        <input type="search" placeholder="Tìm theo tên công việc…" value={q} onChange={(e) => setQ(e.target.value)} />
        {showAssignee && (
          <select value={assignee} onChange={(e) => update({ assignee: e.target.value })} aria-label="Lọc theo người thực hiện">
            <option value="">Mọi người thực hiện</option>
            {assignable.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        )}
        <button className="btn">Tìm</button>
        {filtered && (
          <button
            type="button"
            className="btn"
            onClick={() => {
              setQ('');
              update({ q: '', assignee: '' });
            }}
          >
            Bỏ lọc
          </button>
        )}
      </form>

      <ErrorBox error={list.error} />
      {list.loading && !list.data ? (
        <Loading />
      ) : list.data?.items.length ? (
        <div className="table-wrap">
          <table className="data-table responsive task-table">
            <thead>
              <tr>
                <th>Công việc</th>
                {showAssignee && <th>Người thực hiện</th>}
                <th>Hạn xử lý</th>
                <th>Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {list.data.items.map((t) => (
                <tr key={t.id} className={t.isOverdue ? 'row-overdue' : ''}>
                  <td className="col-title">
                    <Link to={`/viec/${t.id}`} className="task-title">
                      {t.title}
                    </Link>
                    <TaskSubline t={t} />
                  </td>
                  {showAssignee && <td data-label="Người thực hiện">{t.assignee?.name ?? <span className="muted">Chưa phân công</span>}</td>}
                  <td data-label="Hạn xử lý">
                    <DeadlineCell task={t} />
                  </td>
                  <td data-label="Trạng thái" className="col-status">
                    <span className={`badge dot status-${t.status}`}>{STATUS_LABELS[t.status] ?? t.status}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>{filtered ? 'Không có công việc nào khớp tìm kiếm.' : 'Không có công việc nào.'}</Empty>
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
          {limit >= 500 && <span className="muted small">Dùng ô tìm kiếm để thu hẹp.</span>}
        </div>
      )}
    </div>
  );
}

/** Một dòng phụ ngắn dưới tên việc (chỉ khi cần): ưu tiên cao/khẩn, tự ghi nhận, văn bản gốc. */
function TaskSubline({ t }) {
  const parts = [];
  if (t.priority === 'khan' || t.priority === 'cao') {
    parts.push(
      <span key="p" className={`badge ${t.priority === 'khan' ? 'badge-danger' : 'status-nop'}`}>
        {PRIORITY_LABELS[t.priority]}
      </span>,
    );
  }
  if (t.selfReported) parts.push(<span key="s">Tự ghi nhận</span>);
  if (t.document) {
    parts.push(
      <span key="d">
        Văn bản <Link to={`/van-ban/${t.document.id}`}>{t.document.number || 'đến'}</Link>
      </span>,
    );
  }
  if (!parts.length) return null;
  return <div className="task-subline muted small">{parts}</div>;
}
