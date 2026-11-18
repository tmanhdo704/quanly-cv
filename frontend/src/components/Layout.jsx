import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { ROLE_LABELS } from '../labels.js';
import { useLiveSync } from '../live.js';
import {
  IconBell,
  IconCatalog,
  IconChart,
  IconStats,
  IconClose,
  IconDocument,
  IconExtension,
  IconGuide,
  IconHome,
  IconKey,
  IconLogout,
  IconMenu,
  IconPlus,
  IconTasks,
  IconShield,
  IconUsers,
} from './icons.jsx';

export const UNIT_NAME = 'Phòng Văn hóa – Xã hội';

/** Chữ cái đầu của tên (từ cuối có chữ cái): "Nguyễn Minh" → M, "Quản trị (tạm)" → T. */
function initialOf(name) {
  const words = String(name ?? '').match(/\p{L}+/gu) ?? [];
  return (words.at(-1)?.[0] ?? '?').toUpperCase();
}

function Item({ to, icon: Icon, children, end }) {
  return (
    <NavLink to={to} end={end} className="nav-item">
      <Icon />
      <span>{children}</span>
    </NavLink>
  );
}

export default function Layout() {
  const { user, logout, isAdmin, can } = useAuth();
  const { unreadCount: unread, checkedAt } = useLiveSync();
  const [navOpen, setNavOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setNavOpen(false), [location.pathname]);

  return (
    <div className={`shell ${navOpen ? 'nav-open' : ''}`}>
      <a href="#noi-dung" className="skip-link">
        Bỏ qua menu, tới nội dung chính
      </a>

      <aside className="sidebar" aria-label="Menu chính">
        <div className="sidebar-head">
          <Link to="/" className="brand">
            <img src="/favicon.svg" alt="" width="32" height="32" />
            <span className="brand-text">
              <span className="brand-title">Quản lý công việc</span>
              <span className="brand-unit">{UNIT_NAME}</span>
            </span>
          </Link>
          <button type="button" className="icon-btn sidebar-close" onClick={() => setNavOpen(false)} aria-label="Đóng menu">
            <IconClose />
          </button>
        </div>

        <nav className="sidebar-nav">
          <div className="nav-group">
            <Item to="/" icon={IconHome} end>
              Trang chủ
            </Item>
            <Item to="/van-ban" icon={IconDocument}>
              Văn bản đến
            </Item>
            <Item to="/viec" icon={IconTasks}>
              Công việc
            </Item>
            <Item to="/gia-han" icon={IconExtension}>
              Đề nghị gia hạn
            </Item>
          </div>
          <div className="nav-group">
            <span className="nav-group-title">Theo dõi, đánh giá</span>
            <Item to="/kpi" icon={IconChart}>
              Đánh giá KPI
            </Item>
            {can('xem_thong_ke') && (
              <Item to="/thong-ke" icon={IconStats}>
                Thống kê
              </Item>
            )}
            <Item to="/danh-muc" icon={IconCatalog}>
              Danh mục
            </Item>
          </div>
          {isAdmin && (
            <div className="nav-group">
              <span className="nav-group-title">Quản trị hệ thống</span>
              <Item to="/nguoi-dung" icon={IconUsers}>
                Quản lý tài khoản
              </Item>
              <Item to="/phan-quyen" icon={IconShield}>
                Phân quyền
              </Item>
            </div>
          )}
          <div className="nav-group">
            <span className="nav-group-title">Trợ giúp</span>
            <Item to="/huong-dan" icon={IconGuide}>
              Hướng dẫn sử dụng
            </Item>
          </div>
        </nav>

        <div className="sidebar-user">
          <span className="avatar" aria-hidden="true">
            {initialOf(user.name)}
          </span>
          <span className="user-meta">
            <strong>{user.name}</strong>
            <span>{ROLE_LABELS[user.role]}</span>
          </span>
          <div className="user-actions">
            <Link to="/doi-mat-khau" className="icon-btn" title="Đổi mật khẩu" aria-label="Đổi mật khẩu">
              <IconKey />
            </Link>
            <button type="button" className="icon-btn" onClick={logout} title="Đăng xuất" aria-label="Đăng xuất">
              <IconLogout />
            </button>
          </div>
        </div>
      </aside>
      <div className="scrim" onClick={() => setNavOpen(false)} aria-hidden="true" />

      <div className="main">
        <header className="topbar">
          <button type="button" className="icon-btn menu-btn" onClick={() => setNavOpen(true)} aria-label="Mở menu" aria-expanded={navOpen}>
            <IconMenu />
          </button>
          <span className="topbar-unit">{UNIT_NAME}</span>
          <span className="demo-tag" title="Đang chạy thử, dữ liệu chưa chính thức">Bản thử nghiệm</span>
          <div className="topbar-right">
            {checkedAt && (
              <span className="sync-state" title="Dữ liệu tự cập nhật khoảng 20 giây một lần">
                <span className="live-dot" aria-hidden="true" />
                Đã đồng bộ
              </span>
            )}
            {can('nhap_van_ban') ? (
              <Link to="/van-ban/moi" className="btn btn-primary btn-small topbar-action">
                <IconPlus size={16} />
                Nhập văn bản
              </Link>
            ) : can('tu_ghi_nhan') ? (
              <Link to="/viec/moi?self=1" className="btn btn-primary btn-small topbar-action">
                <IconPlus size={16} />
                Ghi nhận việc
              </Link>
            ) : null}
            <NavLink to="/thong-bao" className="icon-btn bell" aria-label={`Thông báo, ${unread} chưa đọc`} title="Thông báo">
              <IconBell />
              {unread > 0 && <span className="bell-count">{unread > 99 ? '99+' : unread}</span>}
            </NavLink>
          </div>
        </header>
        <main id="noi-dung" className="container" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
