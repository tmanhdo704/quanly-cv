import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api, attachFiles, MAX_FILE_MB } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { hasUnread, useOnDataChange } from '../live.js';
import { Empty, ErrorBox, Field, FileList, Loading, Modal, StatusBadge, useAction, useApi } from '../components/ui.jsx';
import {
  levelOf,
  formatDate,
  formatDateTime,
  PRIORITY_LABELS,
  STATUS_LABELS,
  toDateInput,
  todayInput,
  catalogName,
} from '../labels.js';
import { RequestModal } from '../components/TaskActions.jsx';
import { ContinuousField, PointsFields, pointsPayload, UnplannedField } from '../components/KpiFields.jsx';
import { coefOf, num, OUTPUT_KINDS, OUTPUT_OTHER, TASK_ROLE_LABELS, VIEWED_CONFIRM } from '../labels.js';
import { ComplexityBadge } from './Catalog.jsx';
import { useAssignableUsers } from './TaskNew.jsx';
import { IconAttach, IconCheck, IconViewed } from '../components/icons.jsx';
import { LevelBadge, OriginBadge } from '../components/LevelBadge.jsx';

export default function TaskDetail() {
  const { id } = useParams();
  const location = useLocation();
  const { can } = useAuth();
  const navigate = useNavigate();
  const detail = useApi(`/tasks/${id}`);
  // Lời báo từ trang trước chỉ hiện một lần: tải lại trang thì không còn.
  const [flash] = useState(location.state?.flash);
  useEffect(() => {
    if (location.state?.flash) navigate('.', { replace: true, state: null });
  }, [location.state, navigate]);
  // Đang xem việc thì các thông báo của việc này coi như đã đọc.
  const seen = detail.data?.task?.updatedAt;
  useEffect(() => {
    if (!seen || !hasUnread()) return;
    api
      .post(`/notifications/task/${id}/read`)
      .then((r) => r.read && window.dispatchEvent(new Event('notifications:changed')))
      .catch(() => {});
  }, [id, seen]);
  const comments = useApi(`/tasks/${id}/comments`);
  useOnDataChange(() => {
    detail.reload();
    comments.reload();
  });

  if (detail.loading && !detail.data) return <Loading />;
  if (detail.error) return <ErrorBox error={detail.error} />;

  const { task, submissions, coordination = [], scoring, permissions: p, drafts = [] } = detail.data;
  // Việc có nguồn DNIS (dự thảo đang theo dõi, việc do tiện ích tạo, văn bản đến từ DNIS chưa xử lý xong): thao tác làm trên DNIS, Rõ Việc chỉ hiển thị.
  const dnis = p.dnis;
  // Việc phối hợp: "Người thực hiện" là người xử lý chính; danh sách người phối hợp nằm ở cột phải.
  const group = [task, ...coordination];
  const main = group.find((t) => t.role !== 'phoi_hop');
  const coordinators = group.filter((t) => t.role === 'phoi_hop' && (t.status !== 'huy' || t.id === task.id));
  const reload = detail.reload; // số đếm trên menu: client.js tự hỏi lại sau mỗi lần ghi

  return (
    <div className="detail">
      {flash && <div className="alert alert-error">{flash}</div>}

      {/* Màn hình rộng: nội dung bên trái, "Quá trình xử lý" thành cột bên phải. */}
      <div className="detail-grid">
      <div className="detail-main">
      <div className="card">
        <div className="detail-head">
          <h1>{task.title}</h1>
          <span className="badges">
            <OriginBadge origin={dnis ? 'dnis' : 'rieng'} />
            <StatusBadge status={task.status} />
          </span>
        </div>
        {!dnis && <RoleNote task={task} />}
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
            <dt>{task.selfReported ? 'Người đề nghị' : 'Người giao việc'}</dt>
            <dd>{task.createdBy?.name}</dd>
          </div>
          <div>
            <dt>Người thực hiện</dt>
            <dd>{(main ?? task).assignee?.name ?? '—'}</dd>
          </div>
          <div>
            <dt>Hạn xử lý</dt>
            <dd>
              {formatDate(task.deadline)}
              {task.originalDeadline && toDateInput(task.originalDeadline) !== toDateInput(task.deadline) && (
                <span className="muted small"> (ban đầu {formatDate(task.originalDeadline)})</span>
              )}
              {task.deadlineTentative && <TentativeDeadline task={task} canConfirm={p.canEdit || p.canConfirmDeadline} inline={p.dnis} onDone={reload} />}
            </dd>
          </div>
          <div>
            <dt>Ưu tiên · Mức độ</dt>
            <dd>
              {PRIORITY_LABELS[task.priority]} · <LevelBadge level={levelOf(task)} full />
              {task.selfReported && <div className="muted small">{selfReportNote(task)}</div>}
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
                Báo cáo lúc {formatDateTime(task.completedAt)}, {task.approvedBy ? `phê duyệt: ${task.approvedBy.name}` : 'không qua phê duyệt'}
              </dd>
            </div>
          )}
          {task.status === 'huy' && (
            <div>
              <dt>{requestRejected(task) ? 'Lý do không duyệt' : 'Lý do huỷ'}</dt>
              <dd>{task.cancelReason}</dd>
            </div>
          )}
        </dl>
        {task.viewState === 'da_duyet' && <div className="alert alert-info">Lãnh đạo đã duyệt: việc chỉ cần xem, không phải nộp sản phẩm, không tính vào đánh giá.</div>}
        {task.requiredOutput && !['hoan_thanh', 'huy'].includes(task.status) && (
          <div className="alert alert-info">
            Lãnh đạo yêu cầu nộp{task.role === 'phoi_hop' && task.coordinationOf ? ' cho người xử lý chính' : ''}: <strong>{task.requiredOutput.kind}</strong>
            {task.requiredOutput.note && ` – ${task.requiredOutput.note}`}
          </div>
        )}
        {task.transferredTo && (
          <div className="alert alert-info">
            Công việc đã được chuyển giao: {can('xem_toan_phong') ? <Link to={`/viec/${task.transferredTo}`}>xem việc của người nhận</Link> : 'người khác làm tiếp'}. Việc này vẫn tính vào khối lượng giao của{' '}
            {task.assignee?.name ?? 'người thực hiện cũ'} (không tính hoàn thành).
          </div>
        )}
        {task.transferredFrom && (
          <div className="alert alert-info">
            Việc nhận chuyển giao từ người khác{' '}
            {can('xem_toan_phong') && (
              <>
                (<Link to={`/viec/${task.transferredFrom}`}>xem việc gốc</Link>)
              </>
            )}
            : tính là nhiệm vụ nhận thêm.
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
            <div className="small">Công việc: {catalogName(task.catalog)}</div>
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

      {p.canSubmit && <SubmitForm key={task.id} task={task} noReview={p.noReview} returned={task.status === 'tra_lai' ? submissions[0]?.review?.comment : null} onDone={reload} />}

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
              index={submissions.slice(i).filter((x) => !x.viewOnly).length}
            />
          ))
        ) : (
          <Empty>Chưa có báo cáo kết quả.</Empty>
        )}
      </section>

      {p.canTransfer && <TransferSection task={task} onSaved={reload} />}

      <DraftsSection drafts={drafts} canManage={p.canReturn} onChange={reload} />

      <ReturnsSection task={task} submissions={submissions} p={p} onChange={reload} />

      {(p.canComment || comments.data?.items?.length > 0) && (
        <section className="card">
          <h2>Ý kiến trao đổi</h2>
          <Comments taskId={task.id} state={comments} canComment={p.canComment} />
        </section>
      )}
      </div>

      <div className="detail-side">
        <section className="card">
          <h2>Quá trình xử lý</h2>
          <History task={task} />
        </section>
        {coordinators.length > 0 && <Coordinators items={coordinators} currentId={task.id} />}
      </div>
      </div>
    </div>
  );
}

/** Mọi người phối hợp của việc. Chỉ người xem được toàn phòng mới mở được việc của người khác. */
function Coordinators({ items, currentId }) {
  const { user, can } = useAuth();
  return (
    <section className="card">
      <h2>Người phối hợp ({items.length})</h2>
      <ul className="coordinators">
        {items.map((c) => (
          <li key={c.id}>
            {c.id !== currentId && can('xem_toan_phong') ? <Link to={`/viec/${c.id}`}>{c.assignee?.name ?? '—'}</Link> : <strong>{c.assignee?.name ?? '—'}</strong>}
            {c.assignee?.id === user.id && ' (bạn)'}
            <span className="muted small">
              {' '}
              · {c.share}% · {STATUS_LABELS[c.status]}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Ghi chú ngắn về vai trò của người xem (chỉ giữ những gì không có ở huy hiệu trạng thái). */
function RoleNote({ task }) {
  const { user } = useAuth();
  const isAssignee = task.assignee?.id === user.id;
  if (isAssignee && task.role === 'phoi_hop' && task.coordinationOf && ['dang_lam', 'tra_lai', 'nop'].includes(task.status)) {
    return <div className="alert alert-info small">Đồng chí phối hợp việc này.{task.status === 'dang_lam' && !task.requiredOutput && ' Chỉ cần xem, không phải làm gì thì bấm Đã xem.'}</div>;
  }
  return null;
}

function SourceFiles({ task, canAttach, onChange }) {
  const { busy, error, run } = useAction();
  const upload = (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    if (!files.length) return;
    const fd = new FormData();
    run(async () => {
      await attachFiles(fd, files);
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

  const any = p.canDecideRequest || p.canAssign || p.canMarkViewed || p.canEdit || p.canCancel || p.canAsk || p.canClassify;
  if (!any) return null;
  return (
    <div className="subsection">
      <ErrorBox error={error} />
      <div className="row">
        {p.canDecideRequest && (
          <>
            <button className="btn btn-primary" disabled={busy} onClick={() => setModal('approve')}>
              <IconCheck size={16} />
              Duyệt
            </button>
            <button className="btn btn-danger-outline" disabled={busy} onClick={() => setModal('reject')}>
              Không duyệt
            </button>
          </>
        )}
        {p.canMarkViewed && (
          <button className="btn" disabled={busy} onClick={() => window.confirm(p.noReview ? 'Việc này chỉ cần xem, không phải nộp gì? Việc sẽ hoàn thành luôn và không tính vào đánh giá.' : VIEWED_CONFIRM) && act('viewed')} title="Việc chỉ cần xem, không phải nộp gì">
            <IconViewed size={16} />
            Đã xem (không phải nộp)
          </button>
        )}
        {p.canAsk && !p.canComment && (
          <button className="btn" disabled={busy} onClick={() => setModal('request')}>
            Gửi ý kiến
          </button>
        )}
        {p.canAssign && (
          <button className="btn btn-primary" disabled={busy || !task.assignee} onClick={() => act('assign')} title={task.assignee ? '' : 'Chọn người thực hiện trước (bấm Sửa thông tin)'}>
            Giao việc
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
        {p.canCancel && (
          <button className="btn btn-danger-outline" onClick={() => setModal('cancel')}>
            Huỷ công việc
          </button>
        )}
      </div>
      {modal === 'edit' && <EditModal task={task} onClose={() => setModal(null)} onSaved={onChange} />}
      {modal === 'classify' && <ClassifyModal task={task} onClose={() => setModal(null)} onSaved={onChange} />}
      {modal === 'cancel' && <CancelModal task={task} onClose={() => setModal(null)} onSaved={onChange} />}
      {modal === 'approve' && <ApproveRequestModal task={task} onClose={() => setModal(null)} onSaved={onChange} />}
      {modal === 'reject' && <RejectRequestModal task={task} onClose={() => setModal(null)} onSaved={onChange} />}
      {modal === 'request' && <RequestModal task={task} onClose={() => setModal(null)} onDone={onChange} />}
    </div>
  );
}

/** Lãnh đạo chuyển trên DNIS không ghi hạn, văn bản cũng không ghi: phần mềm tạm đặt, chưa tính chậm. */
function TentativeDeadline({ task, canConfirm, inline, onDone }) {
  const { busy, error, run } = useAction();
  const [other, setOther] = useState('');
  const open = !['hoan_thanh', 'huy'].includes(task.status);
  return (
    <div className="small">
      <span className="warn">Hạn tạm</span>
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
          {inline ? (
            <>
              <input type="date" min={todayInput()} value={other} onChange={(e) => setOther(e.target.value)} />{' '}
              <button
                type="button"
                className="btn btn-small"
                disabled={busy || !other}
                onClick={() =>
                  run(async () => {
                    await api.patch(`/tasks/${task.id}`, { deadline: other });
                    onDone();
                  })
                }
              >
                Đặt hạn
              </button>
            </>
          ) : null}
        </div>
      )}
      <ErrorBox error={error} />
    </div>
  );
}

function EditModal({ task, onClose, onSaved }) {
  const early = ['tao', 'giao'].includes(task.status);
  // Hạn đã qua mà không đổi thì giữ nguyên, không bắt nhập hạn mới khi chỉ sửa nội dung khác.
  const oldDeadline = toDateInput(task.deadline);
  const assignable = useAssignableUsers();
  const [form, setForm] = useState({
    title: task.title,
    description: task.description ?? '',
    priority: task.priority,
    deadline: toDateInput(task.deadline),
    assignee: task.assignee?.id ?? '',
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
    if (Number(form.share) !== (task.share ?? 100)) body.share = Number(form.share);
    if (form.deadline !== oldDeadline) body.deadline = form.deadline;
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
          <Field label="Tỷ lệ tham gia (%)">
            <input type="number" min="1" max="100" value={form.share} onChange={set('share')} required />
          </Field>
          {early ? (
            <>
              <Field label="Hạn xử lý">
                <input type="date" min={form.deadline === oldDeadline ? undefined : todayInput()} value={form.deadline} onChange={set('deadline')} required />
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
          ) : (
            <Field label="Hạn xử lý">
              <input type="date" min={form.deadline === oldDeadline ? undefined : todayInput()} value={form.deadline} onChange={set('deadline')} required />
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

/** Thông tin chấm điểm của công việc: điểm, hệ số, khối lượng, các yếu tố trừ điểm. */
function KpiMeta({ task }) {
  const { user } = useAuth();
  const vc = user?.unit?.kind === 'vien_chuc';
  const points = vc ? null : (task.points ?? task.catalog?.points);
  const qty = task.quantity ?? 1;
  const share = task.share ?? 100;
  const late = task.status === 'hoan_thanh' && !task.viewState && !task.deadlineTentative && task.completedAt && new Date(task.completedAt) > new Date(task.deadline);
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
          {task.unplanned && <div className="muted small">Nhiệm vụ đột xuất, phát sinh</div>}
          {task.continuous && <div className="muted small">Việc cập nhật liên tục</div>}
        </dd>
      </div>
      )}
      <div>
        <dt>Khối lượng</dt>
        <dd>
          {qty !== 1 && `${num(qty)} sản phẩm · `}{TASK_ROLE_LABELS[task.role ?? 'chu_tri']} {share}%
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
      share: Number(form.share),
      unplanned: form.unplanned,
      continuous: form.continuous,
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
        <PointsFields value={score} onChange={setScore} catalog={task.catalog} />
        <div className="grid-2">
          <Field label="Tỷ lệ tham gia (%)">
            <input type="number" min="1" max="100" value={form.share} onChange={(e) => setValue('share', e.target.value)} />
          </Field>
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
              <Field label="Nguyên nhân khách quan *">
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
function TransferSection({ task, onSaved }) {
  const navigate = useNavigate();
  const assignable = useAssignableUsers();
  const [form, setForm] = useState({ assignee: '', deadline: toDateInput(task.deadline), reason: '' });
  const { busy, error, run } = useAction();
  const minDate = todayInput();
  return (
    <section className="card">
      <h2>Chuyển giao cho người khác</h2>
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
            navigate(`/viec/${created.id}`);
          });
        }}
      >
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
        </div>
      </form>
    </section>
  );
}

/** Việc do chuyên viên tự đề nghị: ghi người duyệt (việc cũ trước khi có bước duyệt chỉ ghi "tự ghi nhận"). */
function selfReportNote(task) {
  if (task.status === 'de_nghi') return 'Đề nghị ghi nhận việc, chờ lãnh đạo duyệt';
  if (requestRejected(task)) return 'Đề nghị ghi nhận việc, không được duyệt';
  const approved = task.statusHistory?.find((h) => h.from === 'de_nghi' && h.to === 'dang_lam');
  if (approved) return `Việc tự đề nghị, ${approved.by?.name ?? 'lãnh đạo'} đã duyệt ngày ${formatDate(approved.at)}`;
  return 'Việc tự ghi nhận';
}

const requestRejected = (task) => task.status === 'huy' && task.statusHistory?.at(-1)?.from === 'de_nghi';

/** Duyệt đề nghị ghi nhận việc: lãnh đạo tự chọn nhóm và điểm (chỉ điền sẵn khi việc lấy từ danh mục). */
function ApproveRequestModal({ task, onClose, onSaved }) {
  const { user } = useAuth();
  const cat = task.catalog?.points != null ? task.catalog : null;
  const [score, setScore] = useState({ level: cat?.complexity ?? '', points: cat?.points ?? '' });
  const { busy, error, run } = useAction();
  const scored = user?.unit?.kind !== 'vien_chuc';
  return (
    <Modal title="Duyệt đề nghị ghi nhận việc" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            await api.post(`/tasks/${task.id}/request/approve`, scored ? pointsPayload(score, task.catalog) : {});
            onSaved();
            onClose();
          });
        }}
      >
        <ErrorBox error={error} />
        <p className="small muted">{task.title}</p>
        {scored && <PointsFields value={score} onChange={setScore} catalog={task.catalog} />}
        <div className="row">
          <button className="btn btn-primary" disabled={busy}>
            Duyệt
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Đóng
          </button>
        </div>
      </form>
    </Modal>
  );
}

function RejectRequestModal({ task, onClose, onSaved }) {
  const [reason, setReason] = useState('');
  const { busy, error, run } = useAction();
  return (
    <Modal title="Không duyệt đề nghị" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            await api.post(`/tasks/${task.id}/request/reject`, { reason });
            onSaved();
            onClose();
          });
        }}
      >
        <ErrorBox error={error} />
        <Field label="Lý do *">
          <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} required autoFocus />
        </Field>
        <div className="row">
          <button className="btn btn-danger" disabled={busy || !reason.trim()}>
            Không duyệt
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
      .filter((s) => !s.viewOnly && s.review?.result === 'tra_lai' && !(s.review.dnisActId && (task.dnisReturns ?? []).some((r) => r.actId === s.review.dnisActId)))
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

const DRAFT = 'qlcv.bao-cao:';
/** Báo cáo đang gõ được giữ trong thẻ trình duyệt theo người và việc: sang mục khác, hết phiên rồi quay lại vẫn còn. */
function useDraft(key) {
  const [text, setText] = useState(() => {
    try {
      return sessionStorage.getItem(key) ?? '';
    } catch {
      return '';
    }
  });
  const change = (v) => {
    setText(v);
    try {
      if (v) sessionStorage.setItem(key, v);
      else sessionStorage.removeItem(key);
    } catch {
      /* trình duyệt chặn lưu: chỉ mất phần giữ nháp */
    }
  };
  return [text, change];
}

function SubmitForm({ task, noReview, returned, onDone }) {
  const { user } = useAuth();
  const [content, setContent] = useDraft(`${DRAFT}${user.id}:${task.id}`);
  const [files, setFiles] = useState([]);
  const [inputKey, setInputKey] = useState(0);
  const { busy, error, run } = useAction();
  const submit = (e) => {
    e.preventDefault();
    const fd = new FormData();
    fd.append('content', content);
    run(async () => {
      try {
        await attachFiles(fd, files);
        await api.post(`/tasks/${task.id}/submissions`, fd);
      } catch (err) {
        // Đứt mạng lúc nhận trả lời thì có thể đã nộp xong: tải lại để trang hiện đúng trạng thái.
        if (err.status === 0 || err.status === 409) onDone();
        throw err;
      }
      setContent('');
      setFiles([]);
      setInputKey((k) => k + 1);
      onDone();
    });
  };
  const heading = task.status === 'tra_lai' ? 'Báo cáo lại kết quả (sau khi chỉnh sửa)' : 'Báo cáo kết quả thực hiện';
  return (
    <form className="card highlight" onSubmit={submit}>
      <h2>{heading}</h2>
      {noReview && <p className="muted small">Việc lãnh đạo tự thực hiện: gửi báo cáo là hoàn thành, không qua phê duyệt.</p>}
      {returned && (
        <div className="alert alert-info">
          <strong>Lãnh đạo yêu cầu chỉnh sửa:</strong> {returned}
        </div>
      )}
      <ErrorBox error={error} />
      <Field label="Nội dung báo cáo">
        <textarea rows={4} value={content} onChange={(e) => setContent(e.target.value)} readOnly={busy} />
      </Field>
      <Field label="Văn bản, tài liệu kết quả" hint={`Mỗi file tối đa ${MAX_FILE_MB}MB`}>
        <input key={inputKey} type="file" multiple onChange={(e) => setFiles([...e.target.files])} />
      </Field>
      <button className="btn btn-primary" disabled={busy || (!content.trim() && !files.length)}>
        {busy ? 'Đang gửi…' : noReview ? 'Báo cáo và hoàn thành' : 'Gửi báo cáo kết quả'}
      </button>
    </form>
  );
}

/** Lãnh đạo xem xét "Đã xem": đồng ý không phải nộp, hoặc chọn sản phẩm bắt buộc phải nộp. */
function ViewedReview({ s, onDone }) {
  const [kind, setKind] = useState('');
  const [note, setNote] = useState('');
  const { busy, error, run } = useAction();
  const review = (body) =>
    run(async () => {
      await api.post(`/submissions/${s.id}/review`, body);
      onDone();
    });
  const needNote = kind === OUTPUT_OTHER;
  return (
    <div className="review-box">
      <ErrorBox error={error} />
      <div className="row">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => review({ result: 'dat' })}>
          <IconCheck size={16} />
          Duyệt: không phải nộp
        </button>
      </div>
      <fieldset className="fieldset">
        <legend>Nếu phải nộp sản phẩm</legend>
        <div className="grid-2">
          <Field label="Cần nộp *">
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">— Chọn —</option>
              {OUTPUT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </Field>
          <Field label={needNote ? 'Ghi rõ cần nộp gì *' : 'Ghi chú thêm'}>
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
          </Field>
        </div>
        <button
          type="button"
          className="btn btn-danger-outline"
          disabled={busy || !kind || (needNote && !note.trim())}
          onClick={() => review({ result: 'tra_lai', requiredOutput: kind, comment: note.trim() || undefined })}
        >
          Yêu cầu nộp
        </button>
      </fieldset>
    </div>
  );
}

function Submission({ s, task, scoring, canReview, onDone, index }) {
  const [comment, setComment] = useState('');
  const [objective, setObjective] = useState({ on: false, note: '' });
  // Trả lại: bắt buộc chọn sai sót lớn (trừ 25% chất lượng) hay chỉnh sửa nhỏ (không trừ).
  const [majorError, setMajorError] = useState(null);
  const { busy, error, run } = useAction();
  const review = (result) =>
    run(async () => {
      const body = { result, comment: comment.trim() || undefined };
      if (result === 'dat') {
        if (scoring?.late && objective.on) body.objectiveDelay = objective.note.trim();
      } else if (!task.continuous) body.majorError = majorError;
      await api.post(`/submissions/${s.id}/review`, body);
      onDone();
    });
  const r = s.review;
  return (
    <div className="submission">
      <div className="submission-head">
        <strong>{s.viewOnly ? 'Đã xem' : `Lần báo cáo ${index}`}</strong>
        <span className="muted small">
          {s.submittedBy?.name} · {formatDateTime(s.submittedAt)}
        </span>
        {r?.result && <span className={`badge ${r.result === 'dat' ? 'status-hoan_thanh' : 'status-tra_lai'}`}>{s.viewOnly ? (r.result === 'dat' ? 'Không phải nộp' : 'Phải nộp sản phẩm') : r.result === 'dat' ? 'Đã phê duyệt' : 'Trả lại chỉnh sửa'}</span>}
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
      {canReview && s.viewOnly && <ViewedReview s={s} onDone={onDone} />}
      {canReview && !s.viewOnly && (
        <div className="review-box">
          <ErrorBox error={error} />
          <Field label="Ý kiến của người duyệt">
            <textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} />
          </Field>
          <fieldset className="fieldset">
            <legend>Khi phê duyệt</legend>
            <div className="score-grid">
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
                  <Field label="Nguyên nhân khách quan *">
                    <input value={objective.note} onChange={(e) => setObjective({ ...objective, note: e.target.value })} maxLength={2000} />
                  </Field>
                )}
              </>
            )}
          </fieldset>
          {!task.continuous && (
            <fieldset className="fieldset">
              <legend>Khi trả lại để chỉnh sửa</legend>
              <label className="check">
                <input type="radio" name={`major-${s.id}`} checked={majorError === true} onChange={() => setMajorError(true)} /> Sai sót lớn về nội dung: trừ 25% điểm chất lượng
              </label>
              <label className="check">
                <input type="radio" name={`major-${s.id}`} checked={majorError === false} onChange={() => setMajorError(false)} /> Chỉnh sửa nhỏ: không trừ điểm
              </label>
            </fieldset>
          )}
          <div className="row">
            <button className="btn btn-primary" disabled={busy || (scoring?.late && objective.on && objective.note.trim().length < 5)} onClick={() =>
                (majorError == null || window.confirm('Đồng chí đang chọn loại trả lại nhưng bấm Phê duyệt. Vẫn phê duyệt kết quả này?')) && review('dat')
              }>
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

function Comments({ taskId, state, canComment }) {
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
      {canComment && (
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
        <textarea rows={2} aria-label="Ý kiến" value={content} onChange={(e) => setContent(e.target.value)} required maxLength={5000} />
        <button className="btn" disabled={busy || !content.trim()}>
          Gửi ý kiến
        </button>
      </form>
      )}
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
            : h.to === 'de_nghi'
              ? 'Gửi đề nghị ghi nhận việc'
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
