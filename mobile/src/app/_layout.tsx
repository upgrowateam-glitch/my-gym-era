import { useEffect } from 'react';
import { Platform } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from '@/lib/auth';
import { attachPushListeners, registerDeviceForPushNotifications } from '@/lib/pushNotifications';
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
