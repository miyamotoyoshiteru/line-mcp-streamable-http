import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export function base64UrlEncode(input: Buffer | string): string {
  const buffer = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buffer
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function base64UrlDecode(input: string): Buffer {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const padLength = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + "=".repeat(padLength), "base64");
}

export function sha256(input: string): Buffer {
  return createHash("sha256").update(input, "utf8").digest();
}

export function hmacSha256(secret: string, input: string): Buffer {
  return createHmac("sha256", secret).update(input, "utf8").digest();
}

export function secretsEqual(left: string, right: string): boolean {
  const leftHash = sha256(left);
  const rightHash = sha256(right);
  return timingSafeEqual(leftHash, rightHash);
}

export function randomToken(bytes = 32): string {
  return base64UrlEncode(randomBytes(bytes));
}

export function pkceS256(verifier: string): string {
  return base64UrlEncode(sha256(verifier));
}

export function signPayload(secret: string, payload: unknown): string {
  const body = base64UrlEncode(JSON.stringify(payload));
  const signature = base64UrlEncode(hmacSha256(secret, body));
  return `${body}.${signature}`;
}

export function verifySignedPayload<T>(secret: string, token: string): T | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, signature] = parts;
  if (!body || !signature) return null;
  const expected = hmacSha256(secret, body);
  let actual: Buffer;
  try {
    actual = base64UrlDecode(signature);
  } catch {
    return null;
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return null;
  }
  try {
    return JSON.parse(base64UrlDecode(body).toString("utf8")) as T;
  } catch {
    return null;
  }
}
