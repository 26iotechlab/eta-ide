export async function mapAsync(items, fn) {
  return Promise.all(items.map((item) => fn(item)));
}
