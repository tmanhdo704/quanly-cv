import { useState } from 'react';
import { api } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { ErrorBox, Field, Loading, Modal, useAction, useApi } from '../components/ui.jsx';
import { ROLE_LABELS, STAFF_TYPE_LABELS } from '../labels.js';
import { IconPlus } from '../components/icons.jsx';

function TempPassword({ result, onClose }) {
  return (
    <Modal title="Thông tin đăng nhập" onClose={onClose}>
      <p>
        Báo cho <strong>{result.name}</strong> đăng nhập bằng tên <strong>{result.username}</strong> với mật khẩu dưới đây. Người dùng tự đổi được
        mật khẩu bằng nút chìa khoá cạnh tên ở góc dưới menu.
      </p>
      <p className="temp-pass">{result.password}</p>
      <div className="row">
        <button className="btn" onClick={() => navigator.clipboard?.writeText(result.password)}>
          Sao chép
        </button>
        <button className="btn btn-primary" onClick={onClose}>
          Đã ghi lại
        </button>
      </div>
    </Modal>
  );
}

function UserForm({ initial, onClose, onSaved }) {
  const isNew = !initial;
  const [form, setForm] = useState({
    name: initial?.name ?? '',
    username: initial?.username ?? '',
    email: initial?.email ?? '',
    role: initial?.role ?? 'chuyen_vien',
    position: initial?.position ?? '',
    staffType: initial?.staffType ?? 'cong_chuc',
    active: initial?.active ?? true,
  });
  const { busy, error, run } = useAction();
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  const submit = (e) => {
    e.preventDefault();
    const body = { name: form.name, username: form.username, email: form.email, role: form.role, position: form.position, staffType: form.staffType };
    if (!isNew) body.active = form.active;
    run(async () => {
      const data = isNew ? await api.post('/users', body) : await api.patch(`/users/${initial.id}`, body);
      onSaved(data);
    });
  };

  return (
    <Modal title={isNew ? 'Thêm tài khoản' : `Sửa tài khoản: ${initial.name}`} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        <div className="grid-2">
          <Field label="Họ và tên *">
            <input value={form.name} onChange={set('name')} required />
          </Field>
          <Field label="Tên đăng nhập *" hint="Chữ không dấu, số, dấu chấm hoặc gạch ngang. Ví dụ: nguyenminh">
            <input
              value={form.username}
              onChange={set('username')}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              pattern="[A-Za-z0-9._\-]{2,50}"
              required
            />
          </Field>
          <Field label="Email (không bắt buộc)">
            <input type="email" value={form.email} onChange={set('email')} />
          </Field>
          <Field label="Nhóm quyền" hint="Quyền của từng nhóm do quản trị bật/tắt ở trang Phân quyền.">
            <select value={form.role} onChange={set('role')}>
              {Object.entries(ROLE_LABELS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Chức vụ / lĩnh vực phụ trách" hint="Ví dụ: Trưởng phòng, Phó Trưởng phòng, Chuyên viên văn hóa… (chữ “Phó” để tính là cấp phó)">
            <input value={form.position} onChange={set('position')} />
          </Field>
          {form.role !== 'admin' && (
            <Field label="Loại khi đánh giá" hint="Hợp đồng NĐ 173, người lao động chấm kết quả theo chất lượng, tuân thủ, hiệu quả.">
              <select value={form.staffType} onChange={set('staffType')}>
                {Object.entries(STAFF_TYPE_LABELS).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </div>
        {!isNew && (
          <label className="check">
            <input type="checkbox" checked={form.active} onChange={set('active')} /> Đang hoạt động (bỏ chọn để khoá tài khoản)
          </label>
        )}
        {isNew && <p className="muted small">Tài khoản mới dùng mật khẩu mặc định, hiện ra sau khi lưu.</p>}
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

export default function Users() {
  const { user: me, refresh } = useAuth();
  const list = useApi(() => api.get('/users'), []);
  const [editing, setEditing] = useState(null); // null | 'new' | user
  const [temp, setTemp] = useState(null);
  const { error, run } = useAction();

  const users = list.data?.items ?? [];
    const nameOf = (id) => users.find((u) => u.id === String(id))?.name ?? '?';

  const saved = (data) => {
    if (data.temporaryPassword) setTemp({ name: data.user.name, username: data.user.username, password: data.temporaryPassword });
    setEditing(null);
    list.reload();
    if (data.user?.id === me.id) refresh();
  };

  const reset = (u) =>
    window.confirm(`Cấp lại mật khẩu cho ${u.name}? Mật khẩu cũ sẽ hết hiệu lực.`) &&
    run(async () => {
      const data = await api.post(`/users/${u.id}/reset-password`);
      setTemp({ name: u.name, username: u.username, password: data.temporaryPassword });
    });

  return (
    <div>
      <div className="page-head">
        <h1>Quản lý tài khoản</h1>
        <button className="btn btn-primary" onClick={() => setEditing('new')}>
          <IconPlus size={16} />
          Thêm tài khoản
        </button>
      </div>
      <ErrorBox error={list.error || error} />
      {list.loading && !list.data ? (
        <Loading />
      ) : (
        <div className="table-wrap">
          <table className="data-table responsive">
            <thead>
              <tr>
                <th className="stt">STT</th>
                <th>Họ và tên</th>
                <th>Tên đăng nhập</th>
                <th>Chức vụ · Nhóm quyền</th>
                <th>Trạng thái</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u, i) => (
                <tr key={u.id} className={u.active ? '' : 'inactive'}>
                  <td className="stt">{i + 1}</td>
                  <td data-label="Họ và tên">
                    <strong>{u.name}</strong>
                  </td>
                  <td data-label="Tên đăng nhập">
                    <code>{u.username}</code>
                    {u.email && <div className="muted small">{u.email}</div>}
                  </td>
                  <td data-label="Chức vụ · Nhóm quyền">
                    {u.position && <div>{u.position}</div>}
                    <span className={`badge ${u.role === 'admin' ? 'status-nop' : u.role === 'lanh_dao' ? 'status-giao' : ''}`}>{ROLE_LABELS[u.role]}</span>
                  </td>
                  <td data-label="Trạng thái">
                    {u.active ? <span className="badge status-hoan_thanh">Đang hoạt động</span> : <span className="badge badge-danger">Đã khoá</span>}
                    {u.mustChangePassword && u.active && <div className="muted small">Chưa đổi mật khẩu</div>}
                  </td>
                  <td data-label="Thao tác">
                    <div className="row" style={{ marginTop: 0 }}>
                      <button className="btn btn-small" onClick={() => setEditing(u)}>
                        Sửa
                      </button>
                      <button className="btn btn-small" onClick={() => reset(u)}>
                        Cấp lại mật khẩu
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && <UserForm initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={saved} />}
      {temp && <TempPassword result={temp} onClose={() => setTemp(null)} />}
    </div>
  );
}
