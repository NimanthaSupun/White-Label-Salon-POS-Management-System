import { calculateTax, currentPolicy } from './tax';
import { discountEntryEnabled } from './discount-entry';
import { createHash } from 'node:crypto';
import {
  ConflictException,
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { hasCapability } from '../../auth/access';
import type { AuthUser } from '../../auth/auth.service';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import type {
  readCustomer,
  readDiscount,
  readLineCreate,
  readLineUpdate,
} from './checkout.dto';

import {
  calculateSaleAmounts,
  PricingError,
  maxLines,
  maxSubtotal,
  billInput,
  itemInput,
  saleNumber,
  subtotal,
  type LineValue,
} from './sale-amounts';

const pageSize = 20;
const headerSelect = {
  id: true,
  appointmentId: true,
  customerId: true,
  updatedAt: true,
  currency: true,
  status: true,
  total: true,
  receiptNumber: true,
  postedAt: true,
  customerNameSnapshot: true,
  customer: { select: { displayName: true } },
} satisfies Prisma.SaleSelect;
const select = {
  ...headerSelect,
  taxPolicy: true,
  taxAmount: true,
  taxAdded: true,
  grossSubtotal: true,
  billDiscountKind: true,
  billDiscountValue: true,
  billDiscountReason: true,
  billDiscountAmount: true,
  itemDiscountTotal: true,
  totalDiscount: true,
  rewards: { select: { earned: true } },
  payments: {
    orderBy: { method: 'asc' },
    select: { method: true, amount: true, cashTendered: true, reference: true },
  },
  lines: {
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      passUse: {
        select: {
          bonus: true,
          pass: { select: { plan: { select: { name: true } } } },
        },
      },
      serviceId: true,
      productId: true,
      appointmentServiceId: true,
      staffId: true,
      staffNameSnapshot: true,
      requestHash: true,
      quantity: true,
      unitPrice: true,
      itemDiscountKind: true,
      itemDiscountValue: true,
      itemDiscountReason: true,
      itemDiscountAmount: true,
      allocatedBillDiscount: true,
      taxClass: true,
      taxAmount: true,
      netAmount: true,
      grossAmount: true,
      variablePrice: true,
      nameSnapshot: true,
      unitSnapshot: true,
      staff: { select: { displayName: true } },
    },
  },
} satisfies Prisma.SaleSelect;

type Draft = Prisma.SaleGetPayload<{ select: typeof select }>;
type Header = Prisma.SaleGetPayload<{ select: typeof headerSelect }>;
function summary({
  id,
  appointmentId,
  customerId,
  currency,
  customer,
  updatedAt,
  status,
  total,
  receiptNumber,
  postedAt,
  customerNameSnapshot,
}: Header) {
  return {
    id,
    appointmentId,
    customerId,
    currency,
    customerName:
      status === 'POSTED'
        ? customerNameSnapshot
        : (customer?.displayName ?? null),
    status,
    total: total?.toFixed(2) ?? null,
    receiptNumber: saleNumber(receiptNumber),
    postedAt,
    revision: updatedAt.toISOString(),
  };
}

const priceAction = 'sale.variable_price';
type CartLine = Draft['lines'][number];
function canDiscount(actor: AuthUser) {
  return hasCapability(actor.role, 'checkout:discount');
}
function checkFinancialEdit(draft: Draft, actor: AuthUser) {
  if (draft.totalDiscount.gt(0) && !canDiscount(actor))
    throw new ForbiddenException('Only the owner can edit discounted items');
}
async function toDraft(
  tx: Prisma.TransactionClient,
  draft: Draft,
  showReasons = false,
) {
  const posted = draft.status === 'POSTED';
  const policy = posted ? draft.taxPolicy : await currentPolicy(tx);
  const preview = posted ? null : calculateTax(policy, draft.lines);
  const taxAmount = preview?.taxAmount ?? draft.taxAmount;
  const taxAdded = preview?.taxAdded ?? draft.taxAdded;
  const { lines, payments, ...header } = draft;
  const gross = header.grossSubtotal ?? subtotal(lines);
  const unpriced = lines.filter((line) => line.unitPrice === null).length;
  const payable =
    header.total ??
    (unpriced || !lines.length || preview?.issue
      ? null
      : gross.minus(header.totalDiscount).plus(taxAdded));

  return {
    ...summary(header),
    taxPolicyId: policy?.id ?? null,
    taxIssue: preview?.issue ?? null,
    tax: {
      mode: policy?.mode ?? 'NONE',
      rate: policy?.rate.toString() ?? '0',
      amount: taxAmount.toFixed(2),
      excluding: payable?.minus(taxAmount).toFixed(2) ?? null,
    },
    subtotal: gross.toFixed(2),
    discountEntryEnabled,
    hasDiscount: header.totalDiscount.gt(0),
    billDiscount: header.billDiscountKind
      ? {
          ...billInput(draft),
          ...(showReasons && header.status === 'DRAFT'
            ? { reason: header.billDiscountReason }
            : {}),
        }
      : null,
    billDiscountAmount: header.billDiscountAmount.toFixed(2),
    itemDiscountTotal: header.itemDiscountTotal.toFixed(2),
    totalDiscount: header.totalDiscount.toFixed(2),
    payable: payable?.toFixed(2) ?? null,
    ...(draft.rewards ? { earnedPoints: draft.rewards.earned.toString() } : {}),
    payments: payments.map(({ method, amount, cashTendered, reference }) => ({
      method,
      amount: amount.toFixed(2),
      cashTendered: cashTendered?.toFixed(2) ?? null,
      change: cashTendered?.minus(amount).toFixed(2) ?? null,
      reference,
    })),
    unpriced,
    lines: lines.map((line, index) => ({
      taxClass: (preview?.snapshots[index] ?? line).taxClass,
      taxAmount: (preview?.snapshots[index] ?? line).taxAmount.toFixed(2),
      id: line.id,
      kind: line.serviceId ? 'service' : 'product',
      name: line.passUse
        ? line.nameSnapshot +
          ' · ' +
          line.passUse.pass.plan.name +
          (line.passUse.bonus ? ' (complimentary)' : ' (prepaid)')
        : line.nameSnapshot,
      unit: line.unitSnapshot,
      staffId: line.staffId,
      staffName:
        header.status === 'POSTED'
          ? line.staffNameSnapshot
          : (line.staff?.displayName ?? null),
      fromAppointment: line.appointmentServiceId !== null,
      quantity: line.quantity.toFixed(line.serviceId ? 0 : 3),
      variablePrice: line.variablePrice,
      unitPrice: line.unitPrice?.toFixed(2) ?? null,
      itemDiscount: line.itemDiscountKind
        ? {
            ...itemInput(line),
            ...(showReasons && header.status === 'DRAFT'
              ? { reason: line.itemDiscountReason }
              : {}),
          }
        : null,
      itemDiscountAmount: line.itemDiscountAmount.toFixed(2),
      allocatedBillDiscount: line.allocatedBillDiscount.toFixed(2),
      netAmount: line.netAmount?.toFixed(2) ?? null,
      lineTotal: line.grossAmount?.toFixed(2) ?? null,
    })),
  };
}

function conflict(code: string, message: string) {
  return new ConflictException({ code, message });
}

function checkSubtotal(lines: LineValue[]) {
  if (subtotal(lines).gt(maxSubtotal))
    throw conflict('checkout_total', 'The draft exceeds the maximum subtotal');
}

@Injectable()
export class CheckoutService {
  constructor(private readonly prisma: PrismaService) {}

  async list(page: number, status: 'DRAFT' | 'POSTED' = 'DRAFT') {
    const rows = await this.prisma.client.sale
      .findMany({
        where: { status, abandonment: null },
        select: headerSelect,
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize + 1,
      })
      .catch(() => {
        throw new ServiceUnavailableException(
          'Checkout drafts are unavailable',
        );
      });
    return {
      items: rows.slice(0, pageSize).map(summary),
      page,
      hasNext: rows.length > pageSize,
    };
  }

  async staff() {
    return this.prisma.client.staff
      .findMany({
        where: { archivedAt: null },
        select: { id: true, displayName: true, employeeCode: true },
        orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
      })
      .catch(() => {
        throw new ServiceUnavailableException('Staff choices are unavailable');
      });
  }

  async get(id: string, actor?: AuthUser) {
    const draft = await this.prisma.client.sale
      .findUnique({ where: { id, abandonment: null }, select })
      .catch(() => {
        throw new ServiceUnavailableException('Checkout draft is unavailable');
      });
    if (!draft) throw new NotFoundException('Checkout draft not found');
    return toDraft(this.prisma.client, draft, actor && canDiscount(actor));
  }

  async receipt(id: string) {
    const sale = await this.get(id);
    const { currency, status, postedAt, receiptNumber, total } = sale;
    if (status !== 'POSTED' || !postedAt || !receiptNumber || total === null)
      throw new NotFoundException('Posted receipt not found');

    const salon = await this.prisma.client.salonSettings
      .findUnique({
        where: { id: 'default' },
        select: {
          businessName: true,
          logoUrl: true,
          address: true,
          phone: true,
          brNumber: true,
        },
      })
      .catch(() => {
        throw new ServiceUnavailableException(
          'Receipt branding is unavailable',
        );
      });

    return {
      salon,
      receiptNumber,
      postedAt,
      currency,
      total,
      ...(sale.tax.mode === 'NONE' ? {} : { tax: sale.tax }),
      subtotal: sale.subtotal,
      hasDiscount: sale.hasDiscount,
      itemDiscountTotal: sale.itemDiscountTotal,
      billDiscountAmount: sale.billDiscountAmount,
      totalDiscount: sale.totalDiscount,
      lines: sale.lines.map(
        ({
          id,
          name,
          unit,
          quantity,
          unitPrice,
          lineTotal,
          itemDiscountAmount,
          allocatedBillDiscount,
          taxClass,
          taxAmount,
          netAmount,
        }) => ({
          id,
          name,
          unit,
          quantity,
          unitPrice,
          lineTotal,
          itemDiscountAmount,
          allocatedBillDiscount,
          ...(sale.tax.mode === 'NONE' ? {} : { taxClass, taxAmount }),
          netAmount,
        }),
      ),
      ...(sale.earnedPoints ? { earnedPoints: sale.earnedPoints } : {}),
      payments: sale.payments.map(
        ({ method, amount, cashTendered, change }) => ({
          method,
          amount,
          cashTendered,
          change,
        }),
      ),
    };
  }

  async create(id: string, actor: string) {
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        const draft = await tx.sale.create({
          data: { id, cashierUserId: actor },
          select,
        });
        await this.audit(tx, 'sale.draft_created', id, actor);
        return toDraft(tx, draft);
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const existing = await this.prisma.client.sale
          .findUnique({
            where: { id, abandonment: null },
            select: { ...select, cashierUserId: true },
          })
          .catch(() => null);
        if (existing?.cashierUserId === actor && !existing.appointmentId)
          return toDraft(this.prisma.client, existing);
        if (existing)
          throw conflict('checkout_request', 'Start a new checkout request');
      }
      throw new ServiceUnavailableException(
        'Could not confirm the checkout draft',
      );
    }
  }

  async fromAppointment(id: string, actor: string) {
    try {
      return await this.prisma.client.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM appointments WHERE id = ${id}::uuid FOR UPDATE`;
          const existing = await tx.sale.findUnique({
            where: { appointmentId: id },
            select,
          });
          if (existing) return toDraft(tx, existing);
          const appointment = await tx.appointment.findUnique({
            where: { id },
            select: {
              status: true,
              customerId: true,
              services: {
                orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
                select: {
                  id: true,
                  serviceId: true,
                  staffId: true,
                  serviceNameSnapshot: true,
                  quotedPrice: true,
                },
              },
            },
          });
          if (!appointment)
            throw new NotFoundException('Appointment not found');
          if (
            appointment.status !== 'COMPLETED' ||
            !appointment.services.length
          )
            throw conflict(
              'checkout_appointment',
              'Only completed appointments with services can open a checkout',
            );
          if (appointment.services.length > maxLines)
            throw conflict(
              'checkout_line_limit',
              'The appointment exceeds the draft line limit',
            );
          const lines = appointment.services.map((service) => ({
            serviceId: service.serviceId,
            appointmentServiceId: service.id,
            staffId: service.staffId,
            nameSnapshot: service.serviceNameSnapshot,
            unitSnapshot: 'service',
            quantity: new Prisma.Decimal(1),
            unitPrice: service.quotedPrice,
            variablePrice: service.quotedPrice === null,
          }));
          checkSubtotal(lines);
          const draft = await tx.sale.create({
            data: {
              appointmentId: id,
              customerId: appointment.customerId,
              cashierUserId: actor,
              lines: { create: lines },
            },
            select,
          });
          await this.audit(
            tx,
            'sale.appointment_draft_created',
            draft.id,
            actor,
            id,
          );
          return toDraft(tx, draft);
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException(
        'Could not open the appointment checkout',
      );
    }
  }

  changeCustomer(id: string, input: ReturnType<typeof readCustomer>) {
    return this.edit(id, async (tx, draft) => {
      this.checkRevision(draft, input.revision);
      if (draft.appointmentId)
        throw conflict(
          'checkout_customer_linked',
          'This draft uses the appointment customer',
        );
      if (input.customerId) {
        const [customer] = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM customers WHERE id = ${input.customerId}::uuid AND archived_at IS NULL FOR SHARE
        `;
        if (!customer)
          throw conflict('checkout_customer', 'Select an active customer');
      }
      return toDraft(
        tx,
        await tx.sale.update({
          where: { id },
          data: {
            customerId: input.customerId,
            updatedAt: this.nextRevision(draft),
          },
          select,
        }),
      );
    });
  }

  addLine(
    id: string,
    { revision, requestId, ...input }: ReturnType<typeof readLineCreate>,
    actor: AuthUser,
  ) {
    const requestHash = createHash('sha256')
      .update(JSON.stringify(input))
      .digest('hex');
    return this.edit(id, async (tx, draft) => {
      checkFinancialEdit(draft, actor);
      const saved = draft.lines.find((line) => line.id === requestId);
      if (saved) {
        if (saved.requestHash === requestHash) return toDraft(tx, draft);
        throw conflict(
          'checkout_request',
          'This request already added a different line',
        );
      }
      this.checkRevision(draft, revision);
      if (draft.lines.length >= maxLines)
        throw conflict(
          'checkout_line_limit',
          'A draft can contain up to 50 lines',
        );
      const catalog = await this.catalogItem(tx, input.kind, input.itemId);
      const values = await this.lineValues(
        tx,
        input.kind === 'service',
        catalog.variablePrice,
        catalog.unitPrice,
        input,
      );
      checkSubtotal([...draft.lines, values]);
      const added = await tx.saleLine.create({
        select: select.lines.select,
        data: {
          id: requestId,
          requestHash,
          saleId: id,
          ...catalog,
          ...values,
        },
      });
      await this.auditPrice(tx, id, actor, added, null, added.unitPrice);
      if (draft.totalDiscount.gt(0))
        return this.reprice(tx, draft, actor, [...draft.lines, added]);
      return this.touch(tx, draft);
    });
  }

  updateLine(
    id: string,
    lineId: string,
    input: ReturnType<typeof readLineUpdate>,
    actor: AuthUser,
  ) {
    return this.edit(id, async (tx, draft) => {
      checkFinancialEdit(draft, actor);
      this.checkRevision(draft, input.revision);
      const line = draft.lines.find((entry) => entry.id === lineId);
      if (!line) throw new NotFoundException('Checkout line not found');
      const values = line.appointmentServiceId
        ? this.appointmentLineValues(line, input)
        : await this.lineValues(
            tx,
            !!line.serviceId,
            line.variablePrice,
            line.unitPrice,
            input,
          );
      checkSubtotal(
        draft.lines.map((entry) => (entry.id === lineId ? values : entry)),
      );
      await this.auditPrice(
        tx,
        id,
        actor,
        line,
        line.unitPrice,
        values.unitPrice,
      );
      if (draft.totalDiscount.gt(0))
        return this.reprice(
          tx,
          draft,
          actor,
          draft.lines.map((l) => (l.id === lineId ? { ...l, ...values } : l)),
          { lineId, values },
        );
      await tx.saleLine.update({ where: { id: lineId }, data: values });
      return this.touch(tx, draft);
    });
  }

  removeLine(id: string, lineId: string, revision: string, actor: AuthUser) {
    return this.edit(id, async (tx, draft) => {
      checkFinancialEdit(draft, actor);
      this.checkRevision(draft, revision);
      const line = draft.lines.find((entry) => entry.id === lineId);
      if (!line) throw new NotFoundException('Checkout line not found');
      if (line.appointmentServiceId)
        throw conflict(
          'checkout_linked',
          'The completed appointment service stays attached',
        );
      await tx.saleLine.delete({ where: { id: lineId } });
      await this.auditPrice(tx, id, actor, line, line.unitPrice, null, true);
      if (draft.totalDiscount.gt(0))
        return this.reprice(
          tx,
          draft,
          actor,
          draft.lines.filter((l) => l.id !== lineId),
          { lineId, removed: true },
        );
      return this.touch(tx, draft);
    });
  }

  changeDiscount(
    id: string,
    lineId: string | null,
    input: ReturnType<typeof readDiscount>,
    actor: AuthUser,
  ) {
    return this.edit(
      id,
      async (tx, draft) => {
        if (!canDiscount(actor))
          throw new ForbiddenException('Only the owner can change discounts');
        this.checkRevision(draft, input.revision);
        const line = draft.lines.find((l) => l.id === lineId);
        if (lineId && !line)
          throw new NotFoundException('Checkout line not found');
        const previous = line ? itemInput(line) : billInput(draft);
        const reason = line
          ? line.itemDiscountReason
          : draft.billDiscountReason;
        const { discount } = input;
        if (!discount && !previous) return toDraft(tx, draft, true);
        if (
          discount &&
          previous &&
          discount.kind === previous.kind &&
          reason === input.reason &&
          new Prisma.Decimal(previous.value).eq(discount.value)
        )
          return toDraft(tx, draft, true);
        return this.reprice(tx, draft, actor, draft.lines, { lineId, input });
      },
      'discount',
    );
  }

  private async reprice(
    tx: Prisma.TransactionClient,
    draft: Draft,
    actor: AuthUser,
    lines: CartLine[],
    change?: {
      lineId: string | null;
      input?: ReturnType<typeof readDiscount>;
      removed?: boolean;
      values?: Pick<CartLine, 'quantity' | 'unitPrice' | 'staffId'>;
    },
  ) {
    const input = change?.input;
    const discount = input?.discount;
    const billChange = input && change?.lineId === null;
    const pricingLines = lines.map((l) => ({
      ...l,
      itemDiscount:
        input && change?.lineId === l.id ? input.discount : itemInput(l),
    }));
    const priced = calculateSaleAmounts(
      pricingLines,
      billChange ? input.discount : billInput(draft),
    );
    const updatedAt = this.nextRevision(draft);
    const reason = discount ? input.reason : null;
    const author = discount ? actor.id : null;
    const at = discount ? updatedAt : null;

    // Update price and savings in the same statement to satisfy the line checks.
    for (const [index, amounts] of priced.lines.entries()) {
      const line = lines[index];
      const target = change?.lineId === line.id;
      if (
        !target &&
        line.itemDiscountAmount.eq(amounts.itemDiscountAmount) &&
        line.allocatedBillDiscount.eq(amounts.allocatedBillDiscount)
      )
        continue;
      await tx.saleLine.update({
        where: { id: line.id, saleId: draft.id },
        data: {
          ...(target ? change?.values : {}),
          ...(target && input
            ? {
                itemDiscountKind: discount?.kind ?? null,
                itemDiscountValue: discount?.value ?? null,
                itemDiscountReason: reason,
                itemDiscountByUserId: author,
                itemDiscountAt: at,
              }
            : {}),
          itemDiscountAmount: amounts.itemDiscountAmount,
          allocatedBillDiscount: amounts.allocatedBillDiscount,
        },
      });
    }
    const saved = await tx.sale.update({
      where: { id: draft.id },
      select,
      data: {
        updatedAt,
        itemDiscountTotal: priced.itemDiscountTotal,
        billDiscountAmount: priced.billDiscountAmount,
        ...(billChange
          ? {
              billDiscountKind: discount?.kind ?? null,
              billDiscountValue: discount?.value ?? null,
              billDiscountReason: reason,
              billDiscountByUserId: author,
              billDiscountAt: at,
            }
          : {}),
      },
    });
    const removedDiscount =
      change?.removed &&
      draft.lines.some((l) => l.id === change.lineId && l.itemDiscountKind);
    const action =
      input || removedDiscount
        ? 'sale.' +
          (billChange ? 'bill' : 'item') +
          '_discount_' +
          (discount ? 'set' : 'removed')
        : 'sale.discount_repriced';
    const snapshot = (sale: Draft) => ({
      revision: sale.updatedAt.toISOString(),
      billDiscount: billInput(sale),
      billAmount: sale.billDiscountAmount.toFixed(2),
      itemTotal: sale.itemDiscountTotal.toFixed(2),
      lines: sale.lines.map((l) => ({
        id: l.id,
        quantity: l.quantity.toFixed(3),
        unitPrice: l.unitPrice?.toFixed(2) ?? null,
        itemDiscount: itemInput(l),
        itemAmount: l.itemDiscountAmount.toFixed(2),
        allocation: l.allocatedBillDiscount.toFixed(2),
      })),
    });
    await tx.auditEvent.create({
      data: {
        action,
        actorUserId: actor.id,
        targetType: 'Sale',
        targetId: draft.id,
        reason:
          input?.reason ?? (change?.removed ? 'Checkout line removed' : null),
        changes: {
          lineId: change?.lineId ?? null,
          before: snapshot(draft),
          after: snapshot(saved),
        },
      },
    });
    return toDraft(tx, saved, true);
  }

  private async edit(
    id: string,
    change: (
      tx: Prisma.TransactionClient,
      draft: Draft,
    ) => ReturnType<typeof toDraft>,
    operation: 'cart' | 'discount' = 'cart',
  ) {
    try {
      return await this.prisma.client.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM sales WHERE id = ${id}::uuid FOR UPDATE`;
          const draft = await tx.sale.findUnique({
            where: { id, abandonment: null },
            select,
          });
          if (!draft) throw new NotFoundException('Checkout draft not found');
          if (draft.status !== 'DRAFT')
            throw conflict('checkout_posted', 'This sale already posted');
          return change(tx, draft);
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (error instanceof PricingError) {
        const detail = {
          code: error.code,
          message: 'Check the discount amount and the current item prices',
        };
        if (operation === 'cart' && error.code.startsWith('discount_'))
          throw conflict(
            error.code,
            'Adjust or remove the discount before changing the cart',
          );
        if (error.code === 'checkout_incomplete')
          throw new ConflictException(detail);
        throw new BadRequestException(detail);
      }
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        throw conflict(
          'checkout_request',
          'This line request is already in use',
        );
      throw new ServiceUnavailableException(
        'Could not confirm the draft change',
      );
    }
  }

  private checkRevision(draft: Draft, revision: string) {
    if (draft.updatedAt.toISOString() !== revision)
      throw conflict(
        'checkout_stale',
        'The draft changed. Review its latest contents',
      );
  }

  private nextRevision(draft: Draft) {
    return new Date(Math.max(Date.now(), draft.updatedAt.getTime() + 1));
  }

  private async touch(tx: Prisma.TransactionClient, draft: Draft) {
    return toDraft(
      tx,
      await tx.sale.update({
        where: { id: draft.id },
        data: { updatedAt: this.nextRevision(draft) },
        select,
      }),
    );
  }

  private priced(
    variable: boolean,
    saved: Prisma.Decimal | null,
    value: string | null,
  ) {
    if (!variable && value !== null)
      throw conflict(
        'checkout_fixed_price',
        'Fixed-price items use their saved price',
      );
    return variable
      ? value !== null
        ? new Prisma.Decimal(value)
        : null
      : saved;
  }

  private appointmentLineValues(
    line: Draft['lines'][number],
    input: ReturnType<typeof readLineUpdate>,
  ) {
    if (!line.quantity.eq(input.quantity) || line.staffId !== input.staffId)
      throw conflict(
        'checkout_linked',
        'Appointment quantity and stylist come from the completed service',
      );
    return {
      quantity: line.quantity,
      staffId: line.staffId,
      unitPrice: this.priced(
        line.variablePrice,
        line.unitPrice,
        input.unitPrice,
      ),
    };
  }

  private async lineValues(
    tx: Prisma.TransactionClient,
    service: boolean,
    variable: boolean,
    saved: Prisma.Decimal | null,
    input: Omit<ReturnType<typeof readLineUpdate>, 'revision'>,
  ) {
    const quantity = new Prisma.Decimal(input.quantity);
    if (service && (!quantity.isInteger() || !input.staffId))
      throw conflict(
        'checkout_service_line',
        'Services need a whole quantity and a staff member',
      );
    if (input.staffId) {
      const [staff] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM staff WHERE id = ${input.staffId}::uuid AND archived_at IS NULL FOR SHARE
      `;
      if (!staff)
        throw conflict('checkout_staff', 'Select an active staff member');
    }
    return {
      quantity,
      staffId: input.staffId,
      unitPrice: this.priced(variable, saved, input.unitPrice),
    };
  }

  private async catalogItem(
    tx: Prisma.TransactionClient,
    kind: 'service' | 'product',
    id: string,
  ) {
    if (kind === 'product') {
      const [item] = await tx.$queryRaw<
        {
          name: string;
          unit: string;
          price: Prisma.Decimal;
        }[]
      >`SELECT name, unit, selling_price AS price FROM products WHERE id = ${id}::uuid AND active FOR SHARE`;
      if (item)
        return {
          productId: id,
          nameSnapshot: item.name,
          unitSnapshot: item.unit,
          variablePrice: false,
          unitPrice: item.price,
        };
    } else {
      const [item] = await tx.$queryRaw<
        { name: string; price: Prisma.Decimal; variable: boolean }[]
      >`
        SELECT s.name, s.base_price AS price, (s.price_mode = 'VARIABLE') AS variable
        FROM services s JOIN service_categories c ON c.id = s.category_id
        WHERE s.id = ${id}::uuid AND s.active AND c.active FOR SHARE OF s
      `;
      if (item)
        return {
          serviceId: id,
          nameSnapshot: item.name,
          unitSnapshot: 'service',
          variablePrice: item.variable,
          unitPrice: item.variable ? null : item.price,
        };
    }
    throw conflict('checkout_item', 'Select an active catalog item');
  }

  private async auditPrice(
    tx: Prisma.TransactionClient,
    targetId: string,
    actor: AuthUser,
    line: CartLine,
    before: CartLine['unitPrice'],
    after: CartLine['unitPrice'],
    removed = false,
  ) {
    if (!line.variablePrice) return;
    const previousPrice = before?.toFixed(2) ?? null;
    const newPrice = after?.toFixed(2) ?? null;
    if (previousPrice === newPrice) return;
    const kind = removed
      ? 'removed'
      : newPrice === null
        ? 'cleared'
        : previousPrice === null
          ? 'set'
          : 'changed';
    await tx.auditEvent.create({
      data: {
        action: priceAction,
        actorUserId: actor.id,
        targetType: 'Sale',
        targetId,
        changes: {
          kind,
          lineId: line.id,
          serviceId: line.serviceId,
          serviceName: line.nameSnapshot,
          appointmentServiceId: line.appointmentServiceId,
          previousPrice,
          newPrice,
        },
      },
    });
  }

  async priceHistory(id: string, page: number) {
    const db = this.prisma.client;
    const sale = await db.sale.findUnique({
      where: { id },
      select: { receiptNumber: true, currency: true },
    });
    if (!sale) throw new NotFoundException('Sale not found');
    const limit = 20;
    const rows = await db.auditEvent.findMany({
      where: { targetType: 'Sale', targetId: id, action: priceAction },
      select: {
        id: true,
        occurredAt: true,
        actor: { select: { email: true } },
        changes: true,
      },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit + 1,
    });
    return {
      currency: sale.currency,
      receiptNumber: saleNumber(sale.receiptNumber),
      page,
      hasNext: rows.length > limit,
      items: rows.slice(0, limit).map((row) => {
        const {
          kind,
          lineId,
          serviceId,
          serviceName,
          appointmentServiceId,
          previousPrice,
          newPrice,
        } = row.changes as Prisma.JsonObject;
        return {
          id: row.id,
          occurredAt: row.occurredAt,
          actorEmail: row.actor?.email,
          kind,
          lineId,
          serviceId,
          serviceName,
          appointmentServiceId,
          previousPrice,
          newPrice,
        };
      }),
    };
  }

  private audit(
    tx: Prisma.TransactionClient,
    action: string,
    targetId: string,
    actorUserId: string,
    appointmentId?: string,
  ) {
    return tx.auditEvent.create({
      data: {
        action,
        actorUserId,
        targetType: 'Sale',
        targetId,
        changes: appointmentId ? { appointmentId } : undefined,
      },
    });
  }
}
