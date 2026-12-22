import { htmlResponse, readFormOrJson } from "@/lib/http";
import {
  issueAuthorizationCode,
  oauthConfigured,
  validateAuthorizeRequest,
  verifyOwnerSecret,
} from "@/lib/oauth";
import { renderAuthorizeError, renderAuthorizePage } from "@/lib/pages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function paramsFromUrl(request: Request): URLSearchParams {
  return new URL(request.url).searchParams;
}

function redirectHost(redirectUri: string): string {
  try {
    return new URL(redirectUri).host;
  } catch {
    return "unknown";
  }
}

function authorizePage(
  params: URLSearchParams,
  error?: string,
  status = 200,
): Response {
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
  return htmlResponse(
    renderAuthorizePage({
      error,
      clientName: validated.client.client_name || "Claude",
      redirectHost: redirectHost(validated.redirect_uri),
      hiddenFields,
    }),
    status,
  );
}

export async function GET(request: Request) {
  if (!oauthConfigured()) {
    return htmlResponse(
      renderAuthorizeError("OAuth secrets are not configured on this server."),
      503,
    );
  }
  return authorizePage(paramsFromUrl(request));
}

export async function POST(request: Request) {
  if (!oauthConfigured()) {
    return htmlResponse(
      renderAuthorizeError("OAuth secrets are not configured on this server."),
      503,
    );
  }

  const form = await readFormOrJson(request);
  const params = new URLSearchParams(form);
  const validated = validateAuthorizeRequest(params);
  if (!validated.ok) {
    return htmlResponse(renderAuthorizeError(validated.error), 400);
  }

  const candidate = form.access_secret ?? "";
  if (!verifyOwnerSecret(candidate)) {
    return authorizePage(params, "The owner secret is incorrect.", 401);
  }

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
