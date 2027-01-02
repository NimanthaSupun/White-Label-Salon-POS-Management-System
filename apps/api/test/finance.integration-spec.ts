import { MessagingController } from '../src/modules/messaging/messaging.controller';
import { dispatch, defaults } from '../src/modules/messaging/dispatch';
import { PayrollController } from '../src/modules/staff/payroll.controller';
import { StaffDebtsController } from '../src/modules/staff/staff-debts.controller';
import { AttendanceController } from '../src/modules/staff/attendance.controller';
import { RewardsController } from '../src/modules/checkout/rewards';
import { PackagesController, eligible } from '../src/modules/checkout/packages';
import { AdvancesController } from '../src/modules/checkout/advances';
import { ValuationController } from '../src/modules/inventory/valuation.controller';
import { ValuationService } from '../src/modules/inventory/valuation.service';
import { InventoryController } from '../src/modules/inventory/inventory.controller';
import { GoodsReceiptsService } from '../src/modules/inventory/goods-receipts.service';
import { StockService } from '../src/modules/inventory/stock.service';
import sharp from 'sharp';
import {
  FinanceController,
  PersonalDashboardController,
} from '../src/modules/finance/finance.controller';
import { FinanceService } from '../src/modules/finance/finance.service';
import { salonClock } from '../src/modules/schedule-clock';
import { ReversalController } from '../src/modules/checkout/reversal.controller';
import { ReversalService } from '../src/modules/checkout/reversal.service';
// Run on a fresh migrated PostgreSQL database with FINANCE_TEST_DATABASE_URL.
// NODE_OPTIONS=--experimental-vm-modules pnpm exec jest --config test/jest-finance.json --runInBand
import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AuthGuard } from '../src/auth/auth.guard';
import { AuthService } from '../src/auth/auth.service';
import { csrfTokenFor } from '../src/auth/session-token';
import { PrismaService } from '../src/database/prisma.service';
import { CheckoutController } from '../src/modules/checkout/checkout.controller';
import { DocumentLinksController } from '../src/modules/checkout/document-links.controller';
import { CheckoutService } from '../src/modules/checkout/checkout.service';
import { SalePostingService } from '../src/modules/checkout/sale-posting.service';

describe('Owner finance', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const owner = randomUUID(),
    staff = randomUUID(),
    service = randomUUID();
  const token = 's'.repeat(43),
    origin = 'http://localhost:3000';
  let role = 'OWNER';
  let sessionActor: string = owner,
    expenseEntry = false;
  beforeAll(async () => {
    const database = process.env.FINANCE_TEST_DATABASE_URL;
    const url = database && new URL(database);
    if (
      !url ||
      url.hostname !== '127.0.0.1' ||
      url.pathname !== '/salon_finance_test' ||
      url.search ||
      !url.port
    )
      throw new Error(
        'Expected a disposable local salon_finance_test database',
      );
    const module = await Test.createTestingModule({
      controllers: [
        MessagingController,
        PayrollController,
        StaffDebtsController,
        AttendanceController,
        PackagesController,
        RewardsController,
        AdvancesController,
        InventoryController,
        ValuationController,
        FinanceController,
        PersonalDashboardController,
        CheckoutController,
        DocumentLinksController,
        ReversalController,
      ],
      providers: [
        GoodsReceiptsService,
        StockService,
        ValuationService,
        FinanceService,
        PrismaService,
        CheckoutService,
        ReversalService,
        SalePostingService,
        {
          provide: ConfigService,
          useValue: new ConfigService({
            DATABASE_URL: database,
            APP_ORIGIN: origin,
          }),
        },
        { provide: APP_GUARD, useClass: AuthGuard },
        {
          provide: AuthService,
          useValue: {
            findActiveSession: () => ({
              id: 'session',
              user: {
                id: sessionActor,
                role,
                expenseEntry,
                email: 'owner@example.test',
              },
            }),
          },
        },
      ],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.init();
    prisma = app.get(PrismaService);
    const db = prisma.client;
    if (await db.user.count()) throw new Error('Test database must be empty');
    await db.user.create({
      data: {
        id: owner,
        email: 'owner@example.test',
        passwordHash: 'fixture',
        role: 'OWNER',
      },
    });
    await db.staff.create({
      data: { id: staff, employeeCode: 'A', displayName: 'Stylist' },
    });
    await db.service.create({
      data: {
        id: service,
        name: 'Cut',
        code: 'CUT',
        basePrice: '100',
        durationMinutes: 30,
        category: { create: { name: 'Hair' } },
      },
    });
  });
  afterAll(async () => {
    await app?.close();
  });
  function call(
    path: string,
    method: 'patch' | 'post' | 'get' = 'patch',
    csrf = true,
  ) {
    const req = request(app.getHttpServer())
      [method]('/api/v1/' + path)
      .set('Origin', origin)
      .set('Cookie', 'salon_session=' + token);
    return csrf ? req.set('X-CSRF-Token', csrfTokenFor(token)) : req;
  }
  async function create(quantity = '2') {
    role = 'OWNER';
    const checkout = app.get(CheckoutService);
    const draft = await checkout.create(randomUUID(), owner);
    const lineId = randomUUID();
    const line = {
      kind: 'service' as const,
      quantity,
      staffId: staff,
      itemId: service,
      requestId: lineId,
      unitPrice: null,
      revision: draft.revision,
    };
    const { revision } = await checkout.addLine(draft.id, line, {
      id: owner,
      role: 'OWNER',
      email: 'owner@example.test',
    });
    const item = draft.id + '/lines/' + lineId;
    return { id: draft.id, line, revision, item, bill: draft.id + '/discount' };
  }
  const post = (path: string, data: object) =>
    call(path, 'post').send({ requestId: randomUUID(), ...data });
  async function make(path: string, data: object) {
    const result = await post(path, data).expect(201);
    return (result.body as { id: string }).id;
  }
  const today = salonClock().date.toISOString().slice(0, 10);
  const cash = {
    method: 'CASH',
    amount: '20.01',
    paidOn: today,
    description: 'Cleaning supplies',
  };
  const confirm = { confirmed: true, source: 'DRAWER', revision: 1 };
  it('scopes overview data by role, staff link and salon dates', async () => {
    for (role of ['MANAGER', 'RECEPTIONIST', 'STYLIST']) {
      await call('dashboard', 'get').expect(403);
      await call('reports/sales', 'get').expect(403);
      await call('reports/sales?audit=discounts', 'get').expect(403);
      await call('reports/sales/export?audit=voids&format=xlsx', 'post').expect(
        403,
      );
      await call('reports/sales/export?format=pdf', 'post').expect(403);
    }
    await call('me/dashboard', 'get').expect(403);
    await prisma.client.staff.update({
      where: { id: staff },
      data: { userId: owner },
    });
    const other = await prisma.client.staff.create({
      data: { employeeCode: 'B', displayName: 'Other stylist' },
    });
    const visit = async (
      staffId: string,
      status: 'BOOKED' | 'ARRIVED' | 'IN_SERVICE' | 'COMPLETED' | 'CANCELLED',
      hour: number,
      day = today,
    ) => {
      await prisma.client.appointment.create({
        data: {
          requestId: randomUUID(),
          createdByUserId: owner,
          requestHash: 'a'.repeat(64),
          status,
          source: 'WALK_IN',
          services: {
            create: [hour, hour + 1].map((h) => ({
              staffId,
              serviceId: service,
              serviceNameSnapshot: 'Cut',
              durationMinutes: 30,
              quotedPrice: '100',
              startsAt: new Date(
                day + 'T' + String(h).padStart(2, '0') + ':00:00Z',
              ),
              endsAt: new Date(
                day + 'T' + String(h).padStart(2, '0') + ':30:00Z',
              ),
            })),
          },
        },
      });
    };
    await visit(staff, 'BOOKED', 8);
    await visit(staff, 'ARRIVED', 6);
    await visit(staff, 'IN_SERVICE', 4);
    await visit(staff, 'COMPLETED', 2);
    await visit(staff, 'CANCELLED', 10);
    await visit(other.id, 'COMPLETED', 8);
    await visit(staff, 'BOOKED', 8, '2020-05-10');
    const self = await call('me/dashboard', 'get').expect(200);
    expect(self.body).toEqual({
      date: today,
      appointments: 4,
      services: 8,
      completedServices: 2,
      commission: '0.00',
    });
    role = 'OWNER';
    expect((await call('dashboard', 'get').expect(200)).body).toMatchObject({
      totalVisits: 6,
      visits: {
        BOOKED: 1,
        ARRIVED: 1,
        IN_SERVICE: 1,
        COMPLETED: 2,
        CANCELLED: 1,
      },
    });
    jest.useFakeTimers({
      now: new Date(today + 'T07:59:59Z'),
      doNotFake: [
        'nextTick',
        'setImmediate',
        'clearImmediate',
        'setTimeout',
        'clearTimeout',
        'setInterval',
        'clearInterval',
        'queueMicrotask',
        'performance',
        'hrtime',
      ],
    });
    try {
      expect((await call('dashboard', 'get').expect(200)).body).toMatchObject({
        totalVisits: 6,
        upcomingVisits: 1,
      });
      // At the first start time the second service is still in the future.
      jest.setSystemTime(new Date(today + 'T08:00:00Z'));
      expect((await call('dashboard', 'get').expect(200)).body).toMatchObject({
        totalVisits: 6,
        upcomingVisits: 0,
      });
    } finally {
      jest.useRealTimers();
    }
    await call('dashboard?to=2099-05-10', 'get').expect(400);
    expect(
      (await call('dashboard?to=2020-05-10', 'get').expect(200)).body,
    ).toMatchObject({
      totalVisits: 1,
      upcomingVisits: 0,
    });
    await call('dashboard?from=2021-01-01&to=2023-01-01', 'get').expect(400);
    await call('dashboard?method=UNKNOWN', 'get').expect(400);
    const result = await call('dashboard?to=2021-01-01', 'get')
      .expect(200)
      .expect('Cache-Control', /no-store/);
    expect(result.body).toMatchObject({
      sales: { count: 0, net: '0.00' },
      items: [],
      leaders: [],
    });
  });
  it('protects owner writes and private receipts, deduplicates and locks posted expenses', async () => {
    role = 'MANAGER';
    await call('expenses', 'get').expect(403);
    role = 'OWNER';
    await call('expenses', 'post', false).send({}).expect(403);
    const categoryId = await make('expense-categories', { name: 'Supplies' });
    const data = {
      ...cash,
      categoryId,
      reference: 'INV-22',
      method: 'BANK_TRANSFER',
    };
    const id = await make('expenses', data),
      path = 'expenses/' + id;
    const receipt = path + '/receipt';
    const upload = (image: Buffer) =>
      call(receipt, 'post')
        .field('requestId', randomUUID())
        .field('revision', '1')
        .attach('receipt', image, 'image.png');
    await upload(Buffer.from('invalid')).expect(400);
    await upload(
      await sharp({
        create: { width: 3, height: 3, channels: 3, background: 'white' },
      })
        .png()
        .toBuffer(),
    ).expect(201);
    await call(receipt, 'get')
      .expect(200)
      .expect('Cache-Control', /no-store/);
    role = 'MANAGER';
    await call(receipt, 'get').expect(403);
    role = 'OWNER';
    const decision = { ...confirm, source: null, requestId: randomUUID() };
    await post(path + '/post', decision).expect(409);
    decision.revision = 2;
    await make(path + '/post', decision);
    await make(path + '/post', decision);
    await call(path)
      .send({ ...data, revision: 3, requestId: randomUUID() })
      .expect(409);
    const other = 'expenses/' + (await make('expenses', data));
    await post(other + '/post', { ...confirm, source: null }).expect(409);
    await call('expense-categories/' + categoryId)
      .send({
        requestId: randomUUID(),
        name: 'Archived',
        active: false,
        revision: 1,
      })
      .expect(200);
    await post(other + '/post', {
      ...confirm,
      source: null,
      allowDuplicate: true,
    }).expect(400);
    expect((await call(path, 'get')).body).toMatchObject({
      categoryName: 'Supplies',
    });
  });
  it('rolls back audit failures and keeps delayed expenses and corrections on separate dates', async () => {
    const categoryId = await make('expense-categories', { name: 'Rent' });
    const path =
      'expenses/' +
      (await make('expenses', { ...cash, categoryId, paidOn: '2020-01-02' }));
    await post(path + '/post', confirm).expect(409);
    const db = prisma.client;
    await db.$executeRawUnsafe(
      "ALTER TABLE audit_events ADD CONSTRAINT fail_finance CHECK(action <> 'finance.expense_posted') NOT VALID",
    );
    try {
      await post(path + '/post', { ...confirm, source: 'UNASSIGNED' }).expect(
        503,
      );
    } finally {
      await db.$executeRawUnsafe(
        'ALTER TABLE audit_events DROP CONSTRAINT fail_finance',
      );
    }
    await make(path + '/post', { ...confirm, source: 'UNASSIGNED' });
    const correction = {
      ...confirm,
      source: 'OUTSIDE',
      revision: 2,
      reason: 'Wrong date',
    };
    await make(path + '/reverse', correction);
    await post(path + '/reverse', correction).expect(409);
    expect(
      (await call('reconciliation/daily?date=2020-01-02', 'get')).body,
    ).toMatchObject({
      totals: expect.arrayContaining([
        expect.objectContaining({ method: 'CASH', net: '-20.01' }),
      ]) as unknown,
      late: [{ method: 'CASH' }],
      unassigned: [{ kind: 'EXPENSE' }],
    });
  });
  it('reconciles split payments, change, voids, deposits and shortages', async () => {
    const drawer =
      'cash-sessions/' + (await make('cash-sessions', { opening: '100' }));
    await post('cash-sessions', { opening: '10' }).expect(409);
    const { id, line, revision } = await create(),
      path = 'sales/' + id;
    await post(path + '/post', {
      revision,
      payments: [
        { method: 'CASH', amount: '120', cashTendered: '150' },
        { method: 'CARD', amount: '80', reference: 'CARD-01' },
      ],
    }).expect(200);
    expect((await call(drawer, 'get')).body).toMatchObject({
      expected: '220.00',
    });
    const report = await call('reports/sales?method=CARD', 'get')
      .expect(200)
      .expect('Cache-Control', 'private, no-store');
    expect(report.body).toMatchObject({
      selectedNet: '80.00',
      expected: '200.00',
      difference: '0.00',
      sales: { count: 1, net: '200.00' },
      items: [
        { amount: '200.00', matched: '80.00', taxMode: 'NONE', tax: '0.00' },
      ],
    });
    await call('reports/sales?cutoff=wrong', 'get').expect(400);
    await call('reports/sales?from=2000-01-01&to=' + today, 'get').expect(400);
    const overview = await call(
      'dashboard?period=month&method=CARD',
      'get',
    ).expect(200);
    expect(overview.body).toMatchObject({
      sales: {
        count: 1,
        gross: '200.00',
        net: '200.00',
        tax: '0.00',
        discounts: '0.00',
      },
      leaders: [{ name: 'Stylist', revenue: '200.00' }],
      items: [{ amount: '200.00', kind: 'SALE' }],
    });
    const correction = {
      kind: 'VOID',
      lines: [
        { lineId: line.requestId, quantity: '2', disposition: 'SERVICE' },
      ],
    };
    const preview = await call(path + '/reversals/preview', 'post')
      .send(correction)
      .expect(200);
    const payments = (
      await prisma.client.payment.findMany({ where: { saleId: id } })
    ).map((p) => ({
      paymentId: p.id,
      amount: p.amount.toFixed(2),
      reference: p.method === 'CASH' ? undefined : 'VOID-01',
    }));
    await post(path + '/reversals', {
      ...correction,
      revision: (preview.body as { preview: { revision: string } }).preview
        .revision,
      reason: 'Wrong sale',
      confirmed: true,
      payments,
    }).expect(201);
    await call('reports/sales?audit=unknown', 'get').expect(400);
    const audit = 'reports/sales?audit=voids';
    for (const filter of ['', '&method=CASH', '&method=CARD']) {
      const response = await call(audit + filter, 'get').expect(200);
      expect(response.body).toMatchObject({
        count: 1,
        total: '200.00',
        items: [
          {
            saleId: id,
            amount: '200.00',
            actions: [{ reason: 'Wrong sale', actor: 'owner@example.test' }],
          },
        ],
      });
      expect(response.text).not.toContain('VOID-01');
    }
    for (const filter of [
      '&method=BANK_TRANSFER',
      '&cutoff=' +
        encodeURIComponent((report.body as { cutoff: string }).cutoff),
    ]) {
      expect(
        (await call(audit + filter, 'get').expect(200)).body,
      ).toMatchObject({ count: 0, total: '0.00', items: [] });
    }
    const exportUrl = 'reports/sales/export?audit=voids&format=';
    await call(exportUrl + 'pdf', 'post', false).expect(403);
    for (const format of ['pdf', 'xlsx'])
      await call(exportUrl + format, 'post')
        .expect(201)
        .expect('Content-Disposition', /attachment.*voids-/);
    expect(
      await prisma.client.auditEvent.count({
        where: { action: 'report.bill_audit_export', actorUserId: owner },
      }),
    ).toBe(2);
    expect(
      (
        await call(
          'reports/sales?cutoff=' +
            encodeURIComponent((report.body as { cutoff: string }).cutoff),
          'get',
        )
      ).body,
    ).toMatchObject({ expected: '200.00' });
    expect((await call('reports/sales?method=CARD', 'get')).body).toMatchObject(
      {
        selectedNet: '0.00',
        expected: '0.00',
        difference: '0.00',
        items: expect.arrayContaining([
          expect.objectContaining({ kind: 'VOID', matched: '-80.00' }),
        ]) as unknown,
      },
    );
    await make(drawer + '/movements', {
      amount: '10',
      kind: 'DEPOSIT',
      reason: 'To bank',
    });
    const close = { counted: '89', confirmed: true, revision: 3 };
    await post(drawer + '/close', { ...close, revision: 2 }).expect(409);
    await make(drawer + '/close', close);
    expect((await call(drawer, 'get')).body).toMatchObject({
      expected: '90.00',
      variance: '-1',
    });
    expect((await call('reconciliation/daily', 'get')).body).toMatchObject({
      totals: expect.arrayContaining([
        expect.objectContaining({
          method: 'CARD',
          collections: '80.00',
          voids: '80.00',
        }),
        expect.objectContaining({
          method: 'CASH',
          collections: '120.00',
          voids: '120.00',
        }),
      ]) as unknown,
    });
  });

  it('reconciles partial refunds, drawer expenses and positive variances', async () => {
    const drawer =
      'cash-sessions/' + (await make('cash-sessions', { opening: '100' }));
    const categoryId = await make('expense-categories', {
      name: 'Maintenance',
    });
    const expense =
      'expenses/' + (await make('expenses', { ...cash, categoryId }));
    await make(expense + '/post', confirm);
    expect((await call(drawer, 'get')).body).toMatchObject({
      expected: '79.99',
    });
    await make(expense + '/reverse', {
      ...confirm,
      reason: 'Cash returned',
      revision: 2,
    });
    const other =
      'expenses/' + (await make('expenses', { ...cash, categoryId }));
    await make(other + '/post', { ...confirm, source: 'OUTSIDE' });
    const { product, supplier } = await receivedStock();
    const receipt = await datedReceipt(product.id, supplier.id);
    await call(receipt.path + '/post', 'post')
      .send({ revision: receipt.revision })
      .expect(200);
    const batches = async () =>
      (await call('stock/batches?q=' + product.sku, 'get').expect(200))
        .body as {
        items: { lotNumber: string | null; quantity: string; status: string }[];
      };
    const checkout = app.get(CheckoutService);
    const draft = await checkout.create(randomUUID(), owner);
    const id = draft.id;
    const line = {
      kind: 'product' as const,
      requestId: randomUUID(),
      quantity: '2',
      staffId: null,
      itemId: product.id,
      revision: draft.revision,
      unitPrice: null,
    };
    const { revision } = await checkout.addLine(id, line, {
      id: owner,
      role: 'OWNER',
      email: 'owner@example.test',
    });
    await post('sales/' + id + '/post', {
      revision,
      payments: [{ method: 'CASH', amount: '200', cashTendered: '250' }],
    }).expect(200);
    expect((await batches()).items).toMatchObject([
      { lotNumber: null, quantity: '1.000' },
    ]);
    const path = 'sales/' + id + '/reversals';
    const selection = {
      kind: 'REFUND',
      lines: [
        { lineId: line.requestId, quantity: '1', disposition: 'RESTOCK' },
      ],
    };
    const previewResult = await call(path + '/preview', 'post')
      .send(selection)
      .expect(200);
    const payment = await prisma.client.payment.findFirstOrThrow({
      where: { saleId: id },
    });
    await post(path, {
      ...selection,
      revision: (previewResult.body as { preview: { revision: string } })
        .preview.revision,
      confirmed: true,
      reason: 'Partial refund',
      payments: [{ paymentId: payment.id, amount: '100' }],
    }).expect(201);
    expect((await batches()).items).toMatchObject([
      { lotNumber: 'First', quantity: '1.000', status: 'SOON' },
      { lotNumber: null, quantity: '1.000' },
    ]);
    const reportAfter = await call('dashboard?method=CASH', 'get').expect(200);
    expect(reportAfter.body).toMatchObject({
      sales: { count: 2, gross: '400.00', net: '100.00' },
      leaders: [{ revenue: '0.00' }],
    });
    expect((reportAfter.body as { items: unknown[] }).items).toHaveLength(4);
    await make(drawer + '/close', {
      confirmed: true,
      counted: '201',
      revision: 4,
    });
    expect((await call(drawer, 'get')).body).toMatchObject({
      expected: '200.00',
      variance: '1',
    });
    const report = await call('reconciliation/daily', 'get');
    expect((report.body as { totals: unknown[] }).totals).toContainEqual(
      expect.objectContaining({ method: 'CASH', refunds: '100.00' }),
    );

    // The second unit is returned the next salon day. The original receipt stays in today's sales.
    const tomorrow = new Date(Date.now() + 86400000);
    jest.useFakeTimers({
      now: tomorrow,
      doNotFake: [
        'nextTick',
        'setImmediate',
        'clearImmediate',
        'setTimeout',
        'clearTimeout',
        'setInterval',
        'clearInterval',
        'queueMicrotask',
        'performance',
        'hrtime',
      ],
    });
    try {
      const nextPreview = await call(path + '/preview', 'post')
        .send(selection)
        .expect(200);
      await post(path, {
        ...selection,
        revision: (nextPreview.body as { preview: { revision: string } })
          .preview.revision,
        confirmed: true,
        reason: 'Second refund',
        payments: [{ paymentId: payment.id, amount: '100' }],
      }).expect(201);
      expect((await batches()).items).toMatchObject([
        { lotNumber: 'First', quantity: '1.000', status: 'EXPIRED' },
        { lotNumber: null, quantity: '2.000' },
      ]);
      expect(
        (await call('reports/sales', 'get').expect(200)).body,
      ).toMatchObject({
        expected: '-100.00',
        difference: '0.00',
        items: [{ kind: 'REFUND', matched: '-100.00' }],
      });
      const later = await call('dashboard', 'get').expect(200);
      expect(later.body).toMatchObject({
        sales: { count: 0, net: '-100.00' },
        items: [{ kind: 'REFUND', amount: '-100.00' }],
      });
      const earlier = await call('dashboard?to=' + today, 'get').expect(200);
      expect(earlier.body).toMatchObject({ sales: { net: '100.00' } });
    } finally {
      jest.useRealTimers();
    }
  });

  it('separates card corrections at Colombo midnight and preserves original paid dates', async () => {
    const categoryId = await make('expense-categories', { name: 'Repairs' });
    for (const [createdAt, amount] of [
      ['2021-01-02T18:29:59.999Z', '10.05'],
      ['2021-01-02T18:30:00.000Z', '0.01'],
    ]) {
      const expenseId = await make('expenses', {
        ...cash,
        paidOn: '2021-01-01',
        categoryId,
        method: 'CARD',
        amount,
      });
      await make('expenses/' + expenseId + '/post', {
        ...confirm,
        source: null,
      });
      await prisma.client.expenseReversal.create({
        data: {
          id: randomUUID(),
          expenseId,
          createdAt: new Date(createdAt),
          actorId: owner,
          reason: 'Historical boundary fixture',
        },
      });
    }
    for (const [day, net] of [
      ['01', '-10.06'],
      ['02', '10.05'],
      ['03', '0.01'],
    ]) {
      const result = await call(
        'reconciliation/daily?date=2021-01-' + day,
        'get',
      ).expect(200);
      expect((result.body as { totals: unknown[] }).totals).toContainEqual(
        expect.objectContaining({ method: 'CARD', net }),
      );
    }
  });
  it('serializes cash collection against closing', async () => {
    const drawer = await make('cash-sessions', { opening: '0' });
    const { id, revision } = await create();
    const [close] = await Promise.all([
      post('cash-sessions/' + drawer + '/close', {
        confirmed: true,
        counted: '0',
        revision: 0,
      }),
      post('sales/' + id + '/post', {
        revision,
        payments: [{ method: 'CASH', amount: '200', cashTendered: '200' }],
      }).expect(200),
    ]);
    const movement = await prisma.client.cashMovement.findFirstOrThrow({
      where: { sourceId: id },
    });
    expect(close.status).toBe(movement.sessionId === drawer ? 409 : 201);
  });

  it('serializes customer credit and spends it once without adding a second cash movement', async () => {
    const { id: customerId } = await prisma.client.customer.create({
      data: { displayName: 'Bridal fixture' },
    });
    const url = 'customers/' + customerId + '/advances';
    const entry = {
      kind: 'RECEIVE',
      amount: '200.00',
      method: 'CASH',
      confirmed: true,
      reason: 'Bridal deposit',
      requestId: randomUUID(),
    };
    role = 'RECEPTIONIST';
    await post(url, entry).expect(403);
    await call(url, 'get').expect(403);
    role = 'OWNER';
    await call(url, 'post', false).send(entry).expect(403);
    await post(url, { ...entry, confirmed: false }).expect(400);
    await post(url, { ...entry, method: 'ADVANCE' }).expect(400);
    await Promise.all([
      post(url, entry).expect(201),
      post(url, entry).expect(201),
    ]);
    await post(url, { ...entry, amount: '300' }).expect(409);
    await post(url, {
      ...entry,
      requestId: randomUUID(),
      kind: 'PAYOUT',
      amount: '201',
    }).expect(409);
    expect((await call(url + '/balance', 'get').expect(200)).body).toEqual({
      available: '200.00',
    });
    expect(
      await prisma.client.cashMovement.count({
        where: { sourceId: entry.requestId, kind: 'ADVANCE_IN', amount: 200 },
      }),
    ).toBe(1);
    const drafts = await Promise.all([create(), create()]);
    const checkout = app.get(CheckoutService);
    const inputs = await Promise.all(
      drafts.map(async (d) => {
        const next = await checkout.changeCustomer(d.id, {
          customerId,
          revision: d.revision,
        });
        return {
          revision: next.revision,
          advance: '200',
          payments: [],
          requestId: randomUUID(),
        };
      }),
    );
    role = 'RECEPTIONIST';
    const spend = (i: number) =>
      post('sales/' + drafts[i].id + '/post', inputs[i]);
    const results = await Promise.all([spend(0), spend(1)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    await spend(results.findIndex((r) => r.status === 200)).expect(200);
    expect((await call(url + '/balance', 'get').expect(200)).body).toEqual({
      available: '0.00',
    });
    role = 'OWNER';
    expect(
      await prisma.client.cashMovement.count({
        where: { sourceId: { in: drafts.map((d) => d.id) } },
      }),
    ).toBe(0);
    expect(
      (await call('reports/sales?method=ADVANCE', 'get').expect(200)).body,
    ).toMatchObject({ difference: '0.00', selectedNet: '200.00' });
    await expect(
      prisma.client.customerAdvance.delete({ where: { id: entry.requestId } }),
    ).rejects.toThrow();
  });
  it('reserves funds, serializes the final paid and bonus sessions and restores voids', async () => {
    role = 'OWNER';
    const { id: customerId } = await prisma.client.customer.create({
      data: { displayName: 'Pass fixture' },
    });
    const customer = 'customers/' + customerId,
      url = customer + '/packages',
      fund = customer + '/advances';
    const planId = await make(url, {
      operation: 'publish',
      serviceId: service,
      price: '100',
      kind: 'PACKAGE',
      name: 'Two cuts',
      paid: 1,
      bonus: 1,
      days: 30,
      confirmed: true,
    });
    const issue = {
      operation: 'issue',
      planId,
      confirmed: true,
      requestId: randomUUID(),
    };
    await post(url, issue).expect(409);
    await post(fund, {
      kind: 'RECEIVE',
      amount: '100',
      method: 'CARD',
      reference: 'TEST01',
      reason: 'Package payment',
      confirmed: true,
    }).expect(201);
    role = 'RECEPTIONIST';
    await post(url, issue).expect(403);
    role = 'OWNER';
    const passId = await make(url, issue);
    await post(url, issue).expect(201);
    const balance = async () =>
      (await call(fund + '/balance', 'get').expect(200)).body as {
        available: string;
      };
    expect(await balance()).toEqual({ available: '0.00' });
    const sale = async (bonus: boolean) => {
      const draft = await create('1');
      const next = await app
        .get(CheckoutService)
        .changeCustomer(draft.id, { customerId, revision: draft.revision });
      const path = 'sales/' + draft.id;
      const redemption = { lineId: draft.line.requestId, passId, bonus };
      expect(
        (await call(path + '/packages', 'get').expect(200)).body,
      ).toMatchObject([{ ...redemption, due: '0.00' }]);
      const data = {
        requestId: randomUUID(),
        revision: next.revision,
        payments: [],
        redemption,
      };
      return { path, redemption, data };
    };
    expect((await call(fund, 'get').expect(200)).body).toMatchObject({
      reserved: '100.00',
      available: '0.00',
    });
    const check = await sale(false);
    const line = await prisma.client.saleLine.findUniqueOrThrow({
      where: { id: check.redemption.lineId },
    });
    const pass = await prisma.client.customerPass.findUniqueOrThrow({
      where: { id: passId },
    });
    const end = new Date(
      pass.expiresOn.toISOString().slice(0, 10) + 'T23:59:59.999+05:30',
    );
    expect(await eligible(prisma.client, customerId, [line], end)).toHaveLength(
      1,
    );
    expect(
      await eligible(prisma.client, customerId, [line], new Date(+end + 1)),
    ).toHaveLength(0);
    expect(
      await eligible(prisma.client, randomUUID(), [line], end),
    ).toHaveLength(0);
    await post(check.path + '/post', { ...check.data, advance: '100' }).expect(
      400,
    );
    await post(check.path + '/post', {
      ...check.data,
      payments: [{ method: 'CASH', amount: '1' }],
    }).expect(409);
    const race = async (bonus: boolean) => {
      const pair = await Promise.all([sale(bonus), sale(bonus)]);
      role = 'RECEPTIONIST';
      const results = await Promise.all(
        pair.map((x) => post(x.path + '/post', x.data)),
      );
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      const winner = pair[results.findIndex((r) => r.status === 200)];
      await post(winner.path + '/post', winner.data).expect(200);
      role = 'OWNER';
      return winner;
    };
    const paid = await race(false);
    const free = await race(true);
    expect((await call(url, 'get')).body).toMatchObject({
      passes: [{ used: 2, left: 0, status: 'Completed' }],
    });
    expect((await call(free.path, 'get')).body).toMatchObject({
      total: '0.00',
      itemDiscountTotal: '0.00',
    });
    expect((await call(paid.path, 'get')).body).toMatchObject({
      total: '100.00',
    });
    const correction = {
      kind: 'VOID',
      lines: [
        {
          lineId: free.redemption.lineId,
          quantity: '1',
          disposition: 'SERVICE',
        },
      ],
    };
    const preview = await call(free.path + '/reversals/preview', 'post')
      .send(correction)
      .expect(200);
    await post(free.path + '/reversals', {
      ...correction,
      revision: (preview.body as { preview: { revision: string } }).preview
        .revision,
      reason: 'Test correction',
      confirmed: true,
      payments: [],
    }).expect(201);
    expect((await call(url, 'get')).body).toMatchObject({
      passes: [{ used: 1, left: 1 }],
    });
    await post(fund, {
      kind: 'RECEIVE',
      amount: '100',
      method: 'CARD',
      reference: 'TEST02',
      reason: 'Package credit',
      confirmed: true,
    }).expect(201);
    const second = await make(url, { ...issue, requestId: randomUUID() });
    expect(await balance()).toEqual({ available: '0.00' });
    await post(url, {
      operation: 'cancel',
      confirmed: true,
      reason: 'Return unused sessions',
      passId: second,
    }).expect(201);
    expect(await balance()).toEqual({ available: '100.00' });
  });
  async function receivedStock(expiry: string | null = null) {
    const db = prisma.client;
    const product = await db.product.create({
      data: {
        name: 'Shampoo',
        sku: randomUUID().slice(0, 8),
        unit: 'bottle',
        sellingPrice: '100',
      },
    });
    const supplier = await db.supplier.create({ data: { name: 'Supplier' } });
    const location = await db.stockLocation.findFirstOrThrow({
      where: { code: 'RETAIL' },
    });
    const receipt = randomUUID(),
      incoming = randomUUID();
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`INSERT INTO goods_receipts(id,supplier_id,received_on,created_by_user_id) VALUES (${receipt}::uuid,${supplier.id}::uuid,current_date,${owner}::uuid)`;
      await tx.$executeRaw`INSERT INTO goods_receipt_lines(id,receipt_id,line_number,product_id,location_id,quantity,unit_cost,selling_price_snapshot,product_name_snapshot,sku_snapshot,unit_snapshot,expires_on)
      VALUES (${incoming}::uuid,${receipt}::uuid,1,${product.id}::uuid,${location.id}::uuid,2,50,100,'Shampoo',${product.sku},'bottle',${expiry}::date)`;
      await tx.$executeRaw`UPDATE goods_receipts SET status='POSTED',receipt_number=nextval('goods_receipt_number_seq'),supplier_name_snapshot='Supplier',total_cost=100,posted_by_user_id=${owner}::uuid,posted_at=now(),posting_revision=updated_at WHERE id=${receipt}::uuid`;
      await tx.$executeRaw`INSERT INTO stock_movements(product_id,location_id,quantity_delta,value_delta,goods_receipt_line_id,actor_user_id,occurred_at) VALUES (${product.id}::uuid,${location.id}::uuid,2,100,${incoming}::uuid,${owner}::uuid,now())`;
    });

    return { receipt, supplier, product };
  }
  it('approves posted supplier invoices once and serializes competing settlements', async () => {
    const db = prisma.client;
    const { receipt, supplier } = await receivedStock();
    const path = 'suppliers/' + supplier.id + '/payables';
    const invoice = {
      requestId: randomUUID(),
      reference: 'qa-1',
      amount: '100.00',
      confirmed: true,
      issuedOn: '2025-01-01',
      dueOn: '2025-01-31',
      receiptId: receipt,
    };
    for (role of ['RECEPTIONIST', 'MANAGER', 'STYLIST']) {
      await call(path, 'get').expect(403);
      await post(path, invoice).expect(403);
    }
    role = 'OWNER';
    await call(path, 'post', false).send(invoice).expect(403);
    await post(path, { ...invoice, amount: '99' }).expect(400);
    await post(path, { ...invoice, dueOn: '2024-12-01' }).expect(400);
    await post('suppliers/' + randomUUID() + '/payables', invoice).expect(400);
    const draft = await db.goodsReceipt.create({
      data: {
        supplierId: supplier.id,
        createdByUserId: owner,
        receivedOn: new Date(),
      },
    });
    await post(path, { ...invoice, receiptId: draft.id }).expect(400);
    const before = await call('reconciliation/daily', 'get').expect(200);
    expect((await call(path, 'get')).body).toMatchObject({
      receipts: [{ id: receipt }],
      totals: { outstanding: '0.00' },
    });
    const id = await make(path, invoice);
    expect(await make(path, invoice)).toBe(id);
    await post(path, { ...invoice, requestId: randomUUID() }).expect(409);
    const apply = path + '/' + id + '/settlements';
    const credit = {
      kind: 'CREDIT',
      reference: 'CR1',
      appliedOn: today,
      amount: '10.01',
      confirmed: true,
      requestId: randomUUID(),
    };
    await post(apply, { ...credit, appliedOn: '2024-01-01' }).expect(400);
    await post(apply, { ...credit, method: 'CASH' }).expect(400);
    await make(apply, credit);
    await make(apply, credit);
    const payment = {
      kind: 'PAYMENT',
      method: 'BANK_TRANSFER',
      appliedOn: today,
      amount: '60',
      confirmed: true,
    };
    const race = await Promise.all(
      ['P1', 'P2'].map((reference) => post(apply, { ...payment, reference })),
    );
    expect(race.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await call(path, 'get')).body).toMatchObject({
      receipts: [],
      totals: {
        invoiced: '100.00',
        paid: '60.00',
        credits: '10.01',
        overdue: '29.99',
        outstanding: '29.99',
      },
      invoices: [{ status: 'OVERDUE', balance: '29.99' }],
    });
    await make(apply, { ...payment, amount: '29.99', reference: 'P3' });
    expect((await call(path, 'get')).body).toMatchObject({
      invoices: [{ status: 'SETTLED' }],
      totals: { overdue: '0.00', outstanding: '0.00' },
    });
    expect((await call('reconciliation/daily', 'get')).body).toEqual(
      before.body,
    );
    expect(await db.auditEvent.count({ where: { targetId: id } })).toBe(4);
    await expect(
      db.supplierInvoice.delete({ where: { id } }),
    ).rejects.toThrow();
  });

  async function datedReceipt(productId: string, supplierId: string) {
    const path =
      'goods-receipts/' +
      (await make('goods-receipts', { supplierId, receivedOn: today }));
    const revision = ((await call(path, 'get')).body as { revision: string })
      .revision;
    const body = {
      revision,
      productId,
      quantity: '1',
      unitCost: '50',
      lotNumber: ' First ',
      expiresOn: today,
      requestId: randomUUID(),
    };
    await post(path + '/lines', { ...body, expiresOn: '2001-01-01' }).expect(
      400,
    );
    const response = await post(path + '/lines', body).expect(201);
    await post(path + '/lines', body).expect(201);
    await post(path + '/lines', { ...body, lotNumber: 'Different' }).expect(
      409,
    );
    return { path, revision: (response.body as { revision: string }).revision };
  }

  it('keeps expired batches in physical counts but blocks receipt, sale and transfer after midnight', async () => {
    const { product, supplier } = await receivedStock(today);
    const productId = product.id;
    const receipt = await datedReceipt(productId, supplier.id);
    const tomorrow = new Date(Date.now() + 86400000);
    jest.useFakeTimers({
      now: tomorrow,
      doNotFake: [
        'nextTick',
        'setImmediate',
        'clearImmediate',
        'setTimeout',
        'clearTimeout',
        'setInterval',
        'clearInterval',
        'queueMicrotask',
        'performance',
        'hrtime',
      ],
    });
    try {
      await call(receipt.path + '/post', 'post')
        .send({ revision: receipt.revision })
        .expect(409);
      const detail = await app.get(ValuationService).detail(productId);
      expect(detail.quantity).toBe('2.000');
      await post('stock/transfers', {
        productId,
        revision: detail.revision,
        direction: 'TO_INTERNAL',
        factor: '250',
        internalUnit: 'ml',
        quantity: '1',
        reason: 'Expired stock test',
        confirmed: true,
      }).expect(409);
      expect(
        (
          await call(
            'stock/batches?filter=EXPIRED&q=' + product.sku,
            'get',
          ).expect(200)
        ).body,
      ).toMatchObject({ items: [{ status: 'EXPIRED', quantity: '2.000' }] });
      expect(
        (await call('stock/low-stock?q=' + product.sku, 'get').expect(200))
          .body,
      ).toMatchObject({ items: [{ onHand: '0.000' }] });
      const checkout = app.get(CheckoutService),
        draft = await checkout.create(randomUUID(), owner);
      const { revision } = await checkout.addLine(
        draft.id,
        {
          kind: 'product',
          requestId: randomUUID(),
          quantity: '1',
          staffId: null,
          itemId: productId,
          revision: draft.revision,
          unitPrice: null,
        },
        { id: owner, role: 'OWNER', email: 'owner@example.test' },
      );
      const payment = {
        revision,
        payments: [{ method: 'CASH', amount: '100', cashTendered: '100' }],
      };
      await post('sales/' + draft.id + '/post', payment).expect(409);
    } finally {
      jest.useRealTimers();
    }
  });
  it('moves value once, rejects stale transfers and isolates retail checkout from the back bar', async () => {
    const { product } = await receivedStock();
    const productId = product.id;
    const detail = () => app.get(ValuationService).detail(productId);
    const path = 'stock/transfers';
    const transfer = {
      productId,
      revision: (await detail()).revision,
      requestId: randomUUID(),
      direction: 'TO_INTERNAL',
      factor: '250',
      internalUnit: 'ml',
      quantity: '1.5',
      reason: 'Treatment station',
      confirmed: true,
    };
    for (role of ['STYLIST', 'MANAGER', 'RECEPTIONIST'])
      await post(path, transfer).expect(403);
    role = 'OWNER';
    await call(path, 'post', false).send(transfer).expect(403);
    await post(path, {
      ...transfer,
      quantity: '0.001',
      factor: '250.123',
    }).expect(400);
    await post(path, { ...transfer, quantity: '3' }).expect(409);
    const results = await Promise.all([
      post(path, transfer),
      post(path, { ...transfer, requestId: randomUUID() }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const winner = results.find((r) => r.status === 201)!.body as {
      id: string;
    };
    await post(path, { ...transfer, requestId: winner.id }).expect(201);
    const db = prisma.client;
    expect(
      await db.stockMovement.count({ where: { transferId: winner.id } }),
    ).toBe(2);
    expect(await db.auditEvent.count({ where: { targetId: winner.id } })).toBe(
      1,
    );
    const after = await detail();
    expect(after).toMatchObject({
      quantity: '0.500',
      value: '25.000000',
      internal: { quantity: '375.000', unit: 'ml', value: '75.000000' },
    });
    expect(
      await app.get(StockService).movements({ productId, page: 1 }),
    ).toMatchObject({
      onHand: '0.500',
      items: expect.arrayContaining([
        expect.objectContaining({ kind: 'TRANSFER', unit: 'bottle' }),
      ]) as unknown,
    });
    const checkout = app.get(CheckoutService),
      draft = await checkout.create(randomUUID(), owner);
    const { revision } = await checkout.addLine(
      draft.id,
      {
        kind: 'product',
        requestId: randomUUID(),
        quantity: '1',
        staffId: null,
        itemId: productId,
        revision: draft.revision,
        unitPrice: null,
      },
      { id: owner, role: 'OWNER', email: 'owner@example.test' },
    );
    const payment = {
      revision,
      payments: [{ method: 'CASH', amount: '100', cashTendered: '100' }],
    };
    await post('sales/' + draft.id + '/post', payment).expect(409);
    const back = {
      ...transfer,
      revision: after.revision,
      direction: 'TO_RETAIL',
      requestId: randomUUID(),
    };
    await post(path, { ...back, factor: '200' }).expect(409);
    await post(path, { ...back, quantity: '2' }).expect(409);
    await post(path, back).expect(201);
    expect(await detail()).toMatchObject({
      quantity: '2.000',
      value: '100.000000',
      internal: { quantity: '0.000', value: '0.000000' },
    });
    await post('sales/' + draft.id + '/post', payment).expect(200);
  });
  it('rolls back both legs when transfer auditing fails', async () => {
    const { product } = await receivedStock(),
      db = prisma.client;
    const detail = () => app.get(ValuationService).detail(product.id);
    const body = {
      productId: product.id,
      revision: (await detail()).revision,
      direction: 'TO_INTERNAL',
      factor: '1',
      internalUnit: 'bottle',
      quantity: '2',
      reason: 'Move bottles',
      confirmed: true,
    };
    await db.$executeRawUnsafe(
      "ALTER TABLE audit_events ADD CONSTRAINT fail_transfer CHECK(action <> 'stock.transfer') NOT VALID",
    );
    try {
      await post('stock/transfers', body).expect(503);
    } finally {
      await db.$executeRawUnsafe(
        'ALTER TABLE audit_events DROP CONSTRAINT fail_transfer',
      );
    }
    expect(await detail()).toMatchObject({
      quantity: '2.000',
      transfers: [],
      internal: { quantity: '0.000' },
    });
    await post('stock/transfers', body).expect(201);
    expect(await detail()).toMatchObject({
      quantity: '0.000',
      internal: { quantity: '2.000', unit: 'bottle', value: '100.000000' },
    });
  });

  it('keeps split report pages disjoint and totals stable across a later sale', async () => {
    async function sell() {
      const { id, revision } = await create();
      await post('sales/' + id + '/post', {
        revision,
        payments: [{ method: 'CASH', amount: '200', cashTendered: '200' }],
      }).expect(200);
    }
    for (let i = 0; i < 21; i++) await sell();
    const url = 'reports/sales?method=CASH';
    type Page = {
      cutoff: string;
      expected: string;
      hasNext: boolean;
      items: { saleId: string; reversalId: string | null }[];
    };
    const missing = await call('reports/profit?scope=day', 'get').expect(200);
    const result = missing.body as {
      sections: { rows: string[][] }[];
      warnings: string[];
    };
    expect(result.warnings.join(' ')).toContain('lack cost evidence');
    expect(result.sections[0].rows).toContainEqual([
      'Gross profit',
      'Incomplete',
    ]);
    expect(
      result.sections[1].rows.some(
        (line) => line[0] === 'Service' && line[6] === 'Incomplete',
      ),
    ).toBe(true);
    const first = (await call(url, 'get').expect(200)).body as Page;
    expect(first.items).toHaveLength(20);
    expect(first.hasNext).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await sell();
    const next = (
      await call(
        url + '&page=2&cutoff=' + encodeURIComponent(first.cutoff),
        'get',
      ).expect(200)
    ).body as Page;
    expect(next.expected).toBe(first.expected);
    expect(next.items.length).toBeGreaterThan(0);
    const rows = first.items.concat(next.items);
    const download =
      'reports/sales/export?method=CASH&cutoff=' +
      encodeURIComponent(first.cutoff) +
      '&format=';
    await call(download + 'xlsx', 'post', false).expect(403);
    await call(download + 'csv', 'post').expect(400);
    for (const format of ['pdf', 'xlsx']) {
      await call(download + format, 'post')
        .expect(201)
        .expect('Cache-Control', 'private, no-store')
        .expect('Content-Disposition', new RegExp('attachment.*' + format));
    }
    const exports = await prisma.client.auditEvent.findMany({
      where: { action: 'report.sales_export', actorUserId: owner },
    });
    expect(exports).toHaveLength(2);
    for (const entry of exports)
      expect(entry.changes).toMatchObject({
        method: 'CASH',
        rows: rows.length,
        cutoff: first.cutoff,
      });

    expect(new Set(rows.map((x) => x.reversalId ?? x.saleId)).size).toBe(
      rows.length,
    );
  }, 30000);
  it('posts recipe quantities once, protects overrides, records waste and keeps materials consumed after a void', async () => {
    const { product } = await receivedStock();
    const productId = product.id;
    const detail = () => app.get(ValuationService).detail(productId);
    await make('stock/transfers', {
      productId,
      revision: (await detail()).revision,
      direction: 'TO_INTERNAL',
      factor: '250',
      internalUnit: 'ml',
      quantity: '1',
      reason: 'Recipe fixture',
      confirmed: true,
    });
    const recipe = {
      requestId: randomUUID(),
      serviceId: service,
      productId,
      quantity: '15.125',
      effectiveOn: today,
      reason: 'Standard usage',
      confirmed: true,
    };
    role = 'MANAGER';
    await post('stock/recipes', recipe).expect(403);
    await call('stock/recipes', 'get').expect(403);
    role = 'OWNER';
    await post('stock/recipes', {
      ...recipe,
      effectiveOn: '2020-01-01',
    }).expect(400);
    await post('stock/recipes', recipe).expect(201);
    await post('stock/recipes', recipe).expect(201);
    await post('stock/recipes', { ...recipe, quantity: '2' }).expect(409);
    await make('stock/recipes', {
      ...recipe,
      requestId: randomUUID(),
      quantity: '500',
      effectiveOn: '2099-01-01',
    });
    const { id, revision, line } = await create();
    const path = 'sales/' + id;
    const pay = {
      requestId: randomUUID(),
      revision,
      payments: [{ method: 'CASH', amount: '200', cashTendered: '200' }],
    };
    const override = {
      ingredientId: recipe.requestId,
      lineId: line.requestId,
      quantity: '35',
      reason: 'Extra length',
    };
    expect(
      (await call('stock/recipes?saleId=' + id, 'get').expect(200)).body,
    ).toMatchObject({ usage: [{ standard: '30.250', unit: 'ml' }] });
    role = 'MANAGER';
    await post(path + '/post', { ...pay, materials: [override] }).expect(403);
    role = 'OWNER';
    await post(path + '/post', {
      ...pay,
      materials: [{ ...override, quantity: '251' }],
    }).expect(409);
    expect(await prisma.client.payment.count({ where: { saleId: id } })).toBe(
      0,
    );
    await Promise.all(
      [1, 2].map(() =>
        post(path + '/post', { ...pay, materials: [override] }).expect(200),
      ),
    );
    expect((await detail()).internal).toMatchObject({
      quantity: '215.000',
      value: '43.000000',
    });
    const correction = {
      kind: 'VOID',
      lines: [
        { lineId: line.requestId, quantity: '2', disposition: 'SERVICE' },
      ],
    };
    const preview = await call(path + '/reversals/preview', 'post')
      .send(correction)
      .expect(200);
    const payments = (
      await prisma.client.payment.findMany({ where: { saleId: id } })
    ).map((p) => ({
      paymentId: p.id,
      amount: p.amount.toFixed(2),
      reference: p.method === 'CASH' ? undefined : 'VOID-01',
    }));
    await post(path + '/reversals', {
      ...correction,
      revision: (preview.body as { preview: { revision: string } }).preview
        .revision,
      reason: 'Wrong sale',
      confirmed: true,
      payments,
    }).expect(201);

    expect((await detail()).internal.quantity).toBe('215.000');
    const second = await create();
    await post('sales/' + second.id + '/post', {
      ...pay,
      requestId: randomUUID(),
      revision: second.revision,
    }).expect(200);
    expect((await detail()).internal.quantity).toBe('184.750');
    const waste = {
      requestId: randomUUID(),
      productId,
      quantity: '4.750',
      reason: 'Spilled liquid',
      confirmed: true,
    };
    await post('stock/waste', waste).expect(201);
    await post('stock/waste', waste).expect(201);
    expect((await detail()).internal).toMatchObject({
      quantity: '180.000',
      value: '36.000000',
    });
    expect((await call('stock/recipes', 'get').expect(200)).body).toMatchObject(
      {
        entries: [
          { actual: '4.750' },
          { standard: '30.250', actual: '30.250' },
          { standard: '30.250', actual: '35.000', reason: 'Extra length' },
        ],
      },
    );

    const other = (await receivedStock()).product;
    const otherStock = () => app.get(ValuationService).detail(other.id);
    await make('stock/transfers', {
      productId: other.id,
      revision: (await otherStock()).revision,
      direction: 'TO_INTERNAL',
      factor: '100',
      internalUnit: 'ml',
      quantity: '1',
      reason: 'Second ingredient',
      confirmed: true,
    });
    const next = {
      ...recipe,
      requestId: randomUUID(),
      productId: other.id,
      quantity: '51',
    };
    await make('stock/recipes', next);
    const third = await create();
    const url = 'sales/' + third.id + '/post';
    const payment = {
      ...pay,
      requestId: randomUUID(),
      revision: third.revision,
    };
    await post(url, payment).expect(409);
    expect((await detail()).internal.quantity).toBe('180.000');
    await make('stock/recipes', {
      ...next,
      requestId: randomUUID(),
      quantity: '12.375',
    });
    await post(url, {
      ...payment,
      materials: [
        {
          ...override,
          lineId: third.line.requestId,
          ingredientId: next.requestId,
        },
      ],
    }).expect(409);
    await post(url, payment).expect(200);
    expect((await otherStock()).internal.quantity).toBe('75.250');
    expect((await detail()).internal.quantity).toBe('149.750');
    await make('stock/recipes', {
      ...next,
      requestId: randomUUID(),
      quantity: '0',
    });
    const fourth = await create();
    expect(
      (await call('stock/recipes?saleId=' + fourth.id, 'get')).body,
    ).toMatchObject({ usage: [{ ingredientId: recipe.requestId }] });
  });

  it('reconciles internal counts once with separate revisions and retail balances', async () => {
    const { product } = await receivedStock(),
      productId = product.id;
    const detail = () => app.get(ValuationService).detail(productId);
    await make('stock/transfers', {
      productId,
      revision: (await detail()).revision,
      direction: 'TO_INTERNAL',
      factor: '250',
      internalUnit: 'ml',
      quantity: '1',
      reason: 'Count fixture',
      confirmed: true,
    });
    const start = await detail();
    const path = 'stock/internal-counts';
    const body = {
      productId,
      revision: start.internal.revision,
      reason: 'Measured volume',
      countedQuantity: '225.500',
      requestId: randomUUID(),
    };
    role = 'MANAGER';
    await post(path, body).expect(403);
    role = 'OWNER';
    await post(path, { ...body, revision: start.revision }).expect(409);
    await post(path, body).expect(201);
    await post(path, body).expect(201);
    await post(path, { ...body, requestId: randomUUID() }).expect(409);
    const after = await detail();
    expect(after).toMatchObject({
      revision: start.revision,
      quantity: '1.000',
      internal: { quantity: '225.500', value: '45.100000' },
      changes: [{ unit: 'ml', variance: '-24.500' }],
    });
    const gain = {
      ...body,
      revision: after.internal.revision,
      requestId: randomUUID(),
      countedQuantity: '230',
    };
    await post(path, gain).expect(400);
    await post(path, { ...gain, unitCost: '0.20' }).expect(201);
    const final = await detail();
    expect(final.internal.value).toBe('46.000000');
    await post(path, {
      ...gain,
      requestId: randomUUID(),
      revision: final.internal.revision,
    }).expect(201);
    expect((await detail()).internal.revision).not.toBe(
      final.internal.revision,
    );
  });

  it('returns the specified receipt lot once and credits only its invoice', async () => {
    const { product, receipt, supplier } = await receivedStock();
    const path = 'suppliers/' + supplier.id + '/payables';
    const invoice = await make(path, {
      receiptId: receipt,
      reference: 'INV-RT',
      amount: '100',
      confirmed: true,
      issuedOn: today,
      dueOn: today,
    });
    const extra = await datedReceipt(product.id, supplier.id);
    await call(extra.path + '/post', 'post')
      .send({ revision: extra.revision })
      .expect(200);
    const ledger = async () =>
      (await call(path, 'get').expect(200)).body as {
        invoices: { returnLines: { id: string }[] }[];
      };
    const url = path + '/' + invoice + '/settlements';
    const body = {
      requestId: randomUUID(),
      confirmed: true,
      reference: 'RT-1',
      kind: 'CREDIT',
      amount: '62.50',
      returnLineId: (await ledger()).invoices[0].returnLines[0].id,
      returnQuantity: '1.250',
      returnReason: 'Supplier recall',
      appliedOn: today,
    };
    role = 'MANAGER';
    await post(url, body).expect(403);
    role = 'OWNER';
    await post(url, { ...body, returnLineId: randomUUID() }).expect(400);
    await post(url, { ...body, amount: '60' }).expect(400);
    await post(url, { ...body, returnQuantity: '3' }).expect(409);
    await Promise.all([1, 2].map(() => post(url, body).expect(201)));
    await post(url, {
      ...body,
      requestId: randomUUID(),
      amount: '25',
      returnQuantity: '0.5',
    }).expect(409);
    expect(await ledger()).toMatchObject({
      totals: { credits: '62.50', outstanding: '37.50' },
    });
    const stock = app.get(StockService);
    expect(
      await stock.movements({ productId: product.id, page: 1 }),
    ).toMatchObject({
      onHand: '1.750',
      items: expect.arrayContaining([
        expect.objectContaining({
          kind: 'SUPPLIER_RETURN',
          receiptId: receipt,
          quantity: '-1.250',
        }),
      ]) as unknown,
    });
    expect(
      (await stock.batches({ page: 1, filter: 'ALL', search: product.sku }))
        .items,
    ).toMatchObject([
      { lotNumber: 'First', quantity: '1.000' },
      { lotNumber: null, quantity: '0.750' },
    ]);
  });

  it('replaces or reverses payments once, preserving credit notes and rolling back invalid replacements', async () => {
    const { supplier, receipt } = await receivedStock();
    const path = 'suppliers/' + supplier.id + '/payables';
    const invoice = await make(path, {
      reference: 'INV-CP',
      amount: '100',
      confirmed: true,
      receiptId: receipt,
      issuedOn: today,
      dueOn: today,
    });
    const url = path + '/' + invoice + '/settlements';
    const credit = {
      requestId: randomUUID(),
      kind: 'CREDIT',
      reference: 'CR-CP',
      amount: '10',
      appliedOn: today,
      confirmed: true,
    };
    await post(url, credit).expect(201);
    const payment = {
      ...credit,
      requestId: randomUUID(),
      kind: 'PAYMENT',
      method: 'CASH',
      reference: 'PM-1',
      amount: '90',
    };
    await post(url, payment).expect(201);
    const reverse = {
      requestId: randomUUID(),
      paymentId: payment.requestId,
      reason: 'Entered twice',
      kind: 'REVERSE',
      confirmed: true,
    };
    role = 'MANAGER';
    await post(url, reverse).expect(403);
    role = 'OWNER';
    await call(url, 'post', false).send(reverse).expect(403);
    await post(url, { ...reverse, paymentId: credit.requestId }).expect(404);
    await post(url, { ...reverse, reason: '' }).expect(400);
    const replace = { ...payment, ...reverse, kind: 'REPLACE', amount: '65' };
    await post(url, { ...replace, amount: '91' }).expect(409);
    expect((await call(path, 'get')).body).toMatchObject({
      totals: { paid: '90.00', outstanding: '0.00' },
    });
    await Promise.all([1, 2].map(() => post(url, replace).expect(201)));
    expect((await call(path, 'get')).body).toMatchObject({
      totals: { paid: '65.00', credits: '10.00', outstanding: '25.00' },
      invoices: [
        {
          balance: '25.00',
          settlements: expect.arrayContaining([
            expect.objectContaining({
              id: payment.requestId,
              correction: expect.objectContaining({
                replacementId: replace.requestId,
              }) as unknown,
            }),
          ]) as unknown,
        },
      ],
    });
    await post(url, { ...reverse, requestId: randomUUID() }).expect(409);
    const undo = {
      ...reverse,
      requestId: randomUUID(),
      paymentId: replace.requestId,
    };
    const res = await Promise.all([
      post(url, undo),
      post(url, { ...undo, requestId: randomUUID() }),
    ]);
    expect(res.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await call(path, 'get')).body).toMatchObject({
      totals: { paid: '0.00', credits: '10.00', outstanding: '90.00' },
    });
  });

  it('splits and reverses one external payment atomically across invoices', async () => {
    const { supplier, product, receipt } = await receivedStock();
    const path = 'suppliers/' + supplier.id + '/payables';
    const approve = (receiptId: string, amount: string) =>
      make(path, {
        receiptId,
        amount,
        reference: 'INV-' + receiptId.replaceAll('-', 'X'),
        issuedOn: today,
        dueOn: today,
        confirmed: true,
      });
    const a = await approve(receipt, '100');
    const extra = await datedReceipt(product.id, supplier.id);
    await call(extra.path + '/post', 'post')
      .send({ revision: extra.revision })
      .expect(200);
    const b = await approve(extra.path.split('/')[1], '50');
    const url = path + '/payments';
    const first = { invoiceId: a, amount: '100' },
      second = { invoiceId: b, amount: '25.25' };
    const body = {
      requestId: randomUUID(),
      confirmed: true,
      method: 'BANK_TRANSFER',
      reference: 'SPLIT001',
      amount: '125.25',
      appliedOn: today,
      allocations: [first, second],
    };
    role = 'MANAGER';
    await post(url, body).expect(403);
    role = 'OWNER';
    await call(url, 'post', false).send(body).expect(403);
    await post(url, { ...body, amount: '125' }).expect(400);
    await post(url, {
      ...body,
      allocations: [first, { ...second, invoiceId: a }],
    }).expect(400);
    await post(url, {
      ...body,
      allocations: [first, { ...second, invoiceId: randomUUID() }],
    }).expect(404);
    await post(url, {
      ...body,
      amount: '151',
      allocations: [first, { ...second, amount: '51' }],
    }).expect(409);
    const view = async () =>
      (await call(path, 'get').expect(200)).body as {
        invoices: { id: string; settlements: { id: string }[] }[];
      };
    expect(await view()).toMatchObject({
      totals: { paid: '0.00', outstanding: '150.00' },
    });
    await Promise.all([
      post(url, body).expect(201),
      post(url, { ...body, allocations: [second, first] }).expect(201),
    ]);
    const state = await view();
    expect(state).toMatchObject({
      totals: { paid: '125.25', outstanding: '24.75' },
    });
    expect(state.invoices.find((i) => i.id === a)).toMatchObject({
      status: 'SETTLED',
      settlements: [{ groupId: body.requestId, groupTotal: '125.25' }],
    });
    const one = state.invoices[0];
    const undo = {
      confirmed: true,
      reason: 'Cancelled bank payment',
      requestId: randomUUID(),
    };
    await post(path + '/' + one.id + '/settlements', {
      ...undo,
      kind: 'REVERSE',
      paymentId: one.settlements[0].id,
    }).expect(400);
    await post(url, { ...body, requestId: randomUUID() }).expect(409);
    const reverse = url + '/' + body.requestId + '/reverse';
    await post(reverse, undo).expect(201);
    await post(reverse, undo).expect(201);
    await post(reverse, { ...undo, requestId: randomUUID() }).expect(409);
    expect(await view()).toMatchObject({
      totals: { paid: '0.00', outstanding: '150.00' },
    });
  });

  it('exchanges advance credit, preserves original earning rates, restores rewards and prevents concurrent double spend', async () => {
    role = 'OWNER';
    const { id: customerId } = await prisma.client.customer.create({
      data: { displayName: 'Rewards fixture' },
    });
    const path = 'customers/' + customerId,
      url = path + '/rewards';
    const history = async () =>
      (await call(url, 'get').expect(200)).body as {
        points: string;
        available: string;
        vouchers: { remaining: string }[];
      };
    const publish = (threshold: string) =>
      post(url, { operation: 'policy', threshold, confirmed: true });
    const issue = {
      requestId: randomUUID(),
      operation: 'issue',
      amount: '150',
      expiresOn: today,
      confirmed: true,
    };
    role = 'RECEPTIONIST';
    await post(url, issue).expect(403);
    await call(url, 'get').expect(403);
    role = 'OWNER';
    await post(url, issue).expect(409);
    await post(path + '/advances', {
      kind: 'RECEIVE',
      amount: '150',
      confirmed: true,
      method: 'CASH',
      reason: 'Gift purchase',
    }).expect(201);
    await post(url, { ...issue, expiresOn: '2020-01-01' }).expect(409);
    const gift = (await post(url, issue).expect(201)).body as {
      code: string;
      id: string;
    };
    expect(gift.code).toMatch(/^[A-F0-9]{32}$/);
    expect((await post(url, issue).expect(201)).body).toEqual({
      id: gift.id,
      replayed: true,
    });
    expect(JSON.stringify(await history())).not.toContain(gift.code);
    expect(await history()).toMatchObject({
      available: '0.00',
      vouchers: [{ remaining: '150.00' }],
    });
    await publish('1').expect(201);
    const prepare = async () => {
      const d = await create('1');
      const next = await app
        .get(CheckoutService)
        .changeCustomer(d.id, { customerId, revision: d.revision });
      return {
        path: 'sales/' + d.id,
        lineId: d.line.requestId,
        revision: next.revision,
      };
    };
    const voucher = { code: gift.code, amount: '100' };
    const drafts = await Promise.all([prepare(), prepare()]);
    const use = (d: (typeof drafts)[number]) =>
      post(d.path + '/post', { revision: d.revision, payments: [], voucher });
    const results = await Promise.all(drafts.map(use));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const winner = drafts[results.findIndex((r) => r.status === 200)];
    expect(await history()).toMatchObject({
      points: '100',
      vouchers: [{ remaining: '50.00' }],
    });
    expect((await call(winner.path + '/receipt', 'get')).body).toMatchObject({
      earnedPoints: '100',
    });
    await publish('2').expect(201);
    const rewardDrafts = await Promise.all([prepare(), prepare()]);
    const spend = (d: (typeof drafts)[number]) =>
      post(d.path + '/post', {
        revision: d.revision,
        payments: [{ method: 'CASH', amount: '99' }],
        points: '100',
      });
    const pay = await Promise.all(rewardDrafts.map(spend));
    expect(pay.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await history()).toMatchObject({ points: '49' });
    const undo = async (d: typeof winner) => {
      const correction = {
        kind: 'VOID',
        lines: [{ lineId: d.lineId, quantity: '1', disposition: 'SERVICE' }],
      };
      const preview = (
        await call(d.path + '/reversals/preview', 'post')
          .send(correction)
          .expect(200)
      ).body as { preview: { revision: string } };
      const payments = (
        await prisma.client.payment.findMany({
          where: { saleId: d.path.slice(6) },
        })
      ).map((p) => ({ paymentId: p.id, amount: p.amount.toFixed(2) }));
      await post(d.path + '/reversals', {
        ...correction,
        payments,
        revision: preview.preview.revision,
        confirmed: true,
        reason: 'Test correction',
      }).expect(201);
    };
    await undo(winner);
    expect(await history()).toMatchObject({
      points: '-51',
      vouchers: [{ remaining: '150.00' }],
    });
    expect((await call(path + '/points', 'get')).body).toEqual({
      available: '0',
    });
    await undo(rewardDrafts[pay.findIndex((r) => r.status === 200)]);
    expect(await history()).toMatchObject({ points: '0' });
    await post(url, {
      operation: 'cancel',
      voucherId: gift.id,
      reason: 'Return unused funds',
      confirmed: true,
    }).expect(201);
    expect(await history()).toMatchObject({ available: '150.00' });
    await use(await prepare()).expect(409);
    await publish('0').expect(201);
  });
  it('serializes attendance, handles missed punches and protects reviewed months', async () => {
    const path = 'staff/' + staff + '/attendance';
    const base = { date: '2025-01-02', revision: 0, reason: 'Manual register' };
    role = 'STYLIST';
    await call(path, 'get').expect(403);
    await post(path, { ...base, action: 'LEAVE' }).expect(403);
    role = 'OWNER';
    const hours = { ...base, action: 'HALF', start: '08:00', end: '12:00' };
    await post(path, { ...hours, end: '07:00' }).expect(400);
    await post(path, hours).expect(201);
    await post(path, { ...base, revision: 1, action: 'LEAVE' }).expect(409);
    await post(path, {
      ...base,
      revision: 1,
      date: '2025-01-03',
      action: 'LEAVE',
    }).expect(201);
    await post(path, {
      ...base,
      revision: 2,
      action: 'CLOSED',
      confirmed: true,
    }).expect(201);
    await post(path, { ...base, revision: 3, action: 'CLEAR' }).expect(409);
    const result = await call(path + '?date=' + base.date, 'get').expect(200);
    expect(result.body).toMatchObject({
      closed: true,
      rows: [{ kind: 'HALF' }, { kind: 'LEAVE' }],
    });
    const punch = { date: today, revision: 3, action: 'IN' };
    const a = { ...punch, requestId: randomUUID() },
      b = { ...punch, requestId: randomUUID() };
    const pair = await Promise.all([post(path, a), post(path, b)]);
    expect(pair.map((r) => r.status).sort()).toEqual([201, 409]);
    await post(path, pair[0].status === 201 ? a : b).expect(201);
    await post(path, { ...punch, revision: 4 }).expect(409);
    await post(path, { ...punch, action: 'OUT', revision: 4 }).expect(201);
    await post(path, { ...punch, action: 'CLEAR', revision: 5 }).expect(400);
    await post(path, {
      ...punch,
      action: 'CLEAR',
      revision: 5,
      reason: 'Wrong staff',
    }).expect(201);
  });
  it('requires resolution of a past open shift before clocking in or closing', async () => {
    role = 'OWNER';
    const person = await prisma.client.staff.create({
      data: { employeeCode: 'PAST', displayName: 'Past shift' },
    });
    const path = 'staff/' + person.id + '/attendance';
    const date = '2025-02-04';
    await prisma.client.attendanceEvent.create({
      data: {
        id: randomUUID(),
        staffId: person.id,
        revision: 1,
        day: new Date(date),
        start: new Date(date + 'T08:00:00+05:30'),
        kind: 'OPEN',
        digest: 'fixture',
      },
    });
    const close = {
      date,
      revision: 1,
      reason: 'Reviewed',
      action: 'CLOSED',
      confirmed: true,
    };
    await post(path, close).expect(409);
    await post(path, { date: today, revision: 1, action: 'IN' }).expect(409);
    await post(path, {
      date,
      revision: 1,
      action: 'WORK',
      start: '08:00',
      end: '16:00',
      reason: 'Missed checkout',
    }).expect(201);
    await post(path, close).expect(409);
    await post(path, { ...close, revision: 2 }).expect(201);
    await post(path, { date: today, revision: 3, action: 'IN' }).expect(201);
  });
  it('keeps advances private, idempotent and capped under concurrent repayments', async () => {
    const path = 'staff/' + staff + '/debts';
    const advance = {
      kind: 'ADVANCE',
      amount: '250',
      day: today,
      reference: 'BANK-101',
      confirmed: true,
      requestId: randomUUID(),
    };
    role = 'MANAGER';
    await call(path, 'get').expect(403);
    await post(path, advance).expect(403);
    role = 'OWNER';
    const debtId = await make(path, advance);
    expect(await make(path, advance)).toBe(debtId);
    await post(path, { ...advance, amount: '300' }).expect(409);
    await post(path, { ...advance, requestId: randomUUID() }).expect(409);
    const repay = {
      kind: 'REPAY',
      day: today,
      debtId,
      amount: '200',
      balance: '250',
      confirmed: true,
    };
    await post(path, {
      ...repay,
      reference: 'BANK-102',
      amount: '250.01',
    }).expect(409);
    const results = await Promise.all(
      ['BANK-103', 'BANK-104'].map((reference) =>
        post(path, { ...repay, reference }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const result = await call(path, 'get').expect(200);
    expect(result.body).toMatchObject({
      advances: '50.00',
      items: [{ due: '50.00' }],
    });
  });
  it('allocates installment cents and prevents duplicate monthly deductions', async () => {
    role = 'OWNER';
    const path = 'staff/' + staff + '/debts';
    const loan = {
      kind: 'LOAN',
      amount: '100.01',
      day: '2025-12-10',
      period: '2025-12',
      months: 3,
      reference: 'BANK-201',
      confirmed: true,
    };
    await post(path, { ...loan, months: 0 }).expect(400);
    await post(path, { ...loan, period: '2025-11' }).expect(400);
    const debtId = await make(path, loan);
    const result = await call(path + '?month=2025-12', 'get').expect(200);
    const ledger = result.body as { loans: string; items: { id: string }[] };
    expect(ledger.loans).toBe('100.01');
    expect(ledger.items.find((item) => item.id === debtId)).toMatchObject({
      due: '33.34',
      schedule: [
        { month: '2025-12', amount: '33.34', remaining: '33.34' },
        { month: '2026-01', amount: '33.34', remaining: '33.34' },
        { month: '2026-02', amount: '33.33', remaining: '33.33' },
      ],
    });
    const pay = {
      kind: 'PAYROLL',
      amount: '20',
      day: '2025-12-31',
      period: '2025-12',
      debtId,
      balance: '100.01',
      reference: 'PAY-201',
      confirmed: true,
    };
    await post(path, { ...pay, amount: '33.35' }).expect(409);
    await post(path, pay).expect(201);
    await post(path, {
      ...pay,
      balance: '80.01',
      amount: '10',
      reference: 'PAY-202',
    }).expect(409);
    await post(path, {
      ...pay,
      balance: '80.01',
      amount: '46.68',
      day: '2026-01-31',
      period: '2026-01',
      reference: 'PAY-203',
    }).expect(201);
    const after = await call(path + '?month=2026-01', 'get').expect(200);
    expect(after.body).toMatchObject({ loans: '33.33' });
  });
  it('versions private draft payroll without settling debt or deducting employer costs', async () => {
    role = 'OWNER';
    const person = await prisma.client.staff.create({
      data: { employeeCode: 'DRAFT', displayName: 'Payroll QA' },
    });
    const prefix = 'staff/' + person.id,
      path = prefix + '/payroll',
      month = '2025-04';
    const values = {
      basic: '1000',
      allowances: '100',
      overtime: '50',
      noPay: '20',
      apit: '10',
      epfBase: '1000',
      etfBase: '1100',
      employeeRate: '5',
      employerRate: '10',
      etfRate: '2',
    };
    const input = { requestId: randomUUID(), month, revision: 0, values };
    await post(path, input).expect(409);
    await post(prefix + '/attendance', {
      action: 'CLOSED',
      revision: 0,
      date: month + '-01',
      confirmed: true,
      reason: 'Reviewed',
    }).expect(201);
    await post(prefix + '/debts', {
      kind: 'ADVANCE',
      day: month + '-02',
      amount: '100',
      reference: 'DRAFT-BANK',
      confirmed: true,
    }).expect(201);
    await post(path, {
      ...input,
      values: { ...values, employeeRate: '101' },
    }).expect(400);
    await post(path, { ...input, values: { ...values, noPay: '9999' } }).expect(
      400,
    );
    const id = await make(path, input);
    expect(await make(path, input)).toBe(id);
    await post(path, { ...input, requestId: randomUUID() }).expect(409);
    const result = await call(path + '?month=' + month, 'get').expect(200);
    const draft = result.body as {
      latest: { snapshot: { lines: string[][] } };
    };
    expect(Object.fromEntries(draft.latest.snapshot.lines)).toMatchObject({
      'Gross earnings': '1150.00',
      'Net pay': '970.00',
      'Employer cost': '1252.00',
      'Employer ETF': '22.00',
      'Salary advances': '100.00',
    });
    await post(path, {
      month,
      revision: 1,
      values: { ...values, basic: '1200' },
    }).expect(201);
    const debts = await call(prefix + '/debts', 'get').expect(200);
    expect(debts.body).toMatchObject({ advances: '100.00' });
    const url = path + '/' + id + '/pdf';
    await call(url, 'post')
      .expect('Content-Type', /pdf/)
      .expect('Cache-Control', /no-store/)
      .expect(201);
    await call('staff/' + staff + '/payroll/' + id + '/pdf', 'post').expect(
      404,
    );
    role = 'MANAGER';
    await call(path, 'get').expect(403);
    await post(path, input).expect(403);
    await call(url, 'post').expect(403);
    role = 'OWNER';
  });
  it('rechecks approval, settles once, restores unpaid deductions and locks payment', async () => {
    role = 'OWNER';
    const person = await prisma.client.staff.create({
      data: { employeeCode: 'APPROVE', displayName: 'Payroll test' },
    });
    const prefix = 'staff/' + person.id,
      path = prefix + '/payroll',
      month = '2025-05';
    const values = {
      basic: '1000',
      allowances: '100',
      overtime: '50',
      noPay: '20',
      apit: '10',
      epfBase: '1000',
      etfBase: '1100',
      employeeRate: '5',
      employerRate: '10',
      etfRate: '2',
    };
    await post(prefix + '/attendance', {
      action: 'CLOSED',
      revision: 0,
      date: month + '-01',
      confirmed: true,
      reason: 'Checked',
    }).expect(201);
    const createDraft = (revision: number) =>
      make(path, { month, revision, values });
    const stale = await createDraft(0);
    const debtId = await make(prefix + '/debts', {
      kind: 'ADVANCE',
      day: month + '-02',
      amount: '100',
      reference: 'APPROVE-1',
      confirmed: true,
    });
    const action = (id: string) => path + '/' + id + '/action';
    const approve = { action: 'APPROVED', verified: true, confirmed: true };
    await post(action(stale), approve).expect(409);
    const draft = await createDraft(1);
    await post(action(stale), approve).expect(409);
    await post(action(draft), { ...approve, verified: false }).expect(400);
    role = 'MANAGER';
    await post(action(draft), approve).expect(403);
    role = 'OWNER';
    const pair = await Promise.all([
      post(action(draft), approve),
      post(action(draft), approve),
    ]);
    expect(pair.map((r) => r.status).sort()).toEqual([201, 409]);
    const check = async (advances: string) => {
      const response = await call(prefix + '/debts', 'get').expect(200);
      expect(response.body).toMatchObject({ advances });
    };
    await check('0.00');
    await post(path, { month, revision: 2, values }).expect(409);
    const reverse = {
      action: 'REVERSED',
      confirmed: true,
      reason: 'Incorrect allowance',
    };
    await post(action(draft), reverse).expect(201);
    await check('100.00');
    await post(action(draft), approve).expect(409);
    const replacement = await createDraft(2);
    const requestId = randomUUID();
    await post(action(replacement), { ...approve, requestId }).expect(201);
    await post(action(replacement), { ...approve, requestId }).expect(201);
    await check('0.00');
    await post(prefix + '/debts', {
      kind: 'PAYROLL',
      period: month,
      day: today,
      debtId,
      amount: '10',
      balance: '100',
      reference: 'DUP-101',
      confirmed: true,
    }).expect(409);
    const payment = {
      action: 'PAID',
      amount: '970',
      reference: 'SAL-001',
      confirmed: true,
    };
    await post(action(replacement), { ...payment, amount: '971' }).expect(409);
    await post(action(replacement), payment).expect(201);
    await post(action(replacement), payment).expect(409);
    await post(action(replacement), reverse).expect(409);
    const issueSlip = () =>
      call('documents/payslip/manage', 'post').send({
        action: 'issue',
        confirmed: true,
        id: replacement,
      });
    await issueSlip().expect(404);
    const employee = await prisma.client.user.create({
      data: {
        email: 'slip@example.test',
        passwordHash: 'fixture',
        role: 'STYLIST',
      },
    });
    await prisma.client.staff.update({
      where: { id: person.id },
      data: { userId: employee.id },
    });
    const slip = (await issueSlip().expect(201)).body as { token: string };
    const download = () =>
      call('documents/payslip/open', 'post').send(
        slip.token ? { token: slip.token } : {},
      );
    await download().expect(404);
    sessionActor = employee.id;
    role = 'STYLIST';
    try {
      await issueSlip().expect(403);
      const results = await Promise.all([download(), download()]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 404]);
      expect(results.find((r) => r.status === 201)?.type).toBe(
        'application/pdf',
      );
    } finally {
      sessionActor = owner;
      role = 'OWNER';
    }
    const totals = await call(
      path + '/contributions?month=' + month,
      'get',
    ).expect(200);
    expect(totals.body).toMatchObject({
      employee: '50.00',
      employer: '100.00',
      etf: '22.00',
    });
    const statement = await call(
      'reports/profit?date=' + month + '-01&scope=month',
      'get',
    ).expect(200);
    const operating = (statement.body as { sections: { rows: string[][] }[] })
      .sections[0].rows;
    expect(operating).toContainEqual(['Additional payroll cost', '1252.00']);
    expect(operating).toContainEqual(['Approved employer cost (1)', '1252.00']);
    const next = await call(path + '?month=2025-06', 'get').expect(200);
    expect(next.body).toMatchObject({
      defaults: { month, basic: '1000.00', allowances: '100.00' },
    });
  });
  it('versions salary terms by effective month and rejects stale replacements', async () => {
    role = 'OWNER';
    const person = await prisma.client.staff.create({
      data: { employeeCode: 'SALARY', displayName: 'Salary QA' },
    });
    const path = 'staff/' + person.id + '/payroll';
    const terms = {
      month: '2025-05',
      basic: '1250',
      allowances: '75',
      previous: null,
      confirmed: true,
    };
    const first = await make(path + '/salary', terms);
    await post(path + '/salary', terms).expect(409);
    await post(path + '/salary', {
      ...terms,
      previous: first,
      month: '2025-07',
      basic: '1450',
    }).expect(201);
    for (const [month, basic] of [
      ['2025-06', '1250.00'],
      ['2025-07', '1450.00'],
    ]) {
      const r = await call(path + '?month=' + month, 'get').expect(200);
      expect(r.body).toMatchObject({
        defaults: { basic, allowances: '75.00' },
      });
    }
    const before = await call(path + '?month=2025-04', 'get').expect(200);
    expect(before.body).toMatchObject({ defaults: null });
  });
  it('separates spoilage, damage and waste and counts unchanged stock once per location', async () => {
    role = 'OWNER';
    const { product } = await receivedStock();
    const productId = product.id,
      reason = 'QA audit';
    const detail = () => app.get(ValuationService).detail(productId);
    const change = {
      productId,
      reason,
      kind: 'SPOILAGE',
      quantity: '0.25',
      requestId: randomUUID(),
      revision: (await detail()).revision,
    };
    const audit = 'stock/audit?month=' + today.slice(0, 7);
    role = 'MANAGER';
    await call(audit, 'get').expect(403);
    await post('stock/adjustments', change).expect(403);
    role = 'OWNER';
    await call('stock/audit?month=2025-13', 'get').expect(400);
    await post('stock/adjustments', change).expect(201);
    await post('stock/adjustments', change).expect(201);
    await post('stock/adjustments', {
      ...change,
      requestId: randomUUID(),
    }).expect(409);
    await post('stock/adjustments', {
      productId,
      reason,
      kind: 'WASTE',
      quantity: '0.25',
      revision: (await detail()).revision,
    }).expect(201);
    await post('stock/transfers', {
      productId,
      revision: (await detail()).revision,
      direction: 'TO_INTERNAL',
      factor: '100',
      internalUnit: 'ml',
      quantity: '1',
      reason,
      confirmed: true,
    }).expect(201);
    const back = async (kind: string, quantity: string) =>
      post('stock/internal-adjustments', {
        productId,
        reason,
        kind,
        quantity,
        revision: (await detail()).internal.revision,
      });
    expect((await back('GAIN', '1')).status).toBe(409);
    expect((await back('SPOILAGE', '101')).status).toBe(409);
    expect((await back('SPOILAGE', '10')).status).toBe(201);
    expect((await back('DAMAGE', '5')).status).toBe(201);
    const report = async () => {
      const result = await call(audit, 'get').expect(200);
      return result.body as {
        checked: number;
        entries: {
          productId: string;
          kind: string;
          variance: string;
          cost: string;
        }[];
      };
    };
    const before = await report();
    for (let n = 0; n < 2; n++)
      await post('stock/internal-counts', {
        productId,
        reason,
        countedQuantity: '85',
        revision: (await detail()).internal.revision,
      }).expect(201);
    const after = await report();
    expect(after.checked).toBe(before.checked + 1);
    const entries = after.entries.filter((e) => e.productId === productId);
    expect(entries.filter((e) => e.kind === 'COUNT')).toHaveLength(2);
    expect(
      entries
        .filter((e) => e.kind === 'SPOILAGE')
        .map((e) => Number(e.cost))
        .sort(),
    ).toEqual([-12.5, -5]);
    expect(entries.find((e) => e.kind === 'DAMAGE')?.variance).toBe('-5.000');
    expect(entries.find((e) => e.kind === 'WASTE')?.variance).toBe('-0.250');
  });

  it('restricts expense submissions and serializes review without moving cash twice', async () => {
    role = 'OWNER';
    const db = prisma.client;
    const person = await db.user.create({
      data: {
        email: 'entry@example.test',
        role: 'RECEPTIONIST',
        passwordHash: 'test',
      },
    });
    const categoryId = await make('expense-categories', { name: 'Tea test' });
    const grant = 'expense-entry/' + person.id;
    const submission = { ...cash, categoryId, requestId: randomUUID() };
    const signIn = (enabled: boolean) => {
      role = 'RECEPTIONIST';
      sessionActor = person.id;
      expenseEntry = enabled;
    };
    const asOwner = () => {
      role = 'OWNER';
      sessionActor = owner;
      expenseEntry = false;
    };
    signIn(false);
    await post('me/expenses', submission).expect(403);
    asOwner();
    await post(grant, {
      enabled: true,
      version: person.updatedAt.toISOString(),
    }).expect(201);
    signIn(true);
    await call('expenses', 'get').expect(403);
    await call('expense-entry', 'get').expect(403);
    const picture = await sharp({
      create: { width: 4, height: 4, channels: 3, background: 'white' },
    })
      .png()
      .toBuffer();
    const upload = (file: Buffer) =>
      call('me/expenses', 'post')
        .field(submission)
        .attach('receipt', file, 'qa.png');
    await upload(Buffer.from('invalid')).expect(400);
    await upload(picture).expect(201);
    await upload(picture).expect(201);
    const id = submission.requestId,
      path = 'expenses/' + id;
    const rejected = await make('me/expenses', { ...cash, categoryId });
    await call(path + '/receipt', 'get').expect(403);
    await post(path + '/post', confirm).expect(403);
    const history = await call('me/expenses', 'get').expect(200);
    expect((history.body as { items: unknown[] }).items).toHaveLength(2);
    expect(JSON.stringify(history.body)).not.toContain('owner@example');
    asOwner();
    await call(path + '/receipt', 'get').expect(200);
    await call(path)
      .send({ ...submission, requestId: randomUUID(), revision: 1 })
      .expect(409);
    const pending = await call('expenses?status=PENDING', 'get').expect(200);
    expect(pending.body).toMatchObject({ postedTotal: '0.00' });
    const reject = { confirmed: true, revision: 1, reason: 'Incorrect amount' };
    await post('expenses/' + rejected + '/reject', reject).expect(201);
    await post('expenses/' + rejected + '/post', {
      ...confirm,
      source: 'OUTSIDE',
    }).expect(409);
    const approve = {
      ...confirm,
      source: 'UNASSIGNED',
      requestId: randomUUID(),
    };
    await post(path + '/post', approve).expect(201);
    await post(path + '/post', approve).expect(201);
    await post(path + '/reject', reject).expect(409);
    expect(await db.cashMovement.count({ where: { sourceId: id } })).toBe(1);
    expect(await db.cashMovement.count({ where: { sourceId: rejected } })).toBe(
      0,
    );
    signIn(true);
    const after = await call('me/expenses', 'get').expect(200);
    expect(JSON.stringify(after.body)).toContain('Incorrect amount');
    const race = await make('me/expenses', { ...cash, categoryId });
    asOwner();
    const pair = await Promise.all([
      post('expenses/' + race + '/post', { ...confirm, source: 'OUTSIDE' }),
      post('expenses/' + race + '/reject', reject),
    ]);
    expect(pair.map((r) => r.status).sort()).toEqual([201, 409]);
    const latest = await db.user.findUniqueOrThrow({
      where: { id: person.id },
    });
    await post(grant, {
      enabled: false,
      version: latest.updatedAt.toISOString(),
    }).expect(201);
    signIn(true);
    await post('me/expenses', { ...cash, categoryId }).expect(403);
    asOwner();
  });
  it('reconciles direct retail cost, posted expenses, stale exports and unknown margins', async () => {
    const url = 'reports/profit?scope=day&date=' + today;
    role = 'MANAGER';
    await call(url, 'get').expect(403);
    await call('reports/profit/export?format=xlsx', 'post').expect(403);
    role = 'OWNER';
    await call('reports/profit?scope=week', 'get').expect(400);
    const read = async (path = url) => {
      const r = (await call(path, 'get').expect(200)).body as {
        version: string;
        warnings: string[];
        sections: { rows: string[][] }[];
      };
      return {
        r,
        totals: Object.fromEntries(r.sections[0].rows) as Record<
          string,
          string
        >,
      };
    };
    const before = await read();
    const { product } = await receivedStock();
    const checkout = app.get(CheckoutService),
      sale = await checkout.create(randomUUID(), owner);
    const { revision } = await checkout.addLine(
      sale.id,
      {
        kind: 'product',
        requestId: randomUUID(),
        quantity: '1',
        staffId: null,
        itemId: product.id,
        revision: sale.revision,
        unitPrice: null,
      },
      { id: owner, role: 'OWNER', email: 'owner@example.test' },
    );
    await post('sales/' + sale.id + '/post', {
      revision,
      payments: [{ method: 'CASH', amount: '100', cashTendered: '100' }],
    }).expect(200);
    const categoryId = await make('expense-categories', {
      name: 'Profit check',
    });
    const expenseId = await make('expenses', { ...cash, categoryId });
    const interim = await read();
    expect(interim.totals['Operating expenses']).toEqual(
      before.totals['Operating expenses'],
    );
    await post('expenses/' + expenseId + '/post', {
      ...confirm,
      source: 'OUTSIDE',
    }).expect(201);
    const { r, totals } = await read();
    for (const [key, amount] of [
      ['Revenue excluding tax', 100],
      ['Known direct costs', 50],
      ['Operating expenses', 20.01],
    ] as const)
      expect(Number(totals[key]) - Number(before.totals[key])).toBeCloseTo(
        amount,
        6,
      );
    expect(r.sections[1].rows).toContainEqual([
      'Product',
      'Shampoo',
      '1.000',
      '100.00',
      '50.000000',
      '0.00',
      '50.000000',
    ]);
    const download =
      'reports/profit/export?scope=day&date=' + today + '&format=pdf&version=';
    await call(download + before.r.version, 'post').expect(409);
    await call(download + r.version, 'post', false).expect(403);
    await call(download + r.version, 'post')
      .expect(201)
      .expect('Cache-Control', /no-store/);
    const month = await read('reports/profit?date=' + today + '&scope=month');
    expect(month.totals['Operating profit']).toBe('Incomplete');
  });
  it('queues consented bookings once, suppresses stale reminders and simulates safe retries', async () => {
    role = 'OWNER';
    const db = prisma.client;
    const customer = await db.customer.create({
      data: {
        displayName: 'Synthetic',
        phone: '0771234567',
        normalizedPhone: '+94771234567',
      },
    });
    const path = 'customers/' + customer.id + '/messages';
    const config = {
      enabled: true,
      revision: 0,
      templates: defaults,
      confirmed: true,
    };
    const person = await db.staff.create({
      data: { displayName: 'QA notifications', employeeCode: 'MSG' },
    });
    const now = new Date();
    now.setUTCSeconds(0, 0);
    const at = (hours: number) => new Date(+now + hours * 3600000);
    const book = (hours: number) =>
      db.appointment.create({
        data: {
          requestId: randomUUID(),
          requestHash: 'b'.repeat(64),
          customerId: customer.id,
          createdByUserId: owner,
          source: 'PHONE',
          services: {
            create: {
              staffId: person.id,
              serviceId: service,
              serviceNameSnapshot: 'Cut',
              durationMinutes: 30,
              quotedPrice: '100',
              startsAt: at(hours),
              endsAt: at(hours + 0.5),
            },
          },
        },
      });
    const queue = (appointmentId: string) =>
      db.appointmentMessage.findMany({
        where: { appointmentId },
        orderBy: { due: 'asc' },
      });
    expect(await queue((await book(10)).id)).toHaveLength(0);
    await post('admin/messages', { ...config, templates: {} }).expect(400);
    await post('admin/messages', config).expect(201);
    expect(await queue((await book(11)).id)).toHaveLength(0);
    role = 'RECEPTIONIST';
    await call('admin/messages', 'get').expect(403);
    await post('admin/messages', config).expect(403);
    const consent = { revision: 0, channel: 'SMS', confirmed: true };
    await post(path, consent).expect(201);
    await post(path, consent).expect(409);
    const visit = await book(12);
    expect(await queue(visit.id)).toMatchObject([
      { kind: 'CONFIRMATION', channel: 'SMS' },
      { kind: 'REMINDER', due: at(10) },
    ]);
    const run = (date: Date) => db.$transaction((tx) => dispatch(tx, date));
    const pair = await Promise.all([run(at(1)), run(at(1))]);
    expect(pair.reduce((n, x) => n + x, 0)).toBe(1);
    expect(await run(new Date(+at(10) - 1))).toBe(0);
    expect(await run(at(10))).toBe(1);
    expect(await queue(visit.id)).toMatchObject([
      { status: 'SIMULATED', attempts: 1 },
      { status: 'SIMULATED', attempts: 1 },
    ]);
    const moved = await book(15);
    await db.$transaction(async (tx) => {
      await tx.appointmentService.updateMany({
        where: { appointmentId: moved.id },
        data: { startsAt: at(16), endsAt: at(16.5) },
      });
      await tx.appointment.update({
        where: { id: moved.id },
        data: { scheduleVersion: 1 },
      });
    });
    const changed = await queue(moved.id);
    expect(changed.filter((m) => m.status === 'SKIPPED')).toHaveLength(2);
    expect(changed.filter((m) => m.status === 'PENDING')).toMatchObject([
      { kind: 'RESCHEDULED' },
      { kind: 'REMINDER', due: at(14) },
    ]);
    await db.appointment.update({
      where: { id: moved.id },
      data: { status: 'CANCELLED' },
    });
    expect(
      (await queue(moved.id)).filter((m) => m.status === 'PENDING'),
    ).toMatchObject([{ kind: 'CANCELLED' }]);
    await db.$transaction((tx) =>
      dispatch(tx, at(1), () => Promise.reject(new Error('fixture'))),
    );
    expect(await run(at(1))).toBe(0);
    expect(await run(at(2))).toBe(1);
    const short = await book(1);
    expect(await queue(short.id)).toHaveLength(1);
    await post(path, { ...consent, revision: 1, channel: 'OFF' }).expect(201);
    expect(await queue(short.id)).toMatchObject([{ status: 'SKIPPED' }]);
    await post(path, { ...consent, revision: 2, channel: 'WHATSAPP' }).expect(
      201,
    );
    const arrival = await book(18);
    await db.appointment.update({
      where: { id: arrival.id },
      data: { status: 'ARRIVED' },
    });
    expect((await queue(arrival.id)).every((m) => m.status === 'SKIPPED')).toBe(
      true,
    );
    const failed = await book(19);
    for (const hour of [1, 2, 3, 4])
      await db.$transaction((tx) =>
        dispatch(tx, at(hour), () => Promise.reject(new Error('fixture'))),
      );
    expect(
      (await queue(failed.id)).find((m) => m.kind === 'CONFIRMATION'),
    ).toMatchObject({ status: 'FAILED', attempts: 4 });
    const last = await book(20);
    await db.customer.update({
      where: { id: customer.id },
      data: { normalizedPhone: '+94771234568', phone: '0771234568' },
    });
    expect(await queue(last.id)).toMatchObject([
      { channel: 'WHATSAPP', status: 'SKIPPED' },
      { status: 'SKIPPED' },
    ]);
    role = 'OWNER';
    const history = await call('admin/messages', 'get').expect(200);
    expect(JSON.stringify(history.body)).not.toContain('771234567');
    await post('admin/messages', {
      ...config,
      revision: 1,
      enabled: false,
    }).expect(201);
  });
  it('shares minimal receipts and enforces confirmation, rotation, expiry and revocation', async () => {
    const { id, revision } = await create();
    const manage = (action = 'issue', confirmed = true) =>
      call('documents/receipt/manage', 'post').send({ id, action, confirmed });
    const issue = async () =>
      ((await manage().expect(201)).body as { token: string }).token;
    const open = (secret: string) =>
      request(app.getHttpServer())
        .post('/api/v1/documents/receipt/open')
        .set('Origin', origin)
        .send({ token: secret });
    await manage().expect(404);
    await post('sales/' + id + '/post', {
      revision,
      payments: [{ method: 'CASH', amount: '200', cashTendered: '200' }],
    }).expect(200);
    await manage('issue', false).expect(400);
    const first = await issue();
    const secret = await issue();
    await open(first).expect(404);
    await open('x'.repeat(43)).expect(404);
    const r = await open(secret)
      .expect('Cache-Control', /no-store/)
      .expect(201);
    expect(r.body).toMatchObject({ total: '200.00', lines: [{ name: 'Cut' }] });
    expect(r.text).not.toMatch(/customer|staff|payments|cashier|"id"/i);
    await manage('revoke').expect(201);
    await open(secret).expect(404);
    const expired = await issue();
    await prisma.client.documentLink.updateMany({
      where: { resourceId: id },
      data: { expiresAt: new Date(0) },
    });
    await open(expired).expect(404);
    for (let n = 0; n < 120; n++) await open('wrong');
    await open('wrong').expect(429);
  });
});
