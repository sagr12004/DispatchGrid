/**
 * Confirming an assignment, and everything the technician does to it afterwards.
 *
 * Two rules drive the design:
 *   - A technician hears nothing until a dispatcher confirms. The notification is
 *     written inside the same transaction as the assignment, so there is no window
 *     where one exists without the other.
 *   - The schedule may have moved while the dispatcher was reading the screen, so the
 *     choice is revalidated at confirmation time rather than trusted from the page.
 */
import type { PoolClient } from 'pg';
import { pool } from '../db/client.ts';
import { badRequest, conflict, forbidden, notFound } from '../http/errors.ts';
import { findCandidates } from './eligibility.ts';

/** PostgreSQL raises this when the no-overlap exclusion constraint refuses a row. */
const EXCLUSION_VIOLATION = '23P01';

function isExclusionViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: string }).code === EXCLUSION_VIOLATION
  );
}

async function recordJobState(
  tx: PoolClient,
  jobId: string,
  from: string,
  to: string,
  actorUserId: string,
  reason: string,
): Promise<void> {
  await tx.query(
    // $2 is cast explicitly: used bare, Postgres cannot decide whether it is job_state
    // or text and refuses the statement outright.
    `UPDATE jobs SET state = $2::job_state, updated_at = now(),
            completed_at = CASE WHEN $2::text = 'COMPLETED' THEN now() ELSE completed_at END
      WHERE id = $1`,
    [jobId, to],
  );
  await tx.query(
    `INSERT INTO job_status_history (job_id, from_state, to_state, actor_user_id, reason)
     VALUES ($1, $2, $3, $4, $5)`,
    [jobId, from, to, actorUserId, reason],
  );
}

/** Customers get three channels, the company one. The database rejects anything else. */
async function notifyCustomer(
  tx: PoolClient,
  jobId: string,
  eventType: string,
  title: string,
  body: string,
): Promise<void> {
  for (const channel of ['IN_APP', 'WHATSAPP', 'SMS']) {
    await tx.query(
      `INSERT INTO notifications
         (recipient_user_id, audience, channel, job_id, event_type, title, body, status)
       SELECT u.id, 'CUSTOMER', $2, j.id, $3, $4, $5, 'PENDING'
         FROM jobs j JOIN customers c ON c.id = j.customer_id JOIN users u ON u.id = c.user_id
        WHERE j.id = $1`,
      [jobId, channel, eventType, title, body],
    );
  }
}

async function notifyCompany(
  tx: PoolClient,
  jobId: string,
  eventType: string,
  title: string,
  body: string,
): Promise<void> {
  await tx.query(
    `INSERT INTO notifications
       (recipient_user_id, audience, channel, job_id, event_type, title, body, status)
     VALUES (NULL, 'COMPANY', 'IN_APP', $1, $2, $3, $4, 'PENDING')`,
    [jobId, eventType, title, body],
  );
}

async function notifyTechnician(
  tx: PoolClient,
  technicianId: string,
  jobId: string,
  eventType: string,
  title: string,
  body: string,
): Promise<void> {
  await tx.query(
    `INSERT INTO notifications
       (recipient_user_id, audience, channel, job_id, event_type, title, body, status)
     SELECT t.user_id, 'TECHNICIAN', 'IN_APP', $2, $3, $4, $5, 'PENDING'
       FROM technicians t WHERE t.id = $1`,
    [technicianId, jobId, eventType, title, body],
  );
}

export type ConfirmInput = {
  jobReference: string;
  technicianId: string;
  plannedStart: string;
  plannedEnd: string;
  /** Required when choosing someone the eligibility rules did not offer. */
  overrideReason?: string;
};

export async function confirmAssignment(
  dispatcherUserId: string,
  input: ConfirmInput,
): Promise<{ assignmentId: string; state: string; overridden: boolean }> {
  const jobResult = await pool.query<{ id: string; state: string; reference: string }>(
    'SELECT id, state::text AS state, reference FROM jobs WHERE reference = $1',
    [input.jobReference],
  );
  if (jobResult.rowCount === 0) throw notFound('No request with that reference.');
  const job = jobResult.rows[0]!;

  if (!['PENDING', 'UNASSIGNED'].includes(job.state)) {
    throw conflict(
      'JOB_NOT_ASSIGNABLE',
      `This request is already ${job.state.toLowerCase()}. Withdraw the current assignment first.`,
    );
  }

  // Revalidated here, not trusted from the dispatcher's screen, because another
  // dispatcher may have booked this technician while the page was open.
  const report = await findCandidates(input.jobReference);
  const offered = report.candidates.find((c) => c.technicianId === input.technicianId);
  const overridden = !offered;

  if (overridden && !input.overrideReason) {
    const why = report.rejected.find((r) => r.technicianId === input.technicianId);
    throw badRequest(
      'OVERRIDE_REASON_REQUIRED',
      why
        ? `${why.fullName} is not eligible: ${why.reason} Give a written reason to override.`
        : 'That technician is not currently eligible. Give a written reason to override.',
    );
  }

  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');

    const inserted = await tx.query<{ id: string }>(
      `INSERT INTO assignments (
         job_id, technician_id, planned_start, planned_end,
         travel_seconds, travel_source_kind, state, source,
         assignment_score, selection_reason, override_reason,
         confirmed_by_user_id, confirmed_at
       ) VALUES ($1, $2, $3, $4, $5, 'ESTIMATE', 'CONFIRMED', $6, $7, $8, $9, $10, now())
       RETURNING id`,
      [
        job.id,
        input.technicianId,
        input.plannedStart,
        input.plannedEnd,
        (offered?.travelMinutes ?? 0) * 60,
        overridden ? 'DISPATCHER_OVERRIDE' : 'OPTIMIZER',
        offered?.score ?? null,
        offered?.reasons.join(' ') ?? 'Chosen by the dispatcher outside the eligibility rules.',
        input.overrideReason ?? null,
        dispatcherUserId,
      ],
    );

    await recordJobState(
      tx,
      job.id,
      job.state,
      'ASSIGNED',
      dispatcherUserId,
      overridden
        ? `Assigned by dispatcher override: ${input.overrideReason}`
        : 'Assigned by the dispatcher from the recommended technicians',
    );

    // The first moment the technician is allowed to know about this job.
    await notifyTechnician(
      tx,
      input.technicianId,
      job.id,
      'ASSIGNMENT_OFFERED',
      `New job ${job.reference}`,
      'A dispatcher has assigned this job to you. Please accept or reject it.',
    );

    await notifyCustomer(
      tx,
      job.id,
      'JOB_ASSIGNED',
      `Engineer assigned for ${job.reference}`,
      'We have assigned an engineer to your request and will confirm the arrival time shortly.',
    );

    await tx.query('COMMIT');
    return { assignmentId: inserted.rows[0]!.id, state: 'CONFIRMED', overridden };
  } catch (error) {
    await tx.query('ROLLBACK');
    // The database refused because the technician is already booked across this time.
    // Only PostgreSQL can catch this reliably when two dispatchers click at once.
    if (isExclusionViolation(error)) {
      throw conflict(
        'TECHNICIAN_DOUBLE_BOOKED',
        'That technician was booked for an overlapping job a moment ago. Reload the candidates and choose again.',
      );
    }
    throw error;
  } finally {
    tx.release();
  }
}

async function loadOwnAssignment(
  technicianUserId: string,
  assignmentId: string,
): Promise<{ id: string; jobId: string; state: string; jobState: string; reference: string }> {
  const result = await pool.query<{
    id: string;
    jobId: string;
    state: string;
    jobState: string;
    reference: string;
  }>(
    `SELECT a.id, a.job_id AS "jobId", a.state::text AS state,
            j.state::text AS "jobState", j.reference
       FROM assignments a
       JOIN jobs j ON j.id = a.job_id
       JOIN technicians t ON t.id = a.technician_id
      WHERE a.id = $1 AND t.user_id = $2`,
    [assignmentId, technicianUserId],
  );
  // Filtered by owner inside the query, so another technician's assignment is simply
  // not found rather than loaded and then refused.
  if (result.rowCount === 0) throw notFound('That job is not assigned to you.');
  return result.rows[0]!;
}

export async function respondToAssignment(
  technicianUserId: string,
  assignmentId: string,
  decision: 'ACCEPT' | 'REJECT',
  reason?: string,
): Promise<{ state: string }> {
  const assignment = await loadOwnAssignment(technicianUserId, assignmentId);

  if (assignment.state !== 'CONFIRMED') {
    throw conflict(
      'ALREADY_ANSWERED',
      `You have already responded to this job; it is ${assignment.state.toLowerCase()}.`,
    );
  }
  if (decision === 'REJECT' && !reason) {
    throw badRequest('REASON_REQUIRED', 'Tell the dispatcher why you cannot take this job.');
  }

  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');

    if (decision === 'ACCEPT') {
      await tx.query(
        `UPDATE assignments SET state = 'ACCEPTED', accepted_at = now() WHERE id = $1`,
        [assignment.id],
      );
      await recordJobState(
        tx,
        assignment.jobId,
        assignment.jobState,
        'ACCEPTED',
        technicianUserId,
        'Engineer accepted the job',
      );
      await notifyCustomer(
        tx,
        assignment.jobId,
        'VISIT_CONFIRMED',
        `Visit confirmed for ${assignment.reference}`,
        'Your visit is confirmed. Open the request to follow the engineer on the map.',
      );
    } else {
      await tx.query(
        `UPDATE assignments SET state = 'REJECTED', rejected_at = now(), rejection_reason = $2
          WHERE id = $1`,
        [assignment.id, reason],
      );
      // Back to PENDING, which also frees the slot: the exclusion constraint only
      // counts live assignments, so the recovery search sees the technician as free.
      await recordJobState(
        tx,
        assignment.jobId,
        assignment.jobState,
        'PENDING',
        technicianUserId,
        `Engineer rejected the job: ${reason}`,
      );
      await notifyCompany(
        tx,
        assignment.jobId,
        'ASSIGNMENT_REJECTED',
        `Job ${assignment.reference} was rejected`,
        `The engineer could not take it: ${reason}. It needs reassigning.`,
      );
    }

    await tx.query('COMMIT');
    return { state: decision === 'ACCEPT' ? 'ACCEPTED' : 'REJECTED' };
  } catch (error) {
    await tx.query('ROLLBACK');
    throw error;
  } finally {
    tx.release();
  }
}

/**
 * Progress updates from the field.
 *
 * ON_THE_WAY and ARRIVED are deliberately not job states. The state machine defines
 * seven states and inventing more would weaken it, so these are recorded as events the
 * customer can see while the job stays ACCEPTED until work actually begins.
 */
export type ProgressUpdate = 'ON_THE_WAY' | 'ARRIVED' | 'START_WORK' | 'COMPLETE';

export async function updateProgress(
  technicianUserId: string,
  assignmentId: string,
  update: ProgressUpdate,
  note?: string,
): Promise<{ jobState: string }> {
  const assignment = await loadOwnAssignment(technicianUserId, assignmentId);

  if (assignment.state === 'REJECTED' || assignment.state === 'CANCELLED') {
    throw forbidden('This job is no longer yours.');
  }
  if (update !== 'COMPLETE' && assignment.jobState === 'COMPLETED') {
    throw conflict('ALREADY_COMPLETED', 'This job is already finished.');
  }

  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');
    let jobState = assignment.jobState;

    if (update === 'ON_THE_WAY' || update === 'ARRIVED') {
      if (assignment.state !== 'ACCEPTED') {
        throw conflict('NOT_ACCEPTED_YET', 'Accept the job before sending an update.');
      }
      await notifyCustomer(
        tx,
        assignment.jobId,
        update === 'ON_THE_WAY' ? 'ENGINEER_ON_THE_WAY' : 'ENGINEER_ARRIVED',
        update === 'ON_THE_WAY' ? 'Your engineer is on the way' : 'Your engineer has arrived',
        note ??
          (update === 'ON_THE_WAY'
            ? 'The map on your request shows the route and how long they will take.'
            : 'Your engineer has arrived.'),
      );
    }

    if (update === 'START_WORK') {
      if (assignment.jobState !== 'ACCEPTED') {
        throw conflict('NOT_ACCEPTED_YET', 'Accept the job before starting work.');
      }
      await tx.query(`UPDATE assignments SET started_at = now() WHERE id = $1`, [assignment.id]);
      await recordJobState(
        tx,
        assignment.jobId,
        assignment.jobState,
        'IN_PROGRESS',
        technicianUserId,
        note ?? 'Work started on site',
      );
      jobState = 'IN_PROGRESS';
      await notifyCustomer(
        tx,
        assignment.jobId,
        'WORK_STARTED',
        'Work has started',
        'Your engineer has started work.',
      );
    }

    if (update === 'COMPLETE') {
      if (assignment.jobState !== 'IN_PROGRESS') {
        throw conflict('NOT_STARTED', 'Start the job before completing it.');
      }
      await tx.query(
        `UPDATE assignments SET state = 'COMPLETED', completed_at = now() WHERE id = $1`,
        [assignment.id],
      );
      await recordJobState(
        tx,
        assignment.jobId,
        assignment.jobState,
        'COMPLETED',
        technicianUserId,
        note ?? 'Work finished',
      );
      jobState = 'COMPLETED';
      await notifyCustomer(
        tx,
        assignment.jobId,
        'WORK_COMPLETED',
        'Your job is complete',
        'The work is finished. We would value your feedback.',
      );
      await notifyCompany(
        tx,
        assignment.jobId,
        'WORK_COMPLETED',
        `Job ${assignment.reference} completed`,
        'The engineer has marked this job finished.',
      );
    }

    await tx.query('COMMIT');
    return { jobState };
  } catch (error) {
    await tx.query('ROLLBACK');
    throw error;
  } finally {
    tx.release();
  }
}

/** A delay does not change the job state; it tells the people who need to know. */
export async function reportDelay(
  technicianUserId: string,
  assignmentId: string,
  minutes: number,
  reason: string,
): Promise<void> {
  const assignment = await loadOwnAssignment(technicianUserId, assignmentId);

  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');
    await tx.query(
      `UPDATE assignments SET delay_minutes = $2, delay_reason = $3 WHERE id = $1`,
      [assignment.id, minutes, reason],
    );
    await notifyCompany(
      tx,
      assignment.jobId,
      'DELAY_REPORTED',
      `Job ${assignment.reference} delayed by ${minutes} minutes`,
      `The engineer reported a delay: ${reason}. Later jobs that day may need recovery.`,
    );
    await notifyCustomer(
      tx,
      assignment.jobId,
      'VISIT_DELAYED',
      'Your visit is running late',
      `I'll be late by ${minutes} minutes. ${reason}`,
    );
    await tx.query('COMMIT');
  } catch (error) {
    await tx.query('ROLLBACK');
    throw error;
  } finally {
    tx.release();
  }
}
