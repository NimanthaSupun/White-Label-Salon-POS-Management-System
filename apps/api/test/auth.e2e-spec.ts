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
import { AppointmentAvailabilityService } from '../src/modules/appointments/appointment-availability.service';
import { AppointmentBookingService } from '../src/modules/appointments/appointment-booking.service';
import { AppointmentCalendarService } from '../src/modules/appointments/appointment-calendar.service';
import { AppointmentRescheduleService } from '../src/modules/appointments/appointment-reschedule.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { SalePostingService } from '../src/modules/checkout/sale-posting.service';
import { CheckoutService } from '../src/modules/checkout/checkout.service';
import { RetailCatalogService } from '../src/modules/catalog/retail-catalog.service';
import { CustomersService } from '../src/modules/customers/customers.service';
import { GoodsReceiptsService } from '../src/modules/inventory/goods-receipts.service';
import { StockService } from '../src/modules/inventory/stock.service';
import { BusinessHoursService } from '../src/modules/salon-settings/business-hours.service';
import { SalonSettingsService } from '../src/modules/salon-settings/salon-settings.service';
import { SuppliersService } from '../src/modules/suppliers/suppliers.service';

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
  const retail = { listProducts: jest.fn(), saveProduct: jest.fn() };
  const suppliers = {
    list: jest.fn(),
    get: jest.fn(),
    create: jest.fn(),
    change: jest.fn(),
  };
  const receiving = { create: jest.fn(), addLine: jest.fn(), post: jest.fn() };
  const stock = { movements: jest.fn(), lowStock: jest.fn() };
  const posting = { post: jest.fn() };
  const checkout = {
    create: jest.fn(),
    fromAppointment: jest.fn(),
    addLine: jest.fn(),
    receipt: jest.fn(),
  };
  const availabilityUrl = '/api/v1/appointments/availability';
  const availability = { options: jest.fn(), find: jest.fn() };
  const appointments = { create: jest.fn() };
  const calendar = { list: jest.fn() };
  const reschedule = { move: jest.fn() };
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
      .overrideProvider(RetailCatalogService)
      .useValue(retail)
      .overrideProvider(SuppliersService)
      .useValue(suppliers)
      .overrideProvider(GoodsReceiptsService)
      .useValue(receiving)
      .overrideProvider(StockService)
      .useValue(stock)
      .overrideProvider(CheckoutService)
      .useValue(checkout)
      .overrideProvider(SalePostingService)
      .useValue(posting)
      .overrideProvider(AppointmentAvailabilityService)
      .useValue(availability)
      .overrideProvider(AppointmentBookingService)
      .useValue(appointments)
      .overrideProvider(AppointmentCalendarService)
      .useValue(calendar)
      .overrideProvider(AppointmentRescheduleService)
      .useValue(reschedule)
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
    retail.listProducts.mockReset().mockResolvedValue({
      items: [],
      page: 1,
      hasNext: false,
      currency: 'LKR',
    });
    retail.saveProduct.mockReset().mockResolvedValue({ id: customerId });
    suppliers.list
      .mockReset()
      .mockResolvedValue({ items: [], page: 1, hasNext: false });
    suppliers.get.mockReset().mockResolvedValue({ id: customerId });
    suppliers.create.mockReset().mockResolvedValue({ id: customerId });
    suppliers.change.mockReset().mockResolvedValue({ id: customerId });
    receiving.create.mockReset().mockResolvedValue({ id: customerId });
    receiving.addLine.mockReset().mockResolvedValue({ id: customerId });
    receiving.post.mockReset().mockResolvedValue({ id: customerId });
    stock.movements.mockReset().mockResolvedValue({ items: [] });
    posting.post
      .mockReset()
      .mockResolvedValue({ id: customerId, receiptNumber: 'POS-000001' });
    checkout.create.mockReset().mockResolvedValue({ id: customerId });
    checkout.fromAppointment.mockReset().mockResolvedValue({ id: customerId });
    checkout.addLine.mockReset().mockResolvedValue({ id: customerId });
    checkout.receipt.mockReset().mockResolvedValue({
      receiptNumber: 'POS-000001',
    });
    stock.lowStock
      .mockReset()
      .mockResolvedValue({ items: [], page: 1, hasNext: false });
    availability.options.mockReset().mockResolvedValue({
      services: [],
      date: '2026-12-13',
      timezone: 'Asia/Colombo',
    });
    availability.find.mockReset();
    appointments.create.mockReset().mockResolvedValue({ id: customerId });
    calendar.list.mockReset().mockResolvedValue({ items: [] });
    reschedule.move.mockReset().mockResolvedValue(undefined);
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
          'customers:care',
          'catalog:read',
          'catalog:manage',
          'suppliers:read',
          'suppliers:manage',
          'inventory:read',
          'inventory:receive',
          'checkout:draft',
          'checkout:post',
          'checkout:discount',
          'checkout:price-history',
          'checkout:reverse',
          'inventory:valuation',
          'commissions:manage',
          'finance:manage',
          'appointments:availability',
          'appointments:create',
          'appointments:read',
          'appointments:update-status',
          'appointments:reschedule',
          'appointments:cancel',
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

  it('protects multipart branding and rejects unsafe files before changing settings', async () => {
    const save = () =>
      request(app.getHttpServer())
        .patch(settingsUrl)
        .set('Origin', origin)
        .set('Cookie', cookie)
        .field('businessName', branding.businessName)
        .field('primaryColor', branding.primaryColor)
        .field('secondaryColor', branding.secondaryColor)
        .field('revision', '');
    await save().field('removeLogo', 'yes').expect(403);
    await save()
      .set('X-CSRF-Token', csrfToken)
      .attach('logo', Buffer.from('<svg/>'), 'fake.png')
      .expect(400);
    await save()
      .set('X-CSRF-Token', csrfToken)
      .attach('favicon', Buffer.alloc(410000), 'large.png')
      .expect(413);
    expect(settings.updateBranding).not.toHaveBeenCalled();
    await save()
      .set('X-CSRF-Token', csrfToken)
      .field('removeLogo', 'yes')
      .expect(200);
    expect(settings.updateBranding).toHaveBeenCalledWith(
      { ...branding, revision: null, logoUrl: null, logoPng: null },
      user.id,
    );
  });

  it('validates optional receipt fields and preserves omitted fields', async () => {
    const save = (fields: Record<string, unknown>) =>
      request(app.getHttpServer())
        .patch(settingsUrl)
        .set('Origin', origin)
        .set('Cookie', cookie)
        .set('X-CSRF-Token', csrfToken)
        .send({ ...branding, ...fields });
    for (const fields of [
      { phone: 'abc' },
      { address: 'x'.repeat(501) },
      { brNumber: 'x'.repeat(101) },
      { address: 42 },
      { brNumber: 'bad\nline' },
      { phone: '123\u0000' },
      { logoUrl: 'https://example.test' },
    ])
      await save(fields).expect(400);
    expect(settings.updateBranding).not.toHaveBeenCalled();
    await save({
      address: ' Street\r\nColombo ',
      phone: ' 011 234 5678 ',
      brNumber: ' REG-01 ',
    }).expect(200);
    expect(settings.updateBranding).toHaveBeenLastCalledWith(
      {
        ...branding,
        address: 'Street\nColombo',
        phone: '011 234 5678',
        brNumber: 'REG-01',
      },
      user.id,
    );
    await save({ address: ' ', brNumber: null }).expect(200);
    expect(settings.updateBranding).toHaveBeenLastCalledWith(
      { ...branding, address: null, brNumber: null },
      user.id,
    );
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
      .send({ ...branding, currency: 'USD' })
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

  it('reserves appointment availability for the front desk and rejects invalid lookups', async () => {
    await request(app.getHttpServer())
      .get(`${availabilityUrl}/options`)
      .expect(401);
    auth.findActiveSession.mockResolvedValue({
      ...session,
      user: { ...user, role: SalonRole.STYLIST },
    });
    await request(app.getHttpServer())
      .get(availabilityUrl)
      .set('Cookie', cookie)
      .expect(403);
    for (const role of [
      SalonRole.OWNER,
      SalonRole.MANAGER,
      SalonRole.RECEPTIONIST,
    ]) {
      auth.findActiveSession.mockResolvedValue({
        ...session,
        user: { ...user, role },
      });
      await request(app.getHttpServer())
        .get(`${availabilityUrl}/options`)
        .set('Cookie', cookie)
        .expect('Cache-Control', 'no-store')
        .expect(200);
    }
    for (const query of [
      { date: '2026-02-30', serviceId: customerId },
      { date: '9999-12-31', serviceId: 'unknown' },
      { date: '2020-01-01', serviceId: customerId },
    ]) {
      await request(app.getHttpServer())
        .get(availabilityUrl)
        .set('Cookie', cookie)
        .query(query)
        .expect(400);
    }
    expect(availability.find).not.toHaveBeenCalled();
  });

  it('requires front-desk permissions and CSRF to create appointments', async () => {
    const path = '/api/v1/appointments';
    const fields = {
      date: '2026-12-13',
      startTime: '10:00',
      staffId: customerId,
      serviceId: customerId,
      customerId,
      source: 'PHONE',
      expectedDurationMinutes: 30,
      requestId: '10000000-0000-4000-8000-000000000003',
    };
    const create = () =>
      request(app.getHttpServer()).post(path).set('Origin', origin);
    await create().send(fields).expect(401);
    auth.findActiveSession.mockResolvedValue({
      ...session,
      user: { ...user, role: SalonRole.STYLIST },
    });
    await create()
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrfToken)
      .send(fields)
      .expect(403);
    auth.findActiveSession.mockResolvedValue({
      ...session,
      user: { ...user, role: SalonRole.RECEPTIONIST },
    });
    await create().set('Cookie', cookie).send(fields).expect(403);
    for (const invalid of [
      { customerId: null },
      { startTime: '24:00' },
      { status: 'COMPLETED' },
      { quotedPrice: '10.00' },
    ]) {
      await create()
        .set('Cookie', cookie)
        .set('X-CSRF-Token', csrfToken)
        .send({ ...fields, ...invalid })
        .expect(400);
    }
    expect(appointments.create).not.toHaveBeenCalled();
    await create()
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrfToken)
      .send(fields)
      .expect('Cache-Control', 'no-store')
      .expect(201, { id: customerId });
    expect(appointments.create).toHaveBeenCalledWith(
      {
        date: new Date('2026-12-13T00:00:00.000Z'),
        startMinute: 600,
        staffId: customerId,
        serviceId: customerId,
        customerId,
        source: 'PHONE',
        expectedDurationMinutes: 30,
        requestId: fields.requestId,
        notes: null,
      },
      user.id,
    );
  });

  it('uses the authenticated stylist identity for the private calendar', async () => {
    const own = '/api/v1/me/appointments';
    const date = '2026-12-13';
    await request(app.getHttpServer()).get(own).expect(401);
    await request(app.getHttpServer())
      .get(own)
      .set('Cookie', cookie)
      .expect(403);
    auth.findActiveSession.mockResolvedValue({
      ...session,
      user: { ...user, id: 'stylist-1', role: SalonRole.STYLIST },
    });
    await request(app.getHttpServer())
      .get('/api/v1/appointments')
      .set('Cookie', cookie)
      .expect(403);
    await request(app.getHttpServer())
      .get(own)
      .set('Cookie', cookie)
      .query({ date, staffId: customerId })
      .expect(400);
    expect(calendar.list).not.toHaveBeenCalled();
    await request(app.getHttpServer())
      .get(own)
      .set('Cookie', cookie)
      .query({ date })
      .expect('Cache-Control', 'no-store')
      .expect(200);
    expect(calendar.list).toHaveBeenCalledWith(
      { day: new Date(date + 'T00:00:00.000Z'), page: 1, staffId: undefined },
      'stylist-1',
    );
  });

  it('checks CSRF and status workflow before changing an appointment', async () => {
    const post = () =>
      request(app.getHttpServer())
        .post('/api/v1/appointments/' + customerId + '/status')
        .set('Cookie', cookie)
        .set('Origin', origin);
    const cancel = {
      expectedStatus: 'BOOKED',
      status: 'CANCELLED',
      reason: 'Customer requested cancellation',
    };
    await post().send(cancel).expect(403);
    await post()
      .set('X-CSRF-Token', csrfToken)
      .send({ ...cancel, reason: ' ' })
      .expect(400);
    await post()
      .set('X-CSRF-Token', csrfToken)
      .send({ status: 'COMPLETED', expectedStatus: 'BOOKED' })
      .expect(409);
    auth.findActiveSession.mockResolvedValue({
      ...session,
      user: { ...user, role: SalonRole.MANAGER },
    });
    await post().set('X-CSRF-Token', csrfToken).send(cancel).expect(403);
  });

  it('protects rescheduling availability and validates move commands', async () => {
    const path = '/api/v1/appointments/' + customerId + '/reschedule';
    const date = '2099-12-13';
    const body = { date, startTime: '10:30', staffId: customerId, version: 0 };
    const get = () => request(app.getHttpServer()).get(path);
    const post = () =>
      request(app.getHttpServer()).post(path).set('Origin', origin);
    await get().expect(401);
    auth.findActiveSession.mockResolvedValue({
      ...session,
      user: { ...user, role: SalonRole.STYLIST },
    });
    await get().set('Cookie', cookie).expect(403);
    await post()
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrfToken)
      .send(body)
      .expect(403);

    const manager = { ...user, role: SalonRole.MANAGER };
    auth.findActiveSession.mockResolvedValue({ ...session, user: manager });
    await get()
      .set('Cookie', cookie)
      .query({ date, serviceId: customerId })
      .expect(400);
    expect(availability.find).not.toHaveBeenCalled();
    availability.find.mockResolvedValue({ staff: [] });
    await get()
      .set('Cookie', cookie)
      .query({ date })
      .expect('Cache-Control', 'no-store')
      .expect(200);
    expect(availability.find).toHaveBeenCalledWith(
      { date: new Date(date + 'T00:00:00Z'), earliestMinute: 0 },
      { appointmentId: customerId },
    );
    await post().set('Cookie', cookie).send(body).expect(403);
    for (const invalid of [
      { version: '0' },
      { startTime: '24:00' },
      { durationMinutes: 5 },
    ]) {
      await post()
        .set('Cookie', cookie)
        .set('X-CSRF-Token', csrfToken)
        .send({ ...body, ...invalid })
        .expect(400);
    }
    expect(reschedule.move).not.toHaveBeenCalled();
    await post()
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrfToken)
      .send(body)
      .expect(204);
    expect(reschedule.move).toHaveBeenCalledWith(
      customerId,
      {
        date: new Date(date + 'T00:00:00Z'),
        startMinute: 630,
        staffId: customerId,
        version: 0,
      },
      manager.id,
    );
  });

  it('restricts retail writes to the owner and validates money, quantities, and barcode text', async () => {
    const path = `${catalogUrl}/products`;
    const body = {
      name: 'Test Hair Oil',
      sku: 'OIL-01',
      barcode: '00012345',
      unit: 'bottle',
      sellingPrice: '1950.05',
      reorderLevel: '2.125',
    };
    const post = () =>
      request(app.getHttpServer()).post(path).set('Origin', origin);
    await request(app.getHttpServer()).get(path).expect(401);
    auth.findActiveSession.mockResolvedValue({
      ...session,
      user: { ...user, role: SalonRole.STYLIST },
    });
    await request(app.getHttpServer())
      .get(path)
      .set('Cookie', cookie)
      .expect(403);
    for (const role of [SalonRole.MANAGER, SalonRole.RECEPTIONIST]) {
      auth.findActiveSession.mockResolvedValue({
        ...session,
        user: { ...user, role },
      });
      await request(app.getHttpServer())
        .get(path)
        .set('Cookie', cookie)
        .expect('Cache-Control', 'no-store')
        .expect(200);
      await request(app.getHttpServer())
        .get(`${catalogUrl}/product-options`)
        .set('Cookie', cookie)
        .expect(403);
      await post()
        .set('Cookie', cookie)
        .set('X-CSRF-Token', csrfToken)
        .send(body)
        .expect(403);
    }
    auth.findActiveSession.mockResolvedValue(session);
    await post().set('Cookie', cookie).send(body).expect(403);
    for (const invalid of [
      { sellingPrice: 1950.05 },
      { sellingPrice: '12.001' },
      { reorderLevel: '-1' },
      { reorderLevel: '1.0001' },
      { barcode: 12345 },
      { stockOnHand: '20' },
    ]) {
      await post()
        .set('Cookie', cookie)
        .set('X-CSRF-Token', csrfToken)
        .send({ ...body, ...invalid })
        .expect(400);
    }
    expect(retail.saveProduct).not.toHaveBeenCalled();
    await post()
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrfToken)
      .send(body)
      .expect('Cache-Control', 'no-store')
      .expect(201);
    expect(retail.saveProduct).toHaveBeenCalledWith(
      { ...body, categoryId: null, active: true },
      user.id,
    );
  });

  it('grants supplier reads to the front desk and reserves edits for the owner', async () => {
    const url = '/api/v1/suppliers';
    await request(app.getHttpServer()).get(url).expect(401);
    auth.findActiveSession.mockResolvedValue({
      ...session,
      user: { ...user, role: SalonRole.STYLIST },
    });
    await request(app.getHttpServer())
      .get(url)
      .set('Cookie', cookie)
      .expect(403);
    for (const role of [SalonRole.MANAGER, SalonRole.RECEPTIONIST]) {
      auth.findActiveSession.mockResolvedValue({
        ...session,
        user: { ...user, role },
      });
      await request(app.getHttpServer())
        .get(url)
        .set('Cookie', cookie)
        .expect('Cache-Control', 'no-store')
        .expect(200);
      await request(app.getHttpServer())
        .get(`${url}/${customerId}`)
        .set('Cookie', cookie)
        .expect(200);
      await request(app.getHttpServer())
        .post(url)
        .set('Cookie', cookie)
        .set('Origin', origin)
        .set('X-CSRF-Token', csrfToken)
        .send({ name: 'Supplier fixture' })
        .expect(403);
      await request(app.getHttpServer())
        .post(`${url}/${customerId}/restore`)
        .set('Cookie', cookie)
        .set('Origin', origin)
        .set('X-CSRF-Token', csrfToken)
        .send({ revision: customer.revision })
        .expect(403);
    }
    expect(suppliers.create).not.toHaveBeenCalled();
    expect(suppliers.change).not.toHaveBeenCalled();
  });

  it('validates supplier contact data and archive and restore commands', async () => {
    const url = '/api/v1/suppliers';
    const post = (path: string) =>
      request(app.getHttpServer())
        .post(path)
        .set('Cookie', cookie)
        .set('Origin', origin);
    const body = {
      name: ' Supplier fixture ',
      email: 'SALES@EXAMPLE.TEST',
      phone: '011 200 0000',
      address: 'Line one\r\nLine two',
      requestId: customerId,
    };
    await post(url).send(body).expect(403);
    for (const invalid of [
      { name: ' ' },
      { phone: 'word' },
      { email: 'invalid' },
      { address: 'Line\u0000' },
      { requestId: 'invalid' },
      { archivedAt: null },
    ]) {
      await post(url)
        .set('X-CSRF-Token', csrfToken)
        .send({ ...body, ...invalid })
        .expect(400);
    }
    expect(suppliers.create).not.toHaveBeenCalled();
    await post(url).set('X-CSRF-Token', csrfToken).send(body).expect(201);
    expect(suppliers.create).toHaveBeenCalledWith(
      {
        requestId: customerId,
        fields: {
          name: 'Supplier fixture',
          phone: '011 200 0000',
          email: 'sales@example.test',
          address: 'Line one\nLine two',
        },
      },
      user.id,
    );
    for (const [command, archived] of [
      ['archive', true],
      ['restore', false],
    ] as const) {
      const path = `${url}/${customerId}/${command}`;
      await post(path)
        .set('X-CSRF-Token', csrfToken)
        .send({ revision: 'stale' })
        .expect(400);
      await post(path)
        .set('X-CSRF-Token', csrfToken)
        .send({ revision: customer.revision })
        .expect(201);
      expect(suppliers.change).toHaveBeenLastCalledWith(
        customerId,
        customer.revision,
        { archived },
        user.id,
      );
    }
  });

  it('protects receiving and validates receipt dates, line amounts, and posting commands', async () => {
    const url = '/api/v1/goods-receipts';
    const post = (path: string) =>
      request(app.getHttpServer())
        .post(path)
        .set('Cookie', cookie)
        .set('Origin', origin);
    const header = {
      supplierId: customerId,
      receivedOn: '2020-03-04',
      requestId: customerId,
    };
    const movementUrl = '/api/v1/stock/movements';
    await request(app.getHttpServer()).get(movementUrl).expect(401);
    auth.findActiveSession.mockResolvedValue({
      ...session,
      user: { ...user, role: SalonRole.STYLIST },
    });
    await request(app.getHttpServer())
      .get(movementUrl)
      .set('Cookie', cookie)
      .expect(403);
    await post(url).set('X-CSRF-Token', csrfToken).send(header).expect(403);
    const receptionist = { ...user, role: SalonRole.RECEPTIONIST };
    auth.findActiveSession.mockResolvedValue({
      ...session,
      user: receptionist,
    });
    await post(url).send(header).expect(403);
    await post(url)
      .set('X-CSRF-Token', csrfToken)
      .send({ ...header, receivedOn: '2999-01-01' })
      .expect(400);
    await post(url).set('X-CSRF-Token', csrfToken).send(header).expect(201);
    expect(receiving.create).toHaveBeenCalledWith(
      {
        ...header,
        receivedOn: new Date('2020-03-04T00:00:00Z'),
        supplierReference: null,
      },
      receptionist.id,
    );
    const line = {
      revision: customer.revision,
      requestId: customerId,
      productId: customerId,
      quantity: '1.125',
      unitCost: '20.05',
    };
    for (const wrong of [
      { quantity: '0' },
      { quantity: '1.0001' },
      { unitCost: 20.05 },
      { unitCost: '-1' },
      { totalCost: '0.00' },
    ]) {
      await post(`${url}/${customerId}/lines`)
        .set('X-CSRF-Token', csrfToken)
        .send({ ...line, ...wrong })
        .expect(400);
    }
    await post(`${url}/${customerId}/lines`)
      .set('X-CSRF-Token', csrfToken)
      .send(line)
      .expect(201);
    expect(receiving.addLine).toHaveBeenCalledWith(customerId, line);
    await post(`${url}/${customerId}/post`)
      .set('X-CSRF-Token', csrfToken)
      .send({ revision: customer.revision, receiptNumber: 'GRN-0001' })
      .expect(400);
    await post(`${url}/${customerId}/post`)
      .set('X-CSRF-Token', csrfToken)
      .send({ revision: customer.revision })
      .expect(200);
    expect(receiving.post).toHaveBeenCalledWith(
      customerId,
      customer.revision,
      receptionist.id,
    );
    await request(app.getHttpServer())
      .get(movementUrl)
      .set('Cookie', cookie)
      .query({ productId: customerId })
      .expect('Cache-Control', 'no-store')
      .expect(200);
  });

  it('restricts low-stock results to staff with inventory access and validates search', async () => {
    const url = '/api/v1/stock/low-stock';
    const get = () => request(app.getHttpServer()).get(url);
    await get().expect(401);
    auth.findActiveSession.mockResolvedValue({
      ...session,
      user: { ...user, role: SalonRole.STYLIST },
    });
    await get().set('Cookie', cookie).expect(403);
    auth.findActiveSession.mockResolvedValue({
      ...session,
      user: { ...user, role: SalonRole.MANAGER },
    });
    for (const query of [
      { page: '0' },
      { q: 'a'.repeat(81) },
      { q: ['one', 'two'] },
      { locationId: customerId },
    ]) {
      await get().set('Cookie', cookie).query(query).expect(400);
    }
    expect(stock.lowStock).not.toHaveBeenCalled();
    await get()
      .set('Cookie', cookie)
      .query({ q: ' Oil_% ', page: 2 })
      .expect('Cache-Control', 'no-store')
      .expect(200);
    expect(stock.lowStock).toHaveBeenCalledWith({
      search: 'Oil\\_\\%',
      page: 2,
    });
  });

  it('protects checkout drafts and rejects client totals and invalid amounts', async () => {
    const url = '/api/v1/sales';
    const post = (path: string) =>
      request(app.getHttpServer()).post(path).set('Origin', origin);
    const sign = (path: string) =>
      post(path).set('Cookie', cookie).set('X-CSRF-Token', csrfToken);
    await request(app.getHttpServer()).get(url).expect(401);
    auth.findActiveSession.mockResolvedValue({
      ...session,
      user: { ...user, role: SalonRole.STYLIST },
    });
    await sign(url).send({ requestId: customerId }).expect(403);
    auth.findActiveSession.mockResolvedValue({
      ...session,
      user: { ...user, role: SalonRole.RECEPTIONIST },
    });
    await post(url)
      .set('Cookie', cookie)
      .send({ requestId: customerId })
      .expect(403);
    await sign(url)
      .send({ requestId: customerId, subtotal: '0.01' })
      .expect(400);
    await sign(url)
      .send({ requestId: customerId })
      .expect('Cache-Control', 'no-store')
      .expect(201);
    expect(checkout.create).toHaveBeenCalledWith(customerId, user.id);
    const lineUrl = `${url}/${customerId}/lines`;
    const line = {
      requestId: customerId,
      itemId: customerId,
      kind: 'product',
      staffId: '',
      unitPrice: '',
      quantity: '2.125',
      revision: customer.revision,
    };
    for (const wrong of [
      { quantity: '0.000' },
      { quantity: '1.0001' },
      { unitPrice: '0.001' },
      { subtotal: '2.23' },
      { kind: 'other' },
    ]) {
      await sign(lineUrl)
        .send({ ...line, ...wrong })
        .expect(400);
    }
    expect(checkout.addLine).not.toHaveBeenCalled();
    await sign(lineUrl).send(line).expect(201);
    expect(checkout.addLine).toHaveBeenCalledWith(
      customerId,
      {
        ...line,
        staffId: null,
        unitPrice: null,
      },
      { ...user, role: SalonRole.RECEPTIONIST },
    );
    await sign(`${url}/from-appointment/${customerId}`).expect(200);
    expect(checkout.fromAppointment).toHaveBeenCalledWith(customerId, user.id);
  });

  it('serves printable receipts only to authorized checkout staff', async () => {
    const get = (id = customerId) =>
      request(app.getHttpServer()).get(`/api/v1/sales/${id}/receipt`);

    await get().expect(401);
    auth.findActiveSession.mockResolvedValue({
      ...session,
      user: { ...user, role: SalonRole.STYLIST },
    });
    await get().set('Cookie', cookie).expect(403);
    auth.findActiveSession.mockResolvedValue({
      ...session,
      user: { ...user, role: SalonRole.RECEPTIONIST },
    });
    await get('invalid').set('Cookie', cookie).expect(400);
    expect(checkout.receipt).not.toHaveBeenCalled();

    await get()
      .set('Cookie', cookie)
      .expect('Cache-Control', 'no-store')
      .expect(200, { receiptNumber: 'POS-000001' });
    expect(checkout.receipt).toHaveBeenCalledWith(customerId);
  });

  it('authorizes and validates sale posting at the HTTP boundary', async () => {
    const url = `/api/v1/sales/${customerId}/post`;
    const post = () =>
      request(app.getHttpServer()).post(url).set('Origin', origin);
    const sign = () =>
      post().set('Cookie', cookie).set('X-CSRF-Token', csrfToken);
    const payload = {
      requestId: customerId,
      revision: customer.revision,
      payments: [
        { method: 'CASH', amount: '20', cashTendered: '30' },
        { method: 'CARD', amount: '10.50', reference: 'TERM-123' },
      ],
    };
    await post().send(payload).expect(401);
    auth.findActiveSession.mockResolvedValue({
      ...session,
      user: { ...user, role: SalonRole.STYLIST },
    });
    await sign().send(payload).expect(403);
    auth.findActiveSession.mockResolvedValue({
      ...session,
      user: { ...user, role: SalonRole.RECEPTIONIST },
    });
    await post().set('Cookie', cookie).send(payload).expect(403);
    for (const payments of [
      [payload.payments[0], payload.payments[0]],
      [{ ...payload.payments[1], reference: '4111-1111-1111-1111' }],
      [{ ...payload.payments[1], cardNumber: '4111111111111111' }],
      [{ method: 'CASH', amount: '0' }],
    ]) {
      await sign()
        .send({ ...payload, payments })
        .expect(400);
    }
    expect(posting.post).not.toHaveBeenCalled();
    await sign().send(payload).expect('Cache-Control', 'no-store').expect(200);
    expect(posting.post).toHaveBeenCalledWith(
      customerId,
      {
        ...payload,
        payments: [
          {
            method: 'CARD',
            amount: '10.50',
            cashTendered: null,
            reference: 'TERM-123',
          },
          {
            method: 'CASH',
            amount: '20.00',
            cashTendered: '30.00',
            reference: null,
          },
        ],
      },
      { ...user, role: SalonRole.RECEPTIONIST },
    );
  });
});
