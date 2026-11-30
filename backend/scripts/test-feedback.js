// End-to-end checks for Phase 9: trainer/user messaging, workout & diet doubts,
// bidirectional feedback, feedback history, and strict trainer-only isolation.
//
//   npm run test:feedback

import { createApp } from '../src/app.js';
import { query, closePool } from '../src/db.js';
import { createTestUser, TEST_PASSWORD } from './lib/test-users.js';

const TAG = `autotest-p9-${Date.now()}`;
let base;
let passed = 0;
let failed = 0;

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

async function login(email) {
  const r = await api('POST', '/api/auth/login', { body: { email, password: TEST_PASSWORD } });
  return { id: r.data?.user?.uid, token: r.data?.token };
}

async function run() {
  const fullAdmin = await login((await createTestUser(TAG, 'admin', {
    permissions: ['invite_trainers', 'manage_trainers', 'view_users', 'act_as_trainer'],
  })).email);
  const coachOnlyAdmin = await login((await createTestUser(TAG, 'admin', {
    permissions: ['act_as_trainer'],
  })).email);
  const trainerA = await login((await createTestUser(TAG, 'trainer', { name: 'Coach A' })).email);
  const trainerB = await login((await createTestUser(TAG, 'trainer', { name: 'Coach B' })).email);
  const userA = await login((await createTestUser(TAG, 'client', { name: 'User A' })).email);
  const userB = await login((await createTestUser(TAG, 'client', { name: 'User B' })).email);
  const userC = await login((await createTestUser(TAG, 'client', { name: 'User C' })).email);
  const unassignedUser = await login((await createTestUser(TAG, 'client', { name: 'User Unassigned' })).email);

  await query('UPDATE users SET trainer_id = $1 WHERE id = $2', [trainerA.id, userA.id]);
  await query('UPDATE users SET trainer_id = $1 WHERE id = $2', [trainerB.id, userB.id]);
  await query('UPDATE users SET trainer_id = $1 WHERE id = $2', [fullAdmin.id, userC.id]);

  // ── Messaging: workout & diet doubts + trainer replies ───────────────────
  console.log('Messaging & doubts');
  const wDoubt = await api('POST', `/api/chats/${userA.id}/messages`, {
    token: userA.token,
    body: { text: 'Lower back feels tight during RDL', topic: 'workout' },
  });
  check('user sends workout doubt', wDoubt.status === 201 && wDoubt.data.message.topic === 'workout', wDoubt);

  const dDoubt = await api('POST', `/api/chats/${userA.id}/messages`, {
    token: userA.token,
    body: { text: 'Can I swap oats for idli at breakfast?', topic: 'diet' },
  });
  check('user sends diet doubt', dDoubt.status === 201 && dDoubt.data.message.topic === 'diet', dDoubt);

  const badTopic = await api('POST', `/api/chats/${userA.id}/messages`, {
    token: userA.token,
    body: { text: 'Bad topic', topic: 'billing' },
  });
  check('invalid message topic rejected → 400', badTopic.status === 400, badTopic);

  const tReply = await api('POST', `/api/chats/${userA.id}/messages`, {
    token: trainerA.token,
    body: { text: 'Keep hinge shorter and brace core', topic: 'workout' },
  });
  check('assigned trainer replies to workout doubt',
    tReply.status === 201 && tReply.data.message.senderRole === 'trainer' && tReply.data.message.topic === 'workout',
    tReply);

  const onlyWorkout = await api('GET', `/api/chats/${userA.id}/messages?topic=workout`, { token: userA.token });
  check('topic=workout filter returns only workout doubts/replies',
    onlyWorkout.status === 200
      && onlyWorkout.data.messages.length === 2
      && onlyWorkout.data.messages.every((m) => m.topic === 'workout'),
    onlyWorkout.data?.messages);

  const onlyDiet = await api('GET', `/api/chats/${userA.id}/messages?topic=diet`, { token: trainerA.token });
  check('topic=diet filter returns only diet doubts/replies',
    onlyDiet.status === 200
      && onlyDiet.data.messages.length === 1
      && onlyDiet.data.messages[0].topic === 'diet',
    onlyDiet.data?.messages);

  // Seed a message in Trainer B's user and Coach Admin's user to test thread list isolation
  await api('POST', `/api/chats/${userB.id}/messages`, {
    token: userB.token,
    body: { text: 'Private to Trainer B', topic: 'workout' },
  });
  await api('POST', `/api/chats/${userC.id}/messages`, {
    token: userC.token,
    body: { text: 'Private to Admin Coach', topic: 'diet' },
  });

  // ── Unread counts & trainer isolation ────────────────────────────────────
  console.log('Chat isolation');
  const unreadA = await api('GET', '/api/chats/unread-count', { token: trainerA.token });
  check('trainerA unread count reflects assigned users only', unreadA.status === 200 && unreadA.data.unread === 2, unreadA);

  await api('POST', `/api/chats/${userA.id}/read`, { token: trainerA.token });
  const unreadAAfter = await api('GET', '/api/chats/unread-count', { token: trainerA.token });
  check('trainerA unread clears after marking read', unreadAAfter.data?.unread === 0, unreadAAfter);

  const listTrainerA = await api('GET', '/api/chats', { token: trainerA.token });
  check('trainerA chat list includes userA and excludes userB & userC',
    listTrainerA.status === 200
      && listTrainerA.data.chats.some((c) => c.clientId === userA.id)
      && !listTrainerA.data.chats.some((c) => c.clientId === userB.id || c.clientId === userC.id),
    listTrainerA.data);

  const listScopeTrainer = await api('GET', '/api/chats?scope=trainer', { token: fullAdmin.token });
  check('admin with scope=trainer sees only own assigned users (userC)',
    listScopeTrainer.status === 200
      && listScopeTrainer.data.chats.some((c) => c.clientId === userC.id)
      && !listScopeTrainer.data.chats.some((c) => c.clientId === userA.id || c.clientId === userB.id),
    listScopeTrainer.data);

  check('trainerA cannot read trainerB client chat meta → 403',
    (await api('GET', `/api/chats/${userB.id}`, { token: trainerA.token })).status === 403);
  check('trainerA cannot read trainerB client messages → 403',
    (await api('GET', `/api/chats/${userB.id}/messages`, { token: trainerA.token })).status === 403);
  check('trainerA cannot message trainerB client → 403',
    (await api('POST', `/api/chats/${userB.id}/messages`, {
      token: trainerA.token, body: { text: 'Cross-trainer poke', topic: 'general' },
    })).status === 403);
  check('trainerA cannot mark trainerB client chat read → 403',
    (await api('POST', `/api/chats/${userB.id}/read`, { token: trainerA.token })).status === 403);
  check('trainerA cannot message unassigned client → 403',
    (await api('POST', `/api/chats/${unassignedUser.id}/messages`, {
      token: trainerA.token, body: { text: 'Not mine', topic: 'general' },
    })).status === 403);
  check('admin without view_users cannot read other trainer chat → 403',
    (await api('GET', `/api/chats/${userA.id}/messages`, { token: coachOnlyAdmin.token })).status === 403);

  // ── Bidirectional Feedback & History ─────────────────────────────────────
  console.log('Feedback & feedback history');
  const badRating = await api('POST', '/api/users/me/coach-feedback', {
    token: userA.token,
    body: { topic: 'workout', rating: 7, message: 'Out of bounds' },
  });
  check('rating outside 1..5 rejected → 400', badRating.status === 400, badRating);

  const clientFb = await api('POST', '/api/users/me/coach-feedback', {
    token: userA.token,
    body: { topic: 'workout', rating: 5, message: 'Form cue helped a lot!' },
  });
  check('user submits feedback on /me/coach-feedback',
    clientFb.status === 201 && clientFb.data.entry?.authorRole === 'client' && clientFb.data.entry?.rating === 5,
    clientFb);

  const trainerFb = await api('POST', `/api/users/${userA.id}/coach-feedback`, {
    token: trainerA.token,
    body: { topic: 'diet', rating: 4, message: 'Great protein consistency this week' },
  });
  check('assigned trainer submits feedback for assigned user',
    trainerFb.status === 201 && trainerFb.data.entry?.authorRole === 'trainer' && trainerFb.data.entry?.topic === 'diet',
    trainerFb);

  // Seed feedback for userB to verify trainer isolation on feedback endpoints
  await api('POST', `/api/users/${userB.id}/coach-feedback`, {
    token: trainerB.token,
    body: { topic: 'overall', rating: 5, message: 'Trainer B note for User B' },
  });

  const history = await api('GET', `/api/users/${userA.id}/coach-feedback`, { token: userA.token });
  check('feedback history contains both trainer and client entries newest-first',
    history.status === 200
      && history.data.feedback.length === 2
      && history.data.feedback[0].authorRole === 'trainer'
      && history.data.feedback[1].authorRole === 'client',
    history.data?.feedback);

  const tFeedback = await api('GET', '/api/trainer/feedback', { token: trainerA.token });
  check('trainerA /api/trainer/feedback only returns assigned userA feedback',
    tFeedback.status === 200
      && tFeedback.data.feedback.length === 2
      && tFeedback.data.feedback.every((f) => f.clientId === userA.id),
    tFeedback.data?.feedback);

  check('trainerA cannot read trainerB client feedback history → 403',
    (await api('GET', `/api/users/${userB.id}/coach-feedback`, { token: trainerA.token })).status === 403);
  check('trainerA cannot post feedback to trainerB client → 403',
    (await api('POST', `/api/users/${userB.id}/coach-feedback`, {
      token: trainerA.token, body: { topic: 'overall', rating: 3, message: 'Blocked' },
    })).status === 403);
  check('trainerA cannot post feedback to unassigned client → 403',
    (await api('POST', `/api/users/${unassignedUser.id}/coach-feedback`, {
      token: trainerA.token, body: { topic: 'overall', rating: 3, message: 'Blocked' },
    })).status === 403);
}

const server = createApp().listen(0);
await new Promise((r) => server.once('listening', r));
base = `http://127.0.0.1:${server.address().port}`;

try {
  await run();
} catch (err) {
  failed++;
  console.error(`Test run crashed: ${err.stack}`);
} finally {
  await query('DELETE FROM users WHERE email LIKE $1', [`${TAG}%`]);
  server.close();
  await closePool();
  console.log(`\n${passed} passed, ${failed} failed (temporary test data removed)`);
  process.exitCode = failed > 0 ? 1 : 0;
}
