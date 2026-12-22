import { corsPreflight, jsonResponse } from "@/lib/http";
import { issueClientId, oauthConfigured, parseRegistrationBody } from "@/lib/oauth";
import { clientIp, consumeRegisterSlot } from "@/lib/oauth-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!oauthConfigured()) {
    return jsonResponse(
      {
        error: "temporarily_unavailable",
        error_description: "OAuth secrets are not configured",
      },
      503,
      {},
      request,
    );
  }

  const slot = await consumeRegisterSlot(clientIp(request));
  if (slot.locked) {
    return jsonResponse(
      {
        error: "temporarily_unavailable",
        error_description: "Too many client registration attempts",
      },
      429,
      { "Retry-After": String(slot.retryAfterSec) },
      request,
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse(
      { error: "invalid_client_metadata", error_description: "JSON body required" },
      400,
      {},
      request,
    );
  }

  const parsed = parseRegistrationBody(body);
  if (!parsed.ok) {
    return jsonResponse(
      { error: "invalid_client_metadata", error_description: parsed.error },
      400,
      {},
      request,
    );
  }

  const issued = issueClientId(parsed);
  return jsonResponse(
    {
      client_id: issued.client_id,
      client_id_issued_at: issued.client.iat,
      client_secret: issued.client_secret,
      client_secret_expires_at: issued.client_secret ? 0 : undefined,
      redirect_uris: issued.client.redirect_uris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: issued.client.token_endpoint_auth_method,
      client_name: issued.client.client_name,
    },
    201,
    {},
    request,
  );
}

export async function OPTIONS(request: Request) {
  return corsPreflight(request);
}
