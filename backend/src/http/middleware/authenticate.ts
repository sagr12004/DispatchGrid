import type { RequestHandler } from 'express';
import { loadActiveUser } from '../../auth/service.ts';
import { verifyAccessToken } from '../../auth/tokens.ts';
import { AppError, unauthenticated } from '../errors.ts';

function bearerToken(header: string | undefined): string | undefined {
  if (!header?.startsWith('Bearer ')) return undefined;
  return header.slice('Bearer '.length).trim() || undefined;
}

/**
 * Rejects the request unless a valid access token is present and the account behind it
 * is still active.
 *
 * The role is taken from the freshly loaded row rather than from the token, so an admin
 * demoted a minute ago stops being an admin immediately.
 */
export const authenticate: RequestHandler = async (req, _res, next) => {
  const token = bearerToken(req.headers.authorization);
  if (!token) {
    next(unauthenticated());
    return;
  }

  try {
    const payload = verifyAccessToken(token);
    const user = await loadActiveUser(payload.sub);
    req.auth = { userId: user.id, role: user.role };
    next();
  } catch (error) {
    // A malformed or expired token is a failed sign-in, never a 500. A suspended or
    // deleted account already carries its own status, so that is passed through.
    next(error instanceof AppError ? error : unauthenticated());
  }
};
