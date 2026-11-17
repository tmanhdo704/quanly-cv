import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { Empty, ErrorBox, Field, FileList, Loading, Modal, StatusBadge, useAction, useApi } from '../components/ui.jsx';
import {
  DIFFICULTY_LABELS,
  EXTENSION_LABELS,
  formatDate,
  formatDateTime,
  PRIORITY_LABELS,
  STATUS_LABELS,
  toDateInput,
  todayInput,
} from '../labels.js';
import { ComplexityBadge } from './Catalog.jsx';
import { useAssignableUsers } from './TaskNew.jsx';

export default function TaskDetail() {
  const { id } = useParams();
  const location = useLocation();
  const detail = useApi(() => api.get(`/tasks/${id}`), [id]);
  const comments = useApi(() => api.get(`/tasks/${id}/comments`), [id]);

  if (detail.loading && !detail.data) return <Loading />;
  if (detail.error) return <ErrorBox error={detail.error} />;

  const { task, submissions, extensions, permissions: p } = detail.data;
  const reload = () => {
    detail.reload();
    window.dispatchEvent(new Event('notifications:changed'));
  };

  return (
    <div className="detail">
      <p>
        <Link to="/viec" className="muted">
          ← Danh sách công việc
        </Link>
      </p>
      {location.state?.flash && <div className="alert alert-error">{location.state.flash}</div>}

      <div className="card">
        <div className="detail-head">
          <h1>{task.title}</h1>
          <StatusBadge status={task.status} overdue={task.isOverdue} />
        </div>
        <dl className="meta">
          <div>
            <dt>Người giao</dt>
            <dd>{task.createdBy?.name}</dd>
          </div>
          <div>
            <dt>Người nhận</dt>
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
            <dt>Ưu tiên · Độ khó</dt>
            <dd>
              {PRIORITY_LABELS[task.priority]} · {DIFFICULTY_LABELS[task.difficulty]}
            </dd>
          </div>
          <div>
            <dt>Ngày giao</dt>
            <dd>{formatDateTime(task.assignedAt)}</dd>
          </div>
          {task.status === 'hoan_thanh' && (
            <div>
              <dt>Hoàn thành</dt>
              <dd>
                Nộp {formatDateTime(task.completedAt)}, duyệt bởi {task.approvedBy?.name}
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
        <h2>Bài nộp</h2>
        {submissions.length ? (
          submissions.map((s, i) => (
            <Submission key={s.id} s={s} canReview={p.canReview && i === 0 && !s.review?.result} onDone={reload} index={submissions.length - i} />
          ))
        ) : (
          <Empty>Chưa có bài nộp.</Empty>
        )}
      </section>

      <ExtensionsSection task={task} extensions={extensions} p={p} onChange={reload} />

      <section className="card">
        <h2>Trao đổi</h2>
        <Comments taskId={task.id} state={comments} />
      </section>

      <section className="card">
        <h2>Lịch sử</h2>
        <History task={task} />
      </section>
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
          {busy ? 'Đang tải lên…' : '+ Đính kèm văn bản'}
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

  const any = p.canAssign || p.canAccept || p.canStart || p.canEdit || p.canCancel;
  if (!any) return null;
  return (
    <div className="subsection">
      <ErrorBox error={error} />
      <div className="row">
        {p.canAccept && (
          <button className="btn btn-primary" disabled={busy} onClick={() => act('accept')}>
            Nhận việc
          </button>
        )}
        {p.canStart && (
          <button className="btn btn-primary" disabled={busy} onClick={() => act('start')}>
            Bắt đầu làm
          </button>
        )}
        {p.canAssign && (
          <button className="btn btn-primary" disabled={busy || !task.assignee} onClick={() => act('assign')} title={task.assignee ? '' : 'Chọn người nhận trước (bấm Sửa)'}>
            Giao việc
          </button>
        )}
        {p.canEdit && (
          <button className="btn" onClick={() => setModal('edit')}>
            Sửa
          </button>
        )}
        {p.canCancel && (
          <button className="btn btn-danger-outline" onClick={() => setModal('cancel')}>
            Huỷ việc
          </button>
        )}
      </div>
      {modal === 'edit' && <EditModal task={task} onClose={() => setModal(null)} onSaved={onChange} />}
      {modal === 'cancel' && <CancelModal task={task} onClose={() => setModal(null)} onSaved={onChange} />}
    </div>
  );
}

function EditModal({ task, onClose, onSaved }) {
  const early = ['tao', 'giao'].includes(task.status);
  const assignable = useAssignableUsers();
  const [form, setForm] = useState({
    title: task.title,
    description: task.description ?? '',
    priority: task.priority,
    difficulty: task.difficulty,
    deadline: toDateInput(task.deadline),
    assignee: task.assignee?.id ?? '',
  });
  const { busy, error, run } = useAction();
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = (e) => {
    e.preventDefault();
    const body = { title: form.title, description: form.description, priority: form.priority, difficulty: form.difficulty };
    if (early) {
      if (form.deadline !== toDateInput(task.deadline)) body.deadline = form.deadline;
      if (form.assignee !== (task.assignee?.id ?? '')) body.assignee = form.assignee || null;
    }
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
    <Modal title="Sửa công việc" onClose={onClose}>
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
          <Field label="Độ khó">
            <select value={form.difficulty} onChange={set('difficulty')}>
              {Object.entries(DIFFICULTY_LABELS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          {early ? (
            <>
              <Field label="Hạn xử lý">
                <input type="date" min={todayInput()} value={form.deadline} onChange={set('deadline')} required />
              </Field>
              <Field label="Người nhận">
                <select value={form.assignee} onChange={set('assignee')}>
                  {task.status === 'tao' && <option value="">— Chọn sau —</option>}
                  {options.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </Field>
            </>
          ) : (
            <p className="muted small span-2">Chuyên viên đã nhận việc: muốn đổi hạn phải qua yêu cầu gia hạn; không đổi người nhận được nữa.</p>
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
        <p className="muted">Việc đã huỷ không được tính vào KPI của người nhận.</p>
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
      <h2>{task.status === 'tra_lai' ? 'Nộp lại bài' : 'Nộp bài'}</h2>
      <ErrorBox error={error} />
      <Field label="Nội dung, ghi chú">
        <textarea rows={4} value={content} onChange={(e) => setContent(e.target.value)} placeholder="Tóm tắt kết quả, những điểm cần lưu ý…" />
      </Field>
      <Field label="File kết quả" hint="Tối đa 10 file, mỗi file 20MB.">
        <input key={inputKey} type="file" multiple onChange={(e) => setFiles([...e.target.files])} />
      </Field>
      <button className="btn btn-primary" disabled={busy || (!content.trim() && !files.length)}>
        {busy ? 'Đang nộp…' : 'Nộp bài'}
      </button>
    </form>
  );
}

function Submission({ s, canReview, onDone, index }) {
  const [comment, setComment] = useState('');
  const { busy, error, run } = useAction();
  const review = (result) =>
    run(async () => {
      await api.post(`/submissions/${s.id}/review`, { result, comment: comment.trim() || undefined });
      onDone();
    });
  const r = s.review;
  return (
    <div className="submission">
      <div className="submission-head">
        <strong>Lần nộp {index}</strong>
        <span className="muted small">
          {s.submittedBy?.name} · {formatDateTime(s.submittedAt)}
        </span>
        {r?.result && <span className={`badge ${r.result === 'dat' ? 'status-hoan_thanh' : 'status-tra_lai'}`}>{r.result === 'dat' ? 'Đạt' : 'Trả lại'}</span>}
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
          <Field label="Nhận xét" hint="Bắt buộc khi trả lại.">
            <textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} />
          </Field>
          <div className="row">
            <button className="btn btn-primary" disabled={busy} onClick={() => review('dat')}>
              Duyệt đạt
            </button>
            <button className="btn btn-danger-outline" disabled={busy || !comment.trim()} onClick={() => review('tra_lai')}>
              Trả lại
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
      <h2>Gia hạn</h2>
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
              <Field label="Hạn mới đề nghị *">
                <input type="date" min={minDate} value={form.newDeadline} onChange={(e) => setForm({ ...form, newDeadline: e.target.value })} required />
              </Field>
            </div>
            <Field label="Lý do *" hint="Lãnh đạo duyệt thì hạn được dời và không bị tính trễ.">
              <textarea rows={3} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} required minLength={5} />
            </Field>
            <div className="row">
              <button className="btn btn-primary" disabled={busy}>
                Gửi yêu cầu
              </button>
              <button type="button" className="btn" onClick={() => setOpen(false)}>
                Đóng
              </button>
            </div>
          </form>
        ) : (
          <button className="btn" onClick={() => setOpen(true)}>
            Xin gia hạn
          </button>
        ))}
    </section>
  );
}

export function ExtensionItem({ e, canDecide, onChange, showTask }) {
  const [note, setNote] = useState('');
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
          {e.decidedBy?.name} xử lý lúc {formatDateTime(e.decidedAt)}
          {e.note ? `: ${e.note}` : ''}
        </p>
      )}
      {canDecide && e.status === 'cho_duyet' && (
        <div className="review-box">
          <ErrorBox error={error} />
          <Field label="Ghi chú" hint="Bắt buộc khi từ chối.">
            <input value={note} onChange={(ev) => setNote(ev.target.value)} />
          </Field>
          <div className="row">
            <button className="btn btn-primary" disabled={busy} onClick={() => decide(true)}>
              Đồng ý
            </button>
            <button className="btn btn-danger-outline" disabled={busy || !note.trim()} onClick={() => decide(false)}>
              Từ chối
            </button>
          </div>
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
        <Empty>Chưa có trao đổi.</Empty>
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
        <textarea rows={2} value={content} onChange={(e) => setContent(e.target.value)} placeholder="Viết trao đổi…" required maxLength={5000} />
        <button className="btn" disabled={busy || !content.trim()}>
          Gửi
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
            : `Tạo công việc`,
      note: h.from === h.to ? null : h.note,
      by: h.by?.name,
    })),
    ...task.deadlineHistory.map((d) => ({
      at: d.at,
      text: `Đổi hạn ${formatDate(d.from)} → ${formatDate(d.to)}`,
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
