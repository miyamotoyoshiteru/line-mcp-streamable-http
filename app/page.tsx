import { headers } from "next/headers";
import { configurationStatus } from "@/lib/config";
import { mcpResourceUrl } from "@/lib/origin";

export const dynamic = "force-dynamic";

function originFromHeaders(headerStore: Headers): string {
  const configured = process.env.PUBLIC_BASE_URL?.trim().replace(/\/$/, "");
  if (configured) return configured;
  const proto = headerStore.get("x-forwarded-proto")?.split(",")[0]?.trim() || "http";
  const host =
    headerStore.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    headerStore.get("host") ||
    "localhost:3000";
  return `${proto}://${host}`;
}

function StatusPill({ ok, optional = false }: { ok: boolean; optional?: boolean }) {
  if (ok) return <span className="pill ok">configured</span>;
  if (optional) return <span className="pill optional">optional, not set</span>;
  return <span className="pill missing">missing</span>;
}

export default async function HomePage() {
  const headerStore = await headers();
  const origin = originFromHeaders(headerStore);
  const status = configurationStatus();
  const mcpUrl = mcpResourceUrl(origin);

  return (
    <main className="status-page">
      <style>{`
        :root {
          --ink: #122018;
          --muted: #4d6356;
          --paper: #f4f7f2;
          --card: #ffffff;
          --line: #06c755;
          --line-dark: #04963f;
          --warn: #b45309;
          --bad: #b42318;
          --ok: #067647;
        }
        body {
          font-family: "IBM Plex Sans", "Segoe UI", sans-serif;
          background:
            radial-gradient(circle at top left, rgba(6,199,85,0.16), transparent 32%),
            var(--paper);
          color: var(--ink);
        }
        .status-page {
          max-width: 760px;
          margin: 0 auto;
          padding: 48px 20px 72px;
        }
        .brand {
          display: inline-flex;
          align-items: center;
          gap: 10px;
          font-weight: 700;
          letter-spacing: 0.02em;
        }
        .mark {
          width: 14px;
          height: 14px;
          border-radius: 4px;
          background: var(--line);
          box-shadow: 0 0 0 6px rgba(6,199,85,0.15);
        }
        h1 { font-size: 2.1rem; line-height: 1.15; margin: 18px 0 10px; }
        p, li { color: var(--muted); line-height: 1.55; }
        .card {
          background: var(--card);
          border: 1px solid #d7e3d8;
          border-radius: 18px;
          padding: 22px;
          margin-top: 22px;
          box-shadow: 0 10px 30px rgba(18,32,24,0.05);
        }
        h2 { margin: 0 0 14px; font-size: 1.05rem; }
        dl { margin: 0; display: grid; gap: 12px; }
        .row { display: flex; justify-content: space-between; gap: 12px; align-items: center; flex-wrap: wrap; }
        dt { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.92rem; overflow-wrap: anywhere; }
        dd { margin: 0; }
        .pill {
          display: inline-block;
          border-radius: 999px;
          padding: 4px 10px;
          font-size: 0.78rem;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          white-space: nowrap;
        }
        .ok { background: #e7f8ee; color: var(--ok); }
        .missing { background: #fdecea; color: var(--bad); }
        .optional { background: #fff4e5; color: var(--warn); }
        code, .url {
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          background: #eef5ef;
          padding: 2px 6px;
          border-radius: 6px;
        }
        ol { padding-left: 18px; }
        li { margin: 8px 0; }
        a { color: var(--line-dark); }
      `}</style>
      <div className="brand">
        <span className="mark" /> LINE Official MCP
      </div>
      <h1>Remote connector for your Official LINE account</h1>
      <p>
        This standalone server exposes the official <code>@line/line-bot-mcp-server</code> tools
        over Streamable HTTP. Claude can connect with MCP OAuth 2.1. Secret values are never shown
        on this page.
      </p>
      <section className="card">
        <h2>Secret status</h2>
        <dl>
          <div className="row">
            <dt>CHANNEL_ACCESS_TOKEN</dt>
            <dd>
              <StatusPill ok={status.CHANNEL_ACCESS_TOKEN} />
            </dd>
          </div>
          <div className="row">
            <dt>DESTINATION_USER_ID</dt>
            <dd>
              <StatusPill ok={status.DESTINATION_USER_ID} optional />
            </dd>
          </div>
          <div className="row">
            <dt>OAUTH_ACCESS_SECRET</dt>
            <dd>
              <StatusPill ok={status.OAUTH_ACCESS_SECRET} />
            </dd>
          </div>
          <div className="row">
            <dt>OAUTH_SIGNING_SECRET</dt>
            <dd>
              <StatusPill ok={status.OAUTH_SIGNING_SECRET} />
            </dd>
          </div>
        </dl>
      </section>
      <section className="card">
        <h2>Connect in Claude</h2>
        <p>
          MCP endpoint: <span className="url">{mcpUrl}</span>
        </p>
        <ol>
          <li>Open Claude and add a custom connector.</li>
          <li>Paste the MCP URL above. Claude discovers OAuth automatically.</li>
          <li>
            When the consent page opens, enter the owner secret <code>OAUTH_ACCESS_SECRET</code>.
          </li>
          <li>After authorization, ask Claude to send a LINE message with the official push tools.</li>
        </ol>
        <p>
          Health check: <a href="/health">/health</a>
          {" · "}
          Revoke tokens: <a href="/oauth/revoke-all">/oauth/revoke-all</a>
        </p>
      </section>
    </main>
  );
}
