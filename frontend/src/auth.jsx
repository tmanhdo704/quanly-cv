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
      isTP: user?.role === 'truong_phong',
      isPP: user?.role === 'pho_phong',
      isLeader: user?.role === 'truong_phong' || user?.role === 'pho_phong',
    }),
    [user, waking, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
