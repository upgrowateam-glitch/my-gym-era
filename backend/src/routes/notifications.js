// Phase 10: In-app Notification Center API (/api/notifications).
// Every endpoint operates strictly on req.user's own notifications.

import { Router } from 'express';
import { query } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { notFound } from '../errors.js';
import { emitToUser } from '../realtime.js';
import { ensureSmartReminders, toNotification, unreadNotificationsCount } from '../notifications.js';

export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

notificationsRouter.get('/', async (req, res) => {
  await ensureSmartReminders(req.user);
  const unreadOnly = req.query.unread === 'true';
  const { rows } = await query(
    `SELECT * FROM notifications
     WHERE user_id = $1 ${unreadOnly ? 'AND NOT is_read' : ''}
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
