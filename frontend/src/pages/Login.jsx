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

  if (user) return <Navigate to={location.state?.from || '/viec'} replace />;

  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      await login(username, password);
      navigate(location.state?.from || '/viec', { replace: true });
    });
  };

  return (
    <div className="auth-page">
      <form className="card auth-card" onSubmit={submit}>
        <img src="/favicon.svg" alt="" width="44" height="44" />
        <h1>Quản lý công việc</h1>
        <p className="muted">Trung tâm Dịch vụ tổng hợp, UBND xã Lộc Quang</p>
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
        <p className="muted small">Quên mật khẩu: liên hệ trưởng phòng để được cấp lại.</p>
      </form>
    </div>
  );
}
