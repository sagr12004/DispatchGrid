/**
 * The permission matrix: the one place that answers "may this role do this?".
 *
 * Routes ask for a permission, never for a role, so a rule changes here rather than in
 * a dozen handlers. Anything not listed is denied; there is no wildcard and no ranking
 * where a senior role automatically inherits a junior one.
 */

export type UserRole = 'CUSTOMER' | 'DISPATCHER' | 'ADMIN' | 'TECHNICIAN';

export const ALL_PERMISSIONS = [
  // Customer work
  'job:create',
  'job:read:own',
  'job:cancel:own',
  'feedback:create',
  'notification:read:own',

  // Dispatch and oversight
  'job:read:any',
  'job:reprioritise',
  'technician:read',
  'assignment:read:any',
  'assignment:propose',
  'assignment:confirm',
  'assignment:override',
  'schedule:recover',
  'analytics:read',

  // Technician self-service
  'assignment:read:own',
  'assignment:respond',
  'job:status:update',
  'availability:report',
  'skill:declare',

  // Administration
  'technician:manage',
  'skill:verify',
  'user:manage',
  'policy:manage',
  'audit:read',
] as const;

export type Permission = (typeof ALL_PERMISSIONS)[number];

const CUSTOMER_PERMISSIONS = [
  'job:create',
  'job:read:own',
  'job:cancel:own',
  'feedback:create',
  'notification:read:own',
] as const satisfies readonly Permission[];

/**
 * Note what is absent: no technician permission of any kind. A customer cannot list
 * technicians, cannot see who is coming, and cannot ask for a particular person. That
 * is the project's central rule, and this is where it is enforced.
 */

const TECHNICIAN_PERMISSIONS = [
  'assignment:read:own',
  'assignment:respond',
  'job:status:update',
  'availability:report',
  'skill:declare',
  'notification:read:own',
] as const satisfies readonly Permission[];

/** A technician sees assigned work only, and only after a dispatcher has confirmed it. */

const DISPATCHER_PERMISSIONS = [
  'job:read:any',
  'job:reprioritise',
  'technician:read',
  'assignment:read:any',
  'assignment:propose',
  'assignment:confirm',
  'assignment:override',
  'schedule:recover',
  'analytics:read',
  'notification:read:own',
] as const satisfies readonly Permission[];

/** Admin is a dispatcher plus the decisions that change the company itself. */
const ADMIN_PERMISSIONS = [
  ...DISPATCHER_PERMISSIONS,
  'technician:manage',
  'skill:verify',
  'user:manage',
  'policy:manage',
  'audit:read',
] as const satisfies readonly Permission[];

const MATRIX: Record<UserRole, readonly Permission[]> = {
  CUSTOMER: CUSTOMER_PERMISSIONS,
  TECHNICIAN: TECHNICIAN_PERMISSIONS,
  DISPATCHER: DISPATCHER_PERMISSIONS,
  ADMIN: ADMIN_PERMISSIONS,
};

export function can(role: UserRole, permission: Permission): boolean {
  return MATRIX[role]?.includes(permission) ?? false;
}

/** Sent to the client after login so a dashboard can hide what the user cannot do. */
export function permissionsFor(role: UserRole): readonly Permission[] {
  return MATRIX[role] ?? [];
}
