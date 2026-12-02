// End-to-end checks for chat (REST + live Socket.IO events) and uploads.
// Creates temporary accounts and files and removes them afterwards.
// Creates its own temporary admin account.
//
//   npm run test:chat

import http from 'node:http';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { io as connect } from 'socket.io-client';
import { createApp } from '../src/app.js';
import { attachRealtime, closeRealtime } from '../src/realtime.js';
import { query, closePool } from '../src/db.js';
import { createTestUser, TEST_PASSWORD } from './lib/test-users.js';
import { config } from '../src/config.js';

const TAG = `autotest-${Date.now()}`;
let base;
let passed = 0;
let failed = 0;
const sockets = [];
const uploadedUrls = [];

async function api(method, p, { body, token, form } = {}) {
  const res = await fetch(base + p, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: form ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}

function check(name, condition, detail) {
  if (condition) {
    passed++;
    console.log(`  PASS  ${name}`);
  } else {
    failed++;
    console.log(`  FAIL  ${name}${detail !== undefined ? `  → ${JSON.stringify(detail)}` : ''}`);
  }
}

// A ready-to-use User account. (Sign-up now waits for admin approval, so test
// users are created directly instead of through POST /api/auth/register.)
async function register(label) {
  const row = await createTestUser(TAG, 'client', { name: `${TAG} ${label}` });
  const r = await api('POST', '/api/auth/login', { body: { email: row.email, password: TEST_PASSWORD } });
  if (r.status !== 200) throw new Error(`could not create ${label}`);
  return { id: r.data.user.uid, token: r.data.token };
}

/** Connects a socket and records every event it receives. */
function openSocket(token) {
  return new Promise((resolve, reject) => {
    const s = connect(base, { auth: { token }, transports: ['websocket'], reconnection: false });
    s.events = [];
    s.onAny((event, payload) => s.events.push({ event, payload }));
    s.once('connect', () => resolve(s));
    s.once('connect_error', (err) => reject(err));
    sockets.push(s);
  });
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function fileForm(bytes, name) {
  const form = new FormData();
  form.append('file', new Blob([bytes]), name);
  return form;
}

// 1×1 transparent PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
// Minimal MP4 header ("ftyp" box)
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(16)]);

async function run() {
  const adminUser = await createTestUser(TAG, 'admin');
  const adminLogin = await api('POST', '/api/auth/login', { body: { email: adminUser.email, password: TEST_PASSWORD } });
  const admin = { id: adminLogin.data.user.uid, token: adminLogin.data.token };
  const clientA = await register('clientA');
  const clientB = await register('clientB');

  // ── Live connection ──────────────────────────────────────────────────────
  console.log('Live connection (Socket.IO)');
  const sockA = await openSocket(clientA.token);
  const sockB = await openSocket(clientB.token);
  const sockAdmin = await openSocket(admin.token);
  check('client and admin connect with their login token', sockA.connected && sockAdmin.connected);
  let rejected = false;
  try { await openSocket('not-a-token'); } catch { rejected = true; }
  check('connection without a valid token is refused', rejected);

  // ── Messages ─────────────────────────────────────────────────────────────
  console.log('Chat messages');
  const m1 = await api('POST', '/api/chats/me/messages', { token: clientA.token, body: { text: 'Hi coach!' } });
  check('client sends a message', m1.status === 201 && m1.data.message.senderRole === 'client', m1);
  check('admin unread count = 1', m1.data?.chat?.unreadAdminCount === 1);
  await wait(300);
  check('admin receives it live', sockAdmin.events.some((e) => e.event === 'message:new' && e.payload.message.text === 'Hi coach!'));
  check('client A receives own message event', sockA.events.some((e) => e.event === 'message:new'));
  check('client B receives nothing from A\'s chat (private)', sockB.events.length === 0, sockB.events);

  const r1 = await api('POST', `/api/chats/${clientA.id}/messages`, { token: admin.token, body: { text: 'Welcome!' } });
  check('admin replies', r1.status === 201 && r1.data.message.senderRole === 'admin' && r1.data.chat.unreadClientCount === 1, r1);
  await wait(300);
  check('client A receives reply live', sockA.events.some((e) => e.event === 'message:new' && e.payload.message.text === 'Welcome!'));

  const msgs = await api('GET', '/api/chats/me/messages', { token: clientA.token });
  check('history newest first', msgs.data?.messages?.map((m) => m.text).join('|') === 'Welcome!|Hi coach!', msgs.data);
  const page = await api('GET', `/api/chats/me/messages?limit=1&before=${encodeURIComponent(msgs.data.messages[0].timestamp)}`, { token: clientA.token });
  check('older messages page (before + limit)', page.data?.messages?.length === 1 && page.data.messages[0].text === 'Hi coach!', page.data);

  check('client unread count = 1', (await api('GET', '/api/chats/unread-count', { token: clientA.token })).data?.unread === 1);
  check('admin total unread = 1', (await api('GET', '/api/chats/unread-count', { token: admin.token })).data?.unread >= 1);
  const read = await api('POST', '/api/chats/me/read', { token: clientA.token });
  check('client marks as read → own unread 0, admin unread unchanged',
    read.data?.chat?.unreadClientCount === 0 && read.data.chat.unreadAdminCount === 1, read.data);
  const adminRead = await api('POST', `/api/chats/${clientA.id}/read`, { token: admin.token });
  check('admin marks as read → admin unread 0', adminRead.data?.chat?.unreadAdminCount === 0);
  const after = await api('GET', '/api/chats/me/messages', { token: clientA.token });
  check('messages flagged as read', after.data.messages.every((m) => m.isRead));

  const list = await api('GET', '/api/chats', { token: admin.token });
  check('admin chat list shows the conversation',
    list.data?.chats?.some((c) => c.clientId === clientA.id && c.lastMessage === 'Welcome!' && c.clientName === `${TAG} clientA`), list.data);

  // ── Message actions: react (double-tap 👍), edit, unsend ───────────────────
  console.log('Message actions (react, edit, unsend)');
  const welcomeId = r1.data.message.id;
  sockA.events.length = 0; sockAdmin.events.length = 0;
  const react = await api('PUT', `/api/chats/me/messages/${welcomeId}/reaction`, { token: clientA.token, body: { emoji: '👍' } });
  check('client reacts 👍 to the admin\'s message',
    react.status === 200 && react.data.message.reactions.length === 1 && react.data.message.reactions[0].emoji === '👍'
      && react.data.message.reactions[0].userId === clientA.id, react.data);
  await wait(200);
  check('the admin sees the reaction live', sockAdmin.events.some((e) => e.event === 'message:updated' && e.payload.message.id === welcomeId
    && e.payload.message.reactions.length === 1));
  const withReaction = await api('GET', '/api/chats/me/messages', { token: clientA.token });
  check('reactions come with the message history', withReaction.data.messages.find((m) => m.id === welcomeId)?.reactions?.[0]?.emoji === '👍');
  const unreact = await api('PUT', `/api/chats/me/messages/${welcomeId}/reaction`, { token: clientA.token, body: { emoji: null } });
  check('double-tap again removes the reaction', unreact.data?.message?.reactions?.length === 0, unreact.data);
  check('unknown reaction emoji → 400', (await api('PUT', `/api/chats/me/messages/${welcomeId}/reaction`, { token: clientA.token, body: { emoji: '💩' } })).status === 400);
  check('another user cannot react in this chat → 403',
    (await api('PUT', `/api/chats/${clientA.id}/messages/${welcomeId}/reaction`, { token: clientB.token, body: { emoji: '👍' } })).status === 403);

  const typo = await api('POST', '/api/chats/me/messages', { token: clientA.token, body: { text: 'See you tomorow' } });
  const typoId = typo.data.message.id;
  check('only the sender can edit (admin → 403)',
    (await api('PATCH', `/api/chats/${clientA.id}/messages/${typoId}`, { token: admin.token, body: { text: 'hacked' } })).status === 403);
  const edited = await api('PATCH', `/api/chats/me/messages/${typoId}`, { token: clientA.token, body: { text: 'See you tomorrow' } });
  check('sender edits the text → "Edited"', edited.status === 200 && edited.data.message.text === 'See you tomorrow' && !!edited.data.message.editedAt, edited.data);
  await wait(200);
  check('the admin sees the edit live', sockAdmin.events.some((e) => e.event === 'message:updated' && e.payload.message.text === 'See you tomorrow'));
  check('chat list preview shows the edited text',
    (await api('GET', '/api/chats', { token: admin.token })).data?.chats?.some((c) => c.clientId === clientA.id && c.lastMessage === 'See you tomorrow'));
  check('empty edit → 400', (await api('PATCH', `/api/chats/me/messages/${typoId}`, { token: clientA.token, body: { text: '  ' } })).status === 400);
  await query(`UPDATE messages SET sent_at = now() - interval '20 minutes' WHERE id = $1`, [typoId]);
  const late = await api('PATCH', `/api/chats/me/messages/${typoId}`, { token: clientA.token, body: { text: 'too late' } });
  check('editing after 15 minutes → 400 edit_window_over', late.status === 400 && late.data?.code === 'edit_window_over', late.data);

  const oops = await api('POST', '/api/chats/me/messages', { token: clientA.token, body: { text: 'Oops wrong chat' } });
  const oopsId = oops.data.message.id;
  const unreadBefore = (await api('GET', `/api/chats/${clientA.id}`, { token: admin.token })).data.chat.unreadAdminCount;
  check('only the sender can unsend (admin → 403)',
    (await api('DELETE', `/api/chats/${clientA.id}/messages/${oopsId}`, { token: admin.token })).status === 403);
  const unsend = await api('DELETE', `/api/chats/me/messages/${oopsId}`, { token: clientA.token });
  check('sender unsends → gone for both people', unsend.status === 200
    && !(await api('GET', `/api/chats/${clientA.id}/messages`, { token: admin.token })).data.messages.some((m) => m.id === oopsId), unsend.data);
  check('unsent unread message is taken off the unread count', unsend.data.chat.unreadAdminCount === unreadBefore - 1, [unreadBefore, unsend.data.chat]);
  // ("See you tomorrow" was moved 20 minutes back above, so "Welcome!" is now the latest one.)
  check('chat list preview falls back to the latest remaining message', unsend.data.chat.lastMessage === 'Welcome!', unsend.data.chat);
  await wait(200);
  check('the admin\'s screen removes it live', sockAdmin.events.some((e) => e.event === 'message:deleted' && e.payload.messageId === oopsId));
  check('unsending again → 404', (await api('DELETE', `/api/chats/me/messages/${oopsId}`, { token: clientA.token })).status === 404);

  // Unsending a photo removes the file from the server too.
  const pic = await api('POST', '/api/uploads/chat-image', { token: clientA.token, form: fileForm(PNG, 'oops.png') });
  const picMsg = await api('POST', '/api/chats/me/messages', { token: clientA.token, body: { imageUrl: pic.data.url } });
  const picPath = new URL(pic.data.url).pathname;
  check('photo is online before unsending', (await fetch(`${base}${picPath}`)).status === 200);
  check('photos cannot be edited → 400',
    (await api('PATCH', `/api/chats/me/messages/${picMsg.data.message.id}`, { token: clientA.token, body: { text: 'x' } })).status === 400);
  await api('DELETE', `/api/chats/me/messages/${picMsg.data.message.id}`, { token: clientA.token });
  await wait(200);
  check('unsent photo file is deleted from the server', (await fetch(`${base}${picPath}`)).status === 404);

  // Clear chat: hides everything up to now for that person only.
  const beforeClear = (await api('GET', '/api/chats/me/messages', { token: clientA.token })).data.messages.length;
  const cleared = await api('POST', '/api/chats/me/clear', { token: clientA.token });
  check('user clears the chat', cleared.status === 200 && !!cleared.data.clearedAt && beforeClear > 0, cleared.data);
  check('the user now sees an empty chat', (await api('GET', '/api/chats/me/messages', { token: clientA.token })).data.messages.length === 0);
  check('the admin still sees all messages',
    (await api('GET', `/api/chats/${clientA.id}/messages`, { token: admin.token })).data.messages.length === beforeClear);
  await wait(20);
  await api('POST', `/api/chats/${clientA.id}/messages`, { token: admin.token, body: { text: 'After the clear' } });
  const afterClear = (await api('GET', '/api/chats/me/messages', { token: clientA.token })).data.messages;
  check('new messages after clearing still appear', afterClear.length === 1 && afterClear[0].text === 'After the clear', afterClear);
  check('another user cannot clear this chat', (await api('POST', `/api/chats/${clientA.id}/clear`, { token: clientB.token })).status === 403);

  // ── Chat access rules ────────────────────────────────────────────────────
  console.log('Chat access rules');
  check('client B cannot read A\'s messages → 403',
    (await api('GET', `/api/chats/${clientA.id}/messages`, { token: clientB.token })).status === 403);
  check('client B cannot post into A\'s chat → 403',
    (await api('POST', `/api/chats/${clientA.id}/messages`, { token: clientB.token, body: { text: 'x' } })).status === 403);
  check('client cannot list all chats → 403', (await api('GET', '/api/chats', { token: clientA.token })).status === 403);
  check('empty message → 400',
    (await api('POST', '/api/chats/me/messages', { token: clientA.token, body: { text: '' } })).status === 400);
  check('admin chat with a non-client → 400',
    (await api('GET', `/api/chats/${admin.id}/messages`, { token: admin.token })).status === 400);

  // ── Uploads ──────────────────────────────────────────────────────────────
  console.log('Uploads');
  const img = await api('POST', '/api/uploads/chat-image', { token: clientA.token, form: fileForm(PNG, 'photo.png') });
  check('client uploads a chat image', img.status === 201 && img.data.type === 'image' && img.data.url.endsWith('.png'), img);
  if (img.data?.url) uploadedUrls.push(img.data.url);
  const served = await fetch(img.data.url);
  check('uploaded image is served back', served.status === 200 && served.headers.get('content-type') === 'image/png');

  const withImage = await api('POST', '/api/chats/me/messages', { token: clientA.token, body: { imageUrl: img.data.url } });
  check('image-only message shows "📷 Image" in chat list', withImage.data?.chat?.lastMessage === '📷 Image', withImage.data);

  const fake = await api('POST', '/api/uploads/chat-image', {
    token: clientA.token, form: fileForm(Buffer.from('<script>alert(1)</script>'), 'evil.png'),
  });
  check('fake image (script renamed .png) rejected → 400', fake.status === 400, fake);
  check('video as chat image rejected → 400',
    (await api('POST', '/api/uploads/chat-image', { token: clientA.token, form: fileForm(MP4, 'clip.png') })).status === 400);
  check('no file → 400', (await api('POST', '/api/uploads/chat-image', { token: clientA.token, form: new FormData() })).status === 400);
  check('upload without login → 401', (await api('POST', '/api/uploads/chat-image', { form: fileForm(PNG, 'a.png') })).status === 401);
  check('client cannot upload library media → 403',
    (await api('POST', '/api/uploads/media', { token: clientA.token, form: fileForm(MP4, 'v.mp4') })).status === 403);

  const vid = await api('POST', '/api/uploads/media?kind=media', { token: admin.token, form: fileForm(MP4, 'workout.mp4') });
  check('admin uploads a library video', vid.status === 201 && vid.data.type === 'video' && vid.data.url.includes('/media_library/'), vid);
  if (vid.data?.url) uploadedUrls.push(vid.data.url);
  const exImg = await api('POST', '/api/uploads/media?kind=exercises', { token: admin.token, form: fileForm(PNG, 'squat.png') });
  check('admin uploads an exercise image', exImg.status === 201 && exImg.data.url.includes('/exercises/'), exImg);
  if (exImg.data?.url) uploadedUrls.push(exImg.data.url);

  check('missing file URL → 404', (await fetch(`${base}/uploads/chat_images/nope.png`)).status === 404);
  check('temp folder is never served', (await fetch(`${base}/uploads/.tmp/anything`)).status === 404);

  // ── Real-time typing, offline persistence, delivery & read ticks ─────────
  console.log('Real-time typing & WhatsApp delivery/read status');
  const t1Row = await createTestUser(TAG, 'trainer', { managedBy: admin.id, name: 'Coach Live' });
  const t2Row = await createTestUser(TAG, 'trainer', { managedBy: admin.id, name: 'Other Coach' });
  const t1 = (await api('POST', '/api/auth/login', { body: { email: t1Row.email, password: TEST_PASSWORD } })).data;
  const t2 = (await api('POST', '/api/auth/login', { body: { email: t2Row.email, password: TEST_PASSWORD } })).data;
  const uOffline = await register('offlineUser');
  const uOnline = await register('onlineUser');
  await query('UPDATE users SET trainer_id = $1 WHERE id IN ($2, $3)', [t1.user.uid, uOffline.id, uOnline.id]);

  // 1) Trainer sends while User is offline/logged out → persisted as 'sent' (single grey tick)
  const sockT1 = await openSocket(t1.token);
  const offSend = await api('POST', `/api/chats/${uOffline.id}/messages`, {
    token: t1.token, body: { text: 'Missed message while offline' },
  });
  check('message to offline user starts as single-tick sent (deliveredAt null)',
    offSend.status === 201 && offSend.data.message.status === 'sent'
      && offSend.data.message.deliveredAt === null && !offSend.data.message.isRead, offSend.data?.message);

  // 2) User logs back in & connects → message marked delivered, sender gets messages:delivered, user catches up
  const sockUOff = await openSocket(uOffline.token);
  await wait(150);
  check('sender receives messages:delivered when offline user reconnects',
    sockT1.events.some((e) => e.event === 'messages:delivered'
      && e.payload.clientId === uOffline.id
      && e.payload.messageIds.includes(offSend.data.message.id)), sockT1.events);
  const synced = await api('GET', '/api/chats/me/messages', { token: uOffline.token });
  check('reconnected user sees missed offline message with delivered status',
    synced.data?.messages?.some((m) => m.id === offSend.data.message.id && m.status === 'delivered'), synced.data);

  // 3) User sends while Trainer is logged out/offline → single grey tick until trainer connects
  sockT1.close();
  await wait(80);
  const sockUOn = await openSocket(uOnline.token);
  const uOffSend = await api('POST', '/api/chats/me/messages', {
    token: uOnline.token, body: { text: 'Coach, missed while you logged out!' },
  });
  check('message to logged-out trainer starts as sent (deliveredAt null)',
    uOffSend.status === 201 && uOffSend.data.message.status === 'sent' && uOffSend.data.message.deliveredAt === null,
    uOffSend.data?.message);

  const sockT1Back = await openSocket(t1.token);
  await wait(150);
  check('user receives messages:delivered when trainer logs back in',
    sockUOn.events.some((e) => e.event === 'messages:delivered'
      && e.payload.messageIds.includes(uOffSend.data.message.id)), sockUOn.events);

  // 4) Live instant delivery (double grey ticks) + blue read ticks
  const instantMsg = await api('POST', '/api/chats/me/messages', {
    token: uOnline.token, body: { text: 'Live while both online' },
  });
  check('message sent while receiver is online is delivered immediately (double grey ticks)',
    instantMsg.status === 201 && instantMsg.data.message.status === 'delivered'
      && !!instantMsg.data.message.deliveredAt && !instantMsg.data.message.isRead, instantMsg.data?.message);

  await api('POST', `/api/chats/${uOnline.id}/read`, { token: t1.token });
  await wait(150);
  check('sender receives messages:read (double blue ticks) when receiver reads',
    sockUOn.events.some((e) => e.event === 'messages:read'
      && e.payload.clientId === uOnline.id
      && e.payload.messageIds.includes(instantMsg.data.message.id)), sockUOn.events);
  const afterReadMsgs = await api('GET', '/api/chats/me/messages', { token: uOnline.token });
  check('messages now show status === read',
    afterReadMsgs.data?.messages?.every((m) => m.status === 'read' && m.isRead && !!m.readAt), afterReadMsgs.data);

  // 5) Real-time Typing... indicator & strict trainer isolation
  const sockT2 = await openSocket(t2.token);
  sockUOn.emit('typing:start', { clientId: 'me' });
  await wait(120);
  check('assigned trainer receives live typing:start update',
    sockT1Back.events.some((e) => e.event === 'typing:update' && e.payload.clientId === uOnline.id && e.payload.isTyping === true),
    sockT1Back.events);
  check('other trainer never receives typing events for unassigned user',
    !sockT2.events.some((e) => e.event === 'typing:update' && e.payload.clientId === uOnline.id), sockT2.events);

  sockUOn.emit('typing:stop', { clientId: 'me' });
  await wait(120);
  check('assigned trainer receives typing:stop update',
    sockT1Back.events.some((e) => e.event === 'typing:update' && e.payload.clientId === uOnline.id && e.payload.isTyping === false),
    sockT1Back.events);

  sockT2.emit('typing:start', { clientId: uOnline.id });
  await wait(100);
  check('unassigned trainer cannot send typing events into another trainer chat',
    !sockUOn.events.some((e) => e.event === 'typing:update' && e.payload.userId === t2.user.uid), sockUOn.events);

  // 6) Real-time Online presence in chat metadata and Socket.IO
  const metaOnline = await api('GET', `/api/chats/${uOnline.id}`, { token: t1.token });
  const metaForClient = await api('GET', '/api/chats/me', { token: uOnline.token });
  check('chat metadata shows otherOnline = true when both connected',
    metaOnline.data?.chat?.otherOnline === true && metaForClient.data?.chat?.otherOnline === true,
    { metaOnline: metaOnline.data?.chat, metaForClient: metaForClient.data?.chat });

  // 7) Privacy: the chat never sends anyone's phone number (calls are in-app)
  await api('PATCH', '/api/users/me', { token: t1.token, body: { whatsapp: '+91 98765 11111' } });
  await api('PATCH', '/api/users/me', { token: uOnline.token, body: { whatsapp: '+91 98765 22222' } });
  const chatForClient = await api('GET', '/api/chats/me', { token: uOnline.token });
  const chatForTrainer = await api('GET', `/api/chats/${uOnline.id}`, { token: t1.token });
  check('chat info contains no phone numbers (either side)',
    !/98765/.test(JSON.stringify(chatForClient.data)) && !/98765/.test(JSON.stringify(chatForTrainer.data)),
    { client: chatForClient.data, trainer: chatForTrainer.data });
  sockUOn.close();
  await wait(100);
  check('assigned trainer receives presence:update online=false when user disconnects',
    sockT1Back.events.some((e) => e.event === 'presence:update' && e.payload.clientId === uOnline.id && e.payload.online === false),
    sockT1Back.events);

  // ── Deactivation ends live sessions ───────────────────────────────────────
  console.log('Account deactivation');
  const trainerUser = await createTestUser(TAG, 'trainer', { managedBy: admin.id });
  const trainerLogin = await api('POST', '/api/auth/login', { body: { email: trainerUser.email, password: TEST_PASSWORD } });
  const sockTrainer = await openSocket(trainerLogin.data.token);

  await api('PATCH', `/api/users/${clientB.id}`, { token: admin.token, body: { isArchived: true } });
  await api('PATCH', `/api/users/${trainerLogin.data.user.uid}`, { token: admin.token, body: { isArchived: true } });
  await wait(80);

  check('deactivated user socket notified and disconnected',
    sockB.events.some((e) => e.event === 'account:deactivated') && !sockB.connected, sockB.events);
  check('deactivated trainer socket notified and disconnected',
    sockTrainer.events.some((e) => e.event === 'account:deactivated') && !sockTrainer.connected, sockTrainer.events);
  const clientMe = await api('GET', '/api/auth/me', { token: clientB.token });
  const trainerMe = await api('GET', '/api/auth/me', { token: trainerLogin.data.token });
  check('deactivated user /me → 403 account_archived',
    clientMe.status === 403 && clientMe.data?.code === 'account_archived', clientMe);
  check('deactivated trainer /me → 403 account_archived',
    trainerMe.status === 403 && trainerMe.data?.code === 'account_archived', trainerMe);
}

const server = http.createServer(createApp());
attachRealtime(server);
await new Promise((resolve) => server.listen(0, resolve));
base = `http://127.0.0.1:${server.address().port}`;

try {
  await run();
} catch (err) {
  failed++;
  console.error(`Test run crashed: ${err.stack}`);
} finally {
  sockets.forEach((s) => s.close());
  for (const url of uploadedUrls) {
    const rel = new URL(url).pathname.replace(/^\/uploads\//, '');
    await rm(path.join(config.uploadDir, rel), { force: true });
  }
  await query('DELETE FROM users WHERE email LIKE $1', [`${TAG}%`]); // also removes their chats/messages
  await closeRealtime();
  server.close();
  await closePool();
  console.log(`\n${passed} passed, ${failed} failed (temporary test data and files removed)`);
  process.exitCode = failed > 0 ? 1 : 0;
}
