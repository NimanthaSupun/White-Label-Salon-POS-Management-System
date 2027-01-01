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
import { createHash } from 'node:crypto';
import { RequireCapability } from '../../auth/access';
import { authenticatedSession, type AuthRequest } from '../../auth/auth.guard';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { salonClock } from '../schedule-clock';
import { activeService } from '../appointments/booking-policy';
import { body, checkoutId, positiveMoney } from './checkout.dto';
import { creditBalance } from './advances';
import { calculateTax, currentPolicy } from './tax';

type Tx = Prisma.TransactionClient;
type ServiceLine = {
  id: string;
  serviceId: string | null;
  quantity: Prisma.Decimal;
  unitPrice: Prisma.Decimal | null;
  nameSnapshot: string;
};
const date = (d: Date) => d.toISOString().slice(0, 10);
function numberField(input: unknown, min: number, max: number) {
  if (
    typeof input !== 'number' ||
    !Number.isInteger(input) ||
    input < min ||
    input > max
  )
    throw new BadRequestException();
  return input;
}
function text(input: unknown, max: number) {
  if (
    typeof input !== 'string' ||
    input.trim().length < 3 ||
    input.length > max ||
    /[\p{Cc}\p{Cs}]/u.test(input)
  )
    throw new BadRequestException();
  return input.trim();
}
function parse(input: unknown) {
  const data = body(input, [
    'operation',
    'requestId',
    'confirmed',
    'serviceId',
    'name',
    'price',
    'kind',
    'paid',
    'bonus',
    'days',
    'planId',
    'passId',
    'reason',
  ]);
  if (data.confirmed !== true) throw new BadRequestException();
  const id = checkoutId(data.requestId);
  if (data.operation === 'issue')
    return { id, operation: 'issue', planId: checkoutId(data.planId) } as const;
  if (data.operation === 'cancel')
    return {
      id,
      operation: 'cancel',
      passId: checkoutId(data.passId),
      reason: text(data.reason, 200),
    } as const;
  if (
    data.operation !== 'publish' ||
    (data.kind !== 'PACKAGE' && data.kind !== 'MEMBERSHIP')
  )
    throw new BadRequestException();
  const price = positiveMoney(data.price),
    paid = numberField(data.paid, 1, 500);
  if (new Prisma.Decimal(price).times(paid).gt('999999999999.99'))
    throw new BadRequestException();
  return {
    id,
    operation: 'publish',
    plan: {
      name: text(data.name, 100),
      serviceId: checkoutId(data.serviceId),
      kind: data.kind,
      paid,
      bonus: numberField(data.bonus, 0, 500),
      days: numberField(data.days, 1, 3650),
      price,
    },
  } as const;
}

export async function eligible(
  tx: Tx,
  customerId: string,
  lines: ServiceLine[],
  now: Date,
) {
  const passes = await tx.$queryRaw<
    {
      id: string;
      serviceId: string;
      name: string;
      price: Prisma.Decimal;
      bonus: boolean;
      left: number;
      expires: Date;
    }[]
  >`
 SELECT b.id,p.service_id AS "serviceId",p.name,b.price,b.paid_left=0 AS bonus,(b.paid_left+b.bonus_left)::int AS "left",c.expires_on AS expires
 FROM pass_balances b JOIN customer_passes c ON c.id=b.id JOIN package_plans p ON p.id=c.plan_id
 WHERE b.customer_id=${customerId}::uuid AND c.expires_on>=${salonClock(now).date}::date AND b.paid_left+b.bonus_left>0
 ORDER BY c.expires_on,c.issued_at,c.id`;
  return passes.flatMap((pass) =>
    lines.flatMap((line) => {
      if (
        line.serviceId !== pass.serviceId ||
        !line.quantity.eq(1) ||
        !line.unitPrice?.gt(0)
      )
        return [];
      return [
        {
          passId: pass.id,
          lineId: line.id,
          bonus: pass.bonus,
          name: pass.name,
          service: line.nameSnapshot,
          originalPrice: line.unitPrice.toFixed(2),
          left: pass.left,
          expires: date(pass.expires),
          amount: pass.bonus
            ? '0.00'
            : Prisma.Decimal.min(line.unitPrice, pass.price).toFixed(2),
        },
      ];
    }),
  );
}

@Controller()
export class PackagesController {
  constructor(private readonly prisma: PrismaService) {}
  @Get('sales/:id/packages')
  @RequireCapability('checkout:post')
  @Header('Cache-Control', 'no-store')
  quotes(@Param('id') raw: string) {
    const id = checkoutId(raw);
    return this.prisma.client.$transaction(
      async (tx) => {
        const sale = await tx.sale.findUnique({
          where: { id, status: 'DRAFT', abandonment: null },
          select: {
            customerId: true,
            totalDiscount: true,
            lines: {
              select: {
                id: true,
                quantity: true,
                unitPrice: true,
                serviceId: true,
                productId: true,
                nameSnapshot: true,
                netAmount: true,
              },
            },
          },
        });
        if (!sale) throw new NotFoundException();
        if (!sale.customerId || !sale.totalDiscount.isZero()) return [];
        const now = new Date(),
          policy = await currentPolicy(tx, now);
        const options = await eligible(tx, sale.customerId, sale.lines, now);
        return options.map((option) => {
          const tax = calculateTax(
            policy,
            sale.lines.map((line) =>
              option.bonus && option.lineId === line.id
                ? { ...line, netAmount: new Prisma.Decimal(0) }
                : line,
            ),
          );
          return {
            ...option,
            due: tax.total.minus(option.amount).toFixed(2),
            total: tax.total.toFixed(2),
            tax: tax.taxAmount.toFixed(2),
          };
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  @Get('customers/:id/packages')
  @RequireCapability('finance:manage')
  @Header('Cache-Control', 'no-store')
  list(@Param('id') raw: string) {
    const customerId = checkoutId(raw);
    return this.prisma.client.$transaction(
      async (tx) => {
        const services = await tx.service.findMany({
          where: { ...activeService, priceMode: 'FIXED', basePrice: { gt: 0 } },
          select: { id: true, name: true, basePrice: true },
          orderBy: { name: 'asc' },
        });
        const plans = await tx.packagePlan.findMany({
          where: { service: activeService },
          orderBy: { createdAt: 'desc' },
        });
        const passes = await tx.customerPass.findMany({
          where: { customerId },
          include: {
            plan: true,
            cancellation: true,
            uses: {
              select: {
                bonus: true,
                amount: true,
                line: {
                  select: {
                    sale: {
                      select: {
                        id: true,
                        postedAt: true,
                        reversals: {
                          where: { kind: 'VOID' },
                          select: { id: true },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          orderBy: { issuedAt: 'desc' },
        });
        const today = salonClock().date;
        return {
          available: (await creditBalance(tx, customerId)).toFixed(2),
          services,
          plans: plans.map((p) => ({
            ...p,
            cost: p.price.times(p.paid).toFixed(2),
          })),
          passes: passes.map((p) => {
            const history = p.uses.map((u) => ({
              saleId: u.line.sale.id,
              postedAt: u.line.sale.postedAt,
              voided: !!u.line.sale.reversals.length,
              bonus: u.bonus,
              amount: u.amount.toFixed(2),
            }));
            const used = history.filter((h) => !h.voided),
              left = p.plan.paid + p.plan.bonus - used.length;
            return {
              id: p.id,
              plan: p.plan,
              expires: date(p.expiresOn),
              issuedAt: p.issuedAt,
              history,
              used: used.length,
              left: p.cancellation ? 0 : left,
              status: p.cancellation
                ? 'Cancelled'
                : !left
                  ? 'Completed'
                  : p.expiresOn < today
                    ? 'Expired'
                    : 'Active',
              reserved: p.cancellation
                ? '0.00'
                : p.plan.price
                    .times(p.plan.paid - used.filter((h) => !h.bonus).length)
                    .toFixed(2),
            };
          }),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  @Post('customers/:id/packages')
  @RequireCapability('finance:manage')
  @Header('Cache-Control', 'no-store')
  write(
    @Param('id') raw: string,
    @Body() input: unknown,
    @Req() req: AuthRequest,
  ) {
    const customerId = checkoutId(raw),
      actorUserId = authenticatedSession(req).user.id,
      cmd = parse(input);
    const digest = createHash('sha256')
      .update(JSON.stringify({ customerId, actorUserId, cmd }))
      .digest('hex');
    return this.prisma.client.$transaction(
      async (tx) => {
        await tx.$executeRaw`LOCK TABLE cash_sessions IN SHARE ROW EXCLUSIVE MODE`;
        const prior = await tx.auditEvent.findFirst({
          where: { targetType: 'PackageRequest', targetId: cmd.id },
        });
        if (prior) {
          if ((prior.changes as { digest: string }).digest !== digest)
            throw new ConflictException();
          return { id: cmd.id };
        }
        const [customer] = await tx.$queryRaw<
          { archived_at: Date | null }[]
        >`SELECT archived_at FROM customers WHERE id=${customerId}::uuid FOR SHARE`;
        if (!customer) throw new NotFoundException();
        if (customer.archived_at && cmd.operation !== 'cancel')
          throw new ConflictException();
        if (cmd.operation === 'publish') {
          const service = await tx.service.findUnique({
            where: {
              id: cmd.plan.serviceId,
              ...activeService,
              priceMode: 'FIXED',
              basePrice: cmd.plan.price,
            },
          });
          if (!service) throw new ConflictException();
          await tx.packagePlan.create({
            data: { id: cmd.id, ...cmd.plan, serviceName: service.name },
          });
        } else if (cmd.operation === 'issue') {
          const plan = await tx.packagePlan.findUnique({
            where: {
              id: cmd.planId,
              service: { ...activeService, priceMode: 'FIXED' },
            },
          });
          if (
            !plan ||
            (await creditBalance(tx, customerId)).lt(
              plan.price.times(plan.paid),
            )
          )
            throw new ConflictException();
          const issuedAt = new Date(),
            expiresOn = salonClock(issuedAt).date;
          expiresOn.setUTCDate(expiresOn.getUTCDate() + plan.days - 1);
          await tx.customerPass.create({
            data: {
              id: cmd.id,
              customerId,
              planId: cmd.planId,
              issuedAt,
              expiresOn,
            },
          });
        } else {
          const pass = await tx.customerPass.findUnique({
            where: { id: cmd.passId, customerId, cancellation: null },
          });
          if (!pass) throw new ConflictException();
          await tx.passCancellation.create({
            data: { id: cmd.id, passId: cmd.passId, reason: cmd.reason },
          });
        }
        await tx.auditEvent.create({
          data: {
            actorUserId,
            action: 'package.' + cmd.operation,
            targetType: 'PackageRequest',
            targetId: cmd.id,
            changes: { digest, customerId },
          },
        });
        return { id: cmd.id };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
}
