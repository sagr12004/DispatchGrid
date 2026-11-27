/**
 * What a technician can see and do.
 *
 * Every query filters by the signed-in technician inside the SQL, not afterwards in
 * JavaScript. Somebody else's job is therefore never loaded into memory at all, which
 * is a stronger guarantee than fetching it and remembering to hide it.
 */
import { pool } from '../db/client.ts';
import { badRequest, notFound } from '../http/errors.ts';

async function resolveTechnicianId(userId: string): Promise<string> {
  const found = await pool.query<{ id: string }>(
    'SELECT id FROM technicians WHERE user_id = $1',
    [userId],
  );
  if (found.rowCount === 0) throw notFound('No technician profile exists for this account.');
  return found.rows[0]!.id;
}

export type TechnicianProfile = {
  employeeCode: string;
  fullName: string;
  phone: string | null;
  experienceYears: number;
  qualifications: string | null;
  zones: string[];
  approvedSkills: string[];
  pendingSkills: string[];
  shifts: { dayOfWeek: number; startTime: string; endTime: string }[];
};

export async function getProfile(userId: string): Promise<TechnicianProfile> {
  const technicianId = await resolveTechnicianId(userId);

  const result = await pool.query<TechnicianProfile>(
    `SELECT t.employee_code AS "employeeCode", u.full_name AS "fullName", u.phone,
            t.experience_years AS "experienceYears", t.qualifications,
            COALESCE(ARRAY(SELECT z.name FROM technician_service_zones tz
                             JOIN service_zones z ON z.id = tz.zone_id
                            WHERE tz.technician_id = t.id ORDER BY z.name), '{}') AS zones,
            COALESCE(ARRAY(SELECT s.name FROM technician_skills ts
                             JOIN skills s ON s.id = ts.skill_id
                            WHERE ts.technician_id = t.id AND ts.status = 'APPROVED'
                            ORDER BY s.name), '{}') AS "approvedSkills",
            COALESCE(ARRAY(SELECT s.name FROM technician_skills ts
                             JOIN skills s ON s.id = ts.skill_id
                            WHERE ts.technician_id = t.id AND ts.status = 'PENDING'
                            ORDER BY s.name), '{}') AS "pendingSkills"
       FROM technicians t JOIN users u ON u.id = t.user_id
      WHERE t.id = $1`,
    [technicianId],
  );

  const shifts = await pool.query<{ dayOfWeek: number; startTime: string; endTime: string }>(
    `SELECT day_of_week AS "dayOfWeek", start_time AS "startTime", end_time AS "endTime"
       FROM technician_shifts WHERE technician_id = $1 ORDER BY day_of_week`,
    [technicianId],
  );

  return { ...result.rows[0]!, shifts: shifts.rows };
}

export type TechnicianJob = {
  assignmentId: string;
  reference: string;
  assignmentState: string;
  jobState: string;
  priority: string;
  serviceName: string;
  categoryName: string;
  problemSummary: string;
  problemDescription: string;
  addressLine: string;
  latitude: number;
  longitude: number;
  customerName: string;
  /** Shown only once the technician has accepted, so they can call ahead. */
  customerPhone: string | null;
  plannedStart: string;
  plannedEnd: string;
  travelMinutes: number;
  estimatedDurationMinutes: number;
  slaDeadline: string;
  safetyNotes: string | null;
  requiredSkills: string[];
};

const JOB_COLUMNS = `
  a.id AS "assignmentId", j.reference,
  a.state::text AS "assignmentState", j.state::text AS "jobState",
  j.priority::text AS priority,
  s.name AS "serviceName", c.name AS "categoryName",
  j.problem_summary AS "problemSummary", j.problem_description AS "problemDescription",
  j.address_line AS "addressLine",
  ST_Y(j.location::geometry) AS latitude,
  ST_X(j.location::geometry) AS longitude,
  cu.full_name AS "customerName",
  CASE WHEN a.state IN ('ACCEPTED', 'COMPLETED') THEN cu.phone ELSE NULL END AS "customerPhone",
  a.planned_start AS "plannedStart", a.planned_end AS "plannedEnd",
  (a.travel_seconds / 60)::int AS "travelMinutes",
  j.estimated_duration_minutes AS "estimatedDurationMinutes",
  j.sla_deadline AS "slaDeadline", j.safety_notes AS "safetyNotes"
`;

export async function listAssignments(userId: string): Promise<TechnicianJob[]> {
  const technicianId = await resolveTechnicianId(userId);

  const result = await pool.query<TechnicianJob & { jobId: string }>(
    `SELECT ${JOB_COLUMNS}, j.id AS "jobId"
       FROM assignments a
       JOIN jobs j ON j.id = a.job_id
       JOIN services s ON s.id = j.service_id
       JOIN service_categories c ON c.id = j.category_id
       JOIN customers cust ON cust.id = j.customer_id
       JOIN users cu ON cu.id = cust.user_id
      WHERE a.technician_id = $1 AND a.state <> 'CANCELLED'
      ORDER BY (a.state = 'CONFIRMED') DESC, a.planned_start`,
    [technicianId],
  );

  if (result.rowCount === 0) return [];

  const skills = await pool.query<{ jobId: string; name: string }>(
    `SELECT jr.job_id AS "jobId", s.name
       FROM job_requirements jr JOIN skills s ON s.id = jr.skill_id
      WHERE jr.job_id = ANY($1::uuid[])`,
    [result.rows.map((row) => row.jobId)],
  );

  return result.rows.map(({ jobId, ...job }) => ({
    ...job,
    requiredSkills: skills.rows.filter((s) => s.jobId === jobId).map((s) => s.name),
  }));
}

export type TechnicianOverview = {
  waitingForResponse: number;
  todayTotal: number;
  todayRemaining: number;
  inProgress: number;
  completedThisWeek: number;
  nextJobAt: string | null;
};

export async function getOverview(userId: string): Promise<TechnicianOverview> {
  const technicianId = await resolveTechnicianId(userId);
  const result = await pool.query<TechnicianOverview>(
    `SELECT
       COUNT(*) FILTER (WHERE a.state = 'CONFIRMED')::int AS "waitingForResponse",
       COUNT(*) FILTER (WHERE a.planned_start::date = CURRENT_DATE
                          AND a.state IN ('CONFIRMED', 'ACCEPTED', 'COMPLETED'))::int
         AS "todayTotal",
       COUNT(*) FILTER (WHERE a.planned_start::date = CURRENT_DATE
                          AND a.state IN ('CONFIRMED', 'ACCEPTED'))::int AS "todayRemaining",
       COUNT(*) FILTER (WHERE j.state = 'IN_PROGRESS')::int AS "inProgress",
       COUNT(*) FILTER (WHERE a.state = 'COMPLETED'
                          AND a.completed_at > now() - interval '7 days')::int
         AS "completedThisWeek",
       MIN(a.planned_start) FILTER (WHERE a.state IN ('CONFIRMED', 'ACCEPTED')
                                      AND a.planned_start > now()) AS "nextJobAt"
     FROM assignments a JOIN jobs j ON j.id = a.job_id
     WHERE a.technician_id = $1`,
    [technicianId],
  );
  return result.rows[0]!;
}

/**
 * A technician reports their own absence. It takes effect immediately for scheduling,
 * but it cannot move work that is already under way; a dispatcher handles that.
 */
export async function reportUnavailability(
  userId: string,
  input: { kind: string; startsAt: string; endsAt: string; reason?: string },
): Promise<{ clashingJobs: string[] }> {
  const technicianId = await resolveTechnicianId(userId);

  if (new Date(input.startsAt) >= new Date(input.endsAt)) {
    throw badRequest('WINDOW_ORDER', 'The end time must be after the start time.');
  }

  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');

    await tx.query(
      `INSERT INTO technician_unavailability
         (technician_id, kind, starts_at, ends_at, reason, reported_by_user_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [technicianId, input.kind, input.startsAt, input.endsAt, input.reason ?? null, userId],
    );

    // Work already booked inside the absence does not disappear. It is surfaced so a
    // dispatcher can decide, which is the honest behaviour: nothing is silently moved.
    const clashing = await tx.query<{ reference: string }>(
      `SELECT j.reference
         FROM assignments a JOIN jobs j ON j.id = a.job_id
        WHERE a.technician_id = $1
          AND a.state IN ('CONFIRMED', 'ACCEPTED')
          AND a.planned_start < $3 AND a.planned_end > $2`,
      [technicianId, input.startsAt, input.endsAt],
    );

    if (clashing.rowCount! > 0) {
      await tx.query(
        `INSERT INTO notifications
           (recipient_user_id, audience, channel, event_type, title, body, status)
         VALUES (NULL, 'COMPANY', 'IN_APP', 'TECHNICIAN_UNAVAILABLE', $1, $2, 'PENDING')`,
        [
          'Engineer unavailable with jobs booked',
          `An engineer reported being unavailable and has ${clashing.rowCount} job(s) ` +
            `booked in that window: ${clashing.rows.map((r) => r.reference).join(', ')}. ` +
            'These need reassigning.',
        ],
      );
    }

    await tx.query('COMMIT');
    return { clashingJobs: clashing.rows.map((row) => row.reference) };
  } catch (error) {
    await tx.query('ROLLBACK');
    throw error;
  } finally {
    tx.release();
  }
}

export async function listUnavailability(
  userId: string,
): Promise<{ id: string; kind: string; startsAt: string; endsAt: string; reason: string | null }[]> {
  const technicianId = await resolveTechnicianId(userId);
  const result = await pool.query<{
    id: string;
    kind: string;
    startsAt: string;
    endsAt: string;
    reason: string | null;
  }>(
    `SELECT id, kind::text AS kind, starts_at AS "startsAt", ends_at AS "endsAt", reason
       FROM technician_unavailability
      WHERE technician_id = $1 AND ends_at > now() - interval '30 days'
      ORDER BY starts_at DESC`,
    [technicianId],
  );
  return result.rows;
}

export async function listNotifications(
  userId: string,
): Promise<{ id: string; title: string; body: string; createdAt: string }[]> {
  const result = await pool.query<{
    id: string;
    title: string;
    body: string;
    createdAt: string;
  }>(
    `SELECT id, title, body, created_at AS "createdAt"
       FROM notifications
      WHERE recipient_user_id = $1 AND audience = 'TECHNICIAN'
      ORDER BY created_at DESC LIMIT 50`,
    [userId],
  );
  return result.rows;
}
