import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, attachFiles, fileUrl } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { emptyRow, rowsError, rowsToPayload, TaskRows } from '../components/TaskRows.jsx';
import { ErrorBox, Field, FileList, Loading, Modal, StatusBadge, useAction, useApi } from '../components/ui.jsx';
import { formatDate, formatDateTime, toDateInput } from '../labels.js';
import { useOnDataChange } from '../live.js';
import { DocStatus, Progress } from './Documents.jsx';
import { isPdf, MAX_CONTENT, pdfToText } from '../pdfText.js';
import { useAssignableUsers } from './TaskNew.jsx';
import { IconAttach, IconPlus } from '../components/icons.jsx';

const pdfFiles = (doc) => (doc.files || []).filter((f) => f.mime === 'application/pdf' || /\.pdf$/i.test(f.name || ''));

/** Đọc chữ trong các file PDF đã đính kèm (tải về trình duyệt rồi đọc ngay trên máy), lưu làm nội dung văn bản. */
async function readContentFromFiles(doc) {
  const texts = [];
  for (const f of pdfFiles(doc)) {
    const res = await fetch(fileUrl(f.id), { credentials: 'same-origin' });
    if (!res.ok) throw new Error(`Không tải được file "${f.name}".`);
    texts.push(await pdfToText(await res.blob()));
  }
  const content = texts.filter(Boolean).join('\n\n').slice(0, MAX_CONTENT);
  if (content) await api.patch(`/documents/${doc.id}`, { content });
  return content;
}

function ReadContent({ doc, onChange }) {
  const { busy, error, run } = useAction();
  const [scan, setScan] = useState(false);
  return (
    <div className="subsection">
      {scan && <p className="muted small">File PDF là bản scan, không đọc được chữ.</p>}
      <ErrorBox error={error} />
      {!scan && (
        <button
          type="button"
          className="btn btn-small"
          disabled={busy}
          onClick={() =>
            run(async () => {
              const content = await readContentFromFiles(doc);
              if (content) onChange();
              else setScan(true);
            })
          }
        >
          {busy ? 'Đang đọc…' : 'Đọc nội dung từ file PDF'}
        </button>
      )}
    </div>
  );
}

/** Sửa thông tin văn bản đã nhập (nhập tay hoặc nhập nhầm). */
function EditDocument({ doc, onClose, onSaved }) {
  const day = (d) => (d ? toDateInput(d) : '');
  const [form, setForm] = useState({
    summary: doc.summary ?? '',
    number: doc.number ?? '',
    issuer: doc.issuer ?? '',
    issuedDate: day(doc.issuedDate),
    receivedDate: day(doc.receivedDate),
    deadline: day(doc.deadline),
  });
  const { busy, error, run } = useAction();
  const field = (k, label, props = {}) => (
    <Field label={label}>
      <input value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} {...props} />
    </Field>
  );
  return (
    <Modal title="Sửa thông tin văn bản" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            const changed = Object.fromEntries(Object.entries(form).filter(([k, v]) => v !== (/(Date|deadline)$/.test(k) ? day(doc[k]) : (doc[k] ?? ''))));
            if (Object.keys(changed).length) await api.patch(`/documents/${doc.id}`, changed);
            onSaved();
          });
        }}
      >
        <ErrorBox error={error} />
        <Field label="Trích yếu *">
          <textarea rows={3} value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} required maxLength={1000} />
        </Field>
        <div className="grid-2">
          {field('number', 'Số, ký hiệu', { maxLength: 100 })}
          {field('issuer', 'Cơ quan ban hành', { maxLength: 300 })}
          {field('issuedDate', 'Ngày văn bản', { type: 'date' })}
          {field('receivedDate', 'Ngày đến', { type: 'date' })}
          {field('deadline', 'Hạn xử lý văn bản', { type: 'date' })}
        </div>
        <p className="muted small">Các việc đã giao từ văn bản này giữ nguyên tên và hạn; cần đổi thì sửa ở từng việc.</p>
        <div className="row">
          <button className="btn btn-primary" disabled={busy || !form.summary.trim()}>
            Lưu
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Huỷ
          </button>
        </div>
      </form>
    </Modal>
  );
}

function AddTasks({ doc, onDone }) {
  const { user } = useAuth();
  const users = useAssignableUsers({ withSelf: true });
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState([emptyRow()]);
  const [alternatives, setAlternatives] = useState([]);
  const [loadingSuggest, setLoadingSuggest] = useState(false);
  // Văn bản chưa có việc: phần mềm đề xuất sẵn (người theo XLC/danh mục, mục danh mục, hạn tìm trong văn bản).
  const start = async () => {
    setAlternatives([]);
    if (doc.progress.total) {
      setRows([emptyRow()]);
      return setOpen(true);
    }
    setLoadingSuggest(true);
    try {
      // Có file PDF mà chưa đọc nội dung: đọc trước để đề xuất tìm được hạn xử lý.
      if (!doc.content && pdfFiles(doc).length) {
        await readContentFromFiles(doc).catch((err) => setError(new Error(`Không đọc được chữ trong file PDF (${err.message}). Vẫn đề xuất theo trích yếu.`)));
      }
      const s = await api.get(`/documents/${doc.id}/suggest`);
      setRows(
        s.rows.map((r) => ({
          ...emptyRow(),
          title: r.title,
          assignee: r.assignee?.id ?? '',
          deadline: r.deadline ?? '',
          level: r.catalogItem ? (r.level ?? '') : '', // không có danh mục: người giao tự chọn
          catalogItem: r.catalogItem,
          reasons: r.reasons,
        })),
      );
      setAlternatives(s.alternatives ?? []);
    } catch (err) {
      setError(err);
      setRows([{ ...emptyRow(), title: doc.summary.slice(0, 300) }]);
    } finally {
      setLoadingSuggest(false);
      setOpen(true);
    }
  };
  const applyAlternative = (a) => {
    const [first, ...rest] = rows;
    const performer = users.items.find((u) => a.performers?.includes(u.name));
    setRows([{ ...first, catalogItem: a, level: a.complexity ?? first.level, assignee: first.assignee || performer?.id || '' }, ...rest]);
  };
  const { busy, error, setError, run } = useAction();
  const viaDnis = doc.source === 'dnis' && !doc.dnisLeftAt;
  // Bấm "Giao việc" ngay ở danh sách Chờ xử lý (?giao=1): mở sẵn bảng giao việc.
  const [params] = useSearchParams();
  const autoOpened = useRef(false);
  const ready = params.get('giao') === '1' && !doc.progress.total && !users.loading;
  useEffect(() => {
    if (!ready || autoOpened.current) return;
    autoOpened.current = true;
    start();
  }, [ready]);
  const formRef = useRef(null);
  useEffect(() => {
    if (open && autoOpened.current) formRef.current?.scrollIntoView({ block: 'nearest' });
  }, [open]);
  if (!open)
    return (
      <button className="btn btn-primary" onClick={start} disabled={users.loading || loadingSuggest}>
        <IconPlus size={16} />
        {loadingSuggest ? 'Đang đề xuất…' : doc.progress.total ? 'Giao thêm việc' : 'Giao việc'}
      </button>
    );
  return (
    <form
      ref={formRef}
      className="subsection"
      onSubmit={(e) => {
        e.preventDefault();
        const tasks = rowsToPayload(rows);
        if (!tasks.length) return setError(new Error('Nhập ít nhất một dòng công việc.'));
        if (rowsError(rows)) return setError(rowsError(rows));
        // Văn bản từ DNIS còn trong hộp chờ của lãnh đạo: thường chuyển trên DNIS để tiện ích tự giao; giao tay thì hỏi lại.
        // Lãnh đạo tự thực hiện thì không chuyển cho ai trên DNIS nên không hỏi.
        if (
          viaDnis &&
          tasks.some((t) => t.assignee !== user.id) &&
          !window.confirm(
            'Văn bản này đến từ DNIS: bình thường lãnh đạo Chuyển xử lý trên DNIS thì phần mềm tự giao việc sau lần đồng bộ kế tiếp (vài phút).\n\n' +
              'Chỉ giao tay khi ĐÃ CHUYỂN TRÊN DNIS mà phần mềm chưa giao, hoặc giao thêm việc không chuyển trên DNIS. Giao tay rồi thì lần đồng bộ sau không giao trùng cho cùng người.\n\n' +
              'Đồng chí xác nhận giao tay?',
          )
        )
          return;
        run(async () => {
          await api.post(`/documents/${doc.id}/tasks`, { tasks });
          setRows([emptyRow()]);
          setOpen(false);
          onDone();
        });
      }}
    >
      {doc.progress.total > 0 && <h3>Giao thêm việc</h3>}
      <ErrorBox error={error} />
      <TaskRows rows={rows} setRows={setRows} users={users.items} defaultDeadline={doc.deadline} />
      {alternatives.length > 0 && (
        <div className="subsection">
          <div className="small">Mục danh mục gần đúng khác (bấm để dùng cho dòng 1):</div>
          <div className="chip-row">
            {alternatives.map((a) => (
              <button type="button" key={a.id} className="btn btn-small" onClick={() => applyAlternative(a)} title={a.performers?.length ? `Người thực hiện: ${a.performers.join(', ')}` : ''}>
                {a.label.length > 80 ? `${a.label.slice(0, 80)}…` : a.label}
                {a.complexity ? ` · ${a.complexity}` : ''}
                {a.performers?.length ? ` · ${a.performers.join(', ')}` : ''}
              </button>
            ))}
          </div>
        </div>
      )}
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
  const { busy, error, setError, run } = useAction();
  const upload = (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    if (!files.length) return;
    const fd = new FormData();
    run(async () => {
      await attachFiles(fd, files);
      await api.post(`/documents/${doc.id}/files`, fd);
      // Chưa có nội dung văn bản: đọc chữ trong PDF vừa đính kèm (ngay trên máy) để đề xuất giao việc, tìm hạn.
      if (!doc.content && canManage) {
        try {
          const texts = [];
          for (const f of files.filter(isPdf)) texts.push(await pdfToText(f));
          const content = texts.filter(Boolean).join('\n\n').slice(0, MAX_CONTENT);
          if (content) await api.patch(`/documents/${doc.id}`, { content });
        } catch (err) {
          onChange();
          return setError(new Error(`Đã đính kèm file nhưng không đọc được chữ trong PDF: ${err.message}`));
        }
      }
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
      {doc.dnisFiles?.length > 0 && (
        <>
          <ul className="plain-list">
            {doc.dnisFiles.map((f) => (
              <li key={f.name}>{f.name}</li>
            ))}
          </ul>
          <p className="muted small">
            <a href="https://dnis.dongnai.gov.vn/" target="_blank" rel="noreferrer">
              Mở DNIS
            </a>{' '}
            {doc.number ? <strong>{doc.number}</strong> : ''}
          </p>
        </>
      )}
      {doc.files?.length ? <FileList files={doc.files} onRemove={canManage ? remove : undefined} /> : !doc.dnisFiles?.length && <p className="muted small">Chưa đính kèm file.</p>}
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

/** Gỡ văn bản khỏi phần mềm (văn bản thử, đã xoá trên DNIS…). Chỉ khi không còn việc nào ngoài việc đã huỷ. */
function RemoveDocument({ doc, cancelled }) {
  const navigate = useNavigate();
  const { busy, error, run } = useAction();
  const remove = () =>
    window.confirm(
      `Gỡ văn bản "${doc.number || doc.summary}" khỏi phần mềm${cancelled ? ` cùng ${cancelled} việc đã huỷ` : ''}?\n\nKhông xoá gì trên DNIS. Văn bản còn ở mục chờ xử lý trên DNIS thì lần đồng bộ sau sẽ được đưa vào lại.`,
    ) &&
    run(async () => {
      await api.del(`/documents/${doc.id}`);
      navigate('/van-ban', { replace: true });
    });
  return (
    <>
      <ErrorBox error={error} />
      <button type="button" className="btn btn-small btn-danger-outline" disabled={busy} onClick={remove}>
        Gỡ khỏi phần mềm
      </button>
    </>
  );
}

export default function DocumentDetail() {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const d = useApi(`/documents/${id}`);
  const [editing, setEditing] = useState(false);
  // Lời báo từ trang trước chỉ hiện một lần: tải lại trang thì không còn.
  const [flash] = useState(location.state?.flash);
  useEffect(() => {
    if (location.state?.flash) navigate({ search: location.search }, { replace: true, state: null });
  }, [location, navigate]);
  useOnDataChange(d.reload);
  if (d.loading && !d.data) return <Loading />;
  if (d.error) return <ErrorBox error={d.error} />;
  const { document: doc, tasks, permissions } = d.data;
  const editable = permissions.canManage && doc.source !== 'dnis'; // văn bản từ DNIS thì thông tin theo DNIS
  const removable = permissions.canManage && tasks.every((t) => t.status === 'huy');

  return (
    <div>
      {flash && <div className="alert alert-error">{flash}</div>}
      <div className="card">
        <div className="detail-head">
          <h1>{doc.summary}</h1>
          <DocStatus doc={doc} />
        </div>
        {doc.docStatus === 'khong_giao' && (
          <p className="muted small">
            Đã rời hộp "chờ xử lý" trên DNIS lúc {formatDateTime(doc.dnisLeftAt)}, không chuyển cho ai trong phòng.
          </p>
        )}
        <dl className="meta">
          <div>
            <dt>Số ký hiệu</dt>
            <dd>{doc.number || '—'}</dd>
          </div>
          <div>
            <dt>Ngày văn bản</dt>
            <dd>{formatDate(doc.issuedDate)}</dd>
          </div>
          <div>
            <dt>Đơn vị ban hành</dt>
            <dd>{doc.issuer || '—'}</dd>
          </div>
          {doc.arrivalNumber && (
            <div>
              <dt>Số đến · Ngày đến</dt>
              <dd>
                {doc.arrivalNumber} · {formatDate(doc.receivedDate)}
              </dd>
            </div>
          )}
          {doc.handler && (
            <div>
              <dt>Xử lý chính (XLC)</dt>
              <dd>{doc.handler}</dd>
            </div>
          )}
          <div>
            <dt>Hạn xử lý</dt>
            <dd>{formatDate(doc.deadline)}</dd>
          </div>
          <div>
            <dt>Người nhập · lúc</dt>
            <dd>
              {doc.createdBy?.name} · {formatDateTime(doc.createdAt)}
            </dd>
          </div>
        </dl>
        {(editable || removable) && (
          <div className="row">
            {editable && (
              <button type="button" className="btn" onClick={() => setEditing(true)}>
                Sửa thông tin
              </button>
            )}
            {removable && <RemoveDocument doc={doc} cancelled={tasks.length} />}
          </div>
        )}
        {editing && (
          <EditDocument
            doc={doc}
            onClose={() => setEditing(false)}
            onSaved={() => {
              setEditing(false);
              d.reload();
            }}
          />
        )}
        {doc.direction && (
          <div className="review-note">
            <strong>Ý kiến chỉ đạo:</strong>
            <div className="prose">{doc.direction}</div>
          </div>
        )}
        <DocFiles doc={doc} canManage={permissions.canManage} onChange={d.reload} />
        {permissions.canManage && !doc.content && pdfFiles(doc).length > 0 && <ReadContent doc={doc} onChange={d.reload} />}
        {doc.content && (
          <details className="subsection">
            <summary>Nội dung văn bản (đọc từ file PDF)</summary>
            <div className="prose small" style={{ whiteSpace: 'pre-wrap', maxHeight: '24rem', overflow: 'auto' }}>
              {doc.content}
            </div>
          </details>
        )}
      </div>

      <section className="card">
        <div className="row-between">
          <h2>{doc.progress.total ? 'Tiến độ thực hiện' : 'Giao việc'}</h2>
          {permissions.canManage && <AddTasks doc={doc} onDone={d.reload} />}
        </div>
        {doc.progress.total > 0 && <Progress p={doc.progress} wide />}
        {permissions.canManage && doc.dnisNote && <p className="alert alert-warn">Tiện ích DNIS chưa tự giao hết việc: {doc.dnisNote}.</p>}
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
                  <tr key={t.id}>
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
                    </td>
                    <td data-label="Người thực hiện">{t.assignee?.name ?? '—'}</td>
                    <td data-label="Hạn xử lý">{formatDate(t.deadline)}</td>
                    <td data-label="Trạng thái">
                      <StatusBadge status={t.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">Chưa giao việc cho ai.</p>
        )}
      </section>
    </div>
  );
}
