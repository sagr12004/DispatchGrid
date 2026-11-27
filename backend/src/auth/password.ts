import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

/**
 * scrypt ships inside Node, so there is no native module to compile on Windows and
 * nothing extra to install. It is memory-hard, which is the property that makes
 * bulk guessing expensive even on a GPU.
 *
 * N is the cost: 16384 blocks of 128 * r bytes is about 16 MB per hash. That is
 * deliberate on a laptop with little spare memory, since only a handful of logins
 * happen at once.
 */
const PARAMS = { N: 16_384, r: 8, p: 1 } as const;
const KEY_LENGTH = 64;
const SALT_LENGTH = 16;

/** Node refuses to allocate past maxmem, so it is set a little above what N, r and p need. */
const maxmem = 256 * PARAMS.N * PARAMS.r;

/** Stored as scrypt$N$r$p$salt$hash so parameters can change without breaking old rows. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LENGTH);
  const derived = await scryptAsync(password, salt, KEY_LENGTH, { ...PARAMS, maxmem });
  return [
    'scrypt',
    PARAMS.N,
    PARAMS.r,
    PARAMS.p,
    salt.toString('base64url'),
    derived.toString('base64url'),
  ].join('$');
}

type ParsedHash = {
  N: number;
  r: number;
  p: number;
  salt: Buffer;
  hash: Buffer;
};

function parse(stored: string): ParsedHash | undefined {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return undefined;

  const [, n, r, p, salt, hash] = parts as [string, string, string, string, string, string];
  const parsed = {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    salt: Buffer.from(salt, 'base64url'),
    hash: Buffer.from(hash, 'base64url'),
  };

  const sane =
    Number.isInteger(parsed.N) &&
    Number.isInteger(parsed.r) &&
    Number.isInteger(parsed.p) &&
    parsed.N > 1 &&
    parsed.r > 0 &&
    parsed.p > 0 &&
    parsed.salt.length > 0 &&
    parsed.hash.length > 0;

  return sane ? parsed : undefined;
}

/**
 * Returns false rather than throwing on a damaged stored value, so a corrupt row
 * is a failed login instead of a 500 that tells an attacker something.
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parsed = parse(stored);
  if (!parsed) return false;

  try {
    const derived = await scryptAsync(password, parsed.salt, parsed.hash.length, {
      N: parsed.N,
      r: parsed.r,
      p: parsed.p,
      maxmem: 256 * parsed.N * parsed.r,
    });
    // Compared byte by byte in constant time so the reply does not leak how much matched.
    return timingSafeEqual(derived, parsed.hash);
  } catch {
    return false;
  }
}

/** True when a row was written with weaker settings and should be rehashed at next login. */
export function needsRehash(stored: string): boolean {
  const parsed = parse(stored);
  if (!parsed) return true;
  return parsed.N < PARAMS.N || parsed.r < PARAMS.r || parsed.p < PARAMS.p;
}

/**
 * Burns roughly the same time as a real check. Used when the email is unknown, so an
 * attacker cannot tell existing accounts apart by how fast the rejection arrives.
 */
export async function fakeVerify(): Promise<void> {
  await scryptAsync('dummy', randomBytes(SALT_LENGTH), KEY_LENGTH, { ...PARAMS, maxmem });
}
