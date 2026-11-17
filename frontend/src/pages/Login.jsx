import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { ErrorBox, Field, useAction } from '../components/ui.jsx';

export default function Login() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, run } = useAction();

  if (user) return <Navigate to={location.state?.from || '/'} replace />;

  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      await login(username, password);
      navigate(location.state?.from || '/', { replace: true });
    });
  };

  return (
    <div className="auth-page">
      <form className="card auth-card" onSubmit={submit}>
        <img src="/favicon.svg" alt="" width="52" height="52" />
        <p className="auth-unit">UBND xã Lộc Quang · Trung tâm Dịch vụ tổng hợp</p>
        <h1>Hệ thống quản lý công việc</h1>
        <p className="muted">Đăng nhập bằng tên đăng nhập do trưởng phòng cấp.</p>
        <ErrorBox error={error} />
        <Field label="Tên đăng nhập">
          <input
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
            autoFocus
          />
        </Field>
        <Field label="Mật khẩu">
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>
        <button className="btn btn-primary btn-block" disabled={busy}>
          {busy ? 'Đang đăng nhập…' : 'Đăng nhập'}
        </button>
        <p className="muted small">Quên mật khẩu hoặc chưa có tài khoản: liên hệ trưởng phòng để được cấp.</p>
      </form>
    </div>
  );
}
