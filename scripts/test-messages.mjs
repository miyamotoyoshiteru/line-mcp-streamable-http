import { createHash, createHmac, randomBytes } from "node:crypto";

const baseUrl = (process.env.BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const ownerSecret = process.env.OAUTH_ACCESS_SECRET || "";
const dummyChannelToken = "local-verify-line-token-not-real";

function b64url(buffer) {
  return Buffer.from(buffer)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function pkce() {
  const verifier = b64url(randomBytes(32));
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  return { verifier, challenge };
}

function ingestHmac(channelToken) {
  return createHmac("sha256", channelToken).update("line-official-mcp-ingest-v1").digest("hex");
}

async function expectStatus(path, status, init) {
  const response = await fetch(`${baseUrl}${path}`, init);
  if (response.status !== status) {
    throw new Error(`${path} expected ${status}, got ${response.status}: ${await response.text()}`);
  }
  return response;
}

function parseSseOrJson(text) {
  const trimmed = text.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) return JSON.parse(trimmed);
  const dataLines = trimmed
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .filter(Boolean);
  return JSON.parse(dataLines[dataLines.length - 1]);
}

async function mcpCall(token, body) {
  const response = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`MCP ${body.method} failed: ${response.status} ${text}`);
  return parseSseOrJson(text);
}

async function issueAccessToken() {
  const redirectUri = "https://claude.ai/api/mcp/auth_callback";
  const registered = await (
    await expectStatus("/oauth/register", 201, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_name: "Claude",
        redirect_uris: [redirectUri],
        token_endpoint_auth_method: "none",
      }),
    })
  ).json();
  const { verifier, challenge } = pkce();
  const approved = await fetch(`${baseUrl}/oauth/authorize`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      response_type: "code",
      client_id: registered.client_id,
      redirect_uri: redirectUri,
      state: "messages-state",
      code_challenge: challenge,
      code_challenge_method: "S256",
      access_secret: ownerSecret,
    }),
    redirect: "manual",
  });
  if (approved.status !== 302) {
    throw new Error(`authorize expected 302, got ${approved.status}`);
  }
  const code = new URL(approved.headers.get("location")).searchParams.get("code");
  const tokens = await (
    await expectStatus("/oauth/token", 200, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        client_id: registered.client_id,
        code_verifier: verifier,
      }),
    })
  ).json();
  return tokens.access_token;
}

async function main() {
  if (!ownerSecret) throw new Error("OAUTH_ACCESS_SECRET must be set");

  const setup = await fetch(`${baseUrl}/setup`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      access_secret: ownerSecret,
      channel_access_token: dummyChannelToken,
    }),
    redirect: "manual",
  });
  if (setup.status !== 303 && setup.status !== 302) {
    throw new Error(`setup expected redirect, got ${setup.status}`);
  }

  await expectStatus("/api/messages/ingest", 401, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ sourceType: "user", text: "nope" }),
  });
  await expectStatus("/api/messages/ingest", 401, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer invalid-token",
    },
    body: JSON.stringify({ sourceType: "user", text: "nope" }),
  });

  const hmac = ingestHmac(dummyChannelToken);
  const first = await (
    await expectStatus("/api/messages/ingest", 200, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${hmac}`,
      },
      body: JSON.stringify({
        events: [
          {
            type: "message",
            timestamp: 1_700_000_000_001,
            source: { type: "user", userId: "Uuser1" },
            message: { id: "msg-user-1", type: "text", text: "hello 1:1" },
          },
          {
            type: "message",
            timestamp: 1_700_000_000_002,
            source: { type: "group", groupId: "Cgroup1", userId: "Uuser2" },
            message: { id: "msg-group-1", type: "text", text: "hello group" },
          },
          {
            type: "follow",
            timestamp: 1_700_000_000_003,
            source: { type: "user", userId: "Uuser1" },
          },
        ],
      }),
    })
  ).json();
  if (!first.ok || first.saved !== 2) {
    throw new Error(`expected 2 saved webhook messages, got ${JSON.stringify(first)}`);
  }

  const deduped = await (
    await expectStatus("/api/messages/ingest", 200, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${hmac}`,
      },
      body: JSON.stringify({
        events: [
          {
            type: "message",
            timestamp: 1_700_000_000_002,
            source: { type: "group", groupId: "Cgroup1", userId: "Uuser2" },
            message: { id: "msg-group-1", type: "text", text: "hello group" },
          },
        ],
      }),
    })
  ).json();
  if (deduped.saved !== 0) {
    throw new Error(`expected dedupe to save 0, got ${JSON.stringify(deduped)}`);
  }

  const accessToken = await issueAccessToken();
  await mcpCall(accessToken, {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "messages-test", version: "1.0.0" },
    },
  });

  async function recent(args) {
    const result = await mcpCall(accessToken, {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "get_recent_messages", arguments: args },
    });
    const text = result.result?.content?.[0]?.text;
    if (!text) throw new Error(`get_recent_messages returned ${JSON.stringify(result)}`);
    return JSON.parse(text);
  }

  const all = await recent({ limit: 10 });
  if (all.length < 2) throw new Error(`expected at least 2 messages, got ${all.length}`);
  if (!all[0].timestampJst?.endsWith(" JST") || !all[0].timestampIso) {
    throw new Error("missing timestamp fields");
  }

  const grouped = await recent({ group_id: "Cgroup1" });
  if (!grouped.length || grouped.some((row) => row.groupId !== "Cgroup1")) {
    throw new Error("group_id filter failed");
  }

  const userFiltered = await recent({ user_id: "Uuser1" });
  if (!userFiltered.length || userFiltered.some((row) => row.userId !== "Uuser1")) {
    throw new Error("user_id filter failed");
  }

  const sourceFiltered = await recent({ source_type: "group" });
  if (!sourceFiltered.length || sourceFiltered.some((row) => row.sourceType !== "group")) {
    throw new Error("source_type filter failed");
  }

  const limited = await recent({ limit: 1 });
  if (limited.length !== 1) throw new Error(`limit filter failed: ${limited.length}`);

  console.log("message history tests passed");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
