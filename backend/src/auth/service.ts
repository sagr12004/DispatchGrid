import { and, eq, isNull, sql } from 'drizzle-orm';
import { db } from '../db/client.ts';
import { customers, refreshTokens, users } from '../db/schema/identity.ts';
import { AppError, conflict, forbidden, unauthenticated } from '../http/errors.ts';
import { fakeVerify, hashPassword, needsRehash, verifyPassword } from './password.ts';
import type { UserRole } from './permissions.ts';
import { hashRefreshToken, issueRefreshToken, signAccessToken } from './tokens.ts';

export type PublicUser = {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: UserRole;
};

export type SignedInSession = {
  user: PublicUser;
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
};

/** Emails are compared in lower case so one person cannot hold two accounts. */
const normaliseEmail = (email: string): string => email.trim().toLowerCase();

/** Same reply for an unknown email and a wrong password, so accounts cannot be probed. */
const invalidCredentials = () => unauthenticated('Email or password is incorrect.');

const toPublicUser = (row: typeof users.$inferSelect): PublicUser => ({
  id: row.id,
  email: row.email,
  fullName: row.fullName,
  phone: row.phone,
  role: row.role,
});

/**
 * Public signup. The role is fixed to CUSTOMER and is never read from the request:
 * dispatchers, admins and technicians are created by an admin, not by signing up.
 */
export async function registerCustomer(input: {
  email: string;
  password: string;
  fullName: string;
  phone?: string;
}): Promise<PublicUser> {
  const email = normaliseEmail(input.email);
  const passwordHash = await hashPassword(input.password);

  return db.transaction(async (tx) => {
    const existing = await tx.select({ id: users.id }).from(users).where(eq(users.email, email));
    if (existing.length > 0) {
      throw conflict('EMAIL_IN_USE', 'An account already exists for this email.');
    }

    const [created] = await tx
      .insert(users)
      .values({
        email,
        passwordHash,
        fullName: input.fullName.trim(),
        phone: input.phone?.trim() || null,
        role: 'CUSTOMER',
      })
      .returning();

    if (!created) throw new Error('Insert returned no row');

    await tx.insert(customers).values({ userId: created.id });
    return toPublicUser(created);
  });
}

export async function login(input: {
  email: string;
  password: string;
}): Promise<SignedInSession> {
  const email = normaliseEmail(input.email);
  const [found] = await db.select().from(users).where(eq(users.email, email));

  if (!found) {
    // Spend the same time as a real check so timing does not reveal who has an account.
    await fakeVerify();
    throw invalidCredentials();
  }

  if (!(await verifyPassword(input.password, found.passwordHash))) {
    throw invalidCredentials();
  }

  // Checked after the password, so only the account holder learns it is suspended.
  if (found.status !== 'ACTIVE') {
    throw new AppError(
      403,
      'ACCOUNT_NOT_ACTIVE',
      'This account is not active. Contact the company for help.',
    );
  }

  // Cost settings can rise over time; an old row is upgraded the next time it is used.
  if (needsRehash(found.passwordHash)) {
    await db
      .update(users)
      .set({ passwordHash: await hashPassword(input.password) })
      .where(eq(users.id, found.id));
  }

  return startSession(toPublicUser(found));
}

async function startSession(user: PublicUser): Promise<SignedInSession> {
  const issued = issueRefreshToken();
  await db.insert(refreshTokens).values({
    userId: user.id,
    tokenHash: issued.tokenHash,
    expiresAt: issued.expiresAt,
  });

  return {
    user,
    accessToken: signAccessToken(user),
    refreshToken: issued.token,
    refreshExpiresAt: issued.expiresAt,
  };
}

/**
 * How long after rotation a token may be presented again without being treated as theft.
 *
 * Without this, ordinary behaviour looks like an attack. Two browser tabs opening at the
 * same moment, or a reply that never arrived so the client retried, both send the same
 * token twice within milliseconds. A thief, by contrast, replays a token they captured
 * earlier, which is minutes or hours later.
 *
 * Ten seconds is long enough to cover a race and far too short to be useful to anyone
 * who has copied a token out of a log or a proxy.
 */
const REUSE_LEEWAY_MS = 10_000;

/**
 * Exchanges a refresh token for a new one and a new access token.
 *
 * Rotation means each token works once. If an already-used token comes back long after
 * it was rotated away, the only explanations are a stolen copy or a bug, so every
 * session for that user is revoked and they must sign in again.
 */
export async function refreshSession(token: string): Promise<SignedInSession> {
  const tokenHash = hashRefreshToken(token);
  const [stored] = await db
    .select()
    .from(refreshTokens)
    .where(eq(refreshTokens.tokenHash, tokenHash));

  if (!stored) throw unauthenticated('Your session has ended. Please sign in again.');

  if (stored.revokedAt) {
    const racing =
      stored.revokedReason === 'ROTATED' &&
      Date.now() - stored.revokedAt.getTime() <= REUSE_LEEWAY_MS;

    // A token ended by signing out or by an earlier breach is finished, however
    // recently that happened. Only rotation gets the grace period.
    if (!racing) {
      await revokeAllSessions(stored.userId, 'REUSE_DETECTED');
      throw unauthenticated('Your session was ended for security. Please sign in again.');
    }
  }

  if (stored.expiresAt.getTime() <= Date.now()) {
    throw unauthenticated('Your session has expired. Please sign in again.');
  }

  const [user] = await db.select().from(users).where(eq(users.id, stored.userId));
  if (!user) throw unauthenticated('Your session has ended. Please sign in again.');
  if (user.status !== 'ACTIVE') throw forbidden('This account is not active.');

  // Only stamped the first time. Re-stamping on every replay would slide the leeway
  // window forward indefinitely, so a stolen token could be kept alive by using it.
  if (!stored.revokedAt) {
    await db
      .update(refreshTokens)
      .set({ revokedAt: new Date(), revokedReason: 'ROTATED' })
      .where(eq(refreshTokens.id, stored.id));
  }

  return startSession(toPublicUser(user));
}

/** Succeeds even when there is no live session, so the client can always clear its state. */
export async function logout(token: string | undefined): Promise<void> {
  if (!token) return;
  await db
    .update(refreshTokens)
    .set({ revokedAt: new Date(), revokedReason: 'LOGOUT' })
    .where(
      and(eq(refreshTokens.tokenHash, hashRefreshToken(token)), isNull(refreshTokens.revokedAt)),
    );
}

export async function revokeAllSessions(
  userId: string,
  reason: 'LOGOUT' | 'REUSE_DETECTED' | 'ADMIN' = 'ADMIN',
): Promise<void> {
  await db
    .update(refreshTokens)
    .set({ revokedAt: sql`now()`, revokedReason: reason })
    .where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));
}

/**
 * Loaded on every authenticated request. It costs one indexed lookup and means a
 * suspension or deletion takes effect at once rather than when the token expires.
 */
export async function loadActiveUser(userId: string): Promise<PublicUser> {
  const [found] = await db.select().from(users).where(eq(users.id, userId));
  if (!found) throw unauthenticated('Your account no longer exists.');
  if (found.status !== 'ACTIVE') throw forbidden('This account is not active.');
  return toPublicUser(found);
}

export async function updateProfile(
  userId: string,
  input: { fullName: string; phone: string | null },
): Promise<PublicUser> {
  const [updated] = await db
    .update(users)
    .set({
      fullName: input.fullName.trim(),
      phone: input.phone?.trim() || null,
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId))
    .returning();
  if (!updated) throw unauthenticated('Your account no longer exists.');
  return toPublicUser(updated);
}

export async function changePassword(
  userId: string,
  currentPassword: string,
  nextPassword: string,
): Promise<void> {
  const [found] = await db.select().from(users).where(eq(users.id, userId));
  if (!found) throw unauthenticated('Your account no longer exists.');
  if (!(await verifyPassword(currentPassword, found.passwordHash))) {
    throw forbidden('The current password is not correct.');
  }
  await db
    .update(users)
    .set({ passwordHash: await hashPassword(nextPassword), updatedAt: new Date() })
    .where(eq(users.id, userId));
  // Other devices should not keep working after a password change.
  await revokeAllSessions(userId, 'LOGOUT');
}
