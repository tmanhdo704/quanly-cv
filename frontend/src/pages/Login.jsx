import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { IconAccept, IconChart, IconDocument } from '../components/icons.jsx';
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
      <aside className="auth-aside">
        <div className="brand">
          <img src="/favicon.svg" alt="" width="36" height="36" />
          <span className="brand-text">
            <span className="brand-title">Quản lý công việc</span>
            <span className="brand-unit">UBND xã Lộc Quang</span>
          </span>
        </div>
        <div>
          <h2>Giao việc, theo dõi và đánh giá kết quả trên một hệ thống</h2>
          <ul>
            <li>
              <IconDocument />
              <span>Nhập văn bản đến, chia việc cho từng cán bộ kèm hạn xử lý.</span>
            </li>
            <li>
              <IconAccept />
              <span>Cán bộ tiếp nhận, báo cáo kết quả; lãnh đạo phê duyệt ngay trên hệ thống.</span>
            </li>
            <li>
              <IconChart />
              <span>Tự tổng hợp tiến độ, đánh giá, xếp loại chất lượng công chức, viên chức.</span>
            </li>
          </ul>
        </div>
        <p className="small">UBND xã Lộc Quang · Bản thử nghiệm</p>
      </aside>
      <main className="auth-main">
        <form className="auth-card" onSubmit={submit}>
          <p className="auth-unit">UBND xã Lộc Quang · Bản thử nghiệm</p>
          <h1>Quản lý công việc</h1>
          <p className="muted">Dùng tên đăng nhập và mật khẩu được cấp.</p>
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
          <p className="muted small">Quên mật khẩu hoặc chưa có tài khoản: liên hệ quản trị hệ thống (cán bộ CNTT của phòng).</p>
        </form>
      </main>
    </div>
  );
}
