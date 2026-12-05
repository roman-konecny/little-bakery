import { init } from "@sentry/browser";

if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
  init({
    dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
    release: process.env.NEXT_PUBLIC_APP_RELEASE || "local",
    environment: process.env.NODE_ENV,
    sendDefaultPii: false,
    defaultIntegrations: false,
    beforeSend: event => ({
      type: event.type, event_id: event.event_id, timestamp: event.timestamp, platform: event.platform,
      environment: process.env.NODE_ENV, release: process.env.NEXT_PUBLIC_APP_RELEASE || "local",
      message: event.message, level: event.level, extra: { digest: event.extra?.digest },
    }),
  });
}
