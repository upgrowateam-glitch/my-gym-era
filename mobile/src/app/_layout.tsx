import { useEffect } from 'react';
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
