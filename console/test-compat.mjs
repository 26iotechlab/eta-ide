// Test: Eta picks the engine built for older processors (no AVX2) only when the processor clearly lacks AVX2. No model
// needed. 2026-12-09.
import path from "path";
import { lacksV3, cpuHasAvx2, compatEnginePath } from "./colibri.mjs";
let pass = 0, fail = 0;
const ok = (c, n, g = "") => { c ? pass++ : fail++; console.log(`  ${c ? "PASS" : "FAIL"}  ${n}${c ? "" : `  (got ${JSON.stringify(g)})`}`); };

const haswell = "fpu vme de pse tsc msr pae mce cx8 apic sse sse2 ssse3 fma cx16 sse4_1 sse4_2 movbe popcnt avx f16c rdrand avx2 bmi1 bmi2";
const sandy = "fpu vme de pse tsc msr pae mce cx8 apic sse sse2 ssse3 cx16 sse4_1 sse4_2 popcnt aes xsave avx";
const celeronN = "fpu vme de pse tsc msr pae mce cx8 apic sse sse2 ssse3 cx16 sse4_1 sse4_2 movbe popcnt aes rdrand";
ok(lacksV3(haswell) === false, "a processor with AVX2, FMA, BMI2 and MOVBE: the normal engine");
ok(lacksV3(sandy) === true, "Sandy Bridge (AVX but no AVX2): the older-processor engine");
ok(lacksV3(celeronN) === true, "a Celeron N (no AVX at all): the older-processor engine");
ok(lacksV3("") === null && lacksV3(null) === null, "no flags readable: unknown");

const dir = path.join("X:", "engine"), yes = () => true, no = () => false;
ok(compatEnginePath(dir, true, {}, yes) === null, "AVX2 present: never the older-processor engine");
ok(compatEnginePath(dir, null, {}, yes) === null, "cannot tell: keep the normal engine (today's behaviour)");
ok(/qwen36-compat/.test(compatEnginePath(dir, false, {}, yes) || ""), "no AVX2 and the file is there: the older-processor engine");
ok(compatEnginePath(dir, false, {}, no) === null, "no AVX2 but the file is missing: nothing (the caller says so)");
ok(/qwen36-compat/.test(compatEnginePath(dir, true, { ETA_ENGINE_COMPAT: "1" }, yes) || ""), "ETA_ENGINE_COMPAT=1 forces it (for testing)");
ok(compatEnginePath(dir, false, { ETA_ENGINE_COMPAT: "0" }, yes) === null, "ETA_ENGINE_COMPAT=0 forbids it");

const t0 = Date.now(), live = cpuHasAvx2();
console.log(`  live: this PC's processor has AVX2: ${live} (${Date.now() - t0} ms)`);
ok(live === true || live === false || process.arch !== "x64", "the live check gives a clear answer on this PC", live);
console.log(`\n========== ${pass} passed, ${fail} failed ==========`);
process.exit(fail ? 1 : 0);
