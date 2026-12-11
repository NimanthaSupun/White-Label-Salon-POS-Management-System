export interface ApiEnvironment {
  DATABASE_URL: string;
  API_PORT: number;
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

  return { DATABASE_URL: databaseUrl, API_PORT: port, REDIS_URL: redisUrl };
}
