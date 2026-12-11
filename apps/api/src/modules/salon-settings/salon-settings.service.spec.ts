import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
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

describe('SalonSettingsService', () => {
  const findUnique = jest.fn();
  const redis = { enabled: true, get: jest.fn(), set: jest.fn() };
  let service: SalonSettingsService;

  beforeEach(async () => {
    findUnique.mockReset();
    redis.enabled = true;
    redis.get.mockReset().mockResolvedValue(null);
    redis.set.mockReset().mockResolvedValue(true);
    const module = await Test.createTestingModule({
      providers: [
        SalonSettingsService,
        {
          provide: PrismaService,
          useValue: { client: { salonSettings: { findUnique } } },
        },
        { provide: RedisService, useValue: redis },
      ],
    }).compile();
    service = module.get(SalonSettingsService);
  });

  it('selects and caches only the public fields on a cache miss', async () => {
    findUnique.mockResolvedValue(branding);

    await expect(service.getBranding()).resolves.toEqual(branding);
    expect(redis.get).toHaveBeenCalledWith('v1:branding');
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
      'v1:branding',
      JSON.stringify(branding),
      60,
    );
  });

  it('serves a valid cache hit, projecting only the public fields', async () => {
    redis.get.mockResolvedValue(
      JSON.stringify({ ...branding, brNumber: 'private-fixture' }),
    );

    await expect(service.getBranding()).resolves.toEqual(branding);
    expect(findUnique).not.toHaveBeenCalled();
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
        'v1:branding',
        JSON.stringify(branding),
        60,
      );
    },
  );

  it('reads PostgreSQL without using Redis when caching is disabled', async () => {
    redis.enabled = false;
    findUnique.mockResolvedValue(branding);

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
    findUnique.mockResolvedValue(null);
    await expect(service.getBranding()).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('returns a sanitized error when the database fails', async () => {
    findUnique.mockRejectedValue(new Error('private database details'));
    await expect(service.getBranding()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await expect(service.getBranding()).rejects.toThrow(
      'Salon branding is unavailable',
    );
    expect(redis.set).not.toHaveBeenCalled();
  });
});
