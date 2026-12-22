import { htmlResponse, readFormOrJson } from "@/lib/http";
import { saveLineCredentials } from "@/lib/line-config";
import {
  authorizeLockout,
  noteAuthorizeFailure,
  noteAuthorizeSuccess,
  oauthConfigured,
  verifyOwnerSecret,
} from "@/lib/oauth";
import { clientIp } from "@/lib/oauth-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function setupResult(message: string, status: number, retryAfterSec = 0): Response {
  const response = htmlResponse(
    `<!doctype html><html lang="en"><head><meta charset="utf-8" /><title>LINE setup</title></head><body><p>${message}</p><p><a href="/">Back to status</a></p></body></html>`,
    status,
  );
  if (retryAfterSec > 0) response.headers.set("Retry-After", String(retryAfterSec));
  return response;
}

export async function POST(request: Request) {
  if (!oauthConfigured()) {
    return setupResult("OAuth secrets are not configured.", 503);
  }
  const ip = clientIp(request);
  const lockout = await authorizeLockout(ip);
  if (lockout.locked) {
    return setupResult(
      `Too many incorrect owner secret attempts. Try again in ${lockout.retryAfterSec} seconds.`,
      429,
      lockout.retryAfterSec,
    );
  }

  const form = await readFormOrJson(request);
  if (!verifyOwnerSecret(form.access_secret ?? "")) {
    const failure = await noteAuthorizeFailure(ip);
    if (failure.locked) {
      return setupResult(
        `Too many incorrect owner secret attempts. Try again in ${failure.retryAfterSec} seconds.`,
        429,
        failure.retryAfterSec,
      );
    }
    return setupResult("The owner secret is incorrect.", 401);
  }

  await noteAuthorizeSuccess(ip);
  await saveLineCredentials({
    channelAccessToken: form.channel_access_token,
    destinationUserId: form.destination_user_id,
    clearChannelAccessToken: form.clear_channel_access_token === "1",
    clearDestinationUserId: form.clear_destination_user_id === "1",
  });
  return Response.redirect(new URL("/", request.url), 303);
}
