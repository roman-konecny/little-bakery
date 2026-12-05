import { expect, it } from "vitest";
import { productionDeadlines } from "@/lib/production-batches";

it("sums reservation quantities into chronological pickup batches", () => {
  const deadlines = productionDeadlines([
    { windowStart: "10:00", items: [{ productId: "bread", quantity: 3 }] },
    { windowStart: "07:30", items: [{ productId: "bread", quantity: 2 }, { productId: "roll", quantity: 4 }] },
    { windowStart: "10:00", items: [{ productId: "bread", quantity: 1 }] },
  ]);
  expect(deadlines.map(({ time, total }) => ({ time, total }))).toEqual([
    { time: "07:30", total: 6 },
    { time: "10:00", total: 4 },
  ]);
  expect(deadlines[0].quantities.get("bread")).toBe(2);
  expect(deadlines[1].quantities.get("bread")).toBe(4);
});

it("shows no production batches when the date has no reservations", () => {
  expect(productionDeadlines([])).toEqual([]);
});
