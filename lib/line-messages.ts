import { sql } from "@/lib/db";
import { loadLineCredentials } from "@/lib/line-config";

const ENRICH_TIMEOUT_MS = 2000;
const MAX_TEXT_LENGTH = 10_000;
const nameCache = new Map<string, { value: string; expiresAt: number }>();
const CACHE_TTL_MS = 10 * 60 * 1000;

export type StoredLineMessage = {
  lineMessageId: string | null;
  sourceType: "user" | "group" | "room";
  groupId: string | null;
  groupName: string | null;
  userId: string | null;
  senderName: string | null;
  messageType: string;
  text: string;
  timestampMs: number;
};

type LineMessageRow = {
  line_message_id: string | null;
  source_type: string;
  group_id: string | null;
  group_name: string | null;
  user_id: string | null;
  sender_name: string | null;
  message_type: string;
  text: string;
  timestamp_ms: number | string;
};

function cacheGet(key: string): string | null {
  const hit = nameCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    nameCache.delete(key);
    return null;
  }
  return hit.value;
}

function cacheSet(key: string, value: string) {
  nameCache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

async function lineGet(path: string, token: string): Promise<Record<string, unknown> | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ENRICH_TIMEOUT_MS);
  try {
    const response = await fetch(`https://api.line.me${path}`, {
      headers: { authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    return (await response.json()) as Record<string, unknown>;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function placeholderForMessage(messageType: string, fileName?: string): string {
  if (messageType === "file" && fileName) return `[file: ${fileName}]`;
  return `[${messageType || "message"}]`;
}

export async function enrichMessage(message: StoredLineMessage): Promise<StoredLineMessage> {
  const { channelAccessToken } = await loadLineCredentials();
  if (!channelAccessToken) return message;

  let senderName = message.senderName;
  let groupName = message.groupName;

  if (!senderName && message.userId) {
    const cacheKey = `user:${message.groupId ?? ""}:${message.userId}`;
    senderName = cacheGet(cacheKey);
    if (!senderName) {
      const path =
        message.sourceType === "group" && message.groupId
          ? `/v2/bot/group/${encodeURIComponent(message.groupId)}/member/${encodeURIComponent(message.userId)}`
          : `/v2/bot/profile/${encodeURIComponent(message.userId)}`;
      const profile = await lineGet(path, channelAccessToken);
      const displayName = typeof profile?.displayName === "string" ? profile.displayName : "";
      if (displayName) {
        senderName = displayName;
        cacheSet(cacheKey, displayName);
      }
    }
  }

  if (!groupName && message.groupId && message.sourceType === "group") {
    const cacheKey = `group:${message.groupId}`;
    groupName = cacheGet(cacheKey);
    if (!groupName) {
      const summary = await lineGet(
        `/v2/bot/group/${encodeURIComponent(message.groupId)}/summary`,
        channelAccessToken,
      );
      const name = typeof summary?.groupName === "string" ? summary.groupName : "";
      if (name) {
        groupName = name;
        cacheSet(cacheKey, name);
      }
    }
  }

  return { ...message, senderName: senderName || null, groupName: groupName || null };
}

export async function saveLineMessage(message: StoredLineMessage): Promise<boolean> {
  const text = message.text.slice(0, MAX_TEXT_LENGTH);
  if (message.lineMessageId) {
    const inserted = await sql<{ id: number }>(
      `insert into line_messages (
         line_message_id, source_type, group_id, group_name, user_id, sender_name,
         message_type, text, timestamp_ms
       ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       on conflict (line_message_id) do nothing
       returning id`,
      [
        message.lineMessageId,
        message.sourceType,
        message.groupId,
        message.groupName,
        message.userId,
        message.senderName,
        message.messageType,
        text,
        message.timestampMs,
      ],
    );
    return inserted.length > 0;
  }

  await sql(
    `insert into line_messages (
       line_message_id, source_type, group_id, group_name, user_id, sender_name,
       message_type, text, timestamp_ms
     ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      null,
      message.sourceType,
      message.groupId,
      message.groupName,
      message.userId,
      message.senderName,
      message.messageType,
      text,
      message.timestampMs,
    ],
  );
  return true;
}

function parseSince(since?: string): number | null {
  if (!since) return null;
  if (/^\d+$/.test(since)) return Number(since);
  const parsed = Date.parse(since);
  return Number.isNaN(parsed) ? null : parsed;
}

function formatJst(timestampMs: number): string {
  const formatted = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(new Date(timestampMs));
  return `${formatted} JST`;
}

export async function getRecentMessages(input: {
  limit?: number;
  groupId?: string;
  userId?: string;
  sourceType?: "user" | "group" | "room";
  since?: string;
}) {
  const limit = Math.min(100, Math.max(1, input.limit ?? 20));
  const clauses: string[] = [];
  const params: unknown[] = [];

  if (input.groupId) {
    params.push(input.groupId);
    clauses.push(`group_id = $${params.length}`);
  }
  if (input.userId) {
    params.push(input.userId);
    clauses.push(`user_id = $${params.length}`);
  }
  if (input.sourceType) {
    params.push(input.sourceType);
    clauses.push(`source_type = $${params.length}`);
  }
  const sinceMs = parseSince(input.since);
  if (sinceMs !== null) {
    params.push(sinceMs);
    clauses.push(`timestamp_ms >= $${params.length}`);
  }

  params.push(limit);
  const where = clauses.length > 0 ? `where ${clauses.join(" and ")}` : "";
  const rows = await sql<LineMessageRow>(
    `select line_message_id, source_type, group_id, group_name, user_id, sender_name,
            message_type, text, timestamp_ms
     from line_messages
     ${where}
     order by timestamp_ms desc, id desc
     limit $${params.length}`,
    params,
  );

  return rows.map((row) => {
    const timestampMs = Number(row.timestamp_ms);
    return {
      lineMessageId: row.line_message_id,
      sourceType: row.source_type,
      groupId: row.group_id,
      groupName: row.group_name,
      userId: row.user_id,
      senderName: row.sender_name,
      messageType: row.message_type,
      text: row.text,
      timestampMs,
      timestampIso: new Date(timestampMs).toISOString(),
      timestampJst: formatJst(timestampMs),
    };
  });
}
