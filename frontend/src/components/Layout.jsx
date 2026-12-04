import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { defaultView, viewCount, viewsFor } from '../taskViews.js';
import { useAuth } from '../auth.jsx';
import { ROLE_LABELS } from '../labels.js';
import { useLiveSync } from '../live.js';
import { UNIT_KEY } from '../api/client.js';
import {
  IconAlert,
  IconAll,
  IconBell,
  IconUser,
  IconDone,
  IconInbox,
  IconWaiting,
  IconWatch,
  IconCatalog,
  IconChart,
  IconStats,
  IconClose,
  IconArrowBack,
  IconSideClose,
  IconSideOpen,
  IconDocument,
  IconContact,
  IconGuide,
  IconHouse,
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
  moi: IconInbox,
  'dang-lam': IconTasks,
  'qua-han': IconAlert,
  'cho-duyet': IconWaiting,
  'hoan-thanh': IconDone,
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
    <Link
      to={`/viec?tab=${view.key}`}
      className={`nav-item ${active ? 'active' : ''}`}
      aria-current={active ? 'page' : undefined}
      data-tip={view.label}
    >
      <Icon />
      <span>{view.label}</span>
      <NavCount n={viewCount(view, counts)} tone={view.tone} />
    </Link>
  );
}

/**
 * Nút thao tác chính: chỉ "Ghi nhận việc" cho chuyên viên. Lãnh đạo không có nút ở đây
 * (nhập văn bản không phải việc chính, vào từ trang Văn bản đến; giao việc ở Trang chủ, trang Công việc).
 */
export const hasSideAction = (can) => can('tu_ghi_nhan') && !can('nhap_van_ban');

function PrimaryAction({ className }) {
  const { can } = useAuth();
  if (!hasSideAction(can)) return null;
  return (
    <Link to="/viec/moi?self=1" className={`btn btn-primary ${className}`} title="Ghi nhận việc" data-tip="Ghi nhận việc">
      <IconPlus size={16} />
      <span>Ghi nhận việc</span>
    </Link>
  );
}

/**
 * Nút "Quay lại" ở đầu thanh trên, mọi trang trừ trang chủ: về trang trước trong phần mềm;
 * nếu mở thẳng (link, dấu trang, cửa sổ từ DNIS) thì lên trang cha (/van-ban/123 → /van-ban), hoặc trang chủ.
 */
function BackButton() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  if (pathname === '/') return null;
  const goBack = () => {
    if ((window.history.state?.idx ?? 0) > 0) return navigate(-1);
    const parent = pathname.replace(/\/[^/]+\/?$/, '');
    return navigate(parent || '/');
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
  const { unreadCount: unread, counts } = useLiveSync();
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
  // Số trên mục "Công việc" của thanh dưới (điện thoại): các mục cần chú ý (việc mới, quá hạn, chờ duyệt…).
  const urgent = views.filter((v) => v.tone).reduce((s, v) => s + (viewCount(v, counts) ?? 0), 0);

  return (
    <div className={`shell ${navOpen ? 'nav-open' : ''} ${mini ? 'side-mini' : ''}`}>
      <a href="#noi-dung" className="skip-link">
        Bỏ qua menu, tới nội dung chính
      </a>

      <aside className="sidebar" aria-label="Menu chính">
        <div className="sidebar-head">
          {/* Không có mục "Trang chủ" riêng: bấm logo, tên app để về trang chủ. */}
          <NavLink to="/" end className="brand" title="Về trang chủ" aria-label="Quản lý công việc – về trang chủ">
            <img src="/favicon.svg" alt="" width="28" height="28" />
            <span className="brand-text">
              <span className="brand-title">Quản lý công việc</span>
              {/* Tên đơn vị đã hiện ở thanh trên nên không nhắc lại ở đây. */}
            </span>
            {/* Biểu tượng ngôi nhà luôn hiện (điện thoại không có rê chuột) để biết đây là nút về trang chủ. */}
            <span className="brand-home" aria-hidden="true">
              <IconHouse size={15} />
            </span>
          </NavLink>
          <button type="button" className="icon-btn sidebar-close" onClick={() => setNavOpen(false)} aria-label="Đóng menu">
            <IconClose />
          </button>
        </div>

        {/* Máy tính không có thanh trên: chọn đơn vị (quản trị), nút "Ghi nhận việc" nằm ở đây. */}
        <div className="side-tools">
          {isAdmin && <UnitSwitcher />}
          <PrimaryAction className="side-action" />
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
          <div className="nav-group">
            <span className="nav-group-title">{isLeader ? 'Theo dõi, đánh giá' : 'Đánh giá'}</span>
            {/* Có quyền xem thống kê: một mục "Thống kê", trong đó có thẻ "Đánh giá, xếp loại". */}
            {can('xem_thong_ke') ? (
              <Item to="/thong-ke" icon={IconStats} also="/kpi">
                Thống kê
              </Item>
            ) : (
              <Item to="/kpi" icon={IconChart}>
                {isLeader ? 'Đánh giá, xếp loại' : 'Đánh giá của tôi'}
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
            <a href="https://xalocquang.site/#lien-he" target="_blank" rel="noopener" className="nav-item" data-tip="Liên hệ">
              <IconContact />
              <span>Liên hệ</span>
            </a>
          </div>
        </nav>

        {/* Thu gọn / mở rộng menu (máy tính): để ở đáy menu, biểu tượng khung menu, để không nhầm với nút quay lại. */}
        <div className="sidebar-foot">
          <button
            type="button"
            className="side-toggle"
            onClick={toggleMini}
            aria-pressed={mini}
            aria-label={mini ? 'Mở rộng menu' : 'Thu gọn menu'}
            title={mini ? 'Mở rộng menu' : 'Thu gọn menu'}
          >
            {mini ? <IconSideOpen /> : <IconSideClose />}
            <span>Thu gọn menu</span>
          </button>
        </div>
      </aside>
      <div className="scrim" onClick={() => setNavOpen(false)} aria-hidden="true" />

      <div className="main">
        {/* Thanh trên: luôn hiện tên người đang đăng nhập (bấm để mở Trang cá nhân), chuông thông báo, đăng xuất.
            Logo và nút mở menu chỉ hiện khi menu trái bị ẩn (màn hình ≤ 1024px). */}
        <header className="topbar">
          <BackButton />
          <button type="button" className="icon-btn menu-btn" onClick={() => setNavOpen(true)} aria-label="Mở menu" aria-expanded={navOpen}>
            <IconMenu />
          </button>
          <NavLink to="/" end className="topbar-brand" title="Về trang chủ" aria-label="Về trang chủ">
            <img src="/favicon.svg" alt="" width="28" height="28" />
            <span>Quản lý công việc</span>
            <span className="brand-home" aria-hidden="true">
              <IconHouse size={13} />
            </span>
          </NavLink>
          {isAdmin ? <UnitSwitcher /> : <span className="topbar-unit">{unitName}</span>}
          <div className="topbar-right">
            <PrimaryAction className="btn-small topbar-action" />
            <NavLink to="/thong-bao" className="icon-btn bell" aria-label={`Thông báo, ${unread} chưa đọc`} title="Thông báo">
              <IconBell />
              {unread > 0 && <span className="bell-count">{unread > 99 ? '99+' : unread}</span>}
            </NavLink>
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
            <button type="button" className="icon-btn topbar-logout" onClick={logout} title="Đăng xuất" aria-label="Đăng xuất">
              <IconLogout />
            </button>
          </div>
        </header>
        <main id="noi-dung" className="container" tabIndex={-1}>
          <Outlet />
        </main>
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
          <NavLink to="/kpi" className="bottom-item">
            <IconChart />
            <span>Đánh giá</span>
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
