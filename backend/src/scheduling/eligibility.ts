/**
 * Works out who may do a job, when they could start, and why everyone else cannot.
 *
 * This is rule-based eligibility and scoring, not the global optimiser. It answers
 * "who can take this one job", which is what a dispatcher looking at a single request
 * needs. Finding the best plan across every job at once is a different question and a
 * later phase; CP-SAT answers that one.
 *
 * Two rules hold absolutely:
 *   - A feasibility failure is never outweighed by a good score. Skills, verification,
 *     zone, shift, availability and overlap are filters, not weights.
 *   - Every technician who is filtered out carries a specific written reason. "No
 *     technician available" is not an acceptable answer to a dispatcher.
 */
import { pool } from '../db/client.ts';
import { notFound } from '../http/errors.ts';

/**
 * Until the pgRouting graph is imported there is no road network to query, so travel
 * is estimated from straight-line distance. The detour factor allows for roads not
 * running straight, and the speed is a city average. Everything derived from this is
 * labelled ESTIMATE so nobody mistakes it for a routed answer.
 */
const DETOUR_FACTOR = 1.3;
const AVERAGE_SPEED_KMH = 22;
const MINIMUM_TRAVEL_MINUTES = 5;

/** How far ahead to look for a free slot before giving up. */
const HORIZON_DAYS = 7;
const SLOT_GRANULARITY_MINUTES = 15;

export type Candidate = {
  technicianId: string;
  employeeCode: string;
  fullName: string;
  homeZone: string | null;
  distanceKm: number;
  travelMinutes: number;
  travelSource: 'ROAD' | 'ESTIMATE';
  proposedStart: string;
  proposedEnd: string;
  score: number;
  /** Whether the proposed finish is past the SLA deadline. Allowed, but flagged. */
  missesSla: boolean;
  jobsAlreadyToday: number;
  reasons: string[];
};

export type Rejection = {
  technicianId: string;
  fullName: string;
  employeeCode: string;
  reason: string;
};

export type CandidateReport = {
  jobReference: string;
  requiredSkills: { code: string; name: string; requiresVerification: boolean }[];
  travelSource: 'ROAD' | 'ESTIMATE';
  candidates: Candidate[];
  rejected: Rejection[];
  /** Filled in when nobody is eligible. Specific, never "none available". */
  noCandidateExplanation: string | null;
};

type TechnicianRow = {
  id: string;
  employeeCode: string;
  fullName: string;
  overtimeAllowed: boolean;
  distanceKm: number;
  zoneCodes: string[];
  primaryZone: string | null;
};

type Interval = { start: Date; end: Date };

const minutesToMs = (minutes: number): number => minutes * 60_000;

export function estimateTravelMinutes(distanceKm: number): number {
  const minutes = ((distanceKm * DETOUR_FACTOR) / AVERAGE_SPEED_KMH) * 60;
  return Math.max(MINIMUM_TRAVEL_MINUTES, Math.ceil(minutes));
}

/** Rounds up to the next quarter hour, because nobody schedules a visit at 10:37. */
function roundUp(date: Date): Date {
  const step = minutesToMs(SLOT_GRANULARITY_MINUTES);
  return new Date(Math.ceil(date.getTime() / step) * step);
}

const overlaps = (a: Interval, b: Interval): boolean => a.start < b.end && b.start < a.end;

/** "09:00:00" on a given day, in the server's local time. */
function atTime(day: Date, time: string): Date {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  const result = new Date(day);
  result.setHours(hours, minutes, 0, 0);
  return result;
}

export async function findCandidates(jobReference: string): Promise<CandidateReport> {
  const jobResult = await pool.query<{
    id: string;
    zoneId: string | null;
    zoneCode: string | null;
    durationMinutes: number;
    slaDeadline: Date;
    priority: string;
    preferredStart: Date | null;
    preferredEnd: Date | null;
    state: string;
    location: string;
  }>(
    `SELECT j.id, j.zone_id AS "zoneId", z.code AS "zoneCode",
            j.estimated_duration_minutes AS "durationMinutes",
            j.sla_deadline AS "slaDeadline", j.priority::text AS priority,
            j.preferred_window_start AS "preferredStart",
            j.preferred_window_end AS "preferredEnd",
            j.state::text AS state,
            ST_AsText(j.location) AS location
       FROM jobs j
       LEFT JOIN service_zones z ON z.id = j.zone_id
      WHERE j.reference = $1`,
    [jobReference],
  );
  if (jobResult.rowCount === 0) throw notFound('No request with that reference.');
  const job = jobResult.rows[0]!;

  const required = await pool.query<{
    code: string;
    name: string;
    requiresVerification: boolean;
    isMandatory: boolean;
  }>(
    `SELECT s.code, s.name, s.requires_verification AS "requiresVerification",
            jr.is_mandatory AS "isMandatory"
       FROM job_requirements jr
       JOIN skills s ON s.id = jr.skill_id
      WHERE jr.job_id = $1`,
    [job.id],
  );
  const mandatorySkills = required.rows.filter((row) => row.isMandatory);

  // Zones the job can be served from: its own, plus neighbours that permit travel.
  const servingZones = new Set<string>();
  if (job.zoneCode) {
    servingZones.add(job.zoneCode);
    const neighbours = await pool.query<{ code: string }>(
      `SELECT n.code
         FROM service_zone_neighbours sn
         JOIN service_zones z ON z.id = sn.zone_id
         JOIN service_zones n ON n.id = sn.neighbour_zone_id
        WHERE z.code = $1 AND sn.is_travel_allowed`,
      [job.zoneCode],
    );
    for (const row of neighbours.rows) servingZones.add(row.code);
  }

  const technicianRows = await pool.query<{
    id: string;
    employeeCode: string;
    fullName: string;
    overtimeAllowed: boolean;
    distanceKm: number;
    zoneCode: string | null;
    isPrimary: boolean | null;
  }>(
    `SELECT t.id, t.employee_code AS "employeeCode", u.full_name AS "fullName",
            t.overtime_allowed AS "overtimeAllowed",
            ST_Distance(COALESCE(t.current_location, t.base_location),
                        ST_GeogFromText($1)) / 1000.0 AS "distanceKm",
            z.code AS "zoneCode", tz.is_primary AS "isPrimary"
       FROM technicians t
       JOIN users u ON u.id = t.user_id
       LEFT JOIN technician_service_zones tz ON tz.technician_id = t.id
       LEFT JOIN service_zones z ON z.id = tz.zone_id
      WHERE t.status = 'ACTIVE' AND u.status = 'ACTIVE'
      ORDER BY u.full_name`,
    [`SRID=4326;${job.location}`],
  );

  // One row per technician per zone, so they are folded back into one record each.
  const technicians = new Map<string, TechnicianRow>();
  for (const row of technicianRows.rows) {
    const existing = technicians.get(row.id) ?? {
      id: row.id,
      employeeCode: row.employeeCode,
      fullName: row.fullName,
      overtimeAllowed: row.overtimeAllowed,
      distanceKm: Number(row.distanceKm),
      zoneCodes: [],
      primaryZone: null,
    };
    if (row.zoneCode) {
      existing.zoneCodes.push(row.zoneCode);
      if (row.isPrimary) existing.primaryZone = row.zoneCode;
    }
    technicians.set(row.id, existing);
  }

  const skillRows = await pool.query<{
    technicianId: string;
    code: string;
    status: string;
  }>(
    `SELECT ts.technician_id AS "technicianId", s.code, ts.status::text AS status
       FROM technician_skills ts
       JOIN skills s ON s.id = ts.skill_id`,
  );
  const heldSkills = new Map<string, Map<string, string>>();
  for (const row of skillRows.rows) {
    const held = heldSkills.get(row.technicianId) ?? new Map<string, string>();
    held.set(row.code, row.status);
    heldSkills.set(row.technicianId, held);
  }

  const horizonEnd = new Date(Date.now() + HORIZON_DAYS * 86_400_000);

  const shiftRows = await pool.query<{
    technicianId: string;
    dayOfWeek: number;
    startTime: string;
    endTime: string;
  }>(
    `SELECT technician_id AS "technicianId", day_of_week AS "dayOfWeek",
            start_time AS "startTime", end_time AS "endTime"
       FROM technician_shifts`,
  );
  const shifts = new Map<string, { dayOfWeek: number; startTime: string; endTime: string }[]>();
  for (const row of shiftRows.rows) {
    const list = shifts.get(row.technicianId) ?? [];
    list.push(row);
    shifts.set(row.technicianId, list);
  }

  const awayRows = await pool.query<{ technicianId: string; startsAt: Date; endsAt: Date }>(
    `SELECT technician_id AS "technicianId", starts_at AS "startsAt", ends_at AS "endsAt"
       FROM technician_unavailability
      WHERE ends_at > now() AND starts_at < $1`,
    [horizonEnd],
  );
  const away = new Map<string, Interval[]>();
  for (const row of awayRows.rows) {
    const list = away.get(row.technicianId) ?? [];
    list.push({ start: row.startsAt, end: row.endsAt });
    away.set(row.technicianId, list);
  }

  // Only live assignments block a slot. Rejected and cancelled ones free it again,
  // which matches the database exclusion constraint exactly.
  const busyRows = await pool.query<{
    technicianId: string;
    plannedStart: Date;
    plannedEnd: Date;
  }>(
    `SELECT technician_id AS "technicianId",
            planned_start AS "plannedStart", planned_end AS "plannedEnd"
       FROM assignments
      WHERE state IN ('PROPOSED', 'CONFIRMED', 'ACCEPTED')
        AND planned_end > now() AND planned_start < $1`,
    [horizonEnd],
  );
  const busy = new Map<string, Interval[]>();
  for (const row of busyRows.rows) {
    const list = busy.get(row.technicianId) ?? [];
    list.push({ start: row.plannedStart, end: row.plannedEnd });
    busy.set(row.technicianId, list);
  }

  const candidates: Candidate[] = [];
  const rejected: Rejection[] = [];

  for (const tech of technicians.values()) {
    const reject = (reason: string) =>
      rejected.push({
        technicianId: tech.id,
        fullName: tech.fullName,
        employeeCode: tech.employeeCode,
        reason,
      });

    // 1. Skills. A skill the company marks as needing verification must be APPROVED;
    //    declaring it is not enough. This is the rule that keeps unqualified people
    //    away from dangerous work, so it comes first.
    const held = heldSkills.get(tech.id) ?? new Map<string, string>();
    const missing = mandatorySkills.filter((skill) => !held.has(skill.code));
    if (missing.length > 0) {
      reject(`Does not have ${missing.map((s) => s.name).join(' or ')}.`);
      continue;
    }
    const unverified = mandatorySkills.filter(
      (skill) => skill.requiresVerification && held.get(skill.code) !== 'APPROVED',
    );
    if (unverified.length > 0) {
      const names = unverified.map((s) => s.name).join(', ');
      reject(`Has declared ${names} but it is not approved yet, and this job requires it.`);
      continue;
    }

    // 2. Zone.
    if (servingZones.size > 0 && !tech.zoneCodes.some((code) => servingZones.has(code))) {
      reject(
        tech.zoneCodes.length === 0
          ? 'Is not assigned to any service zone.'
          : `Covers ${tech.zoneCodes.join(', ')}, which does not reach this address.`,
      );
      continue;
    }

    // 3. A working pattern at all.
    const pattern = shifts.get(tech.id) ?? [];
    if (pattern.length === 0) {
      reject('Has no working hours recorded.');
      continue;
    }

    const travelMinutes = estimateTravelMinutes(tech.distanceKm);
    const slot = findEarliestSlot({
      durationMinutes: job.durationMinutes,
      travelMinutes,
      earliest: job.preferredStart && job.preferredStart > new Date() ? job.preferredStart : new Date(),
      latest: job.preferredEnd,
      pattern,
      away: away.get(tech.id) ?? [],
      busy: busy.get(tech.id) ?? [],
    });

    if (!slot) {
      const isBusy = (busy.get(tech.id) ?? []).length > 0;
      const isAway = (away.get(tech.id) ?? []).length > 0;
      reject(
        isAway
          ? 'Is away for the whole period we can offer.'
          : isBusy
            ? 'Has no free gap long enough in the next seven days.'
            : 'Has no shift long enough for this job in the next seven days.',
      );
      continue;
    }

    const jobsAlreadyToday = (busy.get(tech.id) ?? []).filter(
      (interval) => interval.start.toDateString() === slot.start.toDateString(),
    ).length;

    const missesSla = slot.end > job.slaDeadline;
    const reasons: string[] = [];

    if (tech.primaryZone && servingZones.has(tech.primaryZone)) {
      reasons.push(`Works in this area as their main zone (${tech.primaryZone}).`);
    } else {
      reasons.push('Travelling in from a neighbouring zone that permits it.');
    }
    reasons.push(
      `About ${travelMinutes} minutes away, estimated from ${tech.distanceKm.toFixed(1)} km ` +
        'straight line distance, not a road route.',
    );
    reasons.push(
      jobsAlreadyToday === 0
        ? 'Has nothing else booked that day.'
        : `Already has ${jobsAlreadyToday} job${jobsAlreadyToday > 1 ? 's' : ''} that day.`,
    );
    reasons.push(
      missesSla
        ? 'Earliest free slot finishes after the deadline we promised the customer.'
        : 'Can finish within the promised deadline.',
    );

    // Score is a ranking aid only. It can never admit someone the filters rejected.
    let score = 100;
    score -= Math.min(40, travelMinutes * 0.8);
    score -= jobsAlreadyToday * 5;
    score -= Math.min(20, (slot.start.getTime() - Date.now()) / 3_600_000);
    if (missesSla) score -= 35;
    if (tech.primaryZone && servingZones.has(tech.primaryZone)) score += 8;

    candidates.push({
      technicianId: tech.id,
      employeeCode: tech.employeeCode,
      fullName: tech.fullName,
      homeZone: tech.primaryZone,
      distanceKm: Number(tech.distanceKm.toFixed(2)),
      travelMinutes,
      travelSource: 'ESTIMATE',
      proposedStart: slot.start.toISOString(),
      proposedEnd: slot.end.toISOString(),
      score: Math.round(Math.max(0, Math.min(100, score))),
      missesSla,
      jobsAlreadyToday,
      reasons,
    });
  }

  candidates.sort((a, b) => b.score - a.score);

  return {
    jobReference,
    requiredSkills: required.rows.map(({ code, name, requiresVerification }) => ({
      code,
      name,
      requiresVerification,
    })),
    travelSource: 'ESTIMATE',
    candidates,
    rejected,
    noCandidateExplanation: candidates.length === 0 ? explainNoCandidates(rejected) : null,
  };
}

/**
 * Turns a pile of individual rejections into one sentence a dispatcher can act on.
 * The point is to say what would have to change, not merely that nothing worked.
 */
function explainNoCandidates(rejected: Rejection[]): string {
  if (rejected.length === 0) {
    return 'There are no active technicians on the system at all.';
  }

  const counts = {
    skill: rejected.filter((r) => r.reason.startsWith('Does not have')).length,
    approval: rejected.filter((r) => r.reason.includes('not approved yet')).length,
    zone: rejected.filter((r) => r.reason.includes('does not reach')).length,
    time: rejected.filter((r) => r.reason.includes('no free gap') || r.reason.includes('away'))
      .length,
  };

  const parts: string[] = [];
  if (counts.skill) parts.push(`${counts.skill} lack the required skill`);
  if (counts.approval) parts.push(`${counts.approval} have it but are not approved for it`);
  if (counts.zone) parts.push(`${counts.zone} do not cover this area`);
  if (counts.time) parts.push(`${counts.time} are fully booked or away`);

  const summary = parts.join(', ');

  if (counts.approval > 0 && counts.skill + counts.zone + counts.time === 0) {
    return `Nobody is eligible: ${summary}. Approving a pending skill would unblock this job.`;
  }
  if (counts.time > 0 && counts.skill + counts.zone + counts.approval === 0) {
    return `Nobody is eligible: ${summary}. This is a capacity problem, not a skills one, so it may clear on its own.`;
  }
  return `Nobody is eligible: ${summary}.`;
}

/**
 * Walks forward day by day looking for the first gap that fits travel plus the work,
 * inside a shift, clear of absences and other assignments.
 */
function findEarliestSlot(input: {
  durationMinutes: number;
  travelMinutes: number;
  earliest: Date;
  latest: Date | null;
  pattern: { dayOfWeek: number; startTime: string; endTime: string }[];
  away: Interval[];
  busy: Interval[];
}): Interval | null {
  const workMs = minutesToMs(input.durationMinutes);
  const travelMs = minutesToMs(input.travelMinutes);
  const cursorDay = new Date(input.earliest);

  for (let dayOffset = 0; dayOffset < HORIZON_DAYS; dayOffset += 1) {
    const day = new Date(cursorDay);
    day.setDate(day.getDate() + dayOffset);

    const todaysShifts = input.pattern.filter((shift) => shift.dayOfWeek === day.getDay());

    for (const shift of todaysShifts) {
      const shiftStart = atTime(day, shift.startTime);
      const shiftEnd = atTime(day, shift.endTime);

      // Travel happens before the job, so the technician must leave early enough.
      let start = roundUp(
        new Date(Math.max(shiftStart.getTime() + travelMs, input.earliest.getTime() + travelMs)),
      );

      while (start.getTime() + workMs <= shiftEnd.getTime()) {
        const slot = { start, end: new Date(start.getTime() + workMs) };

        if (input.latest && slot.end > input.latest) break;

        const clash =
          input.away.find((period) => overlaps(slot, period)) ??
          input.busy.find((period) => overlaps(slot, { start: period.start, end: period.end }));

        if (!clash) return slot;

        // Jump to just after whatever is in the way rather than crawling in 15 minute
        // steps through a long booking.
        start = roundUp(new Date(clash.end.getTime() + travelMs));
      }
    }
  }

  return null;
}
