// Login state for the whole app: who is signed in, and login / sign-up /
// logout actions. Uses the server's /api/auth endpoints; the login token is
// kept in secure storage so the user stays signed in between visits.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';
import { api, ApiError, setAuthToken, setSessionInvalidHandler, type SessionInvalidReason } from './api';
import { connectChatSocket, disconnectChatSocket, ensureChatSocketConnected } from './socket';
import { unregisterDevicePushToken } from './pushNotifications';
import { getItem, removeItem, setItem } from './storage';
import { invalidateApiCache } from './useApi';
import type { RegisterResult, Role, Session, User } from './types';

const TOKEN_KEY = 'mge_token';
const MASQUERADE_KEY = 'mge_masquerade';
const SESSION_CHECK_MS = 5000;
export type MasqueradeRole = 'trainer' | null;

interface AuthState {
  /** true while the saved login is being checked at start-up */
  loading: boolean;
  user: User | null;
  /** When an Admin / Super Admin switches into Trainer mode ("masquerade"). */
  masqueradeRole: MasqueradeRole;
  /** The role the UI currently acts as (user.role unless masquerading as trainer). */
  effectiveRole: Role | null;
  /** message to show on the login page (e.g. session ended, server unreachable) */
  notice: string | null;
  login(email: string, password: string): Promise<void>;
  /** Creates a User account (or submits a pending approval request). Does NOT sign in. */
  register(name: string, email: string, password: string): Promise<RegisterResult>;
  /** Accepts an invitation link and signs in with the new account. */
  acceptInvitation(token: string, body: { name: string; email?: string; password: string }): Promise<void>;
  logout(): Promise<void>;
  /** Re-reads the signed-in user (e.g. after finishing onboarding). */
  refresh(): Promise<void>;
  setUser(user: User): void;
  setMasqueradeRole(role: MasqueradeRole): Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [user, setUserState] = useState<User | null>(null);
  const [masqueradeRole, setMasqState] = useState<MasqueradeRole>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const sessionEpochRef = useRef(0);
  const checkingRef = useRef(false);
  const lastUserJsonRef = useRef<string | null>(null);

  const applyUser = useCallback((next: User | null) => {
    const serialized = next ? JSON.stringify(next) : null;
    if (serialized === lastUserJsonRef.current) return;
    lastUserJsonRef.current = serialized;
    setUserState(next);
  }, []);

  const clearSession = useCallback(async () => {
    sessionEpochRef.current += 1;
    disconnectChatSocket();
    invalidateApiCache();
    setAuthToken(null);
    applyUser(null);
    setMasqState(null);
    await Promise.all([removeItem(TOKEN_KEY), removeItem(MASQUERADE_KEY)]);
  }, [applyUser]);

  // Restore the saved login when the app starts.
  useEffect(() => {
    setSessionInvalidHandler((reason?: SessionInvalidReason) => {
      setNotice(
        reason?.code === 'account_archived'
          ? (reason.message || 'Your account has been deactivated. Please contact support.')
          : 'Your session has ended. Please log in again.',
      );
      void clearSession();
    });
    (async () => {
      try {
        const [saved, savedMasq] = await Promise.all([getItem(TOKEN_KEY), getItem(MASQUERADE_KEY)]);
        if (saved) {
          const epoch = sessionEpochRef.current;
          setAuthToken(saved);
          const res = await api.get<{ user: User }>('/api/auth/me');
          if (sessionEpochRef.current !== epoch) return;
          connectChatSocket(saved);
          applyUser(res.user);
          if (savedMasq === 'trainer' && canSwitchToTrainer(res.user)) {
            setMasqState('trainer');
          } else if (savedMasq) {
            await removeItem(MASQUERADE_KEY);
          }
        }
      } catch (e) {
      if (e instanceof ApiError && e.status === 0) {
          // Offline at startup: keep token and let Socket.IO retry in the background when network returns.
          const savedToken = await getItem(TOKEN_KEY);
          if (savedToken) connectChatSocket(savedToken);
          setNotice(e.message); // server unreachable: keep the token for next time
        } else {
          await clearSession();
        }
      } finally {
        setLoading(false);
      }
    })();
    return () => setSessionInvalidHandler(null);
  }, [applyUser, clearSession]);

  const startSession = useCallback(async (session: Session) => {
    sessionEpochRef.current += 1;
    invalidateApiCache();
    setAuthToken(session.token);
    connectChatSocket(session.token);
    await Promise.all([setItem(TOKEN_KEY, session.token), removeItem(MASQUERADE_KEY)]);
    setMasqState(null);
    setNotice(null);
    applyUser(session.user);
  }, [applyUser]);

  const refresh = useCallback(async () => {
    if (checkingRef.current) return;
    checkingRef.current = true;
    const epoch = sessionEpochRef.current;
    try {
      const res = await api.get<{ user: User }>('/api/auth/me');
      if (sessionEpochRef.current !== epoch) return;
      applyUser(res.user);
      if (!canSwitchToTrainer(res.user)) {
        await removeItem(MASQUERADE_KEY);
        setMasqState(null);
      }
    } finally {
      checkingRef.current = false;
    }
  }, [applyUser]);

  // Keep the signed-in session verified in real time so deactivated users / trainers
  // (and revoked permissions) take effect automatically without waiting for a manual action.
  const signedIn = !loading && !!user;
  useEffect(() => {
    if (!signedIn) return;
    const verify = () => {
      if (AppState.currentState !== 'active') return;
      if (Platform.OS === 'web' && typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void refresh().catch(() => {
        // Ignore transient offline errors; 401/403 is handled by onSessionInvalid.
      });
    };
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') {
        ensureChatSocketConnected();
        verify();
      }
    });
    const timer = setInterval(verify, SESSION_CHECK_MS);
    let removeWebListeners: (() => void) | undefined;
    if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof document !== 'undefined') {
      const onVisible = () => {
        if (document.visibilityState === 'visible') {
          ensureChatSocketConnected();
          verify();
        }
      };
      const onFocusOrOnline = () => {
        ensureChatSocketConnected();
        verify();
      };
      window.addEventListener('focus', onFocusOrOnline);
      window.addEventListener('online', onFocusOrOnline);
      document.addEventListener('visibilitychange', onVisible);
      removeWebListeners = () => {
        window.removeEventListener('focus', onFocusOrOnline);
        window.removeEventListener('online', onFocusOrOnline);
        document.removeEventListener('visibilitychange', onVisible);
      };
    }
    return () => {
      sub.remove();
      clearInterval(timer);
      removeWebListeners?.();
    };
  }, [signedIn, refresh]);

  const setMasqueradeRole = useCallback(async (role: MasqueradeRole) => {
    if (role === 'trainer') {
      await setItem(MASQUERADE_KEY, 'trainer');
      setMasqState('trainer');
    } else {
      await removeItem(MASQUERADE_KEY);
      setMasqState(null);
    }
  }, []);

  const activeMasquerade: MasqueradeRole = masqueradeRole === 'trainer' && canSwitchToTrainer(user) ? 'trainer' : null;
  const effectiveRole: Role | null = user ? (activeMasquerade ?? user.role) : null;

  const value = useMemo<AuthState>(() => ({
    loading,
    user,
    masqueradeRole: activeMasquerade,
    effectiveRole,
    notice,
    async login(email, password) {
      await startSession(await api.post<Session>('/api/auth/login', { email, password }));
    },
    async register(name, email, password) {
      return await api.post<RegisterResult & Partial<Session>>('/api/auth/register', { displayName: name, email, password }); // no automatic sign-in
    },
    async acceptInvitation(token, body) {
      await startSession(await api.post<Session>(`/api/invitations/token/${encodeURIComponent(token)}/accept`, body));
    },
    async logout() {
      setNotice(null);
      await unregisterDevicePushToken();
      await clearSession();
    },
    refresh,
    setUser: applyUser,
    setMasqueradeRole,
  }), [loading, user, activeMasquerade, effectiveRole, notice, startSession, clearSession, refresh, applyUser, setMasqueradeRole]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

/** Where a signed-in person starts. A User who has not finished the fitness profile goes to that form first. */
export function homeRouteFor(user: User, masqueradeRole: MasqueradeRole = null): '/super-admin' | '/admin' | '/trainer' | '/home' | '/profile-setup' {
  if (masqueradeRole === 'trainer' && canSwitchToTrainer(user)) return '/trainer';
  switch (user.role) {
    case 'super_admin': return '/super-admin';
    case 'admin': return '/admin';
    case 'trainer': return '/trainer';
    default: return user.profileCompleted ? '/home' : '/profile-setup';
  }
}

/** Super admins have every access switch; admins only those turned on. */
export function can(user: User | null, permission: import('./types').Permission): boolean {
  if (!user) return false;
  if (user.role === 'super_admin') return true;
  return user.role === 'admin' && user.permissions.includes(permission);
}

/** true if an Admin / Super Admin can switch into Trainer mode ("masquerade"). */
export function canSwitchToTrainer(user: User | null): boolean {
  if (!user) return false;
  return user.role === 'super_admin' || (user.role === 'admin' && can(user, 'act_as_trainer'));
}
