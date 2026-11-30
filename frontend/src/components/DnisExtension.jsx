import { useState } from 'react';
import { api } from '../api/client.js';
import { formatDateTime } from '../labels.js';
import { ErrorBox, useAction, useApi } from './ui.jsx';

/**
 * Trang cá nhân → Tiện ích DNIS: tạo mã kết nối, tải và cài tiện ích Chrome.
 * Tiện ích chạy trên máy lãnh đạo/văn thư khi đang mở DNIS: tự đưa văn bản đến và việc lãnh đạo chuyển sang phần mềm.
 */
export default function DnisExtension() {
  const status = useApi(() => api.get('/dnis-token'), []);
  const [token, setToken] = useState('');
  const [copied, setCopied] = useState(false);
  const { busy, error, run } = useAction();
  const s = status.data;
  if (!s?.allowed) return null;

  const create = () =>
    run(async () => {
      if (s.active && !window.confirm('Tạo mã mới thì mã cũ hết hiệu lực (máy đang dùng mã cũ phải dán lại mã mới). Tiếp tục?')) return;
      const r = await api.post('/dnis-token');
      setToken(r.token);
      setCopied(false);
      status.reload();
    });
  const revoke = () =>
    run(async () => {
      if (!window.confirm('Thu hồi mã kết nối? Tiện ích trên các máy sẽ ngừng đồng bộ.')) return;
      await api.del('/dnis-token');
      setToken('');
      status.reload();
    });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(token);
      setCopied(true);
    } catch {
      window.prompt('Sao chép mã này:', token);
    }
  };

  return (
    <section className="card narrow">
      <h2>Tiện ích DNIS (tự đồng bộ)</h2>
      <p>
        Cài một lần trên máy tính có dùng DNIS. Khi DNIS đang mở và đã đăng nhập, tiện ích tự đưa <strong>văn bản đến</strong> (kèm file) sang phần mềm. Khi lãnh đạo
        mở <strong>Chuyển xử lý</strong>, tiện ích hiện <strong>bảng gợi ý chia việc</strong>: sửa, bấm Điền, rồi tự bấm Chuyển trên DNIS; chuyển xong phần mềm giao việc
        theo bảng đó. Tiện ích không bao giờ tự bấm Chuyển.
      </p>
      <p className="muted small">
        {s.active
          ? `Đã có mã kết nối (tạo ${formatDateTime(s.createdAt)}${s.lastUsedAt ? `, tiện ích gửi dữ liệu lần gần nhất ${formatDateTime(s.lastUsedAt)}` : ', tiện ích chưa gửi dữ liệu lần nào'}). ${s.dnisUser ? `Chỉ nhận dữ liệu từ tài khoản DNIS "${s.dnisUser}".` : 'Chưa gắn với tài khoản DNIS nào.'}`
          : 'Chưa có mã kết nối.'}{' '}
        Việc chỉ được tự giao cho các lần chuyển từ ngày tạo mã trở đi.
      </p>
      <ErrorBox error={error} />

      {token && (
        <div className="alert alert-warn">
          Mã kết nối (chỉ hiện một lần, đừng gửi cho người khác):
          <div className="token-box">{token}</div>
          <button type="button" className="btn btn-small" onClick={copy}>
            {copied ? 'Đã sao chép' : 'Sao chép mã'}
          </button>
        </div>
      )}

      <div className="row">
        <button className="btn btn-primary" onClick={create} disabled={busy}>
          {s.active ? 'Tạo mã mới' : 'Tạo mã kết nối'}
        </button>
        <a className="btn" href="/tien-ich-dnis.zip" download>
          Tải tiện ích
        </a>
        {s.active && (
          <button className="btn" onClick={revoke} disabled={busy}>
            Thu hồi mã
          </button>
        )}
      </div>

      <details className="subsection">
        <summary>
          <strong>Cách cài (khoảng 2 phút)</strong>
        </summary>
        <ol>
          <li>
            Bấm <strong>Tải tiện ích</strong>, mở thư mục Tải về, bấm đúp file <strong>tien-ich-dnis.zip</strong> để giải nén. Được thư mục{' '}
            <strong>tien-ich-dnis</strong>. Chuyển thư mục này vào chỗ cố định, ví dụ thư mục Tài liệu (không xoá sau này).
          </li>
          <li>
            Trong Chrome, gõ vào ô địa chỉ <code>chrome://extensions</code> rồi Enter.
          </li>
          <li>
            Bật <strong>Chế độ dành cho nhà phát triển</strong> (công tắc góc trên bên phải).
          </li>
          <li>
            Bấm <strong>Tải tiện ích đã giải nén</strong>, chọn thư mục <strong>tien-ich-dnis</strong>.
          </li>
          <li>
            Bấm biểu tượng mảnh ghép trên thanh công cụ Chrome, ghim <strong>Quản lý công việc – DNIS</strong>.
          </li>
          <li>
            Mở DNIS, đăng nhập <strong>đúng tài khoản của mình</strong>, tải lại trang (⌘R hoặc F5).
          </li>
          <li>
            Bấm <strong>Tạo mã kết nối</strong> ở trên, sao chép mã. Bấm biểu tượng tiện ích → <strong>Kết nối tài khoản DNIS</strong> → dán mã →{' '}
            <strong>Kết nối</strong>. Tiện ích hiện tên trên DNIS và tên trong phần mềm: đúng là một người thì bấm <strong>Đúng, kết nối</strong>.
          </li>
          <li>
            Từ nay tiện ích chỉ chạy khi DNIS đăng nhập đúng tài khoản đã kết nối. Máy dùng chung hoặc đăng nhập nhờ máy khác thì không gửi gì.
          </li>
        </ol>
      </details>
    </section>
  );
}
