import type { UserRole } from '../api/client.ts';

/** Where each role lands after signing in. */
export function homeFor(role: UserRole): string {
  if (role === 'TECHNICIAN') return '/my-work';
  if (role === 'ADMIN') return '/dispatch';
  if (role === 'DISPATCHER') return '/desk';
  return '/home';
}
