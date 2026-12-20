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
      controllers: [CheckoutController, CheckoutDiscountController],
      providers: [
        PrismaService,
        CheckoutService,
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
      await tx.$executeRaw`UPDATE goods_receipts SET status='POSTED',receipt_number=1,supplier_name_snapshot='Supplier',total_cost=50,posted_by_user_id=${owner}::uuid,posted_at=now(),posting_revision=updated_at WHERE id=${receipt}::uuid`;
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
      const draft = await checkout.fromAppointment(visit.id, owner);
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
    }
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
});
