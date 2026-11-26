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
  const cls = { chua_giao: 'status-tao', dang_xu_ly: 'status-giao', qua_han: 'badge-danger', hoan_thanh: 'status-hoan_thanh' }[doc.docStatus];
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

export default function Documents() {
  const { can } = useAuth();
  const isLeader = can('nhap_van_ban');
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') || '');
  const status = params.get('status') ?? 'dang_xu_ly';
  const list = useApi(() => api.get(`/documents${qs({ q: params.get('q'), status: status || undefined })}`), [params.toString()]);
  useOnDataChange(list.reload);
  const update = (patch) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) next.set(k, v);
    setParams(next, { replace: true });
  };

  return (
    <div>
      <div className="page-head">
        <h1>Văn bản đến</h1>
        {isLeader && (
          <div className="row">
            <Link to="/van-ban/nhap-dnis" className="btn">
              Dán từ DNIS
            </Link>
            <Link to="/van-ban/moi" className="btn btn-primary">
              <IconPlus size={16} />
              Nhập văn bản và chia việc
            </Link>
          </div>
        )}
      </div>
      <div className="tabs">
        {[
          ['chua_giao', 'Chưa chia việc'],
          ['dang_xu_ly', 'Đang xử lý'],
          ['qua_han', 'Có việc quá hạn'],
          ['hoan_thanh', 'Hoàn thành'],
          ['', 'Tất cả'],
        ].map(([v, l]) => (
          <button key={v} className={status === v ? 'tab active' : 'tab'} onClick={() => update({ status: v })}>
            {l}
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
        <input type="search" placeholder="Tìm theo số, ký hiệu, trích yếu, cơ quan ban hành…" value={q} onChange={(e) => setQ(e.target.value)} />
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
                <th>Số, ký hiệu · Ngày</th>
                <th>Trích yếu</th>
                <th>Cơ quan ban hành</th>
                <th>Hạn xử lý</th>
                <th>Tiến độ</th>
                <th>Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {list.data.items.map((d, i) => (
                <tr key={d.id} className={d.docStatus === 'qua_han' ? 'row-overdue' : ''}>
                  <td className="stt">{i + 1}</td>
                  <td data-label="Số, ký hiệu">
                    <strong>{d.number || '—'}</strong>
                    {d.issuedDate && <div className="muted small">{formatDate(d.issuedDate)}</div>}
                    {d.arrivalNumber && <div className="muted small">Số đến {d.arrivalNumber}</div>}
                  </td>
                  <td className="col-title">
                    <Link to={`/van-ban/${d.id}`} className="task-title">
                      {d.summary}
                    </Link>
                  </td>
                  <td data-label="Cơ quan ban hành">{d.issuer || '—'}</td>
                  <td data-label="Hạn xử lý">{formatDate(d.deadline)}</td>
                  <td data-label="Tiến độ">
                    <Progress p={d.progress} />
                  </td>
                  <td data-label="Trạng thái">
                    <DocStatus doc={d} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>{isLeader ? 'Chưa có văn bản. Bấm "+ Nhập văn bản và chia việc" để bắt đầu.' : 'Chưa có văn bản nào giao việc cho đồng chí.'}</Empty>
      )}
    </div>
  );
}

/** Trang nhập văn bản đến và chia việc cho nhiều người trong một lần. */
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
    if (!tasks.length) return setError(new Error('Thêm ít nhất một dòng công việc để chia việc.'));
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
      <h1>Nhập văn bản đến và chia việc</h1>
      <p className="muted">Nhập thông tin văn bản (ví dụ công văn của Thành uỷ), sau đó chia thành các công việc cụ thể cho từng người. Mỗi người sẽ nhận được thông báo.</p>
      <ErrorBox error={error || users.error} />

      <h2>1. Thông tin văn bản</h2>
      <div className="grid-3">
        <Field label="Số, ký hiệu">
          <input value={form.number} onChange={set('number')} placeholder="Ví dụ: 125-CV/TU" />
        </Field>
        <Field label="Ngày ban hành">
          <input type="date" value={form.issuedDate} onChange={set('issuedDate')} />
        </Field>
        <Field label="Cơ quan ban hành">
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
        <Field label="Hạn xử lý chung" hint="Các dòng công việc để trống hạn sẽ dùng hạn này.">
          <input type="date" min={todayInput()} value={form.deadline} onChange={set('deadline')} />
        </Field>
        <Field label="File văn bản (bản scan, PDF, Word…)" hint="Người được giao việc xem được các file này.">
          <input type="file" multiple onChange={(e) => setFiles([...e.target.files])} />
        </Field>
      </div>

      <h2>2. Phân công thực hiện</h2>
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
