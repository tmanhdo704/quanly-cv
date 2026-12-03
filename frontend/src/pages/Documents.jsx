import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { emptyRow, rowsToPayload, TaskRows } from '../components/TaskRows.jsx';
import { Empty, ErrorBox, Field, Loading, useAction, useApi } from '../components/ui.jsx';
import { formatDate, todayInput } from '../labels.js';
import { useOnDataChange } from '../live.js';
import { useAssignableUsers } from './TaskNew.jsx';
import { IconPlus } from '../components/icons.jsx';

export const ISSUERS = ['Thành uỷ', 'Huyện uỷ', 'Đảng uỷ xã', 'UBND tỉnh', 'UBND huyện', 'UBND xã', 'HĐND xã', 'Sở Văn hoá, Thể thao và Du lịch', 'Sở Lao động – Thương binh và Xã hội', 'Sở Giáo dục và Đào tạo'];

export function DocStatus({ doc }) {
  const cls = { chua_giao: 'status-tao', dang_xu_ly: 'status-giao', qua_han: 'badge-danger', hoan_thanh: 'status-hoan_thanh', de_biet: 'status-huy', khong_giao: 'status-huy' }[doc.docStatus];
  return <span className={`badge ${cls}`}>{doc.docStatusLabel}</span>;
}

export function Progress({ p, wide }) {
  return (
    <div className={`progress-cell ${wide ? 'wide' : ''}`}>
      <span className="progress" aria-hidden="true">
        <span style={{ width: `${p.percent}%` }} />
      </span>
      <span className="small">
        {p.done}/{p.total} việc xong{p.waitingReview ? ` · ${p.waitingReview} chờ duyệt` : ''}
        {p.overdue ? <span className="danger"> · {p.overdue} quá hạn</span> : null}
      </span>
    </div>
  );
}

export const docLabel = (d) => [d.number, d.summary].filter(Boolean).join(' – ');

// Các mục theo cách gọi của DNIS. "Chờ xử lý" (chưa giao việc cho ai) là mục mở đầu tiên.
const DOC_TABS = [
  ['chua_giao', 'Chờ xử lý'],
  ['dang_xu_ly', 'Đang xử lý'],
  ['qua_han', 'Quá hạn'],
  ['hoan_thanh', 'Hoàn thành'],
  ['de_biet', 'Để biết'],
  ['khong_giao', 'Không giao việc'],
  ['', 'Tất cả'],
];

const EMPTY_TEXT = {
  chua_giao: 'Không còn văn bản chờ xử lý.',
  dang_xu_ly: 'Không có văn bản đang xử lý.',
  qua_han: 'Không có văn bản quá hạn.',
  hoan_thanh: 'Chưa có văn bản hoàn thành.',
  de_biet: 'Chưa có văn bản nào lãnh đạo chọn "Chỉ để biết".',
  khong_giao: 'Chưa có văn bản nào lãnh đạo đã xử lý trên DNIS mà không giao việc trong phòng.',
  '': 'Chưa có văn bản nào.',
};

export default function Documents() {
  const { can } = useAuth();
  const isLeader = can('nhap_van_ban');
  // Chuyên viên chỉ thấy văn bản có việc của mình nên không có mục "Chờ xử lý".
  const seesAll = isLeader || can('xem_toan_phong');
  const tabs = seesAll ? DOC_TABS : DOC_TABS.slice(1);
  const [params, setParams] = useSearchParams();
  const search = params.get('q') || '';
  const [q, setQ] = useState(search);
  const status = params.get('status') ?? tabs[0][0];
  const list = useApi(() => api.get(`/documents${qs({ q: search || undefined, status: status || undefined })}`), [search, status]);
  useOnDataChange(list.reload);
  const update = (patch) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) next.set(k, v);
    setParams(next, { replace: true });
  };
  const pending = status === 'chua_giao';
  const counts = list.data?.counts;
  // Đang tìm kiếm thì hiện số ở mọi mục, để biết văn bản nằm ở mục nào; bình thường không cần đếm văn bản đã xong.
  const countOf = (key) => (key && (search || key !== 'hoan_thanh') ? counts?.[key] : 0);
  // Từ trang chi tiết bấm quay lại thì về đúng mục đang xem.
  const from = params.size ? `?${params}` : '';

  return (
    <div>
      <div className="page-head">
        <h1>Văn bản đến</h1>
        {isLeader && (
          <div className="row">
            <Link to="/van-ban/moi" className="btn">
              <IconPlus size={16} />
              Nhập thủ công
            </Link>
            <Link to="/van-ban/nhap-dnis" className="btn btn-primary">
              Lấy từ DNIS
            </Link>
          </div>
        )}
      </div>
      <div className="tabs">
        {tabs.map(([v, l]) => (
          <button key={v} type="button" className={status === v ? 'tab active' : 'tab'} aria-pressed={status === v} onClick={() => update({ status: v })}>
            {l}
            {countOf(v) > 0 && <span className="count-pill">{countOf(v)}</span>}
          </button>
        ))}
      </div>
      <form
        className="filters"
        onSubmit={(e) => {
          e.preventDefault();
          update({ q: q.trim() });
        }}
      >
        <input type="search" placeholder="Tìm theo số đến, số ký hiệu, trích yếu, đơn vị ban hành…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn">Tìm kiếm</button>
      </form>
      <ErrorBox error={list.error} />
      {list.loading && !list.data ? (
        <Loading />
      ) : list.data?.items.length ? (
        <div className="table-wrap">
          <table className="data-table responsive">
            <thead>
              <tr>
                <th className="stt">STT</th>
                <th>Số đến</th>
                <th>Trích yếu</th>
                <th>Số ký hiệu</th>
                <th>Đơn vị ban hành</th>
                {!pending && <th>Hạn xử lý</th>}
                {!pending && <th>Tiến độ</th>}
                {pending && isLeader && <th />}
              </tr>
            </thead>
            <tbody>
              {list.data.items.map((d, i) => (
                <tr key={d.id} className={d.docStatus === 'qua_han' ? 'row-overdue' : ''}>
                  <td className="stt">{i + 1}</td>
                  <td data-label="Số đến">
                    <strong>{d.arrivalNumber || '—'}</strong>
                    {d.receivedDate && <div className="muted small">{formatDate(d.receivedDate)}</div>}
                  </td>
                  <td className="col-title">
                    <Link to={`/van-ban/${d.id}`} state={{ from }} className="task-title">
                      {d.summary}
                    </Link>
                    {pending && d.deadline && <div className="muted small">Hạn xử lý {formatDate(d.deadline)}</div>}
                  </td>
                  <td data-label="Số ký hiệu">
                    {d.number || '—'}
                    {d.issuedDate && <div className="muted small">{formatDate(d.issuedDate)}</div>}
                  </td>
                  <td data-label="Đơn vị ban hành">{d.issuer || '—'}</td>
                  {!pending && <td data-label="Hạn xử lý">{formatDate(d.deadline)}</td>}
                  {!pending && (
                    <td data-label="Tiến độ">
                      {!status && <DocStatus doc={d} />}
                      {d.progress.total > 0 && <Progress p={d.progress} />}
                    </td>
                  )}
                  {pending && isLeader && (
                    <td className="row-action">
                      <Link to={`/van-ban/${d.id}?giao=1`} state={{ from }} className="btn btn-small">
                        Giao việc
                      </Link>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : search ? (
        <Empty>
          Không có văn bản khớp với “{search}”{status ? ' ở mục này' : ''}.{' '}
          {status && (
            <button type="button" className="link" onClick={() => update({ status: '' })}>
              Tìm trong tất cả văn bản
            </button>
          )}
        </Empty>
      ) : (
        <Empty>{seesAll ? EMPTY_TEXT[status] : 'Chưa có văn bản nào giao việc cho đồng chí ở mục này.'}</Empty>
      )}
    </div>
  );
}

/** Trang nhập văn bản đến và giao việc cho nhiều người trong một lần. */
export function DocumentNew() {
  const navigate = useNavigate();
  const users = useAssignableUsers();
  const [form, setForm] = useState({ number: '', issuedDate: todayInput(), issuer: '', summary: '', direction: '', deadline: '' });
  const [rows, setRows] = useState([emptyRow(), emptyRow()]);
  const [files, setFiles] = useState([]);
  const { busy, error, setError, run } = useAction();
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = (e) => {
    e.preventDefault();
    const tasks = rowsToPayload(rows);
    if (!tasks.length) return setError(new Error('Thêm ít nhất một dòng công việc để giao việc.'));
    run(async () => {
      const { document } = await api.post('/documents', { ...form, tasks });
      if (files.length) {
        const fd = new FormData();
        files.forEach((f) => fd.append('files', f));
        await api.post(`/documents/${document.id}/files`, fd).catch((err) => setError(new Error(`Đã giao việc nhưng tải file lỗi: ${err.message}`)));
      }
      navigate(`/van-ban/${document.id}`);
    });
  };

  return (
    <form className="card" onSubmit={submit}>
      <h1>Nhập văn bản đến</h1>
      <p className="muted">Nhập thông tin văn bản (ví dụ công văn của Thành uỷ), sau đó giao việc cụ thể cho từng người. Mỗi người sẽ nhận được thông báo.</p>
      <ErrorBox error={error || users.error} />

      <h2>1. Thông tin văn bản</h2>
      <div className="grid-3">
        <Field label="Số ký hiệu">
          <input value={form.number} onChange={set('number')} placeholder="Ví dụ: 125-CV/TU" />
        </Field>
        <Field label="Ngày văn bản">
          <input type="date" value={form.issuedDate} onChange={set('issuedDate')} />
        </Field>
        <Field label="Đơn vị ban hành">
          <input list="issuers" value={form.issuer} onChange={set('issuer')} placeholder="Ví dụ: Thành uỷ" />
          <datalist id="issuers">
            {ISSUERS.map((x) => (
              <option key={x} value={x} />
            ))}
          </datalist>
        </Field>
      </div>
      <Field label="Trích yếu nội dung *">
        <textarea rows={2} value={form.summary} onChange={set('summary')} required placeholder="Ví dụ: V/v triển khai Tháng hành động vì trẻ em năm 2026" />
      </Field>
      <Field label="Ý kiến chỉ đạo">
        <textarea rows={3} value={form.direction} onChange={set('direction')} placeholder="Yêu cầu chung đối với các đồng chí được giao việc…" />
      </Field>
      <div className="grid-2">
        <Field label="Hạn xử lý" hint="Các dòng công việc để trống hạn sẽ dùng hạn này.">
          <input type="date" min={todayInput()} value={form.deadline} onChange={set('deadline')} />
        </Field>
        <Field label="File văn bản (bản scan, PDF, Word…)" hint="Người được giao việc xem được các file này.">
          <input type="file" multiple onChange={(e) => setFiles([...e.target.files])} />
        </Field>
      </div>

      <h2>2. Giao việc</h2>
      <TaskRows rows={rows} setRows={setRows} users={users.items} defaultDeadline={form.deadline} />

      <div className="row subsection">
        <button className="btn btn-primary" disabled={busy}>
          {busy ? 'Đang giao việc…' : 'Lưu văn bản và giao việc'}
        </button>
        <button type="button" className="btn" onClick={() => navigate(-1)}>
          Huỷ
        </button>
      </div>
    </form>
  );
}
