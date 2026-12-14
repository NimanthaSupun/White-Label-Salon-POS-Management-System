import { parseSalonDate, salonClock, salonInstant } from '../schedule-clock';
import { availableStartWindows, excludeStart } from './availability-windows';

describe('Appointment availability windows', () => {
  it('fits the entire service inside salon hours, including a single exact start', () => {
    expect(
      availableStartWindows(
        [{ startMinute: 540, endMinute: 665 }],
        { startMinute: 550, endMinute: 600 },
        50,
        0,
      ),
    ).toEqual([{ earliestStart: 550, latestStart: 550, endsBy: 600 }]);
  });

  it('joins adjacent shifts but never reaches across a break', () => {
    const shifts = [
      { startMinute: 580, endMinute: 630 },
      { startMinute: 540, endMinute: 580 },
      { startMinute: 650, endMinute: 690 },
    ];
    const hours = { startMinute: 540, endMinute: 700 };
    expect(availableStartWindows(shifts, hours, 75, 0)).toEqual([
      { earliestStart: 540, latestStart: 555, endsBy: 630 },
    ]);
    expect(availableStartWindows(shifts, hours, 95, 0)).toEqual([]);
  });

  it('starts at the next whole minute when checking today', () => {
    const shifts = [{ startMinute: 540, endMinute: 630 }];
    const hours = { startMinute: 540, endMinute: 600 };
    expect(availableStartWindows(shifts, hours, 30, 568)).toEqual([
      { earliestStart: 568, latestStart: 570, endsBy: 600 },
    ]);
    expect(availableStartWindows(shifts, hours, 30, 571)).toEqual([]);
  });

  it('removes existing appointments and allows a service to end exactly when the next begins', () => {
    const hours = { startMinute: 540, endMinute: 740 };
    expect(
      availableStartWindows([hours], hours, 45, 0, [
        { startMinute: 585, endMinute: 630 },
        { startMinute: 640, endMinute: 680 },
      ]),
    ).toEqual([
      { earliestStart: 540, latestStart: 540, endsBy: 585 },
      { earliestStart: 680, latestStart: 695, endsBy: 740 },
    ]);
  });

  it('omits the unchanged start while keeping starts that overlap the old booking', () => {
    expect(
      excludeStart(
        [{ earliestStart: 540, latestStart: 600, endsBy: 645 }],
        570,
      ),
    ).toEqual([
      { earliestStart: 540, latestStart: 569, endsBy: 645 },
      { earliestStart: 571, latestStart: 600, endsBy: 645 },
    ]);
    expect(
      excludeStart(
        [{ earliestStart: 540, latestStart: 540, endsBy: 585 }],
        540,
      ),
    ).toEqual([]);
  });
});

describe('Salon calendar clock', () => {
  it('uses the Colombo date and rounds a partial minute up', () => {
    expect(salonClock(new Date('2026-12-13T18:30:00.000Z'))).toEqual({
      date: new Date('2026-12-14T00:00:00.000Z'),
      minute: 0,
      nextWholeMinute: 0,
    });
    expect(salonClock(new Date('2026-12-13T18:29:59.999Z'))).toEqual({
      date: new Date('2026-12-13T00:00:00.000Z'),
      minute: 1439,
      nextWholeMinute: 1440,
    });
  });

  it('stores Colombo times as UTC instants including midnight at the end of a day', () => {
    const date = new Date('2026-12-13T00:00:00.000Z');
    expect(salonInstant(date, 540).toISOString()).toBe(
      '2026-12-13T03:30:00.000Z',
    );
    expect(salonInstant(date, 1440).toISOString()).toBe(
      '2026-12-13T18:30:00.000Z',
    );
  });

  it('rejects invalid calendar dates instead of normalizing them', () => {
    expect(parseSalonDate('2026-02-29')).toBeNull();
    expect(parseSalonDate('2028-02-29')).toEqual(
      new Date('2028-02-29T00:00:00.000Z'),
    );
  });
});
