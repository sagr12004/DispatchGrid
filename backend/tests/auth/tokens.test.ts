/**
 * Access and refresh token behaviour. Pure unit tests: no database, no HTTP.
 *
 * Run:  npm test -- tokens
 */
import { describe, expect, it } from 'vitest';
import jwt from 'jsonwebtoken';
import { authConfig } from '../../src/config/auth.ts';
import {
  hashRefreshToken,
  issueRefreshToken,
  signAccessToken,
  verifyAccessToken,
} from '../../src/auth/tokens.ts';

const user = { id: '11111111-1111-1111-1111-111111111111', role: 'DISPATCHER' as const };

describe('access tokens', () => {
  it('round-trips the user id and role', () => {
    const payload = verifyAccessToken(signAccessToken(user));
    expect(payload.sub).toBe(user.id);
    expect(payload.role).toBe('DISPATCHER');
  });

  it('rejects a token signed with a different secret', () => {
    const forged = jwt.sign({ sub: user.id, role: 'ADMIN' }, 'attacker-secret', {
      expiresIn: '15m',
      issuer: authConfig.issuer,
      audience: authConfig.audience,
    });
    expect(() => verifyAccessToken(forged)).toThrow();
  });

  it('rejects a token whose payload was edited after signing', () => {
    const [header, , signature] = signAccessToken(user).split('.');
    const edited = Buffer.from(JSON.stringify({ sub: user.id, role: 'ADMIN' })).toString(
      'base64url',
    );
    expect(() => verifyAccessToken(`${header}.${edited}.${signature}`)).toThrow();
  });

  it('rejects an expired token', () => {
    const expired = jwt.sign({ sub: user.id, role: user.role }, authConfig.secret, {
      expiresIn: '-1s',
      issuer: authConfig.issuer,
      audience: authConfig.audience,
    });
    expect(() => verifyAccessToken(expired)).toThrow();
  });

  it('rejects a token issued for another audience', () => {
    const wrongAudience = jwt.sign({ sub: user.id, role: user.role }, authConfig.secret, {
      expiresIn: '15m',
      issuer: authConfig.issuer,
      audience: 'some-other-app',
    });
    expect(() => verifyAccessToken(wrongAudience)).toThrow();
  });

  it('rejects rubbish instead of crashing', () => {
    expect(() => verifyAccessToken('')).toThrow();
    expect(() => verifyAccessToken('a.b.c')).toThrow();
  });

  it('expires in minutes, not days, because it cannot be revoked', () => {
    const payload = verifyAccessToken(signAccessToken(user));
    const lifetimeSeconds = payload.exp - payload.iat;
    expect(lifetimeSeconds).toBeLessThanOrEqual(30 * 60);
  });
});

describe('refresh tokens', () => {
  it('returns a token to the client but only ever stores its hash', () => {
    const issued = issueRefreshToken();
    expect(issued.token.length).toBeGreaterThanOrEqual(32);
    expect(issued.tokenHash).not.toEqual(issued.token);
    expect(issued.tokenHash).toEqual(hashRefreshToken(issued.token));
  });

  it('is unguessable, so two tokens never collide', () => {
    const tokens = new Set(Array.from({ length: 200 }, () => issueRefreshToken().token));
    expect(tokens.size).toBe(200);
  });

  it('expires far enough ahead to be useful but not forever', () => {
    const issued = issueRefreshToken();
    const days = (issued.expiresAt.getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(1);
    expect(days).toBeLessThanOrEqual(60);
  });
});
