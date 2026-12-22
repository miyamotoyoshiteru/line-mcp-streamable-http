import type { ReactNode } from "react";

export const metadata = {
  title: "LINE Official MCP",
  description:
    "Remote MCP server for LINE Official Account tools over Streamable HTTP with OAuth 2.1",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta property="og:title" content="LINE Official MCP" />
        <meta property="og:image" content="/og.jpg" />
        <meta property="og:image:type" content="image/jpeg" />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta name="twitter:card" content="summary_large_image" />
      </head>
      <body>{children}</body>
    </html>
  );
}
