import { env } from './env.ts';

/**
 * Token settings.
 *
 * The access token is short because nothing can revoke it once signed: a suspended
 * account is only shut out when the token expires or the next request loads the user.
 * The refresh token is long lived but is stored server side, so it can be revoked.
 */
export const authConfig = {
  get secret(): string {
    const secret = process.env.JWT_SECRET;
    if (!secret || secret.length < 32) {
      throw new Error(
        'JWT_SECRET must be set to at least 32 characters in .env. Generate one with: ' +
          'node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'base64url\'))"',
      );
    }
    return secret;
  },
  issuer: 'dispatchgrid',
  audience: 'dispatchgrid-web',
  accessTokenTtl: '15m',
  refreshTokenDays: 30,
  refreshCookieName: 'refresh_token',
  /** The refresh cookie is only sent to the endpoints that need it. */
  refreshCookiePath: '/api/auth',
} as const;

export const httpConfig = {
  port: Number(process.env.API_PORT ?? 4000),
  webOrigin: process.env.WEB_ORIGIN ?? 'http://localhost:5173',
  /** Secure cookies need HTTPS, which local development does not have. */
  secureCookies: process.env.NODE_ENV === 'production',
  routingMode: env.routingMode,
} as const;
