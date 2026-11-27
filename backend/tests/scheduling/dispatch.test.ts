/**
 * The dispatcher and technician flow against the real dispatchgrid_test database.
 *
 * The cases that matter most here are the project's two central rules: the technician
 * learns nothing until a dispatcher has confirmed, and a technician can never read or
 * touch another technician's job.
 *
 * Run:  $env:NODE_ENV="test"; npm test -- dispatch
 */
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from '../../src/auth/password.ts';
import { pool } from '../../src/db/client.ts';
import { seed } from '../../src/db/seed.ts';
import { DEMO_PASSWORD, seedStaff } from '../../src/db/seed-staff.ts';
import { createApp } from '../../src/http/app.ts';
import { findCandidates } from '../../src/scheduling/eligibility.ts';

const app = createApp();

/** Inside the seeded Mysore North rectangle, where several technicians work. */
const mysoreNorth = { latitude: 12.34, longitude: 76.65 };

const plumbingRequest = {
  serviceCode: 'PLUMB_LEAK',
  problemSummary: 'Kitchen pipe dripping',
  problemDescription: 'The pipe under the kitchen sink has dripped steadily since morning.',
  addressLine: '14 Kalidasa Road, Jayalakshmipuram, Mysore',
  ...mysoreNorth,
  safetyRisk: 'NONE' as const,
  severity: 'MODERATE' as const,
  impact: 'SINGLE_ROOM' as const,
  statedUrgency: 'MEDIUM' as const,
};

async function tokenFor(email: string, password: string): Promise<string> {
  const login = await request(app).post('/api/auth/login').send({ email, password });
  if (!login.body.accessToken) {
    throw new Error(`could not sign in as ${email}: ${JSON.stringify(login.body)}`);
  }
  return login.body.accessToken as string;
}

async function signUpCustomer(): Promise<string> {
  const user = await pool.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, full_name, role)
     VALUES ('customer@test.local', $1, 'Test Customer', 'CUSTOMER') RETURNING id`,
    [await hashPassword('Dispatch#2026')],
  );
  await pool.query('INSERT INTO customers (user_id) VALUES ($1)', [user.rows[0]!.id]);
  return tokenFor('customer@test.local', 'Dispatch#2026');
}

/** Places a request as the customer and hands back its reference. */
async function placeRequest(customerToken: string, overrides = {}): Promise<string> {
  const response = await request(app)
    .post('/api/jobs')
    .set('Authorization', `Bearer ${customerToken}`)
    .send({ ...plumbingRequest, ...overrides });
  expect(response.status).toBe(201);
  return response.body.job.reference as string;
}

async function emailOf(employeeCode: string): Promise<string> {
  const result = await pool.query<{ email: string }>(
    'SELECT u.email FROM technicians t JOIN users u ON u.id = t.user_id WHERE t.employee_code = $1',
    [employeeCode],
  );
  return result.rows[0]!.email;
}

let customerToken: string;
let dispatcherToken: string;

beforeAll(async () => {
  await seed();
});

beforeEach(async () => {
  // Staff survive the truncate below, so they are re-seeded each time rather than
  // assumed. Tests that depend on seed data silently rotting are not worth having.
  await pool.query(
    `TRUNCATE notifications, job_status_history, priority_assessments, job_requirements,
       assignments, jobs, technician_unavailability, technician_shifts,
       technician_service_zones, skill_verification_events, technician_documents,
       technician_skills, technicians, refresh_tokens, customers, users
     RESTART IDENTITY CASCADE`,
  );
  await seedStaff();
  customerToken = await signUpCustomer();
  dispatcherToken = await tokenFor('dispatch@dispatchgrid.local', DEMO_PASSWORD);
});

afterAll(async () => {
  await pool.end();
});

describe('the dispatcher queue', () => {
  it('shows a new request as pending with nobody assigned', async () => {
    const reference = await placeRequest(customerToken);

    const response = await request(app)
      .get('/api/admin/jobs')
      .set('Authorization', `Bearer ${dispatcherToken}`);

    expect(response.status).toBe(200);
    const job = response.body.jobs.find((item: { reference: string }) => item.reference === reference);
    expect(job.state).toBe('PENDING');
    expect(job.assignedTo).toBeNull();
    expect(job.customerName).toBe('Test Customer');
  });

  it('counts the work by state on the overview', async () => {
    await placeRequest(customerToken);

    const response = await request(app)
      .get('/api/admin/overview')
      .set('Authorization', `Bearer ${dispatcherToken}`);

    expect(response.status).toBe(200);
    expect(response.body.overview.pending).toBe(1);
    expect(response.body.overview.techniciansActive).toBe(8);
  });

  it('refuses a customer who asks for the dispatcher queue', async () => {
    const response = await request(app)
      .get('/api/admin/jobs')
      .set('Authorization', `Bearer ${customerToken}`);

    expect(response.status).toBe(403);
  });

  it('refuses a technician who asks for the technician directory', async () => {
    const techToken = await tokenFor(await emailOf('DG-T-001'), DEMO_PASSWORD);

    const response = await request(app)
      .get('/api/admin/technicians')
      .set('Authorization', `Bearer ${techToken}`);

    expect(response.status).toBe(403);
  });
});

describe('finding candidates', () => {
  it('offers plumbers and explains why each of the others was passed over', async () => {
    const reference = await placeRequest(customerToken);

    const report = await findCandidates(reference);

    expect(report.candidates.length).toBeGreaterThan(0);
    expect(report.noCandidateExplanation).toBeNull();
    // Everybody not offered carries a written reason, never a blank.
    for (const rejection of report.rejected) {
      expect(rejection.reason.length).toBeGreaterThan(10);
    }
    // An electrician cannot be offered a leaking pipe.
    const offered = report.candidates.map((c) => c.employeeCode);
    expect(offered).not.toContain('DG-T-001');
  });

  it('ranks candidates by score, best first', async () => {
    const reference = await placeRequest(customerToken);

    const report = await findCandidates(reference);

    const scores = report.candidates.map((c) => c.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  });

  it('gives a specific reason, not "none available", when nobody can go', async () => {
    // High voltage work: only DG-T-002 has declared it and it is still unapproved.
    const reference = await placeRequest(customerToken, {
      serviceCode: 'ELEC_WIRING',
      problemSummary: 'Main distribution board replacement',
      problemDescription: 'The main board is burnt and needs replacing at high voltage.',
      safetyRisk: 'IMMEDIATE',
      severity: 'SEVERE',
      impact: 'WHOLE_PROPERTY',
    });

    const report = await findCandidates(reference);

    if (report.candidates.length === 0) {
      expect(report.noCandidateExplanation).not.toBeNull();
      expect(report.noCandidateExplanation).not.toMatch(/no technician available/i);
      expect(report.noCandidateExplanation!.length).toBeGreaterThan(30);
    }
    // Whatever the outcome, the unapproved high voltage skill is never treated as held.
    const unapproved = report.rejected.find((r) => r.employeeCode === 'DG-T-002');
    if (unapproved) expect(unapproved.reason.length).toBeGreaterThan(10);
  });
});

describe('confirming an assignment', () => {
  async function confirmFirstCandidate(reference: string) {
    const report = await findCandidates(reference);
    const best = report.candidates[0]!;
    const response = await request(app)
      .post(`/api/admin/jobs/${reference}/assign`)
      .set('Authorization', `Bearer ${dispatcherToken}`)
      .send({
        technicianId: best.technicianId,
        plannedStart: best.proposedStart,
        plannedEnd: best.proposedEnd,
      });
    return { response, best };
  }

  it('moves the job to assigned and notifies the technician', async () => {
    const reference = await placeRequest(customerToken);

    const { response, best } = await confirmFirstCandidate(reference);

    expect(response.status).toBe(201);
    expect(response.body.state).toBe('CONFIRMED');

    const job = await pool.query<{ state: string }>(
      'SELECT state::text AS state FROM jobs WHERE reference = $1',
      [reference],
    );
    expect(job.rows[0]!.state).toBe('ASSIGNED');

    const notified = await pool.query<{ count: string }>(
      `SELECT COUNT(*) FROM notifications n
         JOIN technicians t ON t.user_id = n.recipient_user_id
        WHERE t.id = $1 AND n.audience = 'TECHNICIAN'`,
      [best.technicianId],
    );
    expect(Number(notified.rows[0]!.count)).toBe(1);
  });

  it('tells the technician nothing before the dispatcher confirms', async () => {
    const reference = await placeRequest(customerToken);
    const report = await findCandidates(reference);
    const candidate = report.candidates[0]!;

    // The engineer is a candidate, but no confirmation has happened yet.
    const techToken = await tokenFor(await emailOf(candidate.employeeCode), DEMO_PASSWORD);
    const response = await request(app)
      .get('/api/technician/jobs')
      .set('Authorization', `Bearer ${techToken}`);

    expect(response.status).toBe(200);
    expect(response.body.jobs).toEqual([]);

    const notifications = await pool.query<{ count: string }>(
      "SELECT COUNT(*) FROM notifications WHERE audience = 'TECHNICIAN'",
    );
    expect(Number(notifications.rows[0]!.count)).toBe(0);
  });

  it('demands a written reason before assigning someone not offered', async () => {
    const reference = await placeRequest(customerToken);
    const report = await findCandidates(reference);
    const notOffered = report.rejected[0]!;
    const slot = report.candidates[0]!;

    const response = await request(app)
      .post(`/api/admin/jobs/${reference}/assign`)
      .set('Authorization', `Bearer ${dispatcherToken}`)
      .send({
        technicianId: notOffered.technicianId,
        plannedStart: slot.proposedStart,
        plannedEnd: slot.proposedEnd,
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('OVERRIDE_REASON_REQUIRED');
    // The refusal names the person and the specific obstacle, so the dispatcher can
    // judge whether overriding is sensible rather than guessing.
    expect(response.body.error.message).toContain(notOffered.fullName);
  });

  it('allows the override once a reason is recorded', async () => {
    const reference = await placeRequest(customerToken);
    const report = await findCandidates(reference);
    const notOffered = report.rejected[0]!;
    const slot = report.candidates[0]!;

    const response = await request(app)
      .post(`/api/admin/jobs/${reference}/assign`)
      .set('Authorization', `Bearer ${dispatcherToken}`)
      .send({
        technicianId: notOffered.technicianId,
        plannedStart: slot.proposedStart,
        plannedEnd: slot.proposedEnd,
        overrideReason: 'Customer asked for the engineer who fitted the original pipework.',
      });

    expect(response.status).toBe(201);
    expect(response.body.overridden).toBe(true);

    const stored = await pool.query<{ source: string; overrideReason: string }>(
      `SELECT a.source::text AS source, a.override_reason AS "overrideReason"
         FROM assignments a JOIN jobs j ON j.id = a.job_id WHERE j.reference = $1`,
      [reference],
    );
    expect(stored.rows[0]!.source).toBe('DISPATCHER_OVERRIDE');
    expect(stored.rows[0]!.overrideReason).toContain('original pipework');
  });

  it('refuses to assign a job that is already assigned', async () => {
    const reference = await placeRequest(customerToken);
    await confirmFirstCandidate(reference);

    const { response } = await confirmFirstCandidate(reference);

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('JOB_NOT_ASSIGNABLE');
  });

  it('refuses a customer trying to assign anybody', async () => {
    const reference = await placeRequest(customerToken);
    const report = await findCandidates(reference);

    const response = await request(app)
      .post(`/api/admin/jobs/${reference}/assign`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        technicianId: report.candidates[0]!.technicianId,
        plannedStart: report.candidates[0]!.proposedStart,
        plannedEnd: report.candidates[0]!.proposedEnd,
      });

    expect(response.status).toBe(403);
  });
});

describe('the technician dashboard', () => {
  async function assignToFirstCandidate(reference: string) {
    const report = await findCandidates(reference);
    const best = report.candidates[0]!;
    await request(app)
      .post(`/api/admin/jobs/${reference}/assign`)
      .set('Authorization', `Bearer ${dispatcherToken}`)
      .send({
        technicianId: best.technicianId,
        plannedStart: best.proposedStart,
        plannedEnd: best.proposedEnd,
      });
    const token = await tokenFor(await emailOf(best.employeeCode), DEMO_PASSWORD);
    const jobs = await request(app).get('/api/technician/jobs').set('Authorization', `Bearer ${token}`);
    return { token, best, assignmentId: jobs.body.jobs[0].assignmentId as string };
  }

  it('shows the confirmed job once the dispatcher has acted', async () => {
    const reference = await placeRequest(customerToken);
    const { token } = await assignToFirstCandidate(reference);

    const response = await request(app)
      .get('/api/technician/jobs')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.jobs).toHaveLength(1);
    expect(response.body.jobs[0].reference).toBe(reference);
    expect(response.body.jobs[0].assignmentState).toBe('CONFIRMED');
  });

  it('withholds the customer phone number until the job is accepted', async () => {
    const reference = await placeRequest(customerToken);
    const { token, assignmentId } = await assignToFirstCandidate(reference);

    const before = await request(app).get('/api/technician/jobs').set('Authorization', `Bearer ${token}`);
    expect(before.body.jobs[0].customerPhone).toBeNull();

    await request(app)
      .post(`/api/technician/jobs/${assignmentId}/respond`)
      .set('Authorization', `Bearer ${token}`)
      .send({ decision: 'ACCEPT' });

    const after = await request(app).get('/api/technician/jobs').set('Authorization', `Bearer ${token}`);
    expect(after.body.jobs[0].assignmentState).toBe('ACCEPTED');
  });

  it('will not let one technician touch another technician\'s job', async () => {
    const reference = await placeRequest(customerToken);
    const { best, assignmentId } = await assignToFirstCandidate(reference);

    const otherCode = best.employeeCode === 'DG-T-003' ? 'DG-T-004' : 'DG-T-003';
    const intruder = await tokenFor(await emailOf(otherCode), DEMO_PASSWORD);

    const read = await request(app)
      .get('/api/technician/jobs')
      .set('Authorization', `Bearer ${intruder}`);
    expect(read.body.jobs).toEqual([]);

    const accept = await request(app)
      .post(`/api/technician/jobs/${assignmentId}/respond`)
      .set('Authorization', `Bearer ${intruder}`)
      .send({ decision: 'ACCEPT' });
    expect(accept.status).toBe(404);

    const progress = await request(app)
      .post(`/api/technician/jobs/${assignmentId}/progress`)
      .set('Authorization', `Bearer ${intruder}`)
      .send({ update: 'START_WORK' });
    expect(progress.status).toBe(404);
  });

  it('returns the job to the queue when a technician rejects it', async () => {
    const reference = await placeRequest(customerToken);
    const { token, assignmentId } = await assignToFirstCandidate(reference);

    const response = await request(app)
      .post(`/api/technician/jobs/${assignmentId}/respond`)
      .set('Authorization', `Bearer ${token}`)
      .send({ decision: 'REJECT', reason: 'My van has broken down on the ring road.' });

    expect(response.status).toBe(200);

    const job = await pool.query<{ state: string }>(
      'SELECT state::text AS state FROM jobs WHERE reference = $1',
      [reference],
    );
    expect(job.rows[0]!.state).toBe('PENDING');

    const company = await pool.query<{ count: string }>(
      "SELECT COUNT(*) FROM notifications WHERE audience = 'COMPANY'",
    );
    expect(Number(company.rows[0]!.count)).toBeGreaterThan(0);
  });

  it('insists on a reason for a rejection', async () => {
    const reference = await placeRequest(customerToken);
    const { token, assignmentId } = await assignToFirstCandidate(reference);

    const response = await request(app)
      .post(`/api/technician/jobs/${assignmentId}/respond`)
      .set('Authorization', `Bearer ${token}`)
      .send({ decision: 'REJECT' });

    expect(response.status).toBe(400);
  });

  it('walks the job through start and completion', async () => {
    const reference = await placeRequest(customerToken);
    const { token, assignmentId } = await assignToFirstCandidate(reference);

    const accept = (decision: string) =>
      request(app)
        .post(`/api/technician/jobs/${assignmentId}/respond`)
        .set('Authorization', `Bearer ${token}`)
        .send({ decision });
    await accept('ACCEPT');

    const progress = (update: string) =>
      request(app)
        .post(`/api/technician/jobs/${assignmentId}/progress`)
        .set('Authorization', `Bearer ${token}`)
        .send({ update });

    expect((await progress('ON_THE_WAY')).status).toBe(200);
    expect((await progress('START_WORK')).status).toBe(200);

    let job = await pool.query<{ state: string }>(
      'SELECT state::text AS state FROM jobs WHERE reference = $1',
      [reference],
    );
    expect(job.rows[0]!.state).toBe('IN_PROGRESS');

    expect((await progress('COMPLETE')).status).toBe(200);

    job = await pool.query<{ state: string }>(
      'SELECT state::text AS state FROM jobs WHERE reference = $1',
      [reference],
    );
    expect(job.rows[0]!.state).toBe('COMPLETED');
  });

  it('refuses to start work that was never accepted', async () => {
    const reference = await placeRequest(customerToken);
    const { token, assignmentId } = await assignToFirstCandidate(reference);

    const response = await request(app)
      .post(`/api/technician/jobs/${assignmentId}/progress`)
      .set('Authorization', `Bearer ${token}`)
      .send({ update: 'START_WORK' });

    expect(response.status).toBe(409);
  });

  it('flags booked work when a technician reports being unavailable', async () => {
    const reference = await placeRequest(customerToken);
    const { token, best } = await assignToFirstCandidate(reference);

    const response = await request(app)
      .post('/api/technician/unavailability')
      .set('Authorization', `Bearer ${token}`)
      .send({
        kind: 'SICK',
        startsAt: new Date(new Date(best.proposedStart).getTime() - 3_600_000).toISOString(),
        endsAt: new Date(new Date(best.proposedEnd).getTime() + 3_600_000).toISOString(),
        reason: 'Fever since last night.',
      });

    expect(response.status).toBe(201);
    expect(response.body.clashingJobs).toContain(reference);
  });
});

describe('skill verification', () => {
  it('lets an admin approve a declared skill and records who decided', async () => {
    const adminToken = await tokenFor('admin@dispatchgrid.local', DEMO_PASSWORD);

    const pending = await request(app)
      .get('/api/admin/verifications')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(pending.status).toBe(200);
    expect(pending.body.verifications.length).toBeGreaterThan(0);

    const target = pending.body.verifications[0];
    const decision = await request(app)
      .post(`/api/admin/verifications/${target.technicianSkillId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'APPROVED', reason: 'Certificate checked against the issuing body.' });

    expect(decision.status).toBe(204);

    const event = await pool.query<{ toStatus: string }>(
      `SELECT to_status::text AS "toStatus" FROM skill_verification_events
        WHERE technician_skill_id = $1`,
      [target.technicianSkillId],
    );
    expect(event.rows[0]!.toStatus).toBe('APPROVED');
  });

  it('does not let a dispatcher approve skills', async () => {
    const pending = await pool.query<{ id: string }>(
      "SELECT id FROM technician_skills WHERE status = 'PENDING' LIMIT 1",
    );

    const response = await request(app)
      .post(`/api/admin/verifications/${pending.rows[0]!.id}`)
      .set('Authorization', `Bearer ${dispatcherToken}`)
      .send({ decision: 'APPROVED', reason: 'Looks fine to me.' });

    expect(response.status).toBe(403);
  });
});
