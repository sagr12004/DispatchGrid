import type { UserRole } from '../api/client.ts';

export type NavItem = { to: string; label: string; end?: boolean };

export const ROLE_LABELS: Record<UserRole, string> = {
  CUSTOMER: 'Customer',
  DISPATCHER: 'Dispatcher',
  ADMIN: 'Admin',
  TECHNICIAN: 'Engineer',
};

/** Only screens that already talk to the API. Nothing here is a placeholder. */
export const NAV: Record<UserRole, NavItem[]> = {
  CUSTOMER: [
    { to: '/home', label: 'My requests', end: true },
    { to: '/requests/new', label: 'Book a service' },
  ],
  DISPATCHER: [{ to: '/desk', label: 'Home', end: true }],
  ADMIN: [
    { to: '/dispatch', label: 'All requests', end: true },
    { to: '/dispatch/engineers', label: 'Engineers' },
  ],
  TECHNICIAN: [
    { to: '/my-work', label: 'My jobs', end: true },
    { to: '/my-availability', label: 'Time off' },
  ],
};

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '');
  return letters.join('') || '?';
}

export function titleFor(pathname: string, role: UserRole): string {
  const items = NAV[role];
  const match = [...items]
    .sort((a, b) => b.to.length - a.to.length)
    .find((item) =>
      item.end ? pathname === item.to : pathname === item.to || pathname.startsWith(`${item.to}/`),
    );
  return match?.label ?? 'Dashboard';
}
