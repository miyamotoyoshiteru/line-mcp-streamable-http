import { sql } from "@/lib/db";

const MAX_FAILURES = 5;
const WINDOW_SEC = 15 * 60;
const LOCKOUT_SEC = 15 * 60;

export type LockoutState = {
  locked: boolean;
  retryAfterSec: number;
  failures: number;
};

function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

export async function getRevocationEpochMs(): Promise<number> {
  const rows = await sql<{ value: string }>(
    "select value from oauth_meta where key = $1",
    ["revocation_epoch_ms"],
  );
  return Number(rows[0]?.value ?? "0") || 0;
}

export async function bumpRevocationEpochMs(): Promise<number> {
  const epoch = Date.now();
  await sql(
    `insert into oauth_meta (key, value) values ($1, $2)
     on conflict (key) do update set value = excluded.value`,
    ["revocation_epoch_ms", String(epoch)],
  );
  await sql("update oauth_token_families set revoked = true");
  await sql("update oauth_refresh_tokens set status = $1 where status = $2", [
    "revoked",
    "active",
  ]);
  return epoch;
}

export async function createTokenFamily(familyId: string, clientId: string): Promise<void> {
  await sql(
    `insert into oauth_token_families (family_id, client_id, revoked, created_at_ms)
     values ($1, $2, false, $3)
     on conflict (family_id) do nothing`,
    [familyId, clientId, Date.now()],
  );
}

export async function isFamilyRevoked(familyId: string): Promise<boolean> {
  const rows = await sql<{ revoked: boolean }>(
    "select revoked from oauth_token_families where family_id = $1",
    [familyId],
  );
  return Boolean(rows[0]?.revoked);
}

export async function revokeFamily(familyId: string): Promise<void> {
  await sql("update oauth_token_families set revoked = true where family_id = $1", [familyId]);
  await sql("update oauth_refresh_tokens set status = $1 where family_id = $2", [
    "revoked",
    familyId,
  ]);
}

export async function storeRefreshToken(input: {
  jti: string;
  familyId: string;
  clientId: string;
  expiresAt: number;
}): Promise<void> {
  await sql(
    `insert into oauth_refresh_tokens (jti, family_id, client_id, status, expires_at)
     values ($1, $2, $3, $4, $5)
     on conflict (jti) do nothing`,
    [input.jti, input.familyId, input.clientId, "active", input.expiresAt],
  );
}

export async function getRefreshToken(jti: string): Promise<{
  jti: string;
  family_id: string;
  client_id: string;
  status: string;
  expires_at: number;
} | null> {
  const rows = await sql<{
    jti: string;
    family_id: string;
    client_id: string;
    status: string;
    expires_at: number | string;
  }>("select jti, family_id, client_id, status, expires_at from oauth_refresh_tokens where jti = $1", [
    jti,
  ]);
  const row = rows[0];
  if (!row) return null;
  return { ...row, expires_at: Number(row.expires_at) };
}

export async function markRefreshUsed(jti: string): Promise<void> {
  await sql("update oauth_refresh_tokens set status = $1 where jti = $2 and status = $3", [
    "used",
    jti,
    "active",
  ]);
}

export async function revokeJti(jti: string, familyId: string | undefined, expiresAt: number) {
  await sql(
    `insert into oauth_revoked_jti (jti, family_id, expires_at)
     values ($1, $2, $3)
     on conflict (jti) do nothing`,
    [jti, familyId ?? null, expiresAt],
  );
}

export async function isJtiRevoked(jti: string): Promise<boolean> {
  const rows = await sql<{ jti: string }>("select jti from oauth_revoked_jti where jti = $1", [jti]);
  return rows.length > 0;
}

export async function consumeAuthCode(jti: string, expiresAt: number): Promise<boolean> {
  const inserted = await sql<{ jti: string }>(
    `insert into oauth_used_codes (jti, expires_at) values ($1, $2)
     on conflict (jti) do nothing
     returning jti`,
    [jti, expiresAt],
  );
  return inserted.length > 0;
}

export async function getLockout(ip: string): Promise<LockoutState> {
  const now = nowSec();
  const rows = await sql<{
    failures: number;
    locked_until: number | string;
    window_started: number | string;
  }>("select failures, locked_until, window_started from oauth_authorize_attempts where ip = $1", [
    ip,
  ]);
  const row = rows[0];
  if (!row) return { locked: false, retryAfterSec: 0, failures: 0 };
  const lockedUntil = Number(row.locked_until);
  if (lockedUntil > now) {
    return { locked: true, retryAfterSec: lockedUntil - now, failures: Number(row.failures) };
  }
  const windowStarted = Number(row.window_started);
  if (now - windowStarted >= WINDOW_SEC) {
    return { locked: false, retryAfterSec: 0, failures: 0 };
  }
  return { locked: false, retryAfterSec: 0, failures: Number(row.failures) };
}

export async function recordAuthorizeFailure(ip: string): Promise<LockoutState> {
  const now = nowSec();
  const current = await getLockout(ip);
  if (current.locked) return current;

  const rows = await sql<{
    failures: number;
    window_started: number | string;
  }>("select failures, window_started from oauth_authorize_attempts where ip = $1", [ip]);
  const row = rows[0];
  const windowStarted = row ? Number(row.window_started) : now;
  const resetWindow = !row || now - windowStarted >= WINDOW_SEC;
  const failures = resetWindow ? 1 : Number(row.failures) + 1;
  const lockedUntil = failures >= MAX_FAILURES ? now + LOCKOUT_SEC : 0;

  await sql(
    `insert into oauth_authorize_attempts (ip, failures, locked_until, window_started)
     values ($1, $2, $3, $4)
     on conflict (ip) do update set
       failures = excluded.failures,
       locked_until = excluded.locked_until,
       window_started = excluded.window_started`,
    [ip, failures, lockedUntil, resetWindow ? now : windowStarted],
  );

  if (lockedUntil > now) {
    return { locked: true, retryAfterSec: lockedUntil - now, failures };
  }
  return { locked: false, retryAfterSec: 0, failures };
}

export async function clearAuthorizeFailures(ip: string): Promise<void> {
  await sql("delete from oauth_authorize_attempts where ip = $1", [ip]);
}

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "unknown";
}
