import { useEffect, useRef, useState } from 'react';
import { api } from './api/client.js';

/**
 * Tự cập nhật gần thời gian thực.
 * Layout gọi useLiveSync() một lần: hỏi /api/sync mỗi 20 giây (và ngay khi người dùng quay lại tab).
 * Khi mốc dữ liệu thay đổi, phát sự kiện "data:changed"; các trang đăng ký bằng useOnDataChange(reload).
 */
const POLL_MS = 20_000;

export function useLiveSync() {
  const [state, setState] = useState({ unreadCount: 0, checkedAt: null, counts: null });
  const last = useRef(null);

  useEffect(() => {
    let alive = true;
    let timer;
    const check = async () => {
      try {
        const d = await api.get('/sync');
        if (!alive) return;
        if (last.current !== null && d.version !== last.current) {
          window.dispatchEvent(new CustomEvent('data:changed', { detail: d }));
        }
        last.current = d.version;
        setState({ unreadCount: d.unreadCount, counts: d.counts ?? null, checkedAt: new Date() });
      } catch {
        /* mất mạng hoặc máy chủ đang khởi động: thử lại lần sau */
      }
    };
    const schedule = () => {
      clearInterval(timer);
      timer = setInterval(() => document.visibilityState === 'visible' && check(), POLL_MS);
    };
    const onVisible = () => document.visibilityState === 'visible' && check();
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
  }, []);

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
