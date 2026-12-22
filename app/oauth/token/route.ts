import { corsPreflight, jsonResponse, readFormOrJson } from "@/lib/http";
import { exchangeToken } from "@/lib/oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const form = await readFormOrJson(request);
  const result = await exchangeToken(form, request.headers.get("authorization"));
  if (!result.ok) {
    return jsonResponse(
      { error: result.error, error_description: result.error_description },
      result.status,
    );
  }
  return jsonResponse(result.body);
}

export async function OPTIONS() {
  return corsPreflight();
}
