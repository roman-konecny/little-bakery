export const stampsPerReward = 10;

export function earnsBreadStamp(product: { category: string; price: number }) {
  return product.category === "Chléb" && product.price > 0;
}
