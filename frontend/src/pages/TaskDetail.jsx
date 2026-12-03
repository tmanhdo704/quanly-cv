import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { useOnDataChange } from '../live.js';
import { Empty, ErrorBox, Field, FileList, Loading, Modal, StatusBadge, useAction, useApi } from '../components/ui.jsx';
import {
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
import { ContinuousField, PointsFields, pointsPayload, QuantityField, UnplannedField } from '../components/KpiFields.jsx';
import { coefOf, num, TASK_ROLE_LABELS } from '../labels.js';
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

  const { task, submissions, extensions, coordination = [], scoring, permissions: p, drafts = [] } = detail.data;
  // Việc có dự thảo trên DNIS đang được tiện ích theo dõi: trình, trả, duyệt làm trên DNIS, phần mềm tự ghi.
  const viaDnis = drafts.some((d) => ['auto', 'confirmed'].includes(d.link) && !d.goneAt);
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

      {/* Màn hình rộng: nội dung bên trái, "Quá trình xử lý" thành cột bên phải. */}
      <div className="detail-grid">
      <div className="detail-main">
      <div className="card">
        <div className="detail-head">
          <h1>{task.title}</h1>
          <StatusBadge status={task.status} overdue={task.isOverdue} />
        </div>
        <NextStep task={task} p={p} extensions={extensions} viaDnis={viaDnis} />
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
              {task.deadlineTentative && <TentativeDeadline task={task} canConfirm={p.canEdit} onDone={reload} />}
            </dd>
          </div>
          <div>
            <dt>Ưu tiên · Nhóm</dt>
            <dd>
              {PRIORITY_LABELS[task.priority]} · Nhóm {levelOf(task)}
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
        {task.transferredTo && (
          <div className="alert alert-info">
            Công việc đã được chuyển giao: <Link to={`/viec/${task.transferredTo}`}>xem việc của người nhận</Link>. Việc này vẫn tính vào khối lượng giao của{' '}
            {task.assignee?.name ?? 'người thực hiện cũ'} (không tính hoàn thành).
          </div>
        )}
        {task.transferredFrom && (
          <div className="alert alert-info">
            Việc nhận chuyển giao từ người khác (<Link to={`/viec/${task.transferredFrom}`}>xem việc gốc</Link>): tính là nhiệm vụ nhận thêm.
          </div>
        )}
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
              Nhóm: <ComplexityBadge level={task.catalog.complexity} />
              {task.catalog.points != null && <span> · Điểm chấm theo danh mục: {num(task.catalog.points)}</span>}
              {task.catalog.ref2935 && <span className="muted"> · STT QĐ 2935: {task.catalog.ref2935}</span>}
            </div>
          </div>
        )}

        <SourceFiles task={task} canAttach={p.canAttachSource} onChange={reload} />
        <Actions task={task} p={p} onChange={reload} />
      </div>

      {p.canSubmit && <SubmitForm task={task} onDone={reload} viaDnis={viaDnis} />}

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

      <DraftsSection drafts={drafts} canManage={p.canReturn} onChange={reload} />

      <ReturnsSection task={task} submissions={submissions} p={p} onChange={reload} />

      <ExtensionsSection task={task} extensions={extensions} p={p} onChange={reload} />

      <section className="card">
        <h2>Ý kiến trao đổi</h2>
        <Comments taskId={task.id} state={comments} />
      </section>
      </div>

      <section className="card detail-history">
        <h2>Quá trình xử lý</h2>
        <History task={task} />
      </section>
      </div>
    </div>
  );
}

/** Ô "Bước tiếp theo": nói rõ người đang xem cần làm gì với công việc này. */
function NextStep({ task, p, extensions, viaDnis }) {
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
  } else if (p.canSubmit && task.status === 'tra_lai' && viaDnis) {
    title = 'Dự thảo bị trả lại để chỉnh sửa';
    body = (
      <>
        Xem ý kiến trên DNIS và ở mục <strong>Các lần bị trả</strong>. Chỉnh sửa dự thảo rồi <strong>trình lại trên DNIS</strong>: phần mềm tự ghi lần trình, đồng chí không phải báo cáo ở đây.
      </>
    );
  } else if (p.canSubmit && viaDnis) {
    title = 'Đang thực hiện';
    body = (
      <>
        Dự thảo của việc này đang theo dõi trên DNIS. Xong thì <strong>trình trên DNIS</strong>: phần mềm tự ghi, không phải báo cáo ở đây.
      </>
    );
  } else if (p.canSubmit && task.status === 'tra_lai') {
    title = 'Kết quả bị trả lại để chỉnh sửa';
    body = (
      <>
        Đọc ý kiến của {leader} ở mục <strong>Kết quả thực hiện</strong> hoặc <strong>Các lần bị trả</strong>, chỉnh sửa, rồi gửi lại ở mục <strong>Báo cáo lại kết quả</strong> bên dưới.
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
  } else if (isAssignee && task.status === 'nop' && viaDnis) {
    title = 'Đã trình trên DNIS';
    body = <>Đang chờ {leader} xem trên DNIS. Lãnh đạo trả hay chuyển văn thư, phần mềm tự ghi và báo cho đồng chí.</>;
  } else if (isAssignee && task.status === 'nop') {
    title = 'Đã gửi báo cáo kết quả';
    body = <>Đang chờ {leader} phê duyệt. Đồng chí sẽ nhận được thông báo khi có kết quả.</>;
  } else if (p.canReview && viaDnis) {
    title = `${assignee} đã trình dự thảo trên DNIS`;
    body = (
      <>
        Xử lý trên DNIS như thường lệ: <strong>Chuyển Văn thư</strong> là duyệt, <strong>Trả Chuyên viên</strong> là trả lại. Phần mềm tự ghi sau lần đồng bộ kế tiếp, không phải bấm ở đây.
      </>
    );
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
  } else if (task.status === 'huy' && task.transferredTo) {
    title = 'Công việc đã chuyển giao';
    body = <>Vẫn tính vào khối lượng giao của người thực hiện cũ, không tính hoàn thành.</>;
  } else if (task.status === 'huy') {
    title = 'Công việc đã huỷ';
    body = <>Không tính vào đánh giá.</>;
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

  const any = p.canAssign || p.canAccept || p.canStart || p.canEdit || p.canCancel || p.canDecline || p.canClassify || p.canTransfer;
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
            Sửa thông tin chấm điểm
          </button>
        )}
        {p.canTransfer && (
          <button className="btn" onClick={() => setModal('transfer')}>
            Chuyển giao…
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
      {modal === 'transfer' && <TransferModal task={task} onClose={() => setModal(null)} onSaved={onChange} />}
      {modal === 'cancel' && <CancelModal task={task} onClose={() => setModal(null)} onSaved={onChange} />}
      {modal === 'decline' && <DeclineModal task={task} onClose={() => setModal(null)} onDone={onChange} />}
      {modal === 'request' && (
        <RequestModal task={task} canExtend={p.canRequestExtension} onClose={() => setModal(null)} onDone={onChange} />
      )}
    </div>
  );
}

/** Lãnh đạo chuyển trên DNIS không ghi hạn, văn bản cũng không ghi: phần mềm tạm đặt, chưa tính chậm. */
function TentativeDeadline({ task, canConfirm, onDone }) {
  const { busy, error, run } = useAction();
  const open = !['hoan_thanh', 'huy'].includes(task.status);
  return (
    <div className="small">
      <span className="warn">Hạn tạm</span> <span className="muted">(DNIS và văn bản không ghi hạn): chưa tính chậm.</span>
      {canConfirm && open && (
        <div>
          <button
            type="button"
            className="btn btn-small"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await api.patch(`/tasks/${task.id}`, { confirmDeadline: true });
                onDone();
              })
            }
          >
            Xác nhận hạn này
          </button>{' '}
          <span className="muted">hoặc đặt hạn khác ở Sửa thông tin.</span>
        </div>
      )}
      <ErrorBox error={error} />
    </div>
  );
}

function EditModal({ task, onClose, onSaved }) {
  const early = ['tao', 'giao', 'tu_choi'].includes(task.status);
  const canEditDeadline = early || task.selfReported || task.deadlineTentative;
  const assignable = useAssignableUsers();
  const [form, setForm] = useState({
    title: task.title,
    description: task.description ?? '',
    priority: task.priority,
    deadline: toDateInput(task.deadline),
    assignee: task.assignee?.id ?? '',
    quantity: task.quantity ?? 1,
    share: task.share ?? 100,
    unplanned: Boolean(task.unplanned),
    continuous: Boolean(task.continuous),
  });
  const [score, setScore] = useState({ level: levelOf(task), points: task.points ?? task.catalog?.points ?? '' });
  const { busy, error, run } = useAction();
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = (e) => {
    e.preventDefault();
    const body = { title: form.title, description: form.description, priority: form.priority, unplanned: form.unplanned, continuous: form.continuous };
    if (score.level !== levelOf(task) || Number(score.points) !== (task.points ?? task.catalog?.points)) Object.assign(body, pointsPayload(score, task.catalog));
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
        <PointsFields value={score} onChange={setScore} catalog={task.catalog} />
        <UnplannedField checked={form.unplanned} onChange={(v) => setForm({ ...form, unplanned: v })} />
        <ContinuousField checked={form.continuous} onChange={(v) => setForm({ ...form, continuous: v })} />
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
          <Field label="Số lượng giao" hint="Số hồ sơ, văn bản, sản phẩm.">
            <input type="number" min="0.1" max="1000" step="0.1" value={form.quantity} onChange={set('quantity')} required />
          </Field>
          <Field label="Tỷ lệ tham gia (%)" hint={task.coordinationOf || task.role === 'chu_tri' ? 'Chủ trì và người phối hợp cộng lại không quá 100%.' : undefined}>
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
          ) : task.selfReported || task.deadlineTentative ? (
            <Field
              label="Hạn xử lý"
              hint={task.deadlineTentative ? 'Hạn tạm do phần mềm đặt: lãnh đạo được đặt lại (có lưu lịch sử).' : 'Việc tự ghi nhận: lãnh đạo được điều chỉnh hạn người làm tự đặt (có lưu lịch sử).'}
            >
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

/** Thông tin chấm điểm của công việc: điểm, hệ số, khối lượng, các yếu tố trừ điểm. */
function KpiMeta({ task }) {
  const { user } = useAuth();
  const vc = user?.unit?.kind === 'vien_chuc';
  const points = vc ? null : (task.points ?? task.catalog?.points);
  const qty = task.quantity ?? 1;
  const share = task.share ?? 100;
  const late = task.status === 'hoan_thanh' && !task.deadlineTentative && task.completedAt && new Date(task.completedAt) > new Date(task.deadline);
  return (
    <>
      {!vc && (
      <div>
        <dt>Điểm chấm · hệ số</dt>
        <dd>
          {points != null ? (
            <>
              {num(points)} điểm · hệ số {num(coefOf(points))}
            </>
          ) : (
            '—'
          )}
          {task.unplanned && <div className="muted small">Nhiệm vụ đột xuất, phát sinh (không cộng vào khối lượng giao)</div>}
          {task.continuous && <div className="muted small">Việc cập nhật liên tục (bị trả không trừ điểm)</div>}
        </dd>
      </div>
      )}
      <div>
        <dt>Khối lượng</dt>
        <dd>
          {num(qty)} sản phẩm · {TASK_ROLE_LABELS[task.role ?? 'chu_tri']} {share}%
          {points != null && <div className="muted small">Quy đổi: {num(qty * coefOf(points) * (share / 100))}</div>}
          {task.status === 'hoan_thanh' && task.quantityDone != null && <div className="muted small">Hoàn thành: {num(task.quantityDone)}</div>}
        </dd>
      </div>
      {((task.majorReturns > 0 && !task.continuous) || late) && (
        <div>
          <dt>Trừ điểm</dt>
          <dd>
            {task.majorReturns > 0 && !task.continuous && <div>Trả lại do sai sót lớn {task.majorReturns} lần: chất lượng còn {Math.max(0, 100 - 25 * task.majorReturns)}%</div>}
            {late &&
              (task.objectiveDelay ? (
                <div>
                  Chậm hạn do nguyên nhân khách quan (không trừ): <span className="muted">{task.objectiveDelay.note}</span>
                </div>
              ) : (
                <div>Chậm hạn: tiến độ còn 75%</div>
              ))}
          </dd>
        </div>
      )}
    </>
  );
}

/** Lãnh đạo sửa thông tin chấm điểm: nhóm, điểm, số lượng, tỷ lệ tham gia; cả khi việc đã hoàn thành (kỳ chưa chốt). */
function ClassifyModal({ task, onClose, onSaved }) {
  const done = task.status === 'hoan_thanh';
  const late = done && !task.deadlineTentative && task.completedAt && new Date(task.completedAt) > new Date(task.deadline);
  const [form, setForm] = useState({
    quantity: task.quantity ?? 1,
    quantityDone: task.quantityDone ?? task.quantity ?? 1,
    share: task.share ?? 100,
    unplanned: Boolean(task.unplanned),
    continuous: Boolean(task.continuous),
    objective: Boolean(task.objectiveDelay),
    objectiveNote: task.objectiveDelay?.note ?? '',
  });
  const [score, setScore] = useState({ level: levelOf(task), points: task.points ?? task.catalog?.points ?? '' });
  const { busy, error, run } = useAction();
  const setValue = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const submit = (e) => {
    e.preventDefault();
    const body = {
      quantity: Number(form.quantity),
      share: Number(form.share),
      unplanned: form.unplanned,
      continuous: form.continuous,
      ...(done ? { quantityDone: Number(form.quantityDone) } : {}),
    };
    if (score.level !== levelOf(task) || Number(score.points) !== (task.points ?? task.catalog?.points)) Object.assign(body, pointsPayload(score, task.catalog));
    if (late && (form.objective !== Boolean(task.objectiveDelay) || (form.objective && form.objectiveNote !== (task.objectiveDelay?.note ?? '')))) {
      body.objectiveDelay = form.objective ? form.objectiveNote.trim() : null;
    }
    run(async () => {
      await api.patch(`/tasks/${task.id}`, body);
      onSaved();
      onClose();
    });
  };
  return (
    <Modal title="Thông tin chấm điểm" onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        <p className="muted small">Kỳ đánh giá chứa hạn của việc này đã chốt thì không sửa được nữa.</p>
        <PointsFields value={score} onChange={setScore} catalog={task.catalog} />
        <QuantityField value={form.quantity} onChange={(v) => setValue('quantity', v)} />
        <div className="grid-2">
          <Field label="Tỷ lệ tham gia (%)" hint="Chủ trì 100%; người phối hợp theo phần được giao.">
            <input type="number" min="1" max="100" value={form.share} onChange={(e) => setValue('share', e.target.value)} />
          </Field>
          {done && (
            <Field label="Số lượng hoàn thành">
              <input type="number" min="0" max={form.quantity} step="0.1" value={form.quantityDone} onChange={(e) => setValue('quantityDone', e.target.value)} />
            </Field>
          )}
        </div>
        <UnplannedField checked={form.unplanned} onChange={(v) => setValue('unplanned', v)} />
        <ContinuousField checked={form.continuous} onChange={(v) => setValue('continuous', v)} />
        {late && (
          <fieldset className="fieldset">
            <legend>Chậm hạn</legend>
            <label className="check">
              <input type="checkbox" checked={form.objective} onChange={(e) => setValue('objective', e.target.checked)} /> Chậm do nguyên nhân khách quan đã được xác nhận
              (không trừ điểm tiến độ)
            </label>
            {form.objective && (
              <Field label="Nguyên nhân khách quan *" hint="Ví dụ: cơ quan khác chậm cung cấp số liệu dù đã đề nghị đúng hạn bằng văn bản; cấp trên thay đổi yêu cầu…">
                <input value={form.objectiveNote} onChange={(e) => setValue('objectiveNote', e.target.value)} required minLength={5} maxLength={2000} />
              </Field>
            )}
          </fieldset>
        )}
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

/** Chuyển giao việc đang làm cho người khác (người cũ vẫn bị tính khối lượng giao, không tính hoàn thành). */
function TransferModal({ task, onClose, onSaved }) {
  const navigate = useNavigate();
  const assignable = useAssignableUsers();
  const [form, setForm] = useState({ assignee: '', deadline: toDateInput(task.deadline), reason: '' });
  const { busy, error, run } = useAction();
  const minDate = todayInput();
  return (
    <Modal title="Chuyển giao cho người khác" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            const { task: created } = await api.post(`/tasks/${task.id}/transfer`, {
              assignee: form.assignee,
              reason: form.reason,
              ...(form.deadline && form.deadline !== toDateInput(task.deadline) ? { deadline: form.deadline } : {}),
            });
            onSaved();
            onClose();
            navigate(`/viec/${created.id}`);
          });
        }}
      >
        <p className="muted">
          Dùng khi {task.assignee?.name ?? 'người thực hiện'} không hoàn thành được việc. Theo hướng dẫn, việc này vẫn tính vào khối lượng giao của người cũ (không tính
          hoàn thành); người nhận được tính là nhiệm vụ nhận thêm.
        </p>
        <ErrorBox error={error || assignable.error} />
        <div className="grid-2">
          <Field label="Người nhận *">
            <select value={form.assignee} onChange={(e) => setForm({ ...form, assignee: e.target.value })} required>
              <option value="">— Chọn —</option>
              {assignable.items
                .filter((u) => u.id !== task.assignee?.id)
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Hạn xử lý của người nhận">
            <input type="date" min={minDate} value={form.deadline} onChange={(e) => setForm({ ...form, deadline: e.target.value })} required />
          </Field>
        </div>
        <Field label="Lý do chuyển giao *">
          <textarea rows={3} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} required minLength={5} maxLength={2000} />
        </Field>
        <div className="row">
          <button className="btn btn-primary" disabled={busy || !form.assignee}>
            Chuyển giao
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

const RETURN_SOURCES = { van_thu: 'Văn thư trả', trinh_ky: 'Trình ký bị trả', lanh_dao: 'Lãnh đạo trả', khac: 'Khác' };

/** Mọi lần công việc bị trả: trả trong phần mềm và trả trên DNIS (lãnh đạo ghi lại). */
const DRAFT_STEP = { trinh: 'Trình ký', tra: 'Bị trả', duyet: 'Lãnh đạo duyệt', ban_hanh: 'Ban hành', khac: '' };

/** Dự thảo trên DNIS gắn với việc này: các bước trình, trả, duyệt, ban hành tiện ích đã đọc (giờ trên DNIS). */
function DraftsSection({ drafts, canManage, onChange }) {
  const { busy, error, run } = useAction();
  if (!drafts.length) return null;
  const unlink = (d) =>
    window.confirm('Bỏ gắn dự thảo này khỏi công việc? Các mốc đã ghi vẫn giữ; phần mềm thôi đọc tiếp dự thảo này.') &&
    run(async () => {
      await api.post(`/dnis-drafts/${d.id}/link`, { task: null });
      onChange();
    });
  return (
    <section className="card">
      <h2>Dự thảo trên DNIS</h2>
      <ErrorBox error={error} />
      {drafts.map((d) => (
        <div key={d.id} className="draft-block">
          <div className="row-between">
            <div>
              <strong>{d.summary || 'Dự thảo'}</strong>
              {d.number && <span className="muted"> · {d.number}</span>}
              <div className="muted small">
                {d.link === 'auto' ? `Tự gắn: ${d.linkNote}` : d.linkNote}
                {d.issuedAt && ` · Đã ban hành ${formatDate(d.issuedAt)}`}
                {d.goneAt && ' · Có thể đã bị xoá trên DNIS'}
              </div>
            </div>
            {canManage && (
              <button type="button" className="btn btn-small" disabled={busy} onClick={() => unlink(d)}>
                Bỏ gắn
              </button>
            )}
          </div>
          <ul className="timeline small">
            {d.steps.map((s, i) => (
              <li key={i}>
                {formatDateTime(s.at)} · {s.by} · {s.action}
                {s.kind === 'tra' && s.to?.length > 0 && ` → ${s.to.join(', ')}`}
                {DRAFT_STEP[s.kind] && s.kind !== 'trinh' && s.action !== DRAFT_STEP[s.kind] ? ` (${DRAFT_STEP[s.kind]})` : ''}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

function ReturnsSection({ task, submissions, p, onChange }) {
  const [open, setOpen] = useState(false);
  const { busy, error, run } = useAction();
  const rows = [
    ...submissions
      // Lần trả tiện ích tự ghi đã có ở dòng DNIS bên dưới: không hiện hai lần.
      .filter((s) => s.review?.result === 'tra_lai' && !(s.review.dnisActId && (task.dnisReturns ?? []).some((r) => r.actId === s.review.dnisActId)))
      .map((s) => ({ key: s.id, at: s.review.at, where: 'Trả trong phần mềm', by: s.review.by?.name, note: s.review.comment, major: s.review.majorError })),
    ...(task.dnisReturns ?? []).map((r) => ({ key: r.id ?? r._id, at: r.at, where: `DNIS: ${RETURN_SOURCES[r.source]}`, by: r.auto ? 'Tiện ích tự' : r.recordedBy?.name, note: r.note, major: r.major, auto: r.auto, dnis: true })),
  ].sort((a, b) => new Date(a.at) - new Date(b.at));
  const canRecord = p.canReturn;
  if (!rows.length && !canRecord) return null;
  const remove = (r) =>
    window.confirm('Xoá lần bị trả này (ghi nhầm)?') &&
    run(async () => {
      await api.del(`/tasks/${task.id}/returns/${r.key}`);
      onChange();
    });
  return (
    <section className="card">
      <div className="row-between">
        <h2>Các lần bị trả{rows.length ? ` (${rows.length})` : ''}</h2>
        {canRecord && (
          <button type="button" className="btn btn-small" onClick={() => setOpen(true)}>
            Ghi lần bị trả trên DNIS
          </button>
        )}
      </div>
      <ErrorBox error={error} />
      {rows.length ? (
        <div className="table-wrap">
          <table className="data-table responsive">
            <thead>
              <tr>
                <th>Ngày</th>
                <th>Nơi trả</th>
                <th>Nội dung</th>
                <th>Điểm</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td data-label="Ngày">{formatDate(r.at)}</td>
                  <td data-label="Nơi trả">
                    {r.where}
                    {r.by && <div className="muted small">{r.dnis ? `${r.by} ghi` : r.by}</div>}
                  </td>
                  <td className="col-title">{r.note}</td>
                  <td data-label="Điểm">{task.continuous ? 'Không trừ (cập nhật liên tục)' : r.major ? 'Trừ 25% chất lượng' : r.auto ? 'Chưa phân loại (chưa trừ)' : 'Không trừ'}</td>
                  <td>
                    {r.dnis && canRecord && (
                      <button type="button" className="btn btn-small btn-danger-outline" disabled={busy} onClick={() => remove(r)}>
                        Xoá
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted small">Chưa bị trả lần nào.</p>
      )}
      {open && <ReturnModal task={task} onClose={() => setOpen(false)} onDone={onChange} />}
    </section>
  );
}

function ReturnModal({ task, onClose, onDone }) {
  const [form, setForm] = useState({ at: toDateInput(new Date()), source: 'van_thu', note: '' });
  const [major, setMajor] = useState(null);
  const canRedo = ['nop', 'hoan_thanh'].includes(task.status);
  const [redo, setRedo] = useState(canRedo);
  const { busy, error, run } = useAction();
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      await api.post(`/tasks/${task.id}/returns`, { ...form, major: task.continuous ? false : major, redo: canRedo && redo });
      onDone();
      onClose();
    });
  };
  return (
    <Modal title="Ghi lần bị trả trên DNIS" onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        <p className="muted small">Mọi lần bị trả đều được đếm vào kết quả theo dõi. Chỉ sai sót lớn về nội dung mới trừ điểm.</p>
        <div className="grid-2">
          <Field label="Ngày bị trả *">
            <input type="date" value={form.at} max={toDateInput(new Date())} onChange={set('at')} required />
          </Field>
          <Field label="Nơi trả *">
            <select value={form.source} onChange={set('source')}>
              {Object.entries(RETURN_SOURCES).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Nội dung phải chỉnh sửa *">
          <textarea rows={3} value={form.note} onChange={set('note')} required minLength={3} maxLength={2000} />
        </Field>
        {task.continuous ? (
          <p className="muted small">Việc cập nhật liên tục: ghi nhận, không trừ điểm.</p>
        ) : (
          <fieldset className="fieldset">
            <legend>Loại *</legend>
            <label className="check">
              <input type="radio" name="return-major" checked={major === true} onChange={() => setMajor(true)} /> Sai sót lớn về nội dung (sai căn cứ, thẩm quyền, số liệu; thiếu nội
              dung bắt buộc; phải đính chính, thu hồi): trừ 25% điểm chất lượng
            </label>
            <label className="check">
              <input type="radio" name="return-major" checked={major === false} onChange={() => setMajor(false)} /> Câu chữ, thể thức, theo chỉ đạo mới hoặc góp ý của cơ quan khác:
              không trừ điểm
            </label>
          </fieldset>
        )}
        {canRedo && (
          <fieldset className="fieldset">
            <legend>Văn bản hiện ở đâu</legend>
            <label className="check">
              <input type="radio" name="return-redo" checked={redo} onChange={() => setRedo(true)} /> Đã về lại chuyên viên để làm tiếp: việc trở về <strong>Trả lại</strong>, chuyên viên
              sửa rồi báo cáo lại
            </label>
            <label className="check">
              <input type="radio" name="return-redo" checked={!redo} onChange={() => setRedo(false)} /> Đã sửa xong trên DNIS: chỉ ghi nhận, giữ nguyên trạng thái
            </label>
          </fieldset>
        )}
        <div className="row">
          <button className="btn btn-primary" disabled={busy || (major == null && !task.continuous) || form.note.trim().length < 3}>
            {busy ? 'Đang ghi…' : 'Ghi nhận'}
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Đóng
          </button>
        </div>
      </form>
    </Modal>
  );
}

function SubmitForm({ task, onDone, viaDnis }) {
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
  const heading = task.status === 'tra_lai' ? 'Báo cáo lại kết quả (sau khi chỉnh sửa)' : 'Báo cáo kết quả thực hiện';
  const form = (
    <form className={viaDnis ? 'submit-inline' : 'card highlight'} onSubmit={submit}>
      {!viaDnis && <h2>{heading}</h2>}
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
  if (!viaDnis) return form;
  // Trình trên DNIS thì phần mềm tự ghi; báo cáo tay chỉ để dự phòng (kết quả không qua DNIS).
  return (
    <details className="card">
      <summary className="muted">{heading} bằng tay (chỉ khi kết quả không trình qua DNIS)</summary>
      {form}
    </details>
  );
}

function Submission({ s, task, scoring, canReview, onDone, index }) {
  const [comment, setComment] = useState('');
  const qty = task.quantity ?? 1;
  const [quantityDone, setQuantityDone] = useState(qty);
  const [objective, setObjective] = useState({ on: false, note: '' });
  // Trả lại: bắt buộc chọn sai sót lớn (trừ 25% chất lượng) hay chỉnh sửa nhỏ (không trừ).
  const [majorError, setMajorError] = useState(null);
  const { busy, error, run } = useAction();
  const review = (result) =>
    run(async () => {
      const body = { result, comment: comment.trim() || undefined };
      if (result === 'dat') {
        body.quantityDone = Number(quantityDone);
        if (scoring?.late && objective.on) body.objectiveDelay = objective.note.trim();
      } else if (!task.continuous) body.majorError = majorError;
      await api.post(`/submissions/${s.id}/review`, body);
      onDone();
    });
  const r = s.review;
  return (
    <div className="submission">
      <div className="submission-head">
        <strong>Lần báo cáo {index}</strong>
        <span className="muted small">
          {s.submittedBy?.name} · {formatDateTime(s.submittedAt)}
        </span>
        {r?.result && <span className={`badge ${r.result === 'dat' ? 'status-hoan_thanh' : 'status-tra_lai'}`}>{r.result === 'dat' ? 'Đã phê duyệt' : 'Trả lại chỉnh sửa'}</span>}
        {r?.result === 'tra_lai' && r.majorError != null && (
          <span className="badge outcome-chua_den_han">{r.majorError ? 'Sai sót lớn (trừ 25% chất lượng)' : 'Chỉnh sửa nhỏ (không trừ)'}</span>
        )}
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
            <legend>Khi phê duyệt</legend>
            <div className="score-grid">
              <Field label="Số lượng hoàn thành" hint={`Số lượng giao: ${num(qty)}. Chỉ tính sản phẩm đạt yêu cầu.`}>
                <input type="number" min="0" max={qty} step="0.1" value={quantityDone} onChange={(e) => setQuantityDone(e.target.value)} />
              </Field>
              <div className="field">
                <span className="field-label">Tự tính</span>
                <span>
                  Chất lượng: <strong>{scoring?.qualityPct ?? 100}%</strong>{' '}
                  <span className="muted small">({scoring?.majorReturns ? `trả lại do sai sót lớn ${scoring.majorReturns} lần` : 'không có lần trả lại do sai sót lớn'})</span>
                </span>
                <span>
                  Tiến độ: <strong>{scoring?.late && !objective.on ? '75%' : '100%'}</strong>{' '}
                  <span className="muted small">({scoring?.late ? `báo cáo chậm ${scoring.lateDays} ngày` : 'đúng hạn'})</span>
                </span>
              </div>
            </div>
            {scoring?.late && (
              <>
                <label className="check">
                  <input type="checkbox" checked={objective.on} onChange={(e) => setObjective({ ...objective, on: e.target.checked })} /> Chậm do nguyên nhân khách quan (không trừ điểm
                  tiến độ)
                </label>
                {objective.on && (
                  <Field label="Nguyên nhân khách quan *" hint="Ví dụ: cơ quan khác chậm cung cấp số liệu dù đã đề nghị đúng hạn bằng văn bản; sự cố hệ thống được xác nhận…">
                    <input value={objective.note} onChange={(e) => setObjective({ ...objective, note: e.target.value })} maxLength={2000} />
                  </Field>
                )}
              </>
            )}
          </fieldset>
          <fieldset className="fieldset">
            <legend>Khi trả lại để chỉnh sửa</legend>
            {task.continuous ? (
              <p className="muted small">Việc cập nhật liên tục: lần trả lại được ghi nhận, không trừ điểm.</p>
            ) : (
              <>
                <label className="check">
                  <input type="radio" name={`major-${s.id}`} checked={majorError === true} onChange={() => setMajorError(true)} /> Sai sót lớn về nội dung (sai căn cứ, thẩm quyền,
                  số liệu; thiếu nội dung bắt buộc…): trừ 25% điểm chất lượng
                </label>
                <label className="check">
                  <input type="radio" name={`major-${s.id}`} checked={majorError === false} onChange={() => setMajorError(false)} /> Chỉnh sửa nhỏ (câu chữ, thể thức, theo chỉ đạo
                  mới): không trừ điểm
                </label>
              </>
            )}
          </fieldset>
          <div className="row">
            <button className="btn btn-primary" disabled={busy || (scoring?.late && objective.on && objective.note.trim().length < 5)} onClick={() => review('dat')}>
              <IconCheck size={16} />
              Phê duyệt
            </button>
            <button
              className="btn btn-danger-outline"
              disabled={busy || !comment.trim() || (majorError == null && !task.continuous)}
              title={majorError == null && !task.continuous ? 'Chọn loại trả lại (sai sót lớn hay chỉnh sửa nhỏ)' : ''}
              onClick={() => review('tra_lai')}
            >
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
        <p className="muted small">Chưa có ý kiến trao đổi.</p>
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
      by: h.byName ? `${h.byName} (trên DNIS)` : h.by?.name,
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
