import { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { formatDateTime } from '../labels.js';
import { ErrorBox, useAction, useApi } from './ui.jsx';

/**
 * Nhận tin Zalo (trang Thông báo mở từ chuông, và Trang cá nhân): lấy mã 6 số, gửi cho bot Zalo của phần mềm.
 * Kết nối xong, mọi thông báo của phần mềm (giao việc, nhắc hạn, duyệt, trả lại, trao đổi...) bot đều nhắn Zalo kèm link mở việc.
 */
export default function ZaloConnect() {
  const status = useApi(() => api.get('/zalo'), []);
  const [notice, setNotice] = useState('');
  const { busy, error, run } = useAction();
  const s = status.data;
  const waiting = Boolean(s?.code && !s.linked);

  // Đang chờ người dùng gửi mã cho bot: tự kiểm tra lại vài giây một lần.
  const { reload } = status;
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setInterval(reload, 4000);
    return () => clearInterval(timer);
  }, [waiting, reload]);

  if (!s) return null;
  if (!s.enabled)
    return (
      <section className="card narrow">
        <h2>Nhận tin Zalo</h2>
        <p className="muted small">Bot Zalo chưa bật trên máy chủ này nên chưa kết nối được.</p>
      </section>
    );

  const getCode = () =>
    run(async () => {
      await api.post('/zalo/link-code');
      setNotice('');
      status.reload();
    });
  const test = () =>
    run(async () => {
      await api.post('/zalo/test');
      setNotice('Đã gửi tin thử, đồng chí mở Zalo xem.');
    });
  const unlink = () =>
    run(async () => {
      if (!window.confirm('Ngắt kết nối Zalo? Đồng chí sẽ không nhận thông báo qua Zalo nữa (vẫn xem được trong phần mềm).')) return;
      await api.del('/zalo');
      setNotice('');
      status.reload();
    });

  const bot = s.botName ? <strong>{s.botName}</strong> : 'bot của phần mềm';

  return (
    <section className="card narrow">
      <h2>Nhận tin Zalo</h2>
      <ErrorBox error={error} />
      {notice && <div className="alert alert-ok">{notice}</div>}

      {s.linked ? (
        <>
          <p className="muted small">
            Đã kết nối{s.displayName ? ` với Zalo "${s.displayName}"` : ''} từ {formatDateTime(s.linkedAt)}.
          </p>
          <div className="row">
            <button className="btn" onClick={test} disabled={busy}>
              Gửi tin thử
            </button>
            <button className="btn" onClick={unlink} disabled={busy}>
              Ngắt kết nối
            </button>
          </div>
        </>
      ) : (
        <>
          <ol>
            <li>
              Trên Zalo, mở {bot}
              {s.botLink && (
                <>
                  {' '}
                  (
                  <a href={s.botLink} target="_blank" rel="noreferrer">
                    bấm vào đây
                  </a>
                  )
                </>
              )}
              .
            </li>
            <li>
              Bấm <strong>Lấy mã kết nối</strong> dưới đây, gửi mã 6 số đó cho bot.
            </li>
            <li>Bot trả lời "Đã kết nối" là xong.</li>
          </ol>
          {waiting && (
            <div className="alert alert-warn">
              Mã kết nối (dùng được đến {formatDateTime(s.codeExpiresAt)}):
              <div className="token-box">{s.code}</div>
              Đang chờ đồng chí gửi mã cho bot…
            </div>
          )}
          <div className="row">
            <button className="btn btn-primary" onClick={getCode} disabled={busy}>
              {waiting ? 'Lấy mã mới' : 'Lấy mã kết nối'}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
