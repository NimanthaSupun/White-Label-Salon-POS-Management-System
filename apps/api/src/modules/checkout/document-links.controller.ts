import { createHash, randomBytes } from 'node:crypto';
import {
  Body,
  Controller,
  Header,
  HttpException,
  NotFoundException,
  Post,
  Req,
  StreamableFile,
} from '@nestjs/common';
import { Public, RequireCapability } from '../../auth/access';
import { authenticatedSession, type AuthRequest } from '../../auth/auth.guard';
import { PrismaService } from '../../database/prisma.service';
import { paidPayslip } from '../staff/payroll.controller';
import { body, checkoutId } from './checkout.dto';
import { CheckoutService } from './checkout.service';

type Kind = 'receipt' | 'payslip';
function hash(token: string) {
  return createHash('sha256').update(token).digest('hex');
}
function audit(
  kind: Kind,
  targetId: string,
  event: string,
  actorUserId?: string,
) {
  return {
    action: kind + '.link.' + event,
    targetType: kind === 'receipt' ? 'Sale' : 'PayrollDraft',
    targetId,
    ...(actorUserId ? { actorUserId } : { systemSource: 'public-receipt' }),
  };
}
const eligible = { status: 'POSTED', reversals: { none: {} } } as const;
const paid = {
  events: { some: { kind: 'PAID' }, none: { kind: 'REVERSED' } },
  staff: { archivedAt: null, user: { disabledAt: null } },
};

@Controller('documents')
export class DocumentLinksController {
  constructor(
    private readonly db: PrismaService,
    private readonly checkout: CheckoutService,
  ) {}
  @Post('receipt/manage')
  @RequireCapability('checkout:post')
  @Header('Cache-Control', 'private, no-store')
  receipt(@Body() input: unknown, @Req() req: AuthRequest) {
    return this.manage('receipt', input, authenticatedSession(req).user.id);
  }
  @Post('payslip/manage')
  @RequireCapability('finance:manage')
  @Header('Cache-Control', 'private, no-store')
  payslip(@Body() input: unknown, @Req() req: AuthRequest) {
    return this.manage('payslip', input, authenticatedSession(req).user.id);
  }
  private manage(kind: Kind, input: unknown, actor: string) {
    const { id, action, confirmed } = body(input, [
      'id',
      'action',
      'confirmed',
    ]);
    const resourceId = checkoutId(id);
    if (action !== 'revoke' && (action !== 'issue' || confirmed !== true))
      throw new HttpException('Confirm recipient permission', 400);
    return this.db.client.$transaction(async (tx) => {
      const key = { kind, resourceId };
      if (action === 'revoke') {
        const { count } = await tx.documentLink.deleteMany({ where: key });
        if (count)
          await tx.auditEvent.create({
            data: audit(kind, resourceId, 'revoked', actor),
          });
        return { revoked: true };
      }
      let recipientId: string | null = null;
      if (kind === 'receipt') {
        if (
          !(await tx.sale.findFirst({
            where: { id: resourceId, ...eligible },
            select: { id: true },
          }))
        )
          throw new NotFoundException();
      } else {
        const row = await tx.payrollDraft.findFirst({
          where: { id: resourceId, ...paid },
          select: { staff: { select: { userId: true } } },
        });
        if (!row?.staff.userId) throw new NotFoundException();
        recipientId = row.staff.userId;
      }
      const token = randomBytes(32).toString('base64url');
      const expiresAt = new Date(
        Date.now() + 3600000 * (kind === 'receipt' ? 24 : 1),
      );
      const data = { digest: hash(token), recipientId, expiresAt };
      await tx.documentLink.upsert({
        where: { kind_resourceId: key },
        create: { ...key, ...data },
        update: data,
      });
      await tx.auditEvent.create({
        data: audit(kind, resourceId, 'issued', actor),
      });
      return { token, expiresAt };
    });
  }
  // Bound public lookups even behind the shared web proxy. Never trust forwarded IP headers.
  private windowEnd = 0;
  private attempts = 0;
  @Public()
  @Post('receipt/open')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  async openReceipt(@Body() input: unknown) {
    if (Date.now() >= this.windowEnd) {
      this.windowEnd = Date.now() + 60000;
      this.attempts = 0;
    }
    if (++this.attempts > 120) throw new HttpException('Try again later', 429);
    const link = await this.lookup('receipt', input);
    const id = link.resourceId;
    const r = await this.checkout.receipt(id);
    await this.db.client.$transaction(async (tx) => {
      if (
        !(await tx.sale.findFirst({
          where: { id, ...eligible },
          select: { id: true },
        })) ||
        !(await tx.documentLink.findFirst({
          where: { digest: link.digest, expiresAt: { gt: new Date() } },
        }))
      )
        throw new NotFoundException();
      await tx.auditEvent.create({ data: audit('receipt', id, 'opened') });
    });
    return {
      business: r.salon?.businessName,
      receiptNumber: r.receiptNumber,
      postedAt: r.postedAt,
      currency: r.currency,
      total: r.total,
      subtotal: r.subtotal,
      totalDiscount: r.totalDiscount,
      tax: r.tax,
      lines: r.lines.map(({ name, quantity, unitPrice, lineTotal }) => ({
        name,
        quantity,
        unitPrice,
        lineTotal,
      })),
    };
  }
  private async lookup(kind: Kind, input: unknown) {
    const { token } = body(input, ['token']);
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token))
      throw new NotFoundException();
    const link = await this.db.client.documentLink.findUnique({
      where: { digest: hash(token), kind, expiresAt: { gt: new Date() } },
    });
    if (!link) throw new NotFoundException();
    return link;
  }
  @Post('payslip/open')
  @RequireCapability('session:read')
  @Header('Cache-Control', 'private, no-store')
  async openPayslip(@Body() input: unknown, @Req() req: AuthRequest) {
    const actor = authenticatedSession(req).user.id;
    const link = await this.lookup('payslip', input);
    if (link.recipientId !== actor) throw new NotFoundException();
    const id = link.resourceId;
    const file = await this.db.client.$transaction(async (tx) => {
      const row = await tx.payrollDraft.findFirst({
        where: { id, ...paid, staff: { ...paid.staff, userId: actor } },
      });
      if (!row) throw new NotFoundException();
      const claimed = await tx.documentLink.deleteMany({
        where: { digest: link.digest, expiresAt: { gt: new Date() } },
      });
      if (!claimed.count) throw new NotFoundException();
      const bytes = await paidPayslip(row);
      await tx.auditEvent.create({
        data: audit('payslip', id, 'opened', actor),
      });
      return bytes;
    });
    return new StreamableFile(file, {
      type: 'application/pdf',
      disposition: 'attachment; filename="payslip.pdf"',
    });
  }
}
