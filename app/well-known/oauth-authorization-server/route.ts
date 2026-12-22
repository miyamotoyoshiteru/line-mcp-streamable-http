import { corsPreflight, jsonResponse } from "@/lib/http";
import { authorizationServerMetadata } from "@/lib/oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return jsonResponse(authorizationServerMetadata(request), 200, {}, request);
}

export async function OPTIONS(request: Request) {
  return corsPreflight(request);
}
