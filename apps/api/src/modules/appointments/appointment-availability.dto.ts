import { BadRequestException } from '@nestjs/common';
import { parseSalonDate, salonClock } from '../schedule-clock';

export function parseAvailabilityQuery(query: Record<string, unknown>) {
  const { date: input, serviceId } = query;
  const day = parseAvailabilityDay(input);
  if (
    typeof serviceId !== 'string' ||
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(serviceId)
  )
    throw new BadRequestException({
      code: 'availability_service',
      message: 'Choose a service',
    });

  return { ...day, serviceId };
}

export function parseAvailabilityDay(input: unknown, defaultToday = false) {
  const clock = salonClock();
  const date =
    defaultToday && input === undefined ? clock.date : parseSalonDate(input);
  if (!date)
    throw new BadRequestException({
      code: 'availability_date',
      message: 'Choose a valid date',
    });
  if (date < clock.date)
    throw new BadRequestException({
      code: 'availability_past',
      message: 'Choose today or a future date',
    });
  return {
    date,
    earliestMinute:
      date.getTime() === clock.date.getTime() ? clock.nextWholeMinute : 0,
  };
}
