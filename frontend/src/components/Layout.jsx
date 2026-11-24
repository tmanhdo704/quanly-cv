import Clock from './Clock.jsx';
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { defaultView, viewCount, viewsFor } from '../taskViews.js';
import { useAuth } from '../auth.jsx';
import { ROLE_LABELS } from '../labels.js';
import { useLiveSync } from '../live.js';
import { UNIT_KEY } from '../api/client.js';
import {
  IconAlert,
  IconAll,
  IconBell,
  IconDeclined,
  IconDone,
  IconInbox,
  IconWaiting,
  IconWatch,
  IconCatalog,
  IconChart,
  IconStats,
  IconClose,
  IconDocument,
  IconExtension,
  IconContact,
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

/** Tên đơn vị của người đăng nhập; quản trị hệ thống chọn đơn vị đang hỗ trợ. */
export function useUnitName() {
  const { user } = useAuth();
  return user?.unit?.name ?? '';
}

/** Ô chọn đơn vị cho quản trị hệ thống: đổi đơn vị thì tải lại để mọi màn hình lấy đúng dữ liệu. */
function UnitSwitcher() {
  const { user } = useAuth();
  if (user?.role !== 'admin' || !user.units?.length) return null;
  return (
    <select
      className="unit-switcher"
      value={user.unit?.id ?? ''}
      aria-label="Đơn vị đang hỗ trợ"
      title="Quản trị hệ thống: chọn đơn vị để xem, hỗ trợ"
      onChange={(e) => {
        localStorage.setItem(UNIT_KEY, e.target.value);
        window.location.assign('/');
      }}
    >
      {user.units.map((u) => (
        <option key={u.id} value={u.id}>
          {u.name}
          {u.active ? '' : ' (tạm ẩn)'}
        </option>
      ))}
    </select>
  );
}

/** Chữ cái đầu của tên (từ cuối có chữ cái): "Nguyễn Minh" → M, "Quản trị (tạm)" → T. */
function initialOf(name) {
  const words = String(name ?? '').match(/\p{L}+/gu) ?? [];
  return (words.at(-1)?.[0] ?? '?').toUpperCase();
}

function Item({ to, icon: Icon, children, end, count, tone }) {
  return (
    <NavLink to={to} end={end} className="nav-item">
      <Icon />
      <span>{children}</span>
      <NavCount n={count} tone={tone} />
    </NavLink>
  );
}

/** Số đếm ở cuối một mục; không hiện khi bằng 0. */
function NavCount({ n, tone }) {
  if (!n) return null;
  return <span className={`nav-count ${tone ?? ''}`}>{n > 999 ? '999+' : n}</span>;
}

const VIEW_ICONS = {
  moi: IconInbox,
  'dang-lam': IconTasks,
  'qua-han': IconAlert,
  'cho-duyet': IconWaiting,
  'hoan-thanh': IconDone,
  'tu-choi': IconDeclined,
  'dang-xu-ly': IconWatch,
  'cua-toi': IconInbox,
  'tat-ca': IconAll,
};

/** Một mục công việc (trang /viec với ?tab=…); NavLink không so được query nên tự xác định mục đang mở. */
function ViewItem({ view, counts, isLeader }) {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const active = location.pathname === '/viec' && (params.get('tab') || defaultView(isLeader)) === view.key;
  const Icon = VIEW_ICONS[view.key] ?? IconTasks;
  return (
    <Link to={`/viec?tab=${view.key}`} className={`nav-item ${active ? 'active' : ''}`} aria-current={active ? 'page' : undefined}>
      <Icon />
      <span>{view.label}</span>
      <NavCount n={viewCount(view, counts)} tone={view.tone} />
    </Link>
  );
}

export default function Layout() {
  const { user, logout, isAdmin, can, isLeader } = useAuth();
  const unitName = useUnitName();
  const { unreadCount: unread, checkedAt, counts } = useLiveSync();
  const views = viewsFor(isLeader).filter((v) => !v.optional || viewCount(v, counts) > 0);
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
              {/* Quản trị hệ thống không thuộc đơn vị nào (chọn đơn vị ở thanh trên); tài khoản đơn vị thấy tên đơn vị mình. */}
              {!isAdmin && unitName && <span className="brand-unit">{unitName}</span>}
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
          </div>
          <div className="nav-group">
            <span className="nav-group-title">{isLeader ? 'Công việc' : 'Việc của tôi'}</span>
            {views.slice(0, isLeader ? 1 : views.length).map((v) => (
              <ViewItem key={v.key} view={v} counts={counts} isLeader={isLeader} />
            ))}
            {isLeader && can('phe_duyet') && (
              <Item to="/gia-han" icon={IconExtension} count={counts?.['gia-han']} tone="warn">
                Đề nghị gia hạn
              </Item>
            )}
            {isLeader &&
              views.slice(1).map((v) => <ViewItem key={v.key} view={v} counts={counts} isLeader={isLeader} />)}
            {isLeader && (
              <Item to="/van-ban" icon={IconDocument}>
                Văn bản đến
              </Item>
            )}
          </div>
          <div className="nav-group">
            <span className="nav-group-title">{isLeader ? 'Theo dõi, đánh giá' : 'Đánh giá'}</span>
            <Item to="/kpi" icon={IconChart}>
              {isLeader ? 'Đánh giá, xếp loại' : 'Đánh giá của tôi'}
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
            <a href="https://xalocquang.site/#lien-he" target="_blank" rel="noopener" className="nav-item">
              <IconContact />
              <span>Liên hệ</span>
            </a>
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
          {isAdmin ? <UnitSwitcher /> : <span className="topbar-unit">{unitName}</span>}
          <span className="demo-tag" title="Đang chạy thử, dữ liệu chưa chính thức">Bản thử nghiệm</span>
          <div className="topbar-right">
            <Clock />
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
