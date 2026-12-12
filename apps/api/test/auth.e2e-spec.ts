import {
  Controller,
  Get,
  INestApplication,
  UnauthorizedException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { RequireCapability } from '../src/auth/access';
import { AuthService } from '../src/auth/auth.service';
import { csrfTokenFor } from '../src/auth/session-token';
import { SalonRole } from '../src/generated/prisma/client';
import { SalonSettingsService } from '../src/modules/salon-settings/salon-settings.service';

@Controller('test-access')
class TestAccessController {
  @Get('owner-settings')
  @RequireCapability('settings:write')
  ownerSettings() {
    return { ok: true };
  }

  @Get('missing-capability')
  missingCapability() {
    return { ok: true };
  }
}

describe('Authentication (e2e)', () => {
  const origin = 'http://localhost:3000';
  const token = 't'.repeat(43);
  const cookie = `salon_session=${token}`;
  const csrfToken = csrfTokenFor(token);
  const user = {
    id: 'owner-1',
    email: 'owner@example.test',
    role: SalonRole.OWNER,
  };
  const expiresAt = new Date('2026-12-12T00:00:00.000Z');
  const session = { id: 'session-1', user, expiresAt };
  const auth = {
    login: jest.fn(),
    findActiveSession: jest.fn(),
    logout: jest.fn(),
  };
  const settingsUrl = '/api/v1/admin/settings';
  const staffUrl = '/api/v1/staff';
  const branding = {
    businessName: 'Sample Studio',
    primaryColor: '#285345',
    secondaryColor: '#E8C893',
    revision: null,
  };
  const settings = {
    getEditableBranding: jest.fn(),
    updateBranding: jest.fn(),
  };
  let app: INestApplication<App>;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [TestAccessController],
    })
      .overrideProvider(AuthService)
      .useValue(auth)
      .overrideProvider(SalonSettingsService)
      .useValue(settings)
      .compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.init();
  });

  beforeEach(() => {
    auth.login.mockReset();
    auth.findActiveSession.mockReset().mockResolvedValue(session);
    auth.logout.mockReset().mockResolvedValue(undefined);
    settings.getEditableBranding.mockReset().mockResolvedValue(branding);
    settings.updateBranding.mockReset().mockResolvedValue(branding);
  });

  afterAll(async () => {
    await app.close();
  });

  it('sets an HttpOnly session cookie and returns a separate CSRF token', async () => {
    auth.login.mockResolvedValue({ user, token, expiresAt });

    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('Origin', origin)
      .send({ email: ' OWNER@example.test ', password: 'synthetic fixture' })
      .expect('Cache-Control', 'no-store')
      .expect('Set-Cookie', /salon_session=.*; HttpOnly; SameSite=Lax/)
      .expect(200, { user, expiresAt: expiresAt.toISOString(), csrfToken });
    expect(auth.login).toHaveBeenCalledWith(
      user.email,
      'synthetic fixture',
      null,
    );
  });

  it('rejects login requests from a different origin before checking credentials', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('Origin', 'https://other.example.test')
      .send({ email: user.email, password: 'synthetic fixture' })
      .expect(403);
    expect(auth.login).not.toHaveBeenCalled();
  });

  it('serves the account only with a valid session cookie', async () => {
    await request(app.getHttpServer()).get('/api/v1/auth/me').expect(401);
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', cookie)
      .expect(200, {
        user,
        csrfToken,
        expiresAt: expiresAt.toISOString(),
        capabilities: [
          'session:read',
          'session:revoke-own',
          'settings:write',
          'staff:manage',
        ],
      });

    auth.findActiveSession.mockResolvedValue(null);
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', cookie)
      .expect(401);
  });

  it('requires the session CSRF token for logout and clears the cookie on success', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Origin', origin)
      .set('Cookie', cookie)
      .expect(403);
    expect(auth.logout).not.toHaveBeenCalled();

    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Origin', origin)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrfToken)
      .expect('Set-Cookie', /salon_session=;/)
      .expect(204);
    expect(auth.logout).toHaveBeenCalledWith(session.id, user.id);
  });

  it('requires an explicit capability and allows the owner capability', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/test-access/owner-settings')
      .set('Cookie', cookie)
      .expect(200);
    await request(app.getHttpServer())
      .get('/api/v1/test-access/missing-capability')
      .set('Cookie', cookie)
      .expect(403);
  });

  it.each([SalonRole.MANAGER, SalonRole.RECEPTIONIST, SalonRole.STYLIST])(
    'denies the owner capability to %s',
    async (role) => {
      auth.findActiveSession.mockResolvedValue({
        ...session,
        user: { ...user, role },
      });
      await request(app.getHttpServer())
        .get('/api/v1/test-access/owner-settings')
        .set('Cookie', cookie)
        .expect(403);
      await request(app.getHttpServer())
        .get(settingsUrl)
        .set('Cookie', cookie)
        .expect(403);
      await request(app.getHttpServer())
        .patch(settingsUrl)
        .set('Origin', origin)
        .set('Cookie', cookie)
        .set('X-CSRF-Token', csrfToken)
        .send(branding)
        .expect(403);
      await request(app.getHttpServer())
        .get(staffUrl)
        .set('Cookie', cookie)
        .expect(403);
      await request(app.getHttpServer())
        .post(staffUrl)
        .set('Origin', origin)
        .set('Cookie', cookie)
        .set('X-CSRF-Token', csrfToken)
        .expect(403);
      expect(settings.updateBranding).not.toHaveBeenCalled();
    },
  );

  it('requires an owner session and validates staff writes before touching the database', async () => {
    await request(app.getHttpServer()).get(staffUrl).expect(401);
    const profile = {
      displayName: 'Test Staff',
      employeeCode: 'TEST-1',
      canTakeBookings: false,
    };
    await request(app.getHttpServer())
      .post(staffUrl)
      .set('Origin', origin)
      .set('Cookie', cookie)
      .send(profile)
      .expect(403);
    for (const fields of [{ hiredOn: '2026-02-30' }, { userId: user.id }]) {
      await request(app.getHttpServer())
        .post(staffUrl)
        .set('Origin', origin)
        .set('Cookie', cookie)
        .set('X-CSRF-Token', csrfToken)
        .send({ ...profile, ...fields })
        .expect(400);
    }
  });

  it('gives editable branding only to a signed-in owner', async () => {
    await request(app.getHttpServer()).get(settingsUrl).expect(401);
    await request(app.getHttpServer())
      .get(settingsUrl)
      .set('Cookie', cookie)
      .expect('Cache-Control', 'no-store')
      .expect(200, branding);
  });

  it('requires CSRF and accepts only normalized branding fields for owner writes', async () => {
    await request(app.getHttpServer())
      .patch(settingsUrl)
      .set('Origin', origin)
      .set('Cookie', cookie)
      .send(branding)
      .expect(403);
    await request(app.getHttpServer())
      .patch(settingsUrl)
      .set('Origin', origin)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrfToken)
      .send({ ...branding, address: 'private field' })
      .expect(400);
    expect(settings.updateBranding).not.toHaveBeenCalled();

    await request(app.getHttpServer())
      .patch(settingsUrl)
      .set('Origin', origin)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrfToken)
      .send({
        ...branding,
        businessName: '  Sample Studio ',
        primaryColor: '#285345',
        secondaryColor: '#e8c893',
      })
      .expect('Cache-Control', 'no-store')
      .expect(200, branding);
    expect(settings.updateBranding).toHaveBeenCalledWith(branding, user.id);
  });

  it('rate limits repeated login attempts against the same normalized account', async () => {
    auth.login.mockRejectedValue(
      new UnauthorizedException('Invalid email or password'),
    );
    for (let attempt = 0; attempt < 11; attempt++) {
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('Origin', origin)
        .send({
          email:
            attempt % 2 === 0
              ? 'Limited@example.test'
              : ' limited@example.test ',
          password: 'synthetic fixture',
        })
        .expect(attempt < 10 ? 401 : 429);
    }
    expect(auth.login).toHaveBeenCalledTimes(10);
  });
});
