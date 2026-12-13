// bridgeGuard.ts — SECURITY 2026-12-13. Pure checks for the extension's local language bridge (port 8714).
// Before: the bridge answered ANY caller. A website the user visited could send it a plain POST (browsers send
// "text/plain" POSTs to other addresses without asking) and make it rename symbols and save every file, or replace an
// open file's unsaved edits with the disk copy. Now only the engine passes: it knows the session secret, sends JSON,
// and, being a program and not a page, sends no Origin or Sec-Fetch-Site header.
import { timingSafeEqual } from "crypto";

export type BridgeRequest = { method?: string; url?: string; headers: Record<string, string | string[] | undefined> };

// Returns "" when the request may be served, else a short reason.
export function bridgeDenied(req: BridgeRequest, token: string, port: number): string {
  if (req.method !== "POST" || !String(req.url || "").startsWith("/lsp")) return "route";
  const h = req.headers || {};
  const host = String(h["host"] || "").toLowerCase();
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return "host";        // blocks DNS rebinding
  // any web page sends Origin on a POST and Sec-Fetch-Site. (Not Sec-Fetch-Mode: Node's own fetch, used by the engine, sends it too.)
  if (h["origin"] !== undefined || h["sec-fetch-site"] !== undefined) return "browser";
  if (!/^application\/json\b/i.test(String(h["content-type"] || ""))) return "type";       // a page cannot send JSON without asking first
  if (!token) return "secret";
  const got = Buffer.from(String(h["x-eta-token"] || "")), want = Buffer.from(token);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return "secret";
  return "";
}
