import { validateEnvironment } from './environment';

const databaseUrl = 'postgresql://127.0.0.1:5432/salon_config_test';

describe('validateEnvironment', () => {
  it('defaults the API port and allows Redis to be omitted', () => {
    expect(validateEnvironment({ DATABASE_URL: databaseUrl })).toEqual({
      DATABASE_URL: databaseUrl,
      API_PORT: 4000,
      APP_ORIGIN: 'http://localhost:3000',
      REDIS_URL: undefined,
    });
  });

  it('parses the API port and preserves a configured Redis URL', () => {
    expect(
      validateEnvironment({
        DATABASE_URL: databaseUrl,
        API_PORT: '4100',
        REDIS_URL: 'rediss://redis.example.test:6379/0',
      }),
    ).toEqual({
      DATABASE_URL: databaseUrl,
      API_PORT: 4100,
      APP_ORIGIN: 'http://localhost:3000',
      REDIS_URL: 'rediss://redis.example.test:6379/0',
    });
  });

  it.each([undefined, '', 'https://db.example.test/salon', 'postgresql://db'])(
    'rejects a missing or unsuitable database URL (%s)',
    (value) => {
      expect(() => validateEnvironment({ DATABASE_URL: value })).toThrow(
        'DATABASE_URL must be a PostgreSQL URL with a database name',
      );
    },
  );

  it.each(['', '0', '65536', '4.5', '4000abc', '4e3'])(
    'rejects invalid API port %s',
    (port) => {
      expect(() =>
        validateEnvironment({ DATABASE_URL: databaseUrl, API_PORT: port }),
      ).toThrow('API_PORT must be an integer from 1 to 65535');
    },
  );

  it('treats an empty Redis URL as disabled', () => {
    expect(
      validateEnvironment({ DATABASE_URL: databaseUrl, REDIS_URL: '' })
        .REDIS_URL,
    ).toBeUndefined();
  });

  it('rejects invalid Redis configuration without logging the value', () => {
    expect(() =>
      validateEnvironment({
        DATABASE_URL: databaseUrl,
        REDIS_URL: 'https://user:secret-fixture@redis.example.test',
      }),
    ).toThrow(/^REDIS_URL must be a Redis URL when set$/);
  });

  it('accepts an HTTPS production origin', () => {
    const config = validateEnvironment({
      DATABASE_URL: databaseUrl,
      NODE_ENV: 'production',
      APP_ORIGIN: 'https://salon.example.test/',
    });
    expect(config.APP_ORIGIN).toBe('https://salon.example.test');
  });

  it.each([
    undefined,
    'http://localhost:3000',
    'https://salon.example.test/somewhere',
  ])('rejects an invalid production origin (%s)', (origin) => {
    expect(() =>
      validateEnvironment({
        DATABASE_URL: databaseUrl,
        NODE_ENV: 'production',
        APP_ORIGIN: origin,
      }),
    ).toThrow('APP_ORIGIN must be an HTTPS origin');
  });
});
