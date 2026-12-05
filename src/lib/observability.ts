import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { trace, SpanStatusCode } from "@opentelemetry/api";
import { DomainError } from "./domain";

export const requestIdHeader = "x-request-id";
const context = new AsyncLocalStorage<string>();
export const release = process.env.APP_RELEASE || "local";

export function requestId(value: string | null) {
  return value && /^[a-zA-Z0-9-]{8,64}$/.test(value) ? value : randomUUID();
}

const fieldsAllowed = ["outcome", "error_code", "duration_ms", "source", "quantity", "value_minor", "status", "count", "measurement", "stack"] as const;
type Fields = Partial<Record<(typeof fieldsAllowed)[number], string | number>>;

export function log(event: string, fields: Fields = {}, level = "info") {
  const span = trace.getActiveSpan()?.spanContext();
  const entry = {
    timestamp: new Date().toISOString(), level, event, service: "little-bakery",
    environment: process.env.NODE_ENV, release, request_id: context.getStore(),
    trace_id: span?.traceId, span_id: span?.spanId,
    ...Object.fromEntries(fieldsAllowed.flatMap(key => fields[key] === undefined ? [] : [[key, fields[key]]])),
  };
  if (process.env.NODE_ENV === "development") console.log(event, entry);
  else console.log(JSON.stringify(entry));
}

export function span<T>(name: string, work: () => Promise<T>): Promise<T> {
  return trace.getTracer("little-bakery").startActiveSpan(name, async current => {
    try {
      return await work();
    } catch (error) {
      if (!(error instanceof DomainError)) current.setStatus({ code: SpanStatusCode.ERROR });
      throw error;
    } finally {
      current.end();
    }
  });
}

export function operation<T>(id: string, name: string, work: () => Promise<T>) {
  return context.run(id, () => span(name, async () => {
    const start = performance.now();
    try {
      const result = await work();
      log(name, { duration_ms: Math.round(performance.now() - start), outcome: "success" });
      return result;
    } catch (error) {
      const expected = error instanceof DomainError;
      const fields: Fields = {
        duration_ms: Math.round(performance.now() - start),
        outcome: expected ? "rejected" : "error",
        error_code: expected ? error.code : "unexpected",
      };
      const stack = expected ? undefined : safeStack(error);
      fields.stack = stack;
      const event = expected && ["checkout.submit", "reservation.phone_submit"].includes(name) ? "reservation.rejected" :
        expected && name === "auth.login" ? "auth.failed" : name;
      log(event, fields, expected ? "info" : "error");
      if (!expected) await reportError(name, id, stack);
      throw error;
    }
  }));
}

export function safeStack(error: unknown) {
  if (!(error instanceof Error)) return undefined;
  return error.stack?.split("\n").slice(1, 7).flatMap(line => {
    const match = /([\w.-]+\.(?:[cm]?js|tsx?)):(\d+):(\d+)\)?$/.exec(line.trim());
    return match ? [match.slice(1).join(":")] : [];
  }).join("\n");
}

async function reportError(name: string, id: string, stack?: string) {
  if (!process.env.SENTRY_DSN) return;
  try {
    const { captureEvent } = await import("@sentry/node");
    captureEvent({ message: name, level: "error", tags: { support_id: id }, extra: { frames: stack } });
  } catch {
    // Reporting never changes the result of a business operation.
  }
}
