# LINE Official MCP (Streamable HTTP + OAuth 2.1)

Standalone remote MCP server that exposes the official [`@line/line-bot-mcp-server`](https://www.npmjs.com/package/@line/line-bot-mcp-server) tools over Streamable HTTP so Claude can connect as a custom connector.

This project does not modify any existing LINE bot or webhook. It only wraps the official LINE MCP tool implementations.

## Endpoints

- `GET /` — setup and secret-status page (never shows secret values)
- `GET /health` — `200 OK`
- `POST|GET|DELETE /mcp` — MCP Streamable HTTP (OAuth Bearer token required)
- `GET /.well-known/oauth-protected-resource` — RFC 9728
- `GET /.well-known/oauth-authorization-server` — RFC 8414
- `POST /oauth/register` — Dynamic Client Registration
- `GET|POST /oauth/authorize` — owner consent
- `POST /oauth/token` — PKCE token exchange and refresh-token rotation
- `POST /oauth/revoke` — RFC 7009 token revocation
- `GET|POST /oauth/revoke-all` — owner-secret form to revoke every token
- `POST /api/messages/ingest` — authenticated ingest for incoming LINE messages
- MCP tool `get_recent_messages` — read stored incoming 1:1 and group messages

## Secrets

Set these as environment variables / App Secrets. Do not hardcode them.

| Name | Purpose |
| --- | --- |
| `OAUTH_ACCESS_SECRET` | Owner secret entered on the consent and setup pages |
| `OAUTH_SIGNING_SECRET` | HMAC key for authorization codes and tokens, and the source key for encrypting LINE credentials |

The LINE channel access token and optional destination user ID are entered on the owner setup form and stored encrypted in Postgres. They are not app environment secrets.

The server starts even when `CHANNEL_ACCESS_TOKEN` is missing. Tool calls then return a configuration error.

## Connect in Claude

1. Publish this app publicly so Claude can reach it over HTTPS.
2. In Claude, add a custom connector and enter `https://<your-app>/mcp`.
3. Complete OAuth. On the consent page, enter `OAUTH_ACCESS_SECRET`.
4. Ask Claude to send a message through the Official LINE account.

## Local run

```bash
npm install
npm run build
npm start
```
