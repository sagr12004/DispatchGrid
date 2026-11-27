/**
 * Password hashing. These are pure unit tests: no database, no HTTP.
 *
 * Run:  npm test -- password
 */
import { describe, expect, it } from 'vitest';
import { hashPassword, needsRehash, verifyPassword } from '../../src/auth/password.ts';

describe('password hashing', () => {
  it('never stores the password itself', async () => {
    const stored = await hashPassword('correct horse battery staple');
    expect(stored).not.toContain('correct horse battery staple');
    expect(stored.startsWith('scrypt$')).toBe(true);
  });

  it('accepts the correct password', async () => {
    const stored = await hashPassword('Dispatch#2026');
    await expect(verifyPassword('Dispatch#2026', stored)).resolves.toBe(true);
  });

  it('rejects a wrong password', async () => {
    const stored = await hashPassword('Dispatch#2026');
    await expect(verifyPassword('dispatch#2026', stored)).resolves.toBe(false);
    await expect(verifyPassword('', stored)).resolves.toBe(false);
  });

  it('produces a different hash each time, so equal passwords are not detectable', async () => {
    const first = await hashPassword('same-password');
    const second = await hashPassword('same-password');
    expect(first).not.toEqual(second);
    await expect(verifyPassword('same-password', first)).resolves.toBe(true);
    await expect(verifyPassword('same-password', second)).resolves.toBe(true);
  });

  it('rejects a stored value that has been tampered with instead of throwing', async () => {
    await expect(verifyPassword('anything', 'not-a-hash')).resolves.toBe(false);
    await expect(verifyPassword('anything', 'scrypt$16384$8$1$abc')).resolves.toBe(false);
  });

  it('flags hashes written with weaker parameters for rehashing', async () => {
    const current = await hashPassword('Dispatch#2026');
    expect(needsRehash(current)).toBe(false);
    expect(needsRehash('scrypt$1024$8$1$0011$0011')).toBe(true);
  });
});
