export function priceForRetail(base, qty) {
  let total = base * qty;
  if (qty >= 10) total = total * 0.95;
  return Math.round(total * 100) / 100;
}

export function priceForWholesale(base, qty) {
  let total = base * qty * 0.8;
  if (qty >= 10) total = total * 0.95;
  return Math.round(total * 100) / 100;
}

export function priceForVip(base, qty) {
  let total = base * qty * 0.7;
  if (qty >= 10) total = total * 0.95;
  return Math.round(total * 100) / 100;
}
