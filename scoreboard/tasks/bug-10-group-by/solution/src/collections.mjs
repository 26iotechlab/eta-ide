export function groupBy(items, keyFn) {
  const groups = new Map();
  for (const item of items) {
    const key = String(keyFn(item));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return Object.fromEntries(groups);
}
