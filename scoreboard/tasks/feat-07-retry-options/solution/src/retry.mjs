const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function retry(fn, options = 3) {
  const opts = typeof options === "number" ? { retries: options } : options;
  const { retries = 3, delayMs = 0, factor = 2, onRetry, shouldRetry } = opts;
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastError = err;
      if (attempt === retries) break;
      if (shouldRetry && !shouldRetry(err)) break;
      if (onRetry) onRetry(err, attempt + 1);
      if (delayMs > 0) await sleep(delayMs * factor ** attempt);
    }
  }
  throw lastError;
}
