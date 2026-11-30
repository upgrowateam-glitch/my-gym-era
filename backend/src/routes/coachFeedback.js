// Phase 9: Bidirectional coaching feedback between Trainer and assigned User,
// plus chronological feedback history.
//
// Mounted under /api/users/:userId/coach-feedback (behind userAccess):
//   GET  /api/users/:userId/coach-feedback    feedback history for this user
//   POST /api/users/:userId/coach-feedback    submit trainer or user feedback

import { Router } from 'express';
import { query } from '../db.js';
import { badRequest, forbidden } from '../errors.js';
import * as v from '../validate.js';

export const FEEDBACK_TOPICS = ['workout', 'diet', 'overall'];

export const toCoachFeedback = (r) => ({
  id: r.id,
  clientId: r.client_id,
  clientName: r.client_name ?? null,
  authorId: r.author_id,
  authorName: r.author_name,
  authorRole: r.author_role,
  topic: r.topic,
  rating: r.rating,
  message: r.message,
  createdAt: r.created_at,
});

export const coachFeedbackRouter = Router({ mergeParams: true });

coachFeedbackRouter.get('/', async (req, res) => {
  if (req.targetUser.role !== 'client') {
    throw badRequest('Coaching feedback belongs to User accounts.', 'not_a_user_account');
  }
  const { rows } = await query(
    `SELECT * FROM coach_feedback WHERE client_id = $1 ORDER BY created_at DESC LIMIT 100`,
    [req.targetUser.id],
  );
  res.json({ feedback: rows.map(toCoachFeedback) });
});

coachFeedbackRouter.post('/', async (req, res) => {
  if (req.targetUser.role !== 'client') {
    throw badRequest('Coaching feedback belongs to User accounts.', 'not_a_user_account');
  }
  // Clients post as 'client'; assigned Trainers and Admins post as 'trainer' / 'admin'.
  // userAccess already verified that trainers can only reach their own assigned users.
  const b = v.jsonObject(req.body, 'body');
  const topic = b.topic === undefined || b.topic === null ? 'overall' : v.oneOf(b.topic, 'topic', FEEDBACK_TOPICS);
  const message = v.string(b.message, 'Feedback message', { max: 2000, allowEmpty: false }).trim();
  if (!message) throw badRequest('Please enter a feedback message.', 'empty_message');
  const rating = b.rating === undefined || b.rating === null
    ? null
    : v.number(b.rating, 'Rating', { min: 1, max: 5, integer: true });

  let authorRole;
  if (req.accessAs === 'self') {
    if (req.user.role !== 'client') throw forbidden();
    authorRole = 'client';
  } else if (req.user.role === 'trainer') {
    authorRole = 'trainer';
  } else {
    authorRole = 'admin';
  }

  const { rows } = await query(
    `INSERT INTO coach_feedback (client_id, author_id, author_name, author_role, topic, rating, message)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [req.targetUser.id, req.user.id, req.user.display_name || req.user.email, authorRole, topic, rating, message],
  );
  res.status(201).json({ entry: toCoachFeedback(rows[0]) });
});
