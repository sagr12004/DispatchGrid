/**
 * Errors the client is allowed to see.
 *
 * Anything thrown that is not an AppError is treated as a bug and reported as a plain
 * 500 with no detail, so a stack trace or SQL message never reaches the browser.
 */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const badRequest = (code: string, message: string, details?: unknown): AppError =>
  new AppError(400, code, message, details);

export const unauthenticated = (message = 'Sign in to continue.'): AppError =>
  new AppError(401, 'UNAUTHENTICATED', message);

/** Deliberately vague: the reply does not name the permission that was missing. */
export const forbidden = (message = 'You do not have access to this.'): AppError =>
  new AppError(403, 'FORBIDDEN', message);

export const notFound = (message = 'Not found.'): AppError =>
  new AppError(404, 'NOT_FOUND', message);

export const conflict = (code: string, message: string): AppError =>
  new AppError(409, code, message);
