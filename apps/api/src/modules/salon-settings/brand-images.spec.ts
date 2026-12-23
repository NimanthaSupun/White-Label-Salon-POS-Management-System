import { BadRequestException } from '@nestjs/common';
import sharp from 'sharp';
import { brandImages, maxImageBytes } from './brand-images';

const sample = (width = 600) =>
  sharp({ create: { width, height: 32, channels: 3, background: '#934722' } });

describe('Brand uploads', () => {
  it.each(['png', 'jpeg', 'webp'] as const)(
    'converts %s to a versioned logo and square favicon',
    async (format) => {
      const file = {
        buffer: await sample().withMetadata().toFormat(format).toBuffer(),
        mimetype: 'image/' + format,
      };
      const images = await brandImages(
        { logo: [file], favicon: [file] },
        undefined,
        undefined,
      );
      expect(images.logoUrl).toMatch(/^\/brand\/logo-[0-9a-f]{64}\.png$/);
      expect(images.faviconUrl).toMatch(/^\/brand\/favicon-[0-9a-f]{64}\.png$/);
      const logo = await sharp(images.logoPng!).metadata();
      expect(logo).toMatchObject({ width: 448, format: 'png' });
      expect(logo.exif).toBeUndefined();
      expect(await sharp(images.faviconPng!).metadata()).toMatchObject({
        width: 64,
        height: 64,
        format: 'png',
      });
    },
  );
  it('rejects corrupt, disguised, mislabeled, overlong and oversized files', async () => {
    const png = await sample().png().toBuffer();
    for (const [buffer, mimetype] of [
      [Buffer.from('<svg/>'), 'image/png'],
      [png.subarray(0, 15), 'image/png'],
      [png, 'image/jpeg'],
      [await sample(4097).png().toBuffer(), 'image/png'],
      [Buffer.concat([png, Buffer.alloc(maxImageBytes)]), 'image/png'],
    ] as const)
      await expect(
        brandImages({ logo: [{ buffer, mimetype }] }, undefined, undefined),
      ).rejects.toThrow(BadRequestException);
  });
  it('removes only the requested image and rejects ambiguous changes', async () => {
    expect(await brandImages({}, undefined, 'yes')).toStrictEqual({
      faviconUrl: null,
      faviconPng: null,
    });
    expect(await brandImages({}, undefined, undefined)).toStrictEqual({});
    await expect(
      brandImages(
        {
          logo: [
            { buffer: await sample().png().toBuffer(), mimetype: 'image/png' },
          ],
        },
        'yes',
        undefined,
      ),
    ).rejects.toThrow(BadRequestException);
  });
});
