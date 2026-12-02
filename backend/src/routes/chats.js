// Coach ↔ user chat; live updates go out over Socket.IO.
// One conversation per user (client). The "staff side" of a conversation is
// the user's trainer plus all admins.
//
//   GET  /api/chats                          (admin: all, trainer: their users) newest first
//   GET  /api/chats/unread-count             staff: unread from users; user: own unread
//   GET  /api/chats/:clientId                one conversation (counts, online)
//   GET  /api/chats/:clientId/messages?limit=50&before=<ISO time>   newest first
//   POST /api/chats/:clientId/messages { text, imageUrl? }
//   POST /api/chats/:clientId/read           reset my unread count
//   DELETE /api/chats/:clientId/messages/:id unsend my message (gone for both people)
//   PATCH  /api/chats/:clientId/messages/:id { text }   edit my text message (15 min)
//   PUT    /api/chats/:clientId/messages/:id/reaction { emoji | null }   react (👍) / remove
//   POST   /api/chats/:clientId/clear        clear chat (hides messages up to now for ME only)
//   POST /api/chats/:clientId/calls          start an in-app voice call (see calls.js)
//   GET  /api/chats/:clientId/calls          call history
//
// `:clientId` is the user the chat belongs to ("me" for a user's own chat).
// A user can only use their own chat; their trainer and admins can use it too.

import { Router } from 'express';
import { query, withTransaction } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { badRequest, forbidden, notFound } from '../errors.js';
import {
  emitDeliveryForRows, emitToChat, isChatRecipientOnline, isUserOnline, markPendingDeliveredForUser,
} from '../realtime.js';
import { sendMessagePush } from '../notifications.js';
import { listChatCalls, startCall } from './calls.js';
import { removeChatFileIfUnused } from '../uploadCleanup.js';
import { canActAsTrainer, hasPermission, isStaffFor } from '../users/userModel.js';
import * as v from '../validate.js';

export const chatsRouter = Router();
chatsRouter.use(requireAuth);

export const CHAT_TOPICS = ['general', 'workout', 'diet'];
const canSeeAllChats = (user) => user.role === 'super_admin' || (user.role === 'admin' && hasPermission(user, 'view_users'));

const toChat = (r) => ({
  id: r.client_id,
  clientId: r.client_id,
  clientName: r.client_name,
  lastMessage: r.last_message,
  lastMessageTime: r.last_message_time,
  unreadAdminCount: r.unread_admin_count,
  unreadClientCount: r.unread_client_count,
});

const toMessage = (r) => ({
  id: r.id,
  senderId: r.sender_id,
  senderName: r.sender_name ?? null,
  senderRole: r.sender_role,
  topic: r.topic ?? 'general',
  text: r.text,
  imageUrl: r.image_url,
  audioUrl: r.audio_url ?? null,
  audioDurationSeconds: r.audio_duration_seconds ?? null,
  timestamp: r.sent_at,
  deliveredAt: r.delivered_at ?? null,
  readAt: r.read_at ?? null,
  isRead: r.is_read,
  status: r.is_read ? 'read' : r.delivered_at ? 'delivered' : 'sent',
  callId: r.call_id ?? null,
  editedAt: r.edited_at ?? null,
  reactions: r.reactions ?? [],
});

// Everyone's reactions on a message, as [{ userId, emoji }].
const REACTIONS_SQL = `COALESCE((SELECT json_agg(json_build_object('userId', r.user_id, 'emoji', r.emoji) ORDER BY r.created_at)
  FROM message_reactions r WHERE r.message_id = m.id), '[]'::json) AS reactions`;
export const REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const EDIT_WINDOW_MINUTES = 15;

const emptyChat = (client) => ({
  id: client.id, clientId: client.id, clientName: client.display_name, lastMessage: '',
  lastMessageTime: null, unreadAdminCount: 0, unreadClientCount: 0,
});

chatsRouter.get('/', requireRole('admin', 'trainer'), async (req, res) => {
  const trainerScope = req.query.scope === 'trainer';
  if (trainerScope && !canActAsTrainer(req.user)) throw forbidden();
  if (trainerScope || req.user.role === 'trainer') {
    await markPendingDeliveredForUser(req.user);
  }
  if (!trainerScope && canSeeAllChats(req.user)) {
    const { rows } = await query('SELECT * FROM chats ORDER BY last_message_time DESC');
    res.json({ chats: rows.map(toChat) });
    return;
  }
  if (!canActAsTrainer(req.user)) throw forbidden();
  const { rows } = await query(
    `SELECT c.* FROM chats c JOIN users u ON u.id = c.client_id
     WHERE u.trainer_id = $1 ORDER BY c.last_message_time DESC`, [req.user.id]);
  res.json({ chats: rows.map(toChat) });
});

chatsRouter.get('/unread-count', async (req, res) => {
  if (req.user.role === 'client') {
    await markPendingDeliveredForUser(req.user);
    const { rows } = await query('SELECT COALESCE(sum(unread_client_count), 0)::int AS n FROM chats WHERE client_id = $1', [req.user.id]);
    res.json({ unread: rows[0].n });
    return;
  }
  const trainerScope = req.query.scope === 'trainer';
  if (trainerScope || req.user.role === 'trainer') {
    await markPendingDeliveredForUser(req.user);
  }
  if (!trainerScope && canSeeAllChats(req.user)) {
    const { rows } = await query('SELECT COALESCE(sum(unread_admin_count), 0)::int AS n FROM chats');
    res.json({ unread: rows[0].n });
    return;
  }
  if (!canActAsTrainer(req.user)) {
    res.json({ unread: 0 });
    return;
  }
  const { rows } = await query(
    `SELECT COALESCE(sum(c.unread_admin_count), 0)::int AS n FROM chats c
     JOIN users u ON u.id = c.client_id WHERE u.trainer_id = $1`, [req.user.id]);
  res.json({ unread: rows[0].n });
});

// Access check + load the chat's client for everything under /:clientId
async function chatAccess(req, _res, next) {
  const id = req.params.clientId === 'me' ? req.user.id : req.params.clientId;
  const self = id === req.user.id;
  if (!self && req.user.role === 'client') throw forbidden();
  const { rows } = await query('SELECT id, display_name, role, trainer_id FROM users WHERE id = $1', [id]);
  const target = rows[0];
  if (!self) {
    if (!target) {
      if (canSeeAllChats(req.user)) throw notFound('User not found.', 'user_not_found');
      throw forbidden();
    }
    // Admins with view_users can open any client chat; trainers & coaching-only admins ONLY their own assigned users.
    if (target.role === 'client' && !isStaffFor(req.user, target)) throw forbidden();
    if (target.role !== 'client' && !canSeeAllChats(req.user)) throw forbidden();
  }
  if (!target) throw notFound('User not found.', 'user_not_found');
  if (target.role !== 'client') throw badRequest('Chats belong to user accounts.', 'not_a_client');
  req.chatClient = target;
  next();
}

const chatRouter = Router({ mergeParams: true });
chatsRouter.use('/:clientId', chatAccess, chatRouter);

chatRouter.get('/', async (req, res) => {
  const { rows } = await query('SELECT * FROM chats WHERE client_id = $1', [req.chatClient.id]);
  const otherOnline = req.user.role === 'client'
    ? isUserOnline(req.chatClient.trainer_id)
    : isUserOnline(req.chatClient.id);
  res.json({ chat: { ...(rows[0] ? toChat(rows[0]) : emptyChat(req.chatClient)), otherOnline } });
});

chatRouter.get('/messages', async (req, res) => {
  const limit = req.query.limit === undefined
    ? 50 : v.number(Number(req.query.limit), 'limit', { min: 1, max: 200, integer: true });
  const asStaff = req.user.role !== 'client';
  const { rows: deliveredRows } = await query(
    `UPDATE messages SET delivered_at = now()
     WHERE client_id = $1 AND delivered_at IS NULL AND (sender_role = 'client') = $2
     RETURNING id, client_id, delivered_at, $3::text AS trainer_id`,
    [req.chatClient.id, asStaff, req.chatClient.trainer_id ?? null],
  );
  if (deliveredRows.length) emitDeliveryForRows(deliveredRows);

  const params = [req.chatClient.id, limit, req.user.id];
  let filters = ` AND m.sent_at > COALESCE((SELECT cleared_at FROM chat_clears WHERE client_id = $1 AND user_id = $3), '-infinity'::timestamptz)`;
  if (req.query.before !== undefined) {
    params.push(v.timestamp(req.query.before, 'before'));
    filters += ` AND m.sent_at < $${params.length}`;
  }
  if (req.query.topic !== undefined) {
    params.push(v.oneOf(req.query.topic, 'topic', CHAT_TOPICS));
    filters += ` AND m.topic = $${params.length}`;
  }
  const { rows } = await query(
    `SELECT m.*, s.display_name AS sender_name, ${REACTIONS_SQL}
     FROM messages m LEFT JOIN users s ON s.id = m.sender_id
     WHERE m.client_id = $1 ${filters}
     ORDER BY m.sent_at DESC, m.id DESC LIMIT $2`, params);
  res.json({ messages: rows.map(toMessage) });
});

chatRouter.post('/messages', async (req, res) => {
  const text = req.body?.text === undefined ? '' : v.string(req.body.text, 'text', { max: 5000 });
  const topic = req.body?.topic === undefined || req.body?.topic === null
    ? 'general'
    : v.oneOf(req.body.topic, 'topic', CHAT_TOPICS);
  let imageUrl = null;
  if (req.body?.imageUrl !== undefined && req.body.imageUrl !== null) {
    imageUrl = v.string(req.body.imageUrl, 'imageUrl', { max: 2000 });
    if (!/^https?:\/\//i.test(imageUrl)) throw badRequest('imageUrl must be a web address.', 'invalid_body');
  }
  let audioUrl = null;
  if (req.body?.audioUrl !== undefined && req.body.audioUrl !== null) {
    audioUrl = v.string(req.body.audioUrl, 'audioUrl', { max: 2000 });
    if (!/^https?:\/\//i.test(audioUrl)) throw badRequest('audioUrl must be a web address.', 'invalid_body');
  }
  const audioDurationSeconds = req.body?.audioDurationSeconds === undefined || req.body.audioDurationSeconds === null
    ? null
    : v.number(Number(req.body.audioDurationSeconds), 'audioDurationSeconds', { min: 0, max: 3600, integer: true });
  if (!text && !imageUrl && !audioUrl) throw badRequest('A message needs text, an image, or a voice note.', 'empty_message');

  // 'client' | 'trainer' | 'admin' (super admins appear as admin)
  const senderRole = req.user.role === 'super_admin' ? 'admin' : req.user.role;
  const fromStaff = senderRole !== 'client';
  const clientId = req.chatClient.id;
  // Same as the app: show something meaningful in the chat list for non-text messages.
  const lastMessage = text || (imageUrl ? '📷 Image' : '🎤 Voice message');
  const deliveredNow = isChatRecipientOnline({
    clientId,
    senderRole,
    trainerId: req.chatClient.trainer_id ?? null,
  });

  const { chat, message } = await withTransaction(async (client) => {
    const c = await client.query(
      `INSERT INTO chats (client_id, client_name, last_message, last_message_time,
                          unread_admin_count, unread_client_count)
       VALUES ($1, $2, $3, now(), $4, $5)
       ON CONFLICT (client_id) DO UPDATE SET
         client_name = EXCLUDED.client_name,
         last_message = EXCLUDED.last_message,
         last_message_time = EXCLUDED.last_message_time,
         unread_admin_count = chats.unread_admin_count + EXCLUDED.unread_admin_count,
         unread_client_count = chats.unread_client_count + EXCLUDED.unread_client_count
       RETURNING *`,
      [clientId, req.chatClient.display_name, lastMessage,
        fromStaff ? 0 : 1, fromStaff ? 1 : 0]);
    const deliveredAt = deliveredNow ? c.rows[0].last_message_time : null;
    const m = await client.query(
      `INSERT INTO messages (client_id, sender_id, sender_role, topic, text, image_url, audio_url, audio_duration_seconds, sent_at, delivered_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
      [clientId, req.user.id, senderRole, topic, text, imageUrl, audioUrl, audioDurationSeconds, c.rows[0].last_message_time, deliveredAt]);
    return {
      chat: toChat(c.rows[0]),
      message: toMessage({ ...m.rows[0], sender_name: req.user.display_name }),
    };
  });

  emitToChat(clientId, 'message:new', { clientId, message }, req.chatClient.trainer_id);
  emitToChat(clientId, 'chat:updated', { chat }, req.chatClient.trainer_id);

  const msgRecipient = fromStaff ? clientId : req.chatClient.trainer_id;
  if (msgRecipient && msgRecipient !== req.user.id) {
    const senderLabel = req.user.display_name || (fromStaff ? 'Your coach' : req.chatClient.display_name || 'User');
    sendMessagePush({
      userId: msgRecipient,
      title: senderLabel,
      body: lastMessage,
      link: fromStaff ? '/chat/me' : `/chat/${clientId}`,
      meta: { clientId, messageId: message.id, topic },
    });
  }

  res.status(201).json({ message, chat });
});

// ── Message actions: unsend, edit, react ─────────────────────────────────────

async function loadChatMessage(req) {
  const { rows } = await query(
    `SELECT m.*, s.display_name AS sender_name, ${REACTIONS_SQL}
     FROM messages m LEFT JOIN users s ON s.id = m.sender_id
     WHERE m.id = $1 AND m.client_id = $2`, [req.params.messageId, req.chatClient.id]);
  if (!rows[0]) throw notFound('This message no longer exists.', 'message_not_found');
  return rows[0];
}

/** What the chat list shows for a message. */
const previewOf = (m) => (m ? m.text || (m.image_url ? '📷 Image' : m.audio_url ? '🎤 Voice message' : '') : '');

chatRouter.delete('/messages/:messageId', async (req, res) => {
  const m = await loadChatMessage(req);
  if (m.sender_id !== req.user.id) throw forbidden('You can only unsend your own messages.');
  if (m.call_id) throw badRequest('Call history cannot be removed.', 'not_unsendable');
  const clientId = req.chatClient.id;
  const chat = await withTransaction(async (db) => {
    await db.query('DELETE FROM messages WHERE id = $1', [m.id]);
    // Not read yet by the other side → take it off their unread count.
    const col = m.sender_role === 'client' ? 'unread_admin_count' : 'unread_client_count';
    const { rows: last } = await db.query(
      'SELECT text, image_url, audio_url, sent_at FROM messages WHERE client_id = $1 ORDER BY sent_at DESC, id DESC LIMIT 1', [clientId]);
    const { rows } = await db.query(
      `UPDATE chats SET ${col} = GREATEST(0, ${col} - $2), last_message = $3, last_message_time = COALESCE($4, last_message_time)
       WHERE client_id = $1 RETURNING *`,
      [clientId, m.is_read ? 0 : 1, previewOf(last[0]), last[0]?.sent_at ?? null]);
    return rows[0] ?? null;
  });
  // The photo / voice note file is removed from the server as well.
  void removeChatFileIfUnused(m.image_url);
  void removeChatFileIfUnused(m.audio_url);
  emitToChat(clientId, 'message:deleted', { clientId, messageId: m.id }, req.chatClient.trainer_id);
  if (chat) emitToChat(clientId, 'chat:updated', { chat: toChat(chat) }, req.chatClient.trainer_id);
  res.json({ ok: true, chat: chat ? toChat(chat) : emptyChat(req.chatClient) });
});

chatRouter.patch('/messages/:messageId', async (req, res) => {
  const m = await loadChatMessage(req);
  if (m.sender_id !== req.user.id) throw forbidden('You can only edit your own messages.');
  if (m.call_id || m.image_url || m.audio_url) throw badRequest('Only text messages can be edited.', 'not_editable');
  if (Date.now() - new Date(m.sent_at).getTime() > EDIT_WINDOW_MINUTES * 60_000) {
    throw badRequest(`Messages can only be edited for ${EDIT_WINDOW_MINUTES} minutes after sending.`, 'edit_window_over');
  }
  const text = v.string(req.body?.text, 'text', { max: 5000 }).trim();
  if (!text) throw badRequest('The message cannot be empty. Use Unsend to remove it.', 'empty_message');
  await query('UPDATE messages SET text = $2, edited_at = now() WHERE id = $1', [m.id, text]);
  // Still the latest message → update the chat list preview too.
  await query(
    `UPDATE chats SET last_message = $2 WHERE client_id = $1
       AND NOT EXISTS (SELECT 1 FROM messages WHERE client_id = $1 AND (sent_at, id) > (SELECT sent_at, id FROM messages WHERE id = $3))`,
    [req.chatClient.id, text, m.id]);
  const message = toMessage(await loadChatMessage(req));
  emitToChat(req.chatClient.id, 'message:updated', { clientId: req.chatClient.id, message }, req.chatClient.trainer_id);
  res.json({ message });
});

chatRouter.put('/messages/:messageId/reaction', async (req, res) => {
  const m = await loadChatMessage(req);
  if (m.call_id) throw badRequest('You cannot react to call history.', 'not_reactable');
  const emoji = req.body?.emoji === null ? null : v.oneOf(req.body?.emoji ?? '👍', 'emoji', REACTION_EMOJIS);
  if (emoji) {
    await query(
      `INSERT INTO message_reactions (message_id, user_id, emoji) VALUES ($1, $2, $3)
       ON CONFLICT (message_id, user_id) DO UPDATE SET emoji = EXCLUDED.emoji, created_at = now()`, [m.id, req.user.id, emoji]);
  } else {
    await query('DELETE FROM message_reactions WHERE message_id = $1 AND user_id = $2', [m.id, req.user.id]);
  }
  const message = toMessage(await loadChatMessage(req));
  emitToChat(req.chatClient.id, 'message:updated', { clientId: req.chatClient.id, message }, req.chatClient.trainer_id);
  res.json({ message });
});

chatRouter.post('/clear', async (req, res) => {
  const { rows } = await query(
    `INSERT INTO chat_clears (client_id, user_id) VALUES ($1, $2)
     ON CONFLICT (client_id, user_id) DO UPDATE SET cleared_at = now() RETURNING cleared_at`,
    [req.chatClient.id, req.user.id]);
  res.json({ ok: true, clearedAt: rows[0].cleared_at });
});

chatRouter.post('/calls', startCall);
chatRouter.get('/calls', listChatCalls);

chatRouter.post('/read', async (req, res) => {
  const asStaff = req.user.role !== 'client';
  const clientId = req.chatClient.id;
  const { chat, readRows } = await withTransaction(async (client) => {
    // Messages from the other side are now delivered and read.
    const r = await client.query(
      `UPDATE messages
       SET is_read = true,
           read_at = COALESCE(read_at, now()),
           delivered_at = COALESCE(delivered_at, now())
       WHERE client_id = $1 AND NOT is_read AND (sender_role = 'client') = $2
       RETURNING id, read_at`,
      [clientId, asStaff]);
    const { rows } = await client.query(
      `UPDATE chats SET ${asStaff ? 'unread_admin_count' : 'unread_client_count'} = 0
       WHERE client_id = $1 RETURNING *`, [clientId]);
    return {
      chat: rows[0] ? toChat(rows[0]) : emptyChat(req.chatClient),
      readRows: r.rows,
    };
  });
  if (readRows.length) {
    emitToChat(clientId, 'messages:read', {
      clientId,
      readerRole: asStaff ? 'staff' : 'client',
      messageIds: readRows.map((x) => x.id),
      readAt: readRows[0].read_at,
    }, req.chatClient.trainer_id);
  }
  emitToChat(clientId, 'chat:updated', { chat }, req.chatClient.trainer_id);
  res.json({ chat });
});
