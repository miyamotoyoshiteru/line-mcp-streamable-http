import { htmlResponse, jsonResponse, readFormOrJson } from "@/lib/http";
import {
  authorizeLockout,
  noteAuthorizeFailure,
  noteAuthorizeSuccess,
  oauthConfigured,
  revokeAllTokens,
  verifyOwnerSecret,
} from "@/lib/oauth";
import { clientIp } from "@/lib/oauth-store";
import { renderRevokeAllPage } from "@/lib/pages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!oauthConfigured()) {
    return htmlResponse(renderRevokeAllPage({ error: "OAuth secrets are not configured." }), 503);
  }
  return htmlResponse(renderRevokeAllPage({}));
}

export async function POST(request: Request) {
  if (!oauthConfigured()) {
    return htmlResponse(renderRevokeAllPage({ error: "OAuth secrets are not configured." }), 503);
  }
  const ip = clientIp(request);
  const lockout = await authorizeLockout(ip);
  if (lockout.locked) {
    const response = htmlResponse(
      renderRevokeAllPage({
        error: `Too many incorrect owner secret attempts. Try again in ${lockout.retryAfterSec} seconds.`,
      }),
      429,
    );
    response.headers.set("Retry-After", String(lockout.retryAfterSec));
    return response;
  }

  const form = await readFormOrJson(request);
  if (!verifyOwnerSecret(form.access_secret ?? "")) {
    const failure = await noteAuthorizeFailure(ip);
    if (failure.locked) {
      const response = htmlResponse(
        renderRevokeAllPage({
          error: `Too many incorrect owner secret attempts. Try again in ${failure.retryAfterSec} seconds.`,
        }),
        429,
      );
      response.headers.set("Retry-After", String(failure.retryAfterSec));
      return response;
    }
    const wantsJson = (request.headers.get("accept") ?? "").includes("application/json");
    if (wantsJson) {
      return jsonResponse(
        { error: "invalid_grant", error_description: "owner secret is incorrect" },
        401,
        {},
        request,
      );
    }
    return htmlResponse(renderRevokeAllPage({ error: "The owner secret is incorrect." }), 401);
  }

  await noteAuthorizeSuccess(ip);
  await revokeAllTokens();
  const wantsJson = (request.headers.get("accept") ?? "").includes("application/json");
  if (wantsJson) {
    return jsonResponse({ revoked: true }, 200, {}, request);
  }
  return htmlResponse(renderRevokeAllPage({ success: "All access and refresh tokens have been revoked." }));
}
