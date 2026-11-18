import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { emptyRow, rowsToPayload, TaskRows } from '../components/TaskRows.jsx';
import { ErrorBox, FileList, Loading, StatusBadge, useAction, useApi } from '../components/ui.jsx';
import { formatDate, formatDateTime } from '../labels.js';
import { useOnDataChange } from '../live.js';
import { DocStatus, Progress } from './Documents.jsx';
import { useAssignableUsers } from './TaskNew.jsx';
import { IconAttach, IconBack, IconPlus } from '../components/icons.jsx';

function AddTasks({ doc, onDone }) {
  const users = useAssignableUsers();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState([emptyRow()]);
  const { busy, error, setError, run } = useAction();
  if (!open)
    return (
      <button className="btn btn-primary" onClick={() => setOpen(true)}>
        <IconPlus size={16} />
        Giao thêm việc
      </button>
    );
  return (
    <form
      className="subsection"
      onSubmit={(e) => {
        e.preventDefault();
        const tasks = rowsToPayload(rows);
        if (!tasks.length) return setError(new Error('Nhập ít nhất một dòng công việc.'));
        run(async () => {
          await api.post(`/documents/${doc.id}/tasks`, { tasks });
          setRows([emptyRow()]);
          setOpen(false);
          onDone();
        });
      }}
    >
      <h3>Giao thêm việc</h3>
      <ErrorBox error={error} />
      <TaskRows rows={rows} setRows={setRows} users={users.items} defaultDeadline={doc.deadline} />
      <div className="row">
        <button className="btn btn-primary" disabled={busy}>
          {busy ? 'Đang giao…' : 'Giao việc'}
        </button>
        <button type="button" className="btn" onClick={() => setOpen(false)}>
          Đóng
        </button>
      </div>
    </form>
  );
}

function DocFiles({ doc, canManage, onChange }) {
  const { busy, error, run } = useAction();
  const upload = (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    if (!files.length) return;
    const fd = new FormData();
    files.forEach((f) => fd.append('files', f));
    run(async () => {
      await api.post(`/documents/${doc.id}/files`, fd);
      onChange();
    });
  };
  const remove = (f) =>
    window.confirm(`Xoá file "${f.name}"?`) &&
    run(async () => {
      await api.del(`/documents/${doc.id}/files/${f.id}`);
      onChange();
    });
  return (
    <div className="subsection">
      <h3>File văn bản</h3>
      <ErrorBox error={error} />
      {doc.files?.length ? <FileList files={doc.files} onRemove={canManage ? remove : undefined} /> : <p className="muted small">Chưa đính kèm file.</p>}
      {canManage && (
        <label className="btn btn-small">
          <IconAttach size={16} />
          {busy ? 'Đang tải lên…' : 'Đính kèm file'}
          <input type="file" multiple hidden onChange={upload} disabled={busy} />
        </label>
      )}
    </div>
  );
}

export default function DocumentDetail() {
  const { id } = useParams();
  const d = useApi(() => api.get(`/documents/${id}`), [id]);
  useOnDataChange(d.reload);
  if (d.loading && !d.data) return <Loading />;
  if (d.error) return <ErrorBox error={d.error} />;
  const { document: doc, tasks, permissions } = d.data;

  return (
    <div>
      <p>
        <Link to="/van-ban" className="back-link">
          <IconBack size={16} />
          Danh sách văn bản
        </Link>
      </p>
      <div className="card">
        <div className="detail-head">
          <h1>{doc.summary}</h1>
          <DocStatus doc={doc} />
        </div>
        <dl className="meta">
          <div>
            <dt>Số, ký hiệu</dt>
            <dd>{doc.number || '—'}</dd>
          </div>
          <div>
            <dt>Ngày ban hành</dt>
            <dd>{formatDate(doc.issuedDate)}</dd>
          </div>
          <div>
            <dt>Cơ quan ban hành</dt>
            <dd>{doc.issuer || '—'}</dd>
          </div>
          <div>
            <dt>Hạn xử lý chung</dt>
            <dd>{formatDate(doc.deadline)}</dd>
          </div>
          <div>
            <dt>Người nhập · lúc</dt>
            <dd>
              {doc.createdBy?.name} · {formatDateTime(doc.createdAt)}
            </dd>
          </div>
        </dl>
        {doc.direction && (
          <div className="review-note">
            <strong>Ý kiến chỉ đạo:</strong>
            <div className="prose">{doc.direction}</div>
          </div>
        )}
        <DocFiles doc={doc} canManage={permissions.canManage} onChange={d.reload} />
      </div>

      <section className="card">
        <div className="row-between">
          <h2>Tiến độ thực hiện</h2>
          {permissions.canManage && <AddTasks doc={doc} onDone={d.reload} />}
        </div>
        <Progress p={doc.progress} wide />
        {tasks.length ? (
          <div className="table-wrap" style={{ marginTop: '0.75rem' }}>
            <table className="data-table responsive">
              <thead>
                <tr>
                  <th className="stt">STT</th>
                  <th>Nội dung công việc</th>
                  <th>Người thực hiện</th>
                  <th>Hạn xử lý</th>
                  <th>Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((t, i) => (
                  <tr key={t.id} className={t.isOverdue ? 'row-overdue' : ''}>
                    <td className="stt">{i + 1}</td>
                    <td className="col-title">
                      {permissions.canManage || t.mine ? (
                        <Link to={`/viec/${t.id}`} className="task-title">
                          {t.title}
                        </Link>
                      ) : (
                        <span>{t.title}</span>
                      )}
                      {t.mine && <span className="badge status-giao tiny">Việc của tôi</span>}
                      {t.status === 'tu_choi' && t.declineReason && <div className="danger small">Lý do từ chối: {t.declineReason}</div>}
                    </td>
                    <td data-label="Người thực hiện">{t.assignee?.name ?? '—'}</td>
                    <td data-label="Hạn xử lý">{formatDate(t.deadline)}</td>
                    <td data-label="Trạng thái">
                      <StatusBadge status={t.status} overdue={t.isOverdue} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">Chưa chia việc.</p>
        )}
      </section>
    </div>
  );
}
