import { oauthConfigurationStatus } from "@/lib/config";
import { escapeHtml } from "@/lib/http";
import { mcpResourceUrl } from "@/lib/origin";

function statusPill(ok: boolean, optional = false): string {
  if (ok) return `<span class="pill ok">configured</span>`;
  if (optional) return `<span class="pill optional">optional, not set</span>`;
  return `<span class="pill missing">missing</span>`;
}

export function renderStatusPage(origin: string): string {
  const status = {
    CHANNEL_ACCESS_TOKEN: false,
    DESTINATION_USER_ID: false,
    ...oauthConfigurationStatus(),
  };
  const mcpUrl = mcpResourceUrl(origin);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>LINE Official MCP</title>
  <style>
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
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "IBM Plex Sans", "Segoe UI", sans-serif;
      background:
        radial-gradient(circle at top left, rgba(6,199,85,0.16), transparent 32%),
        var(--paper);
      color: var(--ink);
    }
    main {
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
    p { color: var(--muted); line-height: 1.55; }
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
    .row { display: flex; justify-content: space-between; gap: 16px; align-items: center; }
    dt { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.92rem; }
    .pill {
      border-radius: 999px;
      padding: 4px 10px;
      font-size: 0.78rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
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
    ol { color: var(--muted); padding-left: 18px; }
    li { margin: 8px 0; }
    a { color: var(--line-dark); }
  </style>
</head>
<body>
  <main>
    <div class="brand"><span class="mark"></span> LINE Official MCP</div>
    <h1>Remote connector for your Official LINE account</h1>
    <p>This standalone server exposes the official <code>@line/line-bot-mcp-server</code> tools over Streamable HTTP. Claude can connect with MCP OAuth 2.1. Secret values are never shown on this page.</p>
    <section class="card">
      <h2>Secret status</h2>
      <dl>
        <div class="row"><dt>CHANNEL_ACCESS_TOKEN</dt><dd>${statusPill(status.CHANNEL_ACCESS_TOKEN)}</dd></div>
        <div class="row"><dt>DESTINATION_USER_ID</dt><dd>${statusPill(status.DESTINATION_USER_ID, true)}</dd></div>
        <div class="row"><dt>OAUTH_ACCESS_SECRET</dt><dd>${statusPill(status.OAUTH_ACCESS_SECRET)}</dd></div>
        <div class="row"><dt>OAUTH_SIGNING_SECRET</dt><dd>${statusPill(status.OAUTH_SIGNING_SECRET)}</dd></div>
      </dl>
    </section>
    <section class="card">
      <h2>Connect in Claude</h2>
      <p>MCP endpoint: <span class="url">${escapeHtml(mcpUrl)}</span></p>
      <ol>
        <li>Open Claude and add a custom connector.</li>
        <li>Paste the MCP URL above. Claude discovers OAuth automatically.</li>
        <li>When the consent page opens, enter the owner secret <code>OAUTH_ACCESS_SECRET</code>.</li>
        <li>After authorization, ask Claude to send a LINE message with the official push tools.</li>
      </ol>
      <p>Health check: <a href="/health">/health</a></p>
    </section>
  </main>
</body>
</html>`;
}

export function renderAuthorizePage(input: {
  error?: string;
  clientName: string;
  redirectOrigin: string;
  redirectUri: string;
  hiddenFields: Record<string, string>;
  locked?: boolean;
}): string {
  const hidden = Object.entries(input.hiddenFields)
    .map(
      ([key, value]) =>
        `<input type="hidden" name="${escapeHtml(key)}" value="${escapeHtml(value)}" />`,
    )
    .join("\n");
  const error = input.error
    ? `<p class="error">${escapeHtml(input.error)}</p>`
    : "";
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Authorize LINE MCP</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      background: #102016;
      color: #f4f7f2;
      font-family: "IBM Plex Sans", "Segoe UI", sans-serif;
    }
    form {
      width: min(440px, calc(100vw - 32px));
      background: #173022;
      border: 1px solid #2c5a3d;
      border-radius: 18px;
      padding: 28px;
    }
    h1 { margin: 0 0 8px; font-size: 1.5rem; }
    p { color: #c5d7cb; line-height: 1.5; }
    label { display: block; margin: 18px 0 8px; font-weight: 600; }
    input[type="password"] {
      width: 100%;
      border: 1px solid #3d6d4e;
      background: #102016;
      color: white;
      border-radius: 10px;
      padding: 12px;
      font-size: 1rem;
    }
    button {
      margin-top: 18px;
      width: 100%;
      border: 0;
      border-radius: 10px;
      padding: 12px;
      background: #06c755;
      color: #06210f;
      font-weight: 700;
      cursor: pointer;
    }
    .error {
      background: #3b1512;
      color: #ffd2cc;
      padding: 10px 12px;
      border-radius: 10px;
    }
    .meta { font-size: 0.92rem; }
    .origin {
      margin: 16px 0;
      padding: 12px;
      border-radius: 12px;
      background: #0d2418;
      border: 1px solid #3d6d4e;
    }
    .origin strong {
      display: block;
      margin-top: 6px;
      font-size: 1.15rem;
      color: #9dffc0;
      word-break: break-all;
    }
    .uri { word-break: break-all; font-size: 0.85rem; }
    button[disabled] { opacity: 0.55; cursor: not-allowed; }
  </style>
</head>
<body>
  <form method="post" action="/oauth/authorize">
    <h1>Authorize LINE MCP</h1>
    <p>A client is requesting access to this Official LINE account connector. Confirm the redirect domain before entering the owner secret.</p>
    <p class="meta">Client name: <strong>${escapeHtml(input.clientName)}</strong></p>
    <div class="origin">
      Redirect domain
      <strong>${escapeHtml(input.redirectOrigin)}</strong>
      <div class="uri">${escapeHtml(input.redirectUri)}</div>
    </div>
    ${error}
    ${hidden}
    <label for="access_secret">Owner secret</label>
    <input id="access_secret" name="access_secret" type="password" autocomplete="current-password" ${input.locked ? "disabled" : "required"} />
    <button type="submit" ${input.locked ? "disabled" : ""}>Approve connection</button>
  </form>
</body>
</html>`;
}

export function renderRevokeAllPage(input: { error?: string; success?: string }): string {
  const error = input.error ? `<p class="error">${escapeHtml(input.error)}</p>` : "";
  const success = input.success ? `<p class="ok">${escapeHtml(input.success)}</p>` : "";
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Revoke LINE MCP tokens</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      background: #102016;
      color: #f4f7f2;
      font-family: "IBM Plex Sans", "Segoe UI", sans-serif;
    }
    form {
      width: min(440px, calc(100vw - 32px));
      background: #173022;
      border: 1px solid #2c5a3d;
      border-radius: 18px;
      padding: 28px;
    }
    h1 { margin: 0 0 8px; font-size: 1.5rem; }
    p { color: #c5d7cb; line-height: 1.5; }
    label { display: block; margin: 18px 0 8px; font-weight: 600; }
    input, button { width: 100%; padding: 12px; margin-top: 8px; border-radius: 10px; }
    input { border: 1px solid #3d6d4e; background: #102016; color: white; }
    button { border: 0; background: #06c755; color: #06210f; font-weight: 700; cursor: pointer; }
    .error { background: #3b1512; color: #ffd2cc; padding: 12px; border-radius: 10px; }
    .ok { background: #0d2418; color: #9dffc0; padding: 12px; border-radius: 10px; }
  </style>
</head>
<body>
  <h1>Revoke all tokens</h1>
  <p>Enter the owner secret to invalidate every access and refresh token immediately.</p>
  ${error}
  ${success}
  <form method="post" action="/oauth/revoke-all">
    <label for="access_secret">Owner secret</label>
    <input id="access_secret" name="access_secret" type="password" required />
    <button type="submit">Revoke all tokens</button>
  </form>
</body>
</html>`;
}

export function renderAuthorizeError(message: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Authorization error</title>
  <style>
    body { font-family: sans-serif; max-width: 560px; margin: 64px auto; padding: 0 20px; color: #122018; }
    .error { background: #fdecea; color: #b42318; padding: 14px 16px; border-radius: 12px; }
  </style>
</head>
<body>
  <h1>Authorization error</h1>
  <p class="error">${escapeHtml(message)}</p>
</body>
</html>`;
}
