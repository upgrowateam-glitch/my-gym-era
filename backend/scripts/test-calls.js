// End-to-end checks for in-app voice calls (REST + live Socket.IO events).
// No real LiveKit server is needed: we only check the join passes it would
// accept, and we record (instead of sending) room closes and push messages.
// Creates temporary accounts and removes them afterwards.
//
//   node scripts/test-calls.js

process.env.LIVEKIT_URL = 'wss://test.invalid';
process.env.LIVEKIT_API_KEY = 'test-key';
process.env.LIVEKIT_API_SECRET = 'test-secret-that-is-long-enough-1234567890';
process.env.CALL_RING_SECONDS = '2';

const http = await import('node:http');
const { io: connect } = await import('socket.io-client');
const { createApp } = await import('../src/app.js');
const { attachRealtime, closeRealtime } = await import('../src/realtime.js');
const { query, closePool } = await import('../src/db.js');
const { createTestUser, TEST_PASSWORD } = await import('./lib/test-users.js');
const { config } = await import('../src/config.js');
const { setPushSender } = await import('../src/notifications.js');
const { setCallRoomCloser, sweepCalls } = await import('../src/routes/calls.js');

const TAG = `autotest-calls-${Date.now()}`;
let base;
let passed = 0;
let failed = 0;
const sockets = [];
const pushes = [];
const closedRooms = [];
setPushSender(async (msgs) => { pushes.push(...msgs); return msgs.map(() => ({ status: 'ok' })); });
setCallRoomCloser(async (name) => { closedRooms.push(name); });

async function api(method, p, { body, token } = {}) {
  const res = await fetch(base + p, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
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

async function login(row) {
  const r = await api('POST', '/api/auth/login', { body: { email: row.email, password: TEST_PASSWORD } });
  return { id: r.data.user.uid, token: r.data.token };
}

function openSocket(token) {
  return new Promise((resolve, reject) => {
    const s = connect(base, { auth: { token }, transports: ['websocket'], reconnection: false });
    s.events = [];
    s.onAny((event, payload) => s.events.push({ event, payload }));
    s.once('connect', () => resolve(s));
    s.once('connect_error', reject);
    sockets.push(s);
  });
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const jwtPayload = (t) => JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString());
const got = (sock, event, fn) => sock.events.some((e) => e.event === event && fn(e.payload));

async function lastChatLine(clientId, token) {
  const r = await api('GET', `/api/chats/${clientId}/messages?limit=5`, { token });
  return r.data?.messages?.find((m) => m.callId);
}

async function run() {
  const admin = await login(await createTestUser(TAG, 'admin'));
  const trainer = await login(await createTestUser(TAG, 'trainer', { managedBy: admin.id, name: 'Farhan' }));
  const other = await login(await createTestUser(TAG, 'trainer', { managedBy: admin.id, name: 'Other Coach' }));
  const user = await login(await createTestUser(TAG, 'client', { name: 'Akshaya' }));
  const user2 = await login(await createTestUser(TAG, 'client', { name: 'Second User' }));
  const lonely = await login(await createTestUser(TAG, 'client', { name: 'No Coach' }));
  await query('UPDATE users SET trainer_id = $1, whatsapp = $2 WHERE id IN ($3, $4)', [trainer.id, '+919876522222', user.id, user2.id]);
  await query('UPDATE users SET whatsapp = $2 WHERE id = $1', [trainer.id, '+919876511111']);
  await query(`INSERT INTO push_tokens (token, user_id, platform) VALUES ($1, $2, 'android')`, [`${TAG}-trainer-device`, trainer.id]);

  const sTrainer = await openSocket(trainer.token);
  const sUser = await openSocket(user.token);

  // ── Switched off until LiveKit is configured ─────────────────────────────
  console.log('Setup');
  const savedUrl = config.livekit.url;
  config.livekit.url = '';
  const off = await api('POST', '/api/chats/me/calls', { token: user.token });
  check('calls are refused (503) until LiveKit keys are set', off.status === 503 && off.data?.code === 'calls_not_configured', off);
  config.livekit.url = savedUrl;

  // ── User → trainer, answered, then hung up ────────────────────────────────
  console.log('User calls their trainer');
  const start = await api('POST', '/api/chats/me/calls', { token: user.token });
  const call = start.data?.call;
  check('call starts ringing; caller sees "Calling Farhan"',
    start.status === 201 && call?.status === 'ringing' && call.me === 'caller' && call.otherName === 'Farhan', start.data);
  const callerPass = start.data?.media && jwtPayload(start.data.media.token);
  check('caller gets a pass for this call\'s voice room only',
    callerPass?.sub === user.id && callerPass?.video?.room === `shamfit-call-${call?.id}` && callerPass?.video?.roomJoin === true, callerPass);
  await wait(150);
  check('trainer\'s phone rings live: "Akshaya is calling"',
    got(sTrainer, 'call:incoming', (p) => p.call.id === call.id && p.call.me === 'callee' && p.call.otherName === 'Akshaya'), sTrainer.events);
  const ring = pushes.find((m) => m.data?.callId === call.id);
  check('trainer also gets a ringing push (calls channel, Answer/Decline buttons)',
    ring?.channelId === 'calls' && ring?.categoryId === 'incoming_call' && ring?.title === 'Akshaya is calling' && ring?.to === `${TAG}-trainer-device`, ring);
  check('no phone numbers anywhere in call data',
    !/98765/.test(JSON.stringify([start.data, sTrainer.events, pushes])));

  const cur = await api('GET', '/api/calls/current', { token: trainer.token });
  check('trainer\'s "current call" shows the incoming call (for opening from a notification)', cur.data?.call?.id === call.id);
  check('another trainer cannot see the call', (await api('GET', `/api/calls/${call.id}`, { token: other.token })).status === 403);
  check('another trainer cannot answer it', (await api('POST', `/api/calls/${call.id}/accept`, { token: other.token })).status === 403);
  check('the caller cannot "answer" their own call', (await api('POST', `/api/calls/${call.id}/accept`, { token: user.token })).status === 403);

  const acc = await api('POST', `/api/calls/${call.id}/accept`, { token: trainer.token });
  check('trainer accepts → call is active', acc.status === 200 && acc.data.call.status === 'active' && !!acc.data.call.answeredAt, acc.data);
  check('trainer gets a pass for the same voice room',
    jwtPayload(acc.data.media.token).video.room === `shamfit-call-${call.id}` && jwtPayload(acc.data.media.token).sub === trainer.id);
  await wait(150);
  check('caller sees it was answered (live)', got(sUser, 'call:update', (p) => p.call.id === call.id && p.call.status === 'active'));
  check('answering twice is refused', (await api('POST', `/api/calls/${call.id}/accept`, { token: trainer.token })).status === 409);
  check('heartbeat works while on the call', (await api('POST', `/api/calls/${call.id}/heartbeat`, { token: user.token })).status === 200);

  // Somebody else calls the trainer while they are talking → busy.
  const busy = await api('POST', '/api/chats/me/calls', { token: user2.token });
  check('second caller gets "busy" (trainer already on a call)', busy.status === 201 && busy.data.call.status === 'busy' && busy.data.media === null, busy.data);

  await wait(1100);
  const end = await api('POST', `/api/calls/${call.id}/end`, { token: trainer.token });
  check('trainer hangs up → ended, talk time saved',
    end.data?.call?.status === 'ended' && end.data.call.durationSeconds >= 1 && !!end.data.call.endedAt && end.data.call.endedBy === trainer.id, end.data);
  await wait(200);
  check('caller sees the call ended (live)', got(sUser, 'call:update', (p) => p.call.id === call.id && p.call.status === 'ended'));
  check('voice room is closed', closedRooms.includes(`shamfit-call-${call.id}`));
  const line = await lastChatLine(user.id, user.token);
  check('chat shows "📞 Voice call · 1 s"', line?.callId === call.id && /^📞 Voice call · \d+ s$/.test(line.text), line);
  check('hanging up again changes nothing', (await api('POST', `/api/calls/${call.id}/end`, { token: user.token })).data?.call?.status === 'ended');

  // ── Trainer → user (reverse), declined ────────────────────────────────────
  console.log('Trainer calls the user');
  const back = await api('POST', `/api/chats/${user.id}/calls`, { token: trainer.token });
  check('trainer calls user: "Calling Akshaya"', back.status === 201 && back.data.call.otherName === 'Akshaya' && back.data.call.me === 'caller', back.data);
  await wait(150);
  check('user\'s phone rings: "Farhan is calling"', got(sUser, 'call:incoming', (p) => p.call.id === back.data.call.id && p.call.otherName === 'Farhan'));
  check('the caller cannot reject their own call', (await api('POST', `/api/calls/${back.data.call.id}/decline`, { token: trainer.token })).status === 403);
  const dec = await api('POST', `/api/calls/${back.data.call.id}/decline`, { token: user.token });
  check('user rejects → declined', dec.data?.call?.status === 'declined' && dec.data.call.durationSeconds === null, dec.data);
  await wait(150);
  check('trainer sees "declined" (live)', got(sTrainer, 'call:update', (p) => p.call.id === back.data.call.id && p.call.status === 'declined'));
  check('chat shows "📞 Call declined"', (await lastChatLine(user.id, user.token))?.text === '📞 Call declined');

  // ── Missed (nobody answers) ───────────────────────────────────────────────
  console.log('Missed and cancelled calls');
  const miss = await api('POST', '/api/chats/me/calls', { token: user.token });
  await wait(2600);
  const missed = await api('GET', `/api/calls/${miss.data.call.id}`, { token: user.token });
  check('unanswered call becomes "missed"', missed.data?.call?.status === 'missed', missed.data);
  const late = await api('POST', `/api/calls/${miss.data.call.id}/accept`, { token: trainer.token });
  check('answering after it stopped ringing → 409 call over', late.status === 409 && late.data?.code === 'call_over', late.data);
  const notes = await api('GET', '/api/notifications', { token: trainer.token });
  check('trainer gets "Missed call from Akshaya" in the bell',
    notes.data?.notifications?.some((n) => n.type === 'missed_call' && n.title === 'Missed call from Akshaya' && n.meta?.callId === miss.data.call.id), notes.data);
  check('chat shows "📞 Missed voice call"', (await lastChatLine(user.id, user.token))?.text === '📞 Missed voice call');

  const cancel = await api('POST', `/api/chats/${user.id}/calls`, { token: trainer.token });
  const cancelled = await api('POST', `/api/calls/${cancel.data.call.id}/end`, { token: trainer.token });
  check('caller hangs up before an answer → canceled', cancelled.data?.call?.status === 'canceled', cancelled.data);
  const unotes = await api('GET', '/api/notifications', { token: user.token });
  check('user still sees "Missed call from Farhan"',
    unotes.data?.notifications?.some((n) => n.type === 'missed_call' && n.title === 'Missed call from Farhan'), unotes.data);

  // ── Who may call whom ─────────────────────────────────────────────────────
  console.log('Access');
  check('a trainer cannot call a user who is not theirs', (await api('POST', `/api/chats/${user.id}/calls`, { token: other.token })).status === 403);
  const nobody = await api('POST', '/api/chats/me/calls', { token: lonely.token });
  check('user without a coach → clear message', nobody.status === 400 && nobody.data?.code === 'no_coach', nobody.data);
  check('a user cannot start a call in another user\'s chat', (await api('POST', `/api/chats/${user2.id}/calls`, { token: user.token })).status === 403);
  const adminCall = await api('POST', `/api/chats/${user.id}/calls`, { token: admin.token });
  check('admin can call a user', adminCall.status === 201 && adminCall.data.call.otherName === 'Akshaya', adminCall.data);
  await api('POST', `/api/calls/${adminCall.data.call.id}/end`, { token: admin.token });

  // ── History ───────────────────────────────────────────────────────────────
  const hist = await api('GET', `/api/chats/${user.id}/calls`, { token: trainer.token });
  const statuses = hist.data?.calls?.map((c) => c.status);
  check('call history lists every call newest first with results',
    hist.status === 200 && statuses?.[0] === 'canceled' && statuses.includes('ended') && statuses.includes('declined') && statuses.includes('missed'), statuses);
  check('another user cannot read this history', (await api('GET', `/api/chats/${user.id}/calls`, { token: user2.token })).status === 403);

  // ── Phones that go quiet (app killed, no signal) ──────────────────────────
  console.log('Safety clean-up');
  const quiet = await api('POST', '/api/chats/me/calls', { token: user.token });
  await api('POST', `/api/calls/${quiet.data.call.id}/accept`, { token: trainer.token });
  await query(`UPDATE calls SET answered_at = now() - interval '10 minutes', heartbeat_at = now() - interval '5 minutes' WHERE id = $1`, [quiet.data.call.id]);
  await sweepCalls();
  const q = await api('GET', `/api/calls/${quiet.data.call.id}`, { token: user.token });
  check('a call whose phones went quiet is closed; talk time counts to the last signal (≈5 min)',
    q.data?.call?.status === 'ended' && Math.abs(q.data.call.durationSeconds - 300) <= 3, q.data);

  // Starting a new call clears your own stuck call.
  const s1 = await api('POST', '/api/chats/me/calls', { token: user.token });
  const s2 = await api('POST', '/api/chats/me/calls', { token: user.token });
  const s1now = await api('GET', `/api/calls/${s1.data.call.id}`, { token: user.token });
  check('calling again replaces your own still-ringing call', s1now.data?.call?.status === 'canceled' && s2.data?.call?.status === 'ringing', [s1now.data, s2.data]);
  await api('POST', `/api/calls/${s2.data.call.id}/end`, { token: user.token });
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
  await wait(300); // let finished-call side effects settle before removing the accounts
  await query('DELETE FROM users WHERE email LIKE $1', [`${TAG}%`]); // also removes their calls, chats, notifications
  await closeRealtime();
  server.close();
  await closePool();
  console.log(`\n${passed} passed, ${failed} failed (temporary test data removed)`);
  process.exitCode = failed > 0 ? 1 : 0;
}
