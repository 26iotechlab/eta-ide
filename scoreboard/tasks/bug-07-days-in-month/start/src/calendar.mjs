const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function daysInMonth(year, month) {
  return DAYS[month - 1];
}

export function daysInYear(year) {
  let total = 0;
  for (let m = 1; m <= 12; m++) total += daysInMonth(year, m);
  return total;
}
