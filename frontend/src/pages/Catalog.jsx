import { useMemo, useState } from 'react';
import { Link, NavLink, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { Empty, ErrorBox, Field, Loading, Modal, useAction, useApi } from '../components/ui.jsx';
import { coefOf, COMPLEXITY_LABELS, formatDateTime, LEVEL_MAX_POINTS, num, catalogName } from '../labels.js';
import { IconEdit, IconPlus } from '../components/icons.jsx';

/** Thẻ chuyển giữa danh mục của phòng và khung vị trí việc làm (tham khảo). */
export function CatalogTabs() {
  const tabs = [
    ['/danh-muc', 'Danh mục sản phẩm/công việc'],
    ['/danh-muc/vi-tri', 'Khung vị trí việc làm'],
  ];
  return (
    <nav className="tabs" aria-label="Danh mục">
      {tabs.map(([to, label]) => (
        <NavLink key={to} to={to} end className={({ isActive }) => `tab ${isActive ? 'active' : ''}`}>
          {label}
        </NavLink>
      ))}
    </nav>
  );
}

export function ComplexityBadge({ level }) {
  if (!level) return <span className="badge outcome-chua_den_han">Chưa phân nhóm</span>;
  return (
    <span className={`badge complexity-${level}`} title={COMPLEXITY_LABELS[level]}>
      {level}
    </span>
  );
}

/** "Từ 480ph đến dưới 960ph ( 1 - 2 ngày)" → "1–2 ngày" cho dòng tóm tắt. */
function shortTime(t) {
  const m = t?.match(/\(([^)]+)\)/);
  return m ? m[1].trim().replace(/\s*-\s*/, '–') : t;
}

/** "Nội vụ: Cải cách hành chính" → nhóm "Nội vụ", mảng "Cải cách hành chính". Lĩnh vực không có dấu ":" là một nhóm riêng. */
const splitSection = (name) => {
  const i = (name ?? '').indexOf(': ');
  return i > 0 ? { group: name.slice(0, i), sub: name.slice(i + 2) } : { group: name ?? '', sub: null };
};

/** Chọn lĩnh vực bằng các nút hiện sẵn: hàng nhóm lĩnh vực, bấm nhóm có nhiều mảng thì hiện thêm hàng mảng con. */
function SectionPicker({ sections, total, group, section, onChange }) {
  const groups = [];
  for (const s of sections) {
    const { group: g, sub } = splitSection(s.name);
    let x = groups.find((y) => y.name === g);
    if (!x) groups.push((x = { name: g, count: 0, subs: [] }));
    x.count += s.count;
    if (sub) x.subs.push({ ...s, sub });
  }
  const activeGroup = group || (section ? splitSection(section).group : '');
  const current = groups.find((g) => g.name === activeGroup);
  const Chip = ({ active, onClick, children }) => (
    <button type="button" className={`chip ${active ? 'active' : ''}`} aria-pressed={active} onClick={onClick}>
      {children}
    </button>
  );
  return (
    <div className="section-picker" role="group" aria-label="Lĩnh vực">
      <div className="chips">
        <Chip active={!activeGroup} onClick={() => onChange({ group: '', section: '' })}>
          Tất cả <span className="chip-count">{total}</span>
        </Chip>
        {groups.map((g) => (
          <Chip
            key={g.name}
            active={activeGroup === g.name}
            onClick={() => onChange(g.subs.length ? { group: g.name, section: '' } : { group: '', section: g.name })}
          >
            {g.name || 'Chưa xếp lĩnh vực'} <span className="chip-count">{g.count}</span>
          </Chip>
        ))}
      </div>
      {current?.subs.length > 0 && (
        <div className="chips chips-sub">
          <Chip active={!section} onClick={() => onChange({ group: current.name, section: '' })}>
            Tất cả {current.name}
          </Chip>
          {current.subs.map((s) => (
            <Chip key={s.name} active={section === s.name} onClick={() => onChange({ group: '', section: s.name })}>
              {s.sub} <span className="chip-count">{s.count}</span>
            </Chip>
          ))}
        </div>
      )}
    </div>
  );
}

const FREQUENCY_SUGGESTIONS = ['1 lần/năm', '2 lần/năm', '4 lần/năm', '1 lần/tháng', '2 lần/tháng', '1 lần/tuần', 'Theo yêu cầu', 'Theo tình hình thực tế'];

/** Form thêm/sửa một mục danh mục (trưởng phòng). */
function CatalogForm({ initial, meta, allItems, onClose, onSaved }) {
  const isNew = !initial?.id;
  const users = useApi(() => api.get('/users?scope=unit'), []);
  const [form, setForm] = useState({
    section: initial?.section ?? '',
    task: initial?.task ?? '',
    detail: initial?.detail ?? '',
    output: initial?.output ?? '',
    frequency: initial?.frequency ?? '',
    performerNames: initial?.performerNames ?? [],
    complexity: initial?.complexity ?? '',
    points: initial?.points ?? '',
    ref2935: initial?.ref2935 ?? '',
    note: initial?.note ?? '',
    timeRange: initial?.timeRange ?? '',
  });
  const { busy, error, run } = useAction();
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  // Gợi ý nhiệm vụ theo lĩnh vực đang chọn.
  const taskOptions = useMemo(
    () => [...new Set(allItems.filter((i) => i.section === form.section && i.task).map((i) => i.task))],
    [allItems, form.section],
  );
  // Người thực hiện: tài khoản đang hoạt động (trừ trưởng phòng) + tên đang có trong mục nhưng chưa có tài khoản.
  const staffNames = (users.data?.items ?? []).filter((u) => u.role !== 'admin' && u.active !== false).map((u) => u.name);
  const performerOptions = [...new Set([...staffNames, ...form.performerNames])].sort((a, b) => a.localeCompare(b, 'vi'));
  const togglePerformer = (name) =>
    setForm({
      ...form,
      performerNames: form.performerNames.includes(name) ? form.performerNames.filter((n) => n !== name) : [...form.performerNames, name],
    });
  const timeOptions = meta.timeRanges.map((t) => t.label);
  const legacyTime = form.timeRange && !timeOptions.includes(form.timeRange) ? form.timeRange : null;

  const submit = (e) => {
    e.preventDefault();
    const body = { ...form, complexity: form.complexity || null, points: form.points === '' ? null : Number(form.points) };
    run(async () => {
      if (isNew) await api.post('/catalog', body);
      else await api.patch(`/catalog/${initial.id}`, body);
      onSaved();
      onClose();
    });
  };
  const remove = () =>
    window.confirm(`Xoá mục "${catalogName(initial)}" khỏi danh mục?\nCông việc đã giao từ mục này không bị ảnh hưởng.`) &&
    run(async () => {
      await api.del(`/catalog/${initial.id}`);
      onSaved();
      onClose();
    });

  return (
    <Modal title={isNew ? 'Thêm mục danh mục' : 'Sửa mục danh mục'} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        <Field label="Lĩnh vực *" hint="Chọn lĩnh vực có sẵn hoặc gõ tên lĩnh vực mới.">
          <input list="dm-sections" value={form.section} onChange={set('section')} required />
          <datalist id="dm-sections">
            {meta.sections.map((s) => (
              <option key={s.name} value={s.name} />
            ))}
          </datalist>
        </Field>
        <Field label="Nhiệm vụ" hint="Nhóm các công việc cùng một nhiệm vụ.">
          <input list="dm-tasks" value={form.task} onChange={set('task')} />
          <datalist id="dm-tasks">
            {taskOptions.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </Field>
        <Field label={form.task.trim() ? 'Công việc chi tiết' : 'Công việc chi tiết *'} hint={form.task.trim() ? 'Bỏ trống thì dùng tên nhiệm vụ.' : undefined}>
          <textarea rows={2} value={form.detail} onChange={set('detail')} required={!form.task.trim()} />
        </Field>
        <Field label="Sản phẩm đầu ra">
          <input value={form.output} onChange={set('output')} />
        </Field>
        <div className="grid-2">
          <Field label="Tần suất">
            <input list="dm-freq" value={form.frequency} onChange={set('frequency')} placeholder="Ví dụ: 2 lần/tháng" />
            <datalist id="dm-freq">
              {FREQUENCY_SUGGESTIONS.map((f) => (
                <option key={f} value={f} />
              ))}
            </datalist>
          </Field>
          <Field label="Nhóm sản phẩm (Phụ lục II)">
            <select value={form.complexity} onChange={set('complexity')}>
              <option value="">Chưa phân nhóm</option>
              {Object.entries(COMPLEXITY_LABELS).map(([k, l]) => (
                <option key={k} value={k}>
                  {k} – {l}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="grid-2">
          <Field
            label="Điểm chấm"
            hint={
              form.points !== ''
                ? `Hệ số quy đổi = điểm ÷ 5 = ${num(coefOf(form.points))}${form.complexity ? ` · khung nhóm ${form.complexity}: tối đa ${LEVEL_MAX_POINTS[form.complexity]}` : ''}`
                : 'Theo Phụ lục III. Để trống thì khi giao việc lấy điểm gợi ý của nhóm.'
            }
          >
            <input type="number" min="1" max="500" step="any" value={form.points} onChange={set('points')} />
          </Field>
          <Field label="STT tương ứng theo QĐ 2935">
            <input value={form.ref2935} onChange={set('ref2935')} maxLength={50} />
          </Field>
        </div>
        <Field label="Định lượng thời gian (thời gian tác nghiệp bình quân)">
          <select value={form.timeRange} onChange={set('timeRange')}>
            <option value="">— Chưa xác định —</option>
            {legacyTime && <option value={legacyTime}>{legacyTime} (ghi theo file cũ)</option>}
            {timeOptions.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </Field>
        <fieldset className="scope">
          <legend>Người thực hiện</legend>
          {users.loading && !users.data ? (
            <span className="muted small">Đang tải…</span>
          ) : (
            <div className="check-grid">
              {performerOptions.map((name) => (
                <label key={name} className="check">
                  <input type="checkbox" checked={form.performerNames.includes(name)} onChange={() => togglePerformer(name)} /> {name}
                  {!staffNames.includes(name) && <span className="muted small"> (chưa có tài khoản)</span>}
                </label>
              ))}
            </div>
          )}
        </fieldset>
        <div className="row-between">
          <div className="row" style={{ marginTop: 0 }}>
            <button className="btn btn-primary" disabled={busy}>
              {busy ? 'Đang lưu…' : 'Lưu'}
            </button>
            <button type="button" className="btn" onClick={onClose}>
              Đóng
            </button>
          </div>
          {!isNew && (
            <button type="button" className="btn btn-danger-outline" disabled={busy} onClick={remove}>
              Xoá mục
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}

export default function Catalog() {
  const { can, isAdmin } = useAuth();
  const isTP = isAdmin || can('quan_ly_danh_muc'); // được thêm/sửa danh mục
  const isLeader = can('giao_viec');
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') || '');
  const [editing, setEditing] = useState(null); // null | {} (thêm mới) | item
  const section = params.get('section') || '';
  const group = params.get('group') || '';
  const performer = params.get('performer') || '';
  const complexity = params.get('complexity') || '';

  const meta = useApi(() => api.get('/catalog/meta'), []);
  const list = useApi(
    () => api.get(`/catalog${qs({ q: params.get('q'), section, group, performer, complexity })}`),
    [params.toString()],
  );
  const reload = () => {
    meta.reload();
    list.reload();
  };

  const update = (patch) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    setParams(next, { replace: true });
  };
  const filtered = Boolean(params.get('q') || section || group || performer || complexity);

  // Gom theo lĩnh vực (theo thứ tự xuất hiện), mục thêm sau vẫn nằm đúng lĩnh vực của nó.
  const groups = [];
  const byName = new Map();
  for (const item of list.data?.items ?? []) {
    let g = byName.get(item.section);
    if (!g) {
      g = { name: item.section, items: [] };
      byName.set(item.section, g);
      groups.push(g);
    }
    g.items.push(item);
  }

  return (
    <div>
      <CatalogTabs />
      <div className="page-head">
        <div>
          <h1>Danh mục sản phẩm/công việc quy đổi</h1>
          {meta.data && (
            <p className="muted small">
              Theo Phụ lục III (QĐ phê duyệt tiêu chí của UBND xã Lộc Quang). Hệ số quy đổi = điểm chấm ÷ 5. {meta.data.total} mục · {meta.data.sections.length} lĩnh vực
              {meta.data.updatedAt ? ` · cập nhật ${formatDateTime(meta.data.updatedAt)}` : ''}
            </p>
          )}
        </div>
        {isTP && meta.data && (
          <button className="btn btn-primary" onClick={() => setEditing({ section: section || '' })}>
            <IconPlus size={16} />
            Thêm mục
          </button>
        )}
      </div>

      <form
        className="filters"
        onSubmit={(e) => {
          e.preventDefault();
          update({ q: q.trim() });
        }}
      >
        <input type="search" placeholder="Tìm công việc, sản phẩm…" title="Gõ không dấu cũng được" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={performer} onChange={(e) => update({ performer: e.target.value })} aria-label="Người thực hiện">
          <option value="">Mọi người thực hiện</option>
          {meta.data?.performers.map((p) => (
            <option key={p.name} value={p.name}>
              {p.name} ({p.count})
            </option>
          ))}
        </select>
        <select value={complexity} onChange={(e) => update({ complexity: e.target.value })} aria-label="Nhóm sản phẩm">
          <option value="">Mọi nhóm</option>
          {meta.data?.complexities.map((c) => (
            <option key={c.level ?? 'none'} value={c.level ?? 'none'}>
              {c.level ? `${c.level} – ${COMPLEXITY_LABELS[c.level]}` : 'Chưa phân nhóm'} ({c.count})
            </option>
          ))}
        </select>
        <button type="submit" className="btn">
          Tìm
        </button>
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

      {meta.data && <SectionPicker sections={meta.data.sections} total={meta.data.total} group={group} section={section} onChange={update} />}

      <ErrorBox error={meta.error || list.error} />
      {list.loading && !list.data ? (
        <Loading />
      ) : meta.data?.total === 0 ? (
        <Empty>{isTP ? 'Danh mục đang trống. Bấm "+ Thêm mục" để thêm.' : 'Danh mục đang trống.'}</Empty>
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
                    {(i === 0 || g.items[i - 1].task !== it.task) && it.task && (it.detail || it.output) && g.items.filter((x) => x.task === it.task).length > 1 && (
                      <div className="catalog-task">{it.task}</div>
                    )}
                    <div className="catalog-item">
                      <div className="catalog-main">
                        <strong>{catalogName(it)}</strong>
                        <span className="muted small">
                          {[it.output && it.detail ? `Sản phẩm: ${it.output}` : '', it.frequency, shortTime(it.timeRange), it.performer]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </div>
                      <div className="catalog-side">
                        <ComplexityBadge level={it.complexity} />
                        {it.points != null && (
                          <span className="catalog-points" title={`Điểm chấm ${num(it.points)} · hệ số quy đổi ${num(coefOf(it.points))}`}>
                            {num(it.points)}đ · HS {num(coefOf(it.points))}
                          </span>
                        )}
                        {isTP && (
                          <button className="icon-btn" onClick={() => setEditing(it)} title="Sửa mục" aria-label={`Sửa mục: ${catalogName(it)}`}>
                            <IconEdit size={16} />
                          </button>
                        )}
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

      {editing && meta.data && (
        <CatalogForm initial={editing} meta={meta.data} allItems={list.data?.items ?? []} onClose={() => setEditing(null)} onSaved={reload} />
      )}
    </div>
  );
}
