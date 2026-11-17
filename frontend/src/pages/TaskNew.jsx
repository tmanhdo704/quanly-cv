import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { ErrorBox, Field, useAction, useApi } from '../components/ui.jsx';
import { DIFFICULTY_LABELS, foldVietnamese, PRIORITY_LABELS, todayInput } from '../labels.js';
import { ComplexityBadge } from './Catalog.jsx';

/** Người mà lãnh đạo hiện tại được giao việc (khớp với kiểm tra ở backend). */
export function useAssignableUsers() {
  const { user, isTP } = useAuth();
  const users = useApi(() => api.get('/users'), []);
  const scope = new Set((user.scopeMembers ?? []).map(String));
  const items = (users.data?.items ?? []).filter(
    (u) => u.id !== user.id && u.role !== 'truong_phong' && u.active !== false && (isTP || scope.has(u.id)),
  );
  return { items, loading: users.loading, error: users.error };
}

/** Thông tin mục danh mục đang dùng để giao việc (nếu có ?catalog=<id>). */
function CatalogSource({ item, matched, onClear }) {
  return (
    <div className="catalog-source">
      <div className="row-between">
        <strong>Giao từ danh mục</strong>
        <button type="button" className="link small" onClick={onClear}>
          Bỏ chọn
        </button>
      </div>
      <div className="small muted">
        {item.section}
        {item.task ? ` › ${item.task}` : ''}
      </div>
      <div className="small">
        Sản phẩm đầu ra: {item.output || '—'} · Tần suất: {item.frequency || '—'}
      </div>
      <div className="small">
        Mức độ: <ComplexityBadge level={item.complexity} /> {item.timeRange && <span className="muted">· {item.timeRange}</span>}
      </div>
      {item.performer && (
        <div className="small muted">
          Người thực hiện theo danh mục: {item.performer}
          {matched ? ' (đã chọn sẵn bên dưới)' : ' (chưa có tài khoản trùng tên)'}
        </div>
      )}
    </div>
  );
}

export default function TaskNew() {
  const navigate = useNavigate();
  const { isPP } = useAuth();
  const assignable = useAssignableUsers();
  const [params, setParams] = useSearchParams();
  const catalogId = params.get('catalog');
  const catalog = useApi(() => (catalogId ? api.get(`/catalog/${catalogId}`) : Promise.resolve(null)), [catalogId]);
  const item = catalog.data?.item;
  const [matched, setMatched] = useState(false);
  const [form, setForm] = useState({
    title: '',
    description: '',
    assignee: '',
    deadline: '',
    priority: 'trung_binh',
    difficulty: 'trung_binh',
    assignNow: true,
  });
  const [files, setFiles] = useState([]);
  const { busy, error, setError, run } = useAction();

  // Điền sẵn từ mục danh mục: tiêu đề, độ khó gợi ý, người nhận nếu trùng đúng một tài khoản.
  const assignableKey = assignable.items.map((u) => u.id).join(',');
  useEffect(() => {
    if (!item) return;
    const names = new Set((item.performerNames ?? []).map(foldVietnamese));
    const hits = assignable.items.filter((u) => names.has(foldVietnamese(u.name)));
    setMatched(hits.length === 1);
    setForm((f) => ({
      ...f,
      title: item.detail,
      difficulty: item.suggestedDifficulty ?? f.difficulty,
      assignee: hits.length === 1 ? hits[0].id : f.assignee,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id, assignableKey]);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  const submit = (e) => {
    e.preventDefault();
    if (form.assignNow && !form.assignee) return setError(new Error('Chọn người nhận để giao ngay, hoặc bỏ chọn "Giao ngay".'));
    run(async () => {
      const { task } = await api.post('/tasks', { ...form, assignee: form.assignee || null, catalogItem: item?.id ?? null });
      if (files.length) {
        const fd = new FormData();
        files.forEach((f) => fd.append('files', f));
        try {
          await api.post(`/tasks/${task.id}/source-files`, fd);
        } catch (err) {
          // Việc đã tạo; báo lỗi file ở trang chi tiết để tải lại.
          navigate(`/viec/${task.id}`, { state: { flash: `Đã tạo công việc nhưng tải văn bản lỗi: ${err.message}` } });
          return;
        }
      }
      navigate(`/viec/${task.id}`);
    });
  };

  return (
    <form className="card narrow" onSubmit={submit}>
      <h1>Giao việc mới</h1>
      <ErrorBox error={error || assignable.error || catalog.error} />
      {item ? (
        <CatalogSource item={item} matched={matched} onClear={() => setParams({}, { replace: true })} />
      ) : (
        <p className="muted small">
          Việc có sẵn trong danh mục? <Link to="/danh-muc">Chọn từ danh mục</Link> để điền sẵn và gắn với sản phẩm đầu ra.
        </p>
      )}
      <Field label="Tiêu đề *">
        <input value={form.title} onChange={set('title')} maxLength={300} required autoFocus />
      </Field>
      <Field label="Mô tả, yêu cầu">
        <textarea rows={5} value={form.description} onChange={set('description')} maxLength={20000} />
      </Field>
      <div className="grid-2">
        <Field label="Người nhận" hint={isPP ? 'Chỉ hiện chuyên viên trong nhóm được uỷ quyền.' : undefined}>
          <select value={form.assignee} onChange={set('assignee')}>
            <option value="">— Chọn sau —</option>
            {assignable.items.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Hạn xử lý *" hint="Tính đến hết ngày.">
          <input type="date" min={todayInput()} value={form.deadline} onChange={set('deadline')} required />
        </Field>
        <Field label="Độ ưu tiên">
          <select value={form.priority} onChange={set('priority')}>
            {Object.entries(PRIORITY_LABELS).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Độ khó" hint={item?.complexity ? `Gợi ý theo mức ${item.complexity} của danh mục; dùng làm trọng số KPI.` : 'Dùng làm trọng số khi tính KPI.'}>
          <select value={form.difficulty} onChange={set('difficulty')}>
            {Object.entries(DIFFICULTY_LABELS).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Văn bản gốc (nếu có)" hint="PDF, Word, Excel, ảnh… tối đa 10 file, mỗi file 20MB.">
        <input type="file" multiple onChange={(e) => setFiles([...e.target.files])} />
      </Field>
      <label className="check">
        <input type="checkbox" checked={form.assignNow} onChange={set('assignNow')} /> Giao ngay cho người nhận (bỏ chọn để lưu nháp)
      </label>
      <div className="row">
        <button className="btn btn-primary" disabled={busy}>
          {busy ? 'Đang lưu…' : form.assignNow ? 'Giao việc' : 'Lưu nháp'}
        </button>
        <button type="button" className="btn" onClick={() => navigate(-1)}>
          Huỷ
        </button>
      </div>
    </form>
  );
}
