import {
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../../database/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { SalonSettingsService } from './salon-settings.service';

const branding = {
  businessName: 'Royal Beauty Salon',
  logoUrl: null,
  faviconUrl: null,
  primaryColor: '#2563EB',
  secondaryColor: '#64748B',
};
const updatedAt = new Date('2026-12-12T07:00:00.000Z');
const cacheKey = `v2:branding:${updatedAt.toISOString()}`;

describe('SalonSettingsService', () => {
  const findUnique = jest.fn();
  const upsert = jest.fn();
  const audit = jest.fn();
  const tx = {
    $queryRaw: jest.fn(),
    salonSettings: { findUnique, upsert },
    auditEvent: { create: audit },
  };
  const redis = { enabled: true, get: jest.fn(), set: jest.fn() };
  let service: SalonSettingsService;

  beforeEach(async () => {
    findUnique.mockReset();
    findUnique.mockResolvedValueOnce({ updatedAt });
    upsert.mockReset();
    audit.mockReset();
    redis.enabled = true;
    redis.get.mockReset().mockResolvedValue(null);
    redis.set.mockReset().mockResolvedValue(true);
    const module = await Test.createTestingModule({
      providers: [
        SalonSettingsService,
        {
          provide: PrismaService,
          useValue: {
            client: {
              salonSettings: { findUnique },
              $transaction: (run: (client: typeof tx) => unknown) => run(tx),
            },
          },
        },
        { provide: RedisService, useValue: redis },
      ],
    }).compile();
    service = module.get(SalonSettingsService);
  });

  it('selects and caches only the public fields on a cache miss', async () => {
    findUnique.mockResolvedValue(branding);

    await expect(service.getBranding()).resolves.toEqual(branding);
    expect(redis.get).toHaveBeenCalledWith(cacheKey);
    expect(findUnique).toHaveBeenCalledWith({
      where: { id: 'default' },
      select: {
        businessName: true,
        logoUrl: true,
        faviconUrl: true,
        primaryColor: true,
        secondaryColor: true,
      },
    });
    expect(redis.set).toHaveBeenCalledWith(
      cacheKey,
      JSON.stringify(branding),
      60,
    );
  });

  it('serves a valid cache hit, projecting only the public fields', async () => {
    redis.get.mockResolvedValue(
      JSON.stringify({ ...branding, brNumber: 'private-fixture' }),
    );

    await expect(service.getBranding()).resolves.toEqual(branding);
    expect(findUnique).toHaveBeenCalledTimes(1);
    expect(findUnique).toHaveBeenCalledWith({
      where: { id: 'default' },
      select: { updatedAt: true },
    });
    expect(redis.set).not.toHaveBeenCalled();
  });

  it.each([
    '{',
    JSON.stringify({ ...branding, primaryColor: 'not-a-hex-color' }),
    JSON.stringify({ businessName: 'Incomplete' }),
  ])(
    'replaces an invalid cached value with database branding',
    async (value) => {
      redis.get.mockResolvedValue(value);
      findUnique.mockResolvedValue(branding);

      await expect(service.getBranding()).resolves.toEqual(branding);
      expect(redis.set).toHaveBeenCalledWith(
        cacheKey,
        JSON.stringify(branding),
        60,
      );
    },
  );

  it('reads PostgreSQL without using Redis when caching is disabled', async () => {
    redis.enabled = false;
    findUnique.mockReset().mockResolvedValue(branding);

    await expect(service.getBranding()).resolves.toEqual(branding);
    expect(redis.get).not.toHaveBeenCalled();
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('reads PostgreSQL after a Redis read failure and skips the cache write', async () => {
    redis.get.mockRejectedValue(new Error('Redis is unavailable'));
    findUnique.mockResolvedValue(branding);

    await expect(service.getBranding()).resolves.toEqual(branding);
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('returns database branding after a Redis write failure', async () => {
    findUnique.mockResolvedValue(branding);
    redis.set.mockRejectedValue(new Error('Redis is unavailable'));

    await expect(service.getBranding()).resolves.toEqual(branding);
  });

  it('reports unconfigured branding without caching a missing row', async () => {
    findUnique.mockReset().mockResolvedValue(null);
    await expect(service.getBranding()).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('returns a sanitized error when the database fails', async () => {
    findUnique
      .mockReset()
      .mockRejectedValue(new Error('private database details'));
    await expect(service.getBranding()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await expect(service.getBranding()).rejects.toThrow(
      'Salon branding is unavailable',
    );
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('creates and audits the initial branding without replacing other fields', async () => {
    const { businessName, primaryColor, secondaryColor } = branding;
    const fields = { businessName, primaryColor, secondaryColor };
    findUnique.mockReset().mockResolvedValue(null);
    upsert.mockImplementation(({ create }: { create: { updatedAt: Date } }) =>
      Promise.resolve({ ...fields, updatedAt: create.updatedAt }),
    );

    const saved = await service.updateBranding(
      { ...fields, revision: null },
      'owner-id',
    );
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: {
          id: 'default',
          ...fields,
          updatedAt: new Date(saved.revision!),
        },
        update: { ...fields, updatedAt: new Date(saved.revision!) },
      }),
    );
    expect(audit).toHaveBeenCalledWith({
      data: {
        actorUserId: 'owner-id',
        action: 'salon.settings.updated',
        targetType: 'SalonSettings',
        targetId: 'default',
        changes: { before: null, after: fields },
      },
    });
  });

  it('preserves omitted receipt fields and audits only a real change', async () => {
    const { businessName, primaryColor, secondaryColor } = branding;
    const fields = { businessName, primaryColor, secondaryColor };
    const before = {
      ...fields,
      address: 'Test Street',
      phone: '011 234 5678',
      brNumber: 'QA-01',
    };
    const after = { ...before, phone: null };
    const input = { ...fields, revision: updatedAt.toISOString() };
    findUnique.mockReset().mockResolvedValue({ ...before, updatedAt });
    await expect(
      service.updateBranding(input, 'owner-id'),
    ).resolves.toMatchObject(before);
    expect(upsert).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();

    upsert.mockResolvedValue({
      ...after,
      updatedAt: new Date(updatedAt.getTime() + 1),
    });
    await service.updateBranding({ ...input, phone: null }, 'owner-id');
    expect(audit).toHaveBeenCalledWith({
      data: {
        actorUserId: 'owner-id',
        action: 'salon.settings.updated',
        targetType: 'SalonSettings',
        targetId: 'default',
        changes: { before, after },
      },
    });
  });

  it('does not change or audit newer settings when an older editor submits', async () => {
    const { businessName, primaryColor, secondaryColor } = branding;
    findUnique.mockReset().mockResolvedValue({
      businessName,
      primaryColor,
      secondaryColor,
      updatedAt,
    });
    await expect(
      service.updateBranding(
        {
          businessName: 'Stale name',
          primaryColor,
          secondaryColor,
          revision: new Date(updatedAt.getTime() - 1).toISOString(),
        },
        'owner-id',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(upsert).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });
});
