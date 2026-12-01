// Phase 10: In-app notifications service + automatic smart reminders
// (daily workout reminder and incomplete profile reminder).

import { query } from './db.js';
import { emitToUser } from './realtime.js';

export const NOTIFICATION_TYPES = [
  'trainer_assigned',
  'workout_assigned',
  'diet_assigned',
  'message_received',
  'workout_reminder',
  'profile_reminder',
];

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
    'SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND NOT is_read',
    [userId],
  );
  return rows[0].n;
}

/**
 * Persists a notification (deduplicated if `dedupKey` is supplied) and pushes
 * real-time Socket.IO events (`notification:new` + `notifications:unread`) to
 * the recipient. Never throws on side-effect delivery failure.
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
  emitToUser(userId, 'notification:new', { notification });
  const unread = await unreadNotificationsCount(userId);
  emitToUser(userId, 'notifications:unread', { unread });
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
