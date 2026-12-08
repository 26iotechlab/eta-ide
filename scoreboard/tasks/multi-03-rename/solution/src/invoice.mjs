import { computeTotal } from "./cart.mjs";

export function invoiceLine(items) {
  return "Total: " + computeTotal(items).toFixed(2);
}
