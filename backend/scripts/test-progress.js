// End-to-end checks for Phase 8: weight & BMI history, workout completion,
// daily activity, optional progress photos, weekly progress report, and
// trainer-only access to their own assigned users.
//
//   npm run test:progress

import { rm } from 'node:fs/promises';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { query, closePool } from '../src/db.js';
import { createTestUser, TEST_PASSWORD } from './lib/test-users.js';
import { config } from '../src/config.js';

const TAG = `autotest-${Date.now()}`;
let base;
let passed = 0;
let failed = 0;
const categoryIds = [];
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

async function login(email) {
  const r = await api('POST', '/api/auth/login', { body: { email, password: TEST_PASSWORD } });
  return { id: r.data?.user?.uid, token: r.data?.token };
}

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

function photoForm() {
  const form = new FormData();
  form.append('file', new Blob([PNG]), 'progress.png');
  return form;
}

async function run() {
  const admin = await login((await createTestUser(TAG, 'admin')).email);
  const noUsersAdmin = await login((await createTestUser(TAG, 'admin', { permissions: ['invite_trainers'] })).email);
  const trainerA = await login((await createTestUser(TAG, 'trainer')).email);
  const trainerB = await login((await createTestUser(TAG, 'trainer')).email);
  const userA = await login((await createTestUser(TAG, 'client')).email);
  const userB = await login((await createTestUser(TAG, 'client')).email);

  await query('UPDATE users SET trainer_id = $1 WHERE id = $2', [trainerA.id, userA.id]);
  await query('UPDATE users SET trainer_id = $1 WHERE id = $2', [trainerB.id, userB.id]);

  // Seed height & starting weight in userA's fitness profile (170 cm, 80 kg → BMI 27.7)
  await api('PUT', '/api/users/me/fitness-profile/body', {
    token: userA.token, body: { data: { heightCm: 170, weightKg: 80, targetWeightKg: 72 } },
  });

  // ── Weight & BMI history ──────────────────────────────────────────────────
  console.log('Weight & BMI history');
  const initial = await api('GET', '/api/users/me/progress', { token: userA.token });
  check('baseline weight and BMI from profile',
    initial.status === 200 && initial.data.weight.currentKg === 80 && initial.data.bmi.current === 27.7
      && initial.data.bmi.category === 'overweight', initial.data?.bmi);

  // Ad-hoc weigh-in (no pending request / diary initialization) persists and updates BMI.
  const log1 = await api('POST', '/api/users/me/weight/log', { token: userA.token, body: { weight: 76.5 } });
  check('ad-hoc weight log saves cleanly', log1.status === 200 && !!log1.data.diaryWeighInId, log1);
  const afterWt = await api('GET', '/api/users/me/progress', { token: userA.token });
  check('weight & BMI history updated cleanly',
    afterWt.data.weight.currentKg === 76.5 && afterWt.data.weight.changeKg === -3.5
      && afterWt.data.bmi.current === 26.5 && afterWt.data.weight.history.length >= 2, afterWt.data?.weight);

  // ── Workout completion, daily activity & weekly report ────────────────────
  console.log('Workout completion, daily activity & weekly report');
  const cat = await api('POST', '/api/library/categories', { token: admin.token, body: { name: `${TAG} Strength` } });
  categoryIds.push(cat.data.category.id);
  const vid = await api('POST', '/api/library/videos', {
    token: admin.token,
    body: { video: { title: `${TAG} Squats`, categoryId: cat.data.category.id, source: null, videoUrl: null, difficulty: 'beginner', durationMinutes: 10, bodyParts: ['legs'] } },
  });
  const today = new Date().toISOString().slice(0, 10);
  const wo = await api('POST', '/api/workouts', {
    token: trainerA.token,
    body: { userId: userA.id, title: 'Day 1', date: today, items: [{ videoId: vid.data.video.id, sets: 3, reps: 10 }] },
  });
  await api('PATCH', `/api/workouts/${wo.data.workout.id}/items/${wo.data.workout.items[0].id}`, {
    token: userA.token, body: { done: true },
  });
  const foods = (await api('GET', '/api/nutrition/foods', { token: trainerA.token })).data.foods;
  await api('POST', '/api/nutrition/plans', {
    token: trainerA.token, body: { userId: userA.id, title: 'Diet', items: [{ foodId: foods[0].id, meal: 'breakfast', servings: 1 }] },
  });
  await api('PUT', '/api/today/meals', { token: userA.token, body: { date: today, meal: 'breakfast', done: true } });

  const rep = await api('GET', '/api/users/me/progress', { token: userA.token });
  check('workout completion counted',
    rep.data.workouts.completedWorkouts === 1 && rep.data.workouts.completionPct === 100, rep.data.workouts);
  check('daily activity & streak updated',
    rep.data.dailyActivity.streakDays >= 1 && rep.data.dailyActivity.activeDays >= 1, rep.data.dailyActivity);
  check('weekly progress report summarizes workouts, meals & adherence',
    rep.data.weeklyReport.current.workoutsCompleted === 1
      && rep.data.weeklyReport.current.mealsDone === 1
      && rep.data.weeklyReport.current.adherencePct === 100, rep.data.weeklyReport.current);

  // ── Optional progress photos ──────────────────────────────────────────────
  console.log('Progress photos');
  const up = await api('POST', '/api/uploads/progress-photo', { token: userA.token, form: photoForm() });
  check('user uploads progress photo file', up.status === 201 && up.data.url.includes('/progress_photos/'), up);
  if (up.data?.url) uploadedUrls.push(up.data.url);
  const addedPhoto = await api('POST', '/api/users/me/progress-photos', {
    token: userA.token, body: { imageUrl: up.data.url, caption: 'Week 1 check-in' },
  });
  check('user saves progress photo entry',
    addedPhoto.status === 201 && addedPhoto.data.photo.caption === 'Week 1 check-in', addedPhoto);
  check('trainer cannot add photo for user → 403',
    (await api('POST', `/api/users/${userA.id}/progress-photos`, {
      token: trainerA.token, body: { imageUrl: up.data.url },
    })).status === 403);
  check('trainer cannot delete user progress photo → 403',
    (await api('DELETE', `/api/users/${userA.id}/progress-photos/${addedPhoto.data.photo.id}`, {
      token: trainerA.token,
    })).status === 403);

  // ── Trainer isolation & admin overview ────────────────────────────────────
  console.log('Trainer isolation');
  const tAUserA = await api('GET', `/api/users/${userA.id}/progress`, { token: trainerA.token });
  check('assigned trainer sees their user progress (including photos)',
    tAUserA.status === 200 && tAUserA.data.photos.length === 1, tAUserA.status);
  check('assigned trainer cannot see unassigned user progress → 403',
    (await api('GET', `/api/users/${userB.id}/progress`, { token: trainerA.token })).status === 403);
  check('other trainer cannot see userA progress → 403',
    (await api('GET', `/api/users/${userA.id}/progress`, { token: trainerB.token })).status === 403);
  check('user cannot see another user progress → 403',
    (await api('GET', `/api/users/${userB.id}/progress`, { token: userA.token })).status === 403);

  const tASum = await api('GET', '/api/trainer/progress', { token: trainerA.token });
  check('trainer progress dashboard lists only their assigned users',
    tASum.status === 200
      && tASum.data.clients.some((c) => c.uid === userA.id)
      && !tASum.data.clients.some((c) => c.uid === userB.id), tASum.data);
  check('admin without view_users cannot read /api/admin/progress → 403',
    (await api('GET', '/api/admin/progress', { token: noUsersAdmin.token })).status === 403);
  check('admin with view_users reads gym progress summary',
    (await api('GET', '/api/admin/progress', { token: admin.token })).status === 200);

  // User deletes own progress photo (and file is removed from disk)
  const del = await api('DELETE', `/api/users/me/progress-photos/${addedPhoto.data.photo.id}`, { token: userA.token });
  check('user deletes progress photo', del.status === 200);
  check('deleted photo file removed from server', (await fetch(up.data.url.replace(/^https?:\/\/[^/]+/, base))).status === 404);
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
  for (const url of uploadedUrls) {
    const rel = new URL(url).pathname.replace(/^\/uploads\//, '');
    await rm(path.join(config.uploadDir, rel), { force: true });
  }
  await query('DELETE FROM users WHERE email LIKE $1', [`${TAG}%`]);
  if (categoryIds.length) {
    await query('DELETE FROM workout_videos WHERE category_id = ANY($1)', [categoryIds]);
    await query('DELETE FROM workout_categories WHERE id = ANY($1)', [categoryIds]);
  }
  server.close();
  await closePool();
  console.log(`\n${passed} passed, ${failed} failed (temporary test data removed)`);
  process.exitCode = failed > 0 ? 1 : 0;
}
