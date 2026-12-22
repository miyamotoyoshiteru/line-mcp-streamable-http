import { corsPreflight, jsonResponse, readFormOrJson } from "@/lib/http";
import { oauthConfigured, revokePresentedToken } from "@/lib/oauth";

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
  const form = await readFormOrJson(request);
  await revokePresentedToken(form.token ?? "");
  return new Response(null, {
    status: 200,
    headers: { "cache-control": "no-store" },
  });
}

export async function OPTIONS(request: Request) {
  return corsPreflight(request);
}
