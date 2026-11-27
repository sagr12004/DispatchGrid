import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { authApi, setAccessToken, type AuthUser } from '../api/client.ts';

type AuthState = {
  user: AuthUser | null;
  permissions: string[];
  /** True until the first restore attempt finishes, so routes do not flash the login page. */
  loading: boolean;
  signIn: (email: string, password: string) => Promise<AuthUser>;
  signOut: () => Promise<void>;
  /** Keeps the top bar in sync after the profile form saves. */
  applyUser: (user: AuthUser) => void;
  /** Mirrors the server matrix. Used only to hide controls; the server checks again. */
  can: (permission: string) => boolean;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  // Reloading the page throws away the in-memory access token, but the refresh cookie
  // survives, so the session can be picked up again without a second login.
  useEffect(() => {
    let cancelled = false;
    authApi
      .restore()
      .then((session) => {
        if (cancelled || !session) return;
        setUser(session.user);
        setPermissions(session.permissions);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const session = await authApi.login({ email, password });
    setAccessToken(session.accessToken);
    setUser(session.user);
    setPermissions(session.permissions);
    return session.user;
  }, []);

  const signOut = useCallback(async () => {
    await authApi.logout().catch(() => undefined);
    setAccessToken(null);
    setUser(null);
    setPermissions([]);
  }, []);

  const applyUser = useCallback((next: AuthUser) => {
    setUser(next);
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      user,
      permissions,
      loading,
      signIn,
      signOut,
      applyUser,
      can: (permission) => permissions.includes(permission),
    }),
    [user, permissions, loading, signIn, signOut, applyUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
