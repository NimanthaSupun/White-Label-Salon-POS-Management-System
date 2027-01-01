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
import { RequireCapability } from '../../auth/access';
import { authenticatedSession, type AuthRequest } from '../../auth/auth.guard';
import { PrismaService } from '../../database/prisma.service';
import { defaults, templates } from './dispatch';

function validate(data: Record<string, unknown>) {
  if (
    !data ||
    data.confirmed !== true ||
    typeof data.revision !== 'number' ||
    !Number.isSafeInteger(data.revision) ||
    data.revision < 0 ||
    data.revision > 2147483646
  )
    throw new BadRequestException();
  return data.revision;
}
function customerId(id: string) {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))
    throw new BadRequestException();
  return id;
}
@Controller()
export class MessagingController {
  constructor(private readonly db: PrismaService) {}
  @Get('admin/messages')
  @RequireCapability('settings:write')
  @Header('Cache-Control', 'private, no-store')
  async settings() {
    const row = await this.db.client.messagingSettings.findUniqueOrThrow({
      where: { id: 1 },
    });
    const history = await this.db.client.appointmentMessage.findMany({
      take: 50,
      orderBy: [{ createdAt: 'desc' }, { due: 'asc' }, { id: 'desc' }],
      select: {
        id: true,
        appointmentId: true,
        channel: true,
        kind: true,
        due: true,
        status: true,
        attempts: true,
        preview: true,
        processedAt: true,
      },
    });
    return {
      enabled: row.enabled,
      revision: row.revision,
      templates: templates(row.templates),
      history,
    };
  }
  @Post('admin/messages')
  @RequireCapability('settings:write')
  save(@Body() data: Record<string, unknown>, @Req() req: AuthRequest) {
    const revision = validate(data),
      actorUserId = authenticatedSession(req).user.id;
    if (
      typeof data.enabled !== 'boolean' ||
      !data.templates ||
      typeof data.templates !== 'object'
    )
      throw new BadRequestException();
    const enabled = data.enabled;
    const values: Record<string, string> = {};
    for (const key of Object.keys(defaults)) {
      const value = (data.templates as Record<string, unknown>)[key];
      if (
        typeof value !== 'string' ||
        value.length > 240 ||
        !value.includes('{when}') ||
        !value.includes('{salon}') ||
        /[{}\p{Cc}]/u.test(value.replace(/\{(salon|when)\}/g, ''))
      )
        throw new BadRequestException();
      values[key] = value.trim();
    }
    return this.db.client.$transaction(async (tx) => {
      const result = await tx.messagingSettings.updateMany({
        where: { id: 1, revision },
        data: { enabled, templates: values, revision: { increment: 1 } },
      });
      if (!result.count) throw new ConflictException();
      if (!enabled)
        await tx.appointmentMessage.updateMany({
          where: { status: 'PENDING' },
          data: { status: 'SKIPPED', processedAt: new Date() },
        });
      await tx.auditEvent.create({
        data: {
          actorUserId,
          action: 'messages.settings',
          targetType: 'MessagingSettings',
          targetId: '1',
          changes: { enabled, revision: revision + 1 },
        },
      });
      return { revision: revision + 1 };
    });
  }
  @Get('customers/:id/messages')
  @RequireCapability('customers:manage')
  @Header('Cache-Control', 'private, no-store')
  async preference(@Param('id') raw: string) {
    const row = await this.db.client.customer.findUnique({
      where: { id: customerId(raw), archivedAt: null },
      select: {
        messageChannel: true,
        messageRevision: true,
        normalizedPhone: true,
      },
    });
    if (!row) throw new NotFoundException();
    return {
      revision: row.messageRevision,
      channel: row.messageChannel ?? 'OFF',
      suffix: row.normalizedPhone?.slice(-4) ?? null,
    };
  }
  @Post('customers/:id/messages')
  @RequireCapability('customers:manage')
  consent(
    @Param('id') raw: string,
    @Body() data: Record<string, unknown>,
    @Req() req: AuthRequest,
  ) {
    const id = customerId(raw),
      actorUserId = authenticatedSession(req).user.id,
      revision = validate(data),
      channel = data.channel;
    if (channel !== 'SMS' && channel !== 'WHATSAPP' && channel !== 'OFF')
      throw new BadRequestException();
    return this.db.client.$transaction(async (tx) => {
      const updated = await tx.customer.updateMany({
        where: {
          id,
          archivedAt: null,
          messageRevision: revision,
          ...(channel === 'OFF' ? {} : { normalizedPhone: { not: null } }),
        },
        data: {
          messageChannel: channel === 'OFF' ? null : channel,
          messageRevision: { increment: 1 },
        },
      });
      if (!updated.count) throw new ConflictException();
      await tx.auditEvent.create({
        data: {
          actorUserId,
          action: 'messages.consent',
          targetType: 'Customer',
          targetId: id,
          changes: { channel, revision: revision + 1 },
        },
      });
      return { revision: revision + 1 };
    });
  }
}
