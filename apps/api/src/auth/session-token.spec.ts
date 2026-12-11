import {
  csrfTokenFor,
  matchesCsrfToken,
  newSessionToken,
  readSessionToken,
  sessionCookie,
  sessionHash,
} from './session-token';

describe('session token', () => {
  it('uses a host-scoped secure cookie for HTTPS', () => {
    expect(sessionCookie('https://salon.example.test')).toEqual({
      name: '__Host-salon_session',
      options: { path: '/', httpOnly: true, secure: true, sameSite: 'lax' },
    });
  });

  it('rejects duplicate and malformed cookies', () => {
    const token = newSessionToken();
    expect(readSessionToken(`salon_session=${token}`, 'salon_session')).toBe(
      token,
    );
    expect(
      readSessionToken(
        `salon_session=${token}; salon_session=${token}`,
        'salon_session',
      ),
    ).toBeNull();
    expect(
      readSessionToken('salon_session=malformed', 'salon_session'),
    ).toBeNull();
    expect(sessionHash(token)).toHaveLength(32);
  });

  it('binds the CSRF token to a specific session', () => {
    const csrf = csrfTokenFor(newSessionToken());
    expect(matchesCsrfToken(csrf, csrf)).toBe(true);
    expect(matchesCsrfToken(undefined, csrf)).toBe(false);
    expect(matchesCsrfToken(csrfTokenFor(newSessionToken()), csrf)).toBe(false);
  });
});
