import { prepareReward } from './rewards';
import { eligible } from './packages';
import { prepareUsage } from '../inventory/recipes';
import { enableCostSnapshots } from '../inventory/cost-policy';
import { calculateTax, currentPolicy } from './tax';
import { createHash } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import type { readSalePost } from './checkout.dto';
import { hasCapability } from '../../auth/access';
import type { AuthUser } from '../../auth/auth.service';
import {
  saleNumber,
  calculateSaleAmounts,
  billInput,
  itemInput,
  PricingError,
} from './sale-amounts';

import { creditBalance } from './advances';
const select = {
  id: true,
  status: true,
  billDiscountKind: true,
  billDiscountValue: true,
  billDiscountAmount: true,
  itemDiscountTotal: true,
  updatedAt: true,
  customerId: true,
  appointmentId: true,
  receiptNumber: true,
  postRequestId: true,
  postRequestHash: true,
  lines: {
    orderBy: { id: 'asc' },
    select: {
      id: true,
      productId: true,
      serviceId: true,
      appointmentServiceId: true,
      staffId: true,
      quantity: true,
      itemDiscountKind: true,
      itemDiscountValue: true,
      itemDiscountAmount: true,
      allocatedBillDiscount: true,
      unitPrice: true,
      unitSnapshot: true,
      nameSnapshot: true,
    },
  },
} satisfies Prisma.SaleSelect;
type Draft = Prisma.SaleGetPayload<{ select: typeof select }>;
type Post = ReturnType<typeof readSalePost>;

function conflict(code: string, message: string) {
  return new ConflictException({ code, message });
}

function ids(values: (string | null)[]) {
  return [...new Set(values.filter((id): id is string => id !== null))];
}

function uuidList(values: string[]) {
  return Prisma.join(values.map((value) => Prisma.sql`${value}::uuid`));
}

function checkPayments(total: Prisma.Decimal, payments: Post['payments']) {
  let paid = new Prisma.Decimal(0);
  for (const { amount, cashTendered } of payments) {
    if (cashTendered !== null && new Prisma.Decimal(cashTendered).lt(amount))
      throw conflict(
        'payment_cash',
        'Cash tendered must cover the cash payment',
      );
    paid = paid.plus(amount);
  }
  if (!paid.eq(total))
    throw conflict(
      'payment_balance',
      'Payments must exactly equal the sale total',
    );
}

@Injectable()
export class SalePostingService {
  constructor(private readonly prisma: PrismaService) {}

  async post(id: string, input: Post, actor: AuthUser) {
    const digest = createHash('sha256')
      .update(
        JSON.stringify({
          revision: input.revision,
          payments: input.payments,
          redemption: input.redemption,
          voucherDigest: input.voucherDigest,
          materials: input.materials,
          taxPolicyId: input.taxPolicyId,
        }),
      )
      .digest('hex');
    try {
      return await this.prisma.client.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM sales WHERE id = ${id}::uuid FOR UPDATE`;
          const draft = await tx.sale.findUnique({
            where: { id, abandonment: null },
            select,
          });
          if (!draft) throw new NotFoundException('Checkout draft not found');
          const discounted =
            draft.billDiscountKind !== null ||
            draft.lines.some((line) => line.itemDiscountKind !== null);
          if (
            !hasCapability(actor.role, 'checkout:post') ||
            (!!input.materials?.length &&
              !hasCapability(actor.role, 'inventory:valuation')) ||
            (discounted && !hasCapability(actor.role, 'checkout:discount'))
          )
            throw new ForbiddenException('You cannot post this sale');
          if (draft.status === 'POSTED') {
            if (
              draft.postRequestId === input.requestId &&
              draft.postRequestHash === digest
            )
              return { id, receiptNumber: saleNumber(draft.receiptNumber) };
            throw conflict('checkout_posted', 'This sale already posted');
          }
          if (draft.updatedAt.toISOString() !== input.revision)
            throw conflict(
              'checkout_stale',
              'The draft changed. Review it before posting',
            );
          let priced = calculateSaleAmounts(
            draft.lines.map((line) => ({
              ...line,
              itemDiscount: itemInput(line),
            })),
            billInput(draft),
          );
          if (priced.payable === null || !draft.lines.length)
            throw conflict(
              'checkout_incomplete',
              'Add items and price every service before posting',
            );
          // Never charge a recalculated discount that differs from the reviewed draft.
          if (
            !draft.itemDiscountTotal.eq(priced.itemDiscountTotal) ||
            !draft.billDiscountAmount.eq(priced.billDiscountAmount) ||
            priced.lines.some((amounts, index) => {
              const line = draft.lines[index];
              return (
                !line.itemDiscountAmount.eq(amounts.itemDiscountAmount) ||
                !line.allocatedBillDiscount.eq(amounts.allocatedBillDiscount)
              );
            })
          )
            throw conflict(
              'checkout_stale',
              'Review and reapply the discounts before posting',
            );
          await tx.$executeRaw`LOCK TABLE tax_policies IN SHARE MODE`;
          await tx.$executeRaw`LOCK TABLE commission_rules IN SHARE MODE`;
          const advance = input.payments.find((p) => p.method === 'ADVANCE');
          if (
            draft.customerId ||
            input.voucherDigest ||
            input.redemption ||
            advance ||
            input.payments.some((p) => p.method === 'CASH')
          )
            await tx.$executeRaw`LOCK TABLE cash_sessions IN SHARE ROW EXCLUSIVE MODE`;
          const postedAt = new Date(
            Math.max(Date.now(), draft.updatedAt.getTime() + 1),
          );
          const payments = [...input.payments];
          const request = input.redemption;
          const use =
            request && draft.customerId && !discounted
              ? (
                  await eligible(tx, draft.customerId, draft.lines, postedAt)
                ).find(
                  (o) =>
                    o.passId === request.passId &&
                    o.lineId === request.lineId &&
                    o.bonus === request.bonus,
                )
              : undefined;
          if (request && !use)
            throw conflict(
              'package_changed',
              'Review customer package availability',
            );
          if (use?.bonus) {
            priced = calculateSaleAmounts(
              draft.lines.map((line) => ({
                ...line,
                unitPrice:
                  line.id === use.lineId
                    ? new Prisma.Decimal(0)
                    : line.unitPrice,
                itemDiscount: null,
              })),
              null,
            );
          } else if (use) {
            payments.push({
              method: 'ADVANCE',
              amount: use.amount,
              reference: 'PACKAGE',
              cashTendered: null,
            });
          }
          const policy = await currentPolicy(tx, postedAt);
          if (policy?.id !== input.taxPolicyId)
            throw conflict('checkout_stale', 'Review the updated tax policy');
          const tax = calculateTax(
            policy,
            draft.lines.map((line, i) => ({
              ...line,
              netAmount: priced.lines[i].netAmount,
            })),
          );
          if (tax.issue)
            throw conflict(tax.issue, 'Review tax settings and totals');
          const total = tax.total;
          checkPayments(total, payments);
          const reward = await prepareReward(
            tx,
            draft.customerId,
            input,
            postedAt,
            total.minus(tax.taxAmount),
          );
          if (
            advance &&
            (!draft.customerId ||
              (await creditBalance(tx, draft.customerId)).lt(advance.amount))
          )
            throw conflict('advance_balance', 'Insufficient customer advance');
          await this.verifyServices(tx, draft);
          const customer = await this.snapshotCustomer(tx, draft);
          const people = await this.snapshotStaff(tx, draft);
          const usage = await prepareUsage(
            tx,
            draft.lines,
            postedAt,
            actor.id,
            input.materials,
          );
          const locationId = await this.checkStock(tx, draft, postedAt);

          for (const [index, line] of draft.lines.entries()) {
            await tx.saleLine.update({
              where: { id: line.id },
              data: {
                ...tax.snapshots[index],
                ...(use?.bonus && use.lineId === line.id
                  ? { unitPrice: 0 }
                  : {}),
                stockLocationId: line.productId ? locationId : null,
                staffNameSnapshot: line.staffId
                  ? people.get(line.staffId)
                  : null,
              },
            });
          }
          const [sequence] = await tx.$queryRaw<
            { value: bigint }[]
          >`SELECT nextval('sale_receipt_number_seq') AS value`;
          await tx.sale.update({
            where: { id },
            data: {
              status: 'POSTED',
              itemDiscountTotal: priced.itemDiscountTotal,
              taxPolicyId: policy?.id,
              taxAmount: tax.taxAmount,
              taxAdded: tax.taxAdded,
              receiptNumber: sequence.value,
              total,
              customerNameSnapshot: customer,
              postedAt,
              updatedAt: postedAt,
              postedByUserId: actor.id,
              postRequestId: input.requestId,
              postRequestHash: digest,
            },
          });
          if (reward)
            await tx.saleReward.create({ data: { saleId: id, ...reward } });
          if (use)
            await tx.passUse.create({
              data: {
                lineId: use.lineId,
                passId: use.passId,
                bonus: use.bonus,
                amount: use.amount,
                originalPrice: use.originalPrice,
              },
            });
          if (payments.length)
            await tx.payment.createMany({
              data: payments.map((payment) => ({
                ...payment,
                saleId: id,
              })),
            });
          if (locationId || usage.length) await enableCostSnapshots(tx);
          if (usage.length) await tx.stockMovement.createMany({ data: usage });
          if (locationId)
            await tx.stockMovement.createMany({
              data: draft.lines.flatMap((line) =>
                line.productId
                  ? [
                      {
                        productId: line.productId,
                        locationId,
                        kind: 'SALE',
                        quantityDelta: line.quantity.negated(),
                        saleLineId: line.id,
                        occurredAt: postedAt,
                        actorUserId: actor.id,
                      },
                    ]
                  : [],
              ),
            });
          const receiptNumber = saleNumber(sequence.value);
          await tx.auditEvent.create({
            data: {
              actorUserId: actor.id,
              action: 'sale.posted',
              targetType: 'Sale',
              targetId: id,
              changes: {
                receiptNumber,
                taxPolicyId: policy?.id ?? null,
                taxAmount: tax.taxAmount.toFixed(2),
                grossSubtotal: priced.grossSubtotal.toFixed(2),
                itemDiscountTotal: priced.itemDiscountTotal.toFixed(2),
                billDiscountAmount: priced.billDiscountAmount.toFixed(2),
                totalDiscount: priced.totalDiscount.toFixed(2),
                total: total.toFixed(2),
                ...(usage.length ? { materialEntries: usage.length } : {}),
                ...(use ? { passId: use.passId, bonus: use.bonus } : {}),
                methods: payments.map(({ method }) => method),
              },
            },
          });
          return { id, receiptNumber };
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
          timeout: 15000,
        },
      );
    } catch (error) {
      if (error instanceof PricingError)
        throw conflict(
          error.code,
          'Review the sale prices and discounts before posting',
        );
      if (error instanceof HttpException) throw error;
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        throw conflict(
          'checkout_request',
          'This posting request is already in use',
        );
      throw new ServiceUnavailableException('Could not confirm sale posting');
    }
  }

  private async verifyServices(tx: Prisma.TransactionClient, draft: Draft) {
    if (draft.appointmentId) {
      const appointment = await tx.appointment.findUnique({
        where: { id: draft.appointmentId },
        select: {
          status: true,
          customerId: true,
          services: {
            select: {
              id: true,
              serviceId: true,
              staffId: true,
              quotedPrice: true,
            },
          },
        },
      });
      const linked = new Map(
        draft.lines
          .filter((line) => line.appointmentServiceId)
          .map((line) => [line.appointmentServiceId, line]),
      );
      if (
        appointment?.status !== 'COMPLETED' ||
        appointment.customerId !== draft.customerId ||
        appointment.services.length !== linked.size ||
        appointment.services.some((service) => {
          const line = linked.get(service.id);
          return (
            !line ||
            service.serviceId !== line.serviceId ||
            service.staffId !== line.staffId ||
            !line.quantity.eq(1) ||
            (service.quotedPrice !== null &&
              !line.unitPrice?.eq(service.quotedPrice))
          );
        })
      )
        throw conflict(
          'checkout_linked',
          'The completed appointment must match this draft',
        );
    }

    const manualServices = ids(
      draft.lines
        .filter((line) => !line.appointmentServiceId)
        .map((line) => line.serviceId),
    );
    if (!manualServices.length) return;
    // Match catalog writes by locking categories before their services.
    await tx.$queryRaw`SELECT id FROM service_categories WHERE id IN (
      SELECT category_id FROM services WHERE id IN (${uuidList(manualServices)})
    ) ORDER BY id FOR SHARE`;
    const active = await tx.$queryRaw<{ id: string }[]>`
      SELECT s.id FROM services s JOIN service_categories c ON c.id = s.category_id
      WHERE s.id IN (${uuidList(manualServices)}) AND s.active AND c.active ORDER BY s.id FOR SHARE OF s
    `;
    if (active.length !== manualServices.length)
      throw conflict(
        'checkout_item',
        'Remove inactive services before posting',
      );
  }

  private async snapshotCustomer(tx: Prisma.TransactionClient, draft: Draft) {
    if (!draft.customerId) return null;
    const [row] = await tx.$queryRaw<
      { name: string; archivedAt: Date | null }[]
    >`
      SELECT display_name AS name, archived_at AS "archivedAt" FROM customers WHERE id = ${draft.customerId}::uuid FOR SHARE
    `;
    if (!row || (!draft.appointmentId && row.archivedAt))
      throw conflict(
        'checkout_customer',
        'Select an active customer or walk-in before posting',
      );
    return row.name;
  }

  private async snapshotStaff(tx: Prisma.TransactionClient, draft: Draft) {
    const staffIds = ids(draft.lines.map((line) => line.staffId));
    const rows = staffIds.length
      ? await tx.$queryRaw<
          { id: string; name: string; archivedAt: Date | null }[]
        >`
      SELECT id, display_name AS name, archived_at AS "archivedAt" FROM staff
      WHERE id IN (${uuidList(staffIds)}) ORDER BY id FOR SHARE
    `
      : [];
    const staff = new Map(rows.map((row) => [row.id, row]));
    if (
      draft.lines.some(
        (line) =>
          !line.appointmentServiceId &&
          line.staffId &&
          staff.get(line.staffId)?.archivedAt !== null,
      )
    )
      throw conflict(
        'checkout_staff',
        'Choose active staff for unlinked lines before posting',
      );
    return new Map(rows.map(({ id, name }) => [id, name]));
  }

  private async checkStock(
    tx: Prisma.TransactionClient,
    draft: Draft,
    postedAt: Date,
  ) {
    const products = ids(draft.lines.map((line) => line.productId));
    if (!products.length) return null;
    const items = await tx.$queryRaw<
      { id: string; unit: string; active: boolean }[]
    >`
      SELECT id, unit, active FROM products WHERE id IN (${uuidList(products)}) ORDER BY id FOR UPDATE
    `;
    const eligible = new Map(
      items.filter(({ active }) => active).map(({ id, unit }) => [id, unit]),
    );
    if (
      draft.lines.some(
        (line) =>
          line.productId && eligible.get(line.productId) !== line.unitSnapshot,
      )
    )
      throw conflict(
        'checkout_retail_changed',
        'Remove inactive products or re-add products whose unit changed',
      );
    const [location] = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM stock_locations WHERE code = 'RETAIL' AND kind = 'RETAIL' AND archived_at IS NULL FOR SHARE
    `;
    if (!location)
      throw new ServiceUnavailableException(
        'Retail stock location is unavailable',
      );

    const stock = await tx.$queryRaw<
      { productId: string; quantity: Prisma.Decimal }[]
    >`
      SELECT product_id "productId", sum(quantity) quantity
      FROM lot_balances
      WHERE location_id = ${location.id}::uuid
        AND product_id IN (${uuidList(products)})
        AND (expires_on IS NULL OR expires_on >= (${postedAt}::timestamptz AT TIME ZONE 'Asia/Colombo')::date)
      GROUP BY product_id
    `;
    const available = new Map(
      stock.map((row) => [row.productId, row.quantity]),
    );
    const required = new Map<string, Prisma.Decimal>();
    for (const line of draft.lines) {
      if (line.productId)
        required.set(
          line.productId,
          (required.get(line.productId) ?? new Prisma.Decimal(0)).plus(
            line.quantity,
          ),
        );
    }
    for (const [productId, quantity] of required) {
      if ((available.get(productId) ?? new Prisma.Decimal(0)).lt(quantity)) {
        throw new ConflictException({
          code: 'checkout_stock',
          message: 'Insufficient retail stock',
          productId,
        });
      }
    }
    return location.id;
  }
}
