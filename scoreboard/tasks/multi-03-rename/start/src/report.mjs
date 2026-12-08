import { calcTotal } from "./cart.mjs";

export function averageOrder(orders) {
  if (orders.length === 0) return 0;
  return orders.reduce((s, o) => s + calcTotal(o), 0) / orders.length;
}
