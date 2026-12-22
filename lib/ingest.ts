import { createHmac } from "node:crypto";
import { oauthAccessSecret } from "@/lib/config";
import { secretsEqual } from "@/lib/crypto";
import {
  enrichMessage,
  placeholderForMessage,
  saveLineMessage,
  type StoredLineMessage,
} from "@/lib/line-messages";
import { loadLineCredentials } from "@/lib/line-config";

const MAX_EVENTS = 50;
const INGEST_HMAC_MESSAGE = "line-official-mcp-ingest-v1";

export function ingestHmacToken(channelAccessToken: string): string {
  return createHmac("sha256", channelAccessToken).update(INGEST_HMAC_MESSAGE).digest("hex");
}

export async function authorizeIngest(authorizationHeader: string | null): Promise<boolean> {
  const match = authorizationHeader?.match(/^Bearer\s+(.+)$/i);
  const presented = match?.[1]?.trim() ?? "";
  if (!presented) return false;

  const ownerSecret = oauthAccessSecret();
  if (ownerSecret && secretsEqual(presented, ownerSecret)) return true;

  const { channelAccessToken } = await loadLineCredentials();
  if (!channelAccessToken) return false;
  return secretsEqual(presented, ingestHmacToken(channelAccessToken));
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function asSourceType(value: unknown): "user" | "group" | "room" | null {
  return value === "user" || value === "group" || value === "room" ? value : null;
}

function normalizeNormalized(body: Record<string, unknown>): StoredLineMessage | null {
  const sourceType = asSourceType(body.sourceType);
  if (!sourceType) return null;
  const messageType = asString(body.messageType) || "text";
  const text =
    asString(body.text) ||
    (messageType === "text" ? "" : placeholderForMessage(messageType, asString(body.fileName)));
  const timestampMs =
    typeof body.timestampMs === "number"
      ? body.timestampMs
      : typeof body.timestampMs === "string" && /^\d+$/.test(body.timestampMs)
        ? Number(body.timestampMs)
        : Date.now();
  return {
    lineMessageId: asString(body.lineMessageId) ?? null,
    sourceType,
    groupId: asString(body.groupId) ?? null,
    groupName: asString(body.groupName) ?? null,
    userId: asString(body.userId) ?? null,
    senderName: asString(body.senderName) ?? null,
    messageType,
    text,
    timestampMs,
  };
}

function normalizeWebhookEvent(event: Record<string, unknown>): StoredLineMessage | null {
  if (event.type !== "message") return null;
  const source = (event.source ?? {}) as Record<string, unknown>;
  const message = (event.message ?? {}) as Record<string, unknown>;
  const sourceType = asSourceType(source.type);
  if (!sourceType) return null;
  const messageType = asString(message.type) || "text";
  const fileName = asString(message.fileName);
  const text =
    asString(message.text) ||
    (messageType === "text" ? "" : placeholderForMessage(messageType, fileName));
  const groupId =
    sourceType === "group"
      ? asString(source.groupId) ?? null
      : sourceType === "room"
        ? asString(source.roomId) ?? null
        : null;
  return {
    lineMessageId: asString(message.id) ?? null,
    sourceType,
    groupId,
    groupName: null,
    userId: asString(source.userId) ?? null,
    senderName: null,
    messageType,
    text,
    timestampMs: typeof event.timestamp === "number" ? event.timestamp : Date.now(),
  };
}

export function parseIngestPayload(body: unknown): StoredLineMessage[] {
  if (!body || typeof body !== "object") return [];
  const data = body as Record<string, unknown>;
  if (Array.isArray(data.events)) {
    return data.events
      .slice(0, MAX_EVENTS)
      .map((event) =>
        event && typeof event === "object"
          ? normalizeWebhookEvent(event as Record<string, unknown>)
          : null,
      )
      .filter((event): event is StoredLineMessage => event !== null);
  }
  const single = normalizeNormalized(data);
  return single ? [single] : [];
}

export async function ingestMessages(body: unknown): Promise<number> {
  const messages = parseIngestPayload(body);
  let saved = 0;
  for (const message of messages) {
    const enriched = await enrichMessage(message);
    if (await saveLineMessage(enriched)) saved += 1;
  }
  return saved;
}
