import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const version = 'scrypt-v1';
const hashPattern = /^scrypt-v1\$([a-f0-9]{32})\$([a-f0-9]{128})$/;
const dummySalt = Buffer.alloc(16);
const keyLength = 64;
export const maxPasswordBytes = 1024;
export const minPasswordCharacters = 15;

export function normalizeEmail(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const email = input.trim().toLowerCase();
  return email.length <= 254 &&
    /^[\x21-\x7e]+$/.test(email) &&
    /^[^@]+@[^@]+\.[^@]+$/.test(email)
    ? email
    : null;
}

export function isPasswordInput(input: unknown): input is string {
  return (
    typeof input === 'string' &&
    input.length > 0 &&
    Buffer.byteLength(input) <= maxPasswordBytes
  );
}

export function isNewPassword(input: unknown): input is string {
  return isPasswordInput(input) && [...input].length >= minPasswordCharacters;
}

function deriveKey(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password,
      salt,
      keyLength,
      { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (error, key) => {
        if (error) reject(error);
        else resolve(key);
      },
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt);
  return `${version}$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function verifyPassword(
  password: string,
  passwordHash: string | undefined,
): Promise<boolean> {
  const hash = passwordHash?.match(hashPattern);
  const key = await deriveKey(
    password,
    hash ? Buffer.from(hash[1], 'hex') : dummySalt,
  );
  return !!hash && timingSafeEqual(key, Buffer.from(hash[2], 'hex'));
}
