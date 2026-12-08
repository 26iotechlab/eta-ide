export function groupBy(items, keyFn) {
  const groups = {};
  for (const item of items) {
    groups[keyFn(item)] = [item];
  }
  return groups;
}
