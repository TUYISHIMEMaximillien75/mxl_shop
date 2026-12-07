import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type Role = 'admin' | 'seller';
export interface AuthUser {
  id: number;
  username: string;
  name: string;
  role: Role;
  shopId: number | null;
  shopName?: string | null;
}

interface AuthValue {
  user: AuthUser | null;
  /** True until the first "who am I" check finishes. */
  checking: boolean;
  isAdmin: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checking, setChecking] = useState(true);

  // Who is signed in? (cookie is sent automatically)
  useEffect(() => {
    let cancelled = false;
    fetch('/api/auth')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled) setUser(d?.user ?? null); })
      .catch(() => { if (!cancelled) setUser(null); })
      .finally(() => { if (!cancelled) setChecking(false); });
    return () => { cancelled = true; };
  }, []);

  // If the session expires, any API call returns 401 → send the user back to the login form.
  useEffect(() => {
    const original = window.fetch;
    window.fetch = async (...args) => {
      const res = await original(...args);
      const url = typeof args[0] === 'string' ? args[0] : args[0] instanceof Request ? args[0].url : String(args[0]);
      if (res.status === 401 && url.includes('/api/') && !url.includes('/api/auth')) setUser(null);
      return res;
    };
    return () => { window.fetch = original; };
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const res = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error ?? 'Sign in failed');
    setUser(json.user);
  }, []);

  const logout = useCallback(async () => {
    await fetch('/api/auth', { method: 'DELETE' }).catch(() => undefined);
    setUser(null);
  }, []);

  const value = useMemo<AuthValue>(
    () => ({ user, checking, isAdmin: user?.role === 'admin', login, logout }),
    [user, checking, login, logout],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
