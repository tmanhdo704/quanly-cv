import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, qs } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import MonthCalendar, { dayKey, monthDays, todayKey } from '../components/MonthCalendar.jsx';
import { RespondButtons } from '../components/TaskActions.jsx';
import { Empty, ErrorBox, Loading, useApi } from '../components/ui.jsx';
import { daysUntil, levelOf, formatDate, formatDateTime, num, PRIORITY_LABELS, STATUS_LABELS } from '../labels.js';
import { ExtensionItem } from './TaskDetail.jsx';
import { docLabel, DocStatus, Progress } from './Documents.jsx';
import { useOnDataChange } from '../live.js';
import { hasSideAction } from '../components/Layout.jsx';
import { IconNext, IconPlus } from '../components/icons.jsx';

const dayTitle = new Intl.DateTimeFormat('vi-VN', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'numeric' });
const CAL_STATUSES = 'tao,giao,tu_choi,nhan,dang_lam,nop,tra_lai,hoan_thanh';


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

/** Một dòng việc (cùng kiểu với trang Công việc): chấm trạng thái, tên việc, dòng phụ, nhãn trạng thái. */
function TaskLine({ t, who = 'assignee', extra }) {
  const doc = t.document ? `Văn bản ${t.document.number || t.document.summary}` : null;
  return (
    <Link to={`/viec/${t.id}`} className="task-item">
      <span className={`task-dot status-${t.status} ${t.isOverdue ? 'overdue' : ''}`} aria-hidden="true" />
      <span className="task-main">
        <span className="task-name">{t.title}</span>
        <span className="task-meta">
          <span>{who === 'assignee' ? (t.assignee?.name ?? 'Chưa phân công') : `Người giao: ${t.createdBy?.name ?? '—'}`}</span>
          <DueText task={t} />
          {doc && <span>{doc}</span>}
          {/* Khung trang chủ hẹp: trạng thái ghi bằng chữ trong dòng phụ thay cho nhãn bên phải. */}
          <span className="task-status">{STATUS_LABELS[t.status] ?? t.status}</span>
        </span>
        {extra}
      </span>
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
      <div className="task-meta">
        <span>Người giao: {t.createdBy?.name}</span>
        <DueText task={t} />
        <span>Mức {levelOf(t)}</span>
        {t.catalog?.section && <span>{t.catalog.section}</span>}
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

/** Vòng tiến độ (thang 100) kiểu đồng hồ: số ở giữa, cung màu theo giá trị. */
function Ring({ value, size = 64 }) {
  const r = (size - 8) / 2;
  const c = 2 * Math.PI * r;
  const v = value == null ? 0 : Math.max(0, Math.min(100, value));
  return (
    <svg className="ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={r} className="ring-track" />
      {v > 0 && (
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        className="ring-fill"
        strokeDasharray={`${(c * v) / 100} ${c}`}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
      )}
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" className="ring-text">
        {value == null ? '—' : num(Math.round(value))}
      </text>
    </svg>
  );
}

/**
 * Thẻ tóm tắt đầu trang chủ: một câu "còn bao nhiêu việc" + các con số cần chú ý (bấm để mở thẻ tương ứng bên dưới),
 * kèm vòng điểm quý. Thay cho hàng ô số liệu cũ (trùng với các thẻ bên dưới).
 */
function Summary({ leader, mine, kpi, onTab }) {
  let title;
  let parts;
  if (leader) {
    const requests = leader.declined.length + leader.extensions.length + leader.messages.length;
    const pending = leader.toReview.length + requests;
    const working = leader.workload.reduce((s, r) => s + r.newTasks + r.inProgress, 0);
    title = pending ? `Có ${pending} việc chờ anh/chị xử lý` : 'Không có việc nào chờ xử lý';
    parts = [
      { n: leader.toReview.length, text: 'chờ phê duyệt', tab: 'duyet' },
      { n: requests, text: 'đề nghị', tab: 'de-nghi' },
      { n: leader.overdue.length, text: 'quá hạn', tab: 'qua-han', tone: 'danger' },
      { n: working, text: 'đang thực hiện', tab: 'theo-nguoi', always: true },
    ];
  } else {
    const todo = mine.newTasks.length + mine.inProgress.length;
    const open = [...mine.newTasks, ...mine.inProgress].filter((t) => !t.isOverdue && t.deadline);
    const next = open.sort((a, b) => new Date(a.deadline) - new Date(b.deadline))[0];
    title = todo ? `Còn ${todo} việc cần làm` : 'Không còn việc nào cần làm';
    parts = [
      { n: mine.newTasks.length, text: 'việc mới chờ nhận', tab: 'moi' },
      { n: mine.overdue.length, text: 'quá hạn', tab: 'chu-y', tone: 'danger' },
      { n: mine.waitingReview.length, text: 'chờ phê duyệt', tab: 'cho-duyet' },
      ...(next ? [{ label: `việc gần nhất hạn ${formatDate(next.deadline)}`, tab: daysUntil(next.deadline) <= 2 ? 'chu-y' : 'dang-lam' }] : []),
    ];
  }
  const shown = parts.filter((p) => p.label || p.n || p.always);
  return (
    <section className="summary card" aria-label="Tóm tắt">
      {kpi && (
        <Link to={kpi.to} className="summary-ring" title={`${kpi.label} (${kpi.hint}), thang 100. Bấm để xem chi tiết.`}>
          <Ring value={kpi.points} />
          <span className="summary-ring-label">
            {kpi.label}
            <span className="muted">{kpi.hint}</span>
          </span>
        </Link>
      )}
      <div className="summary-text">
        <h2>{title}</h2>
        {shown.length > 0 && (
          <p className="summary-parts">
            {shown.map((p) => (
              <button key={p.tab + (p.text ?? p.label)} type="button" className={`link ${p.tone && p.n ? p.tone : ''}`} onClick={() => onTab(p.tab)}>
                {p.label ?? `${p.n} ${p.text}`}
              </button>
            ))}
          </p>
        )}
      </div>
      {!kpi && (
        <Link to="/kpi" className="more-link summary-more">
          Đánh giá, xếp loại năm
          <IconNext size={16} />
        </Link>
      )}
    </section>
  );
}

const list = (items, render, empty) => (items.length ? items.map(render) : <Empty>{empty}</Empty>);

/** Các thẻ "Cần xử lý" theo vai trò. Mỗi thẻ: key, nhãn, số, nội dung. */
/** Dự thảo trên DNIS mà phần mềm chưa chắc thuộc việc nào: lãnh đạo chọn một lần. */
function DraftInbox({ items, reload }) {
  const [pick, setPick] = useState({});
  const [busy, setBusy] = useState('');
  const [error, setError] = useState(null);
  const send = async (d, body) => {
    setBusy(d.id);
    setError(null);
    try {
      await api.post(`/dnis-drafts/${d.id}/link`, body);
      reload();
    } catch (e) {
      setError(e);
    } finally {
      setBusy('');
    }
  };
  return (
    <>
      <p className="muted small">Dự thảo trình trên DNIS mà phần mềm chưa biết thuộc việc nào. Chọn việc để phần mềm tự ghi các lần trình, bị trả, duyệt.</p>
      <ErrorBox error={error} />
      {items.map((d) => (
        <div key={d.id} className="task-item">
          <span className="task-main">
            <span className="task-name">{[d.number, d.summary].filter(Boolean).join(' – ') || 'Dự thảo'}</span>
            <span className="task-meta">
              <span>Người soạn: {d.author}</span>
              <span>{d.linkNote}</span>
            </span>
            <span className="row" style={{ marginTop: 6 }}>
              {d.candidates.length > 0 && (
                <>
                  <select value={pick[d.id] ?? d.candidates[0].id} onChange={(e) => setPick({ ...pick, [d.id]: e.target.value })} aria-label="Thuộc công việc">
                    {d.candidates.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                  <button type="button" className="btn btn-small btn-primary" disabled={busy === d.id} onClick={() => send(d, { task: pick[d.id] ?? d.candidates[0].id })}>
                    Gắn
                  </button>
                </>
              )}
              <button type="button" className={`btn btn-small ${d.candidates.length ? '' : 'btn-primary'}`} disabled={busy === d.id} onClick={() => send(d, { advice: true })} title="Không thuộc việc nào được giao: tạo việc Tham mưu (điểm cộng)">
                Là tham mưu
              </button>
              <button type="button" className="btn btn-small" disabled={busy === d.id} onClick={() => send(d, { ignore: true })}>
                Không theo dõi
              </button>
            </span>
          </span>
        </div>
      ))}
    </>
  );
}

function workTabs({ leader, mine, reload, hasMine, drafts = [] }) {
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
        label: 'Văn bản đến',
        count: leader.documents.length,
        content: list(
          leader.documents,
          (doc) => (
            <Link key={doc.id} to={`/van-ban/${doc.id}`} className="task-item">
              <span className="task-main">
                <span className="task-name">{docLabel(doc)}</span>
                <span className="task-meta">
                  <span>{doc.issuer || 'Văn bản'}</span>
                  <span>Hạn {formatDate(doc.deadline)}</span>
                </span>
                <Progress p={doc.progress} />
              </span>
              <DocStatus doc={doc} />
            </Link>
          ),
          'Không có văn bản chờ xử lý hoặc đang xử lý.',
        ),
      },
      ...(drafts.length ? [{ key: 'du-thao-dnis', label: 'Dự thảo chờ gắn', count: drafts.length, content: <DraftInbox items={drafts} reload={reload} /> }] : []),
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
  const leaderView = can('nhap_van_ban') || can('phe_duyet');
  const drafts = useApi(() => (leaderView ? api.get('/dnis-drafts') : Promise.resolve({ items: [] })), [leaderView]);
  const reloadAll = () => {
    d.reload();
    cal.reload();
    drafts.reload();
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
  const tabs = workTabs({ leader, mine, reload, hasMine, drafts: drafts.data?.items ?? [] });
  const activeKey = tab && tabs.some((t) => t.key === tab) ? tab : (tabs.find((t) => t.count > 0) ?? tabs[0]).key;
  const active = tabs.find((t) => t.key === activeKey);

  const kpi = user?.unit?.kind === 'vien_chuc'
    ? null
    : {
        points: leader ? teamKpi?.avgPoints : (myKpi?.totalPoints ?? null),
        label: `Điểm ${period.label.toLowerCase()}`,
        hint: leader ? 'trung bình của phòng' : 'của tôi',
        to: leader ? `/kpi?period=quarter&value=${period.key}` : `/kpi?period=quarter&value=${period.key}&user=${user.id}`,
      };

  const calTasks = cal.data?.items ?? [];
  const dayTasks = calTasks.filter((t) => dayKey(t.deadline) === selected);
  const staff = (users.data?.items ?? []).filter((u) => u.role !== 'admin' && u.active !== false && u.id !== user.id);

  return (
    <div className="dashboard dash-one">
      <div className="dash-head">
        <h1>Xin chào, {user.name}</h1>
        <div className="row" style={{ marginTop: 0 }}>
          {can('giao_viec') && (
            <Link to="/viec/moi" className="btn btn-small">
              <IconPlus size={16} />
              Giao việc lẻ
            </Link>
          )}
          {/* Menu trái đã có nút "Ghi nhận việc" (chuyên viên): không lặp lại ở đây. */}
          {can('tu_ghi_nhan') && !hasSideAction(can) && (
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

      <Summary leader={leader} mine={mine} kpi={kpi} onTab={setTab} />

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
