import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { get, post, tokenStore } from '../api/client.js';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  const refresh = useCallback(async ({ silent = false } = {}) => {
    if (!tokenStore.get()) { setUser(null); return null; }
    try {
      const res = await get('/auth/me');
      setUser(res.user);
      return res.user;
    } catch (err) {
      if (!silent || err.status === 401 || err.status === 403) {
        tokenStore.clear();
        setUser(null);
      }
      return null;
    }
  }, []);

  useEffect(() => { refresh().finally(() => setReady(true)); }, [refresh]);

  useEffect(() => {
    const onExpired = () => setUser(null);
    window.addEventListener('auth:expired', onExpired);
    return () => window.removeEventListener('auth:expired', onExpired);
  }, []);

  const setSession = useCallback((res) => {
    tokenStore.set(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const login = useCallback(async (email, password) => {
    const res = await post('/auth/login', { email, password });
    return setSession(res);
  }, [setSession]);

  const logout = useCallback(async () => {
    try { await post('/auth/logout'); } catch { /* token is discarded either way */ }
    tokenStore.clear();
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, ready, login, logout, refresh, setSession, setUser, isAdmin: user?.role === 'admin' }), [user, ready, login, logout, refresh, setSession]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
