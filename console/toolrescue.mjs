// TOOLRESCUE (2026-12-04): turn a tool call that a small model wrote as plain TEXT into a real call.
// WHY: Mingbird (2-9B models) and little-coder both report that small models often write the call as text:
// a bare JSON object, JSON in a fence, <tool_call>{...}</tool_call>, Qwen's <function=name><parameter=k>v</parameter></function>,
// two calls in one reply, JSON with a trailing comma, or "arguments" written as a string. The old react() in agent.mjs read
// ONE blob from the first "{" to the last "}", so two calls in one reply or any XML shape was lost and the turn wasted.
// Pure function: no model call, no file access. Returns { name, args } or null. Only the FIRST call is returned (one step at a time).

const NAME_KEYS = ["tool", "name", "action", "function_name"];

function stripNoise(text) {
  return String(text || "").replace(/<think>[\s\S]*?<\/think>/gi, " ").replace(/<\/?think>/gi, " ");
}

function coerce(v) {
  const s = String(v).trim();
  if (/^(-?\d+(\.\d+)?|true|false|null)$/.test(s) || /^[\[{]/.test(s)) { try { return JSON.parse(s); } catch {} }
  return s;
}

// Qwen / Hermes XML shape: <function=name><parameter=key>value</parameter>...</function>
function fromXml(text) {
  const m = text.match(/<function=([\w.\-]+)>([\s\S]*?)(?:<\/function>|$)/i);
  if (!m) return null;
  const args = {};
  const re = /<parameter=([\w.\-]+)>([\s\S]*?)<\/parameter>/gi;
  let p;
  while ((p = re.exec(m[2]))) args[p[1]] = coerce(p[2].replace(/^\n+|\n+$/g, ""));
  return { name: m[1], args };
}

// all balanced {...} blocks, string-aware, in order of appearance
function jsonBlocks(text) {
  const out = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== "{") continue;
    let depth = 0, inStr = false, esc = false, quote = "";
    for (let k = i; k < text.length; k++) {
      const c = text[k];
      if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === quote) inStr = false; continue; }
      if (c === '"' || c === "'") { inStr = true; quote = c; continue; }
      if (c === "{") depth++;
      else if (c === "}") { depth--; if (depth === 0) { out.push(text.slice(i, k + 1)); i = k; break; } }
    }
  }
  return out;
}

function parseLoose(s) {
  try { return JSON.parse(s); } catch {}
  const noComma = s.replace(/,\s*([}\]])/g, "$1");
  try { return JSON.parse(noComma); } catch {}
  if (!/"/.test(noComma)) { try { return JSON.parse(noComma.replace(/'/g, '"')); } catch {} }
  return null;
}

function toCall(o) {
  if (!o || typeof o !== "object" || Array.isArray(o)) return null;
  // OpenAI shape: { "function": { "name": ..., "arguments": ... } }
  if (o.function && typeof o.function === "object") o = o.function;
  let name = "";
  for (const k of NAME_KEYS) if (typeof o[k] === "string" && o[k]) { name = o[k]; break; }
  if (!name) return null;
  let args = o.args ?? o.arguments ?? o.parameters ?? o.input ?? {};
  if (typeof args === "string") args = parseLoose(args) || {};
  if (!args || typeof args !== "object" || Array.isArray(args)) args = {};
  return { name, args };
}

export function rescueToolCall(text) {
  const t = stripNoise(text);
  if (!t.trim()) return null;
  const x = fromXml(t);
  const xi = x ? t.search(/<function=/i) : -1;
  let best = null, bestAt = Infinity;
  for (const b of jsonBlocks(t)) {
    const o = parseLoose(b);
    const c = toCall(o);
    if (c) { best = c; bestAt = t.indexOf(b); break; }
  }
  if (x && (!best || xi < bestAt)) return x;
  return best;
}
