import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

const seen = new Map(); // location.key → vị trí cuộn

/** Mở mục mới thì về đầu trang; bấm Lùi / Quay lại thì về đúng chỗ đang xem, kể cả khi danh sách phải tải lại. */
export default function ScrollManager() {
  const { key } = useLocation();
  const type = useNavigationType();
  const now = useRef(key);
  const first = useRef(true);
  useEffect(() => {
    const onScroll = () => seen.set(now.current, window.scrollY);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useLayoutEffect(() => {
    now.current = key;
    if (first.current) {
      first.current = false;
      return undefined;
    }
    if (type === 'PUSH') window.scrollTo(0, 0);
    const y = type === 'POP' ? seen.get(key) : 0;
    if (!y) return undefined;
    // Danh sách chưa tải xong thì trang còn ngắn: chờ đủ dài rồi mới cuộn; người dùng tự cuộn thì thôi.
    const stop = () => {
      watch.disconnect();
      clearTimeout(timer);
      ['wheel', 'touchstart', 'keydown', 'mousedown'].forEach((e) => window.removeEventListener(e, stop));
    };
    const apply = () => {
      if (document.documentElement.scrollHeight - window.innerHeight < y) return;
      window.scrollTo(0, y);
      stop();
    };
    const watch = new ResizeObserver(apply);
    const timer = setTimeout(stop, 10_000);
    ['wheel', 'touchstart', 'keydown', 'mousedown'].forEach((e) => window.addEventListener(e, stop, { passive: true }));
    watch.observe(document.getElementById('noi-dung'));
    return stop;
  }, [key, type]);
  return null;
}
