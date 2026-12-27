import { Link, useSearchParams } from 'react-router-dom';
import { qs } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { Empty, ErrorBox, Loading, useApi } from '../components/ui.jsx';
import { ACTIVE_STATUSES } from '../labels.js';
import { useOnDataChange } from '../live.js';
import { hasTopNav } from '../components/Layout.jsx';
import { StatsSwitch } from './Stats.jsx';
import { TaskItem } from './Tasks.jsx';

/** Các nhóm việc của một người; `count` là cột tương ứng do /api/stats/people trả về. */
const GROUPS = [
  { key: 'dang-lam', label: 'Đang làm', count: 'working', params: { status: ACTIVE_STATUSES.join(',') } },
  { key: 'cho-duyet', label: 'Chờ duyệt', count: 'waiting', params: { status: 'nop,de_nghi' } },
  { key: 'hoan-thanh', label: 'Đã hoàn thành', count: 'done', params: { status: 'hoan_thanh', viewed: '0', sort: '-completedAt' } },
];

function PersonTasks({ person, group, onGroup }) {
  const list = useApi(`/tasks${qs({ ...group.params, assignee: person.userId, limit: 500 })}`, { scope: `${person.userId}|${group.key}` });
  useOnDataChange(list.reload);
  return (
    <section>
      <div className="page-head">
        <div>
          <h2>{person.name}</h2>
          <p className="muted small">
            {person.position}
            {person.late > 0 && <span className="danger">{person.position ? ' · ' : ''}{person.late} việc trễ hạn, chưa xong</span>}
          </p>
        </div>
        <Link to={`/kpi${qs({ user: person.userId })}`} className="btn btn-small">
          Xem điểm đánh giá
        </Link>
      </div>
      <div className="tabs people-groups" role="group" aria-label="Nhóm việc">
        {GROUPS.map((g) => (
          <button key={g.key} type="button" className={`tab ${g.key === group.key ? 'active' : ''}`} aria-pressed={g.key === group.key} onClick={() => onGroup(g.key)}>
            {g.label} ({person[g.count]})
          </button>
        ))}
      </div>
      <ErrorBox error={list.error} />
      {list.loading && !list.data ? (
        <Loading />
      ) : list.data?.items.length ? (
        <ul className="task-list">
          {list.data.items.map((t) => (
            <li key={t.id}>
              <TaskItem t={t} />
            </li>
          ))}
        </ul>
      ) : (
        <Empty>Không có công việc nào.</Empty>
      )}
    </section>
  );
}

/** Thống kê → Quản lý cá nhân: số việc của từng người trong đơn vị, bấm vào để xem việc của người đó. */
export default function StatsPeople() {
  const { user, can } = useAuth();
  const [params, setParams] = useSearchParams();
  const people = useApi('/stats/people');
  useOnDataChange(people.reload);
  const items = people.data?.items ?? [];
  const person = items.find((p) => p.userId === params.get('nguoi'));
  const group = GROUPS.find((g) => g.key === params.get('nhom')) ?? GROUPS[0];
  const go = (nguoi, nhom) => setParams(nguoi ? { nguoi, ...(nhom ? { nhom } : {}) } : {});
  const nameOf = (p) => (p.userId === user.id ? `${p.name} (tôi)` : p.name);
  const cell = (p, g) => (p[g.count] ? <Link to={qs({ nguoi: p.userId, nhom: g.key })}>{p[g.count]}</Link> : <span className="muted">0</span>);

  return (
    <div>
      {!hasTopNav(user, can) && <StatsSwitch />}
      <div className="page-head">
        <h1>Quản lý cá nhân</h1>
      </div>
      <ErrorBox error={people.error} />
      {people.loading && !people.data ? (
        <Loading />
      ) : !items.length ? (
        <Empty>Chưa có cán bộ trong đơn vị.</Empty>
      ) : (
        <>
          <div className="chips people-chips" role="group" aria-label="Chọn cá nhân">
            <button type="button" className={`chip ${person ? '' : 'active'}`} aria-pressed={!person} onClick={() => go('')}>
              Tổng hợp
            </button>
            {items.map((p) => (
              <button key={p.userId} type="button" className={`chip ${person === p ? 'active' : ''}`} aria-pressed={person === p} onClick={() => go(p.userId)}>
                {nameOf(p)}
                <span className="chip-count">{p.working}</span>
              </button>
            ))}
          </div>
          {person ? (
            <PersonTasks person={person} group={group} onGroup={(k) => go(person.userId, k)} />
          ) : (
            <div className="table-wrap">
              <table className="data-table responsive people-table">
                <thead>
                  <tr>
                    <th>Họ tên</th>
                    <th className="num">Đang làm</th>
                    <th className="num">Trễ hạn, chưa xong</th>
                    <th className="num">Chờ duyệt</th>
                    <th className="num">Đã hoàn thành</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((p) => (
                    <tr key={p.userId}>
                      <td className="col-title">
                        <Link to={qs({ nguoi: p.userId })}>{nameOf(p)}</Link>
                      </td>
                      <td className="num" data-label="Đang làm">{cell(p, GROUPS[0])}</td>
                      <td className="num" data-label="Trễ hạn, chưa xong">{p.late ? <span className="danger">{p.late}</span> : <span className="muted">0</span>}</td>
                      <td className="num" data-label="Chờ duyệt">{cell(p, GROUPS[1])}</td>
                      <td className="num" data-label="Đã hoàn thành">{cell(p, GROUPS[2])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
