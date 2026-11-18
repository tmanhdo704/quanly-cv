import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { RespondButtons } from '../components/TaskActions.jsx';
import { Empty, ErrorBox, Loading, StatusBadge, useApi } from '../components/ui.jsx';
import {
  daysUntil,
  levelOf,
  formatDate,
  formatDateTime,
  num,
  percent,
  PRIORITY_LABELS,
  ROLE_LABELS,
} from '../labels.js';
import { ExtensionItem } from './TaskDetail.jsx';
import { docLabel, DocStatus, Progress } from './Documents.jsx';
import { useOnDataChange } from '../live.js';
import { IconAlert, IconDocument, IconDone, IconExtension, IconInbox, IconNext, IconPlus, IconTasks } from '../components/icons.jsx';

const todayLabel = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  weekday: 'long',
  day: 'numeric',
  month: 'numeric',
  year: 'numeric',
});


export function Stat({ label, value, to, tone, hint, icon: Icon }) {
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

function Section({ title, count, action, children, tone }) {
  return (
    <section className={`card dash-section ${tone ?? ''}`}>
      <div className="row-between dash-section-head">
        <h2>
          {title} {count != null && <span className="count-pill">{count}</span>}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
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

function MyWork({ mine, reload, compactTitle }) {
  const pendingExt = new Set(mine.pendingExtensionTaskIds);
  const attention = [...mine.overdue, ...mine.dueSoon.filter((t) => t.status !== 'giao')];
  return (
    <>
      <Section
        title={compactTitle ? 'Việc tôi mới được giao' : 'Việc mới được giao – cần tiếp nhận'}
        count={mine.newTasks.length}
        tone={mine.newTasks.length ? 'highlight' : ''}
      >
        {mine.newTasks.length ? (
          <div className="new-tasks">
            {mine.newTasks.map((t) => (
              <NewTaskCard key={t.id} t={t} canExtend={!pendingExt.has(t.id)} onChanged={reload} />
            ))}
          </div>
        ) : (
          <Empty>Không có việc mới. Khi được giao việc, công việc sẽ hiện ở đây để đồng chí tiếp nhận, từ chối hoặc gửi đề nghị.</Empty>
        )}
      </Section>

      {attention.length > 0 && (
        <Section title="Cần chú ý: quá hạn, sắp đến hạn" count={attention.length} tone="warn-section">
          {attention.map((t) => (
            <TaskLine key={t.id} t={t} who="creator" />
          ))}
        </Section>
      )}

      <Section title="Đang thực hiện" count={mine.inProgress.length} action={<Link to="/viec" className="more-link">Xem tất cả <IconNext size={16} /></Link>}>
        {mine.inProgress.length ? (
          mine.inProgress.map((t) => (
            <TaskLine
              key={t.id}
              t={t}
              who="creator"
              extra={t.status === 'tra_lai' ? <span className="danger small">Bị trả lại để chỉnh sửa – mở để xem ý kiến và báo cáo lại</span> : null}
            />
          ))
        ) : (
          <Empty>Không có công việc đang thực hiện.</Empty>
        )}
      </Section>

      {mine.waitingReview.length > 0 && (
        <Section title="Đã báo cáo kết quả, chờ phê duyệt" count={mine.waitingReview.length}>
          {mine.waitingReview.map((t) => (
            <TaskLine key={t.id} t={t} who="creator" />
          ))}
        </Section>
      )}
    </>
  );
}

function LeaderWork({ leader, reload }) {
  const requests = leader.declined.length + leader.extensions.length + leader.messages.length;
  return (
    <>
      <Section
        title="Văn bản đang xử lý"
        count={leader.documents.length}
        action={
          <Link to="/van-ban" className="more-link">
            Tất cả văn bản <IconNext size={16} />
          </Link>
        }
      >
        {leader.documents.length ? (
          leader.documents.map((doc) => (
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
          ))
        ) : (
          <Empty>
            Chưa có văn bản đang xử lý. Bấm <strong>Nhập văn bản đến</strong> để chia việc theo văn bản.
          </Empty>
        )}
      </Section>

      <Section title="Kết quả chờ phê duyệt" count={leader.toReview.length} tone={leader.toReview.length ? 'highlight' : ''}>
        {leader.toReview.length ? (
          leader.toReview.map((t) => (
            <TaskLine key={t.id} t={t} extra={<span className="muted small">Báo cáo lúc {formatDateTime(t.lastChangeAt)}</span>} />
          ))
        ) : (
          <Empty>Không có kết quả nào chờ phê duyệt.</Empty>
        )}
      </Section>

      <Section title="Đề nghị của người thực hiện" count={requests}>
        {requests === 0 && <Empty>Không có đề nghị nào.</Empty>}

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
      </Section>

      {leader.overdue.length > 0 && (
        <Section title="Công việc quá hạn" count={leader.overdue.length} tone="warn-section" action={<Link to="/viec?tab=qua-han" className="more-link">Xem tất cả <IconNext size={16} /></Link>}>
          {leader.overdue.slice(0, 8).map((t) => (
            <TaskLine key={t.id} t={t} />
          ))}
        </Section>
      )}

      <Section title="Tình hình thực hiện theo người" action={<Link to="/kpi" className="more-link">Xem đánh giá KPI <IconNext size={16} /></Link>}>
        {leader.workload.length ? (
          <div className="table-wrap">
            <table className="kpi-table workload">
              <thead>
                <tr>
                  <th>Họ tên</th>
                  <th>Chờ nhận</th>
                  <th>Đang làm</th>
                  <th>Chờ duyệt</th>
                  <th>Quá hạn</th>
                  <th title="Hoàn thành trong tháng này">Xong tháng này</th>
                </tr>
              </thead>
              <tbody>
                {leader.workload.map((r) => (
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
          </div>
        ) : (
          <Empty>Chưa có cán bộ trong phạm vi quản lý.</Empty>
        )}
      </Section>

      {leader.drafts.length > 0 && (
        <Section title="Dự thảo chưa giao" count={leader.drafts.length}>
          {leader.drafts.map((t) => (
            <TaskLine key={t.id} t={t} />
          ))}
        </Section>
      )}
    </>
  );
}

function KpiCard({ title, k, to, team = false }) {
  const points = team ? k?.avgPoints : k?.counted > 0 ? k.officialPoints : null;
  return (
    <section className="card dash-kpi">
      <div className="row-between">
        <h2>{title}</h2>
        <Link to={to} className="more-link">
          Chi tiết <IconNext size={16} />
        </Link>
      </div>
      {k && (k.total > 0 || k.people) ? (
        <>
          <div className="kpi-big">
            {points == null ? '—' : num(points)}
            {points != null && <small className="muted">/70</small>}
          </div>
          <div className="muted small">
            {points == null
              ? 'chưa có việc đến hạn hoặc hoàn thành để chấm điểm'
              : team
                ? `điểm trung bình của ${k.scoredPeople} chuyên viên`
                : 'điểm kết quả nhiệm vụ (tạm tính)'}
          </div>
          {points != null && (
            <span className="meter wide" aria-hidden="true">
              <span style={{ width: `${(points / 70) * 100}%` }} />
            </span>
          )}
          <dl className="kpi-mini">
            <div>
              <dt>Số công việc</dt>
              <dd>{k.total}</dd>
            </div>
            <div>
              <dt>Đúng hạn</dt>
              <dd>
                {k.onTime}
                {k.onTimeRate != null && <span className="muted small"> ({percent(k.onTimeRate)})</span>}
              </dd>
            </div>
            <div>
              <dt>Trễ / quá hạn</dt>
              <dd className={k.late + k.overdue ? 'danger' : ''}>{k.late + k.overdue}</dd>
            </div>
            <div>
              <dt>Lần trả lại</dt>
              <dd>{k.returns}</dd>
            </div>
          </dl>
        </>
      ) : (
        <p className="muted small">Chưa có việc nào đến hạn trong tháng.</p>
      )}
    </section>
  );
}

function Notifications({ items }) {
  const navigate = useNavigate();
  return (
    <section className="card">
      <div className="row-between">
        <h2>Thông báo mới</h2>
        <Link to="/thong-bao" className="more-link">
          Tất cả <IconNext size={16} />
        </Link>
      </div>
      {items.length ? (
        <ul className="dash-notes">
          {items.map((n) => (
            <li key={n.id}>
              <button
                className={`notif ${n.read ? '' : 'unread'} type-${n.type}`}
                onClick={async () => {
                  if (!n.read) await api.post(`/notifications/${n.id}/read`).catch(() => {});
                  window.dispatchEvent(new Event('notifications:changed'));
                  if (n.task) navigate(`/viec/${n.task.id}`);
                }}
              >
                <span>{n.message}</span>
                <span className="muted small">{formatDateTime(n.createdAt)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">Chưa có thông báo.</p>
      )}
    </section>
  );
}

/** Gợi ý xem hướng dẫn cho người mới; ẩn đi được (nhớ trong trình duyệt). */
function WelcomeTip() {
  const KEY = 'qlcv.hideGuideTip';
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(KEY) === '1';
    } catch {
      return false;
    }
  });
  if (hidden) return null;
  return (
    <div className="alert alert-info welcome-tip">
      <span>
        Lần đầu sử dụng? Xem <Link to="/huong-dan">Hướng dẫn sử dụng</Link> để biết cách tiếp nhận, báo cáo kết quả và theo dõi công việc.
      </span>
      <button
        className="btn btn-small"
        onClick={() => {
          try {
            localStorage.setItem(KEY, '1');
          } catch {
            /* trình duyệt chặn lưu trữ: chỉ ẩn trong lần này */
          }
          setHidden(true);
        }}
      >
        Đã hiểu, ẩn gợi ý
      </button>
    </div>
  );
}

export default function Dashboard() {
  const { user, isLeader, can } = useAuth();
  const d = useApi(() => api.get('/dashboard'), []);
  useOnDataChange(d.reload);
  const reload = () => {
    d.reload();
    window.dispatchEvent(new Event('notifications:changed'));
  };


  if (d.loading && !d.data) return <Loading />;
  if (d.error) return <ErrorBox error={d.error} />;
  const { mine, leader, myKpi, teamKpi, notifications, period } = d.data;
  const hasMine = mine.newTasks.length + mine.inProgress.length + mine.waitingReview.length > 0;

  const stats = leader
    ? [
        { icon: IconInbox, label: 'Kết quả chờ phê duyệt', value: leader.toReview.length, to: '/viec?tab=cho-duyet', tone: leader.toReview.length ? 'tone-warn' : '' },
        {
          icon: IconExtension,
          label: 'Đề nghị chờ xử lý',
          value: leader.declined.length + leader.extensions.length + leader.messages.length,
          hint: `${leader.declined.length} từ chối tiếp nhận · ${leader.extensions.length} gia hạn`,
          tone: leader.declined.length + leader.extensions.length ? 'tone-warn' : '',
        },
        { icon: IconAlert, label: 'Công việc quá hạn', value: leader.overdue.length, to: '/viec?tab=qua-han', tone: leader.overdue.length ? 'tone-danger' : '' },
        { icon: IconTasks, label: 'Đang xử lý', hint: 'gồm cả việc chờ tiếp nhận', value: leader.workload.reduce((s, r) => s + r.newTasks + r.inProgress, 0), to: '/viec' },
        { icon: IconDone, label: 'Hoàn thành tháng này', value: leader.workload.reduce((s, r) => s + r.doneThisMonth, 0), tone: 'tone-ok' },
      ]
    : [
        { icon: IconDocument, label: 'Việc mới chờ tiếp nhận', value: mine.newTasks.length, tone: mine.newTasks.length ? 'tone-warn' : '' },
        { icon: IconTasks, label: 'Đang thực hiện', value: mine.inProgress.length, to: '/viec' },
        { icon: IconAlert, label: 'Quá hạn', value: mine.overdue.length, tone: mine.overdue.length ? 'tone-danger' : '' },
        { icon: IconInbox, label: 'Chờ phê duyệt', value: mine.waitingReview.length, to: '/viec?tab=cho-duyet' },
        { icon: IconDone, label: 'Hoàn thành tháng này', value: mine.completedThisMonth, tone: 'tone-ok' },
      ];

  return (
    <div className="dashboard">
      <div className="page-head">
        <div>
          <h1>Xin chào, {user.name}</h1>
          <p className="muted small">
            {ROLE_LABELS[user.role]} · {todayLabel.format(new Date())}
          </p>
        </div>
        <div className="row" style={{ marginTop: 0 }}>
          {can('giao_viec') && (
            <Link to="/viec/moi" className="btn">
              <IconPlus size={16} />
              Giao việc lẻ
            </Link>
          )}
          {can('tu_ghi_nhan') && (
            <Link to="/viec/moi?self=1" className="btn">
              <IconPlus size={16} />
              Ghi nhận việc của tôi
            </Link>
          )}
          {can('giao_viec') && (
            <Link to="/danh-muc" className="btn">
              Giao từ danh mục
            </Link>
          )}
        </div>
      </div>

      <WelcomeTip />

      <div className="stats">
        {stats.map((s) => (
          <Stat key={s.label} {...s} />
        ))}
      </div>

      <div className="dash-grid">
        <div className="dash-main">
          {leader ? <LeaderWork leader={leader} reload={reload} /> : <MyWork mine={mine} reload={reload} />}
          {leader && hasMine && <MyWork mine={mine} reload={reload} compactTitle />}
        </div>
        <aside className="dash-aside">
          {leader && <KpiCard title={`KPI của phòng · ${period.label}`} k={teamKpi} team to={`/kpi?period=month&value=${period.key}`} />}
          {(!leader || myKpi?.total > 0) && (
            <KpiCard title={`KPI của tôi · ${period.label}`} k={myKpi} to={`/kpi?period=month&value=${period.key}&user=${user.id}`} />
          )}
          <Notifications items={notifications} />
        </aside>
      </div>
    </div>
  );
}
