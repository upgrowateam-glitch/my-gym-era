// Phase 8: Progress tracking (weight history, BMI history, workout completion,
// daily activity, optional progress photos, weekly progress report, and
// staff client progress summaries).
//
// Per-user routes (mounted under /api/users/:userId after userAccess):
//   GET    /api/users/:userId/progress?days=14         full progress report
//   POST   /api/users/:userId/progress-photos          add a progress photo (user themself)
//   DELETE /api/users/:userId/progress-photos/:photoId remove a progress photo (user or admin)

import { Router } from 'express';
import { unlink } from 'node:fs/promises';
import path from 'node:path';
import { query } from '../db.js';
import { config } from '../config.js';
import { badRequest, forbidden, notFound } from '../errors.js';
import { selfOrAdmin } from '../middleware/access.js';
import { bmiFor } from '../users/fitnessProfile.js';
import * as v from '../validate.js';

const DAY_MS = 86400000;
const round1 = (n) => Math.round(n * 10) / 10;
const round2 = (n) => Math.round(n * 100) / 100;
const isoDate = (d = new Date()) => (typeof d === 'string' ? d.slice(0, 10) : new Date(d).toISOString().slice(0, 10));
const addDays = (dateKey, n) => new Date(Date.parse(`${dateKey}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
/** Monday-start week key for YYYY-MM-DD (0 = Mon … 6 = Sun). */
const mondayOf = (dateKey) => {
  const wd = (new Date(`${dateKey}T00:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(dateKey, -wd);
};

const baseOf = (req) => config.publicBaseUrl ?? `${req.protocol}://${req.get('host')}`;
const fullUrl = (url, base) => (url && url.startsWith('/') ? base + url : url);

function requireClientTarget(req) {
  if (req.targetUser.role !== 'client') {
    throw badRequest('Progress tracking is for User accounts only.', 'not_a_user_account');
  }
}

function progressPhotoRelPath(url) {
  let pathname;
  try { pathname = new URL(url, 'http://x').pathname; } catch { return null; }
  const m = /^\/uploads\/(progress_photos\/\d{4}-\d{2}\/[A-Za-z0-9-]+\.[a-z0-9]+)$/.exec(pathname);
  return m ? m[1] : null;
}

const toPhoto = (r, base) => ({
  id: r.id,
  imageUrl: fullUrl(r.image_url, base),
  caption: r.caption,
  takenOn: r.taken_on,
  createdAt: r.created_at,
});

/** Loads the user's current diet plan meal count and start date. */
async function loadCurrentDietMeta(userId) {
  const { rows } = await query(
    `SELECT p.created_at, count(DISTINCT i.meal)::int AS meal_count
     FROM nutrition_plans p
     JOIN nutrition_plan_items i ON i.plan_id = p.id
     WHERE p.user_id = $1
     GROUP BY p.id
     ORDER BY p.created_at DESC
     LIMIT 1`,
    [userId],
  );
  return rows[0] ? { mealsPerDay: rows[0].meal_count, fromDate: isoDate(rows[0].created_at) } : null;
}

/** Shared client progress summary query used by both /api/trainer/progress and /api/admin/progress. */
export async function loadClientProgressSummaries({ trainerId = null } = {}) {
  const today = isoDate();
  const weekStart = mondayOf(today);
  const weekEnd = addDays(weekStart, 6);
  const sevenDaysAgo = addDays(today, -6);

  const params = [weekStart, weekEnd, sevenDaysAgo, today];
  let trainerWhere = '';
  if (trainerId) {
    params.push(trainerId);
    trainerWhere = `AND u.trainer_id = $${params.length}`;
  }

  const { rows } = await query(
    `WITH
     latest_weight AS (
       SELECT DISTINCT ON (user_id) user_id, weight, at
       FROM (
         SELECT user_id, weight, COALESCE(completed_at, requested_at) AS at
         FROM weight_requests WHERE status = 'completed' AND weight > 0
         UNION ALL
         SELECT user_id, weight, COALESCE(completed_at, scheduled_date) AS at
         FROM diary_weigh_ins WHERE status = 'completed' AND weight > 0
       ) w
       ORDER BY user_id, at DESC
     ),
     wk_ex AS (
       SELECT w.user_id,
              count(i.id)::int AS planned,
              count(i.completed_at)::int AS done
       FROM workouts w
       JOIN workout_items i ON i.workout_id = w.id
       WHERE w.workout_date BETWEEN $1 AND $2
       GROUP BY w.user_id
     ),
     all_wo AS (
       SELECT w.user_id,
              count(*)::int AS total_workouts,
              count(*) FILTER (
                WHERE EXISTS (SELECT 1 FROM workout_items i WHERE i.workout_id = w.id)
                  AND NOT EXISTS (SELECT 1 FROM workout_items i WHERE i.workout_id = w.id AND i.completed_at IS NULL)
              )::int AS completed_workouts
       FROM workouts w
       GROUP BY w.user_id
     ),
     latest_diet AS (
       SELECT DISTINCT ON (p.user_id)
              p.user_id,
              p.created_at::date AS from_date,
              (SELECT count(DISTINCT i.meal)::int FROM nutrition_plan_items i WHERE i.plan_id = p.id) AS meals_per_day
       FROM nutrition_plans p
       ORDER BY p.user_id, p.created_at DESC
     ),
     wk_meals AS (
       SELECT user_id, count(*)::int AS done
       FROM meal_logs
       WHERE log_date BETWEEN $1 AND $4
       GROUP BY user_id
     ),
     active_7d AS (
       SELECT user_id, count(DISTINCT d)::int AS active_days, max(d) AS last_date
       FROM (
         SELECT w.user_id, i.completed_at::date AS d
         FROM workouts w JOIN workout_items i ON i.workout_id = w.id
         WHERE i.completed_at IS NOT NULL AND i.completed_at::date BETWEEN $3 AND $4
         UNION ALL
         SELECT user_id, log_date AS d FROM meal_logs WHERE log_date BETWEEN $3 AND $4
         UNION ALL
         SELECT user_id, COALESCE(completed_at, scheduled_date)::date AS d
         FROM diary_weigh_ins WHERE status = 'completed' AND COALESCE(completed_at, scheduled_date)::date BETWEEN $3 AND $4
         UNION ALL
         SELECT user_id, taken_on AS d FROM progress_photos WHERE taken_on BETWEEN $3 AND $4
         UNION ALL
         SELECT user_id, walk_date AS d FROM walk_sessions WHERE walk_date BETWEEN $3 AND $4
       ) ev
       GROUP BY user_id
     ),
     walk_stats AS (
       SELECT user_id,
              COALESCE(sum(steps) FILTER (WHERE walk_date = $4), 0)::int AS today_steps,
              COALESCE(sum(distance_meters) FILTER (WHERE walk_date = $4), 0)::int AS today_meters,
              COALESCE(sum(steps) FILTER (WHERE walk_date BETWEEN $1 AND $4), 0)::int AS week_steps,
              COALESCE(sum(distance_meters) FILTER (WHERE walk_date BETWEEN $1 AND $4), 0)::int AS week_meters,
              count(*)::int AS total_sessions
       FROM walk_sessions
       GROUP BY user_id
     ),
     photo_counts AS (
       SELECT user_id, count(*)::int AS photos_count FROM progress_photos GROUP BY user_id
     )
     SELECT u.id, u.display_name, u.email, u.trainer_id, u.created_at,
            cp.data->'fitness'->'body'->>'heightCm' AS height_cm,
            cp.data->'fitness'->'body'->>'weightKg' AS start_weight_kg,
            cp.data->'fitness'->'body'->>'targetWeightKg' AS target_weight_kg,
            lw.weight AS latest_weight_kg, lw.at AS latest_weight_at,
            COALESCE(we.done, 0) AS week_ex_done, COALESCE(we.planned, 0) AS week_ex_planned,
            COALESCE(aw.completed_workouts, 0) AS completed_workouts, COALESCE(aw.total_workouts, 0) AS total_workouts,
            ld.meals_per_day, ld.from_date AS diet_from,
            COALESCE(wm.done, 0) AS week_meals_done,
            COALESCE(a7.active_days, 0) AS active_days_7d,
            a7.last_date AS last_activity_date,
            COALESCE(pc.photos_count, 0) AS photos_count,
            COALESCE(ws.today_steps, 0) AS today_steps,
            COALESCE(ws.today_meters, 0) AS today_meters,
            COALESCE(ws.week_steps, 0) AS week_steps,
            COALESCE(ws.week_meters, 0) AS week_meters,
            COALESCE(ws.total_sessions, 0) AS total_walk_sessions
     FROM users u
     LEFT JOIN client_profiles cp ON cp.user_id = u.id
     LEFT JOIN latest_weight lw ON lw.user_id = u.id
     LEFT JOIN wk_ex we ON we.user_id = u.id
     LEFT JOIN all_wo aw ON aw.user_id = u.id
     LEFT JOIN latest_diet ld ON ld.user_id = u.id
     LEFT JOIN wk_meals wm ON wm.user_id = u.id
     LEFT JOIN active_7d a7 ON a7.user_id = u.id
     LEFT JOIN walk_stats ws ON ws.user_id = u.id
     LEFT JOIN photo_counts pc ON pc.user_id = u.id
     WHERE u.role = 'client' AND NOT u.is_archived ${trainerWhere}
     ORDER BY u.display_name, u.email`,
    params,
  );

  const clients = rows.map((r) => {
    const heightCm = r.height_cm ? Number(r.height_cm) : null;
    const startWeightKg = r.start_weight_kg ? Number(r.start_weight_kg) : null;
    const targetWeightKg = r.target_weight_kg ? Number(r.target_weight_kg) : null;
    const currentWeightKg = r.latest_weight_kg ? Number(r.latest_weight_kg) : startWeightKg;
    const bmi = bmiFor(heightCm, currentWeightKg);

    let weekMealsPlanned = 0;
    if (r.meals_per_day && r.diet_from) {
      const fromKey = isoDate(r.diet_from);
      const effectiveStart = fromKey > weekStart ? fromKey : weekStart;
      if (effectiveStart <= today) {
        const daysCount = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${effectiveStart}T00:00:00Z`)) / DAY_MS) + 1;
        weekMealsPlanned = Math.max(0, daysCount) * r.meals_per_day;
      }
    }
    const weekMealsDone = Math.min(weekMealsPlanned || Infinity, r.week_meals_done);

    return {
      uid: r.id,
      displayName: r.display_name,
      email: r.email,
      trainerId: r.trainer_id,
      currentWeightKg,
      startWeightKg,
      targetWeightKg,
      weightChangeKg: currentWeightKg !== null && startWeightKg !== null ? round1(currentWeightKg - startWeightKg) : null,
      bmi: bmi?.value ?? null,
      bmiCategory: bmi?.category ?? null,
      weekExercisesDone: r.week_ex_done,
      weekExercisesPlanned: r.week_ex_planned,
      weekMealsDone,
      weekMealsPlanned,
      completedWorkouts: r.completed_workouts,
      totalWorkouts: r.total_workouts,
      activeDays7d: r.active_days_7d,
      lastActivityDate: r.last_activity_date ? isoDate(r.last_activity_date) : null,
      photosCount: r.photos_count,
      todaySteps: r.today_steps,
      todayDistanceKm: round2(r.today_meters / 1000),
      weekSteps: r.week_steps,
      weekDistanceKm: round2(r.week_meters / 1000),
      totalWalkSessions: r.total_walk_sessions,
      _todayMeters: r.today_meters,
      _weekMeters: r.week_meters,
    };
  });

  const totals = clients.reduce(
    (acc, c) => {
      acc.weekExercisesDone += c.weekExercisesDone;
      acc.weekExercisesPlanned += c.weekExercisesPlanned;
      acc.weekMealsDone += c.weekMealsDone;
      acc.weekMealsPlanned += c.weekMealsPlanned;
      acc.completedWorkouts += c.completedWorkouts;
      acc.totalWorkouts += c.totalWorkouts;
      acc.todaySteps += c.todaySteps;
      acc._todayMeters += c._todayMeters;
      acc.weekSteps += c.weekSteps;
      acc._weekMeters += c._weekMeters;
      if (c.activeDays7d > 0) acc.activeClients7d += 1;
      return acc;
    },
    {
      clients: clients.length,
      activeClients7d: 0,
      weekExercisesDone: 0,
      weekExercisesPlanned: 0,
      weekMealsDone: 0,
      weekMealsPlanned: 0,
      completedWorkouts: 0,
      totalWorkouts: 0,
      todaySteps: 0,
      _todayMeters: 0,
      weekSteps: 0,
      _weekMeters: 0,
    },
  );

  const cleanClients = clients.map(({ _todayMeters, _weekMeters, ...rest }) => rest);
  return {
    weekStart,
    weekEnd,
    totals: {
      clients: totals.clients,
      activeClients7d: totals.activeClients7d,
      weekExercisesDone: totals.weekExercisesDone,
      weekExercisesPlanned: totals.weekExercisesPlanned,
      weekMealsDone: totals.weekMealsDone,
      weekMealsPlanned: totals.weekMealsPlanned,
      completedWorkouts: totals.completedWorkouts,
      totalWorkouts: totals.totalWorkouts,
      todaySteps: totals.todaySteps,
      todayDistanceKm: round2(totals._todayMeters / 1000),
      weekSteps: totals.weekSteps,
      weekDistanceKm: round2(totals._weekMeters / 1000),
    },
    clients: cleanClients,
  };
}

export const progressRouter = Router({ mergeParams: true });

// ── Full progress report for one user ───────────────────────────────────────
progressRouter.get('/progress', async (req, res) => {
  requireClientTarget(req);
  const userId = req.targetUser.id;
  const days = req.query.days === undefined
    ? 14
    : v.number(Number(req.query.days), 'days', { min: 7, max: 30, integer: true });
  const today = isoDate();
  const currentWeekStart = mondayOf(today);
  const earliestWeekStart = addDays(currentWeekStart, -21); // 4 weeks (28 days)
  const activityStart = addDays(today, -(days - 1));
  const queryStart = earliestWeekStart < activityStart ? earliestWeekStart : activityStart;

  const [profileRes, weightRes, pendingRes, workoutsRes, exDailyRes, mealsRes, photosRes, walkDailyRes, walkSummaryRes, dietMeta] = await Promise.all([
    query(`SELECT data FROM client_profiles WHERE user_id = $1`, [userId]),
    query(
      `SELECT id, COALESCE(completed_at, requested_at) AS at, weight, 'admin' AS source
         FROM weight_requests WHERE user_id = $1 AND status = 'completed' AND weight > 0
       UNION ALL
       SELECT id, COALESCE(completed_at, scheduled_date) AS at, weight, 'diary' AS source
         FROM diary_weigh_ins WHERE user_id = $1 AND status = 'completed' AND weight > 0
       ORDER BY at ASC`,
      [userId],
    ),
    query(`SELECT count(*)::int AS n FROM weight_requests WHERE user_id = $1 AND status = 'pending'`, [userId]),
    query(
      `SELECT w.id, w.title, w.workout_date,
              count(i.id)::int AS total_items,
              count(i.completed_at)::int AS done_items
       FROM workouts w
       LEFT JOIN workout_items i ON i.workout_id = w.id
       WHERE w.user_id = $1
       GROUP BY w.id
       ORDER BY w.workout_date DESC, w.created_at DESC`,
      [userId],
    ),
    query(
      `SELECT w.workout_date AS date,
              count(i.id)::int AS planned,
              count(i.completed_at)::int AS done
       FROM workouts w
       JOIN workout_items i ON i.workout_id = w.id
       WHERE w.user_id = $1 AND w.workout_date BETWEEN $2 AND $3
       GROUP BY w.workout_date`,
      [userId, queryStart, addDays(currentWeekStart, 6)],
    ),
    query(
      `SELECT log_date AS date, count(*)::int AS done
       FROM meal_logs WHERE user_id = $1 AND log_date BETWEEN $2 AND $3
       GROUP BY log_date`,
      [userId, queryStart, today],
    ),
    query(
      `SELECT id, image_url, caption, taken_on, created_at
       FROM progress_photos WHERE user_id = $1
       ORDER BY taken_on DESC, created_at DESC`,
      [userId],
    ),
    query(
      `SELECT walk_date AS date,
              COALESCE(sum(steps), 0)::int AS steps,
              COALESCE(sum(distance_meters), 0)::int AS distance_meters
       FROM walk_sessions
       WHERE user_id = $1 AND walk_date BETWEEN $2 AND $3
       GROUP BY walk_date`,
      [userId, queryStart, today],
    ),
    query(
      `SELECT
         COALESCE(sum(steps) FILTER (WHERE walk_date = $2), 0)::int AS today_steps,
         COALESCE(sum(distance_meters) FILTER (WHERE walk_date = $2), 0)::int AS today_meters,
         COALESCE(sum(steps) FILTER (WHERE walk_date BETWEEN $3 AND $2), 0)::int AS week_steps,
         COALESCE(sum(distance_meters) FILTER (WHERE walk_date BETWEEN $3 AND $2), 0)::int AS week_meters,
         COALESCE(sum(steps), 0)::int AS total_steps,
         COALESCE(sum(distance_meters), 0)::int AS total_meters,
         count(*)::int AS total_sessions
       FROM walk_sessions
       WHERE user_id = $1`,
      [userId, today, currentWeekStart],
    ),
    loadCurrentDietMeta(userId),
  ]);

  // 1. Weight & BMI history
  const fitness = profileRes.rows[0]?.data?.fitness ?? null;
  const body = fitness?.body ?? null;
  const heightCm = body?.heightCm ?? null;
  const startKg = body?.weightKg ?? null;
  const targetKg = body?.targetWeightKg ?? null;
  const startBmi = bmiFor(heightCm, startKg);

  const loggedPoints = weightRes.rows.map((r) => {
    const kg = round1(Number(r.weight));
    const bmi = bmiFor(heightCm, kg);
    return {
      id: r.id,
      date: isoDate(r.at),
      recordedAt: r.at,
      weightKg: kg,
      bmi: bmi?.value ?? null,
      bmiCategory: bmi?.category ?? null,
      source: r.source,
    };
  });

  const history = [...loggedPoints];
  const profileTs = fitness?.completedAt || fitness?.updatedAt || req.targetUser.created_at;
  const profileDate = isoDate(profileTs);
  const firstLogged = history[0];
  if (
    startKg !== null
    && (
      !firstLogged
      || (
        new Date(firstLogged.recordedAt).getTime() >= new Date(profileTs).getTime()
        && !(firstLogged.date === profileDate && firstLogged.weightKg === round1(startKg))
      )
    )
  ) {
    history.unshift({
      id: 'profile-baseline',
      date: profileDate,
      recordedAt: profileTs,
      weightKg: round1(startKg),
      bmi: startBmi?.value ?? null,
      bmiCategory: startBmi?.category ?? null,
      source: 'profile',
    });
  }

  const latestPoint = history.at(-1) ?? null;
  const firstPoint = history[0] ?? null;
  const currentKg = latestPoint?.weightKg ?? startKg;
  const baselineKg = startKg ?? firstPoint?.weightKg ?? null;
  const currentBmi = bmiFor(heightCm, currentKg);
  const baselineBmi = startBmi ?? (firstPoint?.bmi !== null && firstPoint?.bmi !== undefined
    ? { value: firstPoint.bmi, category: firstPoint.bmiCategory } : null);

  // 2. Workout completion (overall + recent list)
  const workoutRows = workoutsRes.rows;
  let totalExercises = 0;
  let completedExercises = 0;
  let completedWorkouts = 0;
  for (const w of workoutRows) {
    totalExercises += w.total_items;
    completedExercises += w.done_items;
    if (w.total_items > 0 && w.done_items === w.total_items) completedWorkouts += 1;
  }

  // 3. Daily activity & Weekly report helpers
  const exByDate = new Map(exDailyRes.rows.map((r) => [isoDate(r.date), r]));
  const mealsByDate = new Map(mealsRes.rows.map((r) => [isoDate(r.date), r.done]));
  const walksByDate = new Map(walkDailyRes.rows.map((r) => [isoDate(r.date), r]));
  const weightByDate = new Map();
  for (const p of loggedPoints) weightByDate.set(p.date, p.weightKg);
  const photosByDate = new Map();
  const base = baseOf(req);
  const photos = photosRes.rows.map((r) => {
    const d = isoDate(r.taken_on);
    photosByDate.set(d, (photosByDate.get(d) ?? 0) + 1);
    return toPhoto(r, base);
  });

  const daySummary = (dateKey, includeFuture = false) => {
    const ex = exByDate.get(dateKey);
    const exercisesPlanned = ex?.planned ?? 0;
    const exercisesDone = ex?.done ?? 0;
    const isPastOrToday = dateKey <= today;
    const mealsPlanned = (isPastOrToday || includeFuture) && dietMeta && dateKey >= dietMeta.fromDate
      ? dietMeta.mealsPerDay
      : 0;
    const mealsDone = isPastOrToday
      ? Math.min(mealsPlanned || Infinity, mealsByDate.get(dateKey) ?? 0)
      : 0;
    const weightKg = weightByDate.get(dateKey) ?? null;
    const photoCount = photosByDate.get(dateKey) ?? 0;
    const walk = walksByDate.get(dateKey);
    const walkSteps = isPastOrToday ? (walk?.steps ?? 0) : 0;
    const walkMeters = isPastOrToday ? (walk?.distance_meters ?? 0) : 0;
    const active = exercisesDone > 0 || mealsDone > 0 || weightKg !== null || photoCount > 0 || walkSteps > 0 || walkMeters > 0;
    return {
      date: dateKey,
      exercisesPlanned,
      exercisesDone,
      mealsPlanned,
      mealsDone,
      weightKg,
      photoCount,
      walkSteps,
      walkDistanceKm: round2(walkMeters / 1000),
      active,
    };
  };

  const dailyList = [];
  for (let i = 0; i < days; i++) {
    dailyList.push(daySummary(addDays(activityStart, i)));
  }

  // Current streak ending today (or yesterday if nothing logged yet today)
  let streakDays = 0;
  let cursor = daySummary(today).active ? today : addDays(today, -1);
  for (let i = 0; i < 60; i++) {
    const d = cursor >= queryStart ? daySummary(cursor) : null;
    if (d?.active) {
      streakDays += 1;
      cursor = addDays(cursor, -1);
    } else break;
  }

  // Weekly progress reports (4 weeks: current week first)
  const workoutsByDate = new Map();
  for (const w of workoutRows) {
    const d = isoDate(w.workout_date);
    const entry = workoutsByDate.get(d) ?? { total: 0, completed: 0 };
    entry.total += 1;
    if (w.total_items > 0 && w.done_items === w.total_items) entry.completed += 1;
    workoutsByDate.set(d, entry);
  }

  const weeks = [];
  for (let wIdx = 0; wIdx < 4; wIdx++) {
    const weekStart = addDays(currentWeekStart, -wIdx * 7);
    const weekEnd = addDays(weekStart, 6);
    let workoutsTotal = 0;
    let workoutsCompleted = 0;
    let exercisesPlanned = 0;
    let exercisesDone = 0;
    let mealsPlanned = 0;
    let mealsDone = 0;
    let activeDays = 0;
    let photosCount = 0;
    let walkSteps = 0;
    let walkMetersTotal = 0;
    const weekWeights = [];

    for (let dIdx = 0; dIdx < 7; dIdx++) {
      const dk = addDays(weekStart, dIdx);
      const ds = daySummary(dk, false);
      const wo = workoutsByDate.get(dk);
      if (wo) {
        workoutsTotal += wo.total;
        workoutsCompleted += wo.completed;
      }
      exercisesPlanned += ds.exercisesPlanned;
      exercisesDone += ds.exercisesDone;
      mealsPlanned += ds.mealsPlanned;
      mealsDone += ds.mealsDone;
      if (ds.active) activeDays += 1;
      photosCount += ds.photoCount;
      walkSteps += ds.walkSteps;
      walkMetersTotal += Math.round(ds.walkDistanceKm * 1000);
      if (ds.weightKg !== null) weekWeights.push(ds.weightKg);
    }

    const totalTasks = exercisesPlanned + mealsPlanned;
    const totalDone = exercisesDone + mealsDone;
    const startWeightKg = weekWeights[0] ?? null;
    const endWeightKg = weekWeights.at(-1) ?? null;
    const startWeekBmi = bmiFor(heightCm, startWeightKg);
    const endWeekBmi = bmiFor(heightCm, endWeightKg);

    weeks.push({
      weekStart,
      weekEnd,
      isCurrent: wIdx === 0,
      workoutsTotal,
      workoutsCompleted,
      exercisesPlanned,
      exercisesDone,
      workoutPct: exercisesPlanned ? Math.round((exercisesDone / exercisesPlanned) * 100) : null,
      mealsPlanned,
      mealsDone,
      mealPct: mealsPlanned ? Math.round((mealsDone / mealsPlanned) * 100) : null,
      adherencePct: totalTasks ? Math.round((totalDone / totalTasks) * 100) : null,
      startWeightKg,
      endWeightKg,
      weightChangeKg: startWeightKg !== null && endWeightKg !== null && weekWeights.length > 1
        ? round1(endWeightKg - startWeightKg) : null,
      startBmi: startWeekBmi?.value ?? null,
      endBmi: endWeekBmi?.value ?? null,
      activeDays,
      photosCount,
      walkSteps,
      walkDistanceKm: round2(walkMetersTotal / 1000),
    });
  }

  const ws = walkSummaryRes.rows[0] ?? {};

  res.json({
    weight: {
      currentKg: currentKg !== null ? round1(currentKg) : null,
      startKg: baselineKg !== null ? round1(baselineKg) : null,
      targetKg: targetKg !== null ? round1(targetKg) : null,
      changeKg: currentKg !== null && baselineKg !== null ? round1(currentKg - baselineKg) : null,
      pendingRequests: pendingRes.rows[0].n,
      history,
    },
    bmi: {
      current: currentBmi?.value ?? null,
      category: currentBmi?.category ?? null,
      start: baselineBmi?.value ?? null,
      startCategory: baselineBmi?.category ?? null,
      change: currentBmi && baselineBmi ? round1(currentBmi.value - baselineBmi.value) : null,
      heightCm,
      history: history.filter((h) => h.bmi !== null).map((h) => ({
        id: h.id, date: h.date, bmi: h.bmi, category: h.bmiCategory, weightKg: h.weightKg, source: h.source,
      })),
    },
    workouts: {
      totalWorkouts: workoutRows.length,
      completedWorkouts,
      totalExercises,
      completedExercises,
      completionPct: totalExercises ? Math.round((completedExercises / totalExercises) * 100) : null,
      recentWorkouts: workoutRows.slice(0, 10).map((w) => ({
        id: w.id,
        title: w.title,
        date: isoDate(w.workout_date),
        totalItems: w.total_items,
        doneItems: w.done_items,
        completed: w.total_items > 0 && w.done_items === w.total_items,
      })),
    },
    dailyActivity: {
      days: dailyList,
      activeDays: dailyList.filter((d) => d.active).length,
      streakDays,
    },
    weeklyReport: {
      current: weeks[0],
      weeks,
    },
    walking: {
      todaySteps: ws.today_steps ?? 0,
      todayDistanceKm: round2((ws.today_meters ?? 0) / 1000),
      weekSteps: ws.week_steps ?? 0,
      weekDistanceKm: round2((ws.week_meters ?? 0) / 1000),
      totalSteps: ws.total_steps ?? 0,
      totalDistanceKm: round2((ws.total_meters ?? 0) / 1000),
      totalSessions: ws.total_sessions ?? 0,
    },
    photos,
  });
});

// ── Optional progress photos ────────────────────────────────────────────────
progressRouter.post('/progress-photos', async (req, res) => {
  requireClientTarget(req);
  if (req.accessAs !== 'self') throw forbidden('Only the user can add their progress photos.');
  const b = v.jsonObject(req.body, 'body');
  const rawUrl = v.string(b.imageUrl, 'Photo', { max: 2000, allowEmpty: false });
  const rel = progressPhotoRelPath(rawUrl);
  if (!rel) throw badRequest('Upload a progress photo first.', 'invalid_image');
  const storedUrl = `/uploads/${rel}`;
  const caption = b.caption === undefined || b.caption === null ? '' : v.string(b.caption, 'Caption', { max: 200 }).trim();
  const takenOn = b.takenOn === undefined || b.takenOn === null ? isoDate() : v.dateKey(b.takenOn, 'Date');

  const { rows } = await query(
    `INSERT INTO progress_photos (user_id, image_url, caption, taken_on)
     VALUES ($1, $2, $3, $4) RETURNING id, image_url, caption, taken_on, created_at`,
    [req.targetUser.id, storedUrl, caption, takenOn],
  );
  res.status(201).json({ photo: toPhoto(rows[0], baseOf(req)) });
});

progressRouter.delete('/progress-photos/:photoId', selfOrAdmin, async (req, res) => {
  requireClientTarget(req);
  const { rows } = await query(
    `DELETE FROM progress_photos WHERE id = $1 AND user_id = $2 RETURNING image_url`,
    [req.params.photoId, req.targetUser.id],
  );
  if (!rows[0]) throw notFound('Progress photo not found.', 'photo_not_found');
  const rel = progressPhotoRelPath(rows[0].image_url);
  if (rel) await unlink(path.join(config.uploadDir, rel)).catch(() => {});
  res.json({ ok: true });
});
