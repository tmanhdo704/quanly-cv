import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, qs } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import MonthCalendar, { dayKey, monthDays, todayKey } from '../components/MonthCalendar.jsx';
import { RespondButtons } from '../components/TaskActions.jsx';
import { Empty, ErrorBox, Loading, StatusBadge, useApi } from '../components/ui.jsx';
import { daysUntil, levelOf, formatDate, formatDateTime, num, PRIORITY_LABELS, ROLE_LABELS } from '../labels.js';
import { ExtensionItem } from './TaskDetail.jsx';
import { docLabel, DocStatus, Progress } from './Documents.jsx';
import { useOnDataChange } from '../live.js';
import { IconAlert, IconChart, IconDocument, IconExtension, IconInbox, IconPlus, IconTasks } from '../components/icons.jsx';

const dayTitle = new Intl.DateTimeFormat('vi-VN', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'numeric' });
const CAL_STATUSES = 'tao,giao,tu_choi,nhan,dang_lam,nop,tra_lai,hoan_thanh';


export function Stat({ label, value, to, tone, hint, icon: Icon, onClick, active }) {
  const body = (
    <>
      <span className="stat-top">
        <span className="stat-label">{label}</span>
        {Icon && (
          <span className="stat-icon">
            <Icon size={18} />
          </span>
        )}
      </span>
      <span className="stat-value">{value}</span>
      {hint && <span className="stat-hint">{hint}</span>}
    </>
  );
  if (onClick) {
    return (
      <button type="button" className={`stat card ${tone ?? ''} ${active ? 'active' : ''}`} onClick={onClick} aria-pressed={Boolean(active)}>
        {body}
      </button>
    );
  }
  return to ? (
    <Link to={to} className={`stat card ${tone ?? ''}`}>
      {body}
    </Link>
  ) : (
    <div className={`stat card ${tone ?? ''}`}>{body}</div>
  );
}

function DueText({ task }) {
  const d = daysUntil(task.deadline);
  if (task.isOverdue) return <span className="danger">Quá hạn {Math.max(1, -d)} ngày ({formatDate(task.deadline)})</span>;
  if (d === 0) return <span className="warn">Hạn hôm nay</span>;
  if (d === 1) return <span className="warn">Hạn ngày mai</span>;
  return <span>Hạn {formatDate(task.deadline)}</span>;
}

function TaskLine({ t, who = 'assignee', extra }) {
  return (
    <Link to={`/viec/${t.id}`} className={`task-line ${t.isOverdue ? 'row-overdue' : ''}`}>
      <span className="cell-title">
        <strong>{t.title}</strong>
        <span className="muted small">
          {who === 'assignee' ? (t.assignee?.name ?? 'Chưa phân công') : `Người giao việc: ${t.createdBy?.name ?? '—'}`} · <DueText task={t} />
        </span>
        {t.document && <span className="small">Văn bản: {t.document.number || t.document.summary}</span>}
        {extra}
      </span>
      <StatusBadge status={t.status} overdue={t.isOverdue} />
    </Link>
  );
}

/** Thẻ việc mới được giao, có nút phản hồi ngay. */
function NewTaskCard({ t, canExtend, onChanged }) {
  return (
    <div className={`new-task ${t.priority === 'khan' ? 'urgent' : ''}`}>
      <div className="row-between">
        <Link to={`/viec/${t.id}`}>
          <strong>{t.title}</strong>
        </Link>
        {t.priority === 'khan' || t.priority === 'cao' ? (
          <span className={`badge ${t.priority === 'khan' ? 'badge-danger' : 'status-nop'}`}>{PRIORITY_LABELS[t.priority]}</span>
        ) : null}
      </div>
      <div className="muted small">
        Người giao việc: {t.createdBy?.name} · {formatDateTime(t.assignedAt)} · Mức {levelOf(t)}
        {t.catalog?.section ? ` · ${t.catalog.section}` : ''}
      </div>
      <div className="small">
        <DueText task={t} />
      </div>
      <RespondButtons task={t} canExtend={canExtend} onChanged={onChanged} compact />
    </div>
  );
}

function Requests({ leader, reload }) {
  const n = leader.declined.length + leader.extensions.length + leader.messages.length;
  if (!n) return <Empty>Không có đề nghị nào.</Empty>;
  return (
    <>
      {leader.declined.map((t) => (
        <div key={t.id} className="request-item">
          <div className="row-between">
            <span>
              <span className="badge status-tu_choi">Từ chối tiếp nhận</span> <Link to={`/viec/${t.id}`}>{t.title}</Link>
            </span>
            <Link to={`/viec/${t.id}`} className="btn btn-small">
              Xem và giao lại
            </Link>
          </div>
          <p className="small">
            <strong>{t.assignee?.name}</strong>: {t.declineReason}
          </p>
        </div>
      ))}
      {leader.extensions.map((e) => (
        <div key={e.id} className="request-item">
          <span className="badge ext-cho_duyet">Đề nghị gia hạn</span>
          <ExtensionItem e={e} showTask canDecide onChange={reload} />
        </div>
      ))}
      {leader.messages.map((m) => (
        <div key={m.id} className="request-item">
          <div className="row-between">
            <span>
              <span className="badge status-giao">Xin ý kiến</span> {m.message}
            </span>
            {m.task && (
              <Link to={`/viec/${m.task.id}`} className="btn btn-small">
                Xem và trả lời
              </Link>
            )}
          </div>
          <span className="muted small">{formatDateTime(m.createdAt)}</span>
        </div>
      ))}
    </>
  );
}

function Workload({ rows }) {
  if (!rows.length) return <Empty>Chưa có cán bộ trong phạm vi quản lý.</Empty>;
  return (
    <table className="kpi-table workload">
      <thead>
        <tr>
          <th>Họ tên</th>
          <th>Chờ nhận</th>
          <th>Đang làm</th>
          <th>Chờ duyệt</th>
          <th>Quá hạn</th>
          <th title="Hoàn thành trong tháng này">Xong tháng</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.userId}>
            <td>
              <Link to={`/viec?tab=tat-ca&assignee=${r.userId}`}>{r.name}</Link>
            </td>
            <td>{r.newTasks || <span className="muted">0</span>}</td>
            <td>{r.inProgress || <span className="muted">0</span>}</td>
            <td>{r.waitingReview || <span className="muted">0</span>}</td>
            <td className={r.overdue ? 'danger' : ''}>{r.overdue || <span className="muted">0</span>}</td>
            <td>{r.doneThisMonth || <span className="muted">0</span>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const list = (items, render, empty) => (items.length ? items.map(render) : <Empty>{empty}</Empty>);

/** Các thẻ "Cần xử lý" theo vai trò. Mỗi thẻ: key, nhãn, số, nội dung. */
function workTabs({ leader, mine, reload, hasMine }) {
  const pendingExt = new Set(mine.pendingExtensionTaskIds);
  const myNew = (t) => <NewTaskCard key={t.id} t={t} canExtend={!pendingExt.has(t.id)} onChanged={reload} />;
  const myLine = (t) => (
    <TaskLine
      key={t.id}
      t={t}
      who="creator"
      extra={t.status === 'tra_lai' ? <span className="danger small">Bị trả lại để chỉnh sửa – mở để xem ý kiến</span> : null}
    />
  );
  if (leader) {
    const requests = leader.declined.length + leader.extensions.length + leader.messages.length;
    return [
      {
        key: 'duyet',
        label: 'Chờ duyệt',
        count: leader.toReview.length,
        content: list(
          leader.toReview,
          (t) => <TaskLine key={t.id} t={t} extra={<span className="muted small">Báo cáo lúc {formatDateTime(t.lastChangeAt)}</span>} />,
          'Không có kết quả nào chờ phê duyệt.',
        ),
      },
      { key: 'de-nghi', label: 'Đề nghị', count: requests, content: <Requests leader={leader} reload={reload} /> },
      { key: 'qua-han', label: 'Quá hạn', count: leader.overdue.length, content: list(leader.overdue, (t) => <TaskLine key={t.id} t={t} />, 'Không có việc quá hạn.') },
      {
        key: 'van-ban',
        label: 'Văn bản',
        count: leader.documents.length,
        content: list(
          leader.documents,
          (doc) => (
            <Link key={doc.id} to={`/van-ban/${doc.id}`} className={`task-line ${doc.docStatus === 'qua_han' ? 'row-overdue' : ''}`}>
              <span className="cell-title">
                <strong>{docLabel(doc)}</strong>
                <span className="muted small">
                  {doc.issuer || 'Văn bản'} · Hạn {formatDate(doc.deadline)}
                </span>
                <Progress p={doc.progress} />
              </span>
              <DocStatus doc={doc} />
            </Link>
          ),
          'Chưa có văn bản đang xử lý.',
        ),
      },
      { key: 'theo-nguoi', label: 'Theo người', content: <Workload rows={leader.workload} /> },
      ...(leader.drafts.length ? [{ key: 'du-thao', label: 'Dự thảo', count: leader.drafts.length, content: leader.drafts.map((t) => <TaskLine key={t.id} t={t} />) }] : []),
      ...(hasMine
        ? [
            {
              key: 'cua-toi',
              label: 'Việc của tôi',
              count: mine.newTasks.length + mine.inProgress.length,
              content: (
                <>
                  {mine.newTasks.length > 0 && <div className="new-tasks">{mine.newTasks.map(myNew)}</div>}
                  {mine.inProgress.map(myLine)}
                </>
              ),
            },
          ]
        : []),
    ];
  }
  const attention = [...mine.overdue, ...mine.dueSoon.filter((t) => t.status !== 'giao')];
  return [
    {
      key: 'moi',
      label: 'Việc mới',
      count: mine.newTasks.length,
      content: mine.newTasks.length ? <div className="new-tasks">{mine.newTasks.map(myNew)}</div> : <Empty>Không có việc mới.</Empty>,
    },
    { key: 'chu-y', label: 'Cần chú ý', count: attention.length, content: list(attention, (t) => <TaskLine key={t.id} t={t} who="creator" />, 'Không có việc quá hạn hay sắp đến hạn.') },
    { key: 'dang-lam', label: 'Đang làm', count: mine.inProgress.length, content: list(mine.inProgress, myLine, 'Không có việc đang thực hiện.') },
    { key: 'cho-duyet', label: 'Chờ duyệt', count: mine.waitingReview.length, content: list(mine.waitingReview, (t) => <TaskLine key={t.id} t={t} who="creator" />, 'Không có việc chờ phê duyệt.') },
  ];
}

/**
 * Trang chủ gọn trong một màn hình (máy tính): ô số liệu; lịch tháng; việc của ngày đang chọn; các việc cần xử lý theo thẻ.
 * Các khung tự cuộn bên trong nên cả trang không phải cuộn.
 */
export default function Dashboard() {
  const { user, can } = useAuth();
  const d = useApi(() => api.get('/dashboard'), []);
  const team = can('xem_toan_phong');
  const today = todayKey();
  const [ym, setYm] = useState(today.slice(0, 7));
  const [selected, setSelected] = useState(today);
  const [person, setPerson] = useState(team ? '' : 'toi');
  const [tab, setTab] = useState(null);
  const days = monthDays(ym);
  const cal = useApi(
    () =>
      api.get(
        `/tasks${qs({
          from: days[0].key,
          to: days.at(-1).key,
          limit: 500,
          status: CAL_STATUSES,
          ...(person === 'toi' ? { assignee: user.id } : person ? { assignee: person } : {}),
        })}`,
      ),
    [ym, person],
  );
  const users = useApi(() => (team ? api.get('/users?scope=unit') : Promise.resolve({ items: [] })), [team]);
  const reloadAll = () => {
    d.reload();
    cal.reload();
  };
  useOnDataChange(reloadAll);
  const reload = () => {
    reloadAll();
    window.dispatchEvent(new Event('notifications:changed'));
  };

  if (d.loading && !d.data) return <Loading />;
  if (d.error) return <ErrorBox error={d.error} />;
  const { mine, leader, myKpi, teamKpi, period } = d.data;
  const hasMine = mine.newTasks.length + mine.inProgress.length + mine.waitingReview.length > 0;
  const tabs = workTabs({ leader, mine, reload, hasMine });
  const activeKey = tab && tabs.some((t) => t.key === tab) ? tab : (tabs.find((t) => t.count > 0) ?? tabs[0]).key;
  const active = tabs.find((t) => t.key === activeKey);
  const tile = (key) => ({ onClick: () => setTab(key), active: activeKey === key });

  const kpiPoints = leader ? teamKpi?.avgPoints : (myKpi?.totalPoints ?? null);
  const kpiTile = user?.unit?.kind === 'vien_chuc'
    ? { icon: IconChart, label: 'Đánh giá, xếp loại năm', value: '→', hint: 'phiếu đánh giá viên chức', to: '/kpi' }
    : {
    icon: IconChart,
    label: `Điểm ${period.label.toLowerCase()}`,
    value: kpiPoints == null ? '—' : `${num(kpiPoints)}/100`,
    hint: leader ? 'trung bình của phòng, tạm tính' : 'của tôi, tạm tính',
    to: leader ? `/kpi?period=quarter&value=${period.key}` : `/kpi?period=quarter&value=${period.key}&user=${user.id}`,
  };
  const requests = leader ? leader.declined.length + leader.extensions.length + leader.messages.length : 0;
  const stats = leader
    ? [
        { icon: IconInbox, label: 'Chờ phê duyệt', value: leader.toReview.length, tone: leader.toReview.length ? 'tone-warn' : '', ...tile('duyet') },
        { icon: IconExtension, label: 'Đề nghị chờ xử lý', value: requests, tone: requests ? 'tone-warn' : '', ...tile('de-nghi') },
        { icon: IconAlert, label: 'Quá hạn', value: leader.overdue.length, tone: leader.overdue.length ? 'tone-danger' : '', ...tile('qua-han') },
        { icon: IconTasks, label: 'Đang xử lý', value: leader.workload.reduce((s, r) => s + r.newTasks + r.inProgress, 0), ...tile('theo-nguoi') },
        kpiTile,
      ]
    : [
        { icon: IconDocument, label: 'Việc mới', value: mine.newTasks.length, tone: mine.newTasks.length ? 'tone-warn' : '', ...tile('moi') },
        { icon: IconAlert, label: 'Quá hạn', value: mine.overdue.length, tone: mine.overdue.length ? 'tone-danger' : '', ...tile('chu-y') },
        { icon: IconTasks, label: 'Đang làm', value: mine.inProgress.length, ...tile('dang-lam') },
        { icon: IconInbox, label: 'Chờ phê duyệt', value: mine.waitingReview.length, ...tile('cho-duyet') },
        kpiTile,
      ];

  const calTasks = cal.data?.items ?? [];
  const dayTasks = calTasks.filter((t) => dayKey(t.deadline) === selected);
  const staff = (users.data?.items ?? []).filter((u) => u.role !== 'admin' && u.active !== false && u.id !== user.id);

  return (
    <div className="dashboard dash-one">
      <div className="dash-head">
        <h1>
          Xin chào, {user.name} <span className="muted small">· {ROLE_LABELS[user.role]}</span>
        </h1>
        <div className="row" style={{ marginTop: 0 }}>
          {can('giao_viec') && (
            <Link to="/viec/moi" className="btn btn-small">
              <IconPlus size={16} />
              Giao việc lẻ
            </Link>
          )}
          {can('tu_ghi_nhan') && (
            <Link to="/viec/moi?self=1" className="btn btn-small">
              <IconPlus size={16} />
              Ghi nhận việc của tôi
            </Link>
          )}
          {can('giao_viec') && (
            <Link to="/danh-muc" className="btn btn-small">
              Giao từ danh mục
            </Link>
          )}
        </div>
      </div>

      <div className="stats compact">
        {stats.map((st) => (
          <Stat key={st.label} {...st} />
        ))}
      </div>

      <div className="dash-body">
        <section className="card dash-cal">
          <ErrorBox error={cal.error} />
          <MonthCalendar
            ym={ym}
            tasks={calTasks}
            selected={selected}
            onSelect={setSelected}
            onMonth={(next, day) => {
              setYm(next);
              setSelected(day);
            }}
            toolbar={
              team && (
                <select className="cal-person" value={person} onChange={(e) => setPerson(e.target.value)} aria-label="Xem lịch của">
                  <option value="">Cả phòng</option>
                  <option value="toi">Việc của tôi</option>
                  {staff.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              )
            }
          />
        </section>

        <div className="dash-side">
          <section className="card dash-panel" aria-live="polite">
            <div className="dash-panel-head">
              <h2>{dayTitle.format(new Date(`${selected}T00:00:00Z`)).replace(/^./, (c) => c.toUpperCase())}</h2>
              <span className="muted small">{dayTasks.length ? `${dayTasks.length} việc đến hạn` : 'không có việc đến hạn'}</span>
            </div>
            <div className="dash-panel-body">
              {dayTasks.length ? (
                dayTasks.map((t) => <TaskLine key={t.id} t={t} who={person === 'toi' || !team ? 'creator' : 'assignee'} />)
              ) : (
                <p className="muted small">Bấm một ngày trên lịch để xem các việc đến hạn ngày đó.</p>
              )}
            </div>
          </section>

          <section className="card dash-panel">
            <div className="tabs dash-tabs" role="tablist" aria-label="Việc cần xử lý">
              {tabs.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={t.key === activeKey}
                  className={`tab ${t.key === activeKey ? 'active' : ''}`}
                  onClick={() => setTab(t.key)}
                >
                  {t.label}
                  {t.count > 0 && <span className="count-pill">{t.count}</span>}
                </button>
              ))}
            </div>
            <div className="dash-panel-body" role="tabpanel">
              {active.content}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
