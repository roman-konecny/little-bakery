import type { Prisma } from "@prisma/client";
import { getCapabilities } from "./capabilities";
import { addDays, dateInDb } from "./domain";
import { log, span } from "./observability";

type Observation = { actualProduced: number; walkInSold: number; unsold: number };
export const historyWeeks = 12;
export const minimumComparableDays = 3;

export function recommendWalkIn(days: Observation[]) {
  const soldOut = days.filter(day => day.actualProduced > 0 && day.unsold === 0).length;
  const noStock = days.filter(day => day.actualProduced === 0).length;
  const samples = days.filter(day => day.unsold > 0).map(day => day.walkInSold).sort((a, b) => a - b);
  const middle = Math.floor(samples.length / 2);
  const quantity = samples.length < minimumComparableDays ? null
    : samples.length % 2 ? samples[middle] : Math.round((samples[middle - 1] + samples[middle]) / 2);
  return { quantity, comparable: samples.length, soldOut, noStock };
}

export async function demandRecommendations(reader: Prisma.TransactionClient, date: string) {
  if (!(await getCapabilities(reader)).recommendations) return null;
  return span("production.recommendations", async () => {
    const dates = Array.from({ length: historyWeeks }, (_, index) => dateInDb(addDays(date, -7 * (index + 1))));
    const observations = await reader.dailyProduction.findMany({
      where: { pickupDate: { in: dates }, actualProduced: { not: null } },
      select: { productId: true, actualProduced: true, walkInSold: true, unsold: true },
    });
    const grouped = Map.groupBy(observations, row => row.productId);
    const recommendations = new Map(Array.from(grouped, ([id, days]) => [id, recommendWalkIn(days.flatMap(day =>
      day.actualProduced === null || day.walkInSold === null || day.unsold === null ? [] :
        [{ actualProduced: day.actualProduced, walkInSold: day.walkInSold, unsold: day.unsold }]))]));
    const count = [...recommendations.values()].filter(row => row.quantity !== null).length;
    log("production.recommendations", { count, outcome: count ? "available" : "insufficient_history" });
    return recommendations;
  });
}
