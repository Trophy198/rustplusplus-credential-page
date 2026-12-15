/** Pure parts of credential issuing, shared by the API routes. */
import { CONFIG_COOKIE, buildLoginFlagCookie } from '../authCookie.ts';

export interface FcmCredentials {
  gcm: { androidId: string; securityToken: string };
  fcm: { token: string };
}

export interface CompleteInput {
  steamId: string;
  /** Token Facepunch returned for the registration. It replaces the one from the Steam login. */
  registeredToken: string;
  fcmCredentials: FcmCredentials;
}

const TWO_WEEKS_SECONDS = 14 * 24 * 60 * 60;

// These values end up in the /credentials command, so no spaces or line breaks.
const matches = (value: unknown, pattern: RegExp): value is string => typeof value === 'string' && pattern.test(value);
const TOKEN = /^[\w+/=.~-]{1,2048}$/;
const FCM_TOKEN = /^[\w:.-]{1,1024}$/;
const DIGITS = /^\d{1,20}$/;
const STEAM_ID = /^\d{17}$/;

/** Validates the body of /api/credentials/complete, which comes from the browser. */
export function parseCompleteInput(body: any): CompleteInput | null {
  const gcm = body?.fcmCredentials?.gcm;
  const fcmToken = body?.fcmCredentials?.fcm?.token;
  if (
    !matches(body?.registeredToken, TOKEN) ||
    !matches(body.steamId, STEAM_ID) ||
    !matches(gcm?.androidId, DIGITS) ||
    !matches(gcm.securityToken, DIGITS) ||
    !matches(fcmToken, FCM_TOKEN)
  ) {
    return null;
  }
  return {
    steamId: body.steamId,
    registeredToken: body.registeredToken,
    fcmCredentials: {
      gcm: { androidId: gcm.androidId, securityToken: gcm.securityToken },
      fcm: { token: fcmToken },
    },
  };
}

/** Facepunch tokens carry their claims (iss, exp) in the first segment. */
function decodeClaims(token: string): { iss?: unknown; exp?: unknown } {
  return JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString('utf8'));
}

/** Throws when Facepunch's token cannot be decoded. */
export function buildCredentialCookies(input: CompleteInput, now = Date.now()) {
  const claims = decodeClaims(input.registeredToken);

  // The cookie lifetime follows the token's `exp`. If the token carries no
  // usable expiry (missing, malformed, or already in the past) the browser
  // would drop the cookie immediately, so fall back to the documented 2-week
  // lifetime and record which source was used.
  const tokenExp = Number(claims.exp);
  const tokenExpIsUsable = Number.isFinite(tokenExp) && tokenExp * 1000 > now;
  const expireDateSeconds = tokenExpIsUsable ? tokenExp : Math.floor(now / 1000) + TWO_WEEKS_SECONDS;
  const expiryDate = new Date(expireDateSeconds * 1000);

  const config = {
    fcm_credentials: input.fcmCredentials,
    steamId: input.steamId,
    expire_date: expireDateSeconds,
    issued_date: claims.iss,
    // Since the Nov 2026 Rust+ relay change the bot connects with this token instead of ip:port.
    // Like the official app, use the token from the registration: handing out the login token
    // is the suspected reason why the relay refused bots with 403 after a few hours.
    rustplus_auth_token: input.registeredToken,
  };

  return {
    cookies: [
      `${CONFIG_COOKIE}=${encodeURIComponent(JSON.stringify(config))}; Path=/; HttpOnly; SameSite=Lax; Secure; Expires=${expiryDate.toUTCString()}`,
      buildLoginFlagCookie(expiryDate),
    ],
    expiresInDays: Math.round(((expireDateSeconds * 1000 - now) / 86_400_000) * 10) / 10,
    expSource: tokenExpIsUsable ? 'token' : 'fallback',
  };
}
