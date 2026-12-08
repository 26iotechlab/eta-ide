import { calcTotal } from "./cart.mjs";

export function invoiceLine(items) {
  return "Total: " + calcTotal(items).toFixed(2);
}
