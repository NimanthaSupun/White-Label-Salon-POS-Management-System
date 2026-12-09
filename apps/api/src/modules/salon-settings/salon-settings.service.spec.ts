import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../../database/prisma.service';
import { SalonSettingsService } from './salon-settings.service';

describe('SalonSettingsService', () => {
  const findUnique = jest.fn();
  let service: SalonSettingsService;

  beforeEach(async () => {
    findUnique.mockReset();
    const module = await Test.createTestingModule({
      providers: [
        SalonSettingsService,
        {
          provide: PrismaService,
          useValue: { client: { salonSettings: { findUnique } } },
        },
      ],
    }).compile();
    service = module.get(SalonSettingsService);
  });

  it('selects only the public fields from the singleton', async () => {
    const branding = {
      businessName: 'Royal Beauty Salon',
      logoUrl: null,
      faviconUrl: null,
      primaryColor: '#2563EB',
      secondaryColor: '#64748B',
    };
    findUnique.mockResolvedValue(branding);

    await expect(service.getBranding()).resolves.toEqual(branding);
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
  });

  it('reports unconfigured branding', async () => {
    findUnique.mockResolvedValue(null);
    await expect(service.getBranding()).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('returns a sanitized error when the database fails', async () => {
    findUnique.mockRejectedValue(new Error('private database details'));
    await expect(service.getBranding()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await expect(service.getBranding()).rejects.toThrow(
      'Salon branding is unavailable',
    );
  });
});
