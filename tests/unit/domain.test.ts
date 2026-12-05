import { describe, expect, it } from "vitest";
import { assertBookable, assertTransition, cutoffFor, defaultSchedule, localDate, orderSchema, pickupWindows, readPickupWeek, remaining } from "@/lib/domain";
import { serializeJsonLd } from "@/lib/seo";

describe("Prague booking calendar", () => {
  it("uses the time zone, cutoff boundary, opening days and horizon", () => {
    expect(localDate(new Date("2026-07-12T22:15:00Z"))).toBe("2026-07-13");
    expect(cutoffFor("2026-07-14", defaultSchedule).toISOString()).toBe("2026-07-13T15:00:00.000Z");
    expect(cutoffFor("2026-12-05", defaultSchedule).toISOString()).toBe("2026-12-04T16:00:00.000Z");
    expect(() => assertBookable("2026-07-14", defaultSchedule, new Date("2026-07-13T14:59:59Z"))).not.toThrow();
    expect(() => assertBookable("2026-07-14", defaultSchedule, new Date("2026-07-13T15:00:00Z"))).toThrow("cutoff");
    expect(() => assertBookable("2026-07-19", defaultSchedule, new Date("2026-07-13T12:00:00Z"))).toThrow("date");
    expect(() => assertBookable("2026-08-01", defaultSchedule, new Date("2026-07-13T12:00:00Z"))).toThrow("date");
    expect(() => assertBookable("2026-02-30", defaultSchedule, new Date("2026-02-12T12:00:00Z"))).toThrow("date");
  });

  it("omits pickup windows with ambiguous or nonexistent times", () => {
    const schedule = { ...defaultSchedule, week: [{ day: 7, windows: [{ start: "02:00", end: "03:30" }] }] };
    expect(pickupWindows("2026-03-29", schedule)).toEqual([]);
    expect(pickupWindows("2026-10-25", schedule)).toEqual([]);
    expect(cutoffFor("2026-10-26", { ...schedule, cutoffTime: "02:30" }).toISOString()).toBe("2026-10-25T00:30:00.000Z");
  });

  it("keeps legacy hours and resolves distinct pickup windows for each weekday", () => {
    const morning = [{ start: "07:30", end: "10:00" }];
    const afternoon = [{ start: "13:30", end: "16:00" }];
    expect(readPickupWeek([3, 2], morning)).toEqual([{ day: 2, windows: morning }, { day: 3, windows: morning }]);
    const week = [{ day: 2, windows: morning }, { day: 3, windows: afternoon }];
    const schedule = { ...defaultSchedule, week: readPickupWeek([2, 3], week) };
    expect(pickupWindows("2026-07-14", schedule).map(window => window.id)).toEqual(["07:30–10:00"]);
    expect(pickupWindows("2026-07-15", schedule).map(window => window.id)).toEqual(["13:30–16:00"]);
    expect(pickupWindows("2026-07-16", schedule)).toEqual([]);
  });
});

it("rejects negative and duplicate quantities and untrusted prices", () => {
  const item = { productId: "bread", quantity: 1 };
  const order = { key: "bd4d1805-193d-4ed1-959e-3540844a4064", date: "2026-12-05",
    name: "Test", email: "", phone: "", window: "07:30–10:00", items: [item] };
  expect(orderSchema.parse(order).items).toEqual([{ productId: "bread", quantity: 1 }]);
  expect(orderSchema.safeParse({ ...order, total: 1 }).success).toBe(false);
  expect(orderSchema.safeParse({ ...order, items: [{ ...item, unitPrice: 1 }] }).success).toBe(false);
  expect(orderSchema.safeParse({ ...order, items: [item, item] }).success).toBe(false);
  expect(orderSchema.safeParse({ ...order, items: [{ ...item, quantity: -1 }] }).success).toBe(false);
  expect(remaining(10, 3)).toBe(7);
  expect(remaining(10, 11)).toBe(0);
});

it("enforces pickup state transitions and the no-show deadline", () => {
  const end = new Date("2026-07-14T08:00:00Z");
  expect(() => assertTransition("CONFIRMED", "COLLECTED", end, end)).toThrow("status");
  expect(() => assertTransition("READY", "COLLECTED", end, end)).not.toThrow();
  expect(() => assertTransition("CONFIRMED", "NO_SHOW", end, new Date(end.getTime() - 1))).toThrow("status");
  expect(() => assertTransition("READY", "NO_SHOW", end, end)).not.toThrow();
  expect(() => assertTransition("COLLECTED", "CANCELLED", end, end)).toThrow("status");
});

it("escapes JSON-LD script-breaking content", () => {
  const payload = { name: "</script><script>" };
  const serialized = serializeJsonLd(payload);
  expect(serialized).not.toContain("<");
  expect(JSON.parse(serialized)).toEqual(payload);
});
