const CANONICAL_PUBLIC_ORIGIN = "https://line-official-mcp.apps.grok.bot";

function firstHeader(request: Request, name: string): string {
  const value = request.headers.get(name);
  if (!value) return "";
  return value.split(",")[0]?.trim() ?? "";
}

function hostnameOf(host: string): string {
  return host.split(":")[0]?.trim().toLowerCase() ?? "";
}

function isLocalHost(host: string): boolean {
  const hostname = hostnameOf(host);
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname === "[::1]"
  );
}

function isVercelDeploymentHost(host: string): boolean {
  return hostnameOf(host).endsWith(".vercel.app");
}

export function publicOriginFromHeaders(
  headers: Headers,
  fallbackUrl?: string,
): string {
  const configured = process.env.PUBLIC_BASE_URL?.trim().replace(/\/$/, "");
  if (configured) return configured;

  const url = fallbackUrl ? new URL(fallbackUrl) : null;
  const proto =
    headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    url?.protocol.replace(":", "") ||
    "https";
  const host =
    headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    headers.get("host")?.trim() ||
    url?.host ||
    "localhost:3000";

  if (isVercelDeploymentHost(host) && !isLocalHost(host)) {
    return CANONICAL_PUBLIC_ORIGIN;
  }
  return `${proto}://${host}`;
}

export function publicOrigin(request: Request): string {
  return publicOriginFromHeaders(request.headers, request.url);
}

export function mcpResourceUrl(origin: string): string {
  return `${origin.replace(/\/$/, "")}/mcp`;
}
