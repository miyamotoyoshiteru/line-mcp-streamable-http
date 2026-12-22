import { corsPreflight, jsonResponse } from "@/lib/http";
import { protectedResourceMetadata } from "@/lib/oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return jsonResponse(protectedResourceMetadata(request));
}

export async function OPTIONS() {
  return corsPreflight();
}
