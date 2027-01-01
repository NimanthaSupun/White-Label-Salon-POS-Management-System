import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';

export const defaults: Record<string, string> = {
  CONFIRMATION: '{salon}: Your appointment is confirmed for {when}.',
  REMINDER: '{salon}: A reminder about your appointment at {when}.',
  RESCHEDULED: '{salon}: Your appointment has been updated to {when}.',
  CANCELLED: '{salon}: Your appointment for {when} has been cancelled.',
};
const time = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Colombo',
  dateStyle: 'medium',
  timeStyle: 'short',
});
export function templates(value: Prisma.JsonValue) {
  return { ...defaults, ...(value as Record<string, string>) };
}
type Message = { id: string; channel: string; body: string };
type Simulator = (message: Message) => Promise<void>;
// No destination or external credentials are passed to the simulator.
const simulate: Simulator = () => Promise.resolve();
export async function dispatch(
  tx: Prisma.TransactionClient,
  now: Date,
  send: Simulator = simulate,
) {
  const batch = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM appointment_messages WHERE status='PENDING' AND due<=${now} ORDER BY due,id LIMIT 20 FOR UPDATE SKIP LOCKED`;
  if (!batch.length) return 0;
  const config = await tx.messagingSettings.findUniqueOrThrow({
    where: { id: 1 },
  });
  const salon = await tx.salonSettings.findFirst({
    select: { businessName: true },
  });
  const messages = await tx.appointmentMessage.findMany({
    where: { id: { in: batch.map((x) => x.id) } },
    include: {
      appointment: {
        select: {
          status: true,
          scheduleVersion: true,
          customer: {
            select: {
              archivedAt: true,
              messageChannel: true,
              messageRevision: true,
              normalizedPhone: true,
            },
          },
        },
      },
    },
    orderBy: [{ due: 'asc' }, { id: 'asc' }],
  });
  for (const m of messages) {
    const a = m.appointment,
      c = a.customer;
    const where = { id: m.id };
    if (
      !config.enabled ||
      !c?.normalizedPhone ||
      c.archivedAt ||
      c.messageRevision !== m.consent ||
      c.messageChannel !== m.channel ||
      a.scheduleVersion !== m.version ||
      a.status !== (m.kind === 'CANCELLED' ? 'CANCELLED' : 'BOOKED') ||
      m.startsAt <= now
    ) {
      await tx.appointmentMessage.update({
        where,
        data: { status: 'SKIPPED', processedAt: now },
      });
      continue;
    }
    const text = templates(config.templates)[m.kind].replace(
      /\{(salon|when)\}/g,
      (token) =>
        token === '{salon}'
          ? (salon?.businessName ?? 'Salon')
          : time.format(m.startsAt) + ' (Colombo)',
    );
    const attempts = m.attempts + 1;
    try {
      await send({ id: m.id, channel: m.channel, body: text });
    } catch {
      const final = attempts >= 4;
      await tx.appointmentMessage.update({
        where,
        data: {
          status: final ? 'FAILED' : 'PENDING',
          attempts,
          processedAt: final ? now : null,
          due: final ? m.due : new Date(+now + 60000 * 2 ** m.attempts),
        },
      });
      continue;
    }
    await tx.appointmentMessage.update({
      where,
      data: { status: 'SIMULATED', attempts, processedAt: now, preview: text },
    });
  }
  return messages.length;
}
@Injectable()
export class BookingDispatcher implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running = false;
  constructor(private readonly db: PrismaService) {}
  onModuleInit() {
    this.timer = setInterval(() => {
      void this.tick();
    }, 5000);
    this.timer.unref();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
  private async tick() {
    if (this.running) return;
    this.running = true;
    try {
      await this.db.client.$transaction((tx) => dispatch(tx, new Date()));
    } catch {
      Logger.warn(
        'Appointment message queue unavailable. Will retry.',
        'BookingDispatcher',
      );
    } finally {
      this.running = false;
    }
  }
}
