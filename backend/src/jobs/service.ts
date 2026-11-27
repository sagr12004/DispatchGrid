/**
 * Creating and tracking service requests, from the customer's side.
 *
 * After a dispatcher confirms the visit, the customer sees a first name, the trade and
 * an ETA. Phone numbers, surnames, employee codes and any directory of other engineers
 * are never selected. The queries are written so that information is not fetched at all.
 */
import type { PoolClient } from 'pg';
import { pool } from '../db/client.ts';
import { badRequest, conflict, notFound } from '../http/errors.ts';
import {
  assessPriority,
  type Impact,
  type PriorityLevel,
  type SafetyRisk,
  type Severity,
} from './priority.ts';

export type CreateJobInput = {
  serviceCode: string;
  problemSummary: string;
  problemDescription: string;
  addressLine: string;
  latitude: number;
  longitude: number;
  safetyRisk: SafetyRisk;
  severity: Severity;
  impact: Impact;
  statedUrgency: PriorityLevel;
  safetyNotes?: string;
  additionalNotes?: string;
  preferredWindowStart?: string;
  preferredWindowEnd?: string;
  idempotencyKey?: string;
};

export type JobSummary = {
  reference: string;
  state: string;
  priority: string;
  categoryName: string;
  serviceName: string;
  addressLine: string;
  zoneName: string | null;
  slaDeadline: string;
  createdAt: string;
};

export type JobDetail = JobSummary & {
  problemSummary: string;
  problemDescription: string;
  safetyNotes: string | null;
  additionalNotes: string | null;
  estimatedDurationMinutes: number;
  preferredWindowStart: string | null;
  preferredWindowEnd: string | null;
  unassignedReason: string | null;
  safetyEscalated: boolean;
  history: { state: string; reason: string | null; occurredAt: string }[];
  /**
   * After the dispatcher confirms, the customer sees a first name, the trade and an ETA.
   * Never a phone number, surname, employee code or a directory of other engineers.
   */
  visit: { firstName: string; trade: string; eta: string } | null;
};

/** States a customer may still cancel from. Once work has started, a dispatcher decides. */
const CANCELLABLE = ['PENDING', 'UNASSIGNED', 'ASSIGNED', 'ACCEPTED'];

/** Columns every customer-facing read shares. No technician column appears here. */
const SUMMARY_COLUMNS = `
  j.reference,
  j.state::text AS state,
  j.priority::text AS priority,
  c.name AS "categoryName",
  s.name AS "serviceName",
  j.address_line AS "addressLine",
  z.name AS "zoneName",
  j.sla_deadline AS "slaDeadline",
  j.created_at AS "createdAt"
`;

async function resolveCustomerId(userId: string): Promise<string> {
  const found = await pool.query<{ id: string }>(
    'SELECT id FROM customers WHERE user_id = $1',
    [userId],
  );
  if (found.rowCount === 0) throw notFound('No customer profile exists for this account.');
  return found.rows[0]!.id;
}

/** DG-2026-000042. The year makes it readable; the sequence makes it unique. */
async function nextReference(tx: PoolClient): Promise<string> {
  const result = await tx.query<{ value: string }>(
    `SELECT nextval('job_reference_seq')::text AS value`,
  );
  const number = result.rows[0]!.value.padStart(6, '0');
  return `DG-${new Date().getFullYear()}-${number}`;
}

export async function createJob(userId: string, input: CreateJobInput): Promise<JobDetail> {
  const customerId = await resolveCustomerId(userId);

  // A repeated key means the same submit arrived twice, usually a double tap or a retry
  // after a dropped connection. Returning the original job is the correct answer.
  if (input.idempotencyKey) {
    const existing = await pool.query<{ reference: string }>(
      'SELECT reference FROM jobs WHERE customer_id = $1 AND idempotency_key = $2',
      [customerId, input.idempotencyKey],
    );
    if (existing.rowCount! > 0) {
      return getJob(userId, existing.rows[0]!.reference);
    }
  }

  const service = await pool.query<{
    id: string;
    categoryId: string;
    defaultDurationMinutes: number;
    slaHours: number;
    isSafetyCritical: boolean;
  }>(
    `SELECT id, category_id AS "categoryId",
            default_duration_minutes AS "defaultDurationMinutes",
            sla_hours AS "slaHours",
            is_safety_critical AS "isSafetyCritical"
       FROM services WHERE code = $1 AND is_active`,
    [input.serviceCode],
  );
  if (service.rowCount === 0) throw notFound('That service is not available.');
  const chosen = service.rows[0]!;

  if (input.preferredWindowStart && input.preferredWindowEnd) {
    if (new Date(input.preferredWindowStart) >= new Date(input.preferredWindowEnd)) {
      throw badRequest('WINDOW_ORDER', 'The preferred window must end after it starts.');
    }
  }

  const assessment = assessPriority({
    safetyRisk: input.safetyRisk,
    severity: input.severity,
    impact: input.impact,
    statedUrgency: input.statedUrgency,
    serviceIsSafetyCritical: chosen.isSafetyCritical,
  });

  const point = `SRID=4326;POINT(${input.longitude} ${input.latitude})`;

  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');

    const reference = await nextReference(tx);

    // ST_Covers rather than ST_Contains: on the geography type, Contains is not defined
    // and a point exactly on a zone edge should still count as inside.
    const inserted = await tx.query<{ id: string }>(
      `INSERT INTO jobs (
         reference, customer_id, category_id, service_id, zone_id,
         problem_summary, problem_description, safety_notes, additional_notes,
         address_line, location,
         preferred_window_start, preferred_window_end,
         estimated_duration_minutes, sla_deadline,
         priority, customer_stated_urgency, state, idempotency_key
       ) VALUES (
         $1, $2, $3, $4,
         (SELECT id FROM service_zones
           WHERE is_active AND ST_Covers(boundary, ST_GeogFromText($5)) LIMIT 1),
         $6, $7, $8, $9,
         $10, ST_GeogFromText($5),
         $11, $12,
         $13, now() + make_interval(hours => $14::int),
         $15, $16, 'PENDING', $17
       ) RETURNING id`,
      [
        reference,
        customerId,
        chosen.categoryId,
        chosen.id,
        point,
        input.problemSummary,
        input.problemDescription,
        input.safetyNotes ?? null,
        input.additionalNotes ?? null,
        input.addressLine,
        input.preferredWindowStart ?? null,
        input.preferredWindowEnd ?? null,
        chosen.defaultDurationMinutes,
        chosen.slaHours,
        assessment.priority,
        input.statedUrgency,
        input.idempotencyKey ?? null,
      ],
    );
    const jobId = inserted.rows[0]!.id;

    // Copied from the service rather than referenced, so editing the catalogue later
    // cannot silently change what an existing job was promised to need.
    await tx.query(
      `INSERT INTO job_requirements (job_id, skill_id, is_mandatory)
       SELECT $1, skill_id, is_mandatory FROM service_skill_requirements WHERE service_id = $2`,
      [jobId, chosen.id],
    );

    await tx.query(
      `INSERT INTO priority_assessments (
         job_id, assessed_priority, safety_risk_score, severity_score, impact_score,
         inconsistency_flagged, safety_escalated, rule_trace
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        jobId,
        assessment.priority,
        assessment.safetyRiskScore,
        assessment.severityScore,
        assessment.impactScore,
        assessment.inconsistencyFlagged,
        assessment.safetyEscalated,
        JSON.stringify(assessment.ruleTrace),
      ],
    );

    await tx.query(
      `INSERT INTO job_status_history (job_id, from_state, to_state, actor_user_id, reason)
       VALUES ($1, NULL, 'PENDING', $2, 'Request submitted by the customer')`,
      [jobId, userId],
    );

    await queueIntakeNotifications(tx, {
      jobId,
      userId,
      reference,
      isEmergency: assessment.priority === 'EMERGENCY',
    });

    await tx.query('COMMIT');
    return getJob(userId, reference);
  } catch (error) {
    await tx.query('ROLLBACK');
    // The unique index is the real guard against a double submit; the earlier lookup
    // only avoids the round trip. Two simultaneous taps both reach here.
    if (isUniqueViolation(error, 'jobs_idempotency_unique') && input.idempotencyKey) {
      const existing = await pool.query<{ reference: string }>(
        'SELECT reference FROM jobs WHERE customer_id = $1 AND idempotency_key = $2',
        [customerId, input.idempotencyKey],
      );
      if (existing.rowCount! > 0) return getJob(userId, existing.rows[0]!.reference);
    }
    throw error;
  } finally {
    tx.release();
  }
}

function isUniqueViolation(error: unknown, constraint: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: string }).code === '23505' &&
    (error as { constraint?: string }).constraint === constraint
  );
}

/**
 * Alerts are written before anything is sent, so the history survives a failed delivery.
 * The customer gets three channels, the company gets one. The database rejects any other
 * combination, so this cannot drift from the policy.
 */
async function queueIntakeNotifications(
  tx: PoolClient,
  job: { jobId: string; userId: string; reference: string; isEmergency: boolean },
): Promise<void> {
  const title = 'Request received';
  const body =
    `We have your request ${job.reference}. A dispatcher is reviewing it and will ` +
    'assign an engineer. You will be told when the visit is confirmed.';

  for (const channel of ['IN_APP', 'WHATSAPP', 'SMS']) {
    await tx.query(
      `INSERT INTO notifications
         (recipient_user_id, audience, channel, job_id, event_type, title, body, status)
       VALUES ($1, 'CUSTOMER', $2, $3, 'JOB_CREATED', $4, $5, 'PENDING')`,
      [job.userId, channel, job.jobId, title, body],
    );
  }

  await tx.query(
    `INSERT INTO notifications
       (recipient_user_id, audience, channel, job_id, event_type, title, body, status)
     VALUES (NULL, 'COMPANY', 'IN_APP', $1, $2, $3, $4, 'PENDING')`,
    [
      job.jobId,
      job.isEmergency ? 'JOB_CREATED_EMERGENCY' : 'JOB_CREATED',
      job.isEmergency ? `Emergency request ${job.reference}` : `New request ${job.reference}`,
      job.isEmergency
        ? 'An emergency request needs scheduling now.'
        : 'A new request is waiting in the queue.',
    ],
  );
}

export async function listJobs(userId: string): Promise<JobSummary[]> {
  const customerId = await resolveCustomerId(userId);
  const result = await pool.query<JobSummary>(
    `SELECT ${SUMMARY_COLUMNS}
       FROM jobs j
       JOIN service_categories c ON c.id = j.category_id
       JOIN services s ON s.id = j.service_id
       LEFT JOIN service_zones z ON z.id = j.zone_id
      WHERE j.customer_id = $1
      ORDER BY j.created_at DESC`,
    [customerId],
  );
  return result.rows;
}

export async function getJob(userId: string, reference: string): Promise<JobDetail> {
  const customerId = await resolveCustomerId(userId);

  // Filtering by customer in the query, not after it, so another customer's reference
  // is simply not found rather than fetched and then refused.
  const result = await pool.query<JobDetail & { id: string }>(
    `SELECT j.id, ${SUMMARY_COLUMNS},
            j.problem_summary AS "problemSummary",
            j.problem_description AS "problemDescription",
            j.safety_notes AS "safetyNotes",
            j.additional_notes AS "additionalNotes",
            j.estimated_duration_minutes AS "estimatedDurationMinutes",
            j.preferred_window_start AS "preferredWindowStart",
            j.preferred_window_end AS "preferredWindowEnd",
            j.unassigned_reason AS "unassignedReason",
            COALESCE(p.safety_escalated, false) AS "safetyEscalated"
       FROM jobs j
       JOIN service_categories c ON c.id = j.category_id
       JOIN services s ON s.id = j.service_id
       LEFT JOIN service_zones z ON z.id = j.zone_id
       LEFT JOIN priority_assessments p ON p.job_id = j.id
      WHERE j.reference = $1 AND j.customer_id = $2`,
    [reference, customerId],
  );
  if (result.rowCount === 0) throw notFound('No request with that reference.');

  const job = result.rows[0]!;
  const history = await pool.query<{ state: string; reason: string | null; occurredAt: string }>(
    `SELECT to_state::text AS state, reason, occurred_at AS "occurredAt"
       FROM job_status_history WHERE job_id = $1 ORDER BY occurred_at`,
    [job.id],
  );

  const visit = await pool.query<{ firstName: string; trade: string; eta: string }>(
    `SELECT split_part(u.full_name, ' ', 1) AS "firstName",
            cat.name AS trade,
            a.planned_start AS eta
       FROM assignments a
       JOIN technicians t ON t.id = a.technician_id
       JOIN users u ON u.id = t.user_id
       JOIN jobs j2 ON j2.id = a.job_id
       JOIN service_categories cat ON cat.id = j2.category_id
      WHERE a.job_id = $1
        AND a.state IN ('CONFIRMED', 'ACCEPTED', 'COMPLETED')
      ORDER BY a.created_at DESC LIMIT 1`,
    [job.id],
  );

  const { id: _id, ...view } = job;
  return { ...view, history: history.rows, visit: visit.rows[0] ?? null };
}

export async function cancelJob(
  userId: string,
  reference: string,
  reason: string,
): Promise<JobDetail> {
  const customerId = await resolveCustomerId(userId);

  const found = await pool.query<{ id: string; state: string }>(
    'SELECT id, state::text AS state FROM jobs WHERE reference = $1 AND customer_id = $2',
    [reference, customerId],
  );
  if (found.rowCount === 0) throw notFound('No request with that reference.');

  const job = found.rows[0]!;
  if (job.state === 'CANCELLED') {
    throw conflict('ALREADY_CANCELLED', 'This request is already cancelled.');
  }
  if (!CANCELLABLE.includes(job.state)) {
    throw conflict(
      'NOT_CANCELLABLE',
      job.state === 'IN_PROGRESS'
        ? 'Work has already started. Call the company to stop this visit.'
        : 'This request can no longer be cancelled.',
    );
  }

  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');
    await tx.query(
      `UPDATE jobs SET state = 'CANCELLED', cancelled_at = now(), updated_at = now()
        WHERE id = $1`,
      [job.id],
    );
    await tx.query(
      `INSERT INTO job_status_history (job_id, from_state, to_state, actor_user_id, reason)
       VALUES ($1, $2, 'CANCELLED', $3, $4)`,
      [job.id, job.state, userId, reason],
    );
    // Any assignment already made is withdrawn, which also frees the technician's slot
    // because the no-overlap rule only counts live assignments.
    await tx.query(
      `UPDATE assignments SET state = 'CANCELLED'
        WHERE job_id = $1 AND state IN ('PROPOSED', 'CONFIRMED', 'ACCEPTED')`,
      [job.id],
    );
    await tx.query(
      `INSERT INTO notifications
         (recipient_user_id, audience, channel, job_id, event_type, title, body, status)
       VALUES (NULL, 'COMPANY', 'IN_APP', $1, 'JOB_CANCELLED', $2, $3, 'PENDING')`,
      [job.id, `Request ${reference} cancelled`, `The customer cancelled: ${reason}`],
    );
    await tx.query('COMMIT');
  } catch (error) {
    await tx.query('ROLLBACK');
    throw error;
  } finally {
    tx.release();
  }

  return getJob(userId, reference);
}
