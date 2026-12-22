import { messagingApi } from "@line/bot-sdk";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import PushTextMessage from "@line/line-bot-mcp-server/dist/tools/pushTextMessage.js";
import PushFlexMessage from "@line/line-bot-mcp-server/dist/tools/pushFlexMessage.js";
import BroadcastTextMessage from "@line/line-bot-mcp-server/dist/tools/broadcastTextMessage.js";
import BroadcastFlexMessage from "@line/line-bot-mcp-server/dist/tools/broadcastFlexMessage.js";
import GetProfile from "@line/line-bot-mcp-server/dist/tools/getProfile.js";
import GetMessageQuota from "@line/line-bot-mcp-server/dist/tools/getMessageQuota.js";
import GetRichMenuList from "@line/line-bot-mcp-server/dist/tools/getRichMenuList.js";
import DeleteRichMenu from "@line/line-bot-mcp-server/dist/tools/deleteRichMenu.js";
import SetRichMenuDefault from "@line/line-bot-mcp-server/dist/tools/setRichMenuDefault.js";
import CancelRichMenuDefault from "@line/line-bot-mcp-server/dist/tools/cancelRichMenuDefault.js";
import CreateRichMenu from "@line/line-bot-mcp-server/dist/tools/createRichMenu.js";
import GetFollowerIds from "@line/line-bot-mcp-server/dist/tools/getFollowerIds.js";
import {
  LINE_BOT_MCP_SERVER_VERSION,
  USER_AGENT,
} from "@line/line-bot-mcp-server/dist/version.js";
import { channelAccessToken, destinationUserId } from "@/lib/config";

const MISSING_TOKEN_MESSAGE =
  "CHANNEL_ACCESS_TOKEN is not configured. Add the LINE Messaging API channel access token in App Secrets, then retry this tool.";

type ToolHandler = (...args: unknown[]) => unknown;

function wrapRegisterTool(server: McpServer) {
  const original = server.registerTool.bind(server);
  server.registerTool = ((name: string, config: unknown, handler: ToolHandler) => {
    const wrapped: ToolHandler = async (...args: unknown[]) => {
      if (!channelAccessToken()) {
        return {
          isError: true,
          content: [{ type: "text", text: MISSING_TOKEN_MESSAGE }],
        };
      }
      return handler(...args);
    };
    return original(name, config as never, wrapped as never);
  }) as typeof server.registerTool;
}

export function createLineMcpServer(): McpServer {
  const token = channelAccessToken();
  const destinationId = destinationUserId();
  const messagingApiBaseUrl = process.env.LINE_MESSAGING_API_BASE_URL;

  const messagingApiClient = new messagingApi.MessagingApiClient({
    channelAccessToken: token,
    baseURL: messagingApiBaseUrl,
    defaultHeaders: {
      "User-Agent": USER_AGENT,
    },
  });

  const lineBlobClient = new messagingApi.MessagingApiBlobClient({
    channelAccessToken: token,
    defaultHeaders: {
      "User-Agent": USER_AGENT,
    },
  });

  const server = new McpServer({
    name: "line-bot",
    version: LINE_BOT_MCP_SERVER_VERSION,
  });

  wrapRegisterTool(server);

  new PushTextMessage(messagingApiClient, destinationId).register(server);
  new PushFlexMessage(messagingApiClient, destinationId).register(server);
  new BroadcastTextMessage(messagingApiClient).register(server);
  new BroadcastFlexMessage(messagingApiClient).register(server);
  new GetProfile(messagingApiClient, destinationId).register(server);
  new GetMessageQuota(messagingApiClient).register(server);
  new GetRichMenuList(messagingApiClient).register(server);
  new DeleteRichMenu(messagingApiClient).register(server);
  new SetRichMenuDefault(messagingApiClient).register(server);
  new CancelRichMenuDefault(messagingApiClient).register(server);
  new CreateRichMenu(messagingApiClient, lineBlobClient).register(server);
  new GetFollowerIds(messagingApiClient).register(server);

  return server;
}
