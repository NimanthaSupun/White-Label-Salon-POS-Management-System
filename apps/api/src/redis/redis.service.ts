import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import type { ApiEnvironment } from '../config/environment';

@Injectable()
export class RedisService implements OnModuleDestroy {
  private client?: Redis;
  private connecting?: Promise<void>;

  constructor(config: ConfigService<ApiEnvironment, true>) {
    const url = config.get('REDIS_URL', { infer: true });
    if (url) {
      this.client = new Redis(url, {
        lazyConnect: true,
        keyPrefix:
          'salon:cache:' + config.get('APP_ORIGIN', { infer: true }) + ':',
        connectTimeout: 1000,
        commandTimeout: 1000,
        enableReadyCheck: false,
        enableOfflineQueue: false,
        autoResendUnfulfilledCommands: false,
        retryStrategy: () => null,
      });
      // Commands and health checks report failures without exposing the Redis URL.
      this.client.on('error', () => undefined);
    }
  }

  get enabled(): boolean {
    return this.client !== undefined;
  }

  async ping(): Promise<boolean> {
    return this.execute(
      false,
      async (client) => (await client.ping()) === 'PONG',
    );
  }

  async get(key: string): Promise<string | null> {
    return this.execute(null, (client) => client.get(key));
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<boolean> {
    if (!Number.isSafeInteger(ttlSeconds) || ttlSeconds < 1) {
      throw new RangeError(
        'Redis TTL must be a positive whole number of seconds',
      );
    }

    return this.execute(
      false,
      async (client) =>
        (await client.set(key, value, 'EX', ttlSeconds)) === 'OK',
    );
  }

  async delete(key: string): Promise<boolean> {
    return this.execute(false, async (client) => (await client.del(key)) > 0);
  }

  onModuleDestroy() {
    this.client?.disconnect();
    this.client = undefined;
  }

  private async execute<T>(
    disabledResult: T,
    operation: (client: Redis) => Promise<T>,
  ): Promise<T> {
    const client = this.client;
    if (!client) return disabledResult;

    try {
      if (client.status !== 'ready') {
        // Share a pending connection across requests and retry on later calls.
        this.connecting ??= client.connect().finally(() => {
          this.connecting = undefined;
        });
        await this.connecting;
      }
      return await operation(client);
    } catch {
      throw new Error('Redis is unavailable');
    }
  }
}
