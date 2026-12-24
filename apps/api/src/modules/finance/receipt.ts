import sharp from 'sharp';
import { invalid } from './finance.dto';
export const maxReceipt = 800 * 1024;
export async function receiptImage(file?: {
  buffer: Buffer;
  mimetype: string;
}) {
  if (!file || !file.buffer.length || file.buffer.length > maxReceipt)
    invalid('Choose a JPEG or PNG up to 800 KB');
  const bytes = file.buffer;
  const format = bytes
    .subarray(0, 8)
    .equals(Buffer.from('89504e470d0a1a0a', 'hex'))
    ? 'png'
    : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
      ? 'jpeg'
      : null;
  if (!format || file.mimetype !== 'image/' + format) invalid();
  try {
    const image = sharp(bytes, {
      failOn: 'warning',
      limitInputPixels: 4096 * 4096,
    });
    const info = await image.metadata();
    if (
      info.format !== format ||
      info.width > 4096 ||
      info.height > 4096 ||
      (info.pages ?? 1) > 1
    )
      invalid();
    return await image
      .autoOrient()
      .resize(2400, 2400, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#fff' })
      .jpeg({ quality: 88 })
      .toBuffer();
  } catch {
    invalid('Invalid image');
  }
}
