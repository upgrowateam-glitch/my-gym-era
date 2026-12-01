// Device / OS notifications outside the app (with sound & tap deep-linking)
// for Android, iOS, and Web browsers.

import { Platform } from 'react-native';
import Constants from 'expo-constants';
import {
  addNotificationResponseReceivedListener,
  AndroidImportance,
  AndroidNotificationVisibility,
  getExpoPushTokenAsync,
  getLastNotificationResponseAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  setBadgeCountAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
} from 'expo-notifications';
import { router, type Href } from 'expo-router';
import { notificationsApi } from './notifications';
import { subscribeChatEvent } from './socket';

let registeredToken: string | null = null;
let handlerConfigured = false;

export function configureForegroundNotifications() {
  if (Platform.OS === 'web' || handlerConfigured) return;
  handlerConfigured = true;
  setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
    }),
  });
}

async function setupAndroidChannels() {
  if (Platform.OS !== 'android') return;
  await setNotificationChannelAsync('messages', {
    name: 'Messages',
    importance: AndroidImportance.MAX,
    sound: 'default',
    vibrationPattern: [0, 250, 250, 250],
    enableVibrate: true,
    lightColor: '#C9A66B',
    lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
  });
  await setNotificationChannelAsync('alerts', {
    name: 'Workouts, Diets & Reminders',
    importance: AndroidImportance.HIGH,
    sound: 'default',
    vibrationPattern: [0, 250, 250, 250],
    enableVibrate: true,
    lightColor: '#C9A66B',
    lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
  });
}

export async function registerDeviceForPushNotifications(): Promise<void> {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      void Notification.requestPermission().catch(() => {});
    }
    return;
  }

  try {
    configureForegroundNotifications();
    await setupAndroidChannels();

    const { status: existing } = await getPermissionsAsync();
    let finalStatus = existing;
    if (existing !== 'granted') {
      const req = await requestPermissionsAsync();
      finalStatus = req.status;
    }
    if (finalStatus !== 'granted') return;

    const projectId = Constants.expoConfig?.extra?.eas?.projectId
      ?? (Constants as { easConfig?: { projectId?: string } }).easConfig?.projectId;
    if (!projectId) return;

    const tokenRes = await getExpoPushTokenAsync({ projectId });
    if (tokenRes?.data) {
      registeredToken = tokenRes.data;
      await notificationsApi.registerPushToken(tokenRes.data, Platform.OS);
    }
  } catch {
    // Simulator, missing FCM credentials in local builds, or denied permissions: degrade cleanly.
  }
}

export async function unregisterDevicePushToken(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    await notificationsApi.unregisterPushToken(registeredToken ?? undefined);
  } catch {
    // Ignore errors during logout.
  } finally {
    registeredToken = null;
  }
}

function playWebChime() {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext
      || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    gain.connect(ctx.destination);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.setValueAtTime(880, now + 0.12);
    osc.connect(gain);
    osc.start(now);
    osc.stop(now + 0.35);
    setTimeout(() => { void ctx.close().catch(() => {}); }, 500);
  } catch {
    // Autoplay blocked until user interacts with page.
  }
}

function openNotificationLink(data: Record<string, unknown> | undefined) {
  const link = typeof data?.link === 'string' ? data.link : '/notifications';
  const id = typeof data?.notificationId === 'string' ? data.notificationId : null;
  if (id) void notificationsApi.markRead(id).catch(() => {});
  router.push(link as Href);
}

/**
 * Attaches live notification response handlers (native tap navigation + badge sync,
 * and web browser OS notification + sound chime). Returns cleanup function.
 */
export function attachPushListeners(currentUserId?: string): () => void {
  const cleanups: (() => void)[] = [];

  if (Platform.OS === 'web') {
    const showWeb = (title: string, body: string | undefined, tag: string, link: string | null, notificationId?: string) => {
      playWebChime();
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        const n = new Notification(title, { body, tag });
        n.onclick = () => {
          window.focus();
          openNotificationLink({ link, ...(notificationId ? { notificationId } : {}) });
          n.close();
        };
      }
    };
    const unsubWeb = subscribeChatEvent('notification:new', ({ notification }) => {
      showWeb(notification.title, notification.body || undefined, notification.id, notification.link, notification.id);
    });
    const unsubMsg = subscribeChatEvent('message:new', ({ clientId, message }) => {
      if (currentUserId && message.senderId === currentUserId) return;
      const title = `New message from ${message.senderName || (message.senderRole === 'client' ? 'User' : 'Coach')}`;
      showWeb(title, message.text || 'Sent an image', `msg:${message.id}`, message.senderRole === 'client' ? `/chat/${clientId}` : '/chat/me');
    });
    cleanups.push(unsubWeb, unsubMsg);
    return () => cleanups.forEach((fn) => fn());
  }

  configureForegroundNotifications();

  void getLastNotificationResponseAsync().then((response) => {
    if (response?.notification?.request?.content?.data) {
      openNotificationLink(response.notification.request.content.data as Record<string, unknown>);
    }
  }).catch(() => {});

  const subResponse = addNotificationResponseReceivedListener((response) => {
    openNotificationLink(response.notification.request.content.data as Record<string, unknown>);
  });
  cleanups.push(() => subResponse.remove());

  const unsubBadge = subscribeChatEvent('notifications:unread', ({ unread }) => {
    void setBadgeCountAsync(unread).catch(() => {});
  });
  cleanups.push(unsubBadge);

  return () => cleanups.forEach((fn) => fn());
}
