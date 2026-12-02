// Walking tracker sessions & summaries.
// Mounted under /api/users/:userId (after userAccess):
//   GET    /api/users/:userId/walks?days=30&limit=50   walk summary, daily totals & sessions
//   POST   /api/users/:userId/walks                    save a recorded walk session (self only)
//   PUT    /api/users/:userId/walks/auto              automatic daily steps from the phone (self only)
//   DELETE /api/users/:userId/walks/:walkId            delete a walk session (self or admin)

import { Router } from 'express';
import { query } from '../db.js';
import { badRequest, forbidden, notFound } from '../errors.js';
import { selfOrAdmin } from '../middleware/access.js';
import * as v from '../validate.js';

export const WALK_SOURCES = ['sensor_gps', 'pedometer', 'gps_estimated', 'web_gps', 'manual'];
// 'auto' (automatic daily steps) is only written through PUT /walks/auto.

const round2 = (n) => Math.round(n * 100) / 100;
const isoDate = (d = new Date()) => (typeof d === 'string' ? d.slice(0, 10) : new Date(d).toISOString().slice(0, 10));
const addDays = (dateKey, n) => new Date(Date.parse(`${dateKey}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const mondayOf = (dateKey) => {
  const wd = (new Date(`${dateKey}T00:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(dateKey, -wd);
};

export function toWalkSession(r) {
  const distanceMeters = Number(r.distance_meters ?? 0);
  return {
    id: r.id,
    walkDate: isoDate(r.walk_date),
    startedAt: r.started_at,
    endedAt: r.ended_at,
    durationSeconds: Number(r.duration_seconds ?? 0),
    steps: Number(r.steps ?? 0),
    distanceMeters,
    distanceKm: round2(distanceMeters / 1000),
    source: r.source,
    note: r.note || '',
    createdAt: r.created_at,
  };
}

function requireClientTarget(req) {
  if (req.targetUser.role !== 'client') {
    throw badRequest('Walking tracker is for User accounts only.', 'not_a_user_account');
  }
}

export const walksRouter = Router({ mergeParams: true });

walksRouter.get('/walks', async (req, res) => {
  requireClientTarget(req);
  const userId = req.targetUser.id;
  const days = req.query.days === undefined
    ? 30
    : v.number(Number(req.query.days), 'days', { min: 7, max: 90, integer: true });
  const limit = req.query.limit === undefined
    ? 50
    : v.number(Number(req.query.limit), 'limit', { min: 1, max: 200, integer: true });

  const today = isoDate();
  const weekStart = mondayOf(today);
  const sinceDate = addDays(today, -(days - 1));

  const [summaryRes, dailyRes, sessionsRes] = await Promise.all([
    query(
      `SELECT
         COALESCE(sum(steps) FILTER (WHERE walk_date = $2), 0)::int AS today_steps,
         COALESCE(sum(distance_meters) FILTER (WHERE walk_date = $2), 0)::int AS today_meters,
         COALESCE(sum(duration_seconds) FILTER (WHERE walk_date = $2), 0)::int AS today_duration_seconds,
         count(*) FILTER (WHERE walk_date = $2)::int AS today_sessions,
         COALESCE(sum(steps) FILTER (WHERE walk_date BETWEEN $3 AND $2), 0)::int AS week_steps,
         COALESCE(sum(distance_meters) FILTER (WHERE walk_date BETWEEN $3 AND $2), 0)::int AS week_meters,
         COALESCE(sum(duration_seconds) FILTER (WHERE walk_date BETWEEN $3 AND $2), 0)::int AS week_duration_seconds,
         count(*) FILTER (WHERE walk_date BETWEEN $3 AND $2)::int AS week_sessions,
         COALESCE(sum(steps), 0)::int AS total_steps,
         COALESCE(sum(distance_meters), 0)::int AS total_meters,
         COALESCE(sum(duration_seconds), 0)::int AS total_duration_seconds,
         count(*)::int AS total_sessions
       FROM walk_sessions
       WHERE user_id = $1`,
      [userId, today, weekStart],
    ),
    query(
      `SELECT walk_date AS date,
              COALESCE(sum(steps), 0)::int AS steps,
              COALESCE(sum(distance_meters), 0)::int AS distance_meters,
              COALESCE(sum(duration_seconds), 0)::int AS duration_seconds,
              count(*)::int AS sessions
       FROM walk_sessions
       WHERE user_id = $1 AND walk_date >= $2
       GROUP BY walk_date
       ORDER BY walk_date DESC`,
      [userId, sinceDate],
    ),
    query(
      `SELECT id, walk_date, started_at, ended_at, duration_seconds, steps, distance_meters, source, note, created_at
       FROM walk_sessions
       WHERE user_id = $1
       ORDER BY walk_date DESC, started_at DESC, created_at DESC
       LIMIT $2`,
      [userId, limit],
    ),
  ]);

  const s = summaryRes.rows[0];
  res.json({
    summary: {
      todaySteps: s.today_steps,
      todayDistanceKm: round2(s.today_meters / 1000),
      todayDurationSeconds: s.today_duration_seconds,
      todaySessions: s.today_sessions,
      weekSteps: s.week_steps,
      weekDistanceKm: round2(s.week_meters / 1000),
      weekDurationSeconds: s.week_duration_seconds,
      weekSessions: s.week_sessions,
      totalSteps: s.total_steps,
      totalDistanceKm: round2(s.total_meters / 1000),
      totalDurationSeconds: s.total_duration_seconds,
      totalSessions: s.total_sessions,
    },
    daily: dailyRes.rows.map((r) => ({
      date: isoDate(r.date),
      steps: r.steps,
      distanceMeters: r.distance_meters,
      distanceKm: round2(r.distance_meters / 1000),
      durationSeconds: r.duration_seconds,
      sessions: r.sessions,
    })),
    sessions: sessionsRes.rows.map(toWalkSession),
  });
});

walksRouter.post('/walks', async (req, res) => {
  requireClientTarget(req);
  if (req.accessAs !== 'self') throw forbidden('Only the user can record their own walk sessions.');

  const b = v.jsonObject(req.body, 'body');
  const source = b.source === undefined
    ? 'sensor_gps'
    : v.oneOf(b.source, 'source', WALK_SOURCES);

  const endedAt = b.endedAt === undefined ? new Date() : v.timestamp(b.endedAt, 'endedAt');
  const startedAt = b.startedAt === undefined
    ? new Date(endedAt.getTime() - ((typeof b.durationSeconds === 'number' ? b.durationSeconds : 0) * 1000))
    : v.timestamp(b.startedAt, 'startedAt');

  if (endedAt.getTime() < startedAt.getTime()) {
    throw badRequest('endedAt must be after startedAt.', 'invalid_walk_time');
  }

  const rawDuration = b.durationSeconds === undefined
    ? Math.max(0, Math.round((endedAt.getTime() - startedAt.getTime()) / 1000))
    : v.number(b.durationSeconds, 'durationSeconds', { min: 0, max: 86400, integer: true });

  const steps = b.steps === undefined
    ? 0
    : v.number(b.steps, 'steps', { min: 0, max: 500000, integer: true });

  let distanceMeters = 0;
  if (b.distanceMeters !== undefined) {
    distanceMeters = v.number(b.distanceMeters, 'distanceMeters', { min: 0, max: 500000, integer: true });
  } else if (b.distanceKm !== undefined) {
    const km = v.number(b.distanceKm, 'distanceKm', { min: 0, max: 500 });
    distanceMeters = Math.round(km * 1000);
  }

  if (steps === 0 && distanceMeters === 0 && rawDuration < 5) {
    throw badRequest('Walk has no steps or distance recorded yet.', 'empty_walk');
  }
  if (source === 'manual' && steps === 0 && distanceMeters === 0) {
    throw badRequest('Enter steps or kilometers for a manual walk log.', 'empty_walk');
  }

  const walkDate = b.walkDate === undefined ? isoDate(startedAt) : v.dateKey(b.walkDate, 'walkDate');
  const note = b.note === undefined || b.note === null ? '' : v.string(b.note, 'note', { max: 240 });

  const { rows } = await query(
    `INSERT INTO walk_sessions (
       user_id, walk_date, started_at, ended_at, duration_seconds, steps, distance_meters, source, note
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id, walk_date, started_at, ended_at, duration_seconds, steps, distance_meters, source, note, created_at`,
    [
      req.targetUser.id,
      walkDate,
      startedAt.toISOString(),
      endedAt.toISOString(),
      rawDuration,
      steps,
      distanceMeters,
      source,
      note,
    ],
  );

  res.status(201).json({ session: toWalkSession(rows[0]) });
});

// Automatic daily steps from the phone (no Start/Stop): one "auto" entry per
// day, updated every time the app syncs. Body: { days: [{ date, steps, distanceMeters? }] }
// (last 14 days). A day never goes down (e.g. a second phone reporting less).
walksRouter.put('/walks/auto', async (req, res) => {
  requireClientTarget(req);
  if (req.accessAs !== 'self') throw forbidden('Only the user\'s own phone can report their steps.');
  const b = v.jsonObject(req.body, 'body');
  if (!Array.isArray(b.days) || b.days.length === 0 || b.days.length > 14) {
    throw badRequest('days must be a list of 1–14 days.', 'invalid_body');
  }
  const today = isoDate();
  const saved = [];
  for (const d of b.days) {
    const day = v.jsonObject(d, 'day');
    const date = v.dateKey(day.date, 'date');
    // Phones may be a few hours ahead of the server's date (time zones).
    if (date > addDays(today, 1) || date < addDays(today, -14)) continue;
    const steps = v.number(day.steps, 'steps', { min: 0, max: 200000, integer: true });
    const distanceMeters = day.distanceMeters === undefined || day.distanceMeters === null
      ? 0 : v.number(day.distanceMeters, 'distanceMeters', { min: 0, max: 300000, integer: true });
    if (steps === 0 && distanceMeters === 0) continue;
    const { rows } = await query(
      `INSERT INTO walk_sessions (user_id, walk_date, started_at, ended_at, duration_seconds, steps, distance_meters, source, note)
       VALUES ($1, $2, $2::date, now(), 0, $3, $4, 'auto', 'Counted automatically by the phone')
       ON CONFLICT (user_id, walk_date) WHERE source = 'auto' DO UPDATE SET
         steps = GREATEST(walk_sessions.steps, EXCLUDED.steps),
         distance_meters = GREATEST(walk_sessions.distance_meters, EXCLUDED.distance_meters),
         ended_at = now()
       RETURNING id, walk_date, started_at, ended_at, duration_seconds, steps, distance_meters, source, note, created_at`,
      [req.targetUser.id, date, steps, distanceMeters]);
    saved.push(toWalkSession(rows[0]));
  }
  res.json({ days: saved });
});

walksRouter.delete('/walks/:walkId', selfOrAdmin, async (req, res) => {
  requireClientTarget(req);
  const walkId = v.string(req.params.walkId, 'walkId', { max: 128, allowEmpty: false });
  const { rowCount } = await query(
    `DELETE FROM walk_sessions WHERE id = $1 AND user_id = $2`,
    [walkId, req.targetUser.id],
  );
  if (rowCount === 0) throw notFound('Walk record not found.', 'walk_not_found');
  res.json({ ok: true });
});
