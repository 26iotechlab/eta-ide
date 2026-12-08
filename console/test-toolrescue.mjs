// test-toolrescue.mjs: text tool calls from small models -> real calls. Old react() is copied here as the baseline.
import { rescueToolCall } from "./toolrescue.mjs";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL:", m); } };

function oldReact(text) { const f = text.match(/```(?:json)?\s*([\s\S]*?)```/); const b = f ? f[1] : text; const s = b.indexOf("{"), e = b.lastIndexOf("}"); if (s < 0 || e < 0) return null; let o; try { o = JSON.parse(b.slice(s, e + 1)); } catch { return null; } const n = o.tool || o.name || o.action; return (typeof n === "string" && n) ? { name: n, args: o.args || o.arguments || o.parameters || {} } : null; }

const cases = [
  ["bare json", '{"tool":"read_file","args":{"path":"a.py"}}', "read_file", { path: "a.py" }],
  ["fenced json", 'I will read it.\n```json\n{"name":"read_file","arguments":{"path":"a.py"}}\n```', "read_file", { path: "a.py" }],
  ["tool_call tags", '<tool_call>{"name":"grep","arguments":{"pattern":"x"}}</tool_call>', "grep", { pattern: "x" }],
  ["two calls in one reply", '{"name":"read_file","arguments":{"path":"a.py"}}\n{"name":"read_file","arguments":{"path":"b.py"}}', "read_file", { path: "a.py" }],
  ["trailing comma", '{"name":"grep","arguments":{"pattern":"x",},}', "grep", { pattern: "x" }],
  ["arguments as string", '{"name":"read_file","arguments":"{\\"path\\": \\"a.py\\"}"}', "read_file", { path: "a.py" }],
  ["openai shape", '{"function":{"name":"run","arguments":{"cmd":"ls"}}}', "run", { cmd: "ls" }],
  ["qwen xml", "<tool_call>\n<function=read_file>\n<parameter=path>\na.py\n</parameter>\n</function>\n</tool_call>", "read_file", { path: "a.py" }],
  ["qwen xml number+json", "<function=edit><parameter=line>12</parameter><parameter=items>[1,2]</parameter></function>", "edit", { line: 12, items: [1, 2] }],
  ["think tags first", '<think>maybe {"name":"wrong"} hmm</think>\n{"name":"read_file","args":{"path":"a.py"}}', "read_file", { path: "a.py" }],
  ["braces inside strings", '{"name":"write","args":{"text":"if (x) { y }"}}', "write", { text: "if (x) { y }" }],
  ["prose before and after", 'Sure! Here you go: {"name":"glob","args":{"pattern":"*.py"}} Let me know.', "glob", { pattern: "*.py" }],
];
let oldHit = 0, newHit = 0;
for (const [label, text, name, args] of cases) {
  const r = rescueToolCall(text);
  const good = r && r.name === name && JSON.stringify(r.args) === JSON.stringify(args);
  ok(good, `${label}: got ${JSON.stringify(r)}`);
  if (good) newHit++;
  const o = oldReact(text);
  if (o && o.name === name && JSON.stringify(o.args) === JSON.stringify(args)) oldHit++;
}
ok(rescueToolCall("Just some prose, no call.") === null, "prose only gives null");
ok(rescueToolCall("") === null && rescueToolCall(null) === null, "empty gives null");
ok(rescueToolCall('{"color":"red"}') === null, "json without a name gives null");
ok(rescueToolCall('{"name":"x","args":[1,2]}')?.args && Object.keys(rescueToolCall('{"name":"x","args":[1,2]}').args).length === 0, "array args become empty object");
console.log(`new reader: ${newHit}/${cases.length} shapes; old reader: ${oldHit}/${cases.length} shapes`);
ok(newHit > oldHit, "new reader reads more shapes than the old one");
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
