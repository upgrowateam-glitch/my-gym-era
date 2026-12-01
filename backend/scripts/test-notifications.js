// End-to-end checks for Phase 10: notifications (trainer assigned, workout,
// diet plan, message, daily workout reminder, incomplete profile reminder),
// live Socket.IO notification delivery, and Admin Activity Overview.
//
//   npm run test:notifications

import http from 'node:http';
import { io as connect } from 'socket.io-client';
import { createApp } from '../src/app.js';
import { attachRealtime, closeRealtime } from '../src/realtime.js';
import { setPushSender } from '../src/notifications.js';
import { query, closePool } from '../src/db.js';
import { createTestUser, TEST_PASSWORD } from './lib/test-users.js';

const TAG = `autotest-p10-${Date.now()}`;
let base;
let passed = 0;
let failed = 0;
const sockets = [];
const categoryIds = [];
const foodCategoryIds = [];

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

async function run() {
  const superAdmin = await login((await createTestUser(TAG, 'super_admin')).email);
  const fullAdmin = await login((await createTestUser(TAG, 'admin')).email);
  const noUsersAdmin = await login((await createTestUser(TAG, 'admin', { permissions: ['invite_trainers'] })).email);
  const trainerA = await login((await createTestUser(TAG, 'trainer', { name: 'Coach Maya' })).email);
  const userA = await login((await createTestUser(TAG, 'client', { name: 'Member A' })).email);
  const userIncomplete = await login((await createTestUser(TAG, 'client', { name: 'Member New' })).email);
  await query('UPDATE users SET profile_completed = false WHERE id = $1', [userIncomplete.id]);

  const sockUserA = await openSocket(userA.token);
  const sockTrainerA = await openSocket(trainerA.token);

  // ── 1. Trainer assignment notifications ───────────────────────────────────
  console.log('Trainer assignment notifications');
  await api('PUT', `/api/users/${userA.id}/trainer`, {
    token: fullAdmin.token, body: { trainerId: trainerA.id },
  });
  await wait(120);
  check('userA receives live Socket.IO trainer_assigned notification',
    sockUserA.events.some((e) => e.event === 'notification:new' && e.payload.notification.type === 'trainer_assigned'),
    sockUserA.events);
  check('trainerA receives live Socket.IO trainer_assigned notification',
    sockTrainerA.events.some((e) => e.event === 'notification:new' && e.payload.notification.type === 'trainer_assigned'),
    sockTrainerA.events);

  // ── 2. New workout & weekly workout notifications ─────────────────────────
  console.log('Workout & diet notifications');
  const cat = await api('POST', '/api/library/categories', { token: fullAdmin.token, body: { name: `${TAG} Core` } });
  categoryIds.push(cat.data.category.id);
  const vid = await api('POST', '/api/library/videos', {
    token: fullAdmin.token,
    body: {
      video: {
        title: `${TAG} Plank`,
        categoryId: cat.data.category.id,
        bodyParts: ['core'],
        difficulty: 'beginner',
        durationMinutes: 8,
        source: 'youtube',
        videoUrl: 'https://youtu.be/IODxDxX7oi4',
      },
    },
  });
  const today = new Date().toISOString().slice(0, 10);
  const wRes = await api('POST', '/api/workouts', {
    token: trainerA.token,
    body: {
      userId: userA.id,
      title: 'Today Core',
      date: today,
      items: [{ videoId: vid.data.video.id, sets: 3, durationSeconds: 45, restSeconds: 30 }],
    },
  });
  check('workout created for today', wRes.status === 201, wRes);

  const wpDays = Array.from({ length: 7 }, (_, i) => (
    i === 0
      ? { weekday: 0, rest: false, title: 'Day 1', items: [{ videoId: vid.data.video.id }] }
      : { weekday: i, rest: true }
  ));
  const wpRes = await api('POST', '/api/weekly-plans', {
    token: trainerA.token,
    body: { userId: userA.id, title: 'Weekly Strength', startDate: today, weeks: 1, days: wpDays },
  });
  check('weekly plan created', wpRes.status === 201, wpRes);

  // Nutrition plan notification
  const fCat = await api('POST', '/api/nutrition/categories', { token: fullAdmin.token, body: { name: `${TAG} Protein` } });
  foodCategoryIds.push(fCat.data.category.id);
  const food = await api('POST', '/api/nutrition/foods', {
    token: fullAdmin.token,
    body: {
      food: {
        categoryId: fCat.data.category.id,
        name: `${TAG} Eggs`,
        servingSize: '2 eggs',
        calories: 150,
        protein: 12,
        carbs: 1,
        fat: 10,
        dietType: 'vegan',
      },
    },
  });
  const nRes = await api('POST', '/api/nutrition/plans', {
    token: trainerA.token,
    body: {
      userId: userA.id,
      title: 'Lean Fuel',
      items: [{ foodId: food.data.food.id, meal: 'breakfast', servings: 1 }],
    },
  });
  check('nutrition plan created', nRes.status === 201, nRes);

  // ── 3. New message notifications ──────────────────────────────────────────
  console.log('Message notifications & smart reminders');
  await api('POST', `/api/chats/${userA.id}/messages`, {
    token: trainerA.token,
    body: { text: 'Drink plenty of water today!', topic: 'diet' },
  });
  await api('POST', '/api/chats/me/messages', {
    token: userA.token,
    body: { text: 'Got it coach!', topic: 'diet' },
  });

  // Fetch userA notifications (also generates today's daily workout reminder!)
  const uNotifs = await api('GET', '/api/notifications', { token: userA.token });
  const typesA = new Set(uNotifs.data?.notifications?.map((n) => n.type));
  check('userA has trainer_assigned, workout_assigned, diet_assigned, workout_reminder (and NOT message_received in bell)',
    uNotifs.status === 200
      && typesA.has('trainer_assigned')
      && typesA.has('workout_assigned')
      && typesA.has('diet_assigned')
      && typesA.has('workout_reminder')
      && !typesA.has('message_received'),
    uNotifs.data?.notifications);

  // Deduplication check: fetching again does NOT duplicate today's daily workout reminder
  const uNotifs2 = await api('GET', '/api/notifications', { token: userA.token });
  const reminderCount = uNotifs2.data.notifications.filter((n) => n.type === 'workout_reminder').length;
  check('daily workout reminder is deduplicated once per day', reminderCount === 1, reminderCount);

  // Incomplete profile reminder + deduplication + auto-clear
  const incNotifs = await api('GET', '/api/notifications', { token: userIncomplete.token });
  const incNotifs2 = await api('GET', '/api/notifications', { token: userIncomplete.token });
  check('incomplete profile generates profile_reminder (deduplicated)',
    incNotifs.data.notifications.some((n) => n.type === 'profile_reminder')
      && incNotifs2.data.notifications.filter((n) => n.type === 'profile_reminder').length === 1,
    incNotifs.data?.notifications);

  // Isolation & read actions
  const firstNotifId = uNotifs.data.notifications[0].id;
  check('another user cannot mark userA notification read → 404',
    (await api('POST', `/api/notifications/${firstNotifId}/read`, { token: userIncomplete.token })).status === 404);

  const readOne = await api('POST', `/api/notifications/${firstNotifId}/read`, { token: userA.token });
  check('userA marks single notification read', readOne.status === 200 && readOne.data.notification.isRead === true);

  const readAll = await api('POST', '/api/notifications/read-all', { token: userA.token });
  check('userA marks all notifications read → unread = 0', readAll.status === 200 && readAll.data.unread === 0);

  const tNotifs = await api('GET', '/api/notifications', { token: trainerA.token });
  check('trainerA bell has trainer_assigned and excludes chat messages (messages stay on Messages icon)',
    tNotifs.data.notifications.some((n) => n.type === 'trainer_assigned')
      && !tNotifs.data.notifications.some((n) => n.type === 'message_received'),
    tNotifs.data?.notifications);

  // ── 4. Admin Activity Overview ────────────────────────────────────────────
  console.log('Admin activity overview');
  check('admin without view_users cannot read /api/admin/activity → 403',
    (await api('GET', '/api/admin/activity', { token: noUsersAdmin.token })).status === 403);

  const act = await api('GET', '/api/admin/activity', { token: fullAdmin.token });
  check('admin with view_users gets gym activity summary & trainer stats',
    act.status === 200
      && act.data.summary.workoutsToday >= 1
      && act.data.summary.messages24h >= 2
      && act.data.summary.incompleteProfiles >= 1
      && act.data.trainerActivity.some((t) => t.uid === trainerA.id && t.workoutsSent7d >= 1)
      && act.data.recentEvents.length >= 1,
    act.data);

  const ov = await api('GET', '/api/admin/overview', { token: superAdmin.token });
  check('super admin /api/admin/overview includes activity overview',
    ov.status === 200 && ov.data.activity?.summary?.workoutsSent7d >= 1, ov.data?.activity);

  // ── 5. Device Push Tokens & Expo Push dispatch with sound ─────────────────
  console.log('Push notifications outside app');
  const pushedBatches = [];
  setPushSender(async (messages) => {
    pushedBatches.push(...messages);
    return messages.map(() => ({ status: 'ok' }));
  });

  const badTok = await api('POST', '/api/notifications/push-token', {
    token: userA.token, body: { token: 'invalid-token', platform: 'android' },
  });
  check('invalid push token rejected → 400', badTok.status === 400, badTok);

  const sampleToken = `ExponentPushToken[test-${Date.now()}]`;
  const regTok = await api('POST', '/api/notifications/push-token', {
    token: userA.token, body: { token: sampleToken, platform: 'android' },
  });
  check('valid Expo push token saved', regTok.status === 200, regTok);

  await api('POST', `/api/chats/${userA.id}/messages`, {
    token: trainerA.token, body: { text: 'Push chime check!', topic: 'general' },
  });
  await wait(80);
  check('message triggers Expo Push payload with sound=default and channelId=messages',
    pushedBatches.some((m) => m.to === sampleToken && m.sound === 'default' && m.channelId === 'messages'
      && m.priority === 'high' && m.body === 'Push chime check!'),
    pushedBatches);

  const delTok = await api('DELETE', '/api/notifications/push-token', {
    token: userA.token, body: { token: sampleToken },
  });
  check('push token removed on logout', delTok.status === 200);
  pushedBatches.length = 0;
  await api('POST', `/api/chats/${userA.id}/messages`, {
    token: trainerA.token, body: { text: 'After logout', topic: 'general' },
  });
  await wait(80);
  check('logged-out token receives no more push alerts', pushedBatches.length === 0, pushedBatches);
  setPushSender(null);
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
  await query('DELETE FROM users WHERE email LIKE $1', [`${TAG}%`]);
  if (categoryIds.length) {
    await query('DELETE FROM workout_videos WHERE category_id = ANY($1)', [categoryIds]);
    await query('DELETE FROM workout_categories WHERE id = ANY($1)', [categoryIds]);
  }
  if (foodCategoryIds.length) {
    await query('DELETE FROM foods WHERE category_id = ANY($1)', [foodCategoryIds]);
    await query('DELETE FROM food_categories WHERE id = ANY($1)', [foodCategoryIds]);
  }
  await closeRealtime();
  server.close();
  await closePool();
  console.log(`\n${passed} passed, ${failed} failed (temporary test data removed)`);
  process.exitCode = failed > 0 ? 1 : 0;
}
