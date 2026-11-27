/**
 * Profile, preferences, saved addresses and the in-app inbox.
 *
 * Run:  $env:NODE_ENV="test"; npm test -- account.routes
 */
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from '../../src/auth/password.ts';
import { pool } from '../../src/db/client.ts';
import { createApp } from '../../src/http/app.ts';

const app = createApp();
const password = 'Dispatch#2026';

async function reset(): Promise<void> {
  await pool.query(
    'TRUNCATE refresh_tokens, customers, technicians, users RESTART IDENTITY CASCADE',
  );
}

async function seedUser(
  email: string,
  role: 'CUSTOMER' | 'DISPATCHER' | 'ADMIN' | 'TECHNICIAN',
): Promise<string> {
  const result = await pool.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, full_name, role)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [email, await hashPassword(password), 'Seeded User', role],
  );
  const id = result.rows[0]!.id;
  if (role === 'CUSTOMER') {
    await pool.query('INSERT INTO customers (user_id) VALUES ($1)', [id]);
  }
  return id;
}

async function login(email: string): Promise<string> {
  const response = await request(app).post('/api/auth/login').send({ email, password });
  return response.body.accessToken as string;
}

beforeEach(reset);
afterAll(async () => {
  await pool.end();
});

describe('GET /api/account/me', () => {
  it('refuses a request with no token', async () => {
    const response = await request(app).get('/api/account/me');
    expect(response.status).toBe(401);
  });

  it('returns the signed-in user', async () => {
    await seedUser('asha@test.local', 'CUSTOMER');
    const token = await login('asha@test.local');
    const response = await request(app)
      .get('/api/account/me')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.user.email).toBe('asha@test.local');
    expect(response.body.user.role).toBe('CUSTOMER');
    expect(response.body.permissions).toContain('job:create');
  });
});

describe('profile and preferences', () => {
  it('updates the display name', async () => {
    await seedUser('asha@test.local', 'CUSTOMER');
    const token = await login('asha@test.local');
    const response = await request(app)
      .patch('/api/account/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ fullName: 'Asha Rao', phone: '9876543210' });

    expect(response.status).toBe(200);
    expect(response.body.user.fullName).toBe('Asha Rao');
    expect(response.body.user.phone).toBe('9876543210');
  });

  it('stores notification preferences', async () => {
    await seedUser('asha@test.local', 'CUSTOMER');
    const token = await login('asha@test.local');
    const saved = await request(app)
      .put('/api/account/preferences')
      .set('Authorization', `Bearer ${token}`)
      .send({ notifyInApp: true, notifyWhatsapp: false, notifySms: true });

    expect(saved.status).toBe(200);
    expect(saved.body.preferences.notifyWhatsapp).toBe(false);

    const read = await request(app)
      .get('/api/account/preferences')
      .set('Authorization', `Bearer ${token}`);
    expect(read.body.preferences.notifySms).toBe(true);
  });
});

describe('saved addresses', () => {
  it('lets a customer store and delete an address', async () => {
    await seedUser('asha@test.local', 'CUSTOMER');
    const token = await login('asha@test.local');
    const created = await request(app)
      .post('/api/account/addresses')
      .set('Authorization', `Bearer ${token}`)
      .send({ label: 'Home', addressLine: '14 Kalidasa Road, Mysore' });

    expect(created.status).toBe(201);
    expect(created.body.address.label).toBe('Home');

    const listed = await request(app)
      .get('/api/account/addresses')
      .set('Authorization', `Bearer ${token}`);
    expect(listed.body.addresses).toHaveLength(1);

    const removed = await request(app)
      .delete(`/api/account/addresses/${created.body.address.id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(removed.status).toBe(204);
  });

  it('refuses an address from a dispatcher', async () => {
    await seedUser('desk@test.local', 'DISPATCHER');
    const token = await login('desk@test.local');
    const response = await request(app)
      .post('/api/account/addresses')
      .set('Authorization', `Bearer ${token}`)
      .send({ label: 'Office', addressLine: '1 MG Road, Mysore' });
    expect(response.status).toBe(403);
  });
});

describe('in-app inbox', () => {
  it('lists company alerts for a dispatcher without a recipient id', async () => {
    await seedUser('desk@test.local', 'DISPATCHER');
    const token = await login('desk@test.local');
    await pool.query(
      `INSERT INTO notifications (audience, channel, event_type, title, body, status)
       VALUES ('COMPANY', 'IN_APP', 'JOB_CREATED', 'New request', 'A job is waiting', 'PENDING')`,
    );

    const response = await request(app)
      .get('/api/account/notifications')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.unread).toBe(1);
    expect(response.body.notifications[0].title).toBe('New request');
  });
});
