// Listens for incoming in-app calls anywhere in the app and opens the
// full-screen "Akshaya is calling…" screen. Also brings you back to a call
// that is still ringing / going on when the app is reopened.

import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { router, usePathname, type Href } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { callsApi } from '@/lib/calls';
import { subscribeChatEvent } from '@/lib/socket';

export function CallManager() {
  const { user, loading } = useAuth();
  const pathname = usePathname();
  const pathRef = useRef(pathname);
  useEffect(() => { pathRef.current = pathname; }, [pathname]);
  const uid = !loading ? user?.uid : undefined;

  useEffect(() => {
    if (!uid) return;
    const show = (callId: string) => {
      if (pathRef.current === `/call/${callId}`) return;
      router.push(`/call/${callId}` as Href);
    };
    const check = () => {
      void callsApi.current().then((c) => {
        if (!c) return;
        // Ringing for me, or a call I'm in that is still going on.
        if ((c.status === 'ringing' && c.me === 'callee') || c.status === 'active') show(c.id);
      }).catch(() => {});
    };

    const offIncoming = subscribeChatEvent('call:incoming', ({ call }) => {
      if (call.me === 'callee' && call.status === 'ringing') show(call.id);
    });
    // After the live connection comes back, check nothing was missed.
    const offConnect = subscribeChatEvent('connect', check);
    const appState = AppState.addEventListener('change', (s) => { if (s === 'active') check(); });
    check();
    return () => { offIncoming(); offConnect(); appState.remove(); };
  }, [uid]);

  return null;
}
