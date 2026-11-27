/**
 * The only place that talks to the API.
 *
 * The access token is held in a module variable, not in localStorage. A script that
 * manages to run on the page can read localStorage; it cannot read a closure. The
 * refresh token is in an httpOnly cookie the browser sends on its own, and this code
 * never sees it.
 */

let accessToken: string | null = null;

export const setAccessToken = (token: string | null): void => {
  accessToken = token;
};

export const getAccessToken = (): string | null => accessToken;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: { field: string; message: string }[],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type RequestOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  /** Set internally to stop a failed refresh from triggering another refresh. */
  skipRefresh?: boolean;
};

async function send<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const response = await fetch(path, {
    method: options.method ?? 'GET',
    credentials: 'include',
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      ...options.headers,
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  // A 15 minute token expires while someone is still filling in a form. Rather than
  // throwing them out, the call is retried once behind a silent refresh.
  if (response.status === 401 && !options.skipRefresh) {
    const refreshed = await tryRefresh();
    if (refreshed) return send<T>(path, { ...options, skipRefresh: true });
  }

  if (response.status === 204) return undefined as T;

  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    const error = payload?.error;
    throw new ApiError(
      response.status,
      error?.code ?? 'UNKNOWN',
      error?.message ?? 'Something went wrong.',
      error?.details,
    );
  }

  return payload as T;
}

/**
 * Refreshing is single-flight: callers that arrive while one is running wait for it
 * rather than starting another.
 *
 * Each refresh rotates the token, so two at once would send the same token twice and
 * look like a replay. Three things make that easy to trigger: React runs effects twice
 * in development, several queries can get a 401 together, and the user may have the
 * app open in two tabs.
 */
let refreshInFlight: Promise<SessionResponse | null> | null = null;

function refreshOnce(): Promise<SessionResponse | null> {
  refreshInFlight ??= (async () => {
    try {
      const response = await fetch('/api/auth/refresh', { method: 'POST' });
      if (!response.ok) {
        setAccessToken(null);
        return null;
      }
      const session = (await response.json()) as SessionResponse;
      setAccessToken(session.accessToken);
      return session;
    } catch {
      setAccessToken(null);
      return null;
    } finally {
      // Cleared only once settled, so the next genuine refresh starts a new call.
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

async function tryRefresh(): Promise<boolean> {
  return (await refreshOnce()) !== null;
}

export const api = {
  get: <T>(path: string) => send<T>(path),
  post: <T>(path: string, body?: unknown, headers?: Record<string, string>) =>
    send<T>(path, { method: 'POST', body, headers }),
  patch: <T>(path: string, body?: unknown) => send<T>(path, { method: 'PATCH', body }),
  put: <T>(path: string, body?: unknown) => send<T>(path, { method: 'PUT', body }),
  delete: <T>(path: string) => send<T>(path, { method: 'DELETE' }),
};

export type UserRole = 'CUSTOMER' | 'DISPATCHER' | 'ADMIN' | 'TECHNICIAN';

export type AuthUser = {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: UserRole;
};

export type SessionResponse = {
  user: AuthUser;
  accessToken: string;
  permissions: string[];
};

export const authApi = {
  register: (body: { email: string; password: string; fullName: string; phone?: string }) =>
    api.post<{ user: AuthUser }>('/api/auth/register', body),
  login: (body: { email: string; password: string }) =>
    api.post<SessionResponse>('/api/auth/login', body),
  logout: () => api.post<void>('/api/auth/logout'),
  /** Called once on load: the cookie survives a reload of the page, the token does not. */
  restore: (): Promise<SessionResponse | null> => refreshOnce(),
};
