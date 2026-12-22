import { corsPreflight, jsonResponse } from "@/lib/http";
import { protectedResourceMetadata } from "@/lib/oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  const resourcePath = `/${path.join("/")}`;
  return jsonResponse(protectedResourceMetadata(request, resourcePath));
}

export async function OPTIONS() {
  return corsPreflight();
}
