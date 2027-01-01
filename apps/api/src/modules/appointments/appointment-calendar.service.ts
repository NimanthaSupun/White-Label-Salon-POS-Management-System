import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import {
  formatSalonInterval,
  parseSalonDate,
  salonClock,
  salonInstant,
  scheduleTimezone,
} from '../schedule-clock';
import { parseBookingId } from './appointment-booking.dto';

const agendaSize = 30;
const gridSize = 500;
const staffSelect = { id: true, displayName: true } as const;

export function parseCalendarQuery(
  query: Record<string, unknown>,
  own: boolean,
) {
  const { date, page = '1', staffId } = query;
  if (
    Object.keys(query).some(
      (key) =>
        !['date', 'page', ...(own ? [] : ['staffId', 'view'])].includes(key),
    ) ||
    (query.view !== undefined && query.view !== 'grid') ||
    typeof page !== 'string' ||
    !/^[1-9]\d{0,5}$/.test(page)
  )
    throw new BadRequestException('Choose valid calendar filters');

  const day = date === undefined ? salonClock().date : parseSalonDate(date);
  if (!day) throw new BadRequestException('Choose a valid calendar date');

  return {
    day,
    page: Number(page),
    ...(query.view === 'grid' && { grid: true }),
    staffId:
      staffId === undefined || staffId === ''
        ? undefined
        : parseBookingId(staffId),
  };
}

@Injectable()
export class AppointmentCalendarService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    { day, page, staffId, grid }: ReturnType<typeof parseCalendarQuery>,
    ownUserId?: string,
  ) {
    const pageSize = grid && !ownUserId ? gridSize : agendaSize;
    const startsAt = { gte: salonInstant(day, 0), lt: salonInstant(day, 1440) };
    try {
      return await this.prisma.client.$transaction(
        async (tx) => {
          const rows = await tx.appointmentService.findMany({
            where: {
              startsAt,
              staffId,
              ...(ownUserId && {
                staff: { userId: ownUserId, archivedAt: null },
              }),
            },
            select: {
              id: true,
              startsAt: true,
              endsAt: true,
              serviceNameSnapshot: true,
              staff: { select: staffSelect },
              appointment: {
                select: {
                  id: true,
                  status: true,
                  ...(!ownUserId && {
                    customer: { select: { displayName: true } },
                  }),
                },
              },
            },
            orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
            skip: (page - 1) * pageSize,
            take: pageSize + 1,
          });
          const staff = ownUserId
            ? []
            : await tx.staff.findMany({
                where: {
                  OR: [
                    { canTakeBookings: true, archivedAt: null },
                    { appointmentServices: { some: { startsAt } } },
                    ...(staffId ? [{ id: staffId }] : []),
                  ],
                },
                select: staffSelect,
                orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
              });
          return {
            date: day.toISOString().slice(0, 10),
            timezone: scheduleTimezone,
            page,
            hasNext: rows.length > pageSize,
            staff,
            items: rows.slice(0, pageSize).map((line) => ({
              id: line.id,
              serviceName: line.serviceNameSnapshot,
              staff: line.staff,
              status: line.appointment.status,
              ...formatSalonInterval(line.startsAt, line.endsAt),
              ...(!ownUserId && {
                appointmentId: line.appointment.id,
                customerName: line.appointment.customer?.displayName ?? null,
              }),
            })),
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
      );
    } catch {
      throw new ServiceUnavailableException(
        'Appointment calendar is unavailable',
      );
    }
  }
}
