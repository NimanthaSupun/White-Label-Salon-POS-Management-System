import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/database/prisma.service';

describe('Public branding (e2e)', () => {
  let app: INestApplication<App>;
  const findUnique = jest.fn();
  const settingsUrl = '/api/v1/salon/settings';

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue({ client: { salonSettings: { findUnique } } })
      .compile();

    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns public branding and prevents HTTP caching', async () => {
    const branding = {
      businessName: 'Royal Beauty Salon',
      logoUrl: null,
      faviconUrl: null,
      primaryColor: '#2563EB',
      secondaryColor: '#64748B',
    };
    findUnique.mockResolvedValueOnce(branding);

    await request(app.getHttpServer())
      .get(settingsUrl)
      .expect('Cache-Control', 'no-store')
      .expect(200, branding);
  });

  it('returns 404 when settings are missing', async () => {
    findUnique.mockResolvedValueOnce(null);
    await request(app.getHttpServer()).get(settingsUrl).expect(404, {
      message: 'Salon branding has not been configured',
      error: 'Not Found',
      statusCode: 404,
    });
  });

  it('returns a safe 503 when the database fails', async () => {
    findUnique.mockRejectedValueOnce(new Error('private database details'));
    await request(app.getHttpServer()).get(settingsUrl).expect(503, {
      message: 'Salon branding is unavailable',
      error: 'Service Unavailable',
      statusCode: 503,
    });
  });
});
