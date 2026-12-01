// Phase 10: In-app Notification Center API (/api/notifications).
// Every endpoint operates strictly on req.user's own notifications.

import { Router } from 'express';
import { query } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { badRequest, notFound } from '../errors.js';
import { emitToUser } from '../realtime.js';
import { ensureSmartReminders, toNotification, unreadNotificationsCount } from '../notifications.js';
import * as v from '../validate.js';

export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

notificationsRouter.post('/push-token', async (req, res) => {
  const b = v.jsonObject(req.body, 'body');
  const token = v.string(b.token, 'Push token', { max: 256, allowEmpty: false }).trim();
  if (!/^Expo(nent)?PushToken\[[^\]]+\]$/.test(token)) {
    throw badRequest('Invalid Expo push token.', 'invalid_push_token');
  }
  const platform = b.platform === undefined ? 'unknown' : v.string(b.platform, 'Platform', { max: 32 });
  await query(
    `INSERT INTO push_tokens (token, user_id, platform, updated_at)
     VALUES ($1, $2, $3, now())
     ON CONFLICT (token) DO UPDATE SET
       user_id = EXCLUDED.user_id,
       platform = EXCLUDED.platform,
       updated_at = now()`,
    [token, req.user.id, platform],
  );
  res.json({ ok: true });
});

notificationsRouter.delete('/push-token', async (req, res) => {
  const rawToken = req.body?.token;
  if (typeof rawToken === 'string' && rawToken.trim()) {
    await query('DELETE FROM push_tokens WHERE token = $1 AND user_id = $2', [rawToken.trim(), req.user.id]);
  } else {
    await query('DELETE FROM push_tokens WHERE user_id = $1', [req.user.id]);
  }
  res.json({ ok: true });
});

notificationsRouter.get('/', async (req, res) => {
  await ensureSmartReminders(req.user);
  const unreadOnly = req.query.unread === 'true';
  const { rows } = await query(
    `SELECT * FROM notifications
     WHERE user_id = $1 AND type <> 'message_received' ${unreadOnly ? 'AND NOT is_read' : ''}
     ORDER BY created_at DESC LIMIT 80`,
    [req.user.id],
  );
  const unread = await unreadNotificationsCount(req.user.id);
  res.json({ notifications: rows.map(toNotification), unread });
});

notificationsRouter.get('/unread-count', async (req, res) => {
  await ensureSmartReminders(req.user);
  const unread = await unreadNotificationsCount(req.user.id);
  res.json({ unread });
});

notificationsRouter.post('/read-all', async (req, res) => {
  await query(
    `UPDATE notifications SET is_read = true, read_at = COALESCE(read_at, now())
     WHERE user_id = $1 AND NOT is_read`,
    [req.user.id],
  );
  emitToUser(req.user.id, 'notifications:unread', { unread: 0 });
  res.json({ ok: true, unread: 0 });
});

notificationsRouter.post('/:id/read', async (req, res) => {
  const { rows } = await query(
    `UPDATE notifications SET is_read = true, read_at = COALESCE(read_at, now())
     WHERE id = $1 AND user_id = $2 RETURNING *`,
    [req.params.id, req.user.id],
  );
  if (!rows[0]) throw notFound('Notification not found.', 'notification_not_found');
  const unread = await unreadNotificationsCount(req.user.id);
  emitToUser(req.user.id, 'notifications:unread', { unread });
  res.json({ notification: toNotification(rows[0]), unread });
});

notificationsRouter.delete('/:id', async (req, res) => {
  const { rowCount } = await query(
    'DELETE FROM notifications WHERE id = $1 AND user_id = $2',
    [req.params.id, req.user.id],
  );
  if (!rowCount) throw notFound('Notification not found.', 'notification_not_found');
  const unread = await unreadNotificationsCount(req.user.id);
  emitToUser(req.user.id, 'notifications:unread', { unread });
  res.json({ ok: true, unread });
});
