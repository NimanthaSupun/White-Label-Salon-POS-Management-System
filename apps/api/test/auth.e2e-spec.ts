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
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { CustomersService } from '../src/modules/customers/customers.service';
import { BusinessHoursService } from '../src/modules/salon-settings/business-hours.service';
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
  const hoursUrl = '/api/v1/admin/business-hours';
  const openingHours = {
    getWeeklyHours: jest.fn(),
    saveWeeklyHours: jest.fn(),
  };
  const closedDays = Array.from({ length: 7 }, (_, index) => ({
    weekday: index + 1,
    opensAt: null,
    closesAt: null,
  }));
  const emptyHours = {
    days: closedDays,
    revision: null,
    timezone: 'Asia/Colombo',
  };
  const staffUrl = '/api/v1/staff';
  const accountUrl = `${staffUrl}/10000000-0000-4000-8000-000000000001/account`;
  const passwordResetUrl = `${accountUrl}/reset-password`;
  const customersUrl = '/api/v1/customers';
  const customerId = '10000000-0000-4000-8000-000000000002';
  const customer = {
    id: customerId,
    displayName: 'Synthetic Customer',
    phone: '077 000 0001',
    email: 'customer@example.test',
    archivedAt: null,
    revision: '2026-12-12T10:00:00.000Z',
  };
  const customers = { list: jest.fn(), create: jest.fn(), change: jest.fn() };
  const catalog = {
    listServices: jest.fn(),
    saveCategory: jest.fn(),
    saveService: jest.fn(),
  };
  const catalogUrl = '/api/v1/catalog';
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
      .overrideProvider(BusinessHoursService)
      .useValue(openingHours)
      .overrideProvider(CustomersService)
      .useValue(customers)
      .overrideProvider(CatalogService)
      .useValue(catalog)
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
    openingHours.getWeeklyHours.mockReset().mockResolvedValue(emptyHours);
    openingHours.saveWeeklyHours.mockReset().mockResolvedValue(emptyHours);
    customers.list
      .mockReset()
      .mockResolvedValue({ items: [], page: 1, hasNext: false });
    customers.create.mockReset().mockResolvedValue(customer);
    customers.change.mockReset().mockResolvedValue(customer);
    catalog.listServices.mockReset().mockResolvedValue({
      items: [],
      page: 1,
      hasNext: false,
      currency: 'LKR',
    });
    catalog.saveCategory.mockReset();
    catalog.saveService.mockReset();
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
          'customers:manage',
          'customers:archive',
          'catalog:read',
          'catalog:manage',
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
      await request(app.getHttpServer())
        .post(accountUrl)
        .set('Origin', origin)
        .set('Cookie', cookie)
        .set('X-CSRF-Token', csrfToken)
        .send({ email: 'new-staff@example.test' })
        .expect(403);
      await request(app.getHttpServer())
        .patch(accountUrl)
        .set('Origin', origin)
        .set('Cookie', cookie)
        .set('X-CSRF-Token', csrfToken)
        .send({ enabled: false, revision: '2026-12-12T10:00:00.000Z' })
        .expect(403);
      await request(app.getHttpServer())
        .post(passwordResetUrl)
        .set('Origin', origin)
        .set('Cookie', cookie)
        .set('X-CSRF-Token', csrfToken)
        .send({
          password: 'synthetic password reset',
          revision: '2026-12-12T10:00:00.000Z',
        })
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

  it('guards staff account provisioning and rejects elevated roles and invalid credentials', async () => {
    const account = {
      email: 'new-staff@example.test',
      role: 'STYLIST',
      password: 'synthetic test password',
      revision: '2026-12-12T10:00:00.000Z',
    };
    const postAccount = () =>
      request(app.getHttpServer()).post(accountUrl).set('Origin', origin);
    await postAccount().send(account).expect(401);
    await postAccount().set('Cookie', cookie).send(account).expect(403);
    for (const fields of [
      { role: 'OWNER' },
      { role: ['STYLIST'] },
      { password: 'short' },
      { password: 'a'.repeat(1025) },
      { email: 'invalid-email' },
      { revision: null },
      { userId: user.id },
    ]) {
      await postAccount()
        .set('Cookie', cookie)
        .set('X-CSRF-Token', csrfToken)
        .send({ ...account, ...fields })
        .expect(400);
    }
  });

  it('requires an owner session and CSRF token to change sign-in access', async () => {
    const access = { enabled: false, revision: '2026-12-12T10:00:00.000Z' };
    const patchAccount = () =>
      request(app.getHttpServer()).patch(accountUrl).set('Origin', origin);
    await patchAccount().send(access).expect(401);
    await patchAccount().set('Cookie', cookie).send(access).expect(403);
    for (const fields of [
      { enabled: 'false' },
      { revision: null },
      { role: 'STYLIST' },
    ]) {
      await patchAccount()
        .set('Cookie', cookie)
        .set('X-CSRF-Token', csrfToken)
        .send({ ...access, ...fields })
        .expect(400);
    }
  });

  it('guards staff password resets and accepts only a valid password and account revision', async () => {
    const reset = {
      password: 'synthetic password reset',
      revision: '2026-12-12T10:00:00.000Z',
    };
    const postReset = () =>
      request(app.getHttpServer()).post(passwordResetUrl).set('Origin', origin);
    await postReset().send(reset).expect(401);
    await postReset().set('Cookie', cookie).send(reset).expect(403);
    for (const fields of [
      { password: 'short' },
      { password: '😀'.repeat(257) },
      { revision: null },
      { enabled: true },
      { userId: user.id },
    ]) {
      await postReset()
        .set('Cookie', cookie)
        .set('X-CSRF-Token', csrfToken)
        .send({ ...reset, ...fields })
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

  it.each([SalonRole.MANAGER, SalonRole.RECEPTIONIST])(
    'allows %s to work with customer profiles and reserves archiving for the owner',
    async (role) => {
      auth.findActiveSession.mockResolvedValue({
        ...session,
        user: { ...user, role },
      });
      await request(app.getHttpServer())
        .get(customersUrl)
        .set('Cookie', cookie)
        .expect('Cache-Control', 'no-store')
        .expect(200);
      const fields = {
        displayName: ' Synthetic Customer ',
        phone: '077 000 0001',
        email: ' CUSTOMER@example.test ',
      };
      await request(app.getHttpServer())
        .post(customersUrl)
        .set('Origin', origin)
        .set('Cookie', cookie)
        .set('X-CSRF-Token', csrfToken)
        .send(fields)
        .expect(201);
      expect(customers.create).toHaveBeenCalledWith(
        {
          displayName: customer.displayName,
          phone: customer.phone,
          normalizedPhone: '+94770000001',
          email: customer.email,
        },
        user.id,
      );
      await request(app.getHttpServer())
        .patch(`${customersUrl}/${customerId}`)
        .set('Origin', origin)
        .set('Cookie', cookie)
        .set('X-CSRF-Token', csrfToken)
        .send({ ...fields, revision: customer.revision })
        .expect(200);
      await request(app.getHttpServer())
        .post(`${customersUrl}/${customerId}/archive`)
        .set('Origin', origin)
        .set('Cookie', cookie)
        .set('X-CSRF-Token', csrfToken)
        .send({ revision: customer.revision })
        .expect(403);
      expect(customers.change).toHaveBeenCalledTimes(1);
    },
  );

  it('denies public and stylist access and validates customer writes', async () => {
    await request(app.getHttpServer()).get(customersUrl).expect(401);
    auth.findActiveSession.mockResolvedValue({
      ...session,
      user: { ...user, role: SalonRole.STYLIST },
    });
    await request(app.getHttpServer())
      .get(customersUrl)
      .set('Cookie', cookie)
      .expect(403);
    await request(app.getHttpServer())
      .post(customersUrl)
      .set('Origin', origin)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrfToken)
      .send({ displayName: customer.displayName })
      .expect(403);
    expect(customers.list).not.toHaveBeenCalled();
    auth.findActiveSession.mockResolvedValue(session);
    await request(app.getHttpServer())
      .post(customersUrl)
      .set('Origin', origin)
      .set('Cookie', cookie)
      .send({ displayName: customer.displayName })
      .expect(403);
    for (const fields of [
      { phone: 'invalid-number' },
      { email: 'invalid' },
      { normalizedPhone: '+94770000001' },
    ]) {
      await request(app.getHttpServer())
        .post(customersUrl)
        .set('Origin', origin)
        .set('Cookie', cookie)
        .set('X-CSRF-Token', csrfToken)
        .send({ displayName: customer.displayName, ...fields })
        .expect(400);
    }
    expect(customers.create).not.toHaveBeenCalled();
  });

  it.each([SalonRole.MANAGER, SalonRole.RECEPTIONIST])(
    'allows %s to browse the catalog and reserves edits for the owner',
    async (role) => {
      auth.findActiveSession.mockResolvedValue({
        ...session,
        user: { ...user, role },
      });
      await request(app.getHttpServer())
        .get(`${catalogUrl}/services`)
        .set('Cookie', cookie)
        .expect('Cache-Control', 'no-store')
        .expect(200);
      await request(app.getHttpServer())
        .post(`${catalogUrl}/categories`)
        .set('Origin', origin)
        .set('Cookie', cookie)
        .set('X-CSRF-Token', csrfToken)
        .send({ name: 'Synthetic category' })
        .expect(403);
      await request(app.getHttpServer())
        .patch(`${catalogUrl}/services/${customerId}`)
        .set('Origin', origin)
        .set('Cookie', cookie)
        .set('X-CSRF-Token', csrfToken)
        .send({ active: false })
        .expect(403);
      expect(catalog.saveCategory).not.toHaveBeenCalled();
      expect(catalog.saveService).not.toHaveBeenCalled();
    },
  );

  it('requires an owner session and exact decimal-string prices for catalog writes', async () => {
    await request(app.getHttpServer())
      .get(`${catalogUrl}/services`)
      .expect(401);
    auth.findActiveSession.mockResolvedValue({
      ...session,
      user: { ...user, role: SalonRole.STYLIST },
    });
    await request(app.getHttpServer())
      .get(`${catalogUrl}/services`)
      .set('Cookie', cookie)
      .expect(403);
    auth.findActiveSession.mockResolvedValue(session);
    const fields = {
      categoryId: customerId,
      name: 'Synthetic service',
      code: 'TEST-SERVICE',
      durationMinutes: 30,
      basePrice: '100.25',
      priceMode: 'FIXED',
    };
    await request(app.getHttpServer())
      .post(`${catalogUrl}/services`)
      .set('Origin', origin)
      .set('Cookie', cookie)
      .send(fields)
      .expect(403);
    for (const invalid of [
      { basePrice: 100.25 },
      { basePrice: '100.001' },
      { basePrice: '-1' },
      { durationMinutes: 0 },
      { priceMode: 'UNSUPPORTED' },
      { currency: 'USD' },
    ]) {
      await request(app.getHttpServer())
        .post(`${catalogUrl}/services`)
        .set('Origin', origin)
        .set('Cookie', cookie)
        .set('X-CSRF-Token', csrfToken)
        .send({ ...fields, ...invalid })
        .expect(400);
    }
    expect(catalog.saveService).not.toHaveBeenCalled();
    await request(app.getHttpServer())
      .post(`${catalogUrl}/services`)
      .set('Origin', origin)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrfToken)
      .send(fields)
      .expect(201);
    expect(catalog.saveService).toHaveBeenCalledWith(
      { ...fields, active: true },
      user.id,
    );
  });

  it('requires owner access and validates service assignment changes before persistence', async () => {
    const directory = `${staffUrl}/${customerId}/services`;
    const change = () =>
      request(app.getHttpServer())
        .patch(`${directory}/${customerId}`)
        .set('Origin', origin)
        .set('Cookie', cookie);
    await request(app.getHttpServer()).get(directory).expect(401);
    for (const role of [
      SalonRole.MANAGER,
      SalonRole.RECEPTIONIST,
      SalonRole.STYLIST,
    ]) {
      auth.findActiveSession.mockResolvedValue({
        ...session,
        user: { ...user, role },
      });
      await request(app.getHttpServer())
        .get(directory)
        .set('Cookie', cookie)
        .expect(403);
      await change()
        .set('X-CSRF-Token', csrfToken)
        .send({ active: true, revision: null })
        .expect(403);
    }
    auth.findActiveSession.mockResolvedValue(session);
    await change().send({ active: true, revision: null }).expect(403);
    for (const body of [
      { active: 'true', revision: null },
      { active: true },
      { active: true, revision: null, staffId: customerId },
    ]) {
      await change().set('X-CSRF-Token', csrfToken).send(body).expect(400);
    }
  });

  it('checks permissions, CSRF and working-hours input before touching the database', async () => {
    const path = `${staffUrl}/${customerId}/schedule`;
    const fields = {
      weekday: 1,
      startsAt: '09:00',
      endsAt: '12:00',
      effectiveFrom: '2026-12-07',
      effectiveTo: '2026-12-14',
    };
    const create = () =>
      request(app.getHttpServer())
        .post(path)
        .set('Origin', origin)
        .set('Cookie', cookie);
    await request(app.getHttpServer()).get(path).expect(401);
    auth.findActiveSession.mockResolvedValue({
      ...session,
      user: { ...user, role: SalonRole.STYLIST },
    });
    await request(app.getHttpServer())
      .get(path)
      .set('Cookie', cookie)
      .expect(403);
    await create().set('X-CSRF-Token', csrfToken).send(fields).expect(403);
    auth.findActiveSession.mockResolvedValue(session);
    await create().send(fields).expect(403);
    for (const invalid of [
      { weekday: 0 },
      { startsAt: '24:00' },
      { endsAt: '01:00' },
      { effectiveFrom: '2026-02-30' },
      { effectiveFrom: '0000-12-07' },
      { effectiveFrom: '2026-12-08', effectiveTo: '2026-12-13' },
      { timezone: 'unexpected' },
    ]) {
      await create()
        .set('X-CSRF-Token', csrfToken)
        .send({ ...fields, ...invalid })
        .expect(400);
    }
  });

  it('limits salon opening-hours access to the owner and requires CSRF for saves', async () => {
    const save = () =>
      request(app.getHttpServer())
        .patch(hoursUrl)
        .set('Origin', origin)
        .set('Cookie', cookie);
    const body = { days: closedDays, revision: null };
    await request(app.getHttpServer()).get(hoursUrl).expect(401);
    for (const role of [
      SalonRole.MANAGER,
      SalonRole.RECEPTIONIST,
      SalonRole.STYLIST,
    ]) {
      auth.findActiveSession.mockResolvedValue({
        ...session,
        user: { ...user, role },
      });
      await request(app.getHttpServer())
        .get(hoursUrl)
        .set('Cookie', cookie)
        .expect(403);
      await save().set('X-CSRF-Token', csrfToken).send(body).expect(403);
    }
    auth.findActiveSession.mockResolvedValue(session);
    await save().send(body).expect(403);
    expect(openingHours.saveWeeklyHours).not.toHaveBeenCalled();
    await request(app.getHttpServer())
      .get(hoursUrl)
      .set('Cookie', cookie)
      .expect('Cache-Control', 'no-store')
      .expect(200, emptyHours);
  });

  it('validates a full weekly schedule and normalizes midnight consistently', async () => {
    const save = (days: unknown[]) =>
      request(app.getHttpServer())
        .patch(hoursUrl)
        .set('Origin', origin)
        .set('Cookie', cookie)
        .set('X-CSRF-Token', csrfToken)
        .send({ days, revision: null });
    await save(closedDays.slice(0, 6)).expect(400);
    await save([...closedDays.slice(0, 6), closedDays[0]]).expect(400);
    for (const closing of [null, '02:00', '24:01']) {
      await save([
        { weekday: 1, opensAt: '10:00', closesAt: closing },
        ...closedDays.slice(1),
      ])
        .expect(400)
        .expect(({ body }: { body: unknown }) => {
          expect(body).toMatchObject({
            code: 'business_hours_invalid_day',
            weekday: 1,
          });
        });
    }
    expect(openingHours.saveWeeklyHours).not.toHaveBeenCalled();
    await save([
      { weekday: 1, opensAt: '10:30', closesAt: '00:00' },
      ...closedDays.slice(1),
    ])
      .expect('Cache-Control', 'no-store')
      .expect(200);
    expect(openingHours.saveWeeklyHours).toHaveBeenCalledWith(
      {
        revision: null,
        days: [
          { weekday: 1, opensMinute: 630, closesMinute: 1440 },
          ...closedDays.slice(1).map(({ weekday }) => ({
            weekday,
            opensMinute: null,
            closesMinute: null,
          })),
        ],
      },
      user.id,
    );
  });
});
