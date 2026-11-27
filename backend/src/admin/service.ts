/**
 * Everything the dispatcher and admin dashboards read.
 *
 * All figures are counted from the database on request. Nothing here is a constant,
 * because a dashboard that shows a hardcoded number is worse than no dashboard.
 */
import { pool } from '../db/client.ts';
import { conflict, notFound } from '../http/errors.ts';

export type Overview = {
  total: number;
  pending: number;
  unassigned: number;
  assigned: number;
  accepted: number;
  inProgress: number;
  completed: number;
  cancelled: number;
  emergenciesWaiting: number;
  /** Not finished, and the promised deadline is already past. */
  slaBreached: number;
  /** Not finished, and fewer than four hours left. */
  slaAtRisk: number;
  techniciansActive: number;
  skillsAwaitingVerification: number;
};

export async function getOverview(): Promise<Overview> {
  const result = await pool.query<Overview>(
    `SELECT
       COUNT(*)::int AS total,
       COUNT(*) FILTER (WHERE state = 'PENDING')::int AS pending,
       COUNT(*) FILTER (WHERE state = 'UNASSIGNED')::int AS unassigned,
       COUNT(*) FILTER (WHERE state = 'ASSIGNED')::int AS assigned,
       COUNT(*) FILTER (WHERE state = 'ACCEPTED')::int AS accepted,
       COUNT(*) FILTER (WHERE state = 'IN_PROGRESS')::int AS "inProgress",
       COUNT(*) FILTER (WHERE state = 'COMPLETED')::int AS completed,
       COUNT(*) FILTER (WHERE state = 'CANCELLED')::int AS cancelled,
       COUNT(*) FILTER (WHERE priority = 'EMERGENCY'
                          AND state IN ('PENDING', 'UNASSIGNED'))::int AS "emergenciesWaiting",
       COUNT(*) FILTER (WHERE sla_deadline < now()
                          AND state NOT IN ('COMPLETED', 'CANCELLED'))::int AS "slaBreached",
       COUNT(*) FILTER (WHERE sla_deadline BETWEEN now() AND now() + interval '4 hours'
                          AND state NOT IN ('COMPLETED', 'CANCELLED'))::int AS "slaAtRisk",
       (SELECT COUNT(*) FROM technicians WHERE status = 'ACTIVE')::int AS "techniciansActive",
       (SELECT COUNT(*) FROM technician_skills WHERE status = 'PENDING')::int
         AS "skillsAwaitingVerification"
     FROM jobs`,
  );
  return result.rows[0]!;
}

export type QueueItem = {
  reference: string;
  state: string;
  priority: string;
  categoryCode: string;
  categoryName: string;
  serviceName: string;
  customerName: string;
  addressLine: string;
  zoneName: string | null;
  slaDeadline: string;
  createdAt: string;
  safetyEscalated: boolean;
  inconsistencyFlagged: boolean;
  assignedTo: string | null;
};

/**
 * The dispatcher's working list. Ordered by emergency first, then by how soon the
 * deadline falls, which is the order work should actually be looked at.
 */
export async function listQueue(filter: {
  category?: string;
  state?: string;
}): Promise<QueueItem[]> {
  const result = await pool.query<QueueItem>(
    `SELECT j.reference, j.state::text AS state, j.priority::text AS priority,
            c.code AS "categoryCode", c.name AS "categoryName", s.name AS "serviceName",
            cu.full_name AS "customerName",
            j.address_line AS "addressLine", z.name AS "zoneName",
            j.sla_deadline AS "slaDeadline", j.created_at AS "createdAt",
            COALESCE(p.safety_escalated, false) AS "safetyEscalated",
            COALESCE(p.inconsistency_flagged, false) AS "inconsistencyFlagged",
            tu.full_name AS "assignedTo"
       FROM jobs j
       JOIN service_categories c ON c.id = j.category_id
       JOIN services s ON s.id = j.service_id
       JOIN customers cust ON cust.id = j.customer_id
       JOIN users cu ON cu.id = cust.user_id
       LEFT JOIN service_zones z ON z.id = j.zone_id
       LEFT JOIN priority_assessments p ON p.job_id = j.id
       LEFT JOIN assignments a ON a.job_id = j.id
            AND a.state IN ('CONFIRMED', 'ACCEPTED', 'COMPLETED')
       LEFT JOIN technicians t ON t.id = a.technician_id
       LEFT JOIN users tu ON tu.id = t.user_id
      WHERE ($1::text IS NULL OR c.code = $1)
        AND ($2::text IS NULL OR j.state::text = $2)
      ORDER BY (j.priority = 'EMERGENCY') DESC, j.sla_deadline ASC
      LIMIT 200`,
    [filter.category ?? null, filter.state ?? null],
  );
  return result.rows;
}

export type AdminJobDetail = QueueItem & {
  problemSummary: string;
  problemDescription: string;
  safetyNotes: string | null;
  additionalNotes: string | null;
  customerPhone: string | null;
  estimatedDurationMinutes: number;
  customerStatedUrgency: string | null;
  unassignedReason: string | null;
  /** The written trace from the priority rules, so the decision can be audited. */
  priorityTrace: { rule: string; detail: string }[];
  requiredSkills: string[];
  history: { state: string; reason: string | null; occurredAt: string }[];
  assignment: {
    id: string;
    technicianName: string;
    employeeCode: string;
    state: string;
    plannedStart: string;
    plannedEnd: string;
    selectionReason: string | null;
    overrideReason: string | null;
  } | null;
};

export async function getJobDetail(reference: string): Promise<AdminJobDetail> {
  const result = await pool.query<AdminJobDetail & { id: string }>(
    `SELECT j.id, j.reference, j.state::text AS state, j.priority::text AS priority,
            c.code AS "categoryCode", c.name AS "categoryName", s.name AS "serviceName",
            cu.full_name AS "customerName", cu.phone AS "customerPhone",
            j.address_line AS "addressLine", z.name AS "zoneName",
            j.sla_deadline AS "slaDeadline", j.created_at AS "createdAt",
            j.problem_summary AS "problemSummary",
            j.problem_description AS "problemDescription",
            j.safety_notes AS "safetyNotes", j.additional_notes AS "additionalNotes",
            j.estimated_duration_minutes AS "estimatedDurationMinutes",
            j.customer_stated_urgency::text AS "customerStatedUrgency",
            j.unassigned_reason AS "unassignedReason",
            COALESCE(p.safety_escalated, false) AS "safetyEscalated",
            COALESCE(p.inconsistency_flagged, false) AS "inconsistencyFlagged",
            COALESCE(p.rule_trace, '[]'::jsonb) AS "priorityTrace",
            NULL::text AS "assignedTo"
       FROM jobs j
       JOIN service_categories c ON c.id = j.category_id
       JOIN services s ON s.id = j.service_id
       JOIN customers cust ON cust.id = j.customer_id
       JOIN users cu ON cu.id = cust.user_id
       LEFT JOIN service_zones z ON z.id = j.zone_id
       LEFT JOIN priority_assessments p ON p.job_id = j.id
      WHERE j.reference = $1`,
    [reference],
  );
  if (result.rowCount === 0) throw notFound('No request with that reference.');
  const job = result.rows[0]!;

  const skills = await pool.query<{ name: string }>(
    `SELECT s.name FROM job_requirements jr JOIN skills s ON s.id = jr.skill_id
      WHERE jr.job_id = $1`,
    [job.id],
  );

  const history = await pool.query<{ state: string; reason: string | null; occurredAt: string }>(
    `SELECT to_state::text AS state, reason, occurred_at AS "occurredAt"
       FROM job_status_history WHERE job_id = $1 ORDER BY occurred_at`,
    [job.id],
  );

  const assignment = await pool.query<NonNullable<AdminJobDetail['assignment']>>(
    `SELECT a.id, u.full_name AS "technicianName", t.employee_code AS "employeeCode",
            a.state::text AS state, a.planned_start AS "plannedStart",
            a.planned_end AS "plannedEnd", a.selection_reason AS "selectionReason",
            a.override_reason AS "overrideReason"
       FROM assignments a
       JOIN technicians t ON t.id = a.technician_id
       JOIN users u ON u.id = t.user_id
      WHERE a.job_id = $1 AND a.state <> 'REJECTED'
      ORDER BY a.created_at DESC LIMIT 1`,
    [job.id],
  );

  const { id: _id, ...view } = job;
  return {
    ...view,
    requiredSkills: skills.rows.map((row) => row.name),
    history: history.rows,
    assignment: assignment.rows[0] ?? null,
  };
}

export type TechnicianListItem = {
  id: string;
  employeeCode: string;
  fullName: string;
  phone: string | null;
  experienceYears: number;
  status: string;
  zones: string[];
  approvedSkills: string[];
  pendingSkills: string[];
  jobsToday: number;
  openJobs: number;
};

export async function listTechnicians(): Promise<TechnicianListItem[]> {
  const result = await pool.query<TechnicianListItem>(
    `SELECT t.id, t.employee_code AS "employeeCode", u.full_name AS "fullName",
            u.phone, t.experience_years AS "experienceYears", t.status::text AS status,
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
                            ORDER BY s.name), '{}') AS "pendingSkills",
            (SELECT COUNT(*) FROM assignments a
              WHERE a.technician_id = t.id
                AND a.state IN ('CONFIRMED', 'ACCEPTED')
                AND a.planned_start::date = CURRENT_DATE)::int AS "jobsToday",
            (SELECT COUNT(*) FROM assignments a
              WHERE a.technician_id = t.id
                AND a.state IN ('CONFIRMED', 'ACCEPTED'))::int AS "openJobs"
       FROM technicians t
       JOIN users u ON u.id = t.user_id
      ORDER BY u.full_name`,
  );
  return result.rows;
}

export type PendingVerification = {
  technicianSkillId: string;
  technicianName: string;
  employeeCode: string;
  skillName: string;
  requiresVerification: boolean;
  declaredAt: string;
  documentCount: number;
};

export async function listPendingVerifications(): Promise<PendingVerification[]> {
  const result = await pool.query<PendingVerification>(
    `SELECT ts.id AS "technicianSkillId", u.full_name AS "technicianName",
            t.employee_code AS "employeeCode", s.name AS "skillName",
            s.requires_verification AS "requiresVerification",
            ts.created_at AS "declaredAt",
            (SELECT COUNT(*) FROM technician_documents d
              WHERE d.technician_skill_id = ts.id)::int AS "documentCount"
       FROM technician_skills ts
       JOIN technicians t ON t.id = ts.technician_id
       JOIN users u ON u.id = t.user_id
       JOIN skills s ON s.id = ts.skill_id
      WHERE ts.status = 'PENDING'
      ORDER BY s.requires_verification DESC, ts.created_at`,
  );
  return result.rows;
}

/**
 * Approving a skill is an admin decision and is always recorded with a reason, because
 * it is the step that lets someone near dangerous work.
 */
export async function decideVerification(
  adminUserId: string,
  technicianSkillId: string,
  decision: 'APPROVED' | 'REJECTED',
  reason: string,
): Promise<void> {
  const current = await pool.query<{ status: string }>(
    'SELECT status::text AS status FROM technician_skills WHERE id = $1',
    [technicianSkillId],
  );
  if (current.rowCount === 0) throw notFound('No such declared skill.');
  if (current.rows[0]!.status !== 'PENDING') {
    throw conflict('ALREADY_DECIDED', 'This skill has already been decided.');
  }

  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');
    await tx.query(
      // The cast is not decoration: a bare $2 used both as an enum and in a text
      // comparison makes Postgres reject the whole statement.
      `UPDATE technician_skills
          SET status = $2::verification_status, updated_at = now(),
              approved_at = CASE WHEN $2::text = 'APPROVED' THEN now() ELSE NULL END
        WHERE id = $1`,
      [technicianSkillId, decision],
    );
    await tx.query(
      `INSERT INTO skill_verification_events
         (technician_skill_id, from_status, to_status, actor_user_id, reason)
       VALUES ($1, 'PENDING', $2::verification_status, $3, $4)`,
      [technicianSkillId, decision, adminUserId, reason],
    );
    await tx.query('COMMIT');
  } catch (error) {
    await tx.query('ROLLBACK');
    throw error;
  } finally {
    tx.release();
  }
}

export async function listCustomers(): Promise<
  { fullName: string; email: string; phone: string | null; requestCount: number; createdAt: string }[]
> {
  const result = await pool.query<{
    fullName: string;
    email: string;
    phone: string | null;
    requestCount: number;
    createdAt: string;
  }>(
    `SELECT u.full_name AS "fullName", u.email, u.phone,
            COUNT(j.id)::int AS "requestCount", u.created_at AS "createdAt"
       FROM customers c
       JOIN users u ON u.id = c.user_id
       LEFT JOIN jobs j ON j.customer_id = c.id
      GROUP BY u.id
      ORDER BY u.created_at DESC`,
  );
  return result.rows;
}

export async function listUsers(): Promise<
  { fullName: string; email: string; role: string; status: string; createdAt: string }[]
> {
  const result = await pool.query<{
    fullName: string;
    email: string;
    role: string;
    status: string;
    createdAt: string;
  }>(
    `SELECT full_name AS "fullName", email, role::text AS role,
            status::text AS status, created_at AS "createdAt"
       FROM users ORDER BY role, full_name`,
  );
  return result.rows;
}

export async function listAudit(): Promise<
  { action: string; entityType: string; actor: string | null; occurredAt: string }[]
> {
  const result = await pool.query<{
    action: string;
    entityType: string;
    actor: string | null;
    occurredAt: string;
  }>(
    `SELECT a.action, a.entity_type AS "entityType", u.full_name AS actor,
            a.occurred_at AS "occurredAt"
       FROM audit_logs a
       LEFT JOIN users u ON u.id = a.actor_user_id
      ORDER BY a.occurred_at DESC LIMIT 100`,
  );
  return result.rows;
}

export async function listCompanyNotifications(): Promise<
  { id: string; title: string; body: string; eventType: string; createdAt: string }[]
> {
  const result = await pool.query<{
    id: string;
    title: string;
    body: string;
    eventType: string;
    createdAt: string;
  }>(
    `SELECT id, title, body, event_type AS "eventType", created_at AS "createdAt"
       FROM notifications
      WHERE audience = 'COMPANY'
      ORDER BY created_at DESC LIMIT 50`,
  );
  return result.rows;
}
