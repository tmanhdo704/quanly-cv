import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { useOnDataChange } from '../live.js';
import { Empty, ErrorBox, Field, FileList, Loading, Modal, StatusBadge, useAction, useApi } from '../components/ui.jsx';
import {
  LEVEL_LABELS,
  levelOf,
  EXTENSION_LABELS,
  formatDate,
  formatDateTime,
  PRIORITY_LABELS,
  STATUS_LABELS,
  toDateInput,
  todayInput,
} from '../labels.js';
import { DeclineModal, RequestModal } from '../components/TaskActions.jsx';
import { QuantityField, ScoreSelect } from '../components/KpiFields.jsx';
import { num, SCORE_NAMES, TASK_ROLE_LABELS } from '../labels.js';
import { ComplexityBadge } from './Catalog.jsx';
import { useAssignableUsers } from './TaskNew.jsx';
import { IconAccept, IconAttach, IconBack, IconCheck, IconNext } from '../components/icons.jsx';

export default function TaskDetail() {
  const { id } = useParams();
  const location = useLocation();
  const detail = useApi(() => api.get(`/tasks/${id}`), [id]);
  const comments = useApi(() => api.get(`/tasks/${id}/comments`), [id]);
  useOnDataChange(() => {
    detail.reload();
    comments.reload();
  });

  if (detail.loading && !detail.data) return <Loading />;
  if (detail.error) return <ErrorBox error={detail.error} />;

  const { task, submissions, extensions, coordination = [], scoring, permissions: p } = detail.data;
  const reload = () => {
    detail.reload();
    window.dispatchEvent(new Event('notifications:changed'));
  };

  return (
    <div className="detail">
      <p>
        <Link to="/viec" className="back-link">
          <IconBack size={16} />
          Danh sách công việc
        </Link>
      </p>
      {location.state?.flash && <div className="alert alert-error">{location.state.flash}</div>}

      <div className="card">
        <div className="detail-head">
          <h1>{task.title}</h1>
          <StatusBadge status={task.status} overdue={task.isOverdue} />
        </div>
        <NextStep task={task} p={p} extensions={extensions} />
        {task.document && (
          <p className="doc-link">
            Thuộc văn bản:{' '}
            <Link to={`/van-ban/${task.document.id}`}>
              <strong>{task.document.number || 'Văn bản'}</strong> – {task.document.summary}
            </Link>
            {task.document.issuer ? <span className="muted"> ({task.document.issuer})</span> : null}
          </p>
        )}
        <dl className="meta">
          <div>
            <dt>Người giao việc</dt>
            <dd>{task.createdBy?.name}</dd>
          </div>
          <div>
            <dt>Người thực hiện</dt>
            <dd>{task.assignee?.name ?? '—'}</dd>
          </div>
          <div>
            <dt>Hạn xử lý</dt>
            <dd className={task.isOverdue ? 'danger' : ''}>
              {formatDate(task.deadline)}
              {task.originalDeadline && toDateInput(task.originalDeadline) !== toDateInput(task.deadline) && (
                <span className="muted small"> (ban đầu {formatDate(task.originalDeadline)})</span>
              )}
            </dd>
          </div>
          <div>
            <dt>Ưu tiên · Mức độ</dt>
            <dd>
              {PRIORITY_LABELS[task.priority]} · {levelOf(task)}
              {task.selfReported && <div className="muted small">Việc tự ghi nhận</div>}
            </dd>
          </div>
          <div>
            <dt>Ngày giao việc</dt>
            <dd>{formatDateTime(task.assignedAt)}</dd>
          </div>
          <KpiMeta task={task} />
          {task.status === 'hoan_thanh' && (
            <div>
              <dt>Hoàn thành</dt>
              <dd>
                Báo cáo lúc {formatDateTime(task.completedAt)}, phê duyệt: {task.approvedBy?.name}
              </dd>
            </div>
          )}
          {task.status === 'huy' && (
            <div>
              <dt>Lý do huỷ</dt>
              <dd>{task.cancelReason}</dd>
            </div>
          )}
        </dl>
        {task.status === 'tu_choi' && (
          <div className="alert alert-error">
            <strong>{task.assignee?.name} từ chối tiếp nhận:</strong> {task.declineReason}
            {p.canAssign && <div className="small">Bấm "Sửa thông tin" để đổi người thực hiện hoặc hạn xử lý, sau đó bấm "Giao lại"; hoặc huỷ công việc.</div>}
          </div>
        )}
        {coordination.length > 0 && (
          <div className="catalog-source">
            <strong>{task.role === 'phoi_hop' ? 'Việc chủ trì' : 'Người phối hợp'}</strong>
            {coordination.map((c) => (
              <div key={c.id} className="small">
                <Link to={`/viec/${c.id}`}>{c.assignee?.name ?? '—'}</Link> · {TASK_ROLE_LABELS[c.role]} {c.share}% ·{' '}
                {STATUS_LABELS[c.status]}
              </div>
            ))}
          </div>
        )}
        {task.description && <div className="prose">{task.description}</div>}
        {task.catalog && (
          <div className="catalog-source">
            <strong>Theo danh mục sản phẩm/công việc</strong>
            <div className="small muted">
              {task.catalog.section}
              {task.catalog.task ? ` › ${task.catalog.task}` : ''}
            </div>
            <div className="small">Công việc: {task.catalog.detail}</div>
            <div className="small">
              Sản phẩm đầu ra: {task.catalog.output || '—'} · Tần suất: {task.catalog.frequency || '—'}
            </div>
            <div className="small">
              Mức độ: <ComplexityBadge level={task.catalog.complexity} />
              {task.catalog.timeRange && <span className="muted"> · {task.catalog.timeRange}</span>}
            </div>
          </div>
        )}

        <SourceFiles task={task} canAttach={p.canAttachSource} onChange={reload} />
        <Actions task={task} p={p} onChange={reload} />
      </div>

      {p.canSubmit && <SubmitForm task={task} onDone={reload} />}

      <section className="card">
        <h2>Kết quả thực hiện</h2>
        {submissions.length ? (
          submissions.map((s, i) => (
            <Submission
              key={s.id}
              s={s}
              task={task}
              scoring={scoring}
              canReview={p.canReview && i === 0 && !s.review?.result}
              onDone={reload}
              index={submissions.length - i}
            />
          ))
        ) : (
          <Empty>Chưa có báo cáo kết quả.</Empty>
        )}
      </section>

      <ExtensionsSection task={task} extensions={extensions} p={p} onChange={reload} />

      <section className="card">
        <h2>Ý kiến trao đổi</h2>
        <Comments taskId={task.id} state={comments} />
      </section>

      <section className="card">
        <h2>Quá trình xử lý</h2>
        <History task={task} />
      </section>
    </div>
  );
}

/** Ô "Bước tiếp theo": nói rõ người đang xem cần làm gì với công việc này. */
function NextStep({ task, p, extensions }) {
  const { user } = useAuth();
  const isAssignee = task.assignee?.id === user.id;
  const assignee = task.assignee?.name ?? 'người thực hiện';
  const leader = task.createdBy?.name ?? 'người giao việc';
  const pendingExt = extensions.some((e) => e.status === 'cho_duyet');
  const B = ({ children }) => <span className="ui-btn">{children}</span>;

  let title;
  let body;
  if (p.canAccept) {
    title = 'Đồng chí được giao công việc này';
    body = (
      <>
        Bấm <B>Tiếp nhận</B> để nhận việc. Nếu không thuộc phạm vi phụ trách, bấm <B>Từ chối tiếp nhận</B> và ghi lý do. Cần hỏi thêm hoặc xin thêm thời gian thì bấm <B>Gửi đề nghị</B>.
      </>
    );
  } else if (p.canStart) {
    title = 'Đã tiếp nhận';
    body = (
      <>
        Khi bắt đầu xử lý, bấm <B>Bắt đầu thực hiện</B>.
      </>
    );
  } else if (p.canSubmit && task.status === 'tra_lai') {
    title = 'Kết quả bị trả lại để chỉnh sửa';
    body = (
      <>
        Đọc ý kiến của {leader} ở mục <strong>Kết quả thực hiện</strong>, chỉnh sửa, rồi gửi lại ở mục <strong>Báo cáo lại kết quả</strong> bên dưới.
      </>
    );
  } else if (p.canSubmit) {
    title = 'Đang thực hiện';
    body = (
      <>
        Khi hoàn thành, nhập nội dung và đính kèm văn bản ở mục <strong>Báo cáo kết quả thực hiện</strong> bên dưới rồi bấm <B>Gửi báo cáo kết quả</B>.
        {p.canRequestExtension && (
          <>
            {' '}
            Nếu không kịp hạn, bấm <B>Đề nghị gia hạn</B> ở cuối trang.
          </>
        )}
      </>
    );
  } else if (isAssignee && task.status === 'nop') {
    title = 'Đã gửi báo cáo kết quả';
    body = <>Đang chờ {leader} phê duyệt. Đồng chí sẽ nhận được thông báo khi có kết quả.</>;
  } else if (p.canReview) {
    title = `${assignee} đã báo cáo kết quả`;
    body = (
      <>
        Xem nội dung và văn bản ở mục <strong>Kết quả thực hiện</strong>, rồi bấm <B>Phê duyệt</B> hoặc <B>Trả lại để chỉnh sửa</B> (ghi rõ ý kiến).
      </>
    );
  } else if (p.canAssign && task.status === 'tu_choi') {
    title = `${assignee} từ chối tiếp nhận`;
    body = (
      <>
        Xem lý do bên dưới. Có thể bấm <B>Sửa thông tin</B> để đổi người thực hiện hoặc hạn xử lý rồi bấm <B>Giao lại</B>, hoặc <B>Huỷ công việc</B>.
      </>
    );
  } else if (p.canAssign) {
    title = 'Công việc đang ở dạng dự thảo';
    body = (
      <>
        Bấm <B>Sửa thông tin</B> để chọn người thực hiện (nếu chưa có), rồi bấm <B>Giao việc</B>.
      </>
    );
  } else if (p.canDecideExtension && pendingExt) {
    title = 'Có đề nghị gia hạn chờ ý kiến';
    body = (
      <>
        Xem lý do ở mục <strong>Đề nghị gia hạn</strong> cuối trang, rồi bấm <B>Đồng ý gia hạn</B> hoặc <B>Không đồng ý…</B>
      </>
    );
  } else if (task.status === 'giao') {
    title = `Chờ ${assignee} tiếp nhận`;
    body = <>Công việc đã được giao, đang chờ người thực hiện tiếp nhận.</>;
  } else if (['nhan', 'dang_lam', 'tra_lai'].includes(task.status)) {
    title = `${assignee} đang thực hiện`;
    body = <>Hạn xử lý: {formatDate(task.deadline)}. Có thể trao đổi ở mục <strong>Ý kiến trao đổi</strong>.</>;
  } else if (task.status === 'nop') {
    title = 'Chờ phê duyệt';
    body = <>{assignee} đã báo cáo kết quả, đang chờ phê duyệt.</>;
  } else if (task.status === 'hoan_thanh') {
    title = 'Công việc đã hoàn thành';
    body = <>Kết quả đã được phê duyệt. Không cần thao tác thêm.</>;
  } else if (task.status === 'huy') {
    title = 'Công việc đã huỷ';
    body = <>Không tính vào đánh giá KPI.</>;
  } else {
    return null;
  }
  return (
    <div className="next-step" role="note">
      <span className="step-icon">
        <IconNext size={16} />
      </span>
      <div>
        <strong className="step-title">{title}</strong>
        <span>{body}</span>
      </div>
    </div>
  );
}

function SourceFiles({ task, canAttach, onChange }) {
  const { busy, error, run } = useAction();
  const upload = (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    if (!files.length) return;
    const fd = new FormData();
    files.forEach((f) => fd.append('files', f));
    run(async () => {
      await api.post(`/tasks/${task.id}/source-files`, fd);
      onChange();
    });
  };
  const remove = (f) =>
    window.confirm(`Xoá file "${f.name}"?`) &&
    run(async () => {
      await api.del(`/tasks/${task.id}/source-files/${f.id}`);
      onChange();
    });

  if (!task.sourceFiles?.length && !canAttach) return null;
  return (
    <div className="subsection">
      <h3>Văn bản gốc</h3>
      <ErrorBox error={error} />
      <FileList files={task.sourceFiles} onRemove={canAttach ? remove : undefined} />
      {canAttach && (
        <label className="btn btn-small">
          <IconAttach size={16} />
          {busy ? 'Đang tải lên…' : 'Đính kèm văn bản gốc'}
          <input type="file" multiple hidden onChange={upload} disabled={busy} />
        </label>
      )}
    </div>
  );
}

function Actions({ task, p, onChange }) {
  const { busy, error, run } = useAction();
  const [modal, setModal] = useState(null);
  const act = (path, body) =>
    run(async () => {
      await api.post(`/tasks/${task.id}/${path}`, body);
      onChange();
    });

  const any = p.canAssign || p.canAccept || p.canStart || p.canEdit || p.canCancel || p.canDecline || p.canClassify;
  if (!any) return null;
  return (
    <div className="subsection">
      <ErrorBox error={error} />
      <div className="row">
        {p.canAccept && (
          <button className="btn btn-primary" disabled={busy} onClick={() => act('accept')}>
            <IconAccept size={16} />
            Tiếp nhận
          </button>
        )}
        {p.canDecline && (
          <button className="btn btn-danger-outline" disabled={busy} onClick={() => setModal('decline')}>
            Từ chối tiếp nhận
          </button>
        )}
        {p.canDecline && (
          <button className="btn" disabled={busy} onClick={() => setModal('request')}>
            Gửi đề nghị
          </button>
        )}
        {p.canStart && (
          <button className="btn btn-primary" disabled={busy} onClick={() => act('start')}>
            Bắt đầu thực hiện
          </button>
        )}
        {p.canAssign && (
          <button className="btn btn-primary" disabled={busy || !task.assignee} onClick={() => act('assign')} title={task.assignee ? '' : 'Chọn người thực hiện trước (bấm Sửa thông tin)'}>
            {task.status === 'tu_choi' ? `Giao lại cho ${task.assignee?.name ?? '…'}` : 'Giao việc'}
          </button>
        )}
        {p.canEdit && (
          <button className="btn" onClick={() => setModal('edit')}>
            Sửa thông tin
          </button>
        )}
        {/* Việc còn sửa được thì số lượng, tỷ trọng nằm luôn trong "Sửa thông tin"; việc đã kết thúc chỉ sửa phần KPI. */}
        {p.canClassify && !p.canEdit && (
          <button className="btn" onClick={() => setModal('classify')}>
            Sửa thông tin KPI
          </button>
        )}
        {p.canCancel && (
          <button className="btn btn-danger-outline" onClick={() => setModal('cancel')}>
            Huỷ công việc
          </button>
        )}
      </div>
      {modal === 'edit' && <EditModal task={task} onClose={() => setModal(null)} onSaved={onChange} />}
      {modal === 'classify' && <ClassifyModal task={task} onClose={() => setModal(null)} onSaved={onChange} />}
      {modal === 'cancel' && <CancelModal task={task} onClose={() => setModal(null)} onSaved={onChange} />}
      {modal === 'decline' && <DeclineModal task={task} onClose={() => setModal(null)} onDone={onChange} />}
      {modal === 'request' && (
        <RequestModal task={task} canExtend={p.canRequestExtension} onClose={() => setModal(null)} onDone={onChange} />
      )}
    </div>
  );
}

function EditModal({ task, onClose, onSaved }) {
  const early = ['tao', 'giao', 'tu_choi'].includes(task.status);
  const canEditDeadline = early || task.selfReported;
  const assignable = useAssignableUsers();
  const [form, setForm] = useState({
    title: task.title,
    description: task.description ?? '',
    priority: task.priority,
    level: levelOf(task),
    deadline: toDateInput(task.deadline),
    assignee: task.assignee?.id ?? '',
    quantity: task.quantity ?? 1,
    share: task.share ?? 100,
  });
  const { busy, error, run } = useAction();
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = (e) => {
    e.preventDefault();
    const body = { title: form.title, description: form.description, priority: form.priority, level: form.level };
    if (Number(form.quantity) !== (task.quantity ?? 1)) body.quantity = Number(form.quantity);
    if (Number(form.share) !== (task.share ?? 100)) body.share = Number(form.share);
    if (canEditDeadline && form.deadline !== toDateInput(task.deadline)) body.deadline = form.deadline;
    if (early && form.assignee !== (task.assignee?.id ?? '')) body.assignee = form.assignee || null;
    run(async () => {
      await api.patch(`/tasks/${task.id}`, body);
      onSaved();
      onClose();
    });
  };

  // Người nhận hiện tại có thể không nằm trong danh sách (ví dụ đã đổi nhóm uỷ quyền): vẫn hiện để không mất.
  const options = [...assignable.items];
  if (task.assignee && !options.some((u) => u.id === task.assignee.id)) options.unshift(task.assignee);

  return (
    <Modal title="Sửa thông tin công việc" onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        <Field label="Tiêu đề">
          <input value={form.title} onChange={set('title')} required maxLength={300} />
        </Field>
        <Field label="Mô tả">
          <textarea rows={4} value={form.description} onChange={set('description')} />
        </Field>
        <div className="grid-2">
          <Field label="Ưu tiên">
            <select value={form.priority} onChange={set('priority')}>
              {Object.entries(PRIORITY_LABELS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Mức độ phức tạp">
            <select value={form.level} onChange={set('level')}>
              {Object.entries(LEVEL_LABELS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Số lượng giao" hint="Số hồ sơ, văn bản, sản phẩm.">
            <input type="number" min="0.1" max="1000" step="0.1" value={form.quantity} onChange={set('quantity')} required />
          </Field>
          <Field label="Tỷ trọng (%)" hint={task.coordinationOf || task.role === 'chu_tri' ? 'Chủ trì và người phối hợp cộng lại không quá 100%.' : undefined}>
            <input type="number" min="1" max="100" value={form.share} onChange={set('share')} required />
          </Field>
          {early ? (
            <>
              <Field label="Hạn xử lý">
                <input type="date" min={todayInput()} value={form.deadline} onChange={set('deadline')} required />
              </Field>
              <Field label="Người thực hiện">
                <select value={form.assignee} onChange={set('assignee')}>
                  {task.status !== 'giao' && <option value="">— Chọn sau —</option>}
                  {options.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </Field>
            </>
          ) : task.selfReported ? (
            <Field label="Hạn xử lý" hint="Việc tự ghi nhận: lãnh đạo được điều chỉnh hạn người làm tự đặt (có lưu lịch sử).">
              <input type="date" min={todayInput()} value={form.deadline} onChange={set('deadline')} required />
            </Field>
          ) : (
            <p className="muted small span-2">Người thực hiện đã tiếp nhận: muốn đổi hạn phải qua đề nghị gia hạn; không đổi người thực hiện được nữa.</p>
          )}
        </div>
        <div className="row">
          <button className="btn btn-primary" disabled={busy}>
            Lưu
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Đóng
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Thông tin chấm KPI của công việc: khối lượng, điểm B/C/D (khi đã duyệt). */
function KpiMeta({ task }) {
  return (
    <>
      <div>
        <dt>Khối lượng</dt>
        <dd>
          {num(task.quantity ?? 1)} sản phẩm · {TASK_ROLE_LABELS[task.role ?? 'chu_tri']} {task.share ?? 100}%
          {task.status === 'hoan_thanh' && task.quantityDone != null && (
            <div className="muted small">Hoàn thành: {num(task.quantityDone)}</div>
          )}
        </dd>
      </div>
      {task.status === 'hoan_thanh' && task.scores && (
        <div>
          <dt>Điểm khi phê duyệt</dt>
          <dd>
            D = {task.scores.d ?? 100}
            {task.scores.b != null && ` · B = ${task.scores.b}`}
            {task.scores.c != null && ` · C = ${task.scores.c}`}
            {task.scores.note && <div className="muted small">Điều chỉnh: {task.scores.note}</div>}
            {task.scores.b == null && task.scores.c == null && <div className="muted small">B, C tự tính theo số lần trả lại và số ngày chậm.</div>}
          </dd>
        </div>
      )}
    </>
  );
}

/** Lãnh đạo sửa thông tin chấm KPI: số lượng, tỷ trọng, mức độ; cả khi việc đã hoàn thành (kỳ chưa chốt). */
function ClassifyModal({ task, onClose, onSaved }) {
  const done = task.status === 'hoan_thanh';
  const [form, setForm] = useState({
    quantity: task.quantity ?? 1,
    quantityDone: task.quantityDone ?? task.quantity ?? 1,
    share: task.share ?? 100,
    level: levelOf(task),
  });
  const { busy, error, run } = useAction();
  const setValue = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const submit = (e) => {
    e.preventDefault();
    const body = {
      quantity: Number(form.quantity),
      share: Number(form.share),
      level: form.level,
      ...(done ? { quantityDone: Number(form.quantityDone) } : {}),
    };
    run(async () => {
      await api.patch(`/tasks/${task.id}`, body);
      onSaved();
      onClose();
    });
  };
  return (
    <Modal title="Thông tin chấm KPI" onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        <p className="muted small">Kỳ KPI chứa hạn của việc này đã chốt thì không sửa được nữa.</p>
        <QuantityField value={form.quantity} onChange={(v) => setValue('quantity', v)} />
        <div className="grid-2">
          <Field label="Mức độ phức tạp">
            <select value={form.level} onChange={(e) => setValue('level', e.target.value)}>
              {Object.entries(LEVEL_LABELS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Tỷ trọng trách nhiệm (%)" hint="Chủ trì 100%; người phối hợp theo phần được giao.">
            <input type="number" min="1" max="100" value={form.share} onChange={(e) => setValue('share', e.target.value)} />
          </Field>
          {done && (
            <Field label="Số lượng hoàn thành">
              <input type="number" min="0" max={form.quantity} step="0.1" value={form.quantityDone} onChange={(e) => setValue('quantityDone', e.target.value)} />
            </Field>
          )}
        </div>
        <div className="row">
          <button className="btn btn-primary" disabled={busy}>
            Lưu
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Đóng
          </button>
        </div>
      </form>
    </Modal>
  );
}

function CancelModal({ task, onClose, onSaved }) {
  const [reason, setReason] = useState('');
  const { busy, error, run } = useAction();
  return (
    <Modal title="Huỷ công việc" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            await api.post(`/tasks/${task.id}/cancel`, { reason });
            onSaved();
            onClose();
          });
        }}
      >
        <p className="muted">Công việc đã huỷ không được tính vào KPI của người thực hiện.</p>
        <ErrorBox error={error} />
        <Field label="Lý do huỷ *">
          <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} required />
        </Field>
        <div className="row">
          <button className="btn btn-danger" disabled={busy}>
            Xác nhận huỷ
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Đóng
          </button>
        </div>
      </form>
    </Modal>
  );
}

function SubmitForm({ task, onDone }) {
  const [content, setContent] = useState('');
  const [files, setFiles] = useState([]);
  const [inputKey, setInputKey] = useState(0);
  const { busy, error, run } = useAction();
  const submit = (e) => {
    e.preventDefault();
    const fd = new FormData();
    fd.append('content', content);
    files.forEach((f) => fd.append('files', f));
    run(async () => {
      await api.post(`/tasks/${task.id}/submissions`, fd);
      setContent('');
      setFiles([]);
      setInputKey((k) => k + 1);
      onDone();
    });
  };
  return (
    <form className="card highlight" onSubmit={submit}>
      <h2>{task.status === 'tra_lai' ? 'Báo cáo lại kết quả (sau khi chỉnh sửa)' : 'Báo cáo kết quả thực hiện'}</h2>
      <ErrorBox error={error} />
      <Field label="Nội dung báo cáo">
        <textarea rows={4} value={content} onChange={(e) => setContent(e.target.value)} placeholder="Tóm tắt kết quả đã thực hiện, những điểm cần lưu ý…" />
      </Field>
      <Field label="Văn bản, tài liệu kết quả" hint="PDF, Word, Excel, ảnh… tối đa 10 file, tổng dung lượng không quá 4MB mỗi lần gửi.">
        <input key={inputKey} type="file" multiple onChange={(e) => setFiles([...e.target.files])} />
      </Field>
      <button className="btn btn-primary" disabled={busy || (!content.trim() && !files.length)}>
        {busy ? 'Đang gửi…' : 'Gửi báo cáo kết quả'}
      </button>
    </form>
  );
}

function Submission({ s, task, scoring, canReview, onDone, index }) {
  const [comment, setComment] = useState('');
  const qty = task.quantity ?? 1;
  const [score, setScore] = useState({ quantityDone: qty, d: 100, adjust: false, b: scoring?.bAuto ?? 100, c: scoring?.cAuto ?? 100, note: '' });
  const { busy, error, run } = useAction();
  const review = (result) =>
    run(async () => {
      const body = { result, comment: comment.trim() || undefined };
      if (result === 'dat') {
        Object.assign(body, { quantityDone: Number(score.quantityDone), d: score.d });
        if (score.adjust) Object.assign(body, { b: score.b, c: score.c, scoreNote: score.note.trim() || undefined });
      }
      await api.post(`/submissions/${s.id}/review`, body);
      onDone();
    });
  const adjusted = score.adjust && (score.b !== scoring?.bAuto || score.c !== scoring?.cAuto);
  const r = s.review;
  return (
    <div className="submission">
      <div className="submission-head">
        <strong>Lần báo cáo {index}</strong>
        <span className="muted small">
          {s.submittedBy?.name} · {formatDateTime(s.submittedAt)}
        </span>
        {r?.result && <span className={`badge ${r.result === 'dat' ? 'status-hoan_thanh' : 'status-tra_lai'}`}>{r.result === 'dat' ? 'Đã phê duyệt' : 'Trả lại chỉnh sửa'}</span>}
      </div>
      {s.content && <div className="prose">{s.content}</div>}
      <FileList files={s.files} />
      {r?.result && (
        <p className="review-note">
          <span className="muted small">
            {r.by?.name} · {formatDateTime(r.at)}:
          </span>{' '}
          {r.comment || <span className="muted">(không có nhận xét)</span>}
        </p>
      )}
      {canReview && (
        <div className="review-box">
          <ErrorBox error={error} />
          <Field label="Ý kiến của người duyệt" hint="Bắt buộc khi trả lại để chỉnh sửa.">
            <textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} />
          </Field>
          <fieldset className="fieldset">
            <legend>Chấm điểm khi phê duyệt (Mẫu số 02)</legend>
            <div className="score-grid">
              <Field label="Số lượng hoàn thành" hint={`Số lượng giao: ${num(qty)}. Chỉ tính sản phẩm đạt yêu cầu.`}>
                <input
                  type="number"
                  min="0"
                  max={qty}
                  step="0.1"
                  value={score.quantityDone}
                  onChange={(e) => setScore({ ...score, quantityDone: e.target.value })}
                />
              </Field>
              <Field label={`D – ${SCORE_NAMES.D}`} hint="Lãnh đạo chấm.">
                <ScoreSelect kind="D" value={score.d} onChange={(v) => setScore({ ...score, d: v })} />
              </Field>
              <div className="field">
                <span className="field-label">B, C tự tính</span>
                <span>
                  B = <strong>{scoring?.bAuto}</strong> <span className="muted small">({scoring?.returns ?? 0} lần trả lại)</span>
                </span>
                <span>
                  C = <strong>{scoring?.cAuto}</strong>{' '}
                  <span className="muted small">({scoring?.lateDays ? `chậm ${scoring.lateDays} ngày` : 'đúng hạn'})</span>
                </span>
              </div>
            </div>
            <label className="check">
              <input type="checkbox" checked={score.adjust} onChange={(e) => setScore({ ...score, adjust: e.target.checked })} /> Điều chỉnh điểm B, C (ghi rõ lý do)
            </label>
            {score.adjust && (
              <div className="score-grid">
                <Field label={`B – ${SCORE_NAMES.B}`}>
                  <ScoreSelect kind="B" value={score.b} autoValue={scoring?.bAuto} onChange={(v) => setScore({ ...score, b: v })} />
                </Field>
                <Field label={`C – ${SCORE_NAMES.C}`}>
                  <ScoreSelect kind="C" value={score.c} autoValue={scoring?.cAuto} onChange={(v) => setScore({ ...score, c: v })} />
                </Field>
                <Field label="Lý do điều chỉnh *">
                  <input value={score.note} onChange={(e) => setScore({ ...score, note: e.target.value })} maxLength={2000} />
                </Field>
              </div>
            )}
          </fieldset>
          <div className="row">
            <button className="btn btn-primary" disabled={busy || (adjusted && !score.note.trim())} onClick={() => review('dat')}>
              <IconCheck size={16} />
              Phê duyệt
            </button>
            <button className="btn btn-danger-outline" disabled={busy || !comment.trim()} onClick={() => review('tra_lai')}>
              Trả lại để chỉnh sửa
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ExtensionsSection({ task, extensions, p, onChange }) {
  const [form, setForm] = useState({ newDeadline: '', reason: '' });
  const [open, setOpen] = useState(false);
  const { busy, error, run } = useAction();
  const minDate = toDateInput(new Date(Math.max(new Date(task.deadline).getTime(), Date.now()) + 86400000));

  if (!extensions.length && !p.canRequestExtension) return null;
  return (
    <section className="card">
      <h2>Đề nghị gia hạn</h2>
      <ErrorBox error={error} />
      {extensions.map((e) => (
        <ExtensionItem key={e.id} e={e} canDecide={p.canDecideExtension} onChange={onChange} />
      ))}
      {p.canRequestExtension &&
        (open ? (
          <form
            className="subsection"
            onSubmit={(ev) => {
              ev.preventDefault();
              run(async () => {
                await api.post(`/tasks/${task.id}/extensions`, form);
                setOpen(false);
                setForm({ newDeadline: '', reason: '' });
                onChange();
              });
            }}
          >
            <div className="grid-2">
              <Field label="Hạn xử lý mới đề nghị *">
                <input type="date" min={minDate} value={form.newDeadline} onChange={(e) => setForm({ ...form, newDeadline: e.target.value })} required />
              </Field>
            </div>
            <Field label="Lý do *" hint="Nếu được đồng ý, hạn xử lý được dời và không bị tính trễ hạn.">
              <textarea rows={3} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} required minLength={5} />
            </Field>
            <div className="row">
              <button className="btn btn-primary" disabled={busy}>
                Gửi đề nghị
              </button>
              <button type="button" className="btn" onClick={() => setOpen(false)}>
                Đóng
              </button>
            </div>
          </form>
        ) : (
          <button className="btn" onClick={() => setOpen(true)}>
            Đề nghị gia hạn
          </button>
        ))}
    </section>
  );
}

export function ExtensionItem({ e, canDecide, onChange, showTask }) {
  const [note, setNote] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const { busy, error, run } = useAction();
  const decide = (approve) =>
    run(async () => {
      await api.post(`/extensions/${e.id}/decide`, { approve, note: note.trim() || undefined });
      onChange();
    });
  return (
    <div className="extension">
      <div className="submission-head">
        {showTask && e.task && (
          <Link to={`/viec/${e.task.id}`}>
            <strong>{e.task.title}</strong>
          </Link>
        )}
        <span>
          {formatDate(e.oldDeadline)} → <strong>{formatDate(e.newDeadline)}</strong>
        </span>
        <span className={`badge ext-${e.status}`}>{EXTENSION_LABELS[e.status]}</span>
      </div>
      <p>
        <span className="muted small">
          {e.requestedBy?.name} · {formatDateTime(e.createdAt)}:
        </span>{' '}
        {e.reason}
      </p>
      {e.decidedAt && (
        <p className="muted small">
          {e.decidedBy?.name} cho ý kiến lúc {formatDateTime(e.decidedAt)}
          {e.note ? `: ${e.note}` : ''}
        </p>
      )}
      {canDecide && e.status === 'cho_duyet' && (
        <div className="decide">
          <ErrorBox error={error} />
          {rejecting ? (
            <form
              className="row"
              onSubmit={(ev) => {
                ev.preventDefault();
                decide(false);
              }}
            >
              <input
                className="grow"
                value={note}
                onChange={(ev) => setNote(ev.target.value)}
                placeholder="Lý do không đồng ý (bắt buộc)"
                required
                autoFocus
              />
              <button className="btn btn-danger btn-small" disabled={busy || !note.trim()}>
                Gửi ý kiến
              </button>
              <button type="button" className="btn btn-small" onClick={() => setRejecting(false)}>
                Huỷ
              </button>
            </form>
          ) : (
            <div className="row">
              <button className="btn btn-primary btn-small" disabled={busy} onClick={() => decide(true)}>
                <IconCheck size={16} />
                Đồng ý gia hạn
              </button>
              <button className="btn btn-danger-outline btn-small" disabled={busy} onClick={() => setRejecting(true)}>
                Không đồng ý…
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Comments({ taskId, state }) {
  const { user } = useAuth();
  const [content, setContent] = useState('');
  const { busy, error, run } = useAction();
  return (
    <div>
      {state.loading && !state.data ? (
        <Loading />
      ) : state.data?.items.length ? (
        <ul className="comments">
          {state.data.items.map((c) => (
            <li key={c.id} className={c.author?.id === user.id ? 'mine' : ''}>
              <span className="muted small">
                {c.author?.name} · {formatDateTime(c.createdAt)}
              </span>
              <div className="prose">{c.content}</div>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>Chưa có ý kiến trao đổi.</Empty>
      )}
      <ErrorBox error={error || state.error} />
      <form
        className="comment-form"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            await api.post(`/tasks/${taskId}/comments`, { content });
            setContent('');
            state.reload();
          });
        }}
      >
        <textarea rows={2} value={content} onChange={(e) => setContent(e.target.value)} placeholder="Nhập ý kiến trao đổi…" required maxLength={5000} />
        <button className="btn" disabled={busy || !content.trim()}>
          Gửi ý kiến
        </button>
      </form>
    </div>
  );
}

function History({ task }) {
  const items = [
    ...task.statusHistory.map((h) => ({
      at: h.at,
      text:
        h.from === h.to
          ? h.note
          : h.from
            ? `${STATUS_LABELS[h.from]} → ${STATUS_LABELS[h.to]}`
            : `Tạo công việc (dự thảo)`,
      note: h.from === h.to ? null : h.note,
      by: h.by?.name,
    })),
    ...task.deadlineHistory.map((d) => ({
      at: d.at,
      text: `Điều chỉnh hạn xử lý ${formatDate(d.from)} → ${formatDate(d.to)}`,
      note: d.reason,
      by: d.by?.name,
    })),
  ].sort((a, b) => new Date(a.at) - new Date(b.at));
  return (
    <ol className="timeline">
      {items.map((h, i) => (
        <li key={i}>
          <span className="muted small">{formatDateTime(h.at)}</span>
          <span>
            {h.text}
            {h.by && <span className="muted"> · {h.by}</span>}
          </span>
          {h.note && <span className="muted small">{h.note}</span>}
        </li>
      ))}
    </ol>
  );
}
