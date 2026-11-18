import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from './api/client.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  // undefined: đang kiểm tra; null: chưa đăng nhập.
  const [user, setUser] = useState(undefined);
  const [waking, setWaking] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const data = await api.get('/auth/me', { onWaking: () => setWaking(true) });
      setUser(data.user);
    } catch {
      setUser(null);
    } finally {
      setWaking(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    const expired = () => setUser(null);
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
      setUser,
      refresh,
      async login(username, password) {
        const data = await api.post('/auth/login', { username, password });
        setUser(data.user);
        return data.user;
      },
      async logout() {
        await api.post('/auth/logout').catch(() => {});
        setUser(null);
      },
      // Quyền chức năng do admin bật/tắt theo nhóm (máy chủ gửi kèm thông tin đăng nhập).
      can: (key) => Boolean(user?.perms?.[key]),
      isAdmin: user?.role === 'admin',
      // Giao diện "lãnh đạo" (theo dõi, phê duyệt) khi nhóm có quyền tương ứng.
      isLeader: Boolean(user?.perms?.phe_duyet || user?.perms?.xem_toan_phong),
    }),
    [user, waking, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
