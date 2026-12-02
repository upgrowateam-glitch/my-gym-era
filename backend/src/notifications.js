// Phase 10: In-app notifications service, Expo Push delivery with sound
// (visible outside the app when closed/backgrounded), and smart reminders.

import { query } from './db.js';
import { emitToUser } from './realtime.js';

export const NOTIFICATION_TYPES = [
  'trainer_assigned',
  'workout_assigned',
  'diet_assigned',
  'message_received',
  'workout_reminder',
  'profile_reminder',
  'missed_call',
  'signup_request',
];

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

async function defaultPushSender(messages) {
  const res = await fetch(EXPO_PUSH_URL, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'accept-encoding': 'gzip, deflate',
      'content-type': 'application/json',
    },
    body: JSON.stringify(messages),
  });
  if (!res.ok) return [];
  const data = await res.json().catch(() => null);
  return Array.isArray(data?.data) ? data.data : [];
}

let pushSender = defaultPushSender;
export function setPushSender(fn) {
  pushSender = fn ?? defaultPushSender;
}

export const toNotification = (r) => ({
  id: r.id,
  userId: r.user_id,
  type: r.type,
  title: r.title,
  body: r.body,
  link: r.link ?? null,
  meta: r.meta ?? {},
  isRead: r.is_read,
  readAt: r.read_at ?? null,
  createdAt: r.created_at,
});

export async function unreadNotificationsCount(userId) {
  const { rows } = await query(
    `SELECT count(*)::int AS n FROM notifications
     WHERE user_id = $1 AND NOT is_read AND type <> 'message_received'`,
    [userId],
  );
  return rows[0].n;
}

export async function dispatchPushForNotification(userId, notification, unread) {
  const { rows } = await query('SELECT token FROM push_tokens WHERE user_id = $1', [userId]);
  if (!rows.length) return;
  const channelId = notification.type === 'message_received' || notification.type === 'missed_call' ? 'messages' : 'alerts';
  const payloads = rows.map((r) => ({
    to: r.token,
    title: notification.title,
    body: notification.body || notification.title,
    sound: 'default',
    priority: 'high',
    channelId,
    ...(unread !== undefined ? { badge: unread } : {}),
    data: {
      ...(notification.id ? { notificationId: notification.id } : {}),
      type: notification.type,
      link: notification.link,
      ...notification.meta,
    },
  }));
  const tickets = await pushSender(payloads).catch(() => []);
  for (let i = 0; i < tickets.length; i++) {
    if (tickets[i]?.details?.error === 'DeviceNotRegistered') {
      await query('DELETE FROM push_tokens WHERE token = $1', [payloads[i].to]).catch(() => {});
    }
  }
}

/**
 * Incoming call: rings the receiver's phones (Android "calls" channel with the
 * ringtone and Answer / Decline buttons). Not stored in the bell feed, and it
 * expires when the ringing would have stopped anyway.
 */
export function sendCallPush(userId, { title, body, data, ttlSeconds = 35 }) {
  if (!userId) return;
  void (async () => {
    const { rows } = await query('SELECT token FROM push_tokens WHERE user_id = $1', [userId]);
    if (!rows.length) return;
    const payloads = rows.map((r) => ({
      to: r.token,
      title,
      body,
      sound: 'ringtone.wav',
      priority: 'high',
      channelId: 'calls',
      categoryId: 'incoming_call',
      ttl: ttlSeconds,
      data,
    }));
    const tickets = await pushSender(payloads).catch(() => []);
    for (let i = 0; i < tickets.length; i++) {
      if (tickets[i]?.details?.error === 'DeviceNotRegistered') {
        await query('DELETE FROM push_tokens WHERE token = $1', [payloads[i].to]).catch(() => {});
      }
    }
  })().catch(() => {});
}

/**
 * Sends an OS push notification with sound for a chat message without storing
 * a duplicate item in the Notification Bell feed (chat unread counts live on
 * the Messages icon).
 */
export function sendMessagePush({ userId, title, body, link, meta = {} }) {
  if (!userId) return;
  void dispatchPushForNotification(userId, {
    id: null,
    type: 'message_received',
    title,
    body,
    link,
    meta,
  }).catch(() => {});
}

/**
 * Persists a notification (deduplicated if `dedupKey` is supplied), pushes
 * real-time Socket.IO events, and dispatches OS push notifications (with sound)
 * to all registered devices for that user.
 */
export async function createNotification({
  userId,
  type,
  title,
  body = '',
  link = null,
  meta = {},
  dedupKey = null,
}) {
  if (!userId) return null;
  const { rows } = await query(
    `INSERT INTO notifications (user_id, type, title, body, link, meta, dedup_key)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
     ON CONFLICT (user_id, dedup_key) WHERE dedup_key IS NOT NULL DO NOTHING
     RETURNING *`,
    [userId, type, title, body, link, JSON.stringify(meta), dedupKey],
  );
  if (!rows[0]) return null;
  const notification = toNotification(rows[0]);
  const unread = await unreadNotificationsCount(userId);
  emitToUser(userId, 'notification:new', { notification });
  emitToUser(userId, 'notifications:unread', { unread });
  void dispatchPushForNotification(userId, notification, unread).catch(() => {});
  return notification;
}

/**
 * Ensures up-to-date daily workout reminders and incomplete-profile reminders
 * exist for client accounts, and clears them automatically once completed.
 */
export async function ensureSmartReminders(user) {
  if (!user || user.role !== 'client' || user.is_archived) return;
  const today = new Date().toISOString().slice(0, 10);

  if (!user.profile_completed) {
    await createNotification({
      userId: user.id,
      type: 'profile_reminder',
      title: 'Complete your fitness profile',
      body: 'Finish your goals, body measurements, and routine so your coach can personalise your plan.',
      link: '/profile-setup',
      dedupKey: `profile_reminder:${today}`,
    });
    return;
  }

  // Profile was completed: clear any unread incomplete-profile reminders.
  await query(
    `UPDATE notifications SET is_read = true, read_at = COALESCE(read_at, now())
     WHERE user_id = $1 AND type = 'profile_reminder' AND NOT is_read`,
    [user.id],
  );

  // Daily workout reminder when today's workout has remaining incomplete exercises.
  const { rows } = await query(
    `SELECT count(DISTINCT w.id)::int AS total,
            count(DISTINCT w.id) FILTER (
              WHERE EXISTS (
                SELECT 1 FROM workout_items wi WHERE wi.workout_id = w.id AND wi.completed_at IS NULL
              )
            )::int AS remaining,
            min(w.title) AS first_title
     FROM workouts w
     WHERE w.user_id = $1 AND w.workout_date = $2`,
    [user.id, today],
  );
  const { total, remaining, first_title } = rows[0];
  if (total > 0 && remaining > 0) {
    await createNotification({
      userId: user.id,
      type: 'workout_reminder',
      title: "Today's workout reminder",
      body: remaining === 1 && first_title
        ? `You have "${first_title}" scheduled for today.`
        : `You have ${remaining} workout${remaining === 1 ? '' : 's'} remaining today.`,
      link: '/today',
      dedupKey: `workout_reminder:${today}`,
    });
  } else if (total > 0 && remaining === 0) {
    await query(
      `UPDATE notifications SET is_read = true, read_at = COALESCE(read_at, now())
       WHERE user_id = $1 AND type = 'workout_reminder' AND NOT is_read`,
      [user.id],
    );
  }
}

export async function runSmartReminderSweep() {
  const { rows } = await query(
    `SELECT DISTINCT u.id, u.role, u.profile_completed, u.is_archived
     FROM users u
     JOIN push_tokens pt ON pt.user_id = u.id
     WHERE u.role = 'client' AND NOT u.is_archived`,
  );
  for (const user of rows) {
    await ensureSmartReminders(user).catch(() => {});
  }
}

export function startReminderSweeper(intervalMs = 30 * 60 * 1000) {
  const timer = setInterval(() => {
    void runSmartReminderSweep().catch(() => {});
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
