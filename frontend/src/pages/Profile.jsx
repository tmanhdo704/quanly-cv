import { useAuth } from '../auth.jsx';
import { ROLE_LABELS, STAFF_TYPE_LABELS } from '../labels.js';
import ChangePassword from './ChangePassword.jsx';
import DnisExtension from '../components/DnisExtension.jsx';
import ZaloConnect from '../components/ZaloConnect.jsx';

/** Trang cá nhân: thông tin tài khoản (chỉ xem) và đổi mật khẩu. Mở bằng cách bấm vào tên ở góc dưới menu trái. */
export default function Profile() {
  const { user } = useAuth();
  const rows = [
    ['Họ và tên', user.name],
    ['Tên đăng nhập', user.username],
    ['Chức vụ', user.position],
    ['Nhóm quyền', ROLE_LABELS[user.role]],
    ['Đơn vị', user.unit?.name],
    ['Loại cán bộ', user.role === 'admin' ? null : STAFF_TYPE_LABELS[user.staffType]],
    ['Email', user.email],
  ].filter(([, v]) => v);
  return (
    <div>
      <section className="card narrow">
        <h1>Trang cá nhân</h1>
        <dl className="meta">
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <p className="muted small">Cần sửa họ tên, chức vụ hoặc đơn vị, đồng chí báo cho quản trị hệ thống.</p>
      </section>
      <ZaloConnect />
      <DnisExtension />
      <ChangePassword />
    </div>
  );
}
