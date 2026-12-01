// Admin / Super Admin endpoints.
//
//   GET /api/admin/stats                    dashboard counts
//   GET /api/admin/overview                 Super Admin dashboard (Super Admin only)
//   GET /api/admin/trainers?archived=false  trainers (super admin: all;
//                                           admin: the trainers they manage)
//
// New Admin and Trainer accounts are created through invitations
// (routes/invitations.js). Activate / deactivate and access switches:
// PATCH /api/users/:userId { isArchived } / { permissions } (routes/users.js).

import { Router } from 'express';
import { query } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { USER_COLUMNS, TRAINER_NAME_COLUMN, toPublicUser } from '../users/userModel.js';
import { SELECT_INVITATION, toInvitation } from './invitations.js';
import * as v from '../validate.js';
import { badRequest, forbidden } from '../errors.js';
import { canActAsTrainer, hasPermission, normaliseWhatsapp } from '../users/userModel.js';
import { getSetting, setSetting } from '../settings.js';
import { loadClientProgressSummaries } from './progress.js';
import { createNotification } from '../notifications.js';

export const adminRouter = Router();
adminRouter.use(requireAuth, requireRole('admin'));

adminRouter.get('/stats', async (req, res) => {
  const { rows } = await query(`
    SELECT
      count(*) FILTER (WHERE role = 'client' AND NOT is_archived)::int AS clients,
      count(*) FILTER (WHERE role = 'client' AND is_archived)::int     AS archived_clients,
      count(*) FILTER (WHERE role = 'client' AND NOT is_archived AND trainer_id IS NULL)::int AS unassigned_clients,
      count(*) FILTER (WHERE role = 'trainer' AND NOT is_archived)::int AS trainers,
      count(*) FILTER (WHERE role = 'trainer' AND NOT is_archived AND managed_by = $1)::int AS my_trainers,
      count(*) FILTER (WHERE role = 'admin' AND NOT is_archived)::int   AS admins,
      count(*) FILTER (WHERE role = 'super_admin' AND NOT is_archived)::int AS super_admins,
      (SELECT count(*)::int FROM invitations i
        WHERE i.used_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()
          AND ($2 OR i.invited_by = $1)) AS pending_invitations
    FROM users`, [req.user.id, req.user.role === 'super_admin']);
  const r = rows[0];
  res.json({
    clients: r.clients,
    archivedClients: r.archived_clients,
    unassignedClients: r.unassigned_clients,
    trainers: r.trainers,
    myTrainers: r.my_trainers,
    admins: r.admins,
    superAdmins: r.super_admins,
    pendingInvitations: r.pending_invitations,
  });
});

adminRouter.get('/trainers', async (req, res) => {
  // archived: false (default) = active trainers, true = deactivated, any = both.
  const archivedParam = req.query.archived === undefined ? 'false' : v.oneOf(req.query.archived, 'archived', ['true', 'false', 'any']);
  const params = [archivedParam === 'any' ? null : archivedParam === 'true'];
  let scope = '';
  // ?scope=all: every trainer in the gym (Admins need "View all users"), used
  // when assigning users to trainers. Otherwise an Admin sees only their own.
  // ?assignable=true (with scope=all): also include active Super Admins and
  // Admins with "act_as_trainer" so they can be assigned clients too.
  const all = req.query.scope === 'all';
  const assignable = all && req.query.assignable === 'true';
  if (all && req.user.role === 'admin' && !hasPermission(req.user, 'view_users')) {
    throw forbidden('Your account does not have access to this.', 'no_permission');
  }
  const roleFilter = assignable
    ? `(role = 'trainer' OR role = 'super_admin' OR (role = 'admin' AND 'act_as_trainer' = ANY(permissions)))`
    : `role = 'trainer'`;
  if (req.user.role === 'admin' && !all) {
    params.push(req.user.id);
    scope = 'AND managed_by = $2';
  }
  const { rows } = await query(
    `SELECT ${USER_COLUMNS},
            (SELECT m.display_name FROM users m WHERE m.id = users.managed_by) AS manager_name,
            (SELECT count(*)::int FROM users c
              WHERE c.trainer_id = users.id AND c.role = 'client' AND NOT c.is_archived) AS client_count
     FROM users WHERE ${roleFilter} AND ($1::boolean IS NULL OR is_archived = $1) ${scope}
     ORDER BY CASE role WHEN 'trainer' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, display_name, email`, params);
  res.json({
    trainers: rows.map((r) => ({ ...toPublicUser(r), managerName: r.manager_name, clientCount: r.client_count })),
  });
});

// ── Move users between trainers ─────────────────────────────────────────────
// POST /api/admin/trainers/:id/move-users  { toTrainerId }
// Moves every user of trainer :id to another active trainer (or to nobody with
// toTrainerId: null). Super Admin, or an Admin with "View all users".
adminRouter.post('/trainers/:id/move-users', async (req, res) => {
  if (req.user.role === 'admin' && !hasPermission(req.user, 'view_users')) {
    throw forbidden('Your account does not have access to this.', 'no_permission');
  }
  const fromId = v.string(req.params.id, 'id', { max: 128, allowEmpty: false });
  const toId = req.body?.toTrainerId === null ? null : v.string(req.body?.toTrainerId, 'toTrainerId', { max: 128, allowEmpty: false });
  const { rows: from } = await query('SELECT role, permissions FROM users WHERE id = $1', [fromId]);
  if (!from[0] || !canActAsTrainer(from[0])) throw badRequest('Trainer not found.', 'invalid_trainer');
  let toTrainer = null;
  if (toId !== null) {
    if (toId === fromId) throw badRequest('Choose a different trainer.', 'same_trainer');
    const { rows: to } = await query('SELECT id, display_name, email, role, is_archived, permissions FROM users WHERE id = $1', [toId]);
    toTrainer = to[0];
    if (!toTrainer || toTrainer.is_archived || !canActAsTrainer(toTrainer)) throw badRequest('Choose an active trainer.', 'invalid_trainer');
  }
  const { rows: movedRows, rowCount } = await query(
    "UPDATE users SET trainer_id = $1 WHERE trainer_id = $2 AND role = 'client' RETURNING id, display_name, email",
    [toId, fromId],
  );
  if (toTrainer && movedRows.length) {
    const tName = toTrainer.display_name || toTrainer.email || 'Your trainer';
    for (const c of movedRows) {
      await createNotification({
        userId: c.id,
        type: 'trainer_assigned',
        title: 'Trainer assigned',
        body: `${tName} is now your assigned trainer.`,
        link: '/home',
        meta: { trainerId: toTrainer.id },
      });
    }
    if (toTrainer.id !== req.user.id) {
      await createNotification({
        userId: toTrainer.id,
        type: 'trainer_assigned',
        title: 'New users assigned',
        body: `${movedRows.length} user${movedRows.length === 1 ? ' was' : 's were'} assigned to you.`,
        link: '/trainer',
        meta: { count: movedRows.length },
      });
    }
  }
  res.json({ moved: rowCount });
});

// ── Super Admin dashboard ───────────────────────────────────────────────────
// GET /api/admin/overview   (Super Admin only) everything the dashboard shows,
// in one request. Only real numbers from the database.
// ── App settings (Super Admin only) ─────────────────────────────────────────
// supportWhatsapp: shown to deactivated users on the sign-in page.
adminRouter.get('/settings', requireRole('super_admin'), async (_req, res) => {
  res.json({ settings: { supportWhatsapp: await getSetting('support_whatsapp') } });
});

adminRouter.put('/settings', requireRole('super_admin'), async (req, res) => {
  v.jsonObject(req.body, 'body');
  if (req.body.supportWhatsapp !== undefined) {
    const number = normaliseWhatsapp(req.body.supportWhatsapp);
    if (number === undefined) {
      throw badRequest('Enter a valid WhatsApp number with country code, e.g. +91 98765 43210.', 'invalid_whatsapp');
    }
    await setSetting('support_whatsapp', number, req.user.id);
  }
  res.json({ settings: { supportWhatsapp: await getSetting('support_whatsapp') } });
});

adminRouter.get('/progress', async (req, res) => {
  if (req.user.role === 'admin' && !hasPermission(req.user, 'view_users')) {
    throw forbidden('Your account does not have access to this.', 'no_permission');
  }
  res.json(await loadClientProgressSummaries());
});

export async function loadAdminActivity() {
  const today = new Date().toISOString().slice(0, 10);
  const [summaryQ, trainerQ, eventsQ] = await Promise.all([
    query(
      `SELECT
         (SELECT count(*)::int FROM workouts WHERE workout_date = $1) AS workouts_today,
         (SELECT count(*)::int FROM workouts w
           WHERE w.workout_date = $1
             AND EXISTS (SELECT 1 FROM workout_items i WHERE i.workout_id = w.id)
             AND NOT EXISTS (SELECT 1 FROM workout_items i WHERE i.workout_id = w.id AND i.completed_at IS NULL)) AS workouts_completed_today,
         (SELECT count(*)::int FROM meal_logs WHERE log_date = $1) AS meals_logged_today,
         (SELECT count(*)::int FROM messages WHERE sent_at >= now() - interval '24 hours') AS messages_24h,
         (SELECT count(*)::int FROM users WHERE role = 'client' AND NOT is_archived AND NOT profile_completed) AS incomplete_profiles,
         (SELECT count(*)::int FROM users WHERE role = 'client' AND NOT is_archived AND trainer_id IS NULL) AS unassigned_users,
         (SELECT count(*)::int FROM workouts WHERE created_at >= now() - interval '7 days') AS workouts_sent_7d,
         (SELECT count(*)::int FROM nutrition_plans WHERE created_at >= now() - interval '7 days') AS nutrition_plans_7d`,
      [today],
    ),
    query(
      `SELECT * FROM (
         SELECT u.id, u.display_name, u.email, u.role,
                (SELECT count(*)::int FROM users c WHERE c.trainer_id = u.id AND c.role = 'client' AND NOT c.is_archived) AS client_count,
                (SELECT count(*)::int FROM workouts w WHERE w.sent_by = u.id AND w.created_at >= now() - interval '7 days') AS workouts_sent_7d,
                (SELECT count(*)::int FROM nutrition_plans n WHERE n.sent_by = u.id AND n.created_at >= now() - interval '7 days') AS nutrition_plans_7d,
                (SELECT count(*)::int FROM messages m WHERE m.sender_id = u.id AND m.sent_at >= now() - interval '7 days') AS messages_7d
         FROM users u
         WHERE NOT u.is_archived
           AND (u.role = 'trainer' OR u.role = 'super_admin' OR (u.role = 'admin' AND 'act_as_trainer' = ANY(u.permissions)))
       ) t
       ORDER BY workouts_sent_7d + nutrition_plans_7d + messages_7d DESC, client_count DESC, display_name`,
    ),
    query(
      `SELECT * FROM (
         SELECT w.id, 'workout_sent'::text AS kind,
                w.title AS title,
                ('Workout sent to ' || COALESCE(u.display_name, u.email) || ' · for ' || to_char(w.workout_date, 'YYYY-MM-DD')) AS subtitle,
                w.user_id AS target_id,
                w.created_at AS timestamp
         FROM workouts w JOIN users u ON u.id = w.user_id
         UNION ALL
         SELECT n.id, 'diet_sent'::text AS kind,
                n.title AS title,
                ('Diet plan sent to ' || COALESCE(u.display_name, u.email)) AS subtitle,
                n.user_id AS target_id,
                n.created_at AS timestamp
         FROM nutrition_plans n JOIN users u ON u.id = n.user_id
         UNION ALL
         SELECT u.id, 'user_joined'::text AS kind,
                COALESCE(u.display_name, u.email) AS title,
                CASE WHEN u.profile_completed THEN 'New user signed up · profile complete'
                     ELSE 'New user signed up · profile incomplete' END AS subtitle,
                u.id AS target_id,
                u.created_at AS timestamp
         FROM users u WHERE u.role = 'client'
         UNION ALL
         SELECT cf.id, 'feedback'::text AS kind,
                (CASE WHEN cf.author_role = 'client' THEN 'User feedback' ELSE 'Coach feedback' END) AS title,
                (COALESCE(cf.author_name, 'Member') || ': ' || left(cf.message, 80)) AS subtitle,
                cf.client_id AS target_id,
                cf.created_at AS timestamp
         FROM coach_feedback cf
       ) ev
       ORDER BY timestamp DESC
       LIMIT 15`,
    ),
  ]);
  const s = summaryQ.rows[0];
  return {
    summary: {
      workoutsToday: s.workouts_today,
      workoutsCompletedToday: s.workouts_completed_today,
      mealsLoggedToday: s.meals_logged_today,
      messages24h: s.messages_24h,
      incompleteProfiles: s.incomplete_profiles,
      unassignedUsers: s.unassigned_users,
      workoutsSent7d: s.workouts_sent_7d,
      nutritionPlans7d: s.nutrition_plans_7d,
    },
    trainerActivity: trainerQ.rows.map((r) => ({
      uid: r.id,
      displayName: r.display_name,
      email: r.email,
      role: r.role,
      clientCount: r.client_count,
      workoutsSent7d: r.workouts_sent_7d,
      nutritionPlans7d: r.nutrition_plans_7d,
      messages7d: r.messages_7d,
    })),
    recentEvents: eventsQ.rows.map((e) => ({
      id: e.id,
      kind: e.kind,
      title: e.title,
      subtitle: e.subtitle,
      targetId: e.target_id,
      timestamp: e.timestamp,
    })),
  };
}

adminRouter.get('/activity', async (req, res) => {
  if (req.user.role === 'admin' && !hasPermission(req.user, 'view_users')) {
    throw forbidden('Your account does not have access to this.', 'no_permission');
  }
  res.json(await loadAdminActivity());
});

adminRouter.get('/overview', requireRole('super_admin'), async (_req, res) => {
  const [counts, invitationCounts, latestInvitations, signups, recentUsers, trainers, library, activity] = await Promise.all([
    query(`
      SELECT
        count(*) FILTER (WHERE role = 'admin' AND NOT is_archived)::int    AS admins,
        count(*) FILTER (WHERE role = 'trainer' AND NOT is_archived)::int  AS trainers,
        count(*) FILTER (WHERE role = 'client' AND NOT is_archived)::int   AS users,
        count(*) FILTER (WHERE role = 'client' AND is_archived)::int       AS inactive_users,
        count(*) FILTER (WHERE role = 'client' AND NOT is_archived AND trainer_id IS NULL)::int AS unassigned_users,
        count(*) FILTER (WHERE role = 'client' AND NOT is_archived AND profile_completed)::int  AS profiles_completed,
        count(*) FILTER (WHERE role = 'admin' AND created_at >= date_trunc('month', now()))::int   AS new_admins,
        count(*) FILTER (WHERE role = 'trainer' AND created_at >= date_trunc('month', now()))::int AS new_trainers,
        count(*) FILTER (WHERE role = 'client' AND created_at >= date_trunc('month', now()))::int  AS new_users
      FROM users`),
    query(`
      SELECT
        count(*) FILTER (WHERE used_at IS NULL AND revoked_at IS NULL AND expires_at > now())::int AS pending,
        count(*) FILTER (WHERE used_at IS NOT NULL)::int AS used,
        count(*) FILTER (WHERE used_at IS NULL AND revoked_at IS NULL AND expires_at <= now())::int AS expired,
        count(*) FILTER (WHERE used_at IS NULL AND revoked_at IS NOT NULL)::int AS revoked
      FROM invitations`),
    query(`${SELECT_INVITATION} ORDER BY i.created_at DESC LIMIT 5`),
    // New Users per month, last 6 months including this one (months without sign-ups = 0).
    query(`
      SELECT to_char(m, 'YYYY-MM') AS month,
             (SELECT count(*)::int FROM users
               WHERE role = 'client' AND created_at >= m AND created_at < m + interval '1 month') AS count
      FROM generate_series(date_trunc('month', now()) - interval '5 months', date_trunc('month', now()), interval '1 month') AS m
      ORDER BY m`),
    query(`SELECT ${USER_COLUMNS}, ${TRAINER_NAME_COLUMN} FROM users
           WHERE role = 'client' ORDER BY created_at DESC LIMIT 5`),
    query(`
      SELECT ${USER_COLUMNS},
             (SELECT m.display_name FROM users m WHERE m.id = users.managed_by) AS manager_name,
             (SELECT count(*)::int FROM users c
               WHERE c.trainer_id = users.id AND c.role = 'client' AND NOT c.is_archived) AS client_count
      FROM users WHERE role = 'trainer' AND NOT is_archived
      ORDER BY client_count DESC, display_name, email`),
    query(`
      SELECT (SELECT count(*)::int FROM workout_videos) AS videos,
             (SELECT count(*)::int FROM workout_categories) AS categories,
             (SELECT count(*)::int FROM workouts) AS workouts_sent,
             (SELECT count(*)::int FROM foods) AS foods,
             (SELECT count(*)::int FROM nutrition_plans) AS nutrition_plans,
             (SELECT count(*)::int FROM workouts w WHERE EXISTS (SELECT 1 FROM workout_items i WHERE i.workout_id = w.id)
                AND NOT EXISTS (SELECT 1 FROM workout_items i WHERE i.workout_id = w.id AND i.completed_at IS NULL)) AS workouts_completed`),
    loadAdminActivity(),
  ]);

  const c = counts.rows[0];
  res.json({
    totals: {
      admins: c.admins, trainers: c.trainers, users: c.users,
      newThisMonth: { admins: c.new_admins, trainers: c.new_trainers, users: c.new_users },
    },
    users: {
      active: c.users,
      inactive: c.inactive_users,
      unassigned: c.unassigned_users,
      profilesCompleted: c.profiles_completed,
      signupsByMonth: signups.rows,
      recent: recentUsers.rows.map((r) => toPublicUser(r)),
    },
    invitations: { ...invitationCounts.rows[0], latest: latestInvitations.rows.map(toInvitation) },
    trainers: trainers.rows.map((r) => ({ ...toPublicUser(r), managerName: r.manager_name, clientCount: r.client_count })),
    library: {
      videos: library.rows[0].videos,
      categories: library.rows[0].categories,
      workoutsSent: library.rows[0].workouts_sent,
      workoutsCompleted: library.rows[0].workouts_completed,
      foods: library.rows[0].foods,
      nutritionPlans: library.rows[0].nutrition_plans,
    },
    activity,
  });
});
