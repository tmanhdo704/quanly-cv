import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { ErrorBox, Field, useAction } from '../components/ui.jsx';

export default function ChangePassword({ forced = false }) {
  const { setUser, logout } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [done, setDone] = useState(false);
  const { busy, error, setError, run } = useAction();
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = (e) => {
    e.preventDefault();
    if (form.newPassword !== form.confirm) return setError(new Error('Mật khẩu nhập lại không khớp.'));
    run(async () => {
      const data = await api.post('/auth/change-password', {
        currentPassword: form.currentPassword,
        newPassword: form.newPassword,
      });
      setUser(data.user);
      setDone(true);
      if (forced) navigate('/', { replace: true });
    });
  };

  const body = (
    <form className={`card ${forced ? 'auth-card' : 'narrow'}`} onSubmit={submit}>
      <h1>{forced ? 'Đặt mật khẩu mới' : 'Đổi mật khẩu'}</h1>
      {forced && <p className="muted">Bạn đang dùng mật khẩu tạm. Hãy đặt mật khẩu riêng trước khi tiếp tục.</p>}
      {done && <div className="alert alert-ok">Đã đổi mật khẩu.</div>}
      <ErrorBox error={error} />
      <Field label={forced ? 'Mật khẩu tạm' : 'Mật khẩu hiện tại'}>
        <input type="password" autoComplete="current-password" value={form.currentPassword} onChange={set('currentPassword')} required />
      </Field>
      <Field label="Mật khẩu mới">
        <input type="password" autoComplete="new-password" value={form.newPassword} onChange={set('newPassword')} required />
      </Field>
      <Field label="Nhập lại mật khẩu mới">
        <input type="password" autoComplete="new-password" value={form.confirm} onChange={set('confirm')} required />
      </Field>
      <div className="row">
        <button className="btn btn-primary" disabled={busy}>
          {busy ? 'Đang lưu…' : 'Lưu mật khẩu'}
        </button>
        {forced && (
          <button type="button" className="btn" onClick={logout}>
            Đăng xuất
          </button>
        )}
      </div>
    </form>
  );

  return forced ? <div className="auth-page single">{body}</div> : body;
}
