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
        FinanceController,
        PersonalDashboardController,
        CheckoutController,
        ReversalController,
      ],
      providers: [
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
              user: { id: owner, role, email: 'owner@example.test' },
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
  async function create() {
    role = 'OWNER';
    const checkout = app.get(CheckoutService);
    const draft = await checkout.create(randomUUID(), owner);
    const lineId = randomUUID();
    const line = {
      kind: 'service' as const,
      quantity: '2',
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
    for (role of ['MANAGER', 'RECEPTIONIST', 'STYLIST'])
      await call('dashboard', 'get').expect(403);
    await call('me/dashboard', 'get').expect(403);
    await prisma.client.staff.update({
      where: { id: staff },
      data: { userId: owner },
    });
    const other = await prisma.client.staff.create({
      data: { employeeCode: 'B', displayName: 'Other stylist' },
    });
    for (const staffId of [staff, other.id]) {
      await prisma.client.appointment.create({
        data: {
          requestId: randomUUID(),
          createdByUserId: owner,
          requestHash: 'a'.repeat(64),
          source: 'WALK_IN',
          services: {
            create: [8, 9].map((hour) => ({
              staffId,
              serviceId: service,
              serviceNameSnapshot: 'Cut',
              durationMinutes: 30,
              quotedPrice: '100',
              startsAt: new Date(today + 'T0' + hour + ':00:00Z'),
              endsAt: new Date(today + 'T0' + hour + ':30:00Z'),
            })),
          },
        },
      });
    }
    const self = await call('me/dashboard', 'get').expect(200);
    expect(self.body).toEqual({
      date: today,
      appointments: 1,
      services: 2,
      commission: '0.00',
    });
    role = 'OWNER';
    expect((await call('dashboard', 'get').expect(200)).body).toMatchObject({
      visits: { BOOKED: 2 },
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
    const db = prisma.client;
    const product = await db.product.create({
      data: {
        name: 'Shampoo',
        sku: 'SH01',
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
      await tx.$executeRaw`INSERT INTO goods_receipt_lines(id,receipt_id,line_number,product_id,location_id,quantity,unit_cost,selling_price_snapshot,product_name_snapshot,sku_snapshot,unit_snapshot)
      VALUES (${incoming}::uuid,${receipt}::uuid,1,${product.id}::uuid,${location.id}::uuid,2,50,100,'Shampoo','SH01','bottle')`;
      await tx.$executeRaw`UPDATE goods_receipts SET status='POSTED',receipt_number=nextval('goods_receipt_number_seq'),supplier_name_snapshot='Supplier',total_cost=100,posted_by_user_id=${owner}::uuid,posted_at=now(),posting_revision=updated_at WHERE id=${receipt}::uuid`;
      await tx.$executeRaw`INSERT INTO stock_movements(product_id,location_id,quantity_delta,value_delta,goods_receipt_line_id,actor_user_id,occurred_at) VALUES (${product.id}::uuid,${location.id}::uuid,2,100,${incoming}::uuid,${owner}::uuid,now())`;
    });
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
});
