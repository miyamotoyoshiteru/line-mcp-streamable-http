import { createHash, randomBytes } from "node:crypto";

const baseUrl = (process.env.BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const ownerSecret = process.env.OAUTH_ACCESS_SECRET || "";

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

async function expectStatus(path, status, init) {
  const response = await fetch(`${baseUrl}${path}`, init);
  if (response.status !== status) {
    const text = await response.text();
    throw new Error(`${path} expected ${status}, got ${response.status}: ${text}`);
  }
  return response;
}

function parseSseOrJson(text) {
  const trimmed = text.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    return JSON.parse(trimmed);
  }
  const dataLines = trimmed
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .filter(Boolean);
  if (dataLines.length === 0) {
    throw new Error(`Unrecognized MCP response: ${text}`);
  }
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
  if (!response.ok) {
    throw new Error(`MCP ${body.method} failed: ${response.status} ${text}`);
  }
  return parseSseOrJson(text);
}

async function main() {
  if (!ownerSecret) {
    throw new Error("OAUTH_ACCESS_SECRET must be set for verification");
  }

  const home = await expectStatus("/", 200);
  const homeHtml = await home.text();
  if (!homeHtml.includes("CHANNEL_ACCESS_TOKEN")) {
    throw new Error("status page missing CHANNEL_ACCESS_TOKEN");
  }
  if (homeHtml.includes(ownerSecret)) {
    throw new Error("status page leaked OAUTH_ACCESS_SECRET");
  }

  const corsDenied = await fetch(`${baseUrl}/.well-known/oauth-authorization-server`, {
    headers: { origin: "https://evil.example" },
  });
  if (corsDenied.headers.get("access-control-allow-origin")) {
    throw new Error("CORS allowed a non-Claude origin");
  }
  const corsAllowed = await fetch(`${baseUrl}/.well-known/oauth-authorization-server`, {
    headers: { origin: "https://claude.ai" },
  });
  if (corsAllowed.headers.get("access-control-allow-origin") !== "https://claude.ai") {
    throw new Error("CORS did not allow https://claude.ai");
  }

  const health = await expectStatus("/health", 200);
  const healthText = await health.text();
  if (!healthText.includes("OK")) {
    throw new Error("health body was not OK");
  }

  const unauth = await expectStatus("/mcp", 401, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
  });
  const www = unauth.headers.get("www-authenticate") || "";
  if (!www.includes("Bearer") || !www.includes("resource_metadata=")) {
    throw new Error(`missing WWW-Authenticate: ${www}`);
  }

  const queryToken = await fetch(`${baseUrl}/mcp?access_token=should-not-work`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
  });
  if (queryToken.status !== 401) {
    throw new Error("query-string token was accepted");
  }

  const prm = await (await expectStatus("/.well-known/oauth-protected-resource", 200)).json();
  if (!prm.resource || !Array.isArray(prm.authorization_servers) || prm.authorization_servers.length === 0) {
    throw new Error("protected resource metadata incomplete");
  }

  const as = await (await expectStatus("/.well-known/oauth-authorization-server", 200)).json();
  for (const key of [
    "issuer",
    "authorization_endpoint",
    "token_endpoint",
    "registration_endpoint",
  ]) {
    if (!as[key]) throw new Error(`authorization server metadata missing ${key}`);
  }
  if (!as.response_types_supported?.includes("code")) throw new Error("response_types_supported");
  if (!as.grant_types_supported?.includes("authorization_code")) throw new Error("grant authorization_code");
  if (!as.grant_types_supported?.includes("refresh_token")) throw new Error("grant refresh_token");
  if (!as.code_challenge_methods_supported?.includes("S256")) throw new Error("S256 missing");
  for (const method of ["none", "client_secret_post", "client_secret_basic"]) {
    if (!as.token_endpoint_auth_methods_supported?.includes(method)) {
      throw new Error(`missing auth method ${method}`);
    }
  }

  const redirectUri = "https://claude.ai/api/mcp/auth_callback";
  const registered = await (
    await expectStatus("/oauth/register", 201, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_name: "Claude",
        redirect_uris: [redirectUri],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      }),
    })
  ).json();
  if (!registered.client_id) throw new Error("DCR did not return client_id");

  const { verifier, challenge } = pkce();
  const authorizeUrl = new URL(`${baseUrl}/oauth/authorize`);
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("client_id", registered.client_id);
  authorizeUrl.searchParams.set("redirect_uri", redirectUri);
  authorizeUrl.searchParams.set("state", "verify-state");
  authorizeUrl.searchParams.set("code_challenge", challenge);
  authorizeUrl.searchParams.set("code_challenge_method", "S256");

  const authorizeGet = await expectStatus(`${authorizeUrl.pathname}${authorizeUrl.search}`, 200);
  const authorizeHtml = await authorizeGet.text();
  if (!authorizeHtml.includes("Owner secret")) {
    throw new Error("authorize page missing owner secret field");
  }
  if (!authorizeHtml.includes("https://claude.ai")) {
    throw new Error("authorize page missing verified redirect origin");
  }

  const badRedirect = await fetch(`${baseUrl}/oauth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "Evil",
      redirect_uris: ["http://evil.example/callback"],
      token_endpoint_auth_method: "none",
    }),
  });
  if (badRedirect.status !== 400) {
    throw new Error(`non-https redirect expected 400, got ${badRedirect.status}`);
  }
  const evilHttps = await fetch(`${baseUrl}/oauth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "Evil",
      redirect_uris: ["https://evil.example/callback"],
      token_endpoint_auth_method: "none",
    }),
  });
  if (evilHttps.status !== 400) {
    throw new Error(`third-party https redirect expected 400, got ${evilHttps.status}`);
  }
  const aliasRegister = await fetch(`${baseUrl}/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "Claude",
      redirect_uris: [redirectUri],
      token_endpoint_auth_method: "none",
    }),
  });
  if (aliasRegister.status !== 201) {
    throw new Error(`/register alias expected 201, got ${aliasRegister.status}`);
  }

  const wrong = await fetch(`${baseUrl}/oauth/authorize`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      response_type: "code",
      client_id: registered.client_id,
      redirect_uri: redirectUri,
      state: "verify-state",
      code_challenge: challenge,
      code_challenge_method: "S256",
      access_secret: "definitely-wrong-secret",
    }),
    redirect: "manual",
  });
  if (wrong.status !== 401) {
    throw new Error(`wrong secret expected 401, got ${wrong.status}`);
  }
  const wrongHtml = await wrong.text();
  if (!wrongHtml.toLowerCase().includes("incorrect")) {
    throw new Error("wrong secret was not rejected clearly");
  }

  const approved = await fetch(`${baseUrl}/oauth/authorize`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      response_type: "code",
      client_id: registered.client_id,
      redirect_uri: redirectUri,
      state: "verify-state",
      code_challenge: challenge,
      code_challenge_method: "S256",
      access_secret: ownerSecret,
    }),
    redirect: "manual",
  });
  if (approved.status !== 302) {
    throw new Error(`approve expected 302, got ${approved.status} ${await approved.text()}`);
  }
  const location = approved.headers.get("location");
  if (!location) throw new Error("missing redirect location");
  const redirected = new URL(location);
  const code = redirected.searchParams.get("code");
  if (!code) throw new Error("authorization code missing");
  if (redirected.searchParams.get("state") !== "verify-state") {
    throw new Error("state mismatch");
  }

  const tokenResponse = await expectStatus("/oauth/token", 200, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      client_id: registered.client_id,
      code_verifier: verifier,
    }),
  });
  const tokens = await tokenResponse.json();
  if (!tokens.access_token || !tokens.refresh_token) {
    throw new Error("token response missing tokens");
  }

  const initialized = await mcpCall(tokens.access_token, {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "verify", version: "1.0.0" },
    },
  });
  if (!initialized.result?.serverInfo?.name) {
    throw new Error(`initialize failed: ${JSON.stringify(initialized)}`);
  }

  const listed = await mcpCall(tokens.access_token, {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/list",
    params: {},
  });
  const names = (listed.result?.tools || []).map((tool) => tool.name).sort();
  const expected = [
    "broadcast_flex_message",
    "broadcast_text_message",
    "cancel_rich_menu_default",
    "create_rich_menu",
    "delete_rich_menu",
    "get_follower_ids",
    "get_message_quota",
    "get_profile",
    "get_recent_messages",
    "get_rich_menu_list",
    "push_flex_message",
    "push_text_message",
    "set_rich_menu_default",
  ];
  if (JSON.stringify(names) !== JSON.stringify(expected)) {
    throw new Error(`unexpected tools: ${names.join(", ")}`);
  }

  const missingToken = await mcpCall(tokens.access_token, {
    jsonrpc: "2.0",
    id: 20,
    method: "tools/call",
    params: { name: "get_message_quota", arguments: {} },
  });
  const missingText = JSON.stringify(missingToken);
  if (!missingText.includes("LINE Channel Access Token is not configured yet")) {
    throw new Error(`missing LINE token error not returned: ${missingText}`);
  }

  const dummyToken = "local-verify-line-token-not-real";
  const saved = await fetch(`${baseUrl}/setup`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      access_secret: ownerSecret,
      channel_access_token: dummyToken,
      destination_user_id: "Uverifydestination",
    }),
    redirect: "manual",
  });
  if (saved.status !== 303 && saved.status !== 302) {
    throw new Error(`setup save expected redirect, got ${saved.status} ${await saved.text()}`);
  }
  const afterSetup = await (await expectStatus("/", 200)).text();
  if (afterSetup.includes(dummyToken) || afterSetup.includes("Uverifydestination")) {
    throw new Error("setup page leaked a saved LINE credential");
  }
  if (!afterSetup.includes("configured")) {
    throw new Error("status page did not show configured LINE credentials");
  }

  const refreshed = await (
    await expectStatus("/oauth/token", 200, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: tokens.refresh_token,
        client_id: registered.client_id,
      }),
    })
  ).json();
  if (!refreshed.access_token || !refreshed.refresh_token) {
    throw new Error("refresh rotation did not return new tokens");
  }
  if (refreshed.refresh_token === tokens.refresh_token) {
    throw new Error("refresh token was not rotated");
  }

  const reused = await fetch(`${baseUrl}/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
      client_id: registered.client_id,
    }),
  });
  if (reused.status !== 400) {
    throw new Error(`reused refresh token expected 400, got ${reused.status}`);
  }

  const revokedFamilyMcp = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      authorization: `Bearer ${refreshed.access_token}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/list", params: {} }),
  });
  if (revokedFamilyMcp.status !== 401) {
    throw new Error(`family revocation expected /mcp 401, got ${revokedFamilyMcp.status}`);
  }

  const second = await issueTokens();
  await expectStatus("/oauth/revoke", 200, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token: second.access_token }),
  });
  const revokedAccess = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      authorization: `Bearer ${second.access_token}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 4, method: "tools/list", params: {} }),
  });
  if (revokedAccess.status !== 401) {
    throw new Error(`revoked access token expected /mcp 401, got ${revokedAccess.status}`);
  }

  const third = await issueTokens();
  await expectStatus("/oauth/revoke-all", 200, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      accept: "application/json",
    },
    body: new URLSearchParams({ access_secret: ownerSecret }),
  });
  const afterRevokeAll = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      authorization: `Bearer ${third.access_token}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 5, method: "tools/list", params: {} }),
  });
  if (afterRevokeAll.status !== 401) {
    throw new Error(`revoke-all expected /mcp 401, got ${afterRevokeAll.status}`);
  }

  const lockClient = await registerClient();
  const lockPkce = pkce();
  let spoofLocked = false;
  for (let i = 0; i < 25; i += 1) {
    const attempt = await fetch(`${baseUrl}/oauth/authorize`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "x-forwarded-for": `203.0.113.${i}`,
      },
      body: new URLSearchParams({
        response_type: "code",
        client_id: lockClient.client_id,
        redirect_uri: redirectUri,
        state: "spoof-state",
        code_challenge: lockPkce.challenge,
        code_challenge_method: "S256",
        access_secret: "definitely-wrong-secret",
      }),
      redirect: "manual",
    });
    if (attempt.status === 429) {
      spoofLocked = true;
      break;
    }
  }
  if (!spoofLocked) {
    throw new Error("spoofed forwarded-for headers bypassed brute-force protection");
  }

  let saw429 = false;
  for (let i = 0; i < 6; i += 1) {
    const attempt = await fetch(`${baseUrl}/oauth/authorize`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        response_type: "code",
        client_id: lockClient.client_id,
        redirect_uri: redirectUri,
        state: "lock-state",
        code_challenge: lockPkce.challenge,
        code_challenge_method: "S256",
        access_secret: "definitely-wrong-secret",
      }),
      redirect: "manual",
    });
    if (attempt.status === 429) {
      saw429 = true;
      const retryAfter = attempt.headers.get("retry-after");
      if (!retryAfter) throw new Error("429 missing Retry-After");
      const html = await attempt.text();
      if (!html.toLowerCase().includes("too many")) {
        throw new Error("429 lockout message missing");
      }
      break;
    }
  }
  if (!saw429) throw new Error("expected 429 after repeated wrong owner secrets");

  console.log("verification passed");
  console.log(`tools: ${names.join(", ")}`);
}

async function registerClient() {
  const redirectUri = "https://claude.ai/api/mcp/auth_callback";
  return (
    await expectStatus("/oauth/register", 201, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_name: "Claude",
        redirect_uris: [redirectUri],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      }),
    })
  ).json();
}

async function issueTokens() {
  const redirectUri = "https://claude.ai/api/mcp/auth_callback";
  const registered = await registerClient();
  const { verifier, challenge } = pkce();
  const approved = await fetch(`${baseUrl}/oauth/authorize`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      response_type: "code",
      client_id: registered.client_id,
      redirect_uri: redirectUri,
      state: "verify-state",
      code_challenge: challenge,
      code_challenge_method: "S256",
      access_secret: ownerSecret,
    }),
    redirect: "manual",
  });
  if (approved.status !== 302) {
    throw new Error(`approve expected 302, got ${approved.status} ${await approved.text()}`);
  }
  const code = new URL(approved.headers.get("location")).searchParams.get("code");
  const tokenResponse = await expectStatus("/oauth/token", 200, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      client_id: registered.client_id,
      code_verifier: verifier,
    }),
  });
  return tokenResponse.json();
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
