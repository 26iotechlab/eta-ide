export async function mapAsync(items, fn) {
  const out = [];
  items.forEach(async (item) => {
    out.push(await fn(item));
  });
  return out;
}
