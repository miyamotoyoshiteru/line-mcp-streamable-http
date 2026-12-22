import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createLineMcpServer } from "@/lib/line-mcp";
import { readAccessToken, bearerTokenFromRequest, wwwAuthenticateHeader } from "@/lib/oauth";
import { jsonResponse, withCors } from "@/lib/http";

export async function handleMcpRequest(request: Request): Promise<Response> {
  const token = bearerTokenFromRequest(request);
  if (!token || !(await readAccessToken(token))) {
    return jsonResponse(
      { error: "unauthorized", error_description: "Bearer access token required" },
      401,
      { "WWW-Authenticate": wwwAuthenticateHeader(request) },
      request,
    );
  }

  const server = await createLineMcpServer();
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  try {
    await server.connect(transport);
    const response = await transport.handleRequest(request);
    return withCors(response, request);
  } catch (error) {
    const message = error instanceof Error ? error.message : "MCP request failed";
    return jsonResponse(
      {
        jsonrpc: "2.0",
        error: { code: -32603, message },
        id: null,
      },
      500,
      {},
      request,
    );
  } finally {
    await transport.close().catch(() => undefined);
    await server.close().catch(() => undefined);
  }
}
