import { createHash, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { authConfig } from '../config/auth.ts';
import type { UserRole } from './permissions.ts';

export type AccessTokenPayload = {
  sub: string;
  role: UserRole;
  iat: number;
  exp: number;
};

/**
 * The access token carries the role so ordinary requests need no extra lookup for it.
 * It is signed, not encrypted: anyone holding it can read the role, but changing it
 * invalidates the signature.
 */
export function signAccessToken(user: { id: string; role: UserRole }): string {
  return jwt.sign({ role: user.role }, authConfig.secret, {
    subject: user.id,
    expiresIn: authConfig.accessTokenTtl,
    issuer: authConfig.issuer,
    audience: authConfig.audience,
    algorithm: 'HS256',
  });
}

/**
 * Throws on anything wrong: bad signature, wrong issuer or audience, or expiry.
 * The algorithm is pinned so a token claiming alg "none" cannot be accepted.
 */
export function verifyAccessToken(token: string): AccessTokenPayload {
  const payload = jwt.verify(token, authConfig.secret, {
    issuer: authConfig.issuer,
    audience: authConfig.audience,
    algorithms: ['HS256'],
  });

  if (typeof payload === 'string' || !payload.sub) {
    throw new jwt.JsonWebTokenError('Token payload is not in the expected shape');
  }

  return payload as AccessTokenPayload;
}

export type IssuedRefreshToken = {
  /** Sent to the browser. Never written to the database. */
  token: string;
  /** Written to the database. Never sent anywhere. */
  tokenHash: string;
  expiresAt: Date;
};

/**
 * A refresh token is random, not signed. There is nothing to read inside it, and its
 * only meaning is that a matching hash exists in refresh_tokens and is still live.
 */
export function issueRefreshToken(): IssuedRefreshToken {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + authConfig.refreshTokenDays * 86_400_000);
  return { token, tokenHash: hashRefreshToken(token), expiresAt };
}

/**
 * Plain SHA-256 is right here where it would be wrong for a password: the token is 256
 * random bits, so there is no small set of likely values to guess through.
 */
export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
