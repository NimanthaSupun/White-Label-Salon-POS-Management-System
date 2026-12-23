import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Post,
  Req,
  HttpException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { RequireCapability } from '../../auth/access';
import { authenticatedSession, type AuthRequest } from '../../auth/auth.guard';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { classes, developmentTax } from './tax';

async function catalog(db: Prisma.TransactionClient) {
  const services = await db.service.findMany({
    select: { id: true, name: true, code: true, active: true },
    orderBy: { name: 'asc' },
  });
  const products = await db.product.findMany({
    select: { id: true, name: true, sku: true, active: true },
    orderBy: { name: 'asc' },
  });
  return [
    ...services.map((s) => ({
      key: 'service:' + s.id,
      label: s.name + ' · ' + s.code,
      active: s.active,
    })),
    ...products.map((p) => ({
      key: 'product:' + p.id,
      label: p.name + ' · ' + p.sku,
      active: p.active,
    })),
  ];
}
function object(data: unknown): data is Record<string, unknown> {
  return !!data && typeof data === 'object' && !Array.isArray(data);
}
function invalid(): never {
  throw new BadRequestException('Invalid tax policy');
}
@Controller('admin/tax-policies')
@RequireCapability('settings:write')
export class TaxController {
  constructor(private readonly prisma: PrismaService) {}
  @Get()
  @Header('Cache-Control', 'no-store')
  async list() {
    const db = this.prisma.client;
    const policies = await db.taxPolicy.findMany({
      orderBy: { effectiveAt: 'desc' },
    });
    const now = new Date();
    return {
      enabled: developmentTax(),
      items: await catalog(db),
      activeId: policies.find((p) => p.effectiveAt <= now)?.id ?? null,
      policies,
    };
  }
  @Post()
  @Header('Cache-Control', 'no-store')
  async publish(@Req() request: AuthRequest, @Body() input: unknown) {
    if (
      !object(input) ||
      Object.keys(input).some(
        (k) =>
          ![
            'mode',
            'rate',
            'effectiveDate',
            'classifications',
            'version',
          ].includes(k),
      )
    )
      invalid();
    const { mode, rate, effectiveDate, classifications, version } = input;
    if (
      typeof mode !== 'string' ||
      !['NONE', 'EXCLUSIVE', 'INCLUSIVE'].includes(mode) ||
      typeof rate !== 'string' ||
      !/^\d{1,3}(\.\d{1,4})?$/.test(rate) ||
      typeof effectiveDate !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate) ||
      !object(classifications) ||
      !Number.isSafeInteger(version)
    )
      invalid();
    if (!developmentTax()) throw new ForbiddenException('Development tax only');
    const percent = new Prisma.Decimal(rate);
    if (percent.gt(100) || (mode === 'NONE' && !percent.isZero())) invalid();
    const midnight = new Date(effectiveDate + 'T00:00:00+05:30');
    const day = (d: Date) =>
      new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10);
    if (isNaN(midnight.getTime()) || day(midnight) !== effectiveDate) invalid();
    const actorUserId = authenticatedSession(request).user.id;
    return this.prisma.client
      .$transaction(async (tx) => {
        await tx.$executeRaw`LOCK TABLE tax_policies IN SHARE ROW EXCLUSIVE MODE`;
        const now = new Date();
        if (effectiveDate < day(now)) invalid();
        const effectiveAt = midnight > now ? midnight : now;
        if (
          (await tx.taxPolicy.count()) !== version ||
          (await tx.taxPolicy.findUnique({ where: { effectiveAt } }))
        )
          throw new ConflictException('Refresh the policy schedule');
        const items = await catalog(tx);
        const keys = new Set(items.map((i) => i.key));
        const mapping: Record<string, string> = {};
        for (const [key, value] of Object.entries(classifications)) {
          if (
            !keys.has(key) ||
            typeof value !== 'string' ||
            !classes.includes(value)
          )
            invalid();
          mapping[key] = value;
        }
        if (mode !== 'NONE' && items.some((i) => i.active && !mapping[i.key]))
          invalid();
        const policy = await tx.taxPolicy.create({
          data: { mode, rate: percent, classifications: mapping, effectiveAt },
        });
        await tx.auditEvent.create({
          data: {
            actorUserId,
            targetType: 'TaxPolicy',
            targetId: policy.id,
            action: 'tax.policy_published',
            changes: {
              mode,
              rate,
              effectiveAt: effectiveAt.toISOString(),
              basis: policy.basis,
              classifications: mapping,
            },
          },
        });
        return policy;
      })
      .catch((error: unknown) => {
        if (error instanceof HttpException) throw error;
        throw new ServiceUnavailableException(
          'Could not confirm the tax policy',
        );
      });
  }
}
