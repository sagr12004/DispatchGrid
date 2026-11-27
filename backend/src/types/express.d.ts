import type { UserRole } from '../auth/permissions.ts';

declare global {
  namespace Express {
    interface Request {
      /** Set by the authenticate middleware. Absent means nobody is signed in. */
      auth?: {
        userId: string;
        role: UserRole;
      };
    }
  }
}

export {};
