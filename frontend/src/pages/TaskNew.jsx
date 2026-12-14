import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { PointsFields, pointsPayload, ContinuousField, QuantityField, UnplannedField, useGroupPoints } from '../components/KpiFields.jsx';
import { ErrorBox, Field, useAction, useApi } from '../components/ui.jsx';
import { coefOf, foldVietnamese, num, PRIORITY_LABELS, todayInput, catalogName } from '../labels.js';
import { ComplexityBadge } from './Catalog.jsx';

/** Người có thể được giao việc (khớp với kiểm tra ở backend): không gồm chính mình và tài khoản quản trị. */
export function useAssignableUsers() {
  const { user } = useAuth();
  const users = useApi(() => api.get('/users?scope=unit'), []);
  const items = (users.data?.items ?? []).filter((u) => u.id !== user.id && u.role !== 'admin' && u.active !== false);
  return { items, loading: users.loading, error: users.error };
}

/** Thông tin mục danh mục đang dùng để giao việc (nếu có ?catalog=<id>). */
function CatalogSource({ item, matched, onClear }) {
  return (
    <div className="catalog-source">
      <div className="row-between">
        <strong>Theo danh mục sản phẩm</strong>
        <button type="button" className="link small" onClick={onClear}>
          Bỏ chọn
        </button>
      </div>
      <div className="small muted">
        {item.section}
        {item.task ? ` › ${item.task}` : ''}
      </div>
      <div className="small">
        Sản phẩm đầu ra: {item.output || '—'}
        {item.frequency ? ` · Tần suất: ${item.frequency}` : ''}
      </div>
      <div className="small">
        Nhóm: <ComplexityBadge level={item.complexity} />
        {item.points != null && (
          <span>
            {' '}
            · Điểm chấm <strong>{num(item.points)}</strong> · hệ số {num(coefOf(item.points))}
          </span>
        )}
        {item.ref2935 && <span className="muted"> · STT QĐ 2935: {item.ref2935}</span>}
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
  const { user, can } = useAuth();
  const assignable = useAssignableUsers();
  const [params, setParams] = useSearchParams();
  // Chế độ đề nghị ghi nhận việc của mình: khi chỉ có quyền này, hoặc mở từ nút "Ghi nhận việc". Lãnh đạo duyệt mới lưu.
  const canAssign = can('giao_viec');
  const canSelf = can('tu_ghi_nhan');
  const [selfMode, setSelfMode] = useState(canSelf && (!canAssign || params.get('self') === '1'));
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
    assignNow: true,
    quantity: 1,
    unplanned: false,
    continuous: false,
  });
  const groupPoints = useGroupPoints();
  const [score, setScore] = useState({ level: 'N2', points: groupPoints.N2 });
  const [scoreTouched, setScoreTouched] = useState(false);
  // Điểm gợi ý tải xong sau khi mở trang: cập nhật nếu người dùng chưa sửa.
  useEffect(() => {
    if (!scoreTouched && !item) setScore((sc) => ({ ...sc, points: groupPoints[sc.level] }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupPoints]);
  // Người phối hợp: mỗi người một tỷ trọng; phần còn lại là của người chủ trì.
  const [coordinators, setCoordinators] = useState([]);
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
      title: catalogName(item),
      assignee: hits.length === 1 ? hits[0].id : f.assignee,
    }));
    if (item.complexity) setScore({ level: item.complexity, points: item.points ?? groupPoints[item.complexity] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id, assignableKey]);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const assigneeUser = selfMode ? user : assignable.items.find((u) => u.id === form.assignee);
  const coordShare = coordinators.reduce((s, c) => s + (Number(c.share) || 0), 0);
  const mainShare = 100 - coordShare;

  const submit = (e) => {
    e.preventDefault();
    if (!selfMode && form.assignNow && !form.assignee) return setError(new Error('Chọn người thực hiện để giao ngay, hoặc bỏ chọn "Giao ngay" để lưu dự thảo.'));
    run(async () => {
      const kpi = { quantity: Number(form.quantity) || 1, ...pointsPayload(score, item) };
      const coords = coordinators.filter((c) => c.user).map((c) => ({ user: c.user, share: Number(c.share) }));
      const body = selfMode
        ? { ...form, ...kpi, assignee: user.id, assignNow: false, catalogItem: item?.id ?? null }
        : {
            ...form,
            ...kpi,
            assignee: form.assignee || null,
            catalogItem: item?.id ?? null,
            ...(coords.length ? { coordinators: coords, share: mainShare } : {}),
          };
      const { task } = await api.post('/tasks', body);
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
      <h1>{selfMode ? 'Đề nghị ghi nhận việc' : 'Giao nhiệm vụ'}</h1>
      {!selfMode && (
        <p className="muted">
          Giao việc không có văn bản trên DNIS (chỉ đạo trực tiếp, việc thường xuyên…). Việc có văn bản đến thì chuyển xử lý trên DNIS, phần mềm tự giao. Chọn từ danh mục để việc
          được chấm đúng mức trong đánh giá KPI.
        </p>
      )}
      {canAssign && canSelf && (
        <div className="segmented" role="radiogroup" aria-label="Loại">
          <label className={!selfMode ? 'active' : ''}>
            <input type="radio" checked={!selfMode} onChange={() => setSelfMode(false)} /> Giao cho người khác
          </label>
          <label className={selfMode ? 'active' : ''}>
            <input type="radio" checked={selfMode} onChange={() => setSelfMode(true)} /> Đề nghị ghi nhận việc của tôi
          </label>
        </div>
      )}
      {selfMode && (
        <p className="muted">
          Dùng khi lãnh đạo giao việc trực tiếp, giao riêng (không có trên DNIS). Đề nghị được gửi tới lãnh đạo; <strong>lãnh đạo duyệt</strong> thì việc mới được lưu vào hồ
          sơ của đồng chí. Làm xong, báo cáo kết quả để lãnh đạo phê duyệt thì mới tính KPI.
        </p>
      )}
      <ErrorBox error={error || assignable.error || catalog.error} />
      {item ? (
        <CatalogSource item={item} matched={matched} onClear={() => setParams({}, { replace: true })} />
      ) : (
        <p className="muted small">
          Công việc có trong danh mục sản phẩm? <Link to="/danh-muc">Chọn từ danh mục</Link> để điền sẵn thông tin và gắn với sản phẩm đầu ra.
        </p>
      )}
      <Field label="Tên công việc *">
        <input value={form.title} onChange={set('title')} maxLength={300} required autoFocus />
      </Field>
      <Field label="Nội dung, yêu cầu cụ thể" hint={selfMode ? 'Ghi rõ lãnh đạo nào giao, giao ngày nào, yêu cầu gì để lãnh đạo dễ nhớ lại.' : undefined}>
        <textarea rows={5} value={form.description} onChange={set('description')} maxLength={20000} />
      </Field>
      <div className="grid-2">
        {selfMode ? (
          <Field label="Người thực hiện">
            <input value={user.name} disabled />
          </Field>
        ) : (
          <Field label="Người thực hiện">
            <select value={form.assignee} onChange={set('assignee')}>
              <option value="">— Chọn sau —</option>
              {assignable.items.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Hạn xử lý *" hint="Tính đến hết ngày được chọn.">
          <input type="date" min={todayInput()} value={form.deadline} onChange={set('deadline')} required />
        </Field>
        <Field label="Mức độ ưu tiên">
          <select value={form.priority} onChange={set('priority')}>
            {Object.entries(PRIORITY_LABELS).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <PointsFields
        value={score}
        catalog={item}
        onChange={(v) => {
          setScoreTouched(true);
          setScore(v);
        }}
      />
      <QuantityField value={form.quantity} output={item?.output} onChange={(v) => setForm((f) => ({ ...f, quantity: v }))} />
      <UnplannedField checked={form.unplanned} onChange={(v) => setForm((f) => ({ ...f, unplanned: v }))} />
      <ContinuousField checked={form.continuous} onChange={(v) => setForm((f) => ({ ...f, continuous: v }))} />
      {!selfMode && form.assignee && (
        <fieldset className="fieldset">
          <legend>Người phối hợp (nếu có)</legend>
          <p className="muted small">
            Mỗi người phối hợp nhận một việc riêng để báo cáo phần của mình. Tổng tỷ trọng không quá 100%; người chủ trì được phần còn lại
            {coordinators.length ? `: ${mainShare}%` : ' (100%)'}.
          </p>
          {coordinators.map((c, i) => (
            <div key={i} className="row coord-row">
              <select
                value={c.user}
                onChange={(e) => setCoordinators(coordinators.map((x, j) => (j === i ? { ...x, user: e.target.value } : x)))}
                aria-label="Người phối hợp"
              >
                <option value="">— Chọn người phối hợp —</option>
                {assignable.items
                  .filter((u) => u.id !== form.assignee && u.role !== 'admin')
                  .map((u) => (
                    <option key={u.id} value={u.id} disabled={coordinators.some((x, j) => j !== i && x.user === u.id)}>
                      {u.name}
                    </option>
                  ))}
              </select>
              <input
                type="number"
                min="1"
                max="99"
                value={c.share}
                onChange={(e) => setCoordinators(coordinators.map((x, j) => (j === i ? { ...x, share: e.target.value } : x)))}
                aria-label="Tỷ trọng (%)"
                className="input-narrow"
              />
              <span className="muted small">%</span>
              <button type="button" className="link danger small" onClick={() => setCoordinators(coordinators.filter((_, j) => j !== i))}>
                Bỏ
              </button>
            </div>
          ))}
          {mainShare < 1 && <div className="alert alert-error">Tổng tỷ trọng vượt 100%.</div>}
          {coordinators.length < 10 && (
            <button type="button" className="btn btn-small" onClick={() => setCoordinators([...coordinators, { user: '', share: 30 }])}>
              Thêm người phối hợp
            </button>
          )}
        </fieldset>
      )}
      <Field label="Văn bản đến / văn bản gốc (nếu có)" hint="PDF, Word, Excel, ảnh… tối đa 10 file, tổng dung lượng không quá 4MB mỗi lần gửi.">
        <input type="file" multiple onChange={(e) => setFiles([...e.target.files])} />
      </Field>
      {!selfMode && (
        <label className="check">
          <input type="checkbox" checked={form.assignNow} onChange={set('assignNow')} /> Giao ngay cho người thực hiện (bỏ chọn để lưu dự thảo)
        </label>
      )}
      <div className="row">
        <button className="btn btn-primary" disabled={busy || mainShare < 1}>
          {busy ? 'Đang lưu…' : selfMode ? 'Gửi đề nghị' : form.assignNow ? 'Giao việc' : 'Lưu dự thảo'}
        </button>
        <button type="button" className="btn" onClick={() => navigate(-1)}>
          Huỷ
        </button>
      </div>
    </form>
  );
}
