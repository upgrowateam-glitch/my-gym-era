// In-app voice calls between a user and their coach (LiveKit carries the voice).
// No phone numbers are used or shown: each side only sees the other's name.
//
//   POST /api/chats/:clientId/calls        start a call in this chat ("me" for a user)
//   GET  /api/chats/:clientId/calls        call history of this chat (newest first)
//   GET  /api/calls/current                my ringing (incoming) or active call, if any
//   GET  /api/calls/:id                    one call (participants only)
//   POST /api/calls/:id/accept             receiver answers → { call, media }
//   POST /api/calls/:id/decline            receiver rejects
//   POST /api/calls/:id/end { reason? }    hang up / cancel (reason "failed" = could not connect)
//   POST /api/calls/:id/join               a participant (re)joins the voice room → { media }
//   POST /api/calls/:id/heartbeat          "still on the call" (every ~20 s while active)
//
// Who rings whom (same rules as the chat):
//   a user calls their own trainer; their trainer / admins call the user.
//
// Live events to both people's devices (Socket.IO, room "user:<id>"):
//   call:incoming  { call }   the receiver's phone rings
//   call:update    { call }   answered / declined / ended / missed …
// Receivers also get a push notification ("Akshaya is calling") so it rings
// when the app is in the background or closed.

import { Router } from 'express';
import { AccessToken, RoomServiceClient } from 'livekit-server-sdk';
import { config } from '../config.js';
import { query, withTransaction } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { HttpError, badRequest, conflict, forbidden, notFound } from '../errors.js';
import { emitToChat, emitToUser } from '../realtime.js';
import { createNotification, sendCallPush } from '../notifications.js';
import * as v from '../validate.js';

// Unanswered after this → missed (CALL_RING_SECONDS only changes it for tests).
export const RING_SECONDS = Number(process.env.CALL_RING_SECONDS) || 35;
const HEARTBEAT_GRACE_SECONDS = 75;      // active call with no heartbeat for this long → closed
const MAX_CALL_SECONDS = 3 * 60 * 60;    // safety limit
const OPEN = ['ringing', 'active'];

export const callsRouter = Router();
callsRouter.use(requireAuth);

// ── Helpers ─────────────────────────────────────────────────────────────────

const roomName = (callId) => `shamfit-call-${callId}`;

/** Call as JSON, seen from `viewerId` (adds "me" and "otherName"). */
function toCall(r, viewerId) {
  const me = viewerId === r.caller_id ? 'caller' : viewerId === r.callee_id ? 'callee' : null;
  return {
    id: r.id,
    clientId: r.client_id,
    callerId: r.caller_id,
    callerName: r.caller_name,
    calleeId: r.callee_id,
    calleeName: r.callee_name,
    status: r.status,
    createdAt: r.created_at,
    answeredAt: r.answered_at ?? null,
    endedAt: r.ended_at ?? null,
    durationSeconds: r.duration_seconds ?? null,
    endedBy: r.ended_by ?? null,
    ringSeconds: RING_SECONDS,
    me,
    otherName: me === 'caller' ? r.callee_name : me === 'callee' ? r.caller_name : null,
  };
}

/** Sends the call (as each person sees it) to both people's devices. */
function emitCall(event, row) {
  for (const id of [row.caller_id, row.callee_id]) {
    if (id) emitToUser(id, event, { call: toCall(row, id) });
  }
}

const notConfigured = () =>
  new HttpError(503, 'Calling is not switched on yet. Please try again later.', 'calls_not_configured');

/** A short-lived pass to join this call's voice room (only for this person). */
async function mediaFor(row, user) {
  if (!config.livekit.enabled) throw notConfigured();
  const at = new AccessToken(config.livekit.apiKey, config.livekit.apiSecret, {
    identity: user.id,
    name: user.display_name || 'ShamFit',
    ttl: '4h',
  });
  at.addGrant({ room: roomName(row.id), roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: false });
  return { url: config.livekit.url, token: await at.toJwt(), room: roomName(row.id) };
}

// Closing the voice room disconnects anyone still in it. Replaceable in tests.
async function defaultCloseRoom(name) {
  if (!config.livekit.enabled) return;
  const host = config.livekit.url.replace(/^ws(s?):\/\//, 'http$1://');
  const svc = new RoomServiceClient(host, config.livekit.apiKey, config.livekit.apiSecret);
  await Promise.race([svc.deleteRoom(name), new Promise((r) => setTimeout(r, 5000))]);
}
let closeRoom = defaultCloseRoom;
/** For tests: replace how voice rooms are closed (no network). */
export function setCallRoomCloser(fn) { closeRoom = fn ?? defaultCloseRoom; }

const fmtDuration = (s) => {
  if (!s || s < 60) return `${Math.max(0, s || 0)} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 ? `${m} min ${s % 60} s` : `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
};

/** The line a finished call leaves in the chat. */
function chatLineFor(row) {
  switch (row.status) {
    case 'ended': return `📞 Voice call · ${fmtDuration(row.duration_seconds)}`;
    case 'declined': return '📞 Call declined';
    case 'failed': return '📞 Call could not connect';
    default: return '📞 Missed voice call'; // missed, canceled, busy
  }
}

async function addChatLine(row) {
  const { rows: who } = await query('SELECT id, role, display_name, trainer_id FROM users WHERE id = $1', [row.client_id]);
  const client = who[0];
  if (!client || !row.caller_id) return;
  const { rows: callerRows } = await query('SELECT role FROM users WHERE id = $1', [row.caller_id]);
  const callerRole = callerRows[0]?.role === 'super_admin' ? 'admin' : callerRows[0]?.role ?? 'client';
  const fromStaff = callerRole !== 'client';
  const text = chatLineFor(row);
  // Talked calls are already "seen" by both; missed / declined ones count as unread for the receiver.
  const unseen = row.status !== 'ended';
  const { chat, message } = await withTransaction(async (db) => {
    const c = await db.query(
      `INSERT INTO chats (client_id, client_name, last_message, last_message_time, unread_admin_count, unread_client_count)
       VALUES ($1, $2, $3, now(), $4, $5)
       ON CONFLICT (client_id) DO UPDATE SET
         client_name = EXCLUDED.client_name,
         last_message = EXCLUDED.last_message,
         last_message_time = EXCLUDED.last_message_time,
         unread_admin_count = chats.unread_admin_count + EXCLUDED.unread_admin_count,
         unread_client_count = chats.unread_client_count + EXCLUDED.unread_client_count
       RETURNING *`,
      [client.id, client.display_name, text, unseen && !fromStaff ? 1 : 0, unseen && fromStaff ? 1 : 0]);
    const m = await db.query(
      `INSERT INTO messages (client_id, sender_id, sender_role, topic, text, sent_at, delivered_at, is_read, read_at, call_id)
       VALUES ($1, $2, $3, 'general', $4, $5, $5, $6, CASE WHEN $6 THEN $5::timestamptz END, $7) RETURNING *`,
      [client.id, row.caller_id, callerRole, text, c.rows[0].last_message_time, !unseen, row.id]);
    return { chat: c.rows[0], message: m.rows[0] };
  });
  const msg = {
    id: message.id, senderId: message.sender_id, senderName: row.caller_name, senderRole: message.sender_role,
    topic: 'general', text: message.text, imageUrl: null, timestamp: message.sent_at,
    deliveredAt: message.delivered_at, readAt: message.read_at ?? null, isRead: message.is_read,
    status: message.is_read ? 'read' : 'delivered', callId: row.id,
  };
  emitToChat(client.id, 'message:new', { clientId: client.id, message: msg }, client.trainer_id);
  emitToChat(client.id, 'chat:updated', {
    chat: {
      id: chat.client_id, clientId: chat.client_id, clientName: chat.client_name, lastMessage: chat.last_message,
      lastMessageTime: chat.last_message_time, unreadAdminCount: chat.unread_admin_count, unreadClientCount: chat.unread_client_count,
    },
  }, client.trainer_id);
}

/** Everything that happens once a call is over (status already saved). */
async function afterFinished(row) {
  emitCall('call:update', row);
  void closeRoom(roomName(row.id)).catch(() => {});
  await addChatLine(row).catch((err) => console.error('call chat line failed', err.message));
  if (['missed', 'canceled', 'busy'].includes(row.status) && row.callee_id) {
    const { rows } = await query('SELECT role FROM users WHERE id = $1', [row.callee_id]);
    const link = rows[0]?.role === 'client' ? '/chat/me' : `/chat/${row.client_id}`;
    await createNotification({
      userId: row.callee_id,
      type: 'missed_call',
      title: `Missed call from ${row.caller_name}`,
      body: 'Tap to call back or send a message.',
      link,
      meta: { callId: row.id, clientId: row.client_id },
      dedupKey: `missed_call:${row.id}`,
    }).catch(() => {});
  }
}

/**
 * Moves a call to a finished status, only if it is still in one of `from`
 * (so two things finishing the same call at once can't both win).
 */
async function finish(callId, from, status, endedBy = null) {
  const { rows } = await query(
    `UPDATE calls SET status = $3, ended_at = now(), ended_by = $4,
       duration_seconds = CASE WHEN answered_at IS NOT NULL
         THEN GREATEST(0, EXTRACT(EPOCH FROM (now() - answered_at))::int) END
     WHERE id = $1 AND status = ANY($2::text[]) RETURNING *`,
    [callId, from, status, endedBy]);
  if (!rows[0]) return null;
  await afterFinished(rows[0]);
  return rows[0];
}

// Rings for RING_SECONDS, then counts as missed (also checked by the sweeper,
// so a server restart can't leave a call ringing forever).
const ringTimers = new Map();
function startRingTimer(callId) {
  const t = setTimeout(() => {
    ringTimers.delete(callId);
    void finish(callId, ['ringing'], 'missed').catch(() => {});
  }, RING_SECONDS * 1000);
  t.unref?.();
  ringTimers.set(callId, t);
}
function stopRingTimer(callId) {
  const t = ringTimers.get(callId);
  if (t) clearTimeout(t);
  ringTimers.delete(callId);
}

/** Closes calls nobody answered and calls whose phones went quiet. */
export async function sweepCalls() {
  const { rows: ringing } = await query(
    `SELECT id FROM calls WHERE status = 'ringing' AND created_at < now() - make_interval(secs => $1)`, [RING_SECONDS + 5]);
  for (const r of ringing) await finish(r.id, ['ringing'], 'missed').catch(() => {});
  const { rows: quiet } = await query(
    `SELECT id FROM calls WHERE status = 'active' AND (
       COALESCE(heartbeat_at, answered_at) < now() - make_interval(secs => $1)
       OR answered_at < now() - make_interval(secs => $2))`, [HEARTBEAT_GRACE_SECONDS, MAX_CALL_SECONDS]);
  for (const r of quiet) {
    // Talk time counts up to the last "still on the call" signal.
    const { rows } = await query(
      `UPDATE calls SET status = 'ended', ended_at = now(),
         duration_seconds = GREATEST(0, EXTRACT(EPOCH FROM (LEAST(COALESCE(heartbeat_at, answered_at), answered_at + make_interval(secs => $2)) - answered_at))::int)
       WHERE id = $1 AND status = 'active' RETURNING *`, [r.id, MAX_CALL_SECONDS]);
    if (rows[0]) await afterFinished(rows[0]).catch(() => {});
  }
}

export function startCallSweeper(intervalMs = 15_000) {
  const t = setInterval(() => { void sweepCalls().catch(() => {}); }, intervalMs);
  t.unref?.();
  void sweepCalls().catch(() => {});
  return () => clearInterval(t);
}

async function loadCallFor(req) {
  const { rows } = await query('SELECT * FROM calls WHERE id = $1', [req.params.id]);
  const row = rows[0];
  if (!row) throw notFound('Call not found.', 'call_not_found');
  if (row.caller_id !== req.user.id && row.callee_id !== req.user.id) throw forbidden();
  return row;
}

// ── Chat-level routes (mounted in chats.js after its access check) ───────────

/** POST /api/chats/:clientId/calls — req.chatClient is set by the chat access check. */
export async function startCall(req, res) {
  if (!config.livekit.enabled) throw notConfigured();
  const client = req.chatClient;
  const caller = req.user;

  // Who rings: a user rings their trainer; staff ring the user.
  let calleeId;
  if (caller.role === 'client') {
    if (!client.trainer_id) throw badRequest('You do not have a coach yet, so there is no one to call.', 'no_coach');
    calleeId = client.trainer_id;
  } else {
    calleeId = client.id;
  }
  if (calleeId === caller.id) throw badRequest('You cannot call yourself.', 'self_call');
  const { rows: calleeRows } = await query('SELECT id, display_name, is_archived FROM users WHERE id = $1', [calleeId]);
  const callee = calleeRows[0];
  if (!callee || callee.is_archived) throw badRequest('This person cannot receive calls right now.', 'callee_unavailable');

  // Starting a new call closes any old call this person left open (e.g. the app was closed mid-call).
  const { rows: mine } = await query(
    `SELECT id, status, caller_id FROM calls WHERE status = ANY($2::text[]) AND (caller_id = $1 OR callee_id = $1)`, [caller.id, OPEN]);
  for (const c of mine) {
    stopRingTimer(c.id);
    const status = c.status === 'active' ? 'ended' : c.caller_id === caller.id ? 'canceled' : 'declined';
    await finish(c.id, [c.status], status, caller.id);
  }

  const { rows: busyRows } = await query(
    `SELECT 1 FROM calls WHERE status = ANY($2::text[]) AND (caller_id = $1 OR callee_id = $1) LIMIT 1`, [calleeId, OPEN]);
  const busy = busyRows.length > 0;

  const { rows } = await query(
    `INSERT INTO calls (client_id, caller_id, callee_id, caller_name, callee_name, status, ended_at)
     VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $6 = 'busy' THEN now() END) RETURNING *`,
    [client.id, caller.id, calleeId, caller.display_name || 'ShamFit user', callee.display_name || 'ShamFit user', busy ? 'busy' : 'ringing']);
  const row = rows[0];

  if (busy) {
    await afterFinished(row);
    return res.status(201).json({ call: toCall(row, caller.id), media: null });
  }

  // The caller joins the voice room straight away (so the call connects the
  // moment the other person answers); the receiver's devices start ringing.
  const media = await mediaFor(row, caller);
  startRingTimer(row.id);
  emitToUser(calleeId, 'call:incoming', { call: toCall(row, calleeId) });
  sendCallPush(calleeId, {
    title: `${row.caller_name} is calling`,
    body: 'ShamFit voice call · Tap to answer',
    data: { type: 'incoming_call', callId: row.id, link: `/call/${row.id}`, callerName: row.caller_name },
    ttlSeconds: RING_SECONDS,
  });
  res.status(201).json({ call: toCall(row, caller.id), media });
}

/** GET /api/chats/:clientId/calls */
export async function listChatCalls(req, res) {
  const limit = req.query.limit === undefined ? 50 : v.number(Number(req.query.limit), 'limit', { min: 1, max: 200, integer: true });
  const { rows } = await query('SELECT * FROM calls WHERE client_id = $1 ORDER BY created_at DESC LIMIT $2', [req.chatClient.id, limit]);
  res.json({ calls: rows.map((r) => toCall(r, req.user.id)) });
}

// ── Call routes ─────────────────────────────────────────────────────────────

callsRouter.get('/current', async (req, res) => {
  const { rows } = await query(
    `SELECT * FROM calls WHERE (status = 'active' AND (caller_id = $1 OR callee_id = $1))
        OR (status = 'ringing' AND (callee_id = $1 OR caller_id = $1))
     ORDER BY created_at DESC LIMIT 1`, [req.user.id]);
  res.json({ call: rows[0] ? toCall(rows[0], req.user.id) : null });
});

callsRouter.get('/:id', async (req, res) => {
  const row = await loadCallFor(req);
  res.json({ call: toCall(row, req.user.id) });
});

callsRouter.post('/:id/accept', async (req, res) => {
  const row = await loadCallFor(req);
  if (row.callee_id !== req.user.id) throw forbidden('Only the person being called can answer.');
  const { rows } = await query(
    `UPDATE calls SET status = 'active', answered_at = now(), heartbeat_at = now()
     WHERE id = $1 AND status = 'ringing' RETURNING *`, [row.id]);
  if (!rows[0]) {
    const { rows: cur } = await query('SELECT * FROM calls WHERE id = $1', [row.id]);
    throw conflict('This call has already ended.', 'call_over', { call: toCall(cur[0], req.user.id) });
  }
  stopRingTimer(row.id);
  const media = await mediaFor(rows[0], req.user);
  emitCall('call:update', rows[0]); // stops the ringing on the receiver's other devices too
  res.json({ call: toCall(rows[0], req.user.id), media });
});

callsRouter.post('/:id/decline', async (req, res) => {
  const row = await loadCallFor(req);
  if (row.callee_id !== req.user.id) throw forbidden('Only the person being called can reject.');
  stopRingTimer(row.id);
  const done = await finish(row.id, ['ringing'], 'declined', req.user.id);
  const { rows } = await query('SELECT * FROM calls WHERE id = $1', [row.id]);
  res.json({ call: toCall(done ?? rows[0], req.user.id) });
});

callsRouter.post('/:id/end', async (req, res) => {
  const row = await loadCallFor(req);
  const reason = req.body?.reason === undefined ? 'hangup' : v.oneOf(req.body.reason, 'reason', ['hangup', 'failed']);
  let done = null;
  if (row.status === 'ringing') {
    stopRingTimer(row.id);
    const status = reason === 'failed' ? 'failed' : row.caller_id === req.user.id ? 'canceled' : 'declined';
    done = await finish(row.id, ['ringing'], status, req.user.id);
  } else if (row.status === 'active') {
    done = await finish(row.id, ['active'], reason === 'failed' && !row.answered_at ? 'failed' : 'ended', req.user.id);
  }
  const { rows } = await query('SELECT * FROM calls WHERE id = $1', [row.id]);
  res.json({ call: toCall(done ?? rows[0], req.user.id) });
});

callsRouter.post('/:id/join', async (req, res) => {
  const row = await loadCallFor(req);
  const mayJoin = row.status === 'active' || (row.status === 'ringing' && row.caller_id === req.user.id);
  if (!mayJoin) throw conflict('This call has already ended.', 'call_over', { call: toCall(row, req.user.id) });
  res.json({ call: toCall(row, req.user.id), media: await mediaFor(row, req.user) });
});

callsRouter.post('/:id/heartbeat', async (req, res) => {
  const row = await loadCallFor(req);
  if (row.status === 'active') await query('UPDATE calls SET heartbeat_at = now() WHERE id = $1', [row.id]);
  res.json({ call: toCall(row, req.user.id) });
});
