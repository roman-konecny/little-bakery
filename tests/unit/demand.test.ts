import { describe, expect, it } from "vitest";
import { recommendWalkIn } from "@/lib/demand";

describe("weekday demand recommendations", () => {
  const sample = (walkInSold: number, unsold = 2) => ({ walkInSold, unsold, actualProduced: walkInSold + unsold });
  it("uses the median of days with leftovers and discloses censored observations", () => {
    expect(recommendWalkIn([sample(13), sample(0, 0), sample(8), sample(30, 0), sample(21)]))
      .toEqual({ quantity: 13, comparable: 3, soldOut: 1, noStock: 1 });
    expect(recommendWalkIn([sample(1), sample(2), sample(3), sample(12)]).quantity).toBe(3);
  });
  it("withholds a number from thin history and distinguishes zero observed demand", () => {
    expect(recommendWalkIn([sample(12), sample(8), sample(6, 0)]).quantity).toBeNull();
    expect(recommendWalkIn([sample(0), sample(0), sample(1)]).quantity).toBe(0);
  });
});
