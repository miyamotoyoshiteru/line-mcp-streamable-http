import { htmlResponse, readFormOrJson } from "@/lib/http";
import {
  authorizeLockout,
  issueAuthorizationCode,
  noteAuthorizeFailure,
  noteAuthorizeSuccess,
  oauthConfigured,
  validateAuthorizeRequest,
  verifyOwnerSecret,
} from "@/lib/oauth";
import { clientIp } from "@/lib/oauth-store";
import { renderAuthorizeError, renderAuthorizePage } from "@/lib/pages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function paramsFromUrl(request: Request): URLSearchParams {
  return new URL(request.url).searchParams;
}

async function authorizePage(
  request: Request,
  params: URLSearchParams,
  error?: string,
  status = 200,
  retryAfterSec = 0,
): Promise<Response> {
  const validated = validateAuthorizeRequest(params);
  if (!validated.ok) {
    return htmlResponse(renderAuthorizeError(validated.error), 400);
  }
  const hiddenFields: Record<string, string> = {
    response_type: "code",
    client_id: validated.client_id,
    redirect_uri: validated.redirect_uri,
    state: validated.state,
    code_challenge: validated.code_challenge,
    code_challenge_method: "S256",
    scope: validated.scope,
  };
  if (validated.resource) hiddenFields.resource = validated.resource;
  const lockout = await authorizeLockout(clientIp(request));
  const locked = lockout.locked || retryAfterSec > 0;
  const response = htmlResponse(
    renderAuthorizePage({
      error:
        error ||
        (locked
          ? `Too many incorrect owner secret attempts. Try again in ${lockout.retryAfterSec || retryAfterSec} seconds.`
          : undefined),
      clientName: validated.client.client_name || "Unnamed client",
      redirectOrigin: validated.redirect_origin,
      redirectUri: validated.redirect_uri,
      hiddenFields,
      locked,
    }),
    locked ? 429 : status,
  );
  if (locked) {
    response.headers.set("Retry-After", String(lockout.retryAfterSec || retryAfterSec));
  }
  return response;
}

export async function GET(request: Request) {
  if (!oauthConfigured()) {
    return htmlResponse(
      renderAuthorizeError("OAuth secrets are not configured on this server."),
      503,
    );
  }
  return authorizePage(request, paramsFromUrl(request));
}

export async function POST(request: Request) {
  if (!oauthConfigured()) {
    return htmlResponse(
      renderAuthorizeError("OAuth secrets are not configured on this server."),
      503,
    );
  }

  const ip = clientIp(request);
  const existingLock = await authorizeLockout(ip);
  const form = await readFormOrJson(request);
  const params = new URLSearchParams(form);
  const validated = validateAuthorizeRequest(params);
  if (!validated.ok) {
    return htmlResponse(renderAuthorizeError(validated.error), 400);
  }
  if (existingLock.locked) {
    return authorizePage(
      request,
      params,
      `Too many incorrect owner secret attempts. Try again in ${existingLock.retryAfterSec} seconds.`,
      429,
      existingLock.retryAfterSec,
    );
  }

  const candidate = form.access_secret ?? "";
  if (!verifyOwnerSecret(candidate)) {
    const failure = await noteAuthorizeFailure(ip);
    if (failure.locked) {
      return authorizePage(
        request,
        params,
        `Too many incorrect owner secret attempts. Try again in ${failure.retryAfterSec} seconds.`,
        429,
        failure.retryAfterSec,
      );
    }
    return authorizePage(request, params, "The owner secret is incorrect.", 401);
  }

  await noteAuthorizeSuccess(ip);
  const code = issueAuthorizationCode({
    client_id: validated.client_id,
    redirect_uri: validated.redirect_uri,
    code_challenge: validated.code_challenge,
    resource: validated.resource,
    scope: validated.scope,
  });

  const redirect = new URL(validated.redirect_uri);
  redirect.searchParams.set("code", code);
  if (validated.state) redirect.searchParams.set("state", validated.state);
  return Response.redirect(redirect.toString(), 302);
}
