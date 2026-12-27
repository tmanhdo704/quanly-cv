import { useEffect, useRef, useState } from 'react';
import { api } from './api/client.js';

/**
 * Tự cập nhật gần thời gian thực.
 * Layout gọi useLiveSync() một lần: hỏi /api/sync mỗi 20 giây (và ngay khi người dùng quay lại tab).
 * Khi mốc dữ liệu thay đổi, phát sự kiện "data:changed"; các trang đăng ký bằng useOnDataChange(reload).
 */
const POLL_MS = 20_000;

let unread = null; // null: chưa hỏi lần nào
/** Còn thông báo chưa đọc không (theo lần hỏi /sync gần nhất). */
export const hasUnread = () => unread !== 0;

export function useLiveSync(userId) {
  const [state, setState] = useState({ unreadCount: 0, counts: null });
  const last = useRef(null);

  useEffect(() => {
    let alive = true;
    let timer;
    let busy = false;
    let again = false;
    // Máy chủ chậm hay đang lỗi thì chỉ một lượt hỏi được chạy, không dồn hàng loạt. Vừa ghi xong (có sự kiện) thì hỏi lại ngay sau lượt đó.
    const check = async (event) => {
      if (busy) {
        if (event) again = true;
        return;
      }
      busy = true;
      try {
        // Gửi mốc đang có: dữ liệu chưa đổi thì máy chủ khỏi đếm lại (trả về không kèm counts).
        const d = await api.get(`/sync${last.current === null ? '' : `?v=${last.current}`}`);
        if (!alive) return;
        // Một thẻ khác của trình duyệt đã đăng nhập tài khoản khác: tải lại để tên, quyền và dữ liệu cùng là của một người.
        if (d.user && d.user !== userId) return window.location.assign('/');
        unread = d.unreadCount;
        if (last.current !== null && d.version !== last.current) {
          window.dispatchEvent(new CustomEvent('data:changed', { detail: d }));
        }
        last.current = d.version;
        setState((s) => ({ unreadCount: d.unreadCount, counts: d.counts ?? s.counts }));
      } catch {
        /* mất mạng hoặc máy chủ đang khởi động: thử lại lần sau */
      } finally {
        busy = false;
        if (again && alive) {
          again = false;
          check();
        }
      }
    };
    const schedule = () => {
      clearInterval(timer);
      timer = setInterval(() => document.visibilityState === 'visible' && check(), POLL_MS);
    };
    // Quay lại tab thì trình duyệt báo cả "visibilitychange" lẫn "focus": chỉ hỏi một lần.
    let seenAt = 0;
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || Date.now() - seenAt < 2000) return;
      seenAt = Date.now();
      check();
    };
    check();
    schedule();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    // Sau một thao tác của chính người dùng (đọc thông báo, tiếp nhận việc...) thì kiểm tra lại ngay.
    window.addEventListener('notifications:changed', check);
    window.addEventListener('counts:refresh', check);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('notifications:changed', check);
      window.removeEventListener('counts:refresh', check);
    };
  }, [userId]);

  return state;
}

/** Gọi `callback` mỗi khi dữ liệu trên máy chủ thay đổi (do người khác hoặc tab khác). */
export function useOnDataChange(callback) {
  const ref = useRef(callback);
  ref.current = callback;
  useEffect(() => {
    const handler = () => ref.current?.();
    window.addEventListener('data:changed', handler);
    return () => window.removeEventListener('data:changed', handler);
  }, []);
}
