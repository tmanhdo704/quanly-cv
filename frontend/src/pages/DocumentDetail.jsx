import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, fileUrl } from '../api/client.js';
import { emptyRow, rowsToPayload, TaskRows } from '../components/TaskRows.jsx';
import { ErrorBox, FileList, Loading, StatusBadge, useAction, useApi } from '../components/ui.jsx';
import { formatDate, formatDateTime } from '../labels.js';
import { useOnDataChange } from '../live.js';
import { DocStatus, Progress } from './Documents.jsx';
import { isPdf, MAX_CONTENT, pdfToText } from '../pdfText.js';
import { useAssignableUsers } from './TaskNew.jsx';
import { IconAttach, IconBack, IconPlus } from '../components/icons.jsx';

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
      <p className="muted small">
        {scan
          ? 'File PDF là bản scan (ảnh chụp), không có chữ để đọc. Phần mềm vẫn đề xuất người và danh mục theo trích yếu, còn hạn xử lý đồng chí tự chọn.'
          : 'Chưa đọc nội dung file PDF. Đọc nội dung để phần mềm tìm hạn xử lý và đề xuất giao việc chính xác hơn.'}
      </p>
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

function AddTasks({ doc, onDone }) {
  const users = useAssignableUsers();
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
          level: r.level ?? 'N2',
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
        // Văn bản từ DNIS còn trong hộp chờ của lãnh đạo: thường chuyển trên DNIS để tiện ích tự giao; giao tay thì hỏi lại.
        if (
          viaDnis &&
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
      {!doc.progress.total && (
        <p className="muted small">
          Phần mềm đã đề xuất sẵn theo người xử lý chính (XLC) trên DNIS, danh mục sản phẩm và hạn ghi trong văn bản{doc.content ? '' : ' (chưa có nội dung PDF nên chưa tìm được hạn)'}. Đồng chí
          xem lại, sửa nếu cần rồi bấm Giao việc.
        </p>
      )}
      {viaDnis && (
        <p className="alert alert-warn small">
          Văn bản đến từ DNIS: chuyển xử lý trên DNIS thì phần mềm tự giao việc. Chỉ giao tay ở đây khi đã chuyển trên DNIS mà phần mềm chưa giao, hoặc giao thêm việc ngoài DNIS.
        </p>
      )}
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
    files.forEach((f) => fd.append('files', f));
    run(async () => {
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
            Phần mềm không lưu file của văn bản DNIS.{' '}
            <a href="https://dnis.dongnai.gov.vn/" target="_blank" rel="noreferrer">
              Mở DNIS
            </a>{' '}
            và tìm {doc.number ? <strong>{doc.number}</strong> : 'theo trích yếu'} để xem file.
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
  const d = useApi(() => api.get(`/documents/${id}`), [id]);
  const { state } = useLocation();
  useOnDataChange(d.reload);
  if (d.loading && !d.data) return <Loading />;
  if (d.error) return <ErrorBox error={d.error} />;
  const { document: doc, tasks, permissions } = d.data;
  const removable = permissions.canManage && tasks.every((t) => t.status === 'huy');

  return (
    <div>
      <p>
        <Link to={`/van-ban${state?.from ?? ''}`} className="back-link">
          <IconBack size={16} />
          Văn bản đến
        </Link>
      </p>
      <div className="card">
        <div className="detail-head">
          <h1>{doc.summary}</h1>
          <DocStatus doc={doc} />
        </div>
        {doc.forInfo && <p className="muted small">Lãnh đạo chọn "Chỉ để biết" khi chuyển trên DNIS: không giao việc, không tính KPI.</p>}
        {doc.docStatus === 'khong_giao' && (
          <p className="muted small">
            Văn bản đã rời hộp "chờ xử lý" của lãnh đạo trên DNIS lúc {formatDateTime(doc.dnisLeftAt)} mà không chuyển cho ai trong phòng (chuyển nơi khác, kết thúc, hoặc chuyển trước lúc kết nối tiện ích). Cần theo dõi thì bấm Giao việc.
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
        {removable && (
          <div className="row">
            <RemoveDocument doc={doc} cancelled={tasks.length} />
          </div>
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
        {permissions.canManage && doc.source === 'dnis' && tasks.length > 0 && (
          <p className="muted small">
            Chuyển cho chuyên viên trên DNIS: mở văn bản trên DNIS, bấm Chuyển xử lý. Máy có tiện ích DNIS: xem bảng Gợi ý giao việc, bấm <strong>Điền vào DNIS</strong>. Máy không có
            tiện ích: bấm nút dấu trang <Link to="/van-ban/dien-dnis">Điền theo Quản lý</Link>. Cuối cùng tự bấm Chuyển.
          </p>
        )}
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
          <p className="muted">Văn bản chờ xử lý, chưa giao việc cho ai.</p>
        )}
      </section>
    </div>
  );
}
