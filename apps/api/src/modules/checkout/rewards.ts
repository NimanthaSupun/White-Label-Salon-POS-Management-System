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
  Req,
} from '@nestjs/common';
import { randomBytes, createHash } from 'node:crypto';
import { RequireCapability } from '../../auth/access';
import { authenticatedSession, type AuthRequest } from '../../auth/auth.guard';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { parseSalonDate, salonClock } from '../schedule-clock';
import {
  body,
  checkoutId,
  positiveMoney,
  type readSalePost,
} from './checkout.dto';
import { creditBalance } from './advances';

type Tx = Prisma.TransactionClient;
async function balance(tx: Tx, id: string) {
  const [row] = await tx.$queryRaw<
    { points: Prisma.Decimal }[]
  >`SELECT coalesce(sum(earned-spent),0)::numeric AS points FROM loyalty_entries WHERE customer_id=${id}::uuid`;
  return row.points;
}
const latest = (tx: Tx) =>
  tx.loyaltyPolicy.findFirst({ orderBy: { sequence: 'desc' } });
const hash = (v: string) => createHash('sha256').update(v).digest('hex');

export async function prepareReward(
  tx: Tx,
  customerId: string | null,
  input: ReturnType<typeof readSalePost>,
  at: Date,
  net: Prisma.Decimal,
) {
  const points = input.payments.find((p) => p.method === 'POINTS');
  const spent = new Prisma.Decimal(points?.amount ?? 0);
  if (
    points &&
    (!customerId || (await balance(tx, customerId)).lt(spent.times(100)))
  )
    throw new ConflictException({
      code: 'points_balance',
      message: 'Review points balance',
    });
  let voucherId: string | undefined;
  if (input.voucherDigest) {
    const voucher = input.payments.find((p) => p.method === 'VOUCHER')!;
    const [row] = await tx.$queryRaw<{ id: string }[]>`
 SELECT b.id FROM voucher_balances b JOIN gift_vouchers v ON v.id=b.id
 WHERE v.digest=${input.voucherDigest} AND NOT b.cancelled AND v.expires_on>=${salonClock(at).date}::date AND b.remaining>=${new Prisma.Decimal(voucher.amount)}`;
    if (!row)
      throw new ConflictException({
        code: 'voucher_invalid',
        message: 'Check voucher and amount',
      });
    voucherId = row.id;
  }
  const policy = customerId ? await latest(tx) : null;
  if (!points && !voucherId && !policy?.threshold.gt(0)) return null;
  const earned = policy?.threshold.gt(0)
    ? BigInt(
        Prisma.Decimal.max(0, net.minus(spent))
          .divToInt(policy.threshold)
          .toFixed(0),
      )
    : 0n;
  return { voucherId, policyId: policy?.id, earned };
}

function command(input: unknown) {
  const v = body(input, [
    'operation',
    'confirmed',
    'requestId',
    'amount',
    'expiresOn',
    'voucherId',
    'reason',
    'threshold',
  ]);
  if (v.confirmed !== true) throw new BadRequestException();
  const id = checkoutId(v.requestId);
  if (v.operation === 'issue') {
    const expiresOn = parseSalonDate(v.expiresOn);
    if (!expiresOn) throw new BadRequestException();
    return {
      operation: 'issue',
      amount: positiveMoney(v.amount),
      expiresOn,
      id,
    } as const;
  }
  if (
    v.operation === 'cancel' &&
    typeof v.reason === 'string' &&
    v.reason.trim().length >= 3 &&
    v.reason.length <= 200 &&
    !/[\p{Cc}\p{Cs}]/u.test(v.reason)
  ) {
    return {
      operation: 'cancel',
      voucherId: checkoutId(v.voucherId),
      reason: v.reason.trim(),
      id,
    } as const;
  }
  if (
    v.operation === 'policy' &&
    typeof v.threshold === 'string' &&
    /^(0|[1-9]\d{0,8})$/.test(v.threshold)
  )
    return { operation: 'policy', threshold: v.threshold, id } as const;
  throw new BadRequestException();
}
@Controller('customers/:customerId')
export class RewardsController {
  constructor(private readonly db: PrismaService) {}
  @Get('points')
  @RequireCapability('checkout:post')
  @Header('Cache-Control', 'no-store')
  async points(@Param('customerId') raw: string) {
    const current = await balance(this.db.client, checkoutId(raw));
    return { available: Prisma.Decimal.max(0, current).toFixed(0) };
  }
  @Get('rewards')
  @RequireCapability('finance:manage')
  @Header('Cache-Control', 'no-store')
  history(@Param('customerId') raw: string) {
    const id = checkoutId(raw);
    return this.db.client.$transaction(
      async (tx) => {
        const policy = await latest(tx);
        const vouchers = await tx.$queryRaw<
          {
            id: string;
            suffix: string;
            amount: string;
            remaining: string;
            expires: string;
            cancelled: boolean;
          }[]
        >`
 SELECT v.id,v.suffix,v.amount::text,b.remaining::numeric(14,2)::text AS remaining,v.expires_on::text AS expires,b.cancelled FROM voucher_balances b JOIN gift_vouchers v ON v.id=b.id WHERE b.customer_id=${id}::uuid ORDER BY v.issued_at DESC`;
        const entries = await tx.$queryRaw<
          {
            saleId: string;
            postedAt: Date;
            original: string;
            earned: string;
            spent: string;
          }[]
        >`
 SELECT sale_id AS "saleId",posted_at AS "postedAt",original::text,earned::bigint::text,spent::bigint::text FROM loyalty_entries WHERE customer_id=${id}::uuid ORDER BY posted_at DESC LIMIT 50`;
        return {
          today: salonClock().date.toISOString().slice(0, 10),
          threshold: policy?.threshold.toFixed(0) ?? '0',
          available: (await creditBalance(tx, id)).toFixed(2),
          points: (await balance(tx, id)).toFixed(0),
          vouchers,
          entries,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
  @Post('rewards')
  @RequireCapability('finance:manage')
  @Header('Cache-Control', 'no-store')
  save(
    @Param('customerId') raw: string,
    @Body() input: unknown,
    @Req() req: AuthRequest,
  ) {
    const customerId = checkoutId(raw),
      actorUserId = authenticatedSession(req).user.id,
      cmd = command(input);
    const digest = hash(JSON.stringify({ customerId, actorUserId, cmd }));
    return this.db.client.$transaction(
      async (tx) => {
        await tx.$executeRaw`LOCK TABLE cash_sessions IN SHARE ROW EXCLUSIVE MODE`;
        const prior = await tx.auditEvent.findFirst({
          where: { targetType: 'RewardRequest', targetId: cmd.id },
        });
        if (prior) {
          if ((prior.changes as { digest: string }).digest !== digest)
            throw new ConflictException();
          return { id: cmd.id, replayed: true };
        }
        const [customer] = await tx.$queryRaw<
          { archived_at: Date | null }[]
        >`SELECT archived_at FROM customers WHERE id=${customerId}::uuid FOR SHARE`;
        if (!customer) throw new NotFoundException();
        const now = new Date();
        let code: string | undefined;
        if (cmd.operation === 'issue') {
          if (
            customer.archived_at ||
            cmd.expiresOn < salonClock(now).date ||
            (await creditBalance(tx, customerId)).lt(cmd.amount)
          )
            throw new ConflictException();
          code = randomBytes(16).toString('hex').toUpperCase();
          await tx.giftVoucher.create({
            data: {
              customerId,
              id: cmd.id,
              digest: hash(code),
              suffix: code.slice(-4),
              amount: cmd.amount,
              expiresOn: cmd.expiresOn,
              issuedAt: now,
            },
          });
        } else if (cmd.operation === 'cancel') {
          const voucher = await tx.giftVoucher.findUnique({
            where: { id: cmd.voucherId, customerId, cancellation: null },
          });
          if (!voucher) throw new ConflictException();
          await tx.voucherCancellation.create({
            data: { voucherId: cmd.voucherId, id: cmd.id, reason: cmd.reason },
          });
        } else {
          await tx.loyaltyPolicy.create({
            data: { id: cmd.id, threshold: cmd.threshold, effectiveAt: now },
          });
        }
        await tx.auditEvent.create({
          data: {
            actorUserId,
            action: 'reward.' + cmd.operation,
            targetType: 'RewardRequest',
            targetId: cmd.id,
            changes: { customerId, digest },
          },
        });
        return { id: cmd.id, code };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
}
