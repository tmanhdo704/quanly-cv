import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { defaultView, viewCount, viewsFor } from '../taskViews.js';
import { useAuth } from '../auth.jsx';
import { ROLE_LABELS } from '../labels.js';
import { useLiveSync } from '../live.js';
import { UNIT_KEY } from '../api/client.js';
import { RefreshHint } from './ui.jsx';
import ErrorBoundary from './ErrorBoundary.jsx';
import ScrollManager from './ScrollManager.jsx';
import {
  IconAll,
  IconArchive,
  IconViewed,
  IconBell,
  IconUser,
  IconDone,
  IconInbox,
  IconWaiting,
  IconStats,
  IconArrowBack,
  IconDocument,
  IconContact,
  IconGuide,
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

function Item({ to, icon: Icon, children, end, count, tone, also }) {
  // `also`: đường dẫn khác cũng tính là đang ở mục này (Thống kê gồm cả trang Đánh giá, xếp loại).
  const { pathname } = useLocation();
  const extra = also && pathname.startsWith(also);
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) => `nav-item ${isActive || extra ? 'active' : ''}`}
      aria-current={extra ? 'page' : undefined}
      data-tip={typeof children === 'string' ? children : undefined}
    >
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
  'dang-lam': IconTasks,
  'cho-duyet': IconWaiting,
  'hoan-thanh': IconDone,
  'dang-xu-ly': IconTasks,
  'cua-toi': IconInbox,
  'tat-ca': IconAll,
  'da-xem': IconViewed,
  'luu-tru': IconArchive,
};

/** Một mục công việc (trang /viec với ?tab=…); NavLink không so được query nên tự xác định mục đang mở. */
function ViewItem({ view, counts, isLeader }) {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const active = location.pathname === '/viec' && (params.get('tab') || defaultView(isLeader)) === view.key;
  const Icon = VIEW_ICONS[view.key] ?? IconTasks;
  return (
    <Link
      to={`/viec?tab=${view.key}`}
      className={`nav-item ${active ? 'active' : ''}`}
      aria-current={active ? 'page' : undefined}
      data-tip={view.label}
    >
      <Icon />
      <span>{view.label}</span>
      {!view.quiet && <NavCount n={viewCount(view, counts)} tone={view.tone} />}
    </Link>
  );
}

/** Các trang mở từ Trang cá nhân (kiểu Cài đặt): menu vẫn sáng mục "Trang cá nhân", nút Quay lại về đó. */
const inProfile = (pathname, can) =>
  /^\/(ca-nhan|danh-muc)(\/|$)/.test(pathname) || (pathname === '/kpi' && !can('xem_thong_ke'));

/** Lãnh đạo: Thống kê, Quản lý cá nhân nằm trên thanh trên (điện thoại: trong menu). Quản trị giữ ở menu trái. */
export const hasTopNav = (user, can) => user?.role === 'lanh_dao' && can('xem_thong_ke');

/** Trang mở thẳng từ menu, thanh trên: không có nút Quay lại. */
const TOP_PAGES = ['/', '/viec', '/van-ban', '/thong-ke', '/thong-ke/ca-nhan', '/kpi', '/thong-bao', '/ca-nhan', '/huong-dan', '/nguoi-dung', '/phan-quyen'];

/**
 * Nút "Quay lại" chỉ hiện khi đang xem bên trong một mục (một việc, một văn bản, một mục của Trang cá nhân…).
 * Về trang trước trong phần mềm; nếu mở thẳng (link, dấu trang, cửa sổ từ DNIS) thì lên trang cha.
 */
function BackButton() {
  const { pathname: raw } = useLocation();
  const { can } = useAuth();
  const navigate = useNavigate();
  const pathname = raw.replace(/\/+$/, '') || '/';
  const profileChild = pathname !== '/ca-nhan' && inProfile(pathname, can);
  if (TOP_PAGES.includes(pathname) && !profileChild) return null;
  const goBack = () => {
    if ((window.history.state?.idx ?? 0) > 0) return navigate(-1);
    const parent = pathname.replace(/\/[^/]+$/, '');
    return navigate(parent || (profileChild ? '/ca-nhan' : '/'));
  };
  return (
    <button type="button" className="back-btn" onClick={goBack} title="Quay lại trang trước" aria-label="Quay lại trang trước">
      <IconArrowBack />
      <span>Quay lại</span>
    </button>
  );
}

export default function Layout() {
  const { user, logout, isAdmin, can, isLeader } = useAuth();
  const unitName = useUnitName();
  const topNav = hasTopNav(user, can);
  const { unreadCount: unread, counts } = useLiveSync(user.id);
  const views = viewsFor(isLeader).filter((v) => !v.optional || viewCount(v, counts) > 0);
  const [navOpen, setNavOpen] = useState(false);
  // Máy tính: menu trái thu gọn còn cột biểu tượng (nhớ theo trình duyệt).
  const [mini, setMini] = useState(() => localStorage.getItem('qlcv.sideMini') === '1');
  const toggleMini = () => {
    localStorage.setItem('qlcv.sideMini', mini ? '0' : '1');
    setMini(!mini);
  };
  const location = useLocation();
  useEffect(() => setNavOpen(false), [location.pathname, location.search]);
  // Số trên mục "Công việc" của thanh dưới (điện thoại): các mục cần chú ý (chờ duyệt…).
  const urgent = views.filter((v) => v.tone).reduce((s, v) => s + (viewCount(v, counts) ?? 0), 0);

  return (
    <div className={`shell ${navOpen ? 'nav-open' : ''} ${mini ? 'side-mini' : ''}`}>
      <a href="#noi-dung" className="skip-link">
        Bỏ qua menu, tới nội dung chính
      </a>

      <aside className="sidebar" aria-label="Menu chính">
        <div className="sidebar-head">
          {/* Kiểu YouTube: nút ba gạch rồi tới logo kèm chữ. Máy tính: thu gọn / mở rộng menu; màn hình nhỏ: đóng menu. */}
          <button
            type="button"
            className="icon-btn side-toggle"
            onClick={toggleMini}
            aria-expanded={!mini}
            aria-label={mini ? 'Mở rộng menu' : 'Thu gọn menu'}
            title={mini ? 'Mở rộng menu' : 'Thu gọn menu'}
          >
            <IconMenu size={22} />
          </button>
          <button type="button" className="icon-btn sidebar-close" onClick={() => setNavOpen(false)} aria-label="Đóng menu">
            <IconMenu size={22} />
          </button>
          {/* Không có mục "Trang chủ" riêng: bấm logo, tên app để về trang chủ. */}
          <NavLink to="/" end className="brand" title="Trang chủ Rõ Việc" aria-label="Rõ Việc – về trang chủ">
            <img src="/logo.png" alt="" width="30" height="30" />
            <span className="brand-title">Rõ Việc</span>
          </NavLink>
        </div>

        <nav className="sidebar-nav">
          <div className="nav-group">
            <span className="nav-group-title">{isLeader ? 'Công việc' : 'Việc của tôi'}</span>
            {/* Lãnh đạo: văn bản đến lên đầu (đa số việc đến từ văn bản trên DNIS), rồi giao nhiệm vụ không có văn bản. */}
            {isLeader && (
              <Item to="/van-ban" icon={IconDocument} count={counts?.['van-ban']} tone="warn">
                Văn bản đến
              </Item>
            )}
            {isLeader && can('giao_viec') && (
              <Item to="/viec/moi" icon={IconPlus}>
                Giao nhiệm vụ
              </Item>
            )}
            {views.map((v) => (
              <ViewItem key={v.key} view={v} counts={counts} isLeader={isLeader} />
            ))}
          </div>
          {can('xem_thong_ke') && (
            <div className={`nav-group ${topNav ? 'phone-only' : ''}`}>
              <span className="nav-group-title">Theo dõi, đánh giá</span>
              {/* Trong Thống kê có thẻ "Đánh giá, xếp loại". */}
              <Item to="/thong-ke" icon={IconStats} also="/kpi" end={topNav}>
                Thống kê
              </Item>
              {topNav && can('xem_toan_phong') && (
                <Item to="/thong-ke/ca-nhan" icon={IconUsers}>
                  Quản lý cá nhân
                </Item>
              )}
            </div>
          )}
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
          {/* Kiểu Cài đặt: đánh giá của tôi, danh mục, giao diện, mật khẩu, Zalo đều nằm trong này. */}
          <div className="nav-group">
            <span className="nav-group-title">Tài khoản</span>
            <Item to="/ca-nhan" icon={IconUser} also={inProfile(location.pathname, can) ? location.pathname : undefined}>
              Trang cá nhân
            </Item>
          </div>
          {/* Luôn nằm sát đáy menu. */}
          <div className="nav-group nav-group-bottom">
            <span className="nav-group-title">Trợ giúp</span>
            <Item to="/huong-dan" icon={IconGuide}>
              Hướng dẫn sử dụng
            </Item>
            <a href="https://xalocquang.site/#lien-he" target="_blank" rel="noopener" className="nav-item" data-tip="Liên hệ">
              <IconContact />
              <span>Liên hệ</span>
            </a>
          </div>
        </nav>
      </aside>
      <div className="scrim" onClick={() => setNavOpen(false)} aria-hidden="true" />

      <div className="main">
        {/* Thanh trên: luôn hiện tên người đang đăng nhập (bấm để mở Trang cá nhân), rồi chuông thông báo cạnh nút đăng xuất.
            Logo hiện khi menu trái thu gọn hoặc bị ẩn; nút mở menu chỉ hiện khi menu trái bị ẩn (màn hình ≤ 1024px). */}
        <header className="topbar">
          <button type="button" className="icon-btn menu-btn" onClick={() => setNavOpen(true)} aria-label="Mở menu" aria-expanded={navOpen}>
            <IconMenu size={22} />
          </button>
          <NavLink to="/" end className="topbar-brand" title="Về trang chủ" aria-label="Về trang chủ">
            <img src="/logo.png" alt="" width="30" height="30" />
            <span className="brand-title">Rõ Việc</span>
          </NavLink>
          <BackButton />
          {isAdmin ? <UnitSwitcher /> : <span className="topbar-unit">{unitName}</span>}
          {topNav && (
            <nav className="topbar-nav" aria-label="Theo dõi, đánh giá">
              <NavLink to="/thong-ke" end className={({ isActive }) => `topbar-link ${isActive || location.pathname.startsWith('/kpi') ? 'active' : ''}`}>
                <IconStats size={18} />
                Thống kê
              </NavLink>
              {can('xem_toan_phong') && (
                <NavLink to="/thong-ke/ca-nhan" className="topbar-link">
                  <IconUsers size={18} />
                  Quản lý cá nhân
                </NavLink>
              )}
            </nav>
          )}
          <div className="topbar-right">
            <NavLink to="/ca-nhan" className="topbar-user" title="Trang cá nhân, đổi mật khẩu">
              {/* Không dùng ảnh đại diện; điện thoại hẹp chỉ còn biểu tượng người. */}
              <span className="topbar-user-icon" aria-hidden="true">
                <IconUser />
              </span>
              <span className="topbar-user-text">
                <span className="online-dot" aria-hidden="true" />
                <strong>{user.name}</strong>
                <span className="topbar-user-role">· {ROLE_LABELS[user.role]}</span>
              </span>
            </NavLink>
            <NavLink to="/thong-bao" className="icon-btn bell" aria-label={`Thông báo, ${unread} chưa đọc`} title="Thông báo">
              <IconBell />
              {unread > 0 && <span className="bell-count">{unread > 99 ? '99+' : unread}</span>}
            </NavLink>
            <button type="button" className="icon-btn topbar-logout" onClick={logout} title="Đăng xuất" aria-label="Đăng xuất">
              <IconLogout />
            </button>
          </div>
        </header>
        <main id="noi-dung" className="container" tabIndex={-1}>
          <ErrorBoundary resetKey={location.key}>
            <Outlet />
          </ErrorBoundary>
        </main>
        <ScrollManager />
        <RefreshHint />
      </div>

      {/* Điện thoại: thanh điều hướng dưới đáy (3 mục chính + "Thêm" mở menu đầy đủ); về trang chủ bằng logo ở thanh trên. */}
      <nav className="bottom-nav" aria-label="Điều hướng nhanh">
        <NavLink to="/viec" className="bottom-item">
          <IconTasks />
          <span>Công việc</span>
          {urgent > 0 && <span className="bottom-count">{urgent > 99 ? '99+' : urgent}</span>}
        </NavLink>
        {can('xem_thong_ke') ? (
          <NavLink to="/thong-ke" className={({ isActive }) => `bottom-item ${isActive || location.pathname.startsWith('/kpi') ? 'active' : ''}`}>
            <IconStats />
            <span>Thống kê</span>
          </NavLink>
        ) : (
          <NavLink to="/ca-nhan" className={`bottom-item ${inProfile(location.pathname, can) ? 'active' : ''}`}>
            <IconUser />
            <span>Cá nhân</span>
          </NavLink>
        )}
        <NavLink to="/thong-bao" className="bottom-item" aria-label={`Thông báo, ${unread} chưa đọc`}>
          <IconBell />
          <span>Thông báo</span>
          {unread > 0 && <span className="bottom-count">{unread > 99 ? '99+' : unread}</span>}
        </NavLink>
        <button type="button" className="bottom-item" onClick={() => setNavOpen(true)} aria-expanded={navOpen}>
          <IconMenu />
          <span>Thêm</span>
        </button>
      </nav>
    </div>
  );
}
