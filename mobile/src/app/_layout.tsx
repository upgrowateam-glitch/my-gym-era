import { useEffect } from 'react';
import { Platform } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from '@/lib/auth';
import { attachPushListeners, registerDeviceForPushNotifications } from '@/lib/pushNotifications';
import '@/lib/walkTracker';
import { UpdateBanner } from '@/components/UpdateBanner';
import { CallManager } from '@/components/calls/CallManager';
import { ConfirmHost } from '@/lib/confirm';
import { useFitZoneFonts } from '@/lib/fonts';
import { fitzone } from '@/theme/colors';

function PushNotificationManager() {
  const { user, loading } = useAuth();
  const uid = !loading ? user?.uid : undefined;

  useEffect(() => {
    if (!uid) return;
    void registerDeviceForPushNotifications();
    return attachPushListeners(uid);
  }, [uid]);

  return null;
}

export default function RootLayout() {
  useFitZoneFonts(); // starts loading the Outfit font straight away

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    let meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'viewport';
      document.head.appendChild(meta);
    }
    meta.content = 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover';

    if (!document.getElementById('shamfit-responsive-runtime')) {
      const style = document.createElement('style');
      style.id = 'shamfit-responsive-runtime';
      style.textContent =
        'html,body,#root{width:100%;max-width:100%;height:100dvh;overflow:hidden;touch-action:manipulation;-webkit-text-size-adjust:100%;overscroll-behavior:none;}' +
        '*,*::before,*::after{box-sizing:border-box;touch-action:manipulation;}' +
        '@media (pointer: coarse){input,textarea,select{font-size:16px !important;}}';
      document.head.appendChild(style);
    }

    // On mobile browsers (especially iOS Safari/Chrome), tapping non-input elements
    // does not dismiss the keyboard by default. Blur active inputs when tapping empty
    // areas or dragging to scroll so users never get stuck with an open keyboard.
    let startX = 0;
    let startY = 0;
    let startedInsideActiveInput = false;
    const INTERACTIVE_SELECTOR =
      'input, textarea, select, button, a, label, [role="button"], [role="switch"], [role="checkbox"], [role="tab"], [contenteditable="true"]';

    const blurActiveInput = () => {
      const active = document.activeElement;
      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT')) {
        (active as HTMLElement).blur();
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      startX = e.clientX;
      startY = e.clientY;
      const active = document.activeElement;
      const target = e.target as Element | null;
      startedInsideActiveInput = !!(active && target && (active === target || active.contains(target)));
    };

    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 10) return;
      const target = e.target as Element | null;
      if (target?.closest(INTERACTIVE_SELECTOR)) return;
      blurActiveInput();
    };

    const onTouchMove = (e: TouchEvent) => {
      if (startedInsideActiveInput || e.touches.length !== 1) return;
      const t = e.touches[0];
      if (Math.hypot(t.clientX - startX, t.clientY - startY) > 14) {
        blurActiveInput();
      }
    };

    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('pointerup', onPointerUp, true);
    document.addEventListener('touchmove', onTouchMove, { passive: true, capture: true });
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('pointerup', onPointerUp, true);
      document.removeEventListener('touchmove', onTouchMove, true);
    };
  }, []);

  return (
    <SafeAreaProvider>
      <AuthProvider>
        <PushNotificationManager />
        <CallManager />
        <StatusBar style="light" />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: fitzone.bg }, animation: 'fade' }} />
        <UpdateBanner />
        <ConfirmHost />
      </AuthProvider>
    </SafeAreaProvider>
  );
}
