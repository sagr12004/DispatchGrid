/**
 * The authorize middleware, tested without a database.
 *
 * A throwaway Express app sets req.auth directly, so these cases measure the guard
 * itself rather than the login flow. The login flow is covered in auth.routes.test.ts.
 *
 * Run:  npm test -- authorize
 */
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { UserRole } from '../../src/auth/permissions.ts';
import { requirePermission, requireRole } from '../../src/http/middleware/authorize.ts';
import { errorHandler } from '../../src/http/middleware/errorHandler.ts';

/** An app where the caller's role is whatever the test says it is. */
function appAs(role: UserRole | undefined) {
  const app = express();
  app.use((req, _res, next) => {
    if (role) req.auth = { userId: 'user-1', role };
    next();
  });
  app.get('/directory', requirePermission('technician:read'), (_req, res) => {
    res.json({ ok: true });
  });
  app.get('/audit', requireRole('ADMIN'), (_req, res) => {
    res.json({ ok: true });
  });
  app.use(errorHandler);
  return app;
}

describe('requirePermission', () => {
  it('lets a dispatcher through', async () => {
    const response = await request(appAs('DISPATCHER')).get('/directory');
    expect(response.status).toBe(200);
  });

  it('refuses a customer with 403, not 404 or 500', async () => {
    const response = await request(appAs('CUSTOMER')).get('/directory');
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });

  it('refuses a technician looking at other technicians', async () => {
    const response = await request(appAs('TECHNICIAN')).get('/directory');
    expect(response.status).toBe(403);
  });

  it('returns 401 when nobody is signed in, so the client knows to log in', async () => {
    const response = await request(appAs(undefined)).get('/directory');
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('does not leak which permission was missing', async () => {
    const response = await request(appAs('CUSTOMER')).get('/directory');
    expect(JSON.stringify(response.body)).not.toContain('technician:read');
  });
});

describe('requireRole', () => {
  it('lets an admin through', async () => {
    await expect(
      request(appAs('ADMIN'))
        .get('/audit')
        .then((r) => r.status),
    ).resolves.toBe(200);
  });

  it('refuses a dispatcher, because role is checked exactly and not by rank', async () => {
    const response = await request(appAs('DISPATCHER')).get('/audit');
    expect(response.status).toBe(403);
  });
});
