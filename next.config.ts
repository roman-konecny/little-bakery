import type { NextConfig } from "next";

const privateHeaders = [
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
  { key: "Cache-Control", value: "private, no-store, max-age=0" },
  { key: "Referrer-Policy", value: "no-referrer" },
];
const config: NextConfig = {
  poweredByHeader: false,
  logging: { incomingRequests: false },
  serverExternalPackages: ["@sentry/node", "@opentelemetry/sdk-trace-node"],
  async headers() {
    return [
      ...(process.env.SEO_INDEXABLE === "true" ? [] : [
        { source: "/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
      ]),
      { source: "/reservation/:path*", headers: privateHeaders },
      { source: "/admin/:path*", headers: privateHeaders },
      { source: "/checkout", headers: privateHeaders },
      { source: "/checkout/:path*", headers: privateHeaders },
      { source: "/account/:path*", headers: privateHeaders },
      { source: "/api/:path*", headers: privateHeaders },
    ];
  },
};

export default config;
