import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import type { CookieOptions } from 'express';

const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
export const sessionLifetimeMs = 8 * 60 * 60 * 1000;

export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function sessionHash(token: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(createHash('sha256').update(token).digest());
}

export function csrfTokenFor(sessionToken: string): string {
  return createHmac('sha256', sessionToken)
    .update('salon-csrf-v1')
    .digest('base64url');
}

export function matchesCsrfToken(
  provided: string | undefined,
  expected: string,
): boolean {
  return (
    typeof provided === 'string' &&
    tokenPattern.test(provided) &&
    timingSafeEqual(
      Buffer.from(provided, 'ascii'),
      Buffer.from(expected, 'ascii'),
    )
  );
}

export function sessionCookie(origin: string): {
  name: string;
  options: CookieOptions;
} {
  const secure = origin.startsWith('https://');
  return {
    name: secure ? '__Host-salon_session' : 'salon_session',
    options: { secure, httpOnly: true, sameSite: 'lax', path: '/' },
  };
}

export function readSessionToken(
  cookieHeader: string | undefined,
  name: string,
): string | null {
  const prefix = `${name}=`;
  const matches = cookieHeader
    ?.split(';')
    .map((cookie) => cookie.trim())
    .filter((cookie) => cookie.startsWith(prefix));
  if (matches?.length !== 1) return null;
  const value = matches[0].slice(prefix.length);
  return tokenPattern.test(value) ? value : null;
}
