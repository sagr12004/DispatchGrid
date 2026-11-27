import { Router } from 'express';
import { z } from 'zod';
import {
  reportDelay,
  respondToAssignment,
  updateProgress,
} from '../../scheduling/assignment.ts';
import {
  getOverview,
  getProfile,
  listAssignments,
  listNotifications,
  listUnavailability,
  reportUnavailability,
} from '../../technician/service.ts';
import { shareLocation } from '../../tracking/service.ts';
import { pushTracking, referenceForAssignment } from '../realtime.ts';
import { authenticate } from '../middleware/authenticate.ts';
import { requirePermission } from '../middleware/authorize.ts';

export const technicianRouter = Router();

technicianRouter.use(authenticate);

const idParam = z.object({ id: z.uuid() });

const respondBody = z.object({
  decision: z.enum(['ACCEPT', 'REJECT']),
  reason: z.string().min(5).max(500).optional(),
});

const progressBody = z.object({
  update: z.enum(['ON_THE_WAY', 'ARRIVED', 'START_WORK', 'COMPLETE']),
  note: z.string().max(500).optional(),
});

const locationBody = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

const delayBody = z.object({
  minutes: z.number().int().min(5).max(480),
  reason: z.string().min(5, 'Say what is holding you up.').max(500),
});

const unavailabilityBody = z.object({
  kind: z.enum(['LEAVE', 'SICK', 'TRAINING', 'EMERGENCY', 'OTHER']),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  reason: z.string().max(500).optional(),
});

technicianRouter.get('/overview', requirePermission('assignment:read:own'), async (req, res) => {
  res.json({ overview: await getOverview(req.auth!.userId) });
});

technicianRouter.get('/profile', requirePermission('assignment:read:own'), async (req, res) => {
  res.json({ profile: await getProfile(req.auth!.userId) });
});

/** Only ever this technician's own work, filtered in SQL rather than afterwards. */
technicianRouter.get('/jobs', requirePermission('assignment:read:own'), async (req, res) => {
  res.json({ jobs: await listAssignments(req.auth!.userId) });
});

technicianRouter.post('/jobs/:id/respond', requirePermission('assignment:respond'), async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { decision, reason } = respondBody.parse(req.body);
  res.json(await respondToAssignment(req.auth!.userId, id, decision, reason));
});

technicianRouter.post('/jobs/:id/progress', requirePermission('job:status:update'), async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { update, note } = progressBody.parse(req.body);
  res.json(await updateProgress(req.auth!.userId, id, update, note));
});

technicianRouter.post('/jobs/:id/location', requirePermission('job:status:update'), async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { latitude, longitude } = locationBody.parse(req.body);
  await shareLocation(req.auth!.userId, id, latitude, longitude);
  const reference = await referenceForAssignment(id);
  if (reference) await pushTracking(reference);
  res.status(204).send();
});

technicianRouter.post('/jobs/:id/delay', requirePermission('job:status:update'), async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { minutes, reason } = delayBody.parse(req.body);
  await reportDelay(req.auth!.userId, id, minutes, reason);
  const reference = await referenceForAssignment(id);
  if (reference) await pushTracking(reference);
  res.status(204).send();
});

technicianRouter.get('/unavailability', requirePermission('availability:report'), async (req, res) => {
  res.json({ periods: await listUnavailability(req.auth!.userId) });
});

technicianRouter.post('/unavailability', requirePermission('availability:report'), async (req, res) => {
  const body = unavailabilityBody.parse(req.body);
  res.status(201).json(await reportUnavailability(req.auth!.userId, body));
});

technicianRouter.get('/notifications', requirePermission('notification:read:own'), async (req, res) => {
  res.json({ notifications: await listNotifications(req.auth!.userId) });
});
