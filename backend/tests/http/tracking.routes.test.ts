/**
 * The customer map after an engineer accepts, and the lateness they can report.
 *
 * Run:  $env:NODE_ENV="test"; npm test -- tracking.routes
 */
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from '../../src/auth/password.ts';
import { pool } from '../../src/db/client.ts';
import { seed } from '../../src/db/seed.ts';
import { createApp } from '../../src/http/app.ts';

const app = createApp();
const password = 'Dispatch#2026';

const validRequest = {
  serviceCode: 'PLUMB_LEAK',
  problemSummary: 'Kitchen pipe dripping',
  problemDescription: 'The pipe under the kitchen sink has dripped steadily since morning.',
  addressLine: '14 Kalidasa Road, Jayalakshmipuram, Mysore',
  latitude: 12.34,
  longitude: 76.65,
  safetyRisk: 'NONE' as const,
  severity: 'MODERATE' as const,
  impact: 'SINGLE_ROOM' as const,
  statedUrgency: 'MEDIUM' as const,
};

async function login(email: string): Promise<string> {
  const response = await request(app).post('/api/auth/login').send({ email, password });
  return response.body.accessToken as string;
}

async function signUp(email: string, name: string): Promise<string> {
  const user = await pool.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, full_name, role)
     VALUES ($1, $2, $3, 'CUSTOMER') RETURNING id`,
    [email, await hashPassword(password), name],
  );
  await pool.query('INSERT INTO customers (user_id) VALUES ($1)', [user.rows[0]!.id]);
  return login(email);
}

beforeAll(async () => {
  await seed();
});

beforeEach(async () => {
  await pool.query(
    `TRUNCATE notifications, job_status_history, priority_assessments, job_requirements,
       assignments, jobs, refresh_tokens, technicians, customers, users RESTART IDENTITY CASCADE`,
  );
});

afterAll(async () => {
  await pool.end();
});

async function acceptedVisit(): Promise<{
  customerToken: string;
  engineerToken: string;
  reference: string;
  assignmentId: string;
}> {
  const customerToken = await signUp('asha@test.local', 'Asha Rao');
  const created = await request(app)
    .post('/api/jobs')
    .set('Authorization', `Bearer ${customerToken}`)
    .send(validRequest);
  const reference = created.body.job.reference as string;

  const engineer = await pool.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, full_name, role)
     VALUES ('anita@test.local', $1, 'Anita Desai', 'TECHNICIAN') RETURNING id`,
    [await hashPassword(password)],
  );
  const technician = await pool.query<{ id: string }>(
    `INSERT INTO technicians (user_id, employee_code, base_location, current_location)
     VALUES ($1, 'DG-T-099',
             ST_GeogFromText('SRID=4326;POINT(76.60 12.30)'),
             ST_GeogFromText('SRID=4326;POINT(76.60 12.30)'))
     RETURNING id`,
    [engineer.rows[0]!.id],
  );
  const job = await pool.query<{ id: string }>(
    `UPDATE jobs SET state = 'ACCEPTED' WHERE reference = $1 RETURNING id`,
    [reference],
  );
  const assignment = await pool.query<{ id: string }>(
    `INSERT INTO assignments (job_id, technician_id, planned_start, planned_end, state, accepted_at)
     VALUES ($1, $2, now() + interval '1 hour', now() + interval '2 hours', 'ACCEPTED', now())
     RETURNING id`,
    [job.rows[0]!.id, technician.rows[0]!.id],
  );

  return {
    customerToken,
    engineerToken: await login('anita@test.local'),
    reference,
    assignmentId: assignment.rows[0]!.id,
  };
}

describe('customer tracking', () => {
  it('hides the map until the engineer has accepted', async () => {
    const token = await signUp('asha@test.local', 'Asha Rao');
    const created = await request(app)
      .post('/api/jobs')
      .set('Authorization', `Bearer ${token}`)
      .send(validRequest);

    const response = await request(app)
      .get(`/api/jobs/${created.body.job.reference}/tracking`)
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(404);
  });

  it('returns a route and an arrival time, and nothing private', async () => {
    const { customerToken, reference } = await acceptedVisit();
    const response = await request(app)
      .get(`/api/jobs/${reference}/tracking`)
      .set('Authorization', `Bearer ${customerToken}`);

    expect(response.status).toBe(200);
    expect(response.body.tracking.firstName).toBe('Anita');
    expect(response.body.tracking.path.length).toBeGreaterThanOrEqual(2);
    expect(response.body.tracking.travelMinutes).toBeGreaterThan(0);
    expect(response.body.tracking.etaMinutes).toBe(response.body.tracking.travelMinutes);
    expect(response.body.tracking.travelSource).toBe('ESTIMATE');

    const body = JSON.stringify(response.body).toLowerCase();
    expect(body).not.toContain('desai');
    expect(body).not.toContain('dg-t-099');
    expect(body).not.toContain('phone');
  });

  it('refuses another customer', async () => {
    const { reference } = await acceptedVisit();
    const other = await signUp('other@test.local', 'Other Person');
    const response = await request(app)
      .get(`/api/jobs/${reference}/tracking`)
      .set('Authorization', `Bearer ${other}`);
    expect(response.status).toBe(404);
  });
});

describe('the engineer on the way', () => {
  it('moves the route when they share a new position', async () => {
    const { customerToken, engineerToken, reference, assignmentId } = await acceptedVisit();
    const moved = await request(app)
      .post(`/api/technician/jobs/${assignmentId}/location`)
      .set('Authorization', `Bearer ${engineerToken}`)
      .send({ latitude: 12.33, longitude: 76.62 });
    expect(moved.status).toBe(204);

    const response = await request(app)
      .get(`/api/jobs/${reference}/tracking`)
      .set('Authorization', `Bearer ${customerToken}`);
    expect(response.body.tracking.engineer.latitude).toBeCloseTo(12.33, 2);
    expect(response.body.tracking.engineer.longitude).toBeCloseTo(76.62, 2);
  });

  it('adds the minutes they say they will be late', async () => {
    const { customerToken, engineerToken, reference, assignmentId } = await acceptedVisit();
    const delay = await request(app)
      .post(`/api/technician/jobs/${assignmentId}/delay`)
      .set('Authorization', `Bearer ${engineerToken}`)
      .send({ minutes: 15, reason: 'Traffic on the ring road.' });
    expect(delay.status).toBe(204);

    const response = await request(app)
      .get(`/api/jobs/${reference}/tracking`)
      .set('Authorization', `Bearer ${customerToken}`);
    expect(response.body.tracking.delayMinutes).toBe(15);
    expect(response.body.tracking.etaMinutes).toBe(response.body.tracking.travelMinutes + 15);
    expect(response.body.tracking.delayReason).toBe('Traffic on the ring road.');
  });
});
