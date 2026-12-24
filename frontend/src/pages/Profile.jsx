import { useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { ROLE_LABELS, STAFF_TYPE_LABELS } from '../labels.js';
import ChangePassword from './ChangePassword.jsx';
import DnisExtension from '../components/DnisExtension.jsx';
import ZaloConnect from '../components/ZaloConnect.jsx';
import { IconBell, IconCatalog, IconChart, IconDownload, IconKey, IconNext, IconTheme, IconUser } from '../components/icons.jsx';
import { useApi } from '../components/ui.jsx';

/** Các mục mở thành trang riêng /ca-nhan/<mục>. */
const SECTIONS = { 'mat-khau': ChangePassword, zalo: ZaloConnect, dnis: DnisExtension };

export function ProfileSection() {
  const { muc } = useParams();
  const Section = Object.hasOwn(SECTIONS, muc) ? SECTIONS[muc] : null;
  return Section ? <Section /> : <Navigate to="/ca-nhan" replace />;
}

function Row({ to, icon: Icon, title, note }) {
  return (
    <Link to={to} className="settings-row">
      <span className="settings-icon">
        <Icon />
      </span>
      <span className="settings-text">
        <span className="settings-title">{title}</span>
        {note && <span className="settings-note">{note}</span>}
      </span>
      <IconNext className="settings-next" />
    </Link>
  );
}

function Group({ title, children }) {
  return (
    <section className="settings-group">
      <h2>{title}</h2>
      <div className="card settings-list">{children}</div>
    </section>
  );
}

const THEMES = [
  ['sang', 'Sáng'],
  ['toi', 'Tối'],
  ['may', 'Theo máy'],
];

/** Chọn giao diện sáng / tối; nhớ theo trình duyệt (public/theme.js). */
function ThemePicker() {
  const [theme, setTheme] = useState(() => window.appTheme?.get() ?? 'sang');
  const pick = (v) => {
    window.appTheme?.set(v);
    setTheme(v);
  };
  return (
    <div className="settings-theme">
      <span className="settings-icon">
        <IconTheme />
      </span>
      <span className="settings-text">
        <span className="settings-title">Chế độ hiển thị</span>
      </span>
      <div className="tabs" role="group" aria-label="Chế độ hiển thị">
        {THEMES.map(([key, label]) => (
          <button key={key} type="button" className={`tab ${theme === key ? 'active' : ''}`} aria-pressed={theme === key} onClick={() => pick(key)}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Trang cá nhân kiểu Cài đặt: thông tin tài khoản và các mục ít dùng hằng ngày (giao diện, đánh giá, danh mục, mật khẩu). */
export default function Profile() {
  const { user, can, isLeader } = useAuth();
  const zalo = useApi(() => api.get('/zalo'), []);
  const dnis = useApi(() => api.get('/dnis-token'), []);
  const rows = [
    ['Tên đăng nhập', user.username],
    ['Chức vụ', user.position],
    ['Đơn vị', user.unit?.name],
    ['Loại cán bộ', user.role === 'admin' ? null : STAFF_TYPE_LABELS[user.staffType]],
    ['Email', user.email],
  ].filter(([, v]) => v);
  return (
    <div className="settings">
      <h1>Trang cá nhân</h1>
      <section className="card settings-me">
        <div className="settings-who">
          <span className="settings-icon">
            <IconUser size={22} />
          </span>
          <div>
            <strong>{user.name}</strong>
            <span className="settings-note">{ROLE_LABELS[user.role]}</span>
          </div>
        </div>
        <dl className="meta">
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </section>

      <Group title="Giao diện">
        <ThemePicker />
      </Group>

      <Group title="Đánh giá">
        <Row
          to="/kpi"
          icon={IconChart}
          title={isLeader || can('xem_thong_ke') ? 'Đánh giá, xếp loại' : 'Đánh giá của tôi'}
          note="Điểm từng quý, tự chấm, xếp loại năm"
        />
        <Row to="/danh-muc" icon={IconCatalog} title="Danh mục" note="Danh mục công việc, sản phẩm và điểm quy đổi" />
      </Group>

      <Group title="Tài khoản">
        <Row to="/ca-nhan/mat-khau" icon={IconKey} title="Đổi mật khẩu" />
        {zalo.data && (
          <Row to="/ca-nhan/zalo" icon={IconBell} title="Nhận tin Zalo" note={!zalo.data.enabled ? 'Chưa bật trên máy chủ này' : zalo.data.linked ? 'Đã kết nối' : 'Chưa kết nối'} />
        )}
        {dnis.data?.allowed && (
          <Row to="/ca-nhan/dnis" icon={IconDownload} title="Tiện ích DNIS" note={dnis.data.active ? 'Đã có mã kết nối' : 'Chưa có mã kết nối'} />
        )}
      </Group>
    </div>
  );
}
