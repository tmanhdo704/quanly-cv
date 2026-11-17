import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { ROLE_LABELS } from '../labels.js';
import { useLiveSync } from '../live.js';

export const UNIT_NAME = 'Trung tâm Dịch vụ tổng hợp · UBND xã Lộc Quang';

/** Chữ cái đầu của tên (từ cuối có chữ cái): "Nguyễn Minh" → M, "Quản trị (tạm)" → T. */
function initialOf(name) {
  const words = String(name ?? '').match(/\p{L}+/gu) ?? [];
  return (words.at(-1)?.[0] ?? '?').toUpperCase();
}

export default function Layout() {
  const { user, logout, isTP } = useAuth();
  const { unreadCount: unread } = useLiveSync();
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setMenuOpen(false), [location.pathname]);

  return (
    <div className="app">
      <header className="masthead">
        <div className="masthead-inner">
          <Link to="/" className="brand">
            <img src="/favicon.svg" alt="" width="38" height="38" />
            <span className="brand-text">
              <span className="brand-title">Hệ thống quản lý công việc</span>
              <span className="brand-unit">{UNIT_NAME}</span>
            </span>
          </Link>
          <div className="topbar-right">
            <NavLink to="/thong-bao" className="bell" title="Thông báo" aria-label={`Thông báo, ${unread} chưa đọc`}>
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                <path
                  d="M12 3a6 6 0 0 0-6 6v3.6L4.3 15.4A1 1 0 0 0 5.2 17h13.6a1 1 0 0 0 .9-1.6L18 12.6V9a6 6 0 0 0-6-6Zm0 18a2.5 2.5 0 0 0 2.4-2h-4.8A2.5 2.5 0 0 0 12 21Z"
                  fill="currentColor"
                />
              </svg>
              {unread > 0 && <span className="bell-count">{unread > 99 ? '99+' : unread}</span>}
            </NavLink>
            <div className="user-menu">
              <button type="button" className="user-btn" onClick={() => setMenuOpen((o) => !o)} aria-expanded={menuOpen}>
                <span className="avatar">{initialOf(user.name)}</span>
                <span className="user-name">{user.name}</span>
              </button>
              {menuOpen && (
                <div className="dropdown card">
                  <div className="dropdown-head">
                    <strong>{user.name}</strong>
                    <span className="muted small">
                      {ROLE_LABELS[user.role]} · tên đăng nhập: {user.username}
                    </span>
                  </div>
                  <Link to="/doi-mat-khau">Đổi mật khẩu</Link>
                  <Link to="/huong-dan">Hướng dẫn sử dụng</Link>
                  <button type="button" className="link" onClick={logout}>
                    Đăng xuất
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>
      <nav className="mainnav" aria-label="Menu chính">
        <div className="mainnav-inner">
          <NavLink to="/" end>
            Trang chủ
          </NavLink>
          <NavLink to="/van-ban">Văn bản đến</NavLink>
          <NavLink to="/viec">Công việc</NavLink>
          <NavLink to="/gia-han">Đề nghị gia hạn</NavLink>
          <NavLink to="/danh-muc">Danh mục sản phẩm</NavLink>
          <NavLink to="/kpi">Đánh giá KPI</NavLink>
          {isTP && <NavLink to="/nguoi-dung">Quản lý tài khoản</NavLink>}
          <NavLink to="/huong-dan" className="nav-help">
            Hướng dẫn
          </NavLink>
        </div>
      </nav>
      <main className="container">
        <Outlet />
      </main>
    </div>
  );
}
