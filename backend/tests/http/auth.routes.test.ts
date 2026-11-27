/**
 * Registration, login, refresh and logout against the real dispatchgrid_test database.
 *
 * These are deliberately not mocked. Refresh rotation and reuse detection are about what
 * is actually stored in refresh_tokens, so a mock would prove nothing.
 *
 * Prerequisites:
 *   .env exists with PGPASSWORD
 *   $env:NODE_ENV="test"; npm run db:setup; npm run db:migrate
 *
 * Run:  $env:NODE_ENV="test"; npm test -- auth.routes
 */
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/http/app.ts';
import { hashPassword } from '../../src/auth/password.ts';
import { pool } from '../../src/db/client.ts';

const app = createApp();

const password = 'Dispatch#2026';
const customer = { email: 'customer@test.local', password };

async function resetUsers(): Promise<void> {
  await pool.query('TRUNCATE refresh_tokens, customers, users RESTART IDENTITY CASCADE');
}

/** Seeds a user straight into the database, bypassing the public registration route. */
async function seedUser(
  email: string,
  role: 'CUSTOMER' | 'DISPATCHER' | 'ADMIN' | 'TECHNICIAN',
  status: 'ACTIVE' | 'SUSPENDED' = 'ACTIVE',
): Promise<string> {
  const result = await pool.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, full_name, role, status)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [email, await hashPassword(password), 'Seeded User', role, status],
  );
  return result.rows[0]!.id;
}

async function register(body: Record<string, unknown>) {
  return request(app).post('/api/auth/register').send(body);
}

async function login(email: string, pass: string) {
  return request(app).post('/api/auth/login').send({ email, password: pass });
}

beforeEach(resetUsers);
afterAll(async () => {
  await pool.end();
});

describe('POST /api/auth/register', () => {
  it('creates a customer and the matching customer profile row', async () => {
    const response = await register({ ...customer, fullName: 'Asha Rao' });

    expect(response.status).toBe(201);
    expect(response.body.user.role).toBe('CUSTOMER');

    const profiles = await pool.query('SELECT user_id FROM customers');
    expect(profiles.rowCount).toBe(1);
  });

  it('never returns the password hash', async () => {
    const response = await register({ ...customer, fullName: 'Asha Rao' });
    expect(JSON.stringify(response.body)).not.toContain('scrypt$');
    expect(response.body.user.passwordHash).toBeUndefined();
  });

  it('stores the password only as a hash', async () => {
    await register({ ...customer, fullName: 'Asha Rao' });
    const row = await pool.query<{ password_hash: string }>('SELECT password_hash FROM users');
    expect(row.rows[0]!.password_hash).not.toContain(password);
  });

  it('refuses a second account on the same email', async () => {
    await register({ ...customer, fullName: 'Asha Rao' });
    const second = await register({ ...customer, fullName: 'Someone Else' });

    expect(second.status).toBe(409);
    const count = await pool.query('SELECT 1 FROM users');
    expect(count.rowCount).toBe(1);
  });

  it('treats email as case-insensitive, so one person cannot hold two accounts', async () => {
    await register({ ...customer, fullName: 'Asha Rao' });
    const second = await register({
      email: 'Customer@Test.Local',
      password,
      fullName: 'Asha Rao',
    });
    expect(second.status).toBe(409);
  });

  it('refuses a short password', async () => {
    const response = await register({ email: 'x@test.local', password: 'short', fullName: 'X' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('refuses a malformed email', async () => {
    const response = await register({ email: 'not-an-email', password, fullName: 'X' });
    expect(response.status).toBe(400);
  });

  it('ignores a role supplied by the caller: self-signup is always a customer', async () => {
    const response = await register({ ...customer, fullName: 'Asha Rao', role: 'ADMIN' });
    expect(response.body.user.role).toBe('CUSTOMER');

    const row = await pool.query<{ role: string }>('SELECT role FROM users');
    expect(row.rows[0]!.role).toBe('CUSTOMER');
  });
});

describe('POST /api/auth/login', () => {
  it('returns an access token and sets a refresh cookie', async () => {
    await seedUser(customer.email, 'CUSTOMER');
    const response = await login(customer.email, password);

    expect(response.status).toBe(200);
    expect(typeof response.body.accessToken).toBe('string');

    const cookie = response.headers['set-cookie']?.[0] ?? '';
    expect(cookie).toContain('HttpOnly');
  });

  it('keeps the refresh token out of the JSON body', async () => {
    await seedUser(customer.email, 'CUSTOMER');
    const response = await login(customer.email, password);
    expect(response.body.refreshToken).toBeUndefined();
  });

  it('stores the refresh token as a hash, not in the clear', async () => {
    await seedUser(customer.email, 'CUSTOMER');
    const response = await login(customer.email, password);
    const sent = /refresh_token=([^;]+)/.exec(response.headers['set-cookie']?.[0] ?? '')?.[1];

    const stored = await pool.query<{ token_hash: string }>('SELECT token_hash FROM refresh_tokens');
    expect(stored.rowCount).toBe(1);
    expect(stored.rows[0]!.token_hash).not.toEqual(sent);
  });

  it('rejects a wrong password', async () => {
    await seedUser(customer.email, 'CUSTOMER');
    const response = await login(customer.email, 'WrongPassword#1');
    expect(response.status).toBe(401);
  });

  it('gives an unknown email and a wrong password the same answer, so accounts cannot be probed', async () => {
    await seedUser(customer.email, 'CUSTOMER');
    const wrongPassword = await login(customer.email, 'WrongPassword#1');
    const unknownEmail = await login('nobody@test.local', password);

    expect(unknownEmail.status).toBe(wrongPassword.status);
    expect(unknownEmail.body).toEqual(wrongPassword.body);
  });

  it('refuses a suspended account even with the right password', async () => {
    await seedUser(customer.email, 'CUSTOMER', 'SUSPENDED');
    const response = await login(customer.email, password);
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('ACCOUNT_NOT_ACTIVE');
  });
});

describe('GET /api/auth/me', () => {
  it('returns the signed-in user', async () => {
    await seedUser(customer.email, 'CUSTOMER');
    const { body } = await login(customer.email, password);

    const response = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${body.accessToken}`);

    expect(response.status).toBe(200);
    expect(response.body.user.email).toBe(customer.email);
    expect(response.body.permissions).toContain('job:create');
  });

  it('refuses a request with no token', async () => {
    const response = await request(app).get('/api/auth/me');
    expect(response.status).toBe(401);
  });

  it('refuses a token for a user who has since been suspended', async () => {
    await seedUser(customer.email, 'CUSTOMER');
    const { body } = await login(customer.email, password);
    await pool.query(`UPDATE users SET status = 'SUSPENDED'`);

    const response = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${body.accessToken}`);

    expect(response.status).toBe(403);
  });

  it('refuses a token for a user who has been deleted', async () => {
    await seedUser(customer.email, 'CUSTOMER');
    const { body } = await login(customer.email, password);
    await pool.query('DELETE FROM users');

    const response = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${body.accessToken}`);

    expect(response.status).toBe(401);
  });
});

describe('POST /api/auth/refresh', () => {
  async function loginAndGetCookie(): Promise<string> {
    await seedUser(customer.email, 'CUSTOMER');
    const response = await login(customer.email, password);
    return response.headers['set-cookie']![0]!;
  }

  it('exchanges a valid refresh cookie for a new access token', async () => {
    const cookie = await loginAndGetCookie();
    const response = await request(app).post('/api/auth/refresh').set('Cookie', cookie);

    expect(response.status).toBe(200);
    expect(typeof response.body.accessToken).toBe('string');
  });

  it('rotates the token, so the old one stops working once the race window passes', async () => {
    const cookie = await loginAndGetCookie();
    await request(app).post('/api/auth/refresh').set('Cookie', cookie);
    await pool.query(`UPDATE refresh_tokens SET revoked_at = now() - interval '1 hour'
                       WHERE revoked_at IS NOT NULL`);

    const reused = await request(app).post('/api/auth/refresh').set('Cookie', cookie);
    expect(reused.status).toBe(401);
  });

  it('ends a signed-out session at once, with no grace period', async () => {
    const cookie = await loginAndGetCookie();
    await request(app).post('/api/auth/logout').set('Cookie', cookie);

    const response = await request(app).post('/api/auth/refresh').set('Cookie', cookie);
    expect(response.status).toBe(401);
  });

  it('revokes every session when an old token is replayed, because that means it leaked', async () => {
    const cookie = await loginAndGetCookie();
    const rotated = await request(app).post('/api/auth/refresh').set('Cookie', cookie);
    const newCookie = rotated.headers['set-cookie']![0]!;

    // Pushed outside the race window, so this is a replay rather than two tabs racing.
    await pool.query(`UPDATE refresh_tokens SET revoked_at = now() - interval '1 hour'
                       WHERE revoked_at IS NOT NULL`);
    await request(app).post('/api/auth/refresh').set('Cookie', cookie);

    const afterBreach = await request(app).post('/api/auth/refresh').set('Cookie', newCookie);
    expect(afterBreach.status).toBe(401);
  });

  it('tolerates two tabs refreshing at the same moment instead of signing both out', async () => {
    const cookie = await loginAndGetCookie();

    const [first, second] = await Promise.all([
      request(app).post('/api/auth/refresh').set('Cookie', cookie),
      request(app).post('/api/auth/refresh').set('Cookie', cookie),
    ]);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);

    // The session must still be usable afterwards, which is the whole point.
    const stillWorking = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', first.headers['set-cookie']![0]!);
    expect(stillWorking.status).toBe(200);
  });

  it('does not let a replay slide the race window forward indefinitely', async () => {
    const cookie = await loginAndGetCookie();
    await request(app).post('/api/auth/refresh').set('Cookie', cookie);

    const firstRevokedAt = await pool.query<{ revoked_at: Date }>(
      'SELECT revoked_at FROM refresh_tokens WHERE revoked_at IS NOT NULL',
    );
    await request(app).post('/api/auth/refresh').set('Cookie', cookie);
    const afterReplay = await pool.query<{ revoked_at: Date }>(
      'SELECT revoked_at FROM refresh_tokens WHERE token_hash = $1',
      [
        (
          await pool.query<{ token_hash: string }>(
            'SELECT token_hash FROM refresh_tokens WHERE revoked_at IS NOT NULL ORDER BY created_at LIMIT 1',
          )
        ).rows[0]!.token_hash,
      ],
    );

    expect(afterReplay.rows[0]!.revoked_at.getTime()).toBe(
      firstRevokedAt.rows[0]!.revoked_at.getTime(),
    );
  });

  it('refuses a request with no cookie', async () => {
    const response = await request(app).post('/api/auth/refresh');
    expect(response.status).toBe(401);
  });

  it('refuses an invented token', async () => {
    await seedUser(customer.email, 'CUSTOMER');
    const response = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', 'refresh_token=completely-made-up');
    expect(response.status).toBe(401);
  });

  it('refuses an expired token', async () => {
    const cookie = await loginAndGetCookie();
    await pool.query(`UPDATE refresh_tokens SET expires_at = now() - interval '1 day'`);

    const response = await request(app).post('/api/auth/refresh').set('Cookie', cookie);
    expect(response.status).toBe(401);
  });
});

describe('POST /api/auth/logout', () => {
  it('revokes the session so the refresh token cannot be used again', async () => {
    await seedUser(customer.email, 'CUSTOMER');
    const loggedIn = await login(customer.email, password);
    const cookie = loggedIn.headers['set-cookie']![0]!;

    const logout = await request(app).post('/api/auth/logout').set('Cookie', cookie);
    expect(logout.status).toBe(204);

    const afterLogout = await request(app).post('/api/auth/refresh').set('Cookie', cookie);
    expect(afterLogout.status).toBe(401);
  });

  it('succeeds even with no session, so the client can always clear its state', async () => {
    const response = await request(app).post('/api/auth/logout');
    expect(response.status).toBe(204);
  });
});
