export const LINE_TOOL_NAMES = [
  "push_text_message",
  "push_flex_message",
  "broadcast_text_message",
  "broadcast_flex_message",
  "get_profile",
  "get_message_quota",
  "get_rich_menu_list",
  "delete_rich_menu",
  "set_rich_menu_default",
  "cancel_rich_menu_default",
  "create_rich_menu",
  "get_follower_ids",
] as const;

export function envValue(name: string): string {
  return process.env[name]?.trim() ?? "";
}

export function isConfigured(name: string): boolean {
  return envValue(name) !== "";
}

export function channelAccessToken(): string {
  return envValue("CHANNEL_ACCESS_TOKEN");
}

export function destinationUserId(): string {
  return envValue("DESTINATION_USER_ID");
}

export function oauthAccessSecret(): string {
  return envValue("OAUTH_ACCESS_SECRET");
}

export function oauthSigningSecret(): string {
  return envValue("OAUTH_SIGNING_SECRET");
}

export function configurationStatus() {
  return {
    CHANNEL_ACCESS_TOKEN: isConfigured("CHANNEL_ACCESS_TOKEN"),
    DESTINATION_USER_ID: isConfigured("DESTINATION_USER_ID"),
    OAUTH_ACCESS_SECRET: isConfigured("OAUTH_ACCESS_SECRET"),
    OAUTH_SIGNING_SECRET: isConfigured("OAUTH_SIGNING_SECRET"),
  };
}
