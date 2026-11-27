import { Router } from 'express';
import { z } from 'zod';
import {
  decideVerification,
  getJobDetail,
  getOverview,
  listAudit,
  listCompanyNotifications,
  listCustomers,
  listPendingVerifications,
  listQueue,
  listTechnicians,
  listUsers,
} from '../../admin/service.ts';
import { listAllFeedback } from '../../account/service.ts';
import { confirmAssignment } from '../../scheduling/assignment.ts';
import { findCandidates } from '../../scheduling/eligibility.ts';
import { authenticate } from '../middleware/authenticate.ts';
import { requirePermission } from '../middleware/authorize.ts';

export const adminRouter = Router();

adminRouter.use(authenticate);

const referenceParam = z.object({ reference: z.string().min(3).max(40) });

const queueQuery = z.object({
  category: z.string().max(40).optional(),
  state: z
    .enum(['PENDING', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'UNASSIGNED'])
    .optional(),
});

const confirmBody = z.object({
  technicianId: z.uuid(),
  plannedStart: z.iso.datetime(),
  plannedEnd: z.iso.datetime(),
  overrideReason: z.string().min(10, 'Explain the override in a sentence.').max(500).optional(),
});

const verificationBody = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  reason: z.string().min(5, 'Record why.').max(500),
});

adminRouter.get('/overview', requirePermission('analytics:read'), async (_req, res) => {
  res.json({ overview: await getOverview() });
});

adminRouter.get('/jobs', requirePermission('job:read:any'), async (req, res) => {
  const filter = queueQuery.parse(req.query);
  res.json({ jobs: await listQueue(filter) });
});

adminRouter.get('/jobs/:reference', requirePermission('job:read:any'), async (req, res) => {
  const { reference } = referenceParam.parse(req.params);
  res.json({ job: await getJobDetail(reference) });
});

/**
 * The scheduling screen. Returns both who can do the job and, just as importantly,
 * why each of the others cannot.
 */
adminRouter.get(
  '/jobs/:reference/candidates',
  requirePermission('assignment:propose'),
  async (req, res) => {
    const { reference } = referenceParam.parse(req.params);
    res.json(await findCandidates(reference));
  },
);

adminRouter.post(
  '/jobs/:reference/assign',
  requirePermission('assignment:confirm'),
  async (req, res) => {
    const { reference } = referenceParam.parse(req.params);
    const body = confirmBody.parse(req.body);
    const result = await confirmAssignment(req.auth!.userId, { jobReference: reference, ...body });
    res.status(201).json(result);
  },
);

adminRouter.get('/technicians', requirePermission('technician:read'), async (_req, res) => {
  res.json({ technicians: await listTechnicians() });
});

adminRouter.get('/verifications', requirePermission('skill:verify'), async (_req, res) => {
  res.json({ verifications: await listPendingVerifications() });
});

adminRouter.post('/verifications/:id', requirePermission('skill:verify'), async (req, res) => {
  const { id } = z.object({ id: z.uuid() }).parse(req.params);
  const { decision, reason } = verificationBody.parse(req.body);
  await decideVerification(req.auth!.userId, id, decision, reason);
  res.status(204).send();
});

adminRouter.get('/notifications', requirePermission('job:read:any'), async (_req, res) => {
  res.json({ notifications: await listCompanyNotifications() });
});
