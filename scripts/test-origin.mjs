import http from "node:http";
import { pathToFileURL } from "node:url";

const CANONICAL = "https://line-official-mcp.apps.grok.bot";
const VERCEL_HOST = "line-official-mcp-apps-grok-4i0qmbplq-cursor-78700002-p8c9awgq.vercel.app";
const baseUrl = process.env.BASE_URL || "http://127.0.0.1:3000";

function requestWithHost(path, host) {
  const url = new URL(path, baseUrl);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname + url.search,
        method: path === "/mcp" ? "POST" : "GET",
        headers: {
          host,
          "x-forwarded-host": host,
          "x-forwarded-proto": "https",
          ...(path === "/mcp"
            ? { "content-type": "application/json", accept: "application/json" }
            : {}),
        },
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    req.on("error", reject);
    if (path === "/mcp") {
      req.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }));
    }
    req.end();
  });
}

async function loadOriginModule() {
  return import(pathToFileURL(new URL("../lib/origin.ts", import.meta.url).pathname).href);
}

async function testUnit() {
  const { publicOrigin } = await loadOriginModule();
  const vercelRequest = new Request("https://example.invalid/mcp", {
    headers: {
      host: VERCEL_HOST,
      "x-forwarded-host": VERCEL_HOST,
      "x-forwarded-proto": "https",
    },
  });
  if (publicOrigin(vercelRequest) !== CANONICAL) {
    throw new Error(`unit: vercel host resolved to ${publicOrigin(vercelRequest)}`);
  }

  const localRequest = new Request("http://127.0.0.1:3000/mcp", {
    headers: { host: "127.0.0.1:3000" },
  });
  if (publicOrigin(localRequest) !== "http://127.0.0.1:3000") {
    throw new Error(`unit: local host resolved to ${publicOrigin(localRequest)}`);
  }
}

async function testLive() {
  const home = await requestWithHost("/", VERCEL_HOST);
  if (home.status !== 200 || !home.body.includes(`${CANONICAL}/mcp`)) {
    throw new Error(`homepage advertised unexpected MCP URL: ${home.body.slice(0, 400)}`);
  }
  if (home.body.includes(".vercel.app")) {
    throw new Error("homepage leaked a vercel.app hostname");
  }

  const as = await requestWithHost("/.well-known/oauth-authorization-server", VERCEL_HOST);
  const asJson = JSON.parse(as.body);
  for (const key of [
    "issuer",
    "authorization_endpoint",
    "token_endpoint",
    "registration_endpoint",
  ]) {
    if (!String(asJson[key] || "").startsWith(CANONICAL)) {
      throw new Error(`authorization server ${key} was ${asJson[key]}`);
    }
  }

  const prm = await requestWithHost("/.well-known/oauth-protected-resource", VERCEL_HOST);
  const prmJson = JSON.parse(prm.body);
  if (prmJson.resource !== `${CANONICAL}/mcp`) {
    throw new Error(`protected resource was ${prmJson.resource}`);
  }
  if (prmJson.authorization_servers?.[0] !== CANONICAL) {
    throw new Error(`authorization_servers was ${prmJson.authorization_servers}`);
  }

  const unauth = await requestWithHost("/mcp", VERCEL_HOST);
  const www = String(unauth.headers["www-authenticate"] || "");
  if (unauth.status !== 401 || !www.includes(`${CANONICAL}/.well-known/oauth-protected-resource`)) {
    throw new Error(`WWW-Authenticate was ${www}`);
  }
}

async function main() {
  await testUnit();
  await testLive();
  console.log("origin tests passed");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
