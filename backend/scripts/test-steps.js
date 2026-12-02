// Checks automatic daily steps (PUT /api/users/me/walks/auto) and that they
// show up in the walk summary and the trainer's progress overview.
// Creates temporary accounts and removes them afterwards.
//
//   node scripts/test-steps.js

import { createApp } from '../src/app.js';
import { query, closePool } from '../src/db.js';
import { createTestUser, TEST_PASSWORD } from './lib/test-users.js';

const TAG = `autotest-steps-${Date.now()}`;
let base;
let passed = 0;
let failed = 0;

async function api(method, p, { body, token } = {}) {
  const res = await fetch(base + p, {
    method,
    headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}
function check(name, ok, detail) {
  if (ok) { passed++; console.log(`  PASS  ${name}`); } else { failed++; console.log(`  FAIL  ${name}${detail !== undefined ? `  → ${JSON.stringify(detail)}` : ''}`); }
}
async function login(row) {
  const r = await api('POST', '/api/auth/login', { body: { email: row.email, password: TEST_PASSWORD } });
  return { id: r.data.user.uid, token: r.data.token };
}
const today = new Date().toISOString().slice(0, 10);
const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

async function run() {
  const trainer = await login(await createTestUser(TAG, 'trainer', { name: 'Coach' }));
  const user = await login(await createTestUser(TAG, 'client', { name: 'Walker' }));
  await query('UPDATE users SET trainer_id = $1 WHERE id = $2', [trainer.id, user.id]);

  console.log('Automatic daily steps');
  const put = await api('PUT', '/api/users/me/walks/auto', { token: user.token, body: { days: [
    { date: daysAgo(1), steps: 6400, distanceMeters: 4600 },
    { date: today, steps: 2100, distanceMeters: 1500 },
  ] } });
  check('the phone reports 2 days of steps', put.status === 200 && put.data.days.length === 2 && put.data.days.every((d) => d.source === 'auto'), put.data);

  const later = await api('PUT', '/api/users/me/walks/auto', { token: user.token, body: { days: [{ date: today, steps: 3500, distanceMeters: 2500 }] } });
  check('a later sync updates today (no second entry)', later.data?.days?.[0]?.steps === 3500, later.data);
  const lower = await api('PUT', '/api/users/me/walks/auto', { token: user.token, body: { days: [{ date: today, steps: 900 }] } });
  check('a lower number never makes the day go down', lower.data?.days?.[0]?.steps === 3500, lower.data);
  const { rows } = await query(`SELECT count(*)::int AS n FROM walk_sessions WHERE user_id = $1 AND walk_date = $2 AND source = 'auto'`, [user.id, today]);
  check('still one automatic entry for today', rows[0].n === 1, rows[0]);

  const summary = await api('GET', '/api/users/me/walks?days=7', { token: user.token });
  check('the walk summary shows today\'s automatic steps', summary.data?.summary?.todaySteps === 3500, summary.data?.summary);

  const overview = await api('GET', '/api/trainer/progress', { token: trainer.token });
  const me = overview.data?.clients?.find((c) => c.uid === user.id);
  check('the trainer sees the steps in their progress overview', me?.todaySteps === 3500 && me?.weekSteps >= 3500, me);

  check('a trainer cannot report steps for the user → 403',
    (await api('PUT', `/api/users/${user.id}/walks/auto`, { token: trainer.token, body: { days: [{ date: today, steps: 1 }] } })).status === 403);
  check('more than 14 days at once → 400',
    (await api('PUT', '/api/users/me/walks/auto', { token: user.token, body: { days: Array.from({ length: 15 }, (_, i) => ({ date: daysAgo(i), steps: 1 })) } })).status === 400);
  const old = await api('PUT', '/api/users/me/walks/auto', { token: user.token, body: { days: [{ date: daysAgo(40), steps: 5000 }] } });
  check('days older than 2 weeks are ignored', old.status === 200 && old.data.days.length === 0, old.data);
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
