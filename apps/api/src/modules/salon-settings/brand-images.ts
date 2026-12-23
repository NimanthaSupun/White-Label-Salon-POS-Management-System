import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import sharp from 'sharp';

export const maxImageBytes = 400 * 1024;
type Upload = { buffer: Buffer; mimetype: string };
export type BrandFiles = { logo?: Upload[]; favicon?: Upload[] };

function invalid(): never {
  throw new BadRequestException({
    code: 'brand_image',
    message:
      'Choose a single-frame PNG, JPEG or WebP up to 400 KB and 4096 pixels per side.',
  });
}

function imageType(bytes: Buffer) {
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')))
    return 'png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'jpeg';
  if (
    bytes.toString('latin1', 0, 4) === 'RIFF' &&
    bytes.toString('latin1', 8, 12) === 'WEBP'
  )
    return 'webp';
  return null;
}

async function processImage(kind: 'logo' | 'favicon', file?: Upload) {
  if (!file) return null;
  const format = imageType(file.buffer);
  if (
    !format ||
    file.mimetype !== 'image/' + format ||
    file.buffer.length > maxImageBytes
  )
    invalid();
  try {
    const image = sharp(file.buffer, {
      limitInputPixels: 4096 * 4096,
      failOn: 'warning',
    });
    const info = await image.metadata();
    if (
      info.format !== format ||
      info.width > 4096 ||
      info.height > 4096 ||
      (info.pages ?? 1) > 1
    )
      invalid();
    const size = kind === 'logo' ? 448 : 64;
    const bytes = await image
      .autoOrient()
      .resize(
        size,
        size,
        kind === 'logo'
          ? { fit: 'inside', withoutEnlargement: true }
          : { fit: 'contain', background: '#00000000' },
      )
      .png()
      .toBuffer();
    const hash = createHash('sha256').update(bytes).digest('hex');
    return { bytes, url: `/brand/${kind}-${hash}.png` };
  } catch {
    invalid();
  }
}

export async function brandImages(
  files: BrandFiles,
  removeLogo: unknown,
  removeFavicon: unknown,
) {
  for (const [flag, upload] of [
    [removeLogo, files.logo],
    [removeFavicon, files.favicon],
  ]) {
    if (flag !== undefined && (flag !== 'yes' || upload)) invalid();
  }
  const logo = await processImage('logo', files.logo?.[0]);
  const favicon = await processImage('favicon', files.favicon?.[0]);
  return {
    ...(logo || removeLogo
      ? { logoUrl: logo?.url ?? null, logoPng: logo?.bytes ?? null }
      : {}),
    ...(favicon || removeFavicon
      ? { faviconUrl: favicon?.url ?? null, faviconPng: favicon?.bytes ?? null }
      : {}),
  };
}
