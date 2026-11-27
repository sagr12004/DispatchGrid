import type { RequestHandler } from 'express';
import { can, type Permission, type UserRole } from '../../auth/permissions.ts';
import { forbidden, unauthenticated } from '../errors.ts';

/**
 * Prefer this over requireRole. Routes should say what they need doing, not who is
 * allowed, so changing the rule means editing the matrix rather than the route.
 */
export function requirePermission(permission: Permission): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) {
      next(unauthenticated());
      return;
    }
    next(can(req.auth.role, permission) ? undefined : forbidden());
  };
}

/** For the few endpoints that are about the role itself rather than an action. */
export function requireRole(...roles: UserRole[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) {
      next(unauthenticated());
      return;
    }
    next(roles.includes(req.auth.role) ? undefined : forbidden());
  };
}
