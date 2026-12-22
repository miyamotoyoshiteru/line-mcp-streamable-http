import { jsonResponse } from "@/lib/http";
import { authorizeIngest, ingestMessages } from "@/lib/ingest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!(await authorizeIngest(request.headers.get("authorization")))) {
    return jsonResponse(
      { error: "unauthorized", error_description: "Bearer ingest token required" },
      401,
      {},
      request,
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse(
      { error: "invalid_request", error_description: "JSON body required" },
      400,
      {},
      request,
    );
  }

  const saved = await ingestMessages(body);
  return jsonResponse({ ok: true, saved }, 200, {}, request);
}
