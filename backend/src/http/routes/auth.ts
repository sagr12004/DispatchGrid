import { Router, type CookieOptions, type Response } from 'express';
import { z } from 'zod';
import { authConfig, httpConfig } from '../../config/auth.ts';
import { permissionsFor } from '../../auth/permissions.ts';
import {
  loadActiveUser,
  login,
  logout,
  refreshSession,
  registerCustomer,
  type SignedInSession,
} from '../../auth/service.ts';
import { unauthenticated } from '../errors.ts';
import { authenticate } from '../middleware/authenticate.ts';

export const authRouter = Router();

/**
 * Twelve characters with no composition rules. Length beats forced symbols, which push
 * people towards predictable substitutions, and the 2017 NIST guidance agrees.
 */
const passwordField = z
  .string()
  .min(12, 'Use at least 12 characters.')
  .max(200, 'That is longer than we can store.');

const registerBody = z.object({
  email: z.email('Enter a valid email address.'),
  password: passwordField,
  fullName: z.string().min(2, 'Enter your name.').max(120),
  phone: z.string().min(8).max(20).optional(),
});

const loginBody = z.object({
  email: z.email('Enter a valid email address.'),
  password: z.string().min(1, 'Enter your password.'),
});

/**
 * httpOnly keeps JavaScript, and therefore an injected script, from reading the token.
 * sameSite lax stops another site from triggering a silent refresh.
 */
function refreshCookieOptions(expiresAt: Date): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: httpConfig.secureCookies,
    path: authConfig.refreshCookiePath,
    expires: expiresAt,
  };
}

/** The refresh token goes in the cookie only; the body carries the access token. */
function sendSession(res: Response, session: SignedInSession, status = 200): void {
  res
    .cookie(
      authConfig.refreshCookieName,
      session.refreshToken,
      refreshCookieOptions(session.refreshExpiresAt),
    )
    .status(status)
    .json({
      user: session.user,
      accessToken: session.accessToken,
      permissions: permissionsFor(session.user.role),
    });
}

authRouter.post('/register', async (req, res) => {
  // Parsed, not spread: an extra "role" field in the request is dropped here.
  const input = registerBody.parse(req.body);
  const user = await registerCustomer(input);
  res.status(201).json({ user });
});

authRouter.post('/login', async (req, res) => {
  const input = loginBody.parse(req.body);
  sendSession(res, await login(input));
});

authRouter.post('/refresh', async (req, res) => {
  const token = req.cookies?.[authConfig.refreshCookieName] as string | undefined;
  if (!token) throw unauthenticated('Your session has ended. Please sign in again.');
  sendSession(res, await refreshSession(token));
});

authRouter.post('/logout', async (req, res) => {
  await logout(req.cookies?.[authConfig.refreshCookieName]);
  res
    .clearCookie(authConfig.refreshCookieName, { path: authConfig.refreshCookiePath })
    .status(204)
    .send();
});

/** Used by the dashboards on load to learn who is signed in and what to show. */
authRouter.get('/me', authenticate, async (req, res) => {
  const user = await loadActiveUser(req.auth!.userId);
  res.json({ user, permissions: permissionsFor(user.role) });
});
