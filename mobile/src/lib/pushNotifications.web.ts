// Web browser notification & chime handling without importing `expo-notifications`
// (which logs an unsupported push-token listener warning on web at import time).

import { router, type Href } from 'expo-router';
import { notificationsApi } from './notifications';
import { subscribeChatEvent } from './socket';

export function configureForegroundNotifications() {}

export async function registerDeviceForPushNotifications(): Promise<void> {
  if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
    void Notification.requestPermission().catch(() => {});
  }
}

export async function unregisterDevicePushToken(): Promise<void> {}

export async function dismissCallNotifications(_callId: string): Promise<void> {}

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

function openNotificationLink(link: string | null, notificationId?: string) {
  if (notificationId) void notificationsApi.markRead(notificationId).catch(() => {});
  router.push((link || '/notifications') as Href);
}

/**
 * Attaches live web notification & chime listeners. Returns cleanup function.
 */
export function attachPushListeners(currentUserId?: string): () => void {
  const showWeb = (title: string, body: string | undefined, tag: string, link: string | null, notificationId?: string) => {
    playWebChime();
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      const n = new Notification(title, { body, tag });
      n.onclick = () => {
        window.focus();
        openNotificationLink(link, notificationId);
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

  return () => {
    unsubWeb();
    unsubMsg();
  };
}
