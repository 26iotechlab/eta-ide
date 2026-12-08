const TIER_FACTOR = { retail: 1, wholesale: 0.8, vip: 0.7 };

export function calculatePrice(base, qty, tier) {
  if (!(tier in TIER_FACTOR)) throw new Error("unknown tier: " + tier);
  let total = base * qty * TIER_FACTOR[tier];
  if (qty >= 10) total = total * 0.95;
  return Math.round(total * 100) / 100;
}

export function priceForRetail(base, qty) {
  return calculatePrice(base, qty, "retail");
}

export function priceForWholesale(base, qty) {
  return calculatePrice(base, qty, "wholesale");
}

export function priceForVip(base, qty) {
  return calculatePrice(base, qty, "vip");
}
