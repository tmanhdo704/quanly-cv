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
        Báo cho <strong>{result.name}</strong> đăng nhập bằng tên <strong>{result.username}</strong> với mật khẩu dưới đây.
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

function UserForm({ initial, units, defaultUnit, onClose, onSaved }) {
  const isNew = !initial;
  const [form, setForm] = useState({
    name: initial?.name ?? '',
    username: initial?.username ?? '',
    email: initial?.email ?? '',
    role: initial?.role ?? 'chuyen_vien',
    position: initial?.position ?? '',
    staffType: initial?.staffType ?? 'cong_chuc',
    unit: initial?.unit ?? (initial ? (units[0]?.id ?? '') : (defaultUnit ?? '')),
    active: initial?.active ?? true,
    dnisUsername: initial?.dnisUsername ?? '',
  });
  const { busy, error, run } = useAction();
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  const submit = (e) => {
    e.preventDefault();
    const body = { name: form.name, username: form.username, email: form.email, role: form.role, position: form.position, staffType: form.staffType };
    if (form.role !== 'admin') body.unit = form.unit || null;
    if (!isNew) {
      body.active = form.active;
      body.dnisUsername = form.dnisUsername.trim();
    }
    run(async () => {
      const data = isNew ? await api.post('/users', body) : await api.patch(`/users/${initial.id}`, body);
      onSaved(data);
    });
  };

  return (
    <Modal title={isNew ? 'Thêm tài khoản' : `Sửa tài khoản: ${initial.name}`} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        {form.role !== 'admin' && (
          <Field label="Cơ quan, đơn vị *">
            <select value={form.unit} onChange={set('unit')} required>
              <option value="">— Chọn cơ quan, đơn vị —</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.kind === 'vien_chuc' ? 'viên chức' : 'công chức'}
                  {u.active ? '' : ', tạm ẩn'})
                </option>
              ))}
            </select>
          </Field>
        )}
        <div className="grid-2">
          <Field label="Họ và tên *">
            <input value={form.name} onChange={set('name')} required />
          </Field>
          <Field label="Tên đăng nhập *">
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
          <Field label="Nhóm quyền">
            <select value={form.role} onChange={set('role')}>
              {Object.entries(ROLE_LABELS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Chức vụ / lĩnh vực phụ trách">
            <input value={form.position} onChange={set('position')} />
          </Field>
          {form.role !== 'admin' && (
            <Field label="Loại khi đánh giá">
              <select value={form.staffType} onChange={set('staffType')}>
                {Object.entries(STAFF_TYPE_LABELS).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {!isNew && form.role !== 'admin' && (
            <Field
              label="Tên đăng nhập DNIS"
            >
              <input value={form.dnisUsername} onChange={set('dnisUsername')} autoComplete="off" />
            </Field>
          )}
        </div>
        {!isNew && (
          <label className="check">
            <input type="checkbox" checked={form.active} onChange={set('active')} /> Đang hoạt động (bỏ chọn để khoá tài khoản)
          </label>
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

export default function Users() {
  const { user: me, refresh } = useAuth();
  const list = useApi('/users');
  const unitsApi = useApi('/units');
  const units = unitsApi.data?.items ?? [];
  const [unitFilter, setUnitFilter] = useState('');
  const [editing, setEditing] = useState(null); // null | 'new' | user
  const [temp, setTemp] = useState(null);
  const { error, run } = useAction();

  const allUsers = list.data?.items ?? [];
  const firstUnit = units[0]?.id;
  const unitIdOf = (u) => u.unit ?? (u.role === 'admin' ? null : firstUnit); // tài khoản cũ chưa gắn: đơn vị đầu tiên
  const unitName = (id) => units.find((x) => x.id === id)?.name ?? '';
  const users = unitFilter ? allUsers.filter((u) => (unitFilter === 'admin' ? u.role === 'admin' : unitIdOf(u) === unitFilter)) : allUsers;

  const saved = (data) => {
    if (data.temporaryPassword) setTemp({ name: data.user.name, username: data.user.username, password: data.temporaryPassword });
    setEditing(null);
    list.reload();
    unitsApi.reload();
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
        <button className="btn btn-primary" onClick={() => setEditing('new')} disabled={!units.length}>
          <IconPlus size={16} />
          Thêm tài khoản
        </button>
      </div>
      <ErrorBox error={list.error || unitsApi.error || error} />
      <div className="filters">
        <select value={unitFilter} onChange={(e) => setUnitFilter(e.target.value)} aria-label="Lọc theo cơ quan, đơn vị">
          <option value="">Mọi cơ quan, đơn vị ({allUsers.length})</option>
          {units.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name} ({allUsers.filter((x) => unitIdOf(x) === u.id).length})
            </option>
          ))}
          <option value="admin">Admin</option>
        </select>
      </div>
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
                <th>Cơ quan, đơn vị</th>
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
                  <td data-label="Cơ quan, đơn vị">{u.role === 'admin' ? <span className="muted">Mọi đơn vị</span> : unitName(unitIdOf(u))}</td>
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
      <UnitsCard units={units} onChange={() => (unitsApi.reload(), refresh())} />
      {editing && (
        <UserForm
          initial={editing === 'new' ? null : { ...editing, unit: unitIdOf(editing) }}
          units={units}
          defaultUnit={unitFilter && unitFilter !== 'admin' ? unitFilter : ''}
          onClose={() => setEditing(null)}
          onSaved={saved}
        />
      )}
      {temp && <TempPassword result={temp} onClose={() => setTemp(null)} />}
    </div>
  );
}

/** Danh sách cơ quan, đơn vị: thêm, đổi tên, tạm ẩn/bật. Loại đánh giá (công chức/viên chức) chỉ đổi được khi chưa có tài khoản. */
function UnitsCard({ units, onChange }) {
  const [editing, setEditing] = useState(null); // null | {} | unit
  const { busy, error, run } = useAction();
  const toggle = (u) =>
    run(async () => {
      await api.patch(`/units/${u.id}`, { active: !u.active });
      onChange();
    });
  return (
    <section className="card">
      <div className="row-between">
        <div>
          <h2>Cơ quan, đơn vị</h2>
        </div>
        <button className="btn" onClick={() => setEditing({})}>
          <IconPlus size={16} />
          Thêm đơn vị
        </button>
      </div>
      <ErrorBox error={error} />
      <div className="table-wrap">
        <table className="data-table responsive">
          <thead>
            <tr>
              <th>Tên cơ quan, đơn vị</th>
              <th>Mã</th>
              <th>Loại đánh giá</th>
              <th className="num">Tài khoản</th>
              <th>Trạng thái</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {units.map((u) => (
              <tr key={u.id}>
                <td className="col-title">
                  <strong>{u.name}</strong>
                  {u.agency && <div className="muted small">{u.agency}</div>}
                </td>
                <td data-label="Mã">
                  <code>{u.code}</code>
                </td>
                <td data-label="Loại đánh giá">{u.kind === 'vien_chuc' ? 'Viên chức (NĐ 233)' : 'Công chức (NĐ 335)'}</td>
                <td className="num" data-label="Tài khoản">{u.users}</td>
                <td data-label="Trạng thái">{u.active ? <span className="badge status-hoan_thanh">Đang sử dụng</span> : <span className="badge outcome-chua_den_han">Tạm ẩn</span>}</td>
                <td className="nowrap">
                  <button className="btn btn-small" onClick={() => setEditing(u)}>
                    Sửa
                  </button>{' '}
                  <button className="btn btn-small" disabled={busy} onClick={() => toggle(u)}>
                    {u.active ? 'Tạm ẩn' : 'Bật sử dụng'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && <UnitForm initial={editing} onClose={() => setEditing(null)} onSaved={() => (setEditing(null), onChange())} />}
    </section>
  );
}

function UnitForm({ initial, onClose, onSaved }) {
  const isNew = !initial.id;
  const [form, setForm] = useState({
    name: initial.name ?? '',
    code: initial.code ?? '',
    agency: initial.agency ?? 'UBND xã Lộc Quang',
    kind: initial.kind ?? 'cong_chuc',
  });
  const { busy, error, run } = useAction();
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  return (
    <Modal title={isNew ? 'Thêm cơ quan, đơn vị' : `Sửa: ${initial.name}`} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            if (isNew) await api.post('/units', form);
            else await api.patch(`/units/${initial.id}`, form);
            onSaved();
          });
        }}
      >
        <ErrorBox error={error} />
        <Field label="Tên cơ quan, đơn vị *">
          <input value={form.name} onChange={set('name')} required />
        </Field>
        <div className="grid-2">
          <Field label="Mã viết tắt *">
            <input value={form.code} onChange={set('code')} pattern="[A-Za-z0-9_\-]{2,30}" required />
          </Field>
          <Field label="Cơ quan cấp trên">
            <input value={form.agency} onChange={set('agency')} />
          </Field>
        </div>
        <Field label="Loại đánh giá" hint={isNew ? '' : 'Chỉ đổi khi chưa có tài khoản'}>
          <select value={form.kind} onChange={set('kind')}>
            <option value="cong_chuc">Công chức – NĐ 335 (cơ quan hành chính, chấm theo quý)</option>
            <option value="vien_chuc">Viên chức – NĐ 233 (đơn vị sự nghiệp, phiếu năm)</option>
          </select>
        </Field>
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
