import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from './api/client.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  // undefined: đang kiểm tra; null: chưa đăng nhập.
  const [user, setUser] = useState(undefined);
  const [waking, setWaking] = useState(false);
  const [expired, setExpired] = useState(false); // đang dùng thì phiên hết hiệu lực: trang đăng nhập giải thích lý do

  const refresh = useCallback(async () => {
    try {
      const data = await api.get('/auth/me', { onWaking: () => setWaking(true) });
      setUser(data.user);
    } catch (err) {
      // Chỉ về trang đăng nhập khi đúng là chưa đăng nhập; lỗi máy chủ thì chờ rồi hỏi lại.
      if (err.status === 401 || err.status === 403) setUser(null);
      else setTimeout(refresh, 3000);
    } finally {
      setWaking(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    const expired = () => {
      setExpired(true);
      setUser(null);
    };
    const mustChange = () => setUser((u) => (u ? { ...u, mustChangePassword: true } : u));
    window.addEventListener('auth:expired', expired);
    window.addEventListener('auth:must-change-password', mustChange);
    return () => {
      window.removeEventListener('auth:expired', expired);
      window.removeEventListener('auth:must-change-password', mustChange);
    };
  }, []);

  const value = useMemo(
    () => ({
      user,
      waking,
      expired,
      setUser,
      refresh,
      async login(username, password) {
        const data = await api.post('/auth/login', { username, password });
        setExpired(false);
        setUser(data.user);
        return data.user;
      },
      async logout() {
        await api.post('/auth/logout').catch(() => {});
        try {
          for (const k of Object.keys(sessionStorage)) if (k.startsWith('qlcv.')) sessionStorage.removeItem(k); // báo cáo đang gõ dở không để lại cho người dùng máy sau
        } catch {
          /* trình duyệt chặn lưu */
        }
        // Tải lại cả trang: bỏ hết dữ liệu trong bộ nhớ, người đăng nhập sau bắt đầu từ trang chủ.
        window.location.assign('/login');
      },
      // Quyền chức năng do admin bật/tắt theo nhóm (máy chủ gửi kèm thông tin đăng nhập).
      can: (key) => Boolean(user?.perms?.[key]),
      isAdmin: user?.role === 'admin',
      // Giao diện "lãnh đạo" (theo dõi, phê duyệt) khi nhóm có quyền tương ứng.
      isLeader: Boolean(user?.perms?.phe_duyet || user?.perms?.xem_toan_phong),
    }),
    [user, waking, expired, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
