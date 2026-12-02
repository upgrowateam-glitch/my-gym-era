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
});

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

  const params = [req.chatClient.id, limit];
  let filters = '';
  if (req.query.before !== undefined) {
    params.push(v.timestamp(req.query.before, 'before'));
    filters += ` AND m.sent_at < $${params.length}`;
  }
  if (req.query.topic !== undefined) {
    params.push(v.oneOf(req.query.topic, 'topic', CHAT_TOPICS));
    filters += ` AND m.topic = $${params.length}`;
  }
  const { rows } = await query(
    `SELECT m.*, s.display_name AS sender_name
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
