import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { Empty, ErrorBox, Loading, useApi } from '../components/ui.jsx';
import { COMPLEXITY_LABELS, formatDateTime } from '../labels.js';

export function ComplexityBadge({ level }) {
  if (!level) return <span className="badge outcome-chua_den_han">Chưa phân nhóm</span>;
  return (
    <span className={`badge complexity-${level}`} title={COMPLEXITY_LABELS[level]}>
      {level}
    </span>
  );
}

export default function Catalog() {
  const { isLeader } = useAuth();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') || '');
  const section = params.get('section') || '';
  const performer = params.get('performer') || '';
  const complexity = params.get('complexity') || '';

  const meta = useApi(() => api.get('/catalog/meta'), []);
  const list = useApi(
    () => api.get(`/catalog${qs({ q: params.get('q'), section, performer, complexity })}`),
    [params.toString()],
  );

  const update = (patch) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    setParams(next, { replace: true });
  };
  const filtered = Boolean(params.get('q') || section || performer || complexity);

  // Gom theo lĩnh vực, giữ đúng thứ tự trong file Excel.
  const groups = [];
  for (const item of list.data?.items ?? []) {
    const last = groups.at(-1);
    if (last && last.name === item.section) last.items.push(item);
    else groups.push({ name: item.section, items: [item] });
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Danh mục sản phẩm/công việc</h1>
          {meta.data?.sourceFile && (
            <p className="muted small">
              {meta.data.total} mục · nguồn: {meta.data.sourceFile} · nhập lúc {formatDateTime(meta.data.importedAt)}
            </p>
          )}
        </div>
      </div>

      <form
        className="filters"
        onSubmit={(e) => {
          e.preventDefault();
          update({ q: q.trim() });
        }}
      >
        <input type="search" placeholder="Tìm công việc, sản phẩm… (gõ không dấu cũng được)" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={section} onChange={(e) => update({ section: e.target.value })} aria-label="Lĩnh vực">
          <option value="">Mọi lĩnh vực</option>
          {meta.data?.sections.map((s) => (
            <option key={s.name} value={s.name}>
              {s.name} ({s.count})
            </option>
          ))}
        </select>
        <select value={performer} onChange={(e) => update({ performer: e.target.value })} aria-label="Người thực hiện">
          <option value="">Mọi người thực hiện</option>
          {meta.data?.performers.map((p) => (
            <option key={p.name} value={p.name}>
              {p.name} ({p.count})
            </option>
          ))}
        </select>
        <select value={complexity} onChange={(e) => update({ complexity: e.target.value })} aria-label="Mức độ phức tạp">
          <option value="">Mọi mức độ</option>
          {meta.data?.complexities.map((c) => (
            <option key={c.level ?? 'none'} value={c.level ?? 'none'}>
              {c.level ? `${c.level} – ${COMPLEXITY_LABELS[c.level]}` : 'Chưa phân nhóm'} ({c.count})
            </option>
          ))}
        </select>
        <button className="btn">Lọc</button>
        {filtered && (
          <button
            type="button"
            className="btn"
            onClick={() => {
              setQ('');
              setParams({}, { replace: true });
            }}
          >
            Bỏ lọc
          </button>
        )}
      </form>

      <ErrorBox error={meta.error || list.error} />
      {list.loading && !list.data ? (
        <Loading />
      ) : meta.data?.total === 0 ? (
        <Empty>
          Chưa có danh mục. Quản trị viên chạy lệnh <code>npm run import:catalog -- "file.xlsx"</code> trong thư mục backend để nhập.
        </Empty>
      ) : groups.length ? (
        <>
          {filtered && <p className="muted small">Tìm thấy {list.data.total} mục.</p>}
          {groups.map((g) => (
            <section key={g.name} className="card catalog-group">
              <h2>
                {g.name || 'Chưa xếp lĩnh vực'} <span className="muted small">({g.items.length})</span>
              </h2>
              <ul className="catalog-list">
                {g.items.map((it, i) => (
                  <li key={it.id}>
                    {(i === 0 || g.items[i - 1].task !== it.task) && it.task && <div className="catalog-task">{it.task}</div>}
                    <div className="catalog-item">
                      <div className="catalog-main">
                        <strong>{it.detail}</strong>
                        {it.output && <span className="small">Sản phẩm: {it.output}</span>}
                        <span className="muted small">
                          {[it.frequency, it.timeRange, it.performer].filter(Boolean).join(' · ')}
                        </span>
                      </div>
                      <div className="catalog-side">
                        <ComplexityBadge level={it.complexity} />
                        {isLeader && (
                          <Link className="btn btn-small" to={`/viec/moi?catalog=${it.id}`}>
                            Giao việc
                          </Link>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      ) : (
        <Empty>Không có mục nào khớp bộ lọc.</Empty>
      )}
    </div>
  );
}
