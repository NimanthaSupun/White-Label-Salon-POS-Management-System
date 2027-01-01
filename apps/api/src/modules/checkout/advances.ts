import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { RequireCapability } from '../../auth/access';
import { authenticatedSession, type AuthRequest } from '../../auth/auth.guard';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { body, checkoutId, payment } from './checkout.dto';

async function balances(tx: Prisma.TransactionClient, id: string) {
  const [row] = await tx.$queryRaw<
    { ledger: Prisma.Decimal; reserved: Prisma.Decimal }[]
  >`
    SELECT coalesce(sum(delta),0)::numeric - (SELECT coalesce(sum(v.amount-CASE WHEN b.cancelled THEN b.remaining ELSE 0 END),0) FROM gift_vouchers v JOIN voucher_balances b ON b.id=v.id WHERE v.customer_id=${id}::uuid) AS ledger,
      (SELECT coalesce(sum(price*paid_left),0) FROM pass_balances WHERE customer_id=${id}::uuid) AS reserved
    FROM customer_credit_entries WHERE customer_id=${id}::uuid`;
  return { available: row.ledger.minus(row.reserved), reserved: row.reserved };
}

export async function creditBalance(tx: Prisma.TransactionClient, id: string) {
  return (await balances(tx, id)).available;
}
type Entry = {
  id: string;
  at: Date;
  kind: string;
  method: string;
  delta: Prisma.Decimal;
  reference: string | null;
  reason: string | null;
  saleId: string | null;
};

@Controller('customers/:customerId/advances')
export class AdvancesController {
  constructor(private readonly prisma: PrismaService) {}
  @Get('balance')
  @RequireCapability('checkout:post')
  @Header('Cache-Control', 'no-store')
  async balance(@Param('customerId') id: string) {
    return {
      available: (
        await creditBalance(this.prisma.client, checkoutId(id))
      ).toFixed(2),
    };
  }
  @Get()
  @RequireCapability('finance:manage')
  @Header('Cache-Control', 'no-store')
  history(
    @Param('customerId') id: string,
    @Query('page') value: unknown = '1',
  ) {
    const customerId = checkoutId(id);
    if (typeof value !== 'string' || !/^[1-9]\d{0,5}$/.test(value))
      throw new BadRequestException();
    const page = Number(value);
    return this.prisma.client.$transaction(
      async (tx) => {
        const { available, reserved } = await balances(tx, customerId);
        const rows = await tx.$queryRaw<
          Entry[]
        >`SELECT id,at,kind,method,delta,reference,reason,sale_id AS "saleId" FROM customer_credit_entries WHERE customer_id=${customerId}::uuid ORDER BY at DESC,id DESC LIMIT 11 OFFSET ${(page - 1) * 10}`;
        return {
          available: available.toFixed(2),
          reserved: reserved.toFixed(2),
          page,
          hasNext: rows.length > 10,
          items: rows
            .slice(0, 10)
            .map((row) => ({ ...row, delta: row.delta.toFixed(2) })),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
  @Post()
  @RequireCapability('finance:manage')
  @Header('Cache-Control', 'no-store')
  record(
    @Param('customerId') raw: string,
    @Req() req: AuthRequest,
    @Body() input: unknown,
  ) {
    const customerId = checkoutId(raw),
      actorId = authenticatedSession(req).user.id;
    const { kind, requestId, method, amount, reference, reason, confirmed } =
      body(input, [
        'kind',
        'requestId',
        'method',
        'amount',
        'reference',
        'reason',
        'confirmed',
      ]);
    const id = checkoutId(requestId);
    if (
      (kind !== 'RECEIVE' && kind !== 'PAYOUT') ||
      confirmed !== true ||
      typeof reason !== 'string' ||
      reason.trim().length < 3 ||
      reason.length > 200 ||
      /[\p{Cc}\p{Cs}]/u.test(reason)
    )
      throw new BadRequestException('Check the advance details');
    const entry = payment({ method, amount, reference });
    return this.prisma.client.$transaction(
      async (tx) => {
        // All advance spends, payouts and restores acquire this lock in the same order.
        await tx.$executeRaw`LOCK TABLE cash_sessions IN SHARE ROW EXCLUSIVE MODE`;
        const prior = await tx.customerAdvance.findUnique({ where: { id } });
        if (prior) {
          if (
            prior.actorId !== actorId ||
            prior.customerId !== customerId ||
            prior.kind !== kind ||
            !prior.amount.eq(entry.amount) ||
            prior.method !== entry.method ||
            prior.reference !== entry.reference ||
            prior.reason !== reason.trim()
          )
            throw new ConflictException('Request already used');
          return { id };
        }
        const [customer] = await tx.$queryRaw<
          { archived_at: Date | null }[]
        >`SELECT archived_at FROM customers WHERE id=${customerId}::uuid FOR SHARE`;
        if (!customer) throw new NotFoundException();
        if (kind === 'RECEIVE' && customer.archived_at)
          throw new ConflictException('Archived customer');
        if (
          kind === 'PAYOUT' &&
          (await creditBalance(tx, customerId)).lt(entry.amount)
        )
          throw new ConflictException('Insufficient credit');
        await tx.customerAdvance.create({
          data: {
            id,
            customerId,
            actorId,
            kind,
            amount: entry.amount,
            method: entry.method,
            reference: entry.reference,
            reason: reason.trim(),
            createdAt: new Date(),
          },
        });
        await tx.auditEvent.create({
          data: {
            actorUserId: actorId,
            targetType: 'CustomerAdvance',
            targetId: id,
            action: 'advance.' + kind.toLowerCase(),
            changes: { customerId, amount: entry.amount, method: entry.method },
          },
        });
        return { id };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
}
