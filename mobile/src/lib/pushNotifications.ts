// Device / OS notifications outside the app (with sound & tap deep-linking)
// for Android, iOS, and Web browsers.

import { Platform } from 'react-native';
import Constants from 'expo-constants';
import {
  addNotificationResponseReceivedListener,
  AndroidAudioContentType,
  AndroidAudioUsage,
  AndroidImportance,
  AndroidNotificationVisibility,
  DEFAULT_ACTION_IDENTIFIER,
  dismissNotificationAsync,
  getExpoPushTokenAsync,
  getPresentedNotificationsAsync,
  getLastNotificationResponseAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  setBadgeCountAsync,
  setNotificationCategoryAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
  type NotificationResponse,
} from 'expo-notifications';
import { router, type Href } from 'expo-router';
import { notificationsApi } from './notifications';
import { callsApi } from './calls';
import { subscribeChatEvent } from './socket';

let registeredToken: string | null = null;
let handlerConfigured = false;

export function configureForegroundNotifications() {
  if (Platform.OS === 'web' || handlerConfigured) return;
  handlerConfigured = true;
  setNotificationHandler({
    handleNotification: async (n) => {
      // App open: an incoming call shows the full call screen instead (CallManager).
      const isCall = (n.request.content.data as { type?: string } | undefined)?.type === 'incoming_call';
      return {
        shouldShowAlert: !isCall,
        shouldShowBanner: !isCall,
        shouldShowList: !isCall,
        shouldPlaySound: !isCall,
        shouldSetBadge: !isCall,
      };
    },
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
  // Incoming in-app voice calls: ringtone, shows on the lock screen,
  // with Answer / Decline buttons (category "incoming_call").
  await setNotificationChannelAsync('calls', {
    name: 'Incoming calls',
    importance: AndroidImportance.MAX,
    sound: 'ringtone.wav',
    vibrationPattern: [0, 900, 1100, 900, 1100, 900, 1100, 900],
    enableVibrate: true,
    lightColor: '#C9A66B',
    lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
    audioAttributes: { usage: AndroidAudioUsage.NOTIFICATION_RINGTONE, contentType: AndroidAudioContentType.SONIFICATION },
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
    await setNotificationCategoryAsync('incoming_call', [
      { identifier: 'answer', buttonTitle: 'Answer', options: { opensAppToForeground: true } },
      { identifier: 'decline', buttonTitle: 'Decline', options: { opensAppToForeground: false, isDestructive: true } },
    ]).catch(() => {});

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

/** Removes the "X is calling" notification once the call is answered / over. */
export async function dismissCallNotifications(callId: string) {
  if (Platform.OS === 'web') return;
  try {
    const shown = await getPresentedNotificationsAsync();
    for (const n of shown) {
      if ((n.request.content.data as { callId?: string } | undefined)?.callId === callId) {
        await dismissNotificationAsync(n.request.identifier);
      }
    }
  } catch {
    // nothing to remove
  }
}

const handledCallResponses = new Set<string>();

/** Tapped an incoming-call notification (or its Answer / Decline button). */
function openCallNotification(response: NotificationResponse) {
  const data = response.notification.request.content.data as { callId?: string } | undefined;
  const callId = data?.callId;
  if (!callId) return;
  const key = `${response.notification.request.identifier}:${response.actionIdentifier}`;
  if (handledCallResponses.has(key)) return;
  handledCallResponses.add(key);
  // An old call notification (e.g. remembered from an earlier app start): the call is long over.
  if (Date.now() - response.notification.date > 60_000) return;
  void dismissCallNotifications(callId);
  if (response.actionIdentifier === 'decline') {
    void callsApi.decline(callId).catch(() => {});
    return;
  }
  const answer = response.actionIdentifier === 'answer' ? '?answer=1' : '';
  router.push(`/call/${callId}${answer}` as Href);
}

function handleResponse(response: NotificationResponse) {
  const data = response.notification.request.content.data as Record<string, unknown> | undefined;
  if (data?.type === 'incoming_call') {
    openCallNotification(response);
    return;
  }
  if (response.actionIdentifier !== DEFAULT_ACTION_IDENTIFIER && response.actionIdentifier) return;
  openNotificationLink(data);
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
      const title = message.senderName || (message.senderRole === 'client' ? 'User' : 'Coach');
      showWeb(title, message.text || 'Sent an image', `msg:${message.id}`, message.senderRole === 'client' ? `/chat/${clientId}` : '/chat/me');
    });
    cleanups.push(unsubWeb, unsubMsg);
    return () => cleanups.forEach((fn) => fn());
  }

  configureForegroundNotifications();

  void getLastNotificationResponseAsync().then((response) => {
    if (response?.notification?.request?.content?.data) handleResponse(response);
  }).catch(() => {});

  const subResponse = addNotificationResponseReceivedListener((response) => handleResponse(response));
  cleanups.push(() => subResponse.remove());

  const unsubBadge = subscribeChatEvent('notifications:unread', ({ unread }) => {
    void setBadgeCountAsync(unread).catch(() => {});
  });
  cleanups.push(unsubBadge);

  return () => cleanups.forEach((fn) => fn());
}
