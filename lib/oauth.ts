import { oauthAccessSecret, oauthSigningSecret } from "@/lib/config";
import {
  pkceS256,
  randomToken,
  secretsEqual,
  signPayload,
  verifySignedPayload,
} from "@/lib/crypto";
import { mcpResourceUrl, publicOrigin } from "@/lib/origin";
import {
  bumpRevocationEpochMs,
  clearAuthorizeFailures,
  consumeAuthCode,
  createTokenFamily,
  getLockout,
  getRefreshToken,
  getRevocationEpochMs,
  isFamilyRevoked,
  isJtiRevoked,
  markRefreshUsed,
  recordAuthorizeFailure,
  revokeFamily,
  revokeJti,
  storeRefreshToken,
} from "@/lib/oauth-store";

const ACCESS_TOKEN_TTL_SEC = 60 * 60;
const REFRESH_TOKEN_TTL_SEC = 60 * 60 * 24 * 30;
const AUTH_CODE_TTL_SEC = 60 * 5;

type ClientRecord = {
  typ: "client";
  redirect_uris: string[];
  token_endpoint_auth_method: "none" | "client_secret_post" | "client_secret_basic";
  client_name?: string;
  iat: number;
};

type AuthCodeRecord = {
  typ: "code";
  jti: string;
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  resource?: string;
  scope?: string;
  exp: number;
};

type TokenRecord = {
  typ: "access" | "refresh";
  jti: string;
  family_id: string;
  client_id: string;
  scope?: string;
  resource?: string;
  exp: number;
  iat: number;
  iat_ms: number;
};

function signingSecretOrThrow(): string {
  const secret = oauthSigningSecret();
  if (!secret) {
    throw new Error("OAUTH_SIGNING_SECRET is not configured");
  }
  return secret;
}

export function oauthConfigured(): boolean {
  return oauthAccessSecret() !== "" && oauthSigningSecret() !== "";
}

export function protectedResourceMetadata(request: Request, resourcePath?: string) {
  const origin = publicOrigin(request);
  const resource = resourcePath
    ? `${origin}${resourcePath.startsWith("/") ? resourcePath : `/${resourcePath}`}`
    : mcpResourceUrl(origin);
  return {
    resource,
    authorization_servers: [origin],
    bearer_methods_supported: ["header"],
    scopes_supported: ["mcp", "offline_access"],
    resource_documentation: origin,
  };
}

export function authorizationServerMetadata(request: Request) {
  const origin = publicOrigin(request);
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    revocation_endpoint: `${origin}/oauth/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: [
      "none",
      "client_secret_post",
      "client_secret_basic",
    ],
    scopes_supported: ["mcp", "offline_access"],
  };
}

export function wwwAuthenticateHeader(request: Request): string {
  const origin = publicOrigin(request);
  return `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`;
}

export function sanitizeClientName(name?: string): string {
  const cleaned = (name ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return cleaned || "Unnamed client";
}

export function redirectOrigin(uri: string): string {
  try {
    return new URL(uri).origin;
  } catch {
    return "unknown";
  }
}

function isLoopbackHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]" || hostname === "::1";
}

export function isAllowedRedirectUri(uri: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    return false;
  }
  if (parsed.username || parsed.password) return false;
  if (!parsed.hostname) return false;
  if (
    parsed.protocol === "https:" &&
    (parsed.hostname === "claude.ai" || parsed.hostname === "claude.com")
  ) {
    return true;
  }
  // Claude Code uses RFC 8252 loopback redirects on http://localhost or 127.0.0.1.
  if (
    parsed.protocol === "http:" &&
    (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
  ) {
    return true;
  }
  return false;
}

function redirectUrisMatch(registered: string, requested: string): boolean {
  if (registered === requested) return true;
  try {
    const left = new URL(registered);
    const right = new URL(requested);
    if (
      left.protocol === "http:" &&
      right.protocol === "http:" &&
      isLoopbackHost(left.hostname) &&
      isLoopbackHost(right.hostname)
    ) {
      return left.pathname === right.pathname && left.search === right.search;
    }
  } catch {
    return false;
  }
  return false;
}

export function issueClientId(input: {
  redirect_uris: string[];
  token_endpoint_auth_method?: string;
  client_name?: string;
}): { client: ClientRecord; client_id: string; client_secret?: string } {
  const method =
    input.token_endpoint_auth_method === "client_secret_post" ||
    input.token_endpoint_auth_method === "client_secret_basic"
      ? input.token_endpoint_auth_method
      : "none";
  const client: ClientRecord = {
    typ: "client",
    redirect_uris: input.redirect_uris,
    token_endpoint_auth_method: method,
    client_name: sanitizeClientName(input.client_name),
    iat: Math.floor(Date.now() / 1000),
  };
  const client_id = `mcpcli.${signPayload(signingSecretOrThrow(), client)}`;
  const client_secret =
    method === "none"
      ? undefined
      : signPayload(signingSecretOrThrow(), { typ: "client_secret", client_id });
  return { client, client_id, client_secret };
}

export function readClient(clientId: string): ClientRecord | null {
  if (!clientId.startsWith("mcpcli.")) return null;
  const record = verifySignedPayload<ClientRecord>(
    signingSecretOrThrow(),
    clientId.slice("mcpcli.".length),
  );
  if (!record || record.typ !== "client" || !Array.isArray(record.redirect_uris)) {
    return null;
  }
  if (!record.redirect_uris.every((uri) => isAllowedRedirectUri(uri))) {
    return null;
  }
  return {
    ...record,
    client_name: sanitizeClientName(record.client_name),
  };
}

export function clientSecretFor(clientId: string): string {
  return signPayload(signingSecretOrThrow(), { typ: "client_secret", client_id: clientId });
}

export function parseRegistrationBody(body: unknown):
  | { ok: true; redirect_uris: string[]; token_endpoint_auth_method?: string; client_name?: string }
  | { ok: false; error: string } {
  if (!body || typeof body !== "object") {
    return { ok: false, error: "invalid_client_metadata" };
  }
  const data = body as Record<string, unknown>;
  const redirectUris = data.redirect_uris;
  if (!Array.isArray(redirectUris) || redirectUris.length === 0) {
    return { ok: false, error: "redirect_uris is required" };
  }
  const uris: string[] = [];
  for (const uri of redirectUris) {
    if (typeof uri !== "string" || !isAllowedRedirectUri(uri)) {
      return { ok: false, error: "invalid redirect_uri" };
    }
    uris.push(uri);
  }
  return {
    ok: true,
    redirect_uris: uris,
    token_endpoint_auth_method:
      typeof data.token_endpoint_auth_method === "string"
        ? data.token_endpoint_auth_method
        : "none",
    client_name: typeof data.client_name === "string" ? data.client_name : undefined,
  };
}

export function validateAuthorizeRequest(params: URLSearchParams):
  | {
      ok: true;
      client_id: string;
      redirect_uri: string;
      redirect_origin: string;
      state: string;
      code_challenge: string;
      scope: string;
      resource: string;
      client: ClientRecord;
    }
  | { ok: false; error: string; redirectable: boolean; redirect_uri?: string; state?: string } {
  const responseType = params.get("response_type") ?? "";
  const clientId = params.get("client_id") ?? "";
  const redirectUri = params.get("redirect_uri") ?? "";
  const state = params.get("state") ?? "";
  const codeChallenge = params.get("code_challenge") ?? "";
  const method = params.get("code_challenge_method") ?? "";
  const scope = params.get("scope") ?? "mcp";
  const resource = params.get("resource") ?? "";

  if (!oauthConfigured()) {
    return { ok: false, error: "OAuth secrets are not configured", redirectable: false };
  }
  if (responseType !== "code") {
    return { ok: false, error: "response_type must be code", redirectable: false };
  }
  const client = readClient(clientId);
  if (!client) {
    return { ok: false, error: "unknown client_id", redirectable: false };
  }
  if (
    !redirectUri ||
    !isAllowedRedirectUri(redirectUri) ||
    !client.redirect_uris.some((uri) => redirectUrisMatch(uri, redirectUri))
  ) {
    return { ok: false, error: "redirect_uri is not registered for this client", redirectable: false };
  }
  if (!codeChallenge || method !== "S256") {
    return {
      ok: false,
      error: "PKCE S256 code_challenge is required",
      redirectable: true,
      redirect_uri: redirectUri,
      state,
    };
  }
  return {
    ok: true,
    client_id: clientId,
    redirect_uri: redirectUri,
    redirect_origin: redirectOrigin(redirectUri),
    state,
    code_challenge: codeChallenge,
    scope,
    resource,
    client,
  };
}

export function verifyOwnerSecret(candidate: string): boolean {
  const expected = oauthAccessSecret();
  if (!expected) return false;
  return secretsEqual(candidate, expected);
}

export function issueAuthorizationCode(input: {
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  resource?: string;
  scope?: string;
}): string {
  const now = Math.floor(Date.now() / 1000);
  const record: AuthCodeRecord = {
    typ: "code",
    jti: randomToken(16),
    client_id: input.client_id,
    redirect_uri: input.redirect_uri,
    code_challenge: input.code_challenge,
    resource: input.resource,
    scope: input.scope,
    exp: now + AUTH_CODE_TTL_SEC,
  };
  return signPayload(signingSecretOrThrow(), record);
}

async function issueTokenPair(input: {
  client_id: string;
  family_id: string;
  scope?: string;
  resource?: string;
}): Promise<{ access_token: string; refresh_token: string }> {
  const nowMs = Date.now();
  const now = Math.floor(nowMs / 1000);
  const access: TokenRecord = {
    typ: "access",
    jti: randomToken(16),
    family_id: input.family_id,
    client_id: input.client_id,
    scope: input.scope,
    resource: input.resource,
    iat: now,
    iat_ms: nowMs,
    exp: now + ACCESS_TOKEN_TTL_SEC,
  };
  const refresh: TokenRecord = {
    typ: "refresh",
    jti: randomToken(16),
    family_id: input.family_id,
    client_id: input.client_id,
    scope: input.scope,
    resource: input.resource,
    iat: now,
    iat_ms: nowMs,
    exp: now + REFRESH_TOKEN_TTL_SEC,
  };
  await storeRefreshToken({
    jti: refresh.jti,
    familyId: refresh.family_id,
    clientId: refresh.client_id,
    expiresAt: refresh.exp,
  });
  return {
    access_token: signPayload(signingSecretOrThrow(), access),
    refresh_token: signPayload(signingSecretOrThrow(), refresh),
  };
}

async function tokenIsActive(record: TokenRecord): Promise<boolean> {
  const now = Math.floor(Date.now() / 1000);
  if (record.exp <= now) return false;
  const epoch = await getRevocationEpochMs();
  const issuedAt = record.iat_ms || record.iat * 1000;
  if (issuedAt < epoch) return false;
  if (await isJtiRevoked(record.jti)) return false;
  if (record.family_id && (await isFamilyRevoked(record.family_id))) return false;
  return true;
}

export async function readAccessToken(token: string): Promise<TokenRecord | null> {
  if (!oauthSigningSecret()) return null;
  const record = verifySignedPayload<TokenRecord>(oauthSigningSecret(), token);
  if (!record || record.typ !== "access") return null;
  if (!(await tokenIsActive(record))) return null;
  return record;
}

function authenticateClient(
  client: ClientRecord,
  clientId: string,
  form: Record<string, string>,
  authorizationHeader: string | null,
): boolean {
  if (client.token_endpoint_auth_method === "none") return true;
  const expected = clientSecretFor(clientId);
  if (client.token_endpoint_auth_method === "client_secret_post") {
    return Boolean(form.client_secret) && secretsEqual(form.client_secret, expected);
  }
  if (!authorizationHeader?.startsWith("Basic ")) return false;
  try {
    const decoded = Buffer.from(authorizationHeader.slice(6), "base64").toString("utf8");
    const idx = decoded.indexOf(":");
    if (idx < 0) return false;
    const basicId = decodeURIComponent(decoded.slice(0, idx));
    const basicSecret = decodeURIComponent(decoded.slice(idx + 1));
    return basicId === clientId && secretsEqual(basicSecret, expected);
  } catch {
    return false;
  }
}

export async function exchangeToken(
  form: Record<string, string>,
  authorizationHeader: string | null,
): Promise<
  | {
      ok: true;
      body: {
        access_token: string;
        token_type: "Bearer";
        expires_in: number;
        refresh_token: string;
        scope: string;
      };
    }
  | { ok: false; status: number; error: string; error_description: string }
> {
  if (!oauthConfigured()) {
    return {
      ok: false,
      status: 503,
      error: "temporarily_unavailable",
      error_description: "OAuth secrets are not configured",
    };
  }

  const grantType = form.grant_type ?? "";
  const clientId = form.client_id ?? "";
  const client = readClient(clientId);
  if (!client) {
    return {
      ok: false,
      status: 401,
      error: "invalid_client",
      error_description: "unknown client_id",
    };
  }
  if (!authenticateClient(client, clientId, form, authorizationHeader)) {
    return {
      ok: false,
      status: 401,
      error: "invalid_client",
      error_description: "client authentication failed",
    };
  }

  if (grantType === "authorization_code") {
    const code = form.code ?? "";
    const redirectUri = form.redirect_uri ?? "";
    const verifier = form.code_verifier ?? "";
    const record = verifySignedPayload<AuthCodeRecord>(signingSecretOrThrow(), code);
    const now = Math.floor(Date.now() / 1000);
    if (!record || record.typ !== "code" || record.exp <= now) {
      return {
        ok: false,
        status: 400,
        error: "invalid_grant",
        error_description: "authorization code is invalid or expired",
      };
    }
    if (!(await consumeAuthCode(record.jti, record.exp))) {
      return {
        ok: false,
        status: 400,
        error: "invalid_grant",
        error_description: "authorization code has already been used",
      };
    }
    if (record.client_id !== clientId || record.redirect_uri !== redirectUri) {
      return {
        ok: false,
        status: 400,
        error: "invalid_grant",
        error_description: "authorization code does not match client_id or redirect_uri",
      };
    }
    if (!verifier || pkceS256(verifier) !== record.code_challenge) {
      return {
        ok: false,
        status: 400,
        error: "invalid_grant",
        error_description: "PKCE verification failed",
      };
    }
    const familyId = randomToken(16);
    await createTokenFamily(familyId, clientId);
    const scope = record.scope || "mcp";
    const tokens = await issueTokenPair({
      client_id: clientId,
      family_id: familyId,
      scope,
      resource: record.resource,
    });
    return {
      ok: true,
      body: {
        access_token: tokens.access_token,
        token_type: "Bearer",
        expires_in: ACCESS_TOKEN_TTL_SEC,
        refresh_token: tokens.refresh_token,
        scope,
      },
    };
  }

  if (grantType === "refresh_token") {
    const refresh = form.refresh_token ?? "";
    const record = verifySignedPayload<TokenRecord>(signingSecretOrThrow(), refresh);
    const now = Math.floor(Date.now() / 1000);
    if (!record || record.typ !== "refresh" || record.exp <= now || record.client_id !== clientId) {
      return {
        ok: false,
        status: 400,
        error: "invalid_grant",
        error_description: "refresh token is invalid or expired",
      };
    }
    const stored = await getRefreshToken(record.jti);
    const familyRevoked = record.family_id ? await isFamilyRevoked(record.family_id) : true;
    const epoch = await getRevocationEpochMs();
    const issuedAt = record.iat_ms || record.iat * 1000;
    if (
      !stored ||
      stored.client_id !== clientId ||
      stored.status !== "active" ||
      familyRevoked ||
      issuedAt < epoch ||
      (await isJtiRevoked(record.jti))
    ) {
      if (record.family_id) await revokeFamily(record.family_id);
      return {
        ok: false,
        status: 400,
        error: "invalid_grant",
        error_description: "refresh token is invalid, expired, or already used",
      };
    }
    await markRefreshUsed(record.jti);
    await revokeJti(record.jti, record.family_id, record.exp);
    const scope = record.scope || "mcp";
    const tokens = await issueTokenPair({
      client_id: clientId,
      family_id: record.family_id,
      scope,
      resource: record.resource,
    });
    return {
      ok: true,
      body: {
        access_token: tokens.access_token,
        token_type: "Bearer",
        expires_in: ACCESS_TOKEN_TTL_SEC,
        refresh_token: tokens.refresh_token,
        scope,
      },
    };
  }

  return {
    ok: false,
    status: 400,
    error: "unsupported_grant_type",
    error_description: "grant_type must be authorization_code or refresh_token",
  };
}

export async function revokePresentedToken(token: string): Promise<void> {
  if (!oauthSigningSecret() || !token) return;
  const record = verifySignedPayload<TokenRecord>(oauthSigningSecret(), token);
  if (!record || (record.typ !== "access" && record.typ !== "refresh")) return;
  await revokeJti(record.jti, record.family_id, record.exp);
  if (record.typ === "refresh" && record.family_id) {
    await revokeFamily(record.family_id);
  }
}

export async function revokeAllTokens(): Promise<void> {
  await bumpRevocationEpochMs();
}

export async function authorizeLockout(ip: string) {
  return getLockout(ip);
}

export async function noteAuthorizeFailure(ip: string) {
  return recordAuthorizeFailure(ip);
}

export async function noteAuthorizeSuccess(ip: string) {
  await clearAuthorizeFailures(ip);
}

export function bearerTokenFromRequest(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (!header) return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}
