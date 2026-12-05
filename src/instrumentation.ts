import type { Instrumentation } from "next";

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const [{ NodeTracerProvider, ParentBasedSampler, TraceIdRatioBasedSampler }, { log, release }] = await Promise.all([
    import("@opentelemetry/sdk-trace-node"),
    import("./lib/observability"),
  ]);
  const configuredRate = process.env.TRACES_SAMPLE_RATE;
  const rate = configuredRate ? Number(configuredRate) : process.env.NODE_ENV === "production" ? 0.1 : 1;
  new NodeTracerProvider({ sampler: new ParentBasedSampler({ root: new TraceIdRatioBasedSampler(Number.isFinite(rate) ? Math.min(1, Math.max(0, rate)) : 0.1) }) }).register();

  if (process.env.SENTRY_DSN) {
    try {
      const { init } = await import("@sentry/node");
      init({
        dsn: process.env.SENTRY_DSN, release, environment: process.env.NODE_ENV,
        skipOpenTelemetrySetup: true, defaultIntegrations: false, sendDefaultPii: false,
        beforeSend: event => ({
          type: event.type, event_id: event.event_id, timestamp: event.timestamp, platform: event.platform,
          release, environment: process.env.NODE_ENV, message: event.message,
          level: event.level, tags: { support_id: event.tags?.support_id }, extra: { frames: event.extra?.frames },
        }),
      });
    } catch {
      log("observability.init_failed", { outcome: "error" }, "error");
    }
  }
  log("service.started", { outcome: "success" });
}

export const onRequestError: Instrumentation.onRequestError = async (error, request) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { operation, requestId } = await import("./lib/observability");
  const header = request.headers["x-request-id"];
  try {
    await operation(requestId(typeof header === "string" ? header : null), "http.render_failed", async () => { throw error; });
  } catch {
    // Next.js owns the response.
  }
};
