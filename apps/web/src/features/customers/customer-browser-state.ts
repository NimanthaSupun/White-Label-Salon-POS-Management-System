import "server-only";
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from "node:crypto";
import { cookies } from "next/headers";
import { customersPath } from "./customers";

const nonceBytes = 12;
const tagBytes = 16;

function key(token: string, name: string) {
  return createHmac("sha256", Buffer.from(token, "base64url"))
    .update(name)
    .digest();
}

// Browser search and validation drafts are visible only to the current session.
export async function readCustomerState<T>(
  name: string,
  token: string,
): Promise<T | null> {
  const value = (await cookies()).get(name)?.value;
  if (!value || value.length > 3600) return null;
  const raw = Buffer.from(value, "base64url");
  if (raw.length <= nonceBytes + tagBytes) return null;
  try {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      key(token, name),
      raw.subarray(0, nonceBytes),
    );
    decipher.setAuthTag(raw.subarray(nonceBytes, nonceBytes + tagBytes));
    const plain = Buffer.concat([
      decipher.update(raw.subarray(nonceBytes + tagBytes)),
      decipher.final(),
    ]);
    return JSON.parse(plain.toString("utf8")) as T;
  } catch {
    return null;
  }
}

export async function writeCustomerState(
  name: string,
  token: string,
  origin: string,
  value: unknown,
) {
  let stored = "";
  if (value !== null) {
    const nonce = randomBytes(nonceBytes);
    const cipher = createCipheriv("aes-256-gcm", key(token, name), nonce);
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify(value), "utf8"),
      cipher.final(),
    ]);
    stored = Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString(
      "base64url",
    );
  }
  (await cookies()).set({
    name,
    value: stored,
    path: customersPath,
    httpOnly: true,
    secure: origin.startsWith("https://"),
    sameSite: "lax",
    maxAge: value === null ? 0 : 600,
  });
}
