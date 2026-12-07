export type PricedItem = { quantity: number; unitPrice: number; freeQuantity: number };

export function paidQuantity(item: Pick<PricedItem, "quantity" | "freeQuantity">) {
  return item.quantity - item.freeQuantity;
}

export function itemTotal(item: PricedItem) {
  return paidQuantity(item) * item.unitPrice;
}

export function orderTotal(items: PricedItem[]) {
  return items.reduce((sum, item) => sum + itemTotal(item), 0);
}
