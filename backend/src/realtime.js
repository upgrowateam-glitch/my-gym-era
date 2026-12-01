// Live updates over Socket.IO (chat, typing indicators, delivery & read receipts).
//
// The app connects with its login token:
//   io('http://localhost:4000', { auth: { token } })
//
// Rooms are assigned by the server, never chosen by the app:
//   - a user (client) joins their own chat room       "chat:<their id>"
//   - a trainer / coaching admin joins                "trainer:<their id>"
//   - a super_admin / view_users admin joins          "admins"
//
// Server -> Client events:
//   message:new         { clientId, message }
//   messages:delivered  { clientId, messageIds, deliveredAt }
//   messages:read       { clientId, readerRole, messageIds, readAt }
//   chat:updated        { chat }
//   typing:update       { clientId, userId, userName, role, isTyping }
//   presence:update     { clientId, userId, role, online }
//   notification:new    { notification }
//   notifications:unread { unread }
//
// Client -> Server events:
//   typing:start        { clientId }
//   typing:stop         { clientId }

import { Server } from 'socket.io';
import { verifyToken } from './auth/tokens.js';
import { query } from './db.js';
import { canActAsTrainer, hasPermission, isStaffFor } from './users/userModel.js';

const TYPING_TTL_MS = 4500;

let io = null;
const activeTyping = new Map();

function canSeeAllChats(user) {
  return user.role === 'super_admin' || (user.role === 'admin' && hasPermission(user, 'view_users'));
}

export function isUserOnline(userId) {
  if (!io || !userId) return false;
  return Boolean(io.sockets.adapter.rooms.get(`user:${userId}`)?.size);
}

/**
 * Checks whether the primary intended recipient for a new message is online
 * right now so the message can be marked delivered immediately on send.
 */
export function isChatRecipientOnline({ clientId, senderRole, trainerId = null }) {
  if (!io) return false;
  if (senderRole !== 'client') return isUserOnline(clientId);
  if (trainerId) return isUserOnline(trainerId);
  return Boolean(io.sockets.adapter.rooms.get('admins')?.size);
}

/**
 * Emits `messages:delivered` grouped per chat for newly delivered message rows.
 */
export function emitDeliveryForRows(rows) {
  if (!io || !rows?.length) return;
  const byChat = new Map();
  for (const r of rows) {
    let bucket = byChat.get(r.client_id);
    if (!bucket) {
      bucket = { clientId: r.client_id, trainerId: r.trainer_id ?? null, messageIds: [], deliveredAt: r.delivered_at };
      byChat.set(r.client_id, bucket);
    }
    bucket.messageIds.push(r.id);
  }
  for (const b of byChat.values()) {
    emitToChat(
      b.clientId,
      'messages:delivered',
      { clientId: b.clientId, messageIds: b.messageIds, deliveredAt: b.deliveredAt },
      b.trainerId,
    );
  }
}

/**
 * Marks messages addressed to this user as delivered (when they connect or sync)
 * and notifies senders in real time so single grey ticks turn into double grey ticks.
 */
export async function markPendingDeliveredForUser(user) {
  if (!user) return [];
  let rows = [];
  if (user.role === 'client') {
    ({ rows } = await query(
      `UPDATE messages m
       SET delivered_at = now()
       WHERE m.client_id = $1 AND m.sender_role <> 'client' AND m.delivered_at IS NULL
       RETURNING m.id, m.client_id, m.delivered_at,
                 (SELECT trainer_id FROM users WHERE id = m.client_id) AS trainer_id`,
      [user.id],
    ));
  } else if (canActAsTrainer(user)) {
    ({ rows } = await query(
      `UPDATE messages m
       SET delivered_at = now()
       FROM users u
       WHERE u.id = m.client_id
         AND u.trainer_id = $1
         AND m.sender_role = 'client'
         AND m.delivered_at IS NULL
       RETURNING m.id, m.client_id, m.delivered_at, u.trainer_id`,
      [user.id],
    ));
  }
  if (rows.length) emitDeliveryForRows(rows);
  return rows;
}

function setTypingState({ clientId, trainerId, user, isTyping }) {
  const key = `${clientId}:${user.id}`;
  const prev = activeTyping.get(key);
  if (prev?.timer) clearTimeout(prev.timer);
  const role = user.role === 'super_admin' ? 'admin' : user.role;

  if (!isTyping) {
    if (!prev) return;
    activeTyping.delete(key);
    emitToChat(clientId, 'typing:update', {
      clientId, userId: user.id, userName: user.display_name, role, isTyping: false,
    }, trainerId);
    return;
  }

  const timer = setTimeout(() => {
    activeTyping.delete(key);
    emitToChat(clientId, 'typing:update', {
      clientId, userId: user.id, userName: user.display_name, role, isTyping: false,
    }, trainerId);
  }, TYPING_TTL_MS);

  activeTyping.set(key, { clientId, trainerId, user, timer });
  emitToChat(clientId, 'typing:update', {
    clientId, userId: user.id, userName: user.display_name, role, isTyping: true,
  }, trainerId);
}

function clearTypingForUser(userId) {
  for (const [key, entry] of activeTyping.entries()) {
    if (entry.user.id !== userId) continue;
    clearTimeout(entry.timer);
    activeTyping.delete(key);
    emitToChat(entry.clientId, 'typing:update', {
      clientId: entry.clientId,
      userId,
      userName: entry.user.display_name,
      role: entry.user.role === 'super_admin' ? 'admin' : entry.user.role,
      isTyping: false,
    }, entry.trainerId);
  }
}

async function resolveSocketChatTarget(user, rawClientId) {
  const id = rawClientId === 'me' ? user.id : rawClientId;
  if (typeof id !== 'string' || !id) return null;
  if (user.role === 'client' && id !== user.id) return null;
  const { rows } = await query('SELECT id, role, trainer_id FROM users WHERE id = $1', [id]);
  const target = rows[0];
  if (!target || target.role !== 'client') return null;
  if (target.id !== user.id && !isStaffFor(user, target)) return null;
  return target;
}

async function emitPresence(user, online) {
  if (!io || !user) return;
  if (user.role === 'client') {
    let target = io.to('admins');
    if (user.trainer_id) target = target.to(`trainer:${user.trainer_id}`);
    target.emit('presence:update', {
      clientId: user.id, userId: user.id, role: 'client', online,
    });
    return;
  }
  if (canActAsTrainer(user)) {
    const { rows } = await query(
      `SELECT id FROM users WHERE trainer_id = $1 AND role = 'client'`,
      [user.id],
    );
    const role = user.role === 'super_admin' ? 'admin' : user.role;
    for (const c of rows) {
      io.to(`chat:${c.id}`).emit('presence:update', {
        clientId: c.id, userId: user.id, role, online,
      });
    }
  }
}

export function attachRealtime(httpServer) {
  io = new Server(httpServer, {
    cors: { origin: '*' },
    pingInterval: 10000,
    pingTimeout: 5000,
  });

  io.use(async (socket, next) => {
    try {
      const payload = verifyToken(socket.handshake.auth?.token);
      const { rows } = await query(
        'SELECT id, display_name, role, permissions, trainer_id, is_archived FROM users WHERE id = $1',
        [payload.sub],
      );
      const user = rows[0];
      if (!user || user.is_archived) return next(new Error('unauthorized'));
      socket.data.user = user;
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    const wasOnline = isUserOnline(user.id);
    socket.join(`user:${user.id}`);
    if (canSeeAllChats(user)) socket.join('admins');
    if (canActAsTrainer(user)) socket.join(`trainer:${user.id}`);
    if (user.role === 'client') socket.join(`chat:${user.id}`);

    // Mark any messages sent while this user/trainer was offline as delivered.
    void markPendingDeliveredForUser(user).catch(() => {});
    if (!wasOnline) void emitPresence(user, true).catch(() => {});

    socket.on('typing:start', async (payload) => {
      try {
        const target = await resolveSocketChatTarget(user, payload?.clientId);
        if (!target) return;
        setTypingState({ clientId: target.id, trainerId: target.trainer_id ?? null, user, isTyping: true });
      } catch {
        // Ignore transient errors on ephemeral typing events.
      }
    });

    socket.on('typing:stop', async (payload) => {
      try {
        const target = await resolveSocketChatTarget(user, payload?.clientId);
        if (!target) return;
        setTypingState({ clientId: target.id, trainerId: target.trainer_id ?? null, user, isTyping: false });
      } catch {
        // Ignore transient errors on ephemeral typing events.
      }
    });

    socket.on('disconnect', () => {
      if (!isUserOnline(user.id)) {
        clearTypingForUser(user.id);
        void emitPresence(user, false).catch(() => {});
      }
    });
  });

  return io;
}

/**
 * Sends a real-time event directly to every active socket of one user.
 */
export function emitToUser(userId, event, payload) {
  if (!io || !userId) return;
  io.to(`user:${userId}`).emit(event, payload);
}

/**
 * Emits an event to all live sockets of a user and disconnects them immediately
 * (used when an account is deactivated or deleted).
 */
export function disconnectUser(userId, event = 'account:deactivated', payload = {}) {
  if (!io || !userId) return;
  const room = `user:${userId}`;
  io.to(room).emit(event, payload);
  io.in(room).disconnectSockets(true);
}

/**
 * Sends an event to the user who owns the chat, their trainer (if any) and
 * admins with view_users permission.
 */
export function emitToChat(clientId, event, payload, trainerId = null) {
  if (!io) return;
  let target = io.to(`chat:${clientId}`).to('admins');
  if (trainerId) target = target.to(`trainer:${trainerId}`);
  target.emit(event, payload);
}

export async function closeRealtime() {
  for (const entry of activeTyping.values()) clearTimeout(entry.timer);
  activeTyping.clear();
  if (io) {
    await io.close();
    io = null;
  }
}
