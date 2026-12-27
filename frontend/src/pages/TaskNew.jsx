import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, attachFiles, checkFiles } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { PointsFields, pointsPayload, ContinuousField, UnplannedField, useGroupPoints } from '../components/KpiFields.jsx';
import { ErrorBox, Field, useAction, useApi } from '../components/ui.jsx';
import { coefOf, foldVietnamese, num, PRIORITY_LABELS, todayInput, catalogName } from '../labels.js';
import { ComplexityBadge } from './Catalog.jsx';

/**
 * Người có thể được giao việc (khớp với kiểm tra ở backend): không gồm chính mình và tài khoản quản trị.
 * withSelf: thêm "Tôi tự làm" lên đầu, dùng khi giao việc từ văn bản đến.
 */
export function useAssignableUsers({ withSelf = false } = {}) {
  const { user } = useAuth();
  const users = useApi('/users?scope=unit');
  const items = (users.data?.items ?? []).filter((u) => u.id !== user.id && u.role !== 'admin' && u.active !== false);
  if (withSelf && user.role !== 'admin') items.unshift({ id: user.id, name: 'Tôi tự làm' });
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
  const catalog = useApi(catalogId && `/catalog/${catalogId}`);
  const item = catalog.data?.item;
  const [matched, setMatched] = useState(false);
  const [form, setForm] = useState({
    title: '',
    description: '',
    assignee: '',
    deadline: '',
    priority: '',
    assignNow: true,
    unplanned: false,
    continuous: false,
  });
  const groupPoints = useGroupPoints();
  const [score, setScore] = useState({ level: '', points: '' }); // bắt người dùng tự chọn nhóm; điểm gợi ý theo nhóm đã chọn
  const [scoreTouched, setScoreTouched] = useState(false);
  // Điểm gợi ý tải xong sau khi mở trang: cập nhật nếu người dùng chưa sửa.
  useEffect(() => {
    if (!scoreTouched && !item && score.level) setScore((sc) => ({ ...sc, points: groupPoints[sc.level] }));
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

  // Mã của biểu mẫu này: đứt mạng rồi bấm gửi lại thì máy chủ không tạo việc thứ hai.
  const [formId] = useState(() => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);
  const submit = (e) => {
    e.preventDefault();
    if (!selfMode && form.assignNow && !form.assignee) return setError(new Error('Chọn người thực hiện để giao ngay, hoặc bỏ chọn "Giao ngay" để lưu dự thảo.'));
    run(async () => {
      checkFiles(files); // file quá cỡ thì báo trước khi tạo việc
      const kpi = selfMode ? {} : pointsPayload(score, item); // đề nghị ghi nhận: lãnh đạo chấm điểm khi duyệt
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
      const { task } = await api.post('/tasks', { ...body, formId });
      if (files.length) {
        const fd = new FormData();
        try {
          await attachFiles(fd, files);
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
      <ErrorBox error={error || assignable.error || catalog.error} />
      {item && <CatalogSource item={item} matched={matched} onClear={() => setParams({}, { replace: true })} />}
      <Field label="Tên công việc *">
        <input value={form.title} onChange={set('title')} maxLength={300} required autoFocus />
      </Field>
      <Field label="Nội dung, yêu cầu cụ thể">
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
        <Field label="Hạn xử lý *">
          <input type="date" min={todayInput()} value={form.deadline} onChange={set('deadline')} required />
        </Field>
        <Field label="Mức độ ưu tiên *">
          <select value={form.priority} onChange={set('priority')} required>
            <option value="">— Chọn mức độ —</option>
            {Object.entries(PRIORITY_LABELS).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {selfMode ? (
        <p className="small muted">Nhóm và điểm chấm do lãnh đạo chấm khi duyệt đề nghị.</p>
      ) : (
        <PointsFields
          value={score}
          catalog={item}
          onChange={(v) => {
            setScoreTouched(true);
            setScore(v);
          }}
        />
      )}
      <UnplannedField checked={form.unplanned} onChange={(v) => setForm((f) => ({ ...f, unplanned: v }))} />
      <ContinuousField checked={form.continuous} onChange={(v) => setForm((f) => ({ ...f, continuous: v }))} />
      {!selfMode && form.assignee && (
        <fieldset className="fieldset">
          <legend>Người phối hợp (nếu có)</legend>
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
      <Field label="Văn bản đến / văn bản gốc (nếu có)">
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
