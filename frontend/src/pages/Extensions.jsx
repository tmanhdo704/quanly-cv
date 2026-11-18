import { useState } from 'react';
import { api, qs } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { Empty, ErrorBox, Loading, useApi } from '../components/ui.jsx';
import { ExtensionItem } from './TaskDetail.jsx';

export default function Extensions() {
  const { can } = useAuth();
  const isLeader = can('phe_duyet');
  const [status, setStatus] = useState(isLeader ? 'cho_duyet' : '');
  const list = useApi(() => api.get(`/extensions${qs({ status })}`), [status]);

  return (
    <div>
      <div className="page-head">
        <h1>{isLeader ? 'Đề nghị gia hạn' : 'Đề nghị gia hạn của tôi'}</h1>
      </div>
      <div className="tabs">
        {[
          ['cho_duyet', 'Chờ xem xét'],
          ['dong_y', 'Đã đồng ý'],
          ['tu_choi', 'Không đồng ý'],
          ['', 'Tất cả'],
        ].map(([v, l]) => (
          <button key={v} className={status === v ? 'tab active' : 'tab'} onClick={() => setStatus(v)}>
            {l}
          </button>
        ))}
      </div>
      <ErrorBox error={list.error} />
      {list.loading && !list.data ? (
        <Loading />
      ) : list.data?.items.length ? (
        <div className="card">
          {list.data.items.map((e) => (
            <ExtensionItem key={e.id} e={e} showTask canDecide={isLeader} onChange={list.reload} />
          ))}
        </div>
      ) : (
        <Empty>Không có đề nghị nào.</Empty>
      )}
    </div>
  );
}
