import { useState } from 'react';
import { api } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { ErrorBox, Field, Loading, Modal, useAction, useApi } from '../components/ui.jsx';
import { ROLE_LABELS } from '../labels.js';

function TempPassword({ result, onClose }) {
  return (
    <Modal title="Thông tin đăng nhập" onClose={onClose}>
      <p>
        Báo cho <strong>{result.name}</strong> đăng nhập bằng tên <strong>{result.username}</strong> với mật khẩu dưới đây. Người dùng tự đổi được
        mật khẩu ở menu tài khoản → Đổi mật khẩu.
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

function UserForm({ initial, staff, onClose, onSaved }) {
  const isNew = !initial;
  const [form, setForm] = useState({
    name: initial?.name ?? '',
    username: initial?.username ?? '',
    email: initial?.email ?? '',
    role: initial?.role ?? 'chuyen_vien',
    position: initial?.position ?? '',
    active: initial?.active ?? true,
    scopeMembers: (initial?.scopeMembers ?? []).map(String),
  });
  const { busy, error, run } = useAction();
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const toggleMember = (id) =>
    setForm({
      ...form,
      scopeMembers: form.scopeMembers.includes(id) ? form.scopeMembers.filter((x) => x !== id) : [...form.scopeMembers, id],
    });

  const submit = (e) => {
    e.preventDefault();
    const body = { name: form.name, username: form.username, email: form.email, role: form.role, position: form.position };
    if (form.role === 'pho_phong') body.scopeMembers = form.scopeMembers;
    if (!isNew) body.active = form.active;
    run(async () => {
      const data = isNew ? await api.post('/users', body) : await api.patch(`/users/${initial.id}`, body);
      onSaved(data);
    });
  };

  return (
    <Modal title={isNew ? 'Thêm người dùng' : `Sửa: ${initial.name}`} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        <div className="grid-2">
          <Field label="Họ tên *">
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
          <Field label="Vai trò">
            <select value={form.role} onChange={set('role')}>
              {Object.entries(ROLE_LABELS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Chức danh, lĩnh vực">
            <input value={form.position} onChange={set('position')} />
          </Field>
        </div>
        {form.role === 'pho_phong' && (
          <fieldset className="scope">
            <legend>Nhóm chuyên viên được uỷ quyền giao việc và duyệt</legend>
            {staff.length ? (
              staff.map((u) => (
                <label key={u.id} className="check">
                  <input type="checkbox" checked={form.scopeMembers.includes(u.id)} onChange={() => toggleMember(u.id)} /> {u.name}
                </label>
              ))
            ) : (
              <p className="muted small">Chưa có chuyên viên nào.</p>
            )}
          </fieldset>
        )}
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
  const staff = users.filter((u) => u.role === 'chuyen_vien' && u.active);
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
        <h1>Người dùng</h1>
        <button className="btn btn-primary" onClick={() => setEditing('new')}>
          + Thêm người dùng
        </button>
      </div>
      <ErrorBox error={list.error || error} />
      {list.loading && !list.data ? (
        <Loading />
      ) : (
        <div className="card list">
          <div className="list-row list-head users-row">
            <span>Họ tên</span>
            <span>Vai trò</span>
            <span>Trạng thái</span>
            <span />
          </div>
          {users.map((u) => (
            <div key={u.id} className={`list-row users-row ${u.active ? '' : 'inactive'}`}>
              <span className="cell-title">
                <strong>{u.name}</strong>
                <span className="muted small">
                  {u.username}
                  {u.email ? ` · ${u.email}` : ''}
                  {u.position ? ` · ${u.position}` : ''}
                </span>
              </span>
              <span>
                {ROLE_LABELS[u.role]}
                {u.role === 'pho_phong' && (
                  <span className="muted small block">
                    Uỷ quyền: {u.scopeMembers?.length ? u.scopeMembers.map(nameOf).join(', ') : 'chưa có'}
                  </span>
                )}
              </span>
              <span>
                {u.active ? 'Hoạt động' : <span className="danger">Đã khoá</span>}
                {u.mustChangePassword && u.active && <span className="muted small block">Chưa đổi mật khẩu</span>}
              </span>
              <span className="row-actions">
                <button className="link" onClick={() => setEditing(u)}>
                  Sửa
                </button>
                <button className="link" onClick={() => reset(u)}>
                  Cấp lại mật khẩu
                </button>
              </span>
            </div>
          ))}
        </div>
      )}
      {editing && <UserForm initial={editing === 'new' ? null : editing} staff={staff} onClose={() => setEditing(null)} onSaved={saved} />}
      {temp && <TempPassword result={temp} onClose={() => setTemp(null)} />}
    </div>
  );
}
