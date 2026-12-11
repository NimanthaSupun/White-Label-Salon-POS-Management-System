import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { RedisService } from '../src/redis/redis.service';

describe('Health endpoint (e2e)', () => {
  let app: INestApplication<App>;
  let redis: RedisService;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    redis = module.get(RedisService);
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.init();
  });

  it('GET /api/v1/health', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/health')
      .expect(200)
      .expect(({ body }: { body: unknown }) => {
        expect(body).toMatchObject({ status: 'ok' });
      });
  });

  it('reports Redis disabled when no URL is configured', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/health/redis')
      .expect('Cache-Control', 'no-store')
      .expect(200)
      .expect(({ body }: { body: unknown }) => {
        expect(body).toMatchObject({ status: 'ok', redis: 'disabled' });
      });
  });

  it('reports Redis connected when Redis responds', async () => {
    jest.spyOn(redis, 'enabled', 'get').mockReturnValue(true);
    jest.spyOn(redis, 'ping').mockResolvedValue(true);

    await request(app.getHttpServer())
      .get('/api/v1/health/redis')
      .expect(200)
      .expect(({ body }: { body: unknown }) => {
        expect(body).toMatchObject({ status: 'ok', redis: 'connected' });
      });
  });

  it('sanitizes Redis outages without making the API unhealthy', async () => {
    jest.spyOn(redis, 'enabled', 'get').mockReturnValue(true);
    jest.spyOn(redis, 'ping').mockRejectedValue(new Error('internal details'));

    await request(app.getHttpServer()).get('/api/v1/health/redis').expect(503, {
      message: 'Redis is unavailable',
      error: 'Service Unavailable',
      statusCode: 503,
    });
    await request(app.getHttpServer()).get('/api/v1/health').expect(200);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await app.close();
  });
});
