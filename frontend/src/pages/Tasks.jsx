import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { useOnDataChange } from '../live.js';
import { Empty, ErrorBox, Loading, useApi } from '../components/ui.jsx';
import { ACTIVE_STATUSES, canMarkViewed, daysUntil, formatDate, levelOf, PRIORITY_LABELS, STATUS_LABELS, TASK_ROLE_LABELS, timingOf, VIEWED_CONFIRM, WORKING_STATUSES } from '../labels.js';
import { defaultView, viewsFor } from '../taskViews.js';
import { IconArchive, IconPlus, IconRestore, IconViewed } from '../components/icons.jsx';
import { LevelBadge, OriginBadge, RoleBadge } from '../components/LevelBadge.jsx';

const PAGE = 100;

function DeadlineCell({ task }) {
  const open = ACTIVE_STATUSES.includes(task.status);
  const viewed = task.viewState === 'da_duyet'; // chỉ xem: không xét đúng hạn hay trễ
  const t = viewed ? null : timingOf(task);
  return (
    <span className="deadline">
      Hạn {formatDate(task.deadline)} {task.deadlineTentative && open && <span className="muted small">(tạm)</span>}
      {t && <Done task={task} t={t} />}
      {viewed && ` · Xem ${formatDate(task.completedAt)}`}
    </span>
  );
}

const VIEW_LABELS = { cho_duyet: 'Đã xem, chờ duyệt', da_duyet: 'Chỉ xem' };

/** Nhãn bên phải: việc chưa xong ghi còn lại / quá hạn bao nhiêu ngày; trạng thái chỉ ghi khi khác "đang làm" bình thường. */
function SideBadges({ task }) {
  const open = ACTIVE_STATUSES.includes(task.status);
  const d = daysUntil(task.deadline);
  let due = null;
  if (open && d === 0) due = <span className="timing timing-gap">Hạn hôm nay</span>;
  else if (open && d > 0) due = <span className={`timing ${d <= 2 ? 'timing-gap' : 'timing-kq'}`}>Còn {d} ngày</span>;
  else if (open && d < 0) due = task.deadlineTentative ? <span className="timing timing-kq">Hạn tạm đã qua</span> : <span className="timing timing-tre">Quá hạn {-d} ngày</span>;
  return (
    <span className="task-side">
      {due}
      {open && task.requiredOutput && <span className="timing timing-gap">Cần nộp: {task.requiredOutput.kind}</span>}
      {!WORKING_STATUSES.includes(task.status) && <span className={`badge dot status-${task.status}`}>{VIEW_LABELS[task.viewState] ?? STATUS_LABELS[task.status] ?? task.status}</span>}
    </span>
  );
}

/** Ngày xong và kết quả: đúng hạn / trễ N ngày / trễ do khách quan / hạn tạm (chưa tính trễ). */
function Done({ task, t }) {
  const label = { dung_han: 'đúng hạn', tre_han: `trễ ${t.days} ngày`, khach_quan: `trễ ${t.days} ngày (khách quan)`, han_tam: 'hạn tạm' }[t.kind];
  const cls = { dung_han: 'timing-dung', tre_han: 'timing-tre', khach_quan: 'timing-kq', han_tam: 'timing-kq' }[t.kind];
  return (
    <>
      {' · '}Xong {formatDate(task.completedAt)} <span className={`timing ${cls}`}>{label}</span>
    </>
  );
}

// Các mã cũ của thẻ (đường dẫn đã lưu, nút ở trang khác) → mục mới.
const ORIGINS = [
  { key: '', label: 'Mọi nguồn' },
  { key: 'dnis', label: 'Từ DNIS' },
  { key: 'rieng', label: 'Việc riêng' },
];

const LEGACY = { moi: 'dang-lam', 'dang-xu-ly': 'dang-lam', 'toi-giao': 'tat-ca' };

export default function Tasks() {
  const { isLeader, user, can } = useAuth();
  const views = viewsFor(isLeader);
  const [params, setParams] = useSearchParams();
  const raw = params.get('tab') || defaultView(isLeader);
  const view = views.find((v) => v.key === raw) ?? views.find((v) => v.key === (isLeader ? raw : LEGACY[raw])) ?? views.find((v) => v.key === defaultView(isLeader));
  const [q, setQ] = useState(params.get('q') || '');
  // Đổi mục thì ô tìm theo đúng bộ lọc đang áp dụng, không giữ chữ của mục trước.
  useEffect(() => setQ(params.get('q') || ''), [params.get('q'), view.key]);
  const assignee = params.get('assignee') || '';
  const timing = view.timing && ['dung_han', 'tre_han'].includes(params.get('han')) ? params.get('han') : '';
  const origin = ORIGINS.some((o) => o.key && o.key === params.get('nguon')) ? params.get('nguon') : '';
  const role = view.byRole && TASK_ROLE_LABELS[params.get('vaitro')] ? params.get('vaitro') : '';
  // Lãnh đạo xem việc của người khác thì cần cột "Người thực hiện"; xem việc của mình thì không.
  const showAssignee = isLeader && view.params.scope !== 'assigned';

  // Mục đang làm của cả phòng: chọn người bằng hàng nút kèm số việc; các mục khác dùng ô chọn.
  const byPerson = showAssignee && Boolean(view.byPerson);

  const users = useApi(isLeader && '/users?scope=unit');
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => setLimit(PAGE), [view.key, params.toString()]);
  const list = useApi(
    `/tasks${qs({ ...view.params, q: params.get('q'), origin: origin || undefined, role: role || undefined, timing: timing || undefined, assignee: showAssignee ? assignee || undefined : undefined, people: byPerson ? '1' : undefined, limit })}`,
    { scope: view.key },
  );
  useOnDataChange(list.reload);

  const [rowError, setRowError] = useState(null);
  const [busyId, setBusyId] = useState(null);
  // Vừa lưu trữ: báo tên việc và cho hoàn tác, phòng bấm nhầm.
  const [moved, setMoved] = useState(null);
  useEffect(() => setMoved(null), [view.key]);
  const restoring = view.key === 'luu-tru';
  const rowAction = async (t, path, body) => {
    setRowError(null);
    setBusyId(t.id);
    try {
      await api.post(`/tasks/${t.id}/${path}`, body);
      if (path === 'archive') setMoved({ t, archived: body.archived });
      list.reload();
    } catch (e) {
      setRowError(e);
    } finally {
      setBusyId(null);
    }
  };
  const archive = (t) => rowAction(t, 'archive', { archived: !restoring });
  const markViewed = (t) => window.confirm(`${t.title}\n\n${VIEWED_CONFIRM}`) && rowAction(t, 'viewed');

  const update = (patch) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    setParams(next, { replace: true });
  };

  const assignable = (users.data?.items ?? []).filter((u) => u.role !== 'admin' && u.active !== false && u.id !== user.id);
  const counts = list.data?.people ?? {};
  // Chuyên viên luôn hiện (kể cả chưa có việc); lãnh đạo chỉ hiện khi đang có việc hoặc đang được chọn.
  const people = (users.data?.items ?? [])
    .filter((u) => u.role !== 'admin' && (counts[u.id] || u.id === assignee || (u.role === 'chuyen_vien' && u.active !== false)))
    .sort((a, b) => (counts[b.id] ?? 0) - (counts[a.id] ?? 0) || a.name.localeCompare(b.name, 'vi'));
  const filtered = Boolean(params.get('q') || (showAssignee && assignee));

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>{view.label}</h1>
          {list.data && (
            <p className="muted small">
              {list.data.total} công việc
              {showAssignee && assignee ? ` của ${(users.data?.items ?? []).find((u) => u.id === assignee)?.name ?? 'người đã chọn'}` : ''}
            </p>
          )}
        </div>
        {(can('giao_viec') || can('tu_ghi_nhan')) && (
          <Link to={can('giao_viec') ? '/viec/moi' : '/viec/moi?self=1'} className="btn btn-primary">
            <IconPlus size={16} />
            {can('giao_viec') ? 'Giao nhiệm vụ' : 'Ghi nhận việc'}
          </Link>
        )}
      </div>

      {/* Một hàng lọc: vai trò trước, rồi nguồn việc (DNIS / việc riêng). */}
      <div className="filter-bar">
      {view.byRole && (
        <div className="tabs origin-tabs" role="group" aria-label="Xử lý chính hay phối hợp">
          {[['', 'Tất cả'], ...Object.entries(TASK_ROLE_LABELS)].map(([key, label]) => (
            <button key={key} type="button" className={`tab ${role === key ? 'active' : ''}`} aria-pressed={role === key} onClick={() => update({ vaitro: key })}>
              {label}
              {list.data?.roles && ` (${list.data.roles[key || 'all']})`}
            </button>
          ))}
        </div>
      )}

      <div className="tabs origin-tabs" role="group" aria-label="Nguồn việc">
        {ORIGINS.map((o) => (
          <button key={o.key} type="button" className={`tab ${origin === o.key ? 'active' : ''}`} aria-pressed={origin === o.key} onClick={() => update({ nguon: o.key })}>
            {o.label}
          </button>
        ))}
      </div>

      {view.timing && list.data?.summary && (
        <div className="tabs origin-tabs" role="group" aria-label="Đúng hạn hay trễ hạn">
          {[
            { key: '', label: `Tất cả (${list.data.summary.done})` },
            { key: 'dung_han', label: `Đúng hạn (${list.data.summary.onTime})` },
            { key: 'tre_han', label: `Trễ hạn (${list.data.summary.late})` },
          ].map((o) => (
            <button key={o.key} type="button" className={`tab ${timing === o.key ? 'active' : ''}`} aria-pressed={timing === o.key} onClick={() => update({ han: o.key })}>
              {o.label}
            </button>
          ))}
        </div>
      )}

      </div>

      {byPerson && list.data?.people && people.length > 0 && (
        <div className="chips people-chips" role="group" aria-label="Xem việc của từng người">
          {[{ id: '', name: 'Tất cả' }, ...people].map((u) => (
            <button key={u.id} type="button" className={`chip ${assignee === u.id ? 'active' : ''}`} aria-pressed={assignee === u.id} onClick={() => update({ assignee: u.id })}>
              {u.id === user.id ? 'Tôi' : u.name}
              <span className="chip-count">{u.id ? (counts[u.id] ?? 0) : Object.values(counts).reduce((s, n) => s + n, 0)}</span>
            </button>
          ))}
        </div>
      )}

      <form
        className="filters"
        onSubmit={(e) => {
          e.preventDefault();
          update({ q: q.trim() });
        }}
      >
        <input type="search" aria-label="Tìm theo tên công việc" placeholder="Tìm theo tên công việc…" value={q} onChange={(e) => setQ(e.target.value)} />
        {showAssignee && !byPerson && (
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

      <ErrorBox error={list.error || rowError} />
      {moved && (
        <div className="alert alert-info row-between" role="status">
          <span>
            {moved.archived ? 'Đã chuyển vào Lưu trữ' : 'Đã bỏ lưu trữ'}: <strong>{moved.t.title}</strong>
          </span>
          <button
            type="button"
            className="btn btn-small"
            disabled={busyId === moved.t.id}
            onClick={async () => {
              await rowAction(moved.t, 'archive', { archived: !moved.archived });
              setMoved(null);
            }}
          >
            Hoàn tác
          </button>
        </div>
      )}
      {list.loading && !list.data ? (
        <Loading />
      ) : list.data?.items.length ? (
        <ul className="task-list">
          {list.data.items.map((t) => (
            <li key={t.id} className={view.archive ? 'has-archive' : undefined}>
              {view.archive && (
                <span className="row-tools">
                  {!restoring && canMarkViewed(t, user.id) && (
                    <button type="button" className="archive-btn" disabled={busyId === t.id} onClick={() => markViewed(t)} title="Đã xem (không phải nộp)" aria-label={`Đã xem, không phải nộp: ${t.title}`}>
                      <IconViewed size={16} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="archive-btn"
                    disabled={busyId === t.id}
                    onClick={() => archive(t)}
                    title={restoring ? 'Bỏ lưu trữ' : 'Lưu trữ'}
                    aria-label={`${restoring ? 'Bỏ lưu trữ' : 'Lưu trữ'}: ${t.title}`}
                  >
                    {restoring ? <IconRestore size={16} /> : <IconArchive size={16} />}
                  </button>
                </span>
              )}
              <TaskItem t={t} dot={!view.archive} assignee={showAssignee} role={!role} origin={!origin} />
            </li>
          ))}
        </ul>
      ) : (
        <Empty>{filtered ? 'Không có công việc nào khớp tìm kiếm.' : restoring ? 'Chưa lưu trữ công việc nào.' : view.key === 'da-xem' ? 'Chưa có việc nào được duyệt là chỉ cần xem.' : 'Không có công việc nào.'}</Empty>
      )}
      {list.data && list.data.total > list.data.items.length && (
        <div className="row">
          <span className="muted small">
            Đang hiển thị {list.data.items.length}/{list.data.total} công việc.
          </span>
          {limit < 500 && (
            <button className="btn btn-small" disabled={list.switching} onClick={() => setLimit((l) => Math.min(500, l + PAGE))}>
              {list.switching ? 'Đang tải…' : 'Xem thêm 100 công việc'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Một dòng việc, bấm để mở chi tiết (dùng chung với Thống kê → Quản lý cá nhân). */
export function TaskItem({ t, dot = true, assignee = false, role = true, origin = true }) {
  return (
    <Link to={`/viec/${t.id}`} className="task-item">
      {dot && <span className={`task-dot status-${t.status}`} aria-hidden="true" />}
      <span className="task-main">
        <span className="task-name">{t.title}</span>
        <span className="task-meta">
          {assignee && <span>{t.assignee?.name ?? 'Chưa phân công'}</span>}
          <DeadlineCell task={t} />
          {role && <RoleBadge role={t.role} />}
          {origin && <OriginBadge origin={t.origin} />}
          <LevelBadge level={levelOf(t)} />
          <TaskSubline t={t} />
        </span>
      </span>
      <SideBadges task={t} />
    </Link>
  );
}

/** Các mục phụ sau hạn xử lý (chỉ khi cần): ưu tiên cao/khẩn, tự ghi nhận, văn bản gốc. */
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
  // Cả dòng là một liên kết tới công việc nên số văn bản chỉ ghi chữ (văn bản mở từ trang chi tiết việc).
  if (t.document) parts.push(<span key="d">Văn bản {t.document.number || 'đến'}</span>);
  return parts;
}
