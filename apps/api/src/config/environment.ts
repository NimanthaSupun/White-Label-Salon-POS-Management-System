export interface ApiEnvironment {
  DATABASE_URL: string;
  API_PORT: number;
  APP_ORIGIN: string;
  REDIS_URL?: string;
}

function isServiceUrl(
  value: unknown,
  protocols: readonly string[],
  requiresDatabase = false,
): value is string {
  if (typeof value !== 'string' || /\s|%(?![a-f0-9]{2})/i.test(value)) {
    return false;
  }

  const url = URL.parse(value);
  return (
    url !== null &&
    protocols.includes(url.protocol) &&
    url.hostname !== '' &&
    (!requiresDatabase || url.pathname.length > 1)
  );
}

export function validateEnvironment(
  env: Record<string, unknown>,
): ApiEnvironment {
  const databaseUrl = env.DATABASE_URL;
  if (!isServiceUrl(databaseUrl, ['postgresql:', 'postgres:'], true)) {
    throw new Error(
      'DATABASE_URL must be a PostgreSQL URL with a database name',
    );
  }

  const rawPort = env.API_PORT ?? '4000';
  const port =
    typeof rawPort === 'string' && /^\d+$/.test(rawPort)
      ? Number(rawPort)
      : NaN;
  if (!(port >= 1 && port <= 65535)) {
    throw new Error('API_PORT must be an integer from 1 to 65535');
  }

  const redisUrl = env.REDIS_URL === '' ? undefined : env.REDIS_URL;
  if (
    redisUrl !== undefined &&
    !isServiceUrl(redisUrl, ['redis:', 'rediss:'])
  ) {
    throw new Error('REDIS_URL must be a Redis URL when set');
  }

  const rawOrigin =
    env.APP_ORIGIN ??
    (env.NODE_ENV === 'production' ? '' : 'http://localhost:3000');
  const origin = typeof rawOrigin === 'string' ? URL.parse(rawOrigin) : null;
  const allowLocalHttp =
    env.NODE_ENV !== 'production' &&
    origin?.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname);
  if (
    !origin ||
    (rawOrigin !== origin.origin && rawOrigin !== origin.origin + '/') ||
    (origin.protocol !== 'https:' && !allowLocalHttp)
  ) {
    throw new Error(
      'APP_ORIGIN must be an HTTPS origin or a local HTTP development origin',
    );
  }

  return {
    DATABASE_URL: databaseUrl,
    API_PORT: port,
    APP_ORIGIN: origin.origin,
    REDIS_URL: redisUrl,
  };
}
