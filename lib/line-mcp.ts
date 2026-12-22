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
import { z } from "zod";
import { loadLineCredentials } from "@/lib/line-config";
import { getRecentMessages } from "@/lib/line-messages";

const MISSING_TOKEN_MESSAGE = "LINE Channel Access Token is not configured yet";

type ToolHandler = (...args: unknown[]) => unknown;

function wrapRegisterTool(server: McpServer) {
  const original = server.registerTool.bind(server);
  server.registerTool = ((name: string, config: unknown, handler: ToolHandler) => {
    const wrapped: ToolHandler = async (...args: unknown[]) => {
      const { channelAccessToken } = await loadLineCredentials();
      if (!channelAccessToken) {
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

export async function createLineMcpServer(): Promise<McpServer> {
  const { channelAccessToken, destinationUserId } = await loadLineCredentials();
  const messagingApiBaseUrl = process.env.LINE_MESSAGING_API_BASE_URL;

  const messagingApiClient = new messagingApi.MessagingApiClient({
    channelAccessToken,
    baseURL: messagingApiBaseUrl,
    defaultHeaders: {
      "User-Agent": USER_AGENT,
    },
  });

  const lineBlobClient = new messagingApi.MessagingApiBlobClient({
    channelAccessToken,
    defaultHeaders: {
      "User-Agent": USER_AGENT,
    },
  });

  const server = new McpServer({
    name: "line-bot",
    version: LINE_BOT_MCP_SERVER_VERSION,
  });

  const registerTool = server.registerTool.bind(server);
  wrapRegisterTool(server);

  new PushTextMessage(messagingApiClient, destinationUserId).register(server);
  new PushFlexMessage(messagingApiClient, destinationUserId).register(server);
  new BroadcastTextMessage(messagingApiClient).register(server);
  new BroadcastFlexMessage(messagingApiClient).register(server);
  new GetProfile(messagingApiClient, destinationUserId).register(server);
  new GetMessageQuota(messagingApiClient).register(server);
  new GetRichMenuList(messagingApiClient).register(server);
  new DeleteRichMenu(messagingApiClient).register(server);
  new SetRichMenuDefault(messagingApiClient).register(server);
  new CancelRichMenuDefault(messagingApiClient).register(server);
  new CreateRichMenu(messagingApiClient, lineBlobClient).register(server);
  new GetFollowerIds(messagingApiClient).register(server);

  registerTool(
    "get_recent_messages",
    {
      title: "Get Recent Messages",
      description:
        "Retrieve recent incoming Official LINE messages (both 1:1 and group), including sender, groupId/groupName, timestamp (JST and ISO), and message text.",
      inputSchema: {
        limit: z.number().int().min(1).max(100).optional().describe("Maximum messages to return. Default 20."),
        group_id: z.string().optional().describe("Filter by LINE group or room ID."),
        user_id: z.string().optional().describe("Filter by LINE user ID."),
        source_type: z.enum(["user", "group", "room"]).optional().describe("Filter by source type."),
        since: z
          .string()
          .optional()
          .describe("Only messages at or after this ISO-8601 timestamp or epoch milliseconds."),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ limit, group_id, user_id, source_type, since }) => {
      const messages = await getRecentMessages({
        limit,
        groupId: group_id,
        userId: user_id,
        sourceType: source_type,
        since,
      });
      return {
        content: [{ type: "text", text: JSON.stringify(messages) }],
      };
    },
  );

  return server;
}
