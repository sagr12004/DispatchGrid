/**
 * The customer request flow against the real dispatchgrid_test database.
 *
 * The cases that matter most are the ones asserting what a customer cannot reach: no
 * technician information anywhere, and no sight of another customer's request.
 *
 * Run:  $env:NODE_ENV="test"; npm test -- jobs.routes
 */
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from '../../src/auth/password.ts';
import { pool } from '../../src/db/client.ts';
import { seed } from '../../src/db/seed.ts';
import { createApp } from '../../src/http/app.ts';

const app = createApp();
const password = 'Dispatch#2026';

/** A point inside the seeded Mysore North rectangle. */
const mysoreNorth = { latitude: 12.34, longitude: 76.65 };
/** Open sea off the coast, inside no zone at all. */
const nowhere = { latitude: 5.0, longitude: 70.0 };

const validRequest = {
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

async function signUp(email: string): Promise<string> {
  const user = await pool.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, full_name, role)
     VALUES ($1, $2, 'Test Customer', 'CUSTOMER') RETURNING id`,
    [email, await hashPassword(password)],
  );
  await pool.query('INSERT INTO customers (user_id) VALUES ($1)', [user.rows[0]!.id]);

  const login = await request(app).post('/api/auth/login').send({ email, password });
  return login.body.accessToken as string;
}

function post(token: string, body: unknown, idempotencyKey?: string) {
  const call = request(app).post('/api/jobs').set('Authorization', `Bearer ${token}`);
  if (idempotencyKey) call.set('Idempotency-Key', idempotencyKey);
  return call.send(body as object);
}

let token: string;

beforeAll(async () => {
  await seed();
});

beforeEach(async () => {
  await pool.query(
    `TRUNCATE notifications, job_status_history, priority_assessments, job_requirements,
       assignments, jobs, refresh_tokens, customers, users RESTART IDENTITY CASCADE`,
  );
  token = await signUp('customer@test.local');
});

afterAll(async () => {
  await pool.end();
});

describe('the service catalogue', () => {
  it('lists the three categories a customer may choose between', async () => {
    const response = await request(app)
      .get('/api/catalog/categories')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    const codes = response.body.categories.map((c: { code: string }) => c.code);
    expect(codes).toEqual(expect.arrayContaining(['ELECTRICAL', 'PLUMBING', 'AC']));
  });

  it('lists the services inside a category', async () => {
    const response = await request(app)
      .get('/api/catalog/categories/PLUMBING/services')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.services.length).toBeGreaterThan(0);
    expect(response.body.services[0]).toHaveProperty('estimatedDurationMinutes');
  });

  it('returns 404 for a category that does not exist', async () => {
    const response = await request(app)
      .get('/api/catalog/categories/PLUMBINGG/services')
      .set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(404);
  });

  it('refuses an anonymous caller', async () => {
    const response = await request(app).get('/api/catalog/categories');
    expect(response.status).toBe(401);
  });
});

describe('submitting a request', () => {
  it('creates the job and returns a reference the customer can quote', async () => {
    const response = await post(token, validRequest);

    expect(response.status).toBe(201);
    expect(response.body.job.reference).toMatch(/^DG-\d{4}-\d{6}$/);
    expect(response.body.job.state).toBe('PENDING');
  });

  it('works out which zone the address falls in', async () => {
    const response = await post(token, validRequest);
    expect(response.body.job.zoneName).toBe('Mysore North');
  });

  it('accepts an address outside every zone, leaving it for a dispatcher', async () => {
    const response = await post(token, { ...validRequest, ...nowhere });
    expect(response.status).toBe(201);
    expect(response.body.job.zoneName).toBeNull();
  });

  it('takes the duration and deadline from the catalogue, not from the customer', async () => {
    const response = await post(token, { ...validRequest, estimatedDurationMinutes: 5 });
    expect(response.body.job.estimatedDurationMinutes).toBe(60);
    expect(new Date(response.body.job.slaDeadline).getTime()).toBeGreaterThan(Date.now());
  });

  it('records the skills the job needs, copied from the service', async () => {
    await post(token, validRequest);
    const requirements = await pool.query('SELECT 1 FROM job_requirements');
    expect(requirements.rowCount).toBeGreaterThan(0);
  });

  it('saves the reasoning behind the priority so it can be audited', async () => {
    await post(token, validRequest);
    const assessment = await pool.query<{ rule_trace: unknown[] }>(
      'SELECT rule_trace FROM priority_assessments',
    );
    expect(assessment.rowCount).toBe(1);
    expect(assessment.rows[0]!.rule_trace.length).toBeGreaterThan(1);
  });

  it('starts the history with the submission itself', async () => {
    await post(token, validRequest);
    const history = await pool.query<{ to_state: string }>(
      'SELECT to_state FROM job_status_history',
    );
    expect(history.rowCount).toBe(1);
    expect(history.rows[0]!.to_state).toBe('PENDING');
  });
});

describe('urgency is decided by the rules', () => {
  it('raises a reported danger to emergency whatever the customer ticked', async () => {
    const response = await post(token, {
      ...validRequest,
      serviceCode: 'ELEC_SHORT_CIRCUIT',
      safetyRisk: 'IMMEDIATE',
      statedUrgency: 'LOW',
    });
    expect(response.body.job.priority).toBe('EMERGENCY');
    expect(response.body.job.safetyEscalated).toBe(true);
  });

  it('does not let a customer reach emergency by ticking the box', async () => {
    const response = await post(token, { ...validRequest, statedUrgency: 'EMERGENCY' });
    expect(response.body.job.priority).not.toBe('EMERGENCY');
  });

  it('flags a claim the answers do not support', async () => {
    await post(token, { ...validRequest, severity: 'MINOR', statedUrgency: 'EMERGENCY' });
    const flagged = await pool.query<{ inconsistency_flagged: boolean }>(
      'SELECT inconsistency_flagged FROM priority_assessments',
    );
    expect(flagged.rows[0]!.inconsistency_flagged).toBe(true);
  });
});

describe('a customer never learns who is coming', () => {
  it('returns no technician field anywhere in the job', async () => {
    const created = await post(token, validRequest);
    const detail = await request(app)
      .get(`/api/jobs/${created.body.job.reference}`)
      .set('Authorization', `Bearer ${token}`);

    const body = JSON.stringify(detail.body).toLowerCase();
    expect(body).not.toContain('technician');
    expect(body).not.toContain('engineer_id');
    expect(detail.body.job.visit).toBeNull();
  });

  it('offers no endpoint for listing technicians', async () => {
    const response = await request(app)
      .get('/api/technicians')
      .set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(404);
  });
});

describe('duplicate submissions', () => {
  it('returns the same job when the identical request is sent twice', async () => {
    const first = await post(token, validRequest, 'key-abc');
    const second = await post(token, validRequest, 'key-abc');

    expect(second.body.job.reference).toBe(first.body.job.reference);
    const count = await pool.query('SELECT 1 FROM jobs');
    expect(count.rowCount).toBe(1);
  });

  it('creates two jobs when the customer genuinely asks twice', async () => {
    await post(token, validRequest, 'key-one');
    await post(token, validRequest, 'key-two');

    const count = await pool.query('SELECT 1 FROM jobs');
    expect(count.rowCount).toBe(2);
  });

  it('survives two simultaneous taps of the submit button', async () => {
    const [a, b] = await Promise.all([
      post(token, validRequest, 'key-race'),
      post(token, validRequest, 'key-race'),
    ]);

    expect([a.status, b.status].every((status) => status < 400)).toBe(true);
    const count = await pool.query('SELECT 1 FROM jobs');
    expect(count.rowCount).toBe(1);
  });
});

describe('rejecting bad requests', () => {
  it('refuses a service that does not exist', async () => {
    const response = await post(token, { ...validRequest, serviceCode: 'NOT_A_SERVICE' });
    expect(response.status).toBe(404);
  });

  it('refuses a description too short to act on', async () => {
    const response = await post(token, { ...validRequest, problemDescription: 'broken' });
    expect(response.status).toBe(400);
  });

  it('refuses an impossible coordinate', async () => {
    const response = await post(token, { ...validRequest, latitude: 99 });
    expect(response.status).toBe(400);
  });

  it('refuses a preferred window that ends before it starts', async () => {
    const response = await post(token, {
      ...validRequest,
      preferredWindowStart: '2026-11-02T14:00:00.000Z',
      preferredWindowEnd: '2026-11-02T10:00:00.000Z',
    });
    expect(response.status).toBe(400);
  });

  it('refuses an anonymous submission', async () => {
    const response = await request(app).post('/api/jobs').send(validRequest);
    expect(response.status).toBe(401);
  });
});

describe('tracking requests', () => {
  it('lists only the signed-in customer\'s own jobs', async () => {
    await post(token, validRequest);
    const otherToken = await signUp('other@test.local');
    await post(otherToken, { ...validRequest, problemSummary: 'Someone else problem' });

    const mine = await request(app).get('/api/jobs').set('Authorization', `Bearer ${token}`);
    expect(mine.body.jobs).toHaveLength(1);
    expect(mine.body.jobs[0].problemSummary).not.toBe('Someone else problem');
  });

  it('refuses to show another customer\'s request even with its reference', async () => {
    const created = await post(token, validRequest);
    const otherToken = await signUp('other@test.local');

    const response = await request(app)
      .get(`/api/jobs/${created.body.job.reference}`)
      .set('Authorization', `Bearer ${otherToken}`);

    expect(response.status).toBe(404);
  });

  it('returns 404 for a reference that does not exist', async () => {
    const response = await request(app)
      .get('/api/jobs/DG-2026-999999')
      .set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(404);
  });

  it('shows the history so the customer can see what has happened', async () => {
    const created = await post(token, validRequest);
    const detail = await request(app)
      .get(`/api/jobs/${created.body.job.reference}`)
      .set('Authorization', `Bearer ${token}`);

    expect(detail.body.job.history).toHaveLength(1);
    expect(detail.body.job.history[0].state).toBe('PENDING');
  });
});

describe('cancelling', () => {
  it('cancels a request that has not started', async () => {
    const created = await post(token, validRequest);
    const response = await request(app)
      .post(`/api/jobs/${created.body.job.reference}/cancel`)
      .set('Authorization', `Bearer ${token}`)
      .send({ reason: 'Fixed it myself' });

    expect(response.status).toBe(200);
    expect(response.body.job.state).toBe('CANCELLED');
  });

  it('records who cancelled and why', async () => {
    const created = await post(token, validRequest);
    await request(app)
      .post(`/api/jobs/${created.body.job.reference}/cancel`)
      .set('Authorization', `Bearer ${token}`)
      .send({ reason: 'Fixed it myself' });

    const history = await pool.query<{ reason: string; actor_user_id: string }>(
      `SELECT reason, actor_user_id FROM job_status_history WHERE to_state = 'CANCELLED'`,
    );
    expect(history.rows[0]!.reason).toBe('Fixed it myself');
    expect(history.rows[0]!.actor_user_id).not.toBeNull();
  });

  it('refuses to cancel work already under way', async () => {
    const created = await post(token, validRequest);
    await pool.query(`UPDATE jobs SET state = 'IN_PROGRESS'`);

    const response = await request(app)
      .post(`/api/jobs/${created.body.job.reference}/cancel`)
      .set('Authorization', `Bearer ${token}`)
      .send({ reason: 'Changed my mind' });

    expect(response.status).toBe(409);
    expect(response.body.error.message).toContain('already started');
  });

  it('refuses to cancel the same request twice', async () => {
    const created = await post(token, validRequest);
    const cancel = () =>
      request(app)
        .post(`/api/jobs/${created.body.job.reference}/cancel`)
        .set('Authorization', `Bearer ${token}`)
        .send({ reason: 'Fixed it myself' });

    await cancel();
    expect((await cancel()).status).toBe(409);
  });

  it('requires a reason', async () => {
    const created = await post(token, validRequest);
    const response = await request(app)
      .post(`/api/jobs/${created.body.job.reference}/cancel`)
      .set('Authorization', `Bearer ${token}`)
      .send({ reason: '' });

    expect(response.status).toBe(400);
  });
});

describe('alerts follow the channel policy', () => {
  it('queues in-app, WhatsApp and SMS for the customer', async () => {
    await post(token, validRequest);
    const channels = await pool.query<{ channel: string }>(
      `SELECT channel::text AS channel FROM notifications WHERE audience = 'CUSTOMER'`,
    );
    expect(channels.rows.map((r) => r.channel).sort()).toEqual(['IN_APP', 'SMS', 'WHATSAPP']);
  });

  it('queues in-app only for the company', async () => {
    await post(token, validRequest);
    const channels = await pool.query<{ channel: string }>(
      `SELECT DISTINCT channel::text AS channel FROM notifications WHERE audience = 'COMPANY'`,
    );
    expect(channels.rows.map((r) => r.channel)).toEqual(['IN_APP']);
  });

  it('marks an emergency so the dispatcher alert stands out', async () => {
    await post(token, {
      ...validRequest,
      serviceCode: 'ELEC_SHORT_CIRCUIT',
      safetyRisk: 'IMMEDIATE',
    });
    const alert = await pool.query<{ event_type: string }>(
      `SELECT event_type FROM notifications WHERE audience = 'COMPANY'`,
    );
    expect(alert.rows[0]!.event_type).toBe('JOB_CREATED_EMERGENCY');
  });
});
