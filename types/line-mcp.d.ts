declare module "@line/line-bot-mcp-server/dist/tools/pushTextMessage.js" {
  import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
  export default class PushTextMessage {
    constructor(client: unknown, destinationId: string);
    register(server: McpServer): void;
  }
}

declare module "@line/line-bot-mcp-server/dist/tools/pushFlexMessage.js" {
  import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
  export default class PushFlexMessage {
    constructor(client: unknown, destinationId: string);
    register(server: McpServer): void;
  }
}

declare module "@line/line-bot-mcp-server/dist/tools/broadcastTextMessage.js" {
  import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
  export default class BroadcastTextMessage {
    constructor(client: unknown);
    register(server: McpServer): void;
  }
}

declare module "@line/line-bot-mcp-server/dist/tools/broadcastFlexMessage.js" {
  import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
  export default class BroadcastFlexMessage {
    constructor(client: unknown);
    register(server: McpServer): void;
  }
}

declare module "@line/line-bot-mcp-server/dist/tools/getProfile.js" {
  import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
  export default class GetProfile {
    constructor(client: unknown, destinationId: string);
    register(server: McpServer): void;
  }
}

declare module "@line/line-bot-mcp-server/dist/tools/getMessageQuota.js" {
  import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
  export default class GetMessageQuota {
    constructor(client: unknown);
    register(server: McpServer): void;
  }
}

declare module "@line/line-bot-mcp-server/dist/tools/getRichMenuList.js" {
  import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
  export default class GetRichMenuList {
    constructor(client: unknown);
    register(server: McpServer): void;
  }
}

declare module "@line/line-bot-mcp-server/dist/tools/deleteRichMenu.js" {
  import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
  export default class DeleteRichMenu {
    constructor(client: unknown);
    register(server: McpServer): void;
  }
}

declare module "@line/line-bot-mcp-server/dist/tools/setRichMenuDefault.js" {
  import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
  export default class SetRichMenuDefault {
    constructor(client: unknown);
    register(server: McpServer): void;
  }
}

declare module "@line/line-bot-mcp-server/dist/tools/cancelRichMenuDefault.js" {
  import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
  export default class CancelRichMenuDefault {
    constructor(client: unknown);
    register(server: McpServer): void;
  }
}

declare module "@line/line-bot-mcp-server/dist/tools/createRichMenu.js" {
  import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
  export default class CreateRichMenu {
    constructor(client: unknown, blobClient: unknown);
    register(server: McpServer): void;
  }
}

declare module "@line/line-bot-mcp-server/dist/tools/getFollowerIds.js" {
  import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
  export default class GetFollowerIds {
    constructor(client: unknown);
    register(server: McpServer): void;
  }
}

declare module "@line/line-bot-mcp-server/dist/version.js" {
  export const LINE_BOT_MCP_SERVER_VERSION: string;
  export const USER_AGENT: string;
}
