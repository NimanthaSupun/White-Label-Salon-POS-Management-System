import { GradesController } from '../src/modules/commissions/grades.controller';
import { readReportPeriod } from '../src/modules/commissions/commissions.dto';
import ExcelJS from 'exceljs';
import { billAudit, auditFilters } from '../src/modules/finance/bill-audit';
import { auditSpreadsheet } from '../src/modules/finance/bill-audit-export';
import { salesReport, reportRange } from '../src/modules/finance/sales-report';
import { dashboard, period } from '../src/modules/finance/dashboard';
import { Prisma } from '../src/generated/prisma/client';
import { CommissionsController } from '../src/modules/commissions/commissions.controller';
import { CommissionsService } from '../src/modules/commissions/commissions.service';
import { salonClock } from '../src/modules/schedule-clock';
import { StockService } from '../src/modules/inventory/stock.service';
import { GoodsReceiptsService } from '../src/modules/inventory/goods-receipts.service';
import { ValuationService } from '../src/modules/inventory/valuation.service';
import { ValuationController } from '../src/modules/inventory/valuation.controller';
import { ReversalController } from '../src/modules/checkout/reversal.controller';
import { ReversalService } from '../src/modules/checkout/reversal.service';
import { TaxController } from '../src/modules/checkout/tax.controller';
// Run on a fresh migrated PostgreSQL database with DISCOUNT_TEST_DATABASE_URL.
// NODE_OPTIONS=--experimental-vm-modules pnpm exec jest --config test/jest-discounts.json --runInBand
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
import { CustomersController } from '../src/modules/customers/customers.controller';
import { CustomersService } from '../src/modules/customers/customers.service';
import { CheckoutController } from '../src/modules/checkout/checkout.controller';
import { CheckoutDiscountController } from '../src/modules/checkout/checkout-discount.controller';
import { CheckoutService } from '../src/modules/checkout/checkout.service';
import { SalePostingService } from '../src/modules/checkout/sale-posting.service';

describe('Discounted draft transactions', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const owner = randomUUID(),
    staff = randomUUID(),
    service = randomUUID();
  const token = 's'.repeat(43),
    origin = 'http://localhost:3000';
  let role = 'OWNER';
  let sessionUser: string = owner;
  beforeAll(async () => {
    const database = process.env.DISCOUNT_TEST_DATABASE_URL;
    const url = database && new URL(database);
    if (
      !url ||
      url.hostname !== '127.0.0.1' ||
      url.pathname !== '/salon_discounts_test' ||
      url.search ||
      !url.port
    )
      throw new Error(
        'Expected a disposable local salon_discounts_test database',
      );
    const module = await Test.createTestingModule({
      controllers: [
        CustomersController,
        CommissionsController,
        GradesController,
        CheckoutController,
        TaxController,
        ReversalController,
        ValuationController,
        CheckoutDiscountController,
      ],
      providers: [
        PrismaService,
        CustomersService,
        CommissionsService,
        CheckoutService,
        ReversalService,
        StockService,
        GoodsReceiptsService,
        ValuationService,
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
              user: { id: sessionUser, role, email: 'owner@example.test' },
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
      [method]('/api/v1/sales/' + path)
      .set('Origin', origin)
      .set('Cookie', 'salon_session=' + token);
    return csrf ? req.set('X-CSRF-Token', csrfTokenFor(token)) : req;
  }
  const offer = {
    kind: 'PERCENTAGE',
    value: '10',
    reason: '  Seasonal offer  ',
  };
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
  it('enforces roles, CSRF, membership, reason and input allowlists', async () => {
    const { id, item, bill, revision } = await create();
    const body = { ...offer, revision };
    await call(bill, 'patch', false).send(body).expect(403);
    for (const invalid of [
      { actor: owner },
      { value: 5 },
      { value: '101' },
      { reason: '  ' },
      { reason: 'a'.repeat(251) },
      { value: '0.001' },
    ])
      await call(bill)
        .send({ ...body, ...invalid })
        .expect(400);
    await call(id + '/lines/' + randomUUID() + '/discount')
      .send(body)
      .expect(404);
    await call(item + '/discount')
      .send(body)
      .expect(200);
    for (role of ['MANAGER', 'RECEPTIONIST', 'STYLIST']) {
      await call(bill).send(body).expect(403);
      await call(item + '/discount/remove', 'post')
        .send({ revision, reason: 'Remove' })
        .expect(403);
      await call(item)
        .send({ quantity: '1', staffId: staff, revision })
        .expect(403);
      await call(item + '/remove', 'post')
        .send({ revision })
        .expect(403);
      await call(id + '/lines', 'post')
        .send({
          kind: 'service',
          itemId: service,
          requestId: randomUUID(),
          quantity: '1',
          staffId: staff,
          revision,
        })
        .expect(403);
      const res = await call(id, 'get').expect(role === 'STYLIST' ? 403 : 200);
      expect(res.text).not.toContain('Seasonal offer');
    }
  });
  it('recalculates, audits, and serializes conflicting edits', async () => {
    const { id, item, bill, revision } = await create();
    const checkout = app.get(CheckoutService);
    const first = await call(item + '/discount')
      .send({ ...offer, revision })
      .expect(200);
    expect(first.body).toMatchObject({
      payable: '180.00',
      lines: [{ itemDiscount: { reason: 'Seasonal offer' } }],
    });
    const current = (await checkout.get(id)).revision;
    await call(item + '/discount')
      .send({ ...offer, revision: current })
      .expect(200);
    const save = () => call(bill).send({ ...offer, revision: current });
    const results = await Promise.all([save(), save()]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const stacked = await checkout.get(id);
    expect(stacked.payable).toBe('162.00');
    await call(item)
      .send({ quantity: '1', staffId: staff, revision: stacked.revision })
      .expect(200);
    expect((await checkout.get(id)).payable).toBe('81.00');
    await call(bill + '/remove', 'post')
      .send({ reason: 'Withdraw', revision: (await checkout.get(id)).revision })
      .expect(200);
    await call(item + '/remove', 'post')
      .send({ revision: (await checkout.get(id)).revision })
      .expect(200);
    const events = await prisma.client.auditEvent.findMany({
      where: { targetId: id, actorUserId: owner },
    });
    expect(events.map((e) => e.action).sort()).toEqual(
      [
        'sale.draft_created',
        'sale.item_discount_set',
        'sale.bill_discount_set',
        'sale.discount_repriced',
        'sale.bill_discount_removed',
        'sale.item_discount_removed',
      ].sort(),
    );
  });
  it('rejects inconsistent savings and stale payments after deletion', async () => {
    const { id, item, bill, revision, line } = await create();
    const checkout = app.get(CheckoutService);
    await call(bill)
      .send({ ...offer, revision })
      .expect(200);
    const current = (await checkout.get(id)).revision;
    await prisma.client.saleLine.update({
      where: { id: line.requestId },
      data: { allocatedBillDiscount: '19' },
    });
    await call(id + '/post', 'post')
      .send(cash(current, '180'))
      .expect(409);
    await call(bill + '/remove', 'post')
      .send({ reason: 'Withdraw', revision: current })
      .expect(200);
    const before = (await checkout.get(id)).revision;
    await call(item + '/remove', 'post')
      .send({ revision: before })
      .expect(200);
    await call(id + '/post', 'post')
      .send(cash(before, '200'))
      .expect(409);
    expect(await prisma.client.payment.count({ where: { saleId: id } })).toBe(
      0,
    );
  });
  it('rolls back stock and payments on audit failure, then sells the last unit once', async () => {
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
      VALUES (${incoming}::uuid,${receipt}::uuid,1,${product.id}::uuid,${location.id}::uuid,1,50,100,'Shampoo','SH01','bottle')`;
      await tx.$executeRaw`UPDATE goods_receipts SET status='POSTED',receipt_number=nextval('goods_receipt_number_seq'),supplier_name_snapshot='Supplier',total_cost=50,posted_by_user_id=${owner}::uuid,posted_at=now(),posting_revision=updated_at WHERE id=${receipt}::uuid`;
      await tx.$executeRaw`INSERT INTO stock_movements(product_id,location_id,quantity_delta,value_delta,goods_receipt_line_id,actor_user_id,occurred_at) VALUES (${product.id}::uuid,${location.id}::uuid,1,50,${incoming}::uuid,${owner}::uuid,now())`;
    });
    const checkout = app.get(CheckoutService);
    async function prepare() {
      const { id, line, bill, revision } = await create();
      await call(bill)
        .send({ ...offer, revision })
        .expect(200);
      const draft = await checkout.addLine(
        id,
        {
          ...line,
          kind: 'product',
          requestId: randomUUID(),
          quantity: '1',
          staffId: null,
          itemId: product.id,
          revision: (await checkout.get(id)).revision,
        },
        { id: owner, role: 'OWNER', email: 'owner@example.test' },
      );
      expect(draft.payable).toBe('270.00');
      const payload = cash(draft.revision, '270');
      return { id, post: () => call(id + '/post', 'post').send(payload) };
    }
    const first = await prepare(),
      second = await prepare();
    await db.$executeRaw`ALTER TABLE audit_events ADD CONSTRAINT fail_post CHECK(action <> 'sale.posted') NOT VALID`;
    try {
      await first.post().expect(503);
    } finally {
      await db.$executeRaw`ALTER TABLE audit_events DROP CONSTRAINT fail_post`;
    }
    expect((await checkout.get(first.id)).status).toBe('DRAFT');
    expect(await db.payment.count({ where: { saleId: first.id } })).toBe(0);
    const where = { productId: product.id, kind: 'SALE' };
    expect(await db.stockMovement.count({ where })).toBe(0);
    const results = await Promise.all([first.post(), second.post()]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.status === 409)?.body).toMatchObject({
      code: 'checkout_stock',
    });
    const movements = await db.stockMovement.findMany({ where });
    expect(movements).toHaveLength(1);
    expect(movements[0].quantityDelta.toString()).toBe('-1');
    expect(
      await db.payment.count({
        where: { saleId: { in: [first.id, second.id] } },
      }),
    ).toBe(1);
  });
  it('serializes partial returns, rolls back on audit failure and restores sellable stock only', async () => {
    const db = prisma.client;
    const original = await db.saleLine.findFirstOrThrow({
      where: { product: { sku: 'SH01' }, sale: { status: 'POSTED' } },
    });
    const id = original.saleId;
    const path = id + '/reversals';
    const receipt = await app.get(CheckoutService).receipt(id);
    const paymentId = (
      await db.payment.findFirstOrThrow({ where: { saleId: id } })
    ).id;
    const select = (quantity: string, disposition: string) => ({
      kind: 'REFUND',
      lines: [{ lineId: original.id, quantity, disposition }],
    });
    const first = select('0.333', 'RESTOCK');
    for (role of ['RECEPTIONIST', 'STYLIST', 'MANAGER']) {
      await call(path, 'get').expect(403);
      await call(path, 'post').send({}).expect(403);
    }
    role = 'OWNER';
    await call(path + '/preview', 'post', false)
      .send(first)
      .expect(403);
    await call('refund-window').send({ days: -1 }).expect(400);
    await call('refund-window').send({ days: 8 }).expect(200);
    await call('refund-window').send({ days: 7 }).expect(200);
    const quote = async (selection: ReturnType<typeof select>) => {
      const response = await call(path + '/preview', 'post')
        .send(selection)
        .expect(200);
      const { preview } = response.body as {
        preview: { revision: string; total: string };
      };
      return {
        ...selection,
        requestId: randomUUID(),
        revision: preview.revision,
        confirmed: true,
        reason: 'Product return',
        payments: [{ paymentId, amount: preview.total }],
      };
    };
    const payload = await quote(first);
    expect(payload.payments[0].amount).toBe('29.97');
    await call(path, 'post')
      .send({ ...payload, confirmed: false })
      .expect(400);
    await db.$executeRaw`ALTER TABLE audit_events ADD CONSTRAINT fail_return CHECK(action <> 'sale.refunded') NOT VALID`;
    try {
      await call(path, 'post').send(payload).expect(503);
    } finally {
      await db.$executeRaw`ALTER TABLE audit_events DROP CONSTRAINT fail_return`;
    }
    expect(await db.saleReversal.count()).toBe(0);
    expect(await db.stockMovement.count({ where: { kind: 'RETURN' } })).toBe(0);
    const attempts = [payload, { ...payload, requestId: randomUUID() }];
    const results = await Promise.all(
      attempts.map((x) => call(path, 'post').send(x)),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const winner = attempts[results.findIndex((r) => r.status === 201)];
    const replay = await call(path, 'post').send(winner).expect(201);
    const doc = (replay.body as { id: string }).id;
    await call(path + '/' + doc + '/receipt', 'get')
      .expect(200)
      .expect(({ body }) =>
        expect(body).toMatchObject({
          total: '29.97',
          lines: [{ billDiscount: '3.33' }],
        }),
      );
    await call(path, 'post')
      .send({ ...winner, reason: 'different reason' })
      .expect(409);
    await call(path + '/preview', 'post')
      .send(select('0.668', 'DAMAGED'))
      .expect(409);
    const last = await quote(select('0.667', 'DAMAGED'));
    expect(last.payments[0].amount).toBe('60.03');
    await call(path, 'post').send(last).expect(201);
    expect(
      (await db.stockMovement.findMany({ where: { kind: 'RETURN' } })).map(
        (m) => m.quantityDelta.toString(),
      ),
    ).toEqual(['0.333']);
    expect(await app.get(CheckoutService).receipt(id)).toEqual(receipt);
    await call(path, 'get')
      .expect(200)
      .expect(({ body }) =>
        expect(body).toMatchObject({
          remaining: '180.00',
          canVoid: false,
          canRefund: false,
        }),
      );
    await expect(
      db.saleReversal.delete({ where: { id: doc } }),
    ).rejects.toThrow();
  });
  function cash(revision: string, amount: string) {
    return {
      revision,
      requestId: randomUUID(),
      payments: [{ method: 'CASH', amount }],
    };
  }
  it('posts net split tenders once and checks authorization before replay', async () => {
    const { id, item, bill, revision } = await create();
    await call(item + '/discount')
      .send({ ...offer, revision })
      .expect(200);
    const checkout = app.get(CheckoutService);
    await call(bill)
      .send({ ...offer, revision: (await checkout.get(id)).revision })
      .expect(200);
    const current = (await checkout.get(id)).revision;
    const payload = {
      ...cash(current, '162'),
      payments: [
        { method: 'CASH', amount: '100', cashTendered: '120' },
        { method: 'CARD', amount: '62', reference: 'TERM-123' },
      ],
    };
    const post = () => call(id + '/post', 'post').send(payload);
    role = 'MANAGER';
    await post().expect(403);
    role = 'OWNER';
    await call(id + '/post', 'post')
      .send(cash(current, '200'))
      .expect(409);
    await call(id + '/post', 'post')
      .send(cash(revision, '162'))
      .expect(409);
    const [a, b] = await Promise.all([post().expect(200), post().expect(200)]);
    expect(a.body).toEqual(b.body);
    expect(a.body).toMatchObject({
      id,
      receiptNumber: expect.stringMatching(/^POS-/) as unknown,
    });
    role = 'RECEPTIONIST';
    await post().expect(403);
    role = 'OWNER';
    await call(id + '/post', 'post')
      .send({ ...cash(current, '162'), requestId: payload.requestId })
      .expect(409);
    await call(id + '/post', 'post')
      .send({ ...payload, requestId: randomUUID() })
      .expect(409);
    const posted = await checkout.get(id);
    expect(posted).toMatchObject({
      total: '162.00',
      lines: [{ netAmount: '162.00' }],
    });
    expect(posted.payments).toHaveLength(2);
    expect(posted.payments).toContainEqual(
      expect.objectContaining({ method: 'CARD', amount: '62.00' }),
    );
    expect(posted.payments).toContainEqual(
      expect.objectContaining({
        method: 'CASH',
        amount: '100.00',
        change: '20.00',
      }),
    );
    const events = await prisma.client.auditEvent.findMany({
      where: { targetId: id, action: 'sale.posted' },
    });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      actorUserId: owner,
      changes: {
        grossSubtotal: '200.00',
        itemDiscountTotal: '20.00',
        billDiscountAmount: '18.00',
        totalDiscount: '38.00',
        total: '162.00',
      },
    });
    expect(JSON.stringify(events)).not.toContain('TERM-123');
  });
  it('serializes an edit against posting and preserves ordinary cashier access', async () => {
    const { id, bill, revision } = await create();
    role = 'RECEPTIONIST';
    await call(id + '/post', 'post')
      .send(cash(revision, '200'))
      .expect(200);
    const next = await create();
    const results = await Promise.all([
      call(next.bill).send({ ...offer, revision: next.revision }),
      call(next.id + '/post', 'post').send(cash(next.revision, '200')),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(
      await prisma.client.payment.count({ where: { saleId: next.id } }),
    ).toBe(results[1].status === 200 ? 1 : 0);
    await call(bill)
      .send({ ...offer, revision })
      .expect(409);
  });
  it('uses booked quotes and requires variable prices before collecting', async () => {
    const checkout = app.get(CheckoutService);
    for (const [index, quotedPrice] of ['80', null].entries()) {
      const startsAt = new Date(Date.UTC(2026, 1, 1, index));
      const visit = await prisma.client.appointment.create({
        data: {
          createdByUserId: owner,
          requestId: randomUUID(),
          requestHash: 'a'.repeat(64),
          source: 'WALK_IN',
          status: 'COMPLETED',
          services: {
            create: {
              serviceId: service,
              staffId: staff,
              startsAt,
              endsAt: new Date(startsAt.getTime() + 1800000),
              durationMinutes: 30,
              serviceNameSnapshot: 'Booked cut',
              quotedPrice,
            },
          },
        },
      });
      const abandoned = await checkout.fromAppointment(visit.id, owner);
      const close = {
        reason: 'Wrong checkout',
        revision: abandoned.revision,
        requestId: randomUUID(),
      };
      await call(abandoned.id + '/abandon', 'post')
        .send(close)
        .expect(200);
      await call(abandoned.id + '/abandon', 'post')
        .send(close)
        .expect(200);
      await call(abandoned.id, 'get').expect(404);
      await call(abandoned.id + '/post', 'post')
        .send(cash(abandoned.revision, '80'))
        .expect(404);
      const draft = await checkout.fromAppointment(visit.id, owner);
      expect(draft.id).not.toBe(abandoned.id);
      const { id } = draft;
      if (!quotedPrice) {
        await call(id + '/post', 'post')
          .send(cash(draft.revision, '80'))
          .expect(409);
        await call(id + '/lines/' + draft.lines[0].id)
          .send({
            quantity: '1',
            staffId: staff,
            unitPrice: '80',
            revision: draft.revision,
          })
          .expect(200);
      }
      await call(id + '/discount')
        .send({ ...offer, revision: (await checkout.get(id)).revision })
        .expect(200);
      await call(id + '/post', 'post')
        .send(cash((await checkout.get(id)).revision, '72'))
        .expect(200);
      expect((await checkout.get(id)).total).toBe('72.00');
      const history = await checkout.priceHistory(id, 1);
      expect(history.items).toHaveLength(quotedPrice ? 0 : 1);
      if (!quotedPrice) {
        expect(history.items[0].appointmentServiceId).toEqual(
          expect.any(String),
        );
        expect(history.items[0].newPrice).toBe('80.00');
      }
    }
  });
  it('reprints stored discounts without private fields or new writes after a catalog change', async () => {
    const { id, item, bill, revision } = await create();
    const checkout = app.get(CheckoutService);
    const db = prisma.client;
    const print = () => call(id + '/receipt', 'get');
    await print().expect(404);
    await call(item + '/discount')
      .send({ ...offer, revision })
      .expect(200);
    await call(bill)
      .send({ ...offer, revision: (await checkout.get(id)).revision })
      .expect(200);
    await call(id + '/post', 'post')
      .send({
        requestId: randomUUID(),
        revision: (await checkout.get(id)).revision,
        payments: [{ method: 'CARD', amount: '162', reference: 'TERM-987' }],
      })
      .expect(200);
    const posted = await checkout.get(id);
    const audit = await db.$transaction((tx) =>
      billAudit(tx, auditFilters({ audit: 'discounts', method: 'CARD' })),
    );
    const index = audit.items.findIndex((row) => row.saleId === id);
    expect(index).toBeGreaterThanOrEqual(0);
    expect(audit.items[index]).toMatchObject({
      bill: '162.00',
      amount: '38.00',
      actions: [
        { scope: 'Item · Cut', reason: 'Seasonal offer', amount: '20.00' },
        { scope: 'Whole bill', reason: 'Seasonal offer', amount: '18.00' },
      ],
    });
    expect(JSON.stringify(audit)).not.toContain('TERM-987');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(
      Uint8Array.from(await auditSpreadsheet(audit)).buffer,
    );
    expect(workbook.worksheets[1].getCell('F' + (index + 2)).value).toBe(38);
    expect(workbook.worksheets[2].getCell('E2').value).toBe('Seasonal offer');
    const counts = () =>
      Promise.all([
        db.payment.count(),
        db.stockMovement.count(),
        db.auditEvent.count(),
      ]);
    const before = await counts();
    const original = await print().expect(200);
    expect(original.body).toEqual({
      salon: (await checkout.receipt(id)).salon,
      receiptNumber: posted.receiptNumber,
      postedAt: posted.postedAt?.toISOString(),
      currency: 'LKR',
      hasDiscount: true,
      subtotal: '200.00',
      itemDiscountTotal: '20.00',
      billDiscountAmount: '18.00',
      totalDiscount: '38.00',
      total: '162.00',
      lines: [
        {
          id: posted.lines[0].id,
          name: 'Cut',
          unit: 'service',
          quantity: '2',
          unitPrice: '100.00',
          lineTotal: '200.00',
          itemDiscountAmount: '20.00',
          allocatedBillDiscount: '18.00',
          netAmount: '162.00',
        },
      ],
      payments: [
        { method: 'CARD', amount: '162.00', cashTendered: null, change: null },
      ],
    });
    await db.service.update({
      where: { id: service },
      data: { name: 'New cut', basePrice: '250' },
    });
    try {
      await print().expect(200).expect(original.text);
      expect(await counts()).toEqual(before);
    } finally {
      await db.service.update({
        where: { id: service },
        data: { name: 'Cut', basePrice: '100' },
      });
    }
  });
  it('keeps undiscounted receipt amounts and cash change intact', async () => {
    const { id, revision } = await create();
    await call(id + '/post', 'post')
      .send({
        ...cash(revision, '200'),
        payments: [{ method: 'CASH', amount: '200', cashTendered: '250' }],
      })
      .expect(200);
    const receipt = await call(id + '/receipt', 'get').expect(200);
    expect(receipt.body).toMatchObject({
      hasDiscount: false,
      subtotal: '200.00',
      totalDiscount: '0.00',
      total: '200.00',
      lines: [{ lineTotal: '200.00', netAmount: '200.00' }],
      payments: [{ cashTendered: '250.00', change: '50.00' }],
    });
  });
  it('audits replacement and implicit removal, then reallocates the bill to the remaining line', async () => {
    const { id, item, bill, line, revision } = await create();
    const checkout = app.get(CheckoutService);
    const current = async () => (await checkout.get(id)).revision;
    await call(item + '/discount')
      .send({ ...offer, revision })
      .expect(200);
    await call(item + '/discount')
      .send({
        kind: 'FIXED_AMOUNT',
        value: '50',
        reason: 'Revised offer',
        revision: await current(),
      })
      .expect(200);
    await call(id + '/lines', 'post')
      .send({
        kind: 'service',
        itemId: service,
        requestId: randomUUID(),
        quantity: '1',
        staffId: staff,
        revision: await current(),
      })
      .expect(201);
    await call(bill)
      .send({ ...offer, revision: await current() })
      .expect(200);
    expect(await checkout.get(id)).toMatchObject({
      payable: '225.00',
      billDiscountAmount: '25.00',
    });
    await call(item + '/remove', 'post')
      .send({ revision: await current() })
      .expect(200);
    expect(await checkout.get(id)).toMatchObject({
      payable: '90.00',
      itemDiscountTotal: '0.00',
      billDiscountAmount: '10.00',
      lines: [{ allocatedBillDiscount: '10.00', netAmount: '90.00' }],
    });
    const events = prisma.client.auditEvent;
    const where = { targetId: id, actorUserId: owner };
    expect(
      await events.findFirstOrThrow({
        where: { ...where, reason: 'Revised offer' },
      }),
    ).toMatchObject({
      action: 'sale.item_discount_set',
      changes: {
        lineId: line.requestId,
        before: { itemTotal: '20.00' },
        after: { itemTotal: '50.00' },
      },
    });
    expect(
      await events.findFirstOrThrow({
        where: { ...where, action: 'sale.item_discount_removed' },
      }),
    ).toMatchObject({
      reason: 'Checkout line removed',
      changes: {
        lineId: line.requestId,
        before: { billAmount: '25.00' },
        after: { billAmount: '10.00' },
      },
    });
  });
  it('restricts customer history, validates pagination and distinguishes missing profiles', async () => {
    const path = '/api/v1/customers/' + randomUUID() + '/history';
    const get = (url: string) => request(app.getHttpServer()).get(url);
    await get(path).expect(401);
    role = 'STYLIST';
    await get(path)
      .set('Cookie', 'salon_session=' + token)
      .expect(403);
    role = 'OWNER';
    await get(path)
      .set('Cookie', 'salon_session=' + token)
      .expect(404);
    for (const query of [
      'salesPage=0',
      'visitsPage=-1',
      'customerId=x',
      'salesPage=2&salesPage=3',
    ])
      await get(path + '?' + query)
        .set('Cookie', 'salon_session=' + token)
        .expect(400);
  });
  it('keeps posted net spending across pages and archive without leaking private data', async () => {
    const db = prisma.client;
    const checkout = app.get(CheckoutService);
    const customer = await db.customer.create({
      data: { displayName: 'Example customer' },
    });
    const other = await db.customer.create({
      data: { displayName: 'Example customer' },
    });
    const history = (id: string, query = '') =>
      request(app.getHttpServer())
        .get('/api/v1/customers/' + id + '/history' + query)
        .set('Cookie', 'salon_session=' + token);
    const ids = [];
    for (let i = 0; i < 7; i++) {
      const { id, bill, revision } = await create();
      const linked = await checkout.changeCustomer(id, {
        customerId: customer.id,
        revision,
      });
      if (i === 6) break;
      ids.push(id);
      await call(bill)
        .send({ ...offer, revision: linked.revision })
        .expect(200);
      await call(id + '/post', 'post')
        .send({
          requestId: randomUUID(),
          revision: (await checkout.get(id)).revision,
          payments: [
            { method: 'CARD', amount: '180', reference: 'PRIVATE-01' },
          ],
        })
        .expect(200);
      const startsAt = new Date(Date.UTC(2027, 2, 1 + i, 5));
      await db.appointment.create({
        data: {
          customerId: customer.id,
          createdByUserId: owner,
          requestId: randomUUID(),
          requestHash: 'd'.repeat(64),
          source: 'PHONE',
          status: 'COMPLETED',
          notes: 'Confidential note',
          services: {
            create: {
              serviceId: service,
              staffId: staff,
              startsAt,
              endsAt: new Date(startsAt.getTime() + 1800000),
              durationMinutes: 30,
              serviceNameSnapshot: 'Booked service ' + i,
              quotedPrice: '50',
            },
          },
        },
      });
    }
    const otherResult = await history(other.id).expect(200);
    expect(otherResult.body).toMatchObject({
      saleCount: 0,
      totalSpent: '0.00',
      sales: { items: [] },
      visits: { items: [] },
    });
    const first = await history(customer.id)
      .expect('Cache-Control', 'no-store')
      .expect(200);
    expect(first.body).toMatchObject({
      totalSpent: '1080.00',
      saleCount: 6,
      sales: { hasNext: true },
      visits: { hasNext: true },
    });
    expect(first.text).not.toMatch(
      /Confidential note|PRIVATE-01|Seasonal offer|requestHash|cashierUserId/,
    );
    await db.customer.update({
      where: { id: customer.id },
      data: { archivedAt: new Date() },
    });
    for (role of ['MANAGER', 'RECEPTIONIST', 'OWNER']) {
      await history(customer.id).expect(200).expect(first.text);
    }
    const next = await history(customer.id, '?salesPage=2&visitsPage=2').expect(
      200,
    );
    expect(next.body).toMatchObject({
      totalSpent: '1080.00',
      sales: {
        hasNext: false,
        items: [
          {
            id: ids[0],
            total: '180.00',
            lines: [{ name: 'Cut', net: '180.00' }],
          },
        ],
      },
      visits: {
        hasNext: false,
        items: [
          { service: 'Booked service 0', source: 'PHONE', status: 'COMPLETED' },
        ],
      },
    });
    const original = await checkout.get(ids[0]);
    const lineId = original.lines[0].id;
    const path = ids[0] + '/reversals';
    const selection = encodeURIComponent(
      JSON.stringify([[lineId, '2', 'SERVICE']]),
    );
    const response = await call(
      path + '/preview?kind=VOID&selection=' + selection,
      'get',
    ).expect(200);
    const { preview } = response.body as { preview: { revision: string } };
    const { id: paymentId } = await db.payment.findFirstOrThrow({
      where: { saleId: ids[0] },
    });
    const payload = {
      kind: 'VOID',
      lines: [{ lineId, quantity: '2', disposition: 'SERVICE' }],
      requestId: randomUUID(),
      reason: 'Internal duplicate sale',
      confirmed: true,
      revision: preview.revision,
      payments: [{ paymentId, amount: '180', reference: 'VOID-123' }],
    };
    await call(path, 'post').send(payload).expect(201);
    await call(path, 'post').send(payload).expect(201);
    const corrected = await history(customer.id, '?salesPage=2').expect(200);
    expect(corrected.body).toMatchObject({
      totalSpent: '900.00',
      sales: { items: [{ id: ids[0], total: '180.00', remaining: '0.00' }] },
    });
    expect(corrected.text).not.toMatch(/Internal duplicate sale|VOID-123/);
  });
  it('tracks variable prices once per committed change and restricts history to owners', async () => {
    const { id, line, revision } = await create();
    const db = prisma.client;
    const variable = await db.service.create({
      data: {
        name: 'Colour',
        code: 'VAR',
        durationMinutes: 30,
        basePrice: '100',
        priceMode: 'VARIABLE',
        category: { create: { name: 'Colour' } },
      },
    });
    const path = id + '/price-history';
    const add = {
      ...line,
      revision,
      requestId: randomUUID(),
      itemId: variable.id,
      unitPrice: '50',
    };
    const item = id + '/lines/' + add.requestId;
    const current = async () =>
      (await app.get(CheckoutService).get(id)).revision;
    role = 'RECEPTIONIST';
    await call(id + '/lines', 'post')
      .send(add)
      .expect(201);
    await call(id + '/lines', 'post')
      .send(add)
      .expect(201);
    const edit = { quantity: '1', staffId: staff, unitPrice: '50.00' };
    await call(item)
      .send({ ...edit, revision })
      .expect(409);
    await call(item)
      .send({ ...edit, revision: await current() })
      .expect(200);
    for (const unitPrice of ['0', null, '60']) {
      await call(item)
        .send({ ...edit, unitPrice, revision: await current() })
        .expect(200);
    }
    const saved = await current();
    await db.$executeRawUnsafe(
      "ALTER TABLE audit_events ADD CONSTRAINT reject_price CHECK (action <> 'sale.variable_price') NOT VALID",
    );
    try {
      await call(item)
        .send({ ...edit, revision: saved })
        .expect(503);
      expect(await current()).toBe(saved);
    } finally {
      await db.$executeRawUnsafe(
        'ALTER TABLE audit_events DROP CONSTRAINT reject_price',
      );
    }
    await call(item + '/remove', 'post')
      .send({ revision: saved })
      .expect(200);
    await call(id + '/post', 'post')
      .send(cash(await current(), '200'))
      .expect(200);
    for (role of ['RECEPTIONIST', 'MANAGER', 'STYLIST'])
      await call(path, 'get').expect(403);
    role = 'OWNER';
    await call(path + '?page=0', 'get').expect(400);
    await call(path + '?status=DRAFT', 'get').expect(400);
    await call(randomUUID() + '/price-history', 'get').expect(404);
    await call(path + '?page=2', 'get')
      .expect(200)
      .expect(({ body }) => expect(body).toMatchObject({ items: [] }));
    const response = await call(path, 'get')
      .expect(200)
      .expect('Cache-Control', 'no-store');
    expect((response.body as { items: unknown[] }).items).toMatchObject([
      { kind: 'removed', previousPrice: '60.00', newPrice: null },
      { kind: 'set', previousPrice: null, newPrice: '60.00' },
      { kind: 'cleared', previousPrice: '0.00', newPrice: null },
      { kind: 'changed', previousPrice: '50.00', newPrice: '0.00' },
      {
        kind: 'set',
        previousPrice: null,
        newPrice: '50.00',
        actorEmail: 'owner@example.test',
        lineId: add.requestId,
        serviceName: 'Colour',
      },
    ]);
  });

  function stock(path: string, method: 'post' | 'get' = 'get', csrf = true) {
    const req = request(app.getHttpServer())
      [method]('/api/v1/stock/' + path)
      .set('Origin', origin)
      .set('Cookie', 'salon_session=' + token);
    return csrf ? req.set('X-CSRF-Token', csrfTokenFor(token)) : req;
  }
  it('locks counts and adjustments, validates owner access and rolls back failed audits', async () => {
    const db = prisma.client;
    const { id: productId } = await db.product.create({
      data: {
        sku: 'COUNT',
        name: 'Count item',
        unit: 'box',
        sellingPrice: '100',
      },
    });
    const detail = () => app.get(ValuationService).detail(productId);
    for (role of ['STYLIST', 'RECEPTIONIST', 'MANAGER']) {
      await stock('valuation').expect(403);
      await stock('products/' + productId + '/count').expect(403);
      await stock('adjustments', 'post').send({}).expect(403);
    }
    role = 'OWNER';
    const initial = await detail();
    const change = {
      productId,
      requestId: randomUUID(),
      revision: initial.revision,
      reason: 'Stock count',
      countedQuantity: '3',
    };
    const gain = { ...change, unitCost: '12.50' };
    await stock('counts', 'post', false).send(gain).expect(403);
    await stock('counts', 'post').send(change).expect(400);
    await stock('counts', 'post')
      .send({ ...gain, expected: '3' })
      .expect(400);
    await stock('counts', 'post').send(gain).expect(201);
    await stock('counts', 'post').send(gain).expect(201);
    await stock('counts', 'post')
      .send({ ...gain, reason: 'Changed' })
      .expect(409);
    const before = await detail();
    expect(before).toMatchObject({
      quantity: '3.000',
      value: '37.500000',
      average: '12.500000',
    });
    await stock('counts', 'post')
      .send({ ...change, requestId: randomUUID(), revision: before.revision })
      .expect(201);
    expect((await detail()).movements).toHaveLength(1);
    expect((await detail()).changes.map((c) => c.variance)).toEqual([
      '0.000',
      '3.000',
    ]);
    const loss = {
      productId,
      requestId: randomUUID(),
      revision: (await detail()).revision,
      kind: 'DAMAGE',
      quantity: '2',
      reason: 'Damaged stock',
    };
    await db.$executeRaw`ALTER TABLE audit_events ADD CONSTRAINT reject_damage CHECK(action <> 'stock.damage') NOT VALID`;
    try {
      await stock('adjustments', 'post').send(loss).expect(503);
    } finally {
      await db.$executeRaw`ALTER TABLE audit_events DROP CONSTRAINT reject_damage`;
    }
    expect((await detail()).revision).toBe(loss.revision);
    const results = await Promise.all(
      [loss, { ...loss, requestId: randomUUID() }].map((x) =>
        stock('adjustments', 'post').send(x),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const after = await detail();
    expect(after).toMatchObject({ quantity: '1.000', value: '12.500000' });
    await stock('adjustments', 'post')
      .send({ ...loss, requestId: randomUUID(), revision: after.revision })
      .expect(409);
    await stock('adjustments', 'post')
      .send({
        ...loss,
        kind: 'GAIN',
        unitCost: '12.50',
        requestId: randomUUID(),
        revision: after.revision,
      })
      .expect(201);
    await stock('counts', 'post')
      .send({ ...change, requestId: randomUUID(), revision: before.revision })
      .expect(409);
    const movement = await app
      .get(StockService)
      .movements({ page: 1, productId });
    expect(movement.onHand).toBe('3.000');
    expect(JSON.stringify(movement)).not.toMatch(
      /unitCost|balanceAfter|Damaged stock/,
    );
    await db.product.update({
      where: { id: productId },
      data: { active: false },
    });
    await stock('counts', 'post')
      .send({
        ...change,
        requestId: randomUUID(),
        revision: (await detail()).revision,
      })
      .expect(409);
  });
  it('values purchases, sales and returns at original cost and exhausts the final residual', async () => {
    role = 'OWNER';
    const db = prisma.client;
    const { id: productId } = await db.product.create({
      data: {
        sku: 'VALUE',
        name: 'Cost item',
        unit: 'box',
        sellingPrice: '200',
      },
    });
    const { id: supplierId } = await db.supplier.create({
      data: { name: 'Cost supplier' },
    });
    const grn = app.get(GoodsReceiptsService);
    const detail = () => app.get(ValuationService).detail(productId);
    async function receive(quantity: string, unitCost: string) {
      const receipt = await grn.create(
        {
          supplierId,
          receivedOn: new Date('2026-01-01'),
          supplierReference: null,
          requestId: randomUUID(),
        },
        owner,
      );
      const added = await grn.addLine(receipt.id, {
        revision: receipt.revision,
        requestId: randomUUID(),
        productId,
        quantity,
        unitCost,
      });
      await grn.post(receipt.id, added.revision, owner);
    }
    await receive('10', '100');
    await receive('5', '160');
    expect(await detail()).toMatchObject({
      quantity: '15.000',
      value: '1800.000000',
      average: '120.000000',
    });
    const checkout = app.get(CheckoutService);
    async function prepare() {
      const draft = await checkout.create(randomUUID(), owner);
      return checkout.addLine(
        draft.id,
        {
          kind: 'product',
          itemId: productId,
          staffId: null,
          quantity: '2',
          unitPrice: null,
          revision: draft.revision,
          requestId: randomUUID(),
        },
        { id: owner, email: 'owner@example.test', role: 'OWNER' },
      );
    }
    const sale = await prepare();
    await call(sale.id + '/post', 'post')
      .send(cash(sale.revision, '400'))
      .expect(200);
    expect(await detail()).toMatchObject({
      quantity: '13.000',
      value: '1560.000000',
    });
    await receive('2', '180');
    const path = sale.id + '/reversals';
    const lineId = sale.lines[0].id;
    const { id: paymentId } = await db.payment.findFirstOrThrow({
      where: { saleId: sale.id },
    });
    const selection = {
      kind: 'REFUND',
      lines: [{ lineId, quantity: '1', disposition: 'RESTOCK' }],
    };
    const response = await call(path + '/preview', 'post')
      .send(selection)
      .expect(200);
    const { preview } = response.body as { preview: { revision: string } };
    await call(path, 'post')
      .send({
        ...selection,
        requestId: randomUUID(),
        revision: preview.revision,
        confirmed: true,
        reason: 'Product returned',
        payments: [{ paymentId, amount: '200' }],
      })
      .expect(201);
    const current = await detail();
    expect(current).toMatchObject({
      quantity: '16.000',
      value: '2040.000000',
      average: '127.500000',
    });
    const cost = current.movements.find((m) => m.kind === 'RETURN')!.cost!;
    expect(cost.delta!.toFixed(6)).toBe('120.000000');
    await expect(
      db.movementCost.update({
        where: { movementId: current.movements[0].id },
        data: { delta: 0 },
      }),
    ).rejects.toThrow();
    const next = await prepare();
    const race = await Promise.all([
      call(next.id + '/post', 'post').send(cash(next.revision, '400')),
      stock('adjustments', 'post').send({
        productId,
        requestId: randomUUID(),
        revision: current.revision,
        reason: 'Lost boxes',
        quantity: '15',
        kind: 'LOSS',
      }),
    ]);
    expect(race.filter((r) => r.status === 409)).toHaveLength(1);
    expect(race.filter((r) => r.status < 300)).toHaveLength(1);
    await stock('counts', 'post')
      .send({
        productId,
        requestId: randomUUID(),
        revision: (await detail()).revision,
        reason: 'Empty shelf',
        countedQuantity: '0',
      })
      .expect(201);
    expect(await detail()).toMatchObject({
      value: '0.000000',
      quantity: '0.000',
      average: null,
    });
    await receive('3', '100');
    const legacy = await prepare();
    const env = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      await stock('valuation').expect(200).expect({ enabled: false });
      await call(legacy.id + '/post', 'post')
        .send(cash(legacy.revision, '400'))
        .expect(200);
    } finally {
      process.env.NODE_ENV = env;
    }
    await receive('2', '120');
    const unknown = await detail();
    expect(unknown.value).toBeNull();
    const opening = {
      productId,
      requestId: randomUUID(),
      revision: unknown.revision,
      totalValue: '340',
      reason: 'Opening count',
      evidence: 'Verified supplier records',
    };
    await stock('opening-valuations', 'post').send(opening).expect(201);
    expect(await detail()).toMatchObject({
      value: '340.000000',
      quantity: '3.000',
      average: '113.333333',
    });
    await stock('opening-valuations', 'post')
      .send({
        ...opening,
        requestId: randomUUID(),
        revision: (await detail()).revision,
      })
      .expect(409);
    await stock('valuation?q=VALUE')
      .expect(200)
      .expect(({ body }) =>
        expect(body).toMatchObject({
          enabled: true,
          items: [{ id: productId, value: '340.000000' }],
        }),
      );
  });
  function commissions(
    path: string,
    method: 'get' | 'post' = 'get',
    csrf = true,
  ) {
    const req = request(app.getHttpServer())
      [method]('/api/v1/' + path)
      .set('Origin', origin)
      .set('Cookie', 'salon_session=' + token);
    return csrf ? req.set('X-CSRF-Token', csrfTokenFor(token)) : req;
  }
  async function publish(
    target: string,
    rate: string,
    method = 'PERCENT',
    channel = 'SERVICE',
  ) {
    const db = prisma.client;
    const effectiveDate = salonClock().date.toISOString().slice(0, 10);
    const payload = {
      target,
      channel,
      rate,
      method,
      effectiveDate,
      requestId: randomUUID(),
      version: await db.commissionRule.count(),
    };
    await commissions('commissions/rules', 'post').send(payload).expect(201);
    return payload;
  }
  it('protects commission configuration, versions rules, and snapshots each staff decision once', async () => {
    const db = prisma.client;
    const path = 'commissions/rules';
    for (role of ['MANAGER', 'RECEPTIONIST', 'STYLIST']) {
      await commissions('commissions/grades').expect(403);
      await commissions('commissions/grades', 'post')
        .send({ name: 'Senior' })
        .expect(403);
      await commissions('commissions/grades/assign/' + staff, 'post')
        .send({ gradeId: null })
        .expect(403);
      await commissions(path).expect(403);
      await commissions(path, 'post').send({}).expect(403);
      await commissions('commissions/report').expect(403);
      await commissions('commissions/report/export?format=pdf', 'post').expect(
        403,
      );
    }
    role = 'OWNER';
    await commissions('me/commissions').expect(403);
    await commissions(path, 'post', false).send({}).expect(403);
    const sample = {
      target: 'DEFAULT',
      rate: '10',
      channel: 'SERVICE',
      method: 'PERCENT',
      effectiveDate: '2099-01-01',
      requestId: randomUUID(),
      version: 0,
    };
    for (const fields of [
      { rate: '101' },
      { rate: '4.001', method: 'FIXED' },
      { effectiveDate: '2020-01-01' },
      { target: 'STAFF:' + randomUUID() },
      { basis: '100' },
    ])
      await commissions(path, 'post')
        .send({ ...sample, ...fields })
        .expect(400);
    await commissions(path, 'post').send(sample).expect(201);
    await commissions(path, 'post').send(sample).expect(201);
    await commissions(path, 'post')
      .send({ ...sample, requestId: randomUUID(), version: 1 })
      .expect(409);
    const checkout = app.get(CheckoutService);
    async function earn(expected: string, decision = 'APPLIED') {
      const { id, line, revision } = await create();
      const payload = cash(revision, '200');
      await call(id + '/post', 'post')
        .send(payload)
        .expect(200);
      await call(id + '/post', 'post')
        .send(payload)
        .expect(200);
      const entry = await db.commissionEntry.findUniqueOrThrow({
        where: { lineId: line.requestId },
      });
      expect(entry.amount.toFixed(2)).toBe(expected);
      expect(entry.decision).toBe(decision);
      return entry;
    }
    await earn('0.00', 'NO_RULE');
    await publish('DEFAULT', '5');
    await earn('10.00');
    const grades = 'commissions/grades';
    const saveGrade = (suffix: string, data: object) =>
      commissions(grades + suffix, 'post').send(data);
    await commissions(grades, 'post', false)
      .send({ name: 'Senior' })
      .expect(403);
    await saveGrade('', { name: ' ' }).expect(400);
    const { id: gradeId } = (
      await saveGrade('', { name: ' Senior ' }).expect(201)
    ).body as { id: string };
    await saveGrade('', { name: 'senior' }).expect(409);
    const getGrade = async () =>
      (
        (await commissions(grades).expect(200)).body as {
          revision: string;
          members: number;
          archived: boolean;
          name: string;
        }[]
      )[0];
    const grade = await getGrade();
    const update = (action: string, revision: string) =>
      saveGrade('/' + gradeId + '/' + action, { revision });
    await saveGrade('/' + gradeId + '/edit', {
      revision: grade.revision,
      name: 'Senior',
      description: 'Team lead',
    }).expect(201);
    await update('archive', grade.revision).expect(409);
    const current = await getGrade();
    const staffRevision = async () =>
      (
        await db.staff.findUniqueOrThrow({ where: { id: staff } })
      ).updatedAt.toISOString();
    const assign = (revision: string, gradeRevision: string) =>
      saveGrade('/assign/' + staff, { revision, gradeId, gradeRevision });
    const initial = await staffRevision();
    await assign(initial, grade.revision).expect(409);
    await assign(initial, current.revision).expect(201);
    await assign(initial, current.revision).expect(409);
    expect((await getGrade()).members).toBe(1);
    await update('archive', current.revision).expect(409);
    await publish('GRADE:' + gradeId, '10');
    const earned = await earn('20.00');
    await saveGrade('/assign/' + staff, {
      revision: await staffRevision(),
      gradeId: null,
    }).expect(201);
    await update('archive', current.revision).expect(201);
    const archived = await getGrade();
    expect(archived.archived).toBe(true);
    await assign(await staffRevision(), archived.revision).expect(409);
    const choices = (await commissions(path)).body as {
      options: { SERVICE: { target: string }[]; RETAIL: { target: string }[] };
    };
    for (const options of [choices.options.SERVICE, choices.options.RETAIL])
      expect(options.map((o) => o.target)).not.toContain('GRADE:' + gradeId);
    await update('restore', archived.revision).expect(201);
    await assign(await staffRevision(), (await getGrade()).revision).expect(
      201,
    );
    const retained = await db.commissionEntry.findUniqueOrThrow({
      where: { id: earned.id },
    });
    expect(retained.gradeId).toBe(gradeId);
    expect(retained.amount.toFixed(2)).toBe('20.00');
    expect(
      await db.auditEvent.count({
        where: { action: 'staff.grade_assigned', targetId: staff },
      }),
    ).toBe(3);
    const cut = await db.service.findUniqueOrThrow({ where: { id: service } });
    await publish('CATEGORY:' + cut.categoryId, '12');
    await earn('24.00');
    await publish('ITEM:' + service, '15', 'FIXED');
    const old = await earn('30.00');
    await publish('STAFF:' + staff, '0');
    await earn('0.00');
    await publish('STAFF:' + staff, '0', 'DISABLED');
    await earn('30.00');
    await publish('STAFF:' + staff, '10');
    await expect(
      db.commissionEntry.update({ where: { id: old.id }, data: { amount: 0 } }),
    ).rejects.toThrow();
    await expect(
      db.commissionRule.delete({ where: { id: old.ruleId! } }),
    ).rejects.toThrow();
    const stylist = await db.user.create({
      data: {
        email: 'own@example.test',
        passwordHash: 'fixture',
        role: 'STYLIST',
      },
    });
    const second = await db.staff.create({
      data: { displayName: 'Second', employeeCode: 'SEC', userId: stylist.id },
    });
    const { id, line, revision, item, bill } = await create();
    await checkout.addLine(
      id,
      {
        ...line,
        requestId: randomUUID(),
        revision,
        staffId: second.id,
        quantity: '1',
      },
      { id: owner, role: 'OWNER', email: 'owner@example.test' },
    );
    await call(item + '/discount')
      .send({ ...offer, revision: (await checkout.get(id)).revision })
      .expect(200);
    await call(bill)
      .send({ ...offer, revision: (await checkout.get(id)).revision })
      .expect(200);
    const payload = cash((await checkout.get(id)).revision, '252');
    await db.$executeRaw`ALTER TABLE audit_events ADD CONSTRAINT reject_earning CHECK(action <> 'commission.posted') NOT VALID`;
    try {
      await call(id + '/post', 'post')
        .send(payload)
        .expect(503);
    } finally {
      await db.$executeRaw`ALTER TABLE audit_events DROP CONSTRAINT reject_earning`;
    }
    expect(
      await db.commissionEntry.count({ where: { line: { saleId: id } } }),
    ).toBe(0);
    expect((await checkout.get(id)).status).toBe('DRAFT');
    await call(id + '/post', 'post')
      .send(payload)
      .expect(200);
    const report = await commissions(
      'commissions/report?staffId=' + second.id,
    ).expect(200);
    expect(report.body).toMatchObject({
      earnings: { net: '15.00' },
      items: [{ item: 'Cut', staffName: 'Second', amount: '15.00' }],
    });
    const cutoff = (report.body as { cutoff: string }).cutoff;
    const exportUrl =
      'commissions/report/export?staffId=' +
      second.id +
      '&cutoff=' +
      encodeURIComponent(cutoff) +
      '&format=';
    await commissions(exportUrl + 'xlsx', 'post', false).expect(403);
    await commissions(exportUrl + 'csv', 'post').expect(400);
    await commissions(exportUrl + 'pdf&page=2', 'post').expect(400);
    await commissions('commissions/report?cutoff=invalid').expect(400);
    await commissions(exportUrl + 'pdf', 'post')
      .expect(201)
      .expect('Content-Type', /pdf/)
      .expect('Cache-Control', /no-store/);
    const workbook = await app
      .get(CommissionsService)
      .download(
        readReportPeriod({ staffId: second.id, cutoff }),
        'xlsx',
        owner,
      );
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(Uint8Array.from(workbook.file).buffer);
    expect(book.worksheets[0].getCell('B9').value).toBe(15);
    expect(book.worksheets[1].rowCount).toBe(2);
    expect(book.worksheets[1].getCell('D2').value).toBe('Second');
    expect(book.worksheets[1].getCell('J2').value).toBe(15);
    expect(
      await db.auditEvent.count({
        where: { action: 'report.commissions_export' },
      }),
    ).toBe(2);
    const entry = await db.commissionEntry.findUniqueOrThrow({
      where: { lineId: line.requestId },
    });
    expect(entry.amount.toFixed(2)).toBe('16.20');
    expect(JSON.stringify(await checkout.receipt(id))).not.toMatch(
      /commission|gradeId|ruleId/,
    );
    role = 'STYLIST';
    try {
      await commissions('me/commissions').expect(403);
      sessionUser = stylist.id;
      await commissions('me/commissions?staffId=' + staff).expect(400);
      const own = await commissions('me/commissions')
        .expect(200)
        .expect('Cache-Control', 'no-store');
      expect(own.body).toMatchObject({
        earnings: { service: '15.00', net: '15.00' },
      });
      expect(own.text).not.toMatch(
        /grade|staff|receipt|basis|rule|items|Second/i,
      );
    } finally {
      role = 'OWNER';
      sessionUser = owner;
    }
  });
  it('reverses retail commission by cumulative quantity with final-cent reconciliation', async () => {
    const db = prisma.client;
    const product = await db.product.create({
      data: { sku: 'COM', name: 'Lotion', unit: 'box', sellingPrice: '10' },
    });
    const detail = await app.get(ValuationService).detail(product.id);
    await stock('adjustments', 'post')
      .send({
        productId: product.id,
        revision: detail.revision,
        requestId: randomUUID(),
        kind: 'GAIN',
        quantity: '4',
        unitCost: '1',
        reason: 'Opening stock',
      })
      .expect(201);
    await publish('DEFAULT', '3.3333', 'PERCENT', 'RETAIL');
    const checkout = app.get(CheckoutService);
    const sale = await checkout.create(randomUUID(), owner);
    const id = sale.id,
      lineId = randomUUID();
    const line = {
      kind: 'product' as const,
      requestId: lineId,
      itemId: product.id,
      revision: sale.revision,
      quantity: '3',
      unitPrice: null,
      staffId: staff,
    };
    const actor = {
      id: owner,
      role: 'OWNER' as const,
      email: 'owner@example.test',
    };
    const first = await checkout.addLine(id, line, actor);
    const final = await checkout.addLine(
      id,
      {
        ...line,
        requestId: randomUUID(),
        revision: first.revision,
        quantity: '1',
        staffId: null,
      },
      actor,
    );
    await call(id + '/post', 'post')
      .send(cash(final.revision, '40'))
      .expect(200);
    const entry = await db.commissionEntry.findUniqueOrThrow({
      where: { lineId },
    });
    expect(entry.amount.toFixed(2)).toBe('1.00');
    expect(
      await db.commissionEntry.count({
        where: { line: { saleId: id }, decision: 'UNASSIGNED' },
      }),
    ).toBe(1);
    await publish('DEFAULT', '9', 'FIXED', 'RETAIL');
    const { id: paymentId } = await db.payment.findFirstOrThrow({
      where: { saleId: id },
    });
    const selection = {
      kind: 'REFUND',
      lines: [{ lineId, quantity: '1', disposition: 'DAMAGED' }],
    };
    const path = id + '/reversals';
    for (const expected of ['-0.33', '-0.34', '-0.33']) {
      const response = await call(path + '/preview', 'post')
        .send(selection)
        .expect(200);
      const { preview } = response.body as { preview: { revision: string } };
      const payload = {
        ...selection,
        revision: preview.revision,
        requestId: randomUUID(),
        reason: 'Returned lotion',
        confirmed: true,
        payments: [{ paymentId, amount: '10' }],
      };
      const posted = await call(path, 'post').send(payload).expect(201);
      await call(path, 'post').send(payload).expect(201);
      const correction = await db.commissionEntry.findFirstOrThrow({
        where: {
          reversalLine: { reversalId: (posted.body as { id: string }).id },
        },
      });
      expect(correction.amount.toFixed(2)).toBe(expected);
      expect(correction.originalId).toBe(entry.id);
    }
    expect(
      await db.commissionEntry.count({ where: { originalId: entry.id } }),
    ).toBe(3);
  });
  it('versions owner policies, taxes discounted net, and reprints immutable totals', async () => {
    role = 'OWNER';
    await publish('STAFF:' + staff, '10');
    const db = prisma.client,
      checkout = app.get(CheckoutService);
    const { id, bill, revision } = await create();
    await call(bill)
      .send({ ...offer, revision })
      .expect(200);
    const admin = (method: 'get' | 'post') =>
      request(app.getHttpServer())
        [method]('/api/v1/admin/tax-policies')
        .set('Origin', origin)
        .set('Cookie', 'salon_session=' + token)
        .set('X-CSRF-Token', csrfTokenFor(token));
    role = 'MANAGER';
    await admin('get').expect(403);
    await admin('post').send({}).expect(403);
    role = 'OWNER';
    const { items } = (await admin('get').expect(200)).body as {
      items: { key: string }[];
    };
    const classifications = Object.fromEntries(
      items.map(({ key }) => [key, 'TAXABLE']),
    );
    const effectiveDate = new Date(Date.now() + 330 * 60000)
      .toISOString()
      .slice(0, 10);
    const config = {
      mode: 'EXCLUSIVE',
      rate: '12.5',
      effectiveDate,
      classifications,
      version: 0,
    };
    for (const invalid of [
      { rate: '-5' },
      { rate: '100.01' },
      { effectiveDate: '2026-02-30' },
      { classifications: {} },
      { mode: 'OTHER' },
      { taxAmount: '3' },
    ])
      await admin('post')
        .send({ ...config, ...invalid })
        .expect(400);
    const future = { ...config, effectiveDate: '2099-01-01' };
    await db.$executeRaw`ALTER TABLE audit_events ADD CONSTRAINT reject_policy CHECK (action <> 'tax.policy_published') NOT VALID`;
    try {
      await admin('post').send(future).expect(503);
      expect(await db.taxPolicy.count()).toBe(0);
    } finally {
      await db.$executeRaw`ALTER TABLE audit_events DROP CONSTRAINT reject_policy`;
    }
    await admin('post').send(future).expect(201);
    expect((await checkout.get(id)).taxPolicyId).toBeNull();
    await admin('post')
      .send({ ...future, version: 1 })
      .expect(409);
    await admin('post')
      .send({ ...config, version: 1 })
      .expect(201);
    const overview = () => db.$transaction((tx) => dashboard(tx, period({})));
    const baseline = await overview();
    async function verifyOverview(net: string, tax: string, earned: string) {
      const current = await overview();
      const report = await db.$transaction((tx) =>
        salesReport(tx, reportRange({})),
      );
      expect(report.sales).toEqual(current.sales);
      expect(report.difference).toBe('0.00');
      const change = (after: string, before: string) =>
        new Prisma.Decimal(after).minus(before).toFixed(2);
      expect(change(current.sales.net, baseline.sales.net)).toBe(net);
      expect(change(current.sales.tax, baseline.sales.tax)).toBe(tax);
      expect(change(current.sales.discounts, baseline.sales.discounts)).toBe(
        '20.00',
      );
      expect(change(current.commission, baseline.commission)).toBe(earned);
    }
    const draft = await checkout.get(id);
    expect(draft.payable).toBe('202.50');
    const payload = cash(draft.revision, '202.50');
    await call(id + '/post', 'post')
      .send(payload)
      .expect(409);
    const post = {
      ...payload,
      taxPolicyId: draft.taxPolicyId,
      payments: [
        { method: 'CASH', amount: '200' },
        { method: 'CARD', amount: '2.50', reference: 'TEST-123' },
      ],
    };
    await call(id + '/post', 'post')
      .send({ ...post, payments: [{ method: 'CASH', amount: '180' }] })
      .expect(409);
    await call(id + '/post', 'post')
      .send(post)
      .expect(200);
    await verifyOverview('180.00', '22.50', '18.00');
    const receipt = await checkout.receipt(id);
    expect(receipt).toMatchObject({
      subtotal: '200.00',
      total: '202.50',
      tax: { mode: 'EXCLUSIVE', excluding: '180.00', amount: '22.50' },
      lines: [{ taxClass: 'TAXABLE', taxAmount: '22.50' }],
    });
    const selection = {
      kind: 'VOID',
      lines: [
        { lineId: draft.lines[0].id, quantity: '2', disposition: 'SERVICE' },
      ],
    };
    const path = id + '/reversals';
    await call(path + '/preview', 'post')
      .send({ ...selection, kind: 'REFUND' })
      .expect(409);
    const quote = await call(path + '/preview', 'post')
      .send(selection)
      .expect(200);
    const { preview } = quote.body as { preview: { revision: string } };
    const payments = (await db.payment.findMany({ where: { saleId: id } })).map(
      (x) => ({
        paymentId: x.id,
        amount: x.amount.toFixed(2),
        reference: x.method === 'CASH' ? undefined : 'VOID-123',
      }),
    );
    const correction = {
      ...selection,
      revision: preview.revision,
      requestId: randomUUID(),
      confirmed: true,
      reason: 'Wrong transaction',
      payments,
    };
    await call(path, 'post')
      .send({ ...correction, payments: [payments[0]] })
      .expect(409);
    const result = await call(path, 'post').send(correction).expect(201);
    await call(
      path + '/' + (result.body as { id: string }).id + '/receipt',
      'get',
    )
      .expect(200)
      .expect(({ body }) =>
        expect(body).toMatchObject({
          kind: 'VOID',
          tax: '22.50',
          total: '202.50',
          lines: [{ billDiscount: '20.00' }],
        }),
      );
    await call(path, 'post')
      .send({ ...correction, requestId: randomUUID() })
      .expect(409);
    const next = await create();
    const oldPolicy = (await checkout.get(next.id)).taxPolicyId;
    await admin('post')
      .send({ ...config, version: 2, mode: 'INCLUSIVE' })
      .expect(201);
    const included = await checkout.get(next.id);
    expect(included.payable).toBe('200.00');
    const nextPost = cash(next.revision, '200');
    await call(next.id + '/post', 'post')
      .send({ ...nextPost, taxPolicyId: oldPolicy })
      .expect(409);
    await call(next.id + '/post', 'post')
      .send({ ...nextPost, taxPolicyId: included.taxPolicyId })
      .expect(200);
    expect(await checkout.receipt(next.id)).toMatchObject({
      total: '200.00',
      tax: { amount: '22.22', excluding: '177.78' },
    });
    const earned = await db.commissionEntry.findUniqueOrThrow({
      where: { lineId: draft.lines[0].id },
      include: { corrections: true },
    });
    expect(earned.amount.toFixed(2)).toBe('18.00');
    expect(earned.corrections[0].amount.toFixed(2)).toBe('-18.00');
    await verifyOverview('177.78', '22.22', '17.78');
    const inclusiveEntry = await db.commissionEntry.findUniqueOrThrow({
      where: { lineId: included.lines[0].id },
    });
    expect(inclusiveEntry.basis.toFixed(2)).toBe('177.78');
    expect(inclusiveEntry.amount.toFixed(2)).toBe('17.78');
    expect(await checkout.receipt(id)).toEqual(receipt);
    await call(id + '/post', 'post')
      .send(post)
      .expect(200);
    expect(
      await db.auditEvent.count({ where: { action: 'tax.policy_published' } }),
    ).toBe(3);
    await expect(
      db.taxPolicy.update({
        where: { id: draft.taxPolicyId! },
        data: { rate: 1 },
      }),
    ).rejects.toThrow();
    await admin('post')
      .send({
        ...config,
        version: 3,
        mode: 'NONE',
        rate: '0',
        classifications: {},
      })
      .expect(201);
  });

  it('rejects invalid reductions and rolls back when audit insertion fails', async () => {
    const { id, item, bill, revision } = await create();
    await call(item + '/discount')
      .send({ ...offer, kind: 'FIXED_AMOUNT', value: '150', revision })
      .expect(200);
    const checkout = app.get(CheckoutService);
    const before = await checkout.get(id);
    await call(item)
      .send({ quantity: '1', staffId: staff, revision: before.revision })
      .expect(409);
    await prisma.client
      .$executeRaw`ALTER TABLE audit_events ADD CONSTRAINT test_audit_failure CHECK (action <> 'sale.bill_discount_set') NOT VALID`;
    await call(bill)
      .send({ ...offer, revision: before.revision })
      .expect(503);
    expect(await checkout.get(id)).toEqual(before);
  });

  it('serializes grade retirement against concurrent employee assignment', async () => {
    role = 'OWNER';
    const db = prisma.client;
    const person = await db.staff.create({
      data: { displayName: 'Trainee', employeeCode: 'GRADE-RACE' },
    });
    const grade = await db.staffGrade.create({ data: { name: 'Training' } });
    const path = 'commissions/grades/';
    const revision = grade.updatedAt.toISOString();
    const [assign, archive] = await Promise.all([
      commissions(path + 'assign/' + person.id, 'post').send({
        gradeId: grade.id,
        gradeRevision: revision,
        revision: person.updatedAt.toISOString(),
      }),
      commissions(path + grade.id + '/archive', 'post').send({ revision }),
    ]);
    expect([assign.status, archive.status].sort()).toEqual([201, 409]);
    const current = await db.staff.findUniqueOrThrow({
      where: { id: person.id },
    });
    const final = await db.staffGrade.findUniqueOrThrow({
      where: { id: grade.id },
    });
    expect(current.gradeId).toBe(assign.status === 201 ? grade.id : null);
    expect(Boolean(final.archivedAt)).toBe(archive.status === 201);
    expect(
      await db.auditEvent.count({
        where: {
          targetId: { in: [grade.id, person.id] },
          action: { startsWith: 'staff.grade_' },
        },
      }),
    ).toBe(1);
  });
});
