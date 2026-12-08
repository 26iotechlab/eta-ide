const SYMBOLS = { USD: "$", EUR: "€", GBP: "£" };

export function formatPrice(cents, currency = "USD") {
  const symbol = SYMBOLS[currency];
  if (!symbol) throw new Error("unknown currency: " + currency);
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return sign + symbol + Math.floor(abs / 100) + "." + String(abs % 100).padStart(2, "0");
}
