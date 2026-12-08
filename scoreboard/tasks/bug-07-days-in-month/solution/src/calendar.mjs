const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year, month) {
  if (month === 2 && isLeapYear(year)) return 29;
  return DAYS[month - 1];
}

export function daysInYear(year) {
  let total = 0;
  for (let m = 1; m <= 12; m++) total += daysInMonth(year, m);
  return total;
}
