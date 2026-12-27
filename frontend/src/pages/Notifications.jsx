import { useNavigate } from 'react-router-dom';
import { api } from '../api/client.js';
import ZaloConnect from '../components/ZaloConnect.jsx';
import { Empty, ErrorBox, Loading, useApi } from '../components/ui.jsx';
import { formatDateTime } from '../labels.js';
import { useOnDataChange } from '../live.js';

export default function Notifications() {
  const navigate = useNavigate();
  const list = useApi('/notifications');
  useOnDataChange(list.reload);
  const changed = () => window.dispatchEvent(new Event('notifications:changed'));

  const open = async (n) => {
    if (!n.read) await api.post(`/notifications/${n.id}/read`).catch(() => {});
    changed();
    if (n.task) navigate(`/viec/${n.task.id}`);
    else list.reload();
  };

  const readAll = async () => {
    await api.post('/notifications/read-all');
    changed();
    list.reload();
  };

  return (
    <div>
      <div className="page-head">
        <h1>Thông báo</h1>
        {list.data?.unreadCount > 0 && (
          <button className="btn" onClick={readAll}>
            Đánh dấu đã đọc hết
          </button>
        )}
      </div>
      <ZaloConnect />
      <ErrorBox error={list.error} />
      {list.loading && !list.data ? (
        <Loading />
      ) : list.data?.items.length ? (
        <ul className="card notif-list">
          {list.data.items.map((n) => (
            <li key={n.id}>
              <button className={`notif ${n.read ? '' : 'unread'} type-${n.type}`} onClick={() => open(n)}>
                <span>{n.message}</span>
                <span className="muted small">{formatDateTime(n.createdAt)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>Chưa có thông báo.</Empty>
      )}
    </div>
  );
}
