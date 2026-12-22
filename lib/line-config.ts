import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { sql } from "@/lib/db";
import { oauthSigningSecret } from "@/lib/config";

const KEY_INFO = "line-mcp-config-aes-256-gcm";

function dataKey(): Buffer {
  const secret = oauthSigningSecret();
  if (!secret) {
    throw new Error("OAUTH_SIGNING_SECRET is not configured");
  }
  return Buffer.from(hkdfSync("sha256", secret, "line-official-mcp", KEY_INFO, 32));
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", dataKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64");
}

export function decryptSecret(payload: string): string {
  const buffer = Buffer.from(payload, "base64");
  const iv = buffer.subarray(0, 12);
  const tag = buffer.subarray(12, 28);
  const encrypted = buffer.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", dataKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
}

type LineConfigRow = {
  channel_access_token_enc: string | null;
  destination_user_id_enc: string | null;
};

async function readRow(): Promise<LineConfigRow | null> {
  const rows = await sql<LineConfigRow>(
    "select channel_access_token_enc, destination_user_id_enc from line_config where id = 1",
  );
  return rows[0] ?? null;
}

export async function loadLineCredentials(): Promise<{
  channelAccessToken: string;
  destinationUserId: string;
}> {
  if (!oauthSigningSecret()) {
    return { channelAccessToken: "", destinationUserId: "" };
  }
  const row = await readRow();
  return {
    channelAccessToken: row?.channel_access_token_enc
      ? decryptSecret(row.channel_access_token_enc)
      : "",
    destinationUserId: row?.destination_user_id_enc
      ? decryptSecret(row.destination_user_id_enc)
      : "",
  };
}

export async function lineConfigStatus(): Promise<{
  CHANNEL_ACCESS_TOKEN: boolean;
  DESTINATION_USER_ID: boolean;
}> {
  const row = await readRow().catch(() => null);
  return {
    CHANNEL_ACCESS_TOKEN: Boolean(row?.channel_access_token_enc),
    DESTINATION_USER_ID: Boolean(row?.destination_user_id_enc),
  };
}

export async function saveLineCredentials(input: {
  channelAccessToken?: string;
  destinationUserId?: string;
  clearChannelAccessToken?: boolean;
  clearDestinationUserId?: boolean;
}): Promise<void> {
  const current = await readRow();
  let tokenEnc = current?.channel_access_token_enc ?? null;
  let destEnc = current?.destination_user_id_enc ?? null;

  if (input.clearChannelAccessToken) tokenEnc = null;
  else if (input.channelAccessToken?.trim()) tokenEnc = encryptSecret(input.channelAccessToken.trim());

  if (input.clearDestinationUserId) destEnc = null;
  else if (input.destinationUserId?.trim()) destEnc = encryptSecret(input.destinationUserId.trim());

  await sql(
    `insert into line_config (id, channel_access_token_enc, destination_user_id_enc, updated_at_ms)
     values (1, $1, $2, $3)
     on conflict (id) do update set
       channel_access_token_enc = excluded.channel_access_token_enc,
       destination_user_id_enc = excluded.destination_user_id_enc,
       updated_at_ms = excluded.updated_at_ms`,
    [tokenEnc, destEnc, Date.now()],
  );
}
