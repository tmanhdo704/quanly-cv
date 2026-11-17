import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { ROLE_LABELS } from '../labels.js';

function useUnreadCount() {
  const [count, setCount] = useState(0);
  const location = useLocation();
  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .get('/notifications?unread=1')
        .then((d) => alive && setCount(d.unreadCount))
        .catch(() => {});
    load();
    const timer = setInterval(load, 60_000);
    window.addEventListener('notifications:changed', load);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener('notifications:changed', load);
    };
  }, [location.pathname]);
  return count;
}

export default function Layout() {
  const { user, logout, isTP } = useAuth();
  const unread = useUnreadCount();
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setMenuOpen(false), [location.pathname]);

  return (
    <div className="app">
      <header className="topbar">
        <Link to="/viec" className="brand">
          <img src="/favicon.svg" alt="" width="28" height="28" />
          <span>Quản lý công việc</span>
        </Link>
        <nav className="nav">
          <NavLink to="/viec">Công việc</NavLink>
          <NavLink to="/gia-han">Gia hạn</NavLink>
          <NavLink to="/danh-muc">Danh mục</NavLink>
          <NavLink to="/kpi">KPI</NavLink>
          {isTP && <NavLink to="/nguoi-dung">Người dùng</NavLink>}
        </nav>
        <div className="topbar-right">
          <NavLink to="/thong-bao" className="bell" aria-label={`Thông báo, ${unread} chưa đọc`}>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path
                d="M12 3a6 6 0 0 0-6 6v3.6L4.3 15.4A1 1 0 0 0 5.2 17h13.6a1 1 0 0 0 .9-1.6L18 12.6V9a6 6 0 0 0-6-6Zm0 18a2.5 2.5 0 0 0 2.4-2h-4.8A2.5 2.5 0 0 0 12 21Z"
                fill="currentColor"
              />
            </svg>
            {unread > 0 && <span className="bell-count">{unread > 99 ? '99+' : unread}</span>}
          </NavLink>
          <div className="user-menu">
            <button type="button" className="user-btn" onClick={() => setMenuOpen((o) => !o)} aria-expanded={menuOpen}>
              <span className="avatar">{user.name.split(' ').pop()?.[0] ?? '?'}</span>
              <span className="user-name">{user.name}</span>
            </button>
            {menuOpen && (
              <div className="dropdown card">
                <div className="dropdown-head">
                  <strong>{user.name}</strong>
                  <span className="muted small">{ROLE_LABELS[user.role]}</span>
                </div>
                <Link to="/doi-mat-khau">Đổi mật khẩu</Link>
                <button type="button" className="link" onClick={logout}>
                  Đăng xuất
                </button>
              </div>
            )}
          </div>
        </div>
      </header>
      <main className="container">
        <Outlet />
      </main>
    </div>
  );
}
