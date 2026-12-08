export function parseArgs(argv) {
  const out = { _: [] };
  let rest = false;
  for (const arg of argv) {
    if (rest) { out._.push(arg); continue; }
    if (arg === "--") { rest = true; continue; }
    if (arg.startsWith("--no-") && arg.length > 5 && !arg.includes("=")) {
      out[arg.slice(5)] = false;
      continue;
    }
    if (arg.startsWith("--")) {
      const eq = arg.indexOf("=");
      if (eq === -1) out[arg.slice(2)] = true;
      else out[arg.slice(2, eq)] = arg.slice(eq + 1);
      continue;
    }
    if (/^-[A-Za-z]+$/.test(arg)) {
      for (const ch of arg.slice(1)) out[ch] = true;
      continue;
    }
    out._.push(arg);
  }
  return out;
}
