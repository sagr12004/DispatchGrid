import { Router } from 'express';
import { z } from 'zod';
import { cancelJob, createJob, getJob, listJobs } from '../../jobs/service.ts';
import { getCustomerTracking } from '../../tracking/service.ts';
import { authenticate } from '../middleware/authenticate.ts';
import { requirePermission } from '../middleware/authorize.ts';

export const jobsRouter = Router();

jobsRouter.use(authenticate);

/** Mysore and Bengaluru both sit inside these bounds; a typo in a coordinate does not. */
const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);

const createBody = z.object({
  serviceCode: z.string().min(1),
  problemSummary: z.string().min(5, 'Give a short summary.').max(120),
  problemDescription: z.string().min(20, 'Describe the problem in a sentence or two.').max(2000),
  addressLine: z.string().min(5, 'Enter the full address.').max(300),
  latitude,
  longitude,
  safetyRisk: z.enum(['NONE', 'POSSIBLE', 'IMMEDIATE']),
  severity: z.enum(['MINOR', 'MODERATE', 'SEVERE']),
  impact: z.enum(['SINGLE_ROOM', 'WHOLE_PROPERTY', 'MULTIPLE_PROPERTIES']),
  statedUrgency: z.enum(['LOW', 'MEDIUM', 'HIGH', 'EMERGENCY']),
  safetyNotes: z.string().max(1000).optional(),
  additionalNotes: z.string().max(1000).optional(),
  preferredWindowStart: z.iso.datetime().optional(),
  preferredWindowEnd: z.iso.datetime().optional(),
});

/**
 * Express loses its parameter typing once middleware sits between the path and the
 * handler, so the reference is validated rather than asserted. It also means a junk
 * reference is a 400 instead of reaching the database.
 */
const referenceParam = z.object({ reference: z.string().min(3).max(40) });

const cancelBody = z.object({
  reason: z.string().min(5, 'Tell us why, so the company can improve.').max(500),
});

jobsRouter.post('/', requirePermission('job:create'), async (req, res) => {
  const input = createBody.parse(req.body);
  // Sent as a header so a retry of the identical request carries the identical key.
  const idempotencyKey = req.header('Idempotency-Key') ?? undefined;
  const job = await createJob(req.auth!.userId, { ...input, idempotencyKey });
  res.status(201).json({ job });
});

jobsRouter.get('/', requirePermission('job:read:own'), async (req, res) => {
  res.json({ jobs: await listJobs(req.auth!.userId) });
});

jobsRouter.get('/:reference/tracking', requirePermission('job:read:own'), async (req, res) => {
  const { reference } = referenceParam.parse(req.params);
  res.json({ tracking: await getCustomerTracking(req.auth!.userId, reference) });
});

jobsRouter.get('/:reference', requirePermission('job:read:own'), async (req, res) => {
  const { reference } = referenceParam.parse(req.params);
  res.json({ job: await getJob(req.auth!.userId, reference) });
});

jobsRouter.post('/:reference/cancel', requirePermission('job:cancel:own'), async (req, res) => {
  const { reference } = referenceParam.parse(req.params);
  const { reason } = cancelBody.parse(req.body);
  res.json({ job: await cancelJob(req.auth!.userId, reference, reason) });
});
