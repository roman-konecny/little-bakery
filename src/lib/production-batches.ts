type BookedPickup = {
  windowStart: string;
  items: { productId: string; quantity: number }[];
};

export function productionDeadlines(reservations: BookedPickup[]) {
  const batches = new Map<string, Map<string, number>>();
  for (const reservation of reservations) {
    const batch = batches.get(reservation.windowStart) ?? new Map<string, number>();
    for (const item of reservation.items) {
      batch.set(item.productId, (batch.get(item.productId) ?? 0) + item.quantity);
    }
    batches.set(reservation.windowStart, batch);
  }

  return [...batches]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([time, quantities]) => ({
      time,
      quantities,
      total: [...quantities.values()].reduce((sum, quantity) => sum + quantity, 0),
    }));
}
