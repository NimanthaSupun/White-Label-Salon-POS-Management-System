import { PrismaService } from '../database/prisma.service';
import { SalonRole } from '../generated/prisma/client';
import { AuthService } from './auth.service';

describe('AuthService session expiry', () => {
  const now = new Date('2026-12-12T02:00:00.000Z');
  const findFirst = jest.fn();
  const prisma = {
    client: { session: { findFirst } },
  } as unknown as PrismaService;
  const auth = new AuthService(prisma);
  const user = {
    id: 'staff-id',
    email: 'staff@example.com',
    role: SalonRole.OWNER,
  };

  beforeEach(() => {
    jest.useFakeTimers({ now });
    findFirst.mockReset();
  });

  afterEach(() => jest.useRealTimers());

  it.each([-60_000, 0, 60_000])(
    'checks the stored instant when expiry is %i ms from now',
    async (offset) => {
      const session = {
        id: 'session-id',
        user,
        expiresAt: new Date(now.getTime() + offset),
      };
      findFirst.mockResolvedValue(session);
      await expect(
        auth.findActiveSession('synthetic-session'),
      ).resolves.toEqual(offset > 0 ? session : null);
    },
  );
});
