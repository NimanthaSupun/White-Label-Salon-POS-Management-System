import { billAudit, auditFilters } from './bill-audit';
import { auditPdf, auditSpreadsheet } from './bill-audit-export';
import { profit } from './profit';
import { profitSheet, profitPdf } from './profit-export';
import { exportLimit, spreadsheet, pdf, mime } from './sales-export';
import { PayloadTooLargeException } from '@nestjs/common';
import * as payables from './payables';
import { reportRange, salesReport } from './sales-report';
import { dashboard, period, personal } from './dashboard';
import { createHash, randomUUID } from 'node:crypto';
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
import { salonClock, salonInstant } from '../schedule-clock';
import * as dto from './finance.dto';
import { dailyReport } from './report';

type Tx = Prisma.TransactionClient;
const isolation = {
  isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
};
function conflict(code = 'stale'): never {
  throw new ConflictException({
    code,
    message: 'Review the current finance record',
  });
}
const person = { select: { email: true } };
const include = {
  category: { select: { name: true } },
  reversal: { include: { actor: person } },
  attachment: { select: { expenseId: true } },
  rejection: true,
  creator: person,
  poster: person,
};
type Expense = Prisma.ExpenseGetPayload<{ include: typeof include }>;
function view(e: Expense) {
  return {
    ...e,
    categoryName: e.categoryName ?? e.category.name,
    amount: e.amount.toFixed(2),
    paidOn: e.paidOn.toISOString().slice(0, 10),
    status: e.reversal
      ? 'REVERSED'
      : e.postedAt
        ? 'POSTED'
        : e.rejection
          ? 'REJECTED'
          : e.submitted
            ? 'PENDING'
            : 'DRAFT',
    attachment: !!e.attachment,
  };
}
async function current(tx: Tx, id: string, revision?: number) {
  const row = await tx.expense.findUnique({ where: { id }, include });
  if (!row) throw new NotFoundException();
  if (revision !== undefined && revision !== row.revision) conflict();
  return row;
}
async function activeCategory(tx: Tx, id: string) {
  const category = await tx.expenseCategory.findUnique({
    where: { id, active: true },
  });
  if (!category) dto.invalid('Choose an active category');
  return category;
}
async function lockDrawer(tx: Tx) {
  await tx.$executeRaw`LOCK TABLE cash_sessions IN SHARE ROW EXCLUSIVE MODE`;
  return tx.cashSession.findFirst({ where: { closedAt: null } });
}
async function sessionView(tx: Tx, id: string) {
  const session = await tx.cashSession.findUnique({
    where: { id },
    include: { opener: person, closer: person },
  });
  if (!session) throw new NotFoundException();
  const grouped = await tx.cashMovement.groupBy({
    by: ['kind'],
    where: { sessionId: id },
    _sum: { amount: true },
    _count: true,
  });
  const totals = grouped.map((g) => ({
    kind: g.kind,
    amount: g._sum.amount!.toFixed(2),
  }));
  const expected =
    session.expected ??
    grouped.reduce((n, g) => n.plus(g._sum.amount!), session.opening);
  const movements = await tx.cashMovement.findMany({
    where: { sessionId: id },
    orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
    take: 50,
    include: { actor: person },
  });
  return {
    ...session,
    revision: grouped.reduce((n, g) => n + g._count, 0),
    expected: expected.toFixed(2),
    totals,
    movements,
  };
}

@Injectable()
export class FinanceService {
  constructor(private readonly prisma: PrismaService) {}
  private async write(
    action: string,
    actorId: string,
    input: { requestId: string },
    parent: string | null,
    apply: (tx: Tx) => Promise<string>,
  ) {
    const digest = createHash('sha256')
      .update(JSON.stringify([action, actorId, parent, input]))
      .digest('hex');
    const id = input.requestId;
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        // Serialize owner edits, duplicate external-reference checks and idempotent replays.
        await tx.$executeRaw`LOCK TABLE finance_requests IN SHARE ROW EXCLUSIVE MODE`;
        const existing = await tx.financeRequest.findUnique({ where: { id } });
        if (existing) {
          if (existing.digest !== digest) conflict('request');
          return { id: existing.resultId };
        }
        const resultId = await apply(tx);
        await tx.financeRequest.create({
          data: { id, digest, actorId, resultId },
        });
        await tx.auditEvent.create({
          data: {
            action: 'finance.' + action,
            actorUserId: actorId,
            targetType: action.startsWith('entry_')
              ? 'User'
              : action.startsWith('supplier_split')
                ? 'SupplierPaymentGroup'
                : action.startsWith('supplier_')
                  ? 'SupplierInvoice'
                  : action.startsWith('drawer')
                    ? 'CashSession'
                    : action.startsWith('category')
                      ? 'ExpenseCategory'
                      : 'Expense',
            targetId: resultId,
            changes: { requestId: id },
          },
        });
        return { id: resultId };
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        conflict('duplicate');
      throw new ServiceUnavailableException(
        'Check the latest record before retrying',
      );
    }
  }
  statement(supplierId: string, page: number) {
    return this.prisma.client.$transaction(
      (tx) => payables.statement(tx, supplierId, page),
      isolation,
    );
  }
  approveInvoice(actor: string, supplierId: string, body: unknown) {
    const input = payables.approval(body);
    return this.write('supplier_invoice', actor, input, supplierId, (tx) =>
      payables.approve(tx, supplierId, actor, input),
    );
  }
  splitPayment(actor: string, supplierId: string, body: unknown) {
    const input = payables.splitPayment(body);
    return this.write('supplier_split', actor, input, supplierId, (tx) =>
      payables.split(tx, supplierId, actor, input),
    );
  }
  reverseSplit(
    actor: string,
    supplierId: string,
    groupId: string,
    body: unknown,
  ) {
    const input = { ...payables.reverseSplit(body), supplierId };
    return this.write('supplier_split_reverse', actor, input, groupId, (tx) =>
      payables.undoSplit(tx, supplierId, groupId, actor, input),
    );
  }
  settleInvoice(
    actor: string,
    supplierId: string,
    invoiceId: string,
    body: unknown,
  ) {
    if (
      body &&
      typeof body === 'object' &&
      'kind' in body &&
      (body.kind === 'REVERSE' || body.kind === 'REPLACE')
    ) {
      const change = { ...payables.correction(body), supplierId };
      return this.write(
        change.replacement
          ? 'supplier_payment_replace'
          : 'supplier_payment_reverse',
        actor,
        change,
        invoiceId,
        (tx) => payables.correct(tx, supplierId, invoiceId, actor, change),
      );
    }
    const input = { ...payables.allocation(body), supplierId };
    return this.write(
      input.returnLineId
        ? 'supplier_return'
        : input.kind === 'PAYMENT'
          ? 'supplier_payment'
          : 'supplier_credit',
      actor,
      input,
      invoiceId,
      (tx) => payables.allocate(tx, supplierId, invoiceId, actor, input),
    );
  }
  categories() {
    return this.prisma.client.expenseCategory.findMany({
      orderBy: { name: 'asc' },
    });
  }
  saveCategory(
    actor: string,
    input: ReturnType<typeof dto.category>,
    id?: string,
  ) {
    return this.write(
      id ? 'category_updated' : 'category_created',
      actor,
      input,
      id ?? null,
      async (tx) => {
        const { name, active, revision, requestId } = input;
        if (!id) {
          await tx.expenseCategory.create({ data: { id: requestId, name } });
          return requestId;
        }
        const result = await tx.expenseCategory.updateMany({
          where: { id, revision },
          data: { name, active, revision: { increment: 1 } },
        });
        if (result.count !== 1) conflict();
        return id;
      },
    );
  }
  list({ page, where }: ReturnType<typeof dto.list>) {
    return this.prisma.client.$transaction(async (tx) => {
      const rows = await tx.expense.findMany({
        where,
        include,
        orderBy: [{ paidOn: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
        take: 21,
        skip: (page - 1) * 20,
      });
      const total = await tx.expense.aggregate({
        where: { AND: [where, { postedAt: { not: null }, reversal: null }] },
        _sum: { amount: true },
      });
      return {
        items: rows.slice(0, 20).map(view),
        page,
        hasNext: rows.length > 20,
        postedTotal: total._sum.amount?.toFixed(2) ?? '0.00',
      };
    }, isolation);
  }
  async detail(id: string) {
    return view(await current(this.prisma.client, id));
  }
  entryAccounts() {
    return this.prisma.client.user.findMany({
      where: { disabledAt: null, role: { not: 'OWNER' } },
      select: {
        id: true,
        email: true,
        role: true,
        expenseEntry: true,
        updatedAt: true,
      },
      orderBy: { email: 'asc' },
    });
  }
  permission(actor: string, userId: string, input: unknown) {
    const data = dto.fields(input, ['requestId', 'enabled', 'version']);
    if (typeof data.enabled !== 'boolean' || typeof data.version !== 'string')
      dto.invalid();
    const enabled = data.enabled,
      version = data.version;
    const command = { requestId: dto.id(data.requestId), enabled, version };
    return this.write(
      enabled ? 'entry_granted' : 'entry_revoked',
      actor,
      command,
      userId,
      async (tx) => {
        const account = await tx.user.findFirst({
          where: { id: userId, disabledAt: null, role: { not: 'OWNER' } },
        });
        if (!account || account.updatedAt.toISOString() !== version) conflict();
        await tx.user.update({
          where: { id: userId },
          data: { expenseEntry: enabled },
        });
        return userId;
      },
    );
  }
  mine(actor: string, page: number) {
    return this.prisma.client.$transaction(async (tx) => {
      const categories = await tx.expenseCategory.findMany({
        where: { active: true },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      });
      const rows = await tx.expense.findMany({
        where: { submitted: true, creatorId: actor },
        take: 21,
        skip: (page - 1) * 20,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include,
      });
      return {
        today: salonClock().date.toISOString().slice(0, 10),
        categories,
        hasNext: rows.length > 20,
        items: rows.slice(0, 20).map((row) => {
          const {
            id,
            categoryName,
            description,
            method,
            amount,
            paidOn,
            status,
            attachment,
          } = view(row);
          return {
            id,
            categoryName,
            description,
            method,
            amount,
            paidOn,
            status,
            attachment,
            reason: row.rejection?.reason ?? null,
          };
        }),
      };
    }, isolation);
  }
  submit(actor: string, input: ReturnType<typeof dto.expense>, bytes?: Buffer) {
    const request = {
      ...input,
      imageHash: bytes
        ? createHash('sha256').update(bytes).digest('hex')
        : null,
    };
    return this.write('expense_submitted', actor, request, null, async (tx) => {
      if (
        !(await tx.user.findFirst({
          where: {
            id: actor,
            disabledAt: null,
            expenseEntry: true,
            role: { not: 'OWNER' },
          },
        }))
      )
        throw new ForbiddenException();
      await activeCategory(tx, input.values.categoryId);
      const id = input.requestId;
      await tx.expense.create({
        data: { ...input.values, id, submitted: true, creatorId: actor },
      });
      if (bytes)
        await tx.expenseAttachment.create({
          data: { expenseId: id, image: new Uint8Array(bytes) },
        });
      return id;
    });
  }
  reject(actor: string, id: string, input: unknown) {
    const data = dto.fields(input, [
      'requestId',
      'revision',
      'reason',
      'confirmed',
    ]);
    const decision = dto.decision(data, true);
    return this.write('expense_rejected', actor, decision, id, async (tx) => {
      const row = await current(tx, id, decision.revision);
      if (
        !row.submitted ||
        row.postedAt ||
        row.rejection ||
        row.creatorId === actor
      )
        conflict();
      await tx.expenseRejection.create({
        data: { expenseId: id, actorId: actor, reason: decision.reason! },
      });
      return id;
    });
  }
  saveExpense(
    actor: string,
    input: ReturnType<typeof dto.expense>,
    id?: string,
  ) {
    return this.write(
      id ? 'draft_updated' : 'draft_created',
      actor,
      input,
      id ?? null,
      async (tx) => {
        await activeCategory(tx, input.values.categoryId);
        if (!id) {
          await tx.expense.create({
            data: { ...input.values, id: input.requestId, creatorId: actor },
          });
          return input.requestId;
        }
        const row = await current(tx, id, input.revision);
        if (row.postedAt || row.submitted) conflict();
        await tx.expense.update({
          where: { id },
          data: { ...input.values, revision: { increment: 1 } },
        });
        return id;
      },
    );
  }
  async receipt(id: string) {
    const row = await this.prisma.client.expenseAttachment.findUnique({
      where: { expenseId: id },
    });
    if (!row) throw new NotFoundException();
    return Buffer.from(row.image);
  }
  attach(
    actor: string,
    id: string,
    input: ReturnType<typeof dto.attachment>,
    bytes: Buffer,
  ) {
    const request = {
      ...input,
      imageHash: createHash('sha256').update(bytes).digest('hex'),
    };
    return this.write('receipt_saved', actor, request, id, async (tx) => {
      const row = await current(tx, id, input.revision);
      if (row.postedAt || row.submitted) conflict();
      const image = new Uint8Array(bytes);
      await tx.expenseAttachment.upsert({
        where: { expenseId: id },
        create: { expenseId: id, image },
        update: { image },
      });
      await tx.expense.update({
        where: { id },
        data: { revision: { increment: 1 } },
      });
      return id;
    });
  }
  decide(actor: string, id: string, input: ReturnType<typeof dto.decision>) {
    const reverse = input.reason !== null;
    return this.write(
      reverse ? 'expense_reversed' : 'expense_posted',
      actor,
      input,
      id,
      async (tx) => {
        const row = await current(tx, id, input.revision);
        if (
          !!row.postedAt !== reverse ||
          row.reversal ||
          row.rejection ||
          (row.submitted && row.creatorId === actor)
        )
          conflict();
        const { source } = input;
        if ((row.method === 'CASH') !== (source !== null))
          dto.invalid('Check cash source');
        const drawer = source === 'DRAWER' ? await lockDrawer(tx) : null;
        const now = new Date();
        if (
          source === 'DRAWER' &&
          (!drawer ||
            (!reverse &&
              row.paidOn.getTime() !== salonClock(now).date.getTime()))
        )
          conflict('drawer');
        if (reverse) {
          await tx.expenseReversal.create({
            data: {
              id: input.requestId,
              expenseId: id,
              actorId: actor,
              reason: input.reason!,
              source,
              createdAt: now,
            },
          });
        } else {
          const category = await activeCategory(tx, row.categoryId);
          if (
            row.reference &&
            !input.allowDuplicate &&
            (await tx.expense.findFirst({
              where: {
                postedAt: { not: null },
                reversal: null,
                method: row.method,
                reference: { equals: row.reference, mode: 'insensitive' },
              },
            }))
          )
            conflict('reference');
          await tx.expense.update({
            where: { id },
            data: {
              categoryName: category.name,
              source,
              posterId: actor,
              postedAt: now,
              revision: { increment: 1 },
            },
          });
        }
        return id;
      },
    );
  }
  open(actor: string, input: ReturnType<typeof dto.openDrawer>) {
    return this.write('drawer_opened', actor, input, null, async (tx) => {
      if (await lockDrawer(tx)) conflict('open');
      await tx.cashSession.create({
        data: {
          id: input.requestId,
          opening: input.opening,
          openerId: actor,
          openedAt: new Date(),
        },
      });
      return input.requestId;
    });
  }
  move(actor: string, id: string, input: ReturnType<typeof dto.movement>) {
    return this.write('drawer_movement', actor, input, id, async (tx) => {
      if ((await lockDrawer(tx))?.id !== id) conflict();
      const occurredAt = new Date();
      await tx.cashMovement.create({
        data: {
          sessionId: id,
          sourceId: input.requestId,
          actorId: actor,
          kind: input.kind,
          reason: input.reason,
          amount: input.amount,
          occurredAt,
          businessDate: salonClock(occurredAt).date,
        },
      });
      return id;
    });
  }
  close(actor: string, id: string, input: ReturnType<typeof dto.closeDrawer>) {
    return this.write('drawer_closed', actor, input, id, async (tx) => {
      if ((await lockDrawer(tx))?.id !== id) conflict();
      const state = await sessionView(tx, id);
      if (state.revision !== input.revision) conflict();
      await tx.cashSession.update({
        where: { id },
        data: {
          closedAt: new Date(),
          closerId: actor,
          expected: state.expected,
          counted: input.counted,
          variance: input.counted.minus(state.expected),
          notes: input.notes,
        },
      });
      return id;
    });
  }
  sessions(page: number) {
    return this.prisma.client.$transaction(async (tx) => {
      const open = await tx.cashSession.findFirst({
        where: { closedAt: null },
      });
      const rows = await tx.cashSession.findMany({
        where: { closedAt: { not: null } },
        orderBy: [{ openedAt: 'desc' }, { id: 'desc' }],
        take: 21,
        skip: (page - 1) * 20,
      });
      return {
        open: open ? await sessionView(tx, open.id) : null,
        items: rows.slice(0, 20),
        page,
        hasNext: rows.length > 20,
      };
    }, isolation);
  }
  session(id: string) {
    return this.prisma.client.$transaction(
      (tx) => sessionView(tx, id),
      isolation,
    );
  }
  profit(query: Record<string, unknown>) {
    return this.prisma.client.$transaction(
      (tx) => profit(tx, query),
      isolation,
    );
  }
  async exportProfit(actorUserId: string, query: Record<string, unknown>) {
    const { format, version, ...filters } = query;
    if (format !== 'pdf' && format !== 'xlsx') dto.invalid();
    const report = await this.profit(filters);
    if (report.version !== version) conflict();
    if (report.sections.reduce((n, s) => n + s.rows.length, 0) > exportLimit)
      throw new PayloadTooLargeException();
    const file =
      format === 'pdf' ? await profitPdf(report) : await profitSheet(report);
    await this.prisma.client.auditEvent.create({
      data: {
        actorUserId,
        action: 'report.profit_export',
        targetType: 'ProfitReport',
        targetId: randomUUID(),
        changes: {
          format,
          version: report.version,
          from: report.from,
          to: report.to,
        },
      },
    });
    return {
      file,
      type: mime[format],
      name: 'profit-' + report.from + '-' + report.to + '.' + format,
    };
  }
  async exportSales(actorUserId: string, query: Record<string, unknown>) {
    const { format, ...filters } = query;
    if ((format !== 'xlsx' && format !== 'pdf') || 'page' in filters)
      dto.invalid();
    if ('audit' in filters) {
      const audit = await this.readBillAudit(filters, exportLimit);
      if (audit.hasNext)
        throw new PayloadTooLargeException('Narrow the report dates');
      const file =
        format === 'pdf'
          ? await auditPdf(audit)
          : await auditSpreadsheet(audit);
      await this.prisma.client.auditEvent.create({
        data: {
          action: 'report.bill_audit_export',
          actorUserId,
          targetType: 'BillAudit',
          targetId: randomUUID(),
          changes: {
            audit: audit.audit,
            format,
            from: audit.from,
            to: audit.to,
            cutoff: audit.cutoff.toISOString(),
            method: audit.method,
            rows: audit.count,
          },
        },
      });
      return {
        file,
        type: mime[format],
        name: audit.audit + '-' + audit.from + '-' + audit.to + '.' + format,
      };
    }
    const range = reportRange(filters);
    const report = await this.prisma.client.$transaction(
      (tx) => salesReport(tx, range, exportLimit),
      isolation,
    );
    if (report.hasNext)
      throw new PayloadTooLargeException('Narrow the report dates');
    const file =
      format === 'pdf' ? await pdf(report) : await spreadsheet(report);
    await this.prisma.client.auditEvent.create({
      data: {
        action: 'report.sales_export',
        actorUserId,
        targetType: 'SalesReport',
        targetId: randomUUID(),
        changes: {
          format,
          from: report.from,
          to: report.to,
          cutoff: report.cutoff.toISOString(),
          method: report.method,
          rows: report.items.length,
        },
      },
    });
    return {
      file,
      type: mime[format],
      name: 'sales-' + report.from + '-' + report.to + '.' + format,
    };
  }
  private readBillAudit(query: Record<string, unknown>, limit = 20) {
    const range = auditFilters(query);
    return this.prisma.client.$transaction(
      (tx) => billAudit(tx, range, limit),
      isolation,
    );
  }
  salesReport(query: Record<string, unknown>) {
    if ('audit' in query) return this.readBillAudit(query);
    const range = reportRange(query);
    return this.prisma.client.$transaction(
      (tx) => salesReport(tx, range),
      isolation,
    );
  }
  dashboard(query: Record<string, unknown>) {
    const range = period(query);
    return this.prisma.client.$transaction(
      (tx) => dashboard(tx, range),
      isolation,
    );
  }
  personal(userId: string) {
    return this.prisma.client.$transaction(
      (tx) => personal(tx, userId),
      isolation,
    );
  }
  daily(date: Date) {
    return this.prisma.client.$transaction(
      (tx) =>
        dailyReport(tx, date, salonInstant(date, 0), salonInstant(date, 1440)),
      isolation,
    );
  }
}
