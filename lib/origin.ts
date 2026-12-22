function firstHeader(request: Request, name: string): string {
  const value = request.headers.get(name);
  if (!value) return "";
  return value.split(",")[0]?.trim() ?? "";
}

export function publicOrigin(request: Request): string {
  const configured = process.env.PUBLIC_BASE_URL?.trim().replace(/\/$/, "");
  if (configured) return configured;

  const url = new URL(request.url);
  const proto =
    firstHeader(request, "x-forwarded-proto") ||
    url.protocol.replace(":", "") ||
    "https";
  const host =
    firstHeader(request, "x-forwarded-host") ||
    firstHeader(request, "host") ||
    url.host;
  return `${proto}://${host}`;
}

export function mcpResourceUrl(origin: string): string {
  return `${origin.replace(/\/$/, "")}/mcp`;
}
