import type { NextConfig } from "next";

const basePath = (
  process.env.NEXT_PUBLIC_BASE_PATH ?? "/littlehours"
).replace(/\/+$/, "");

const nextConfig: NextConfig = {
  basePath: basePath || undefined,
  output: "standalone",
  serverExternalPackages: ["better-sqlite3"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          {
            key: "Content-Type",
            value: "application/javascript; charset=utf-8",
          },
          {
            key: "Cache-Control",
            value: "no-cache, no-store, must-revalidate",
          },
          {
            key: "Service-Worker-Allowed",
            value: basePath ? `${basePath}/` : "/",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
