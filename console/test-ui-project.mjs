// Test: the panel's "Project" tab (blocked commands + memory) and the expected speed on the first-start screen (2026-12-22).
// NO model, NO GPU, NO internet. Own engine on port 8892 with a temp home folder, one headless browser.
// Run: node test-ui-project.mjs      (ETA_SHOTS=<folder> also saves screenshots)
import fs from "fs"; import os from "os"; import path from "path"; import { spawn } from "child_process"; import { fileURLToPath } from "url";
import { fitFor, recommendFor } from "./host.mjs";
const here = path.dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
const ok = (c, n, g) => { c ? pass++ : fail++; console.log(`  ${c ? "PASS" : "FAIL"}  ${n}${c ? "" : " (got " + JSON.stringify(g)?.slice(0, 500) + ")"}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T = fs.mkdtempSync(path.join(os.tmpdir(), "eta-proj-")), HOME = path.join(T, "home"), ws = path.join(T, "ws");
fs.mkdirSync(HOME); fs.mkdirSync(path.join(ws, ".eta", "brain"), { recursive: true });
const RULES = path.join(ws, ".eta", "commands.json"), BRAIN = path.join(ws, ".eta", "brain");
const EVIL = '<img src=x onerror="window.__xss=1">';
fs.writeFileSync(RULES, JSON.stringify({ deny: ["git push", EVIL], allow: ["rmdir /s /q old", EVIL + "2"] }));
fs.writeFileSync(path.join(BRAIN, "notes.md"), "Tests run with npm test.\n" + EVIL);
fs.writeFileSync(path.join(BRAIN, "long.md"), "x".repeat(70000) + "END");
const readRules = () => JSON.parse(fs.readFileSync(RULES, "utf8"));

// ---- 1. the speed text a user sees before the download
const noCard = { ramGB: 8, diskFreeGB: 200 }, card = { gpu: { vendor: "nvidia", name: "RTX", vramGB: 12 }, ramGB: 16, diskFreeGB: 200 };
const f1 = fitFor(noCard, recommendFor(noCard, undefined, false)), f2 = fitFor(card, recommendFor(card, undefined, false));
ok(f1.slow === true && /2 to 3 tokens per second/.test(f1.text), "no graphics card: marked slow, with the measured speed", f1);
ok(!f2.slow, "with a 12 GB card: not marked slow", f2);

const PORT = "8892", BASE = "http://127.0.0.1:" + PORT; let child = null, br = null;
try {
  child = spawn(process.execPath, ["server.mjs"], { cwd: here, env: { ...process.env, PORT, USERPROFILE: HOME, HOME, ETA_TOKEN: "", ETA_AUTO_APPROVE: "", ETA_MODELS_DIR: path.join(T, "models") }, stdio: "ignore", windowsHide: true });
  let up = false; for (let i = 0; i < 80 && !up; i++) { await sleep(500); up = await fetch(BASE + "/api/health").then((r) => r.ok, () => false); }
  ok(up, "the model-less engine started");
  const hwr = await (await fetch(BASE + "/api/hardware")).json();
  ok(!hwr.recommendation || !!hwr.recommendation.fit?.text, "/api/hardware sends the expected speed with the recommendation", hwr.recommendation);

  let pw = null; try { pw = await import("playwright-core"); } catch {}
  const exe = [process.env.CHROME_PATH, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "/usr/bin/google-chrome", "/usr/bin/chromium"].filter(Boolean).find((p) => fs.existsSync(p));
  if (!pw || !exe) console.log("  (browser part skipped: no playwright-core or no local browser)");
  else {
    br = await pw.chromium.launch({ executablePath: exe, headless: true });
    const pg = await br.newPage({ viewport: { width: 420, height: 800 } }); const errs = []; pg.on("pageerror", (e) => errs.push(String(e)));
    const shot = async (n) => { if (process.env.ETA_SHOTS) await pg.screenshot({ path: path.join(process.env.ETA_SHOTS, n + ".png") }); };
    const txt = (s) => pg.evaluate((q) => document.querySelector(q)?.textContent ?? null, s);
    const yes = () => pg.evaluate(() => { const b = [...document.querySelectorAll("button")].filter((x) => x.offsetParent && /^(Remove|Delete)$/.test(x.textContent.trim())).pop(); b?.click(); return !!b; });
    await pg.goto(BASE + "/?embed=1", { waitUntil: "domcontentloaded" }); await sleep(1500);

    // ---- 2. first-start screen
    const sp = await pg.evaluate((f) => { const d = document.createElement("div"); d.innerHTML = recoSpeedHtml(f.slow) + "|" + recoSpeedHtml(f.fast) + "|" + recoSpeedHtml(null) + recoSpeedHtml({ text: "<b id=zz>x</b>" }); return { t: d.textContent, z: !!d.querySelector("#zz") }; }, { slow: f1, fast: f2 });
    const [a, b] = sp.t.split("|");
    ok(/Expected speed/.test(a) && /30 minutes or more/.test(a) && /gets your code and files/.test(a), "slow PC: speed, waiting time and the privacy note are shown", a);
    ok(/Expected speed/.test(b) && !/30 minutes/.test(b), "fast PC: speed only, no warning", b);
    ok(!sp.z, "the speed text is escaped");
    if (hwr.recommendation) { await pg.waitForSelector("#cn-reco-speed", { state: "attached", timeout: 15000 }).catch(() => {}); ok(/Expected speed/.test(await txt("#cn-reco-speed") || ""), "the real first-start card contains it", await txt("#cn-reco-body")); }

    // ---- 3. Project tab
    await pg.evaluate(() => { WS = ""; custOpen("proj"); }); await sleep(500);
    ok(/Open a folder first/.test(await txt("#cproj")), "no folder open: a plain message", await txt("#cproj"));
    await pg.evaluate((w) => { WS = w; custOpen("proj"); }, ws); await pg.waitForSelector("#pDeny");
    ok(await pg.evaluate(() => document.getElementById("clist").hidden && document.getElementById("cmodels").hidden && document.querySelector("#cust .cact").hidden && !document.getElementById("cproj").hidden), "only the Project screen shows");
    ok(await pg.inputValue("#pDeny") === "git push\n" + EVIL, "the saved blocked commands are listed", await pg.inputValue("#pDeny"));
    ok(await pg.evaluate(() => !document.querySelector("#cproj img") && !window.__xss), "text from project files is escaped (rules, notes)");
    await shot("project-420");
    ok(await pg.evaluate(() => new Set([...document.querySelectorAll("#cust .ctabs button")].map((b) => Math.round(b.getBoundingClientRect().top))).size === 1), "420 px wide: all five tabs are on one line");
    await pg.setViewportSize({ width: 320, height: 800 }); await sleep(200); await shot("project-320");
    const wide = await pg.evaluate(() => { const c = document.getElementById("cust"); return { c: c.scrollWidth - c.clientWidth, tabs: [...document.querySelectorAll("#cust .ctabs button, #custx")].every((x) => { const r = x.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }) }; });
    ok(wide.c <= 0 && wide.tabs, "320 px wide: all tabs fit, no sideways scroll", wide); await pg.setViewportSize({ width: 420, height: 800 });

    await pg.fill("#pDeny", "  git push \n\nnpm publish\n"); await pg.click("#pSave"); await sleep(400);
    ok(JSON.stringify(readRules().deny) === '["git push","npm publish"]' && readRules().allow.length === 2, "Save writes the blocked commands and keeps the other list", readRules());
    ok(/will not run these 2 commands/.test(await txt("#pMsg")), "and says what it did", await txt("#pMsg"));
    ok(/list is off/.test(await txt("#pAllowOff") || ""), "the 'fewer checks' list is off until confirmed");
    fs.writeFileSync(RULES, JSON.stringify({ ...readRules(), allow: [...readRules().allow, "git reset --hard"] }));
    await pg.click("#pConfirm"); await sleep(400); ok(await pg.evaluate(() => { const b = [...document.querySelectorAll("button")].filter((x) => x.offsetParent && x.textContent.trim() === "OK").pop(); b?.click(); return !!b; }), "a list that changed while the user looked is not confirmed"); await sleep(500);
    ok(await txt("#pAllowOff") !== null && await pg.evaluate(() => document.querySelectorAll("[data-allow]").length) === 3, "the new list is shown and still off");
    await pg.click("#pConfirm"); await sleep(600); ok(await txt("#pAllowOn") !== null, "after the user confirms, it is on");
    await pg.click('[data-allow="2"]'); await sleep(300); await yes(); await sleep(600); ok(await txt("#pAllowOn") !== null, "removing one entry keeps the rest on");
    await pg.click('[data-allow="1"]'); await sleep(300); ok(await yes(), "removing a 'fewer checks' command asks first"); await sleep(600);
    ok(readRules().allow.join() === "rmdir /s /q old" && readRules().deny.length === 2, "only that command is removed", readRules());

    // BUG-031 (found in the real window): a late second load erased what the user was typing
    await pg.fill("#pDeny", "git push\nnpm publish\ntyped by me"); await pg.evaluate(() => custLoad()); await sleep(700);
    ok(/typed by me/.test(await pg.inputValue("#pDeny")), "a reload does not erase typed text (blocked commands)", await pg.inputValue("#pDeny"));
    await pg.fill("#pDeny", "git push\nnpm publish"); await pg.click("#pSave"); await sleep(400);
    await pg.evaluate(() => { [...document.querySelectorAll("#cproj .crow")].find((r) => r.querySelector(".nm").textContent === "notes.md").querySelector("[data-mem]").click(); });
    await pg.fill("#pMemText", "half written"); await pg.evaluate(() => custLoad()); await sleep(700);
    ok(await pg.evaluate(() => document.getElementById("pMemText")?.value) === "half written", "a reload does not close a note that is being edited"); await pg.click("#pMemClose");
    // BUG-031, second cause (installed 1.2.2, 2026-12-22): the late load redrew the box, so the cursor left it and the rest of the typing was lost
    await pg.click("#pDeny"); await pg.keyboard.press("Control+A"); await pg.keyboard.type("docker "); await pg.evaluate(() => custLoad()); await sleep(700); await pg.keyboard.type("push");
    ok(await pg.inputValue("#pDeny") === "docker push", "typing goes on in the box while the tab loads again", await pg.inputValue("#pDeny"));
    await pg.fill("#pDeny", "git push\nnpm publish"); await pg.click("#pSave"); await sleep(400);
    await pg.click("#pDeny"); await pg.evaluate(() => custLoad()); await sleep(700);
    ok(await pg.evaluate(() => document.activeElement?.id) === "pDeny", "the cursor stays in the box before the first letter is typed");
    await pg.fill("#pDeny", "git push\nnpm publish\nkeep me"); await pg.route("**/api/command-rules*", (r) => r.abort()); await pg.evaluate(() => custLoad()); await sleep(700); await pg.unroute("**/api/command-rules*");
    ok(/keep me/.test(await pg.evaluate(() => document.getElementById("pDeny")?.value || "")), "a failed reload does not throw away typed text");
    await pg.evaluate(() => { document.activeElement?.blur(); const t = document.getElementById("pDeny"); if (t) t.value = t.defaultValue; }); fs.writeFileSync(path.join(BRAIN, "late.md"), "came later"); await pg.evaluate(() => custLoad()); await sleep(700);
    ok(/late\.md/.test(await txt("#cproj")), "when nobody is typing, a reload still shows new notes"); fs.rmSync(path.join(BRAIN, "late.md")); await pg.evaluate(() => custLoad()); await sleep(700);
    // memory
    const mem = (n, sel) => pg.evaluate(([f, s]) => { const row = [...document.querySelectorAll("#cproj .crow")].find((r) => r.querySelector(".nm").textContent === f); const b = row?.querySelector(s); b?.click(); return b?.textContent; }, [n, sel]);
    await mem("notes.md", "[data-mem]"); await pg.fill("#pMemText", "   "); await pg.click("#pMemSave"); await sleep(300);
    ok(fs.existsSync(path.join(BRAIN, "notes.md")) && /empty/.test(await txt("#pMemMsg")), "saving an empty note does not delete it", await txt("#pMemMsg"));
    await pg.fill("#pMemText", "Use npm test."); await pg.click("#pMemSave"); await sleep(500);
    ok(fs.readFileSync(path.join(BRAIN, "notes.md"), "utf8") === "Use npm test.", "an edited note is saved");
    ok(await mem("long.md", "[data-mem]") === "View" && await pg.evaluate(() => document.getElementById("pMemText").readOnly && !document.getElementById("pMemSave")), "a very long note can only be viewed");
    ok(fs.readFileSync(path.join(BRAIN, "long.md"), "utf8").endsWith("END"), "and it is not cut");
    await mem("notes.md", "[data-forget]"); await sleep(300); ok(fs.existsSync(path.join(BRAIN, "notes.md")), "delete waits for the answer"); await yes(); await sleep(600);
    ok(!fs.existsSync(path.join(BRAIN, "notes.md")) && fs.existsSync(path.join(BRAIN, "long.md")), "after Delete only that note is gone");

    // damaged file
    fs.writeFileSync(RULES, '{ "deny": ["git push" "x"] }'); await pg.evaluate(() => projLoad()); await sleep(500);
    ok(/cannot be read/.test(await txt("#pBroken") || ""), "a damaged rules file is said plainly", await txt("#cproj")); await shot("project-broken");
    await pg.fill("#pDeny", "git push"); await pg.click("#pSave"); await sleep(400);
    ok(readRules().deny.join() === "git push" && await txt("#pBroken") === null, "saving repairs it and the warning goes away");

    // the other tabs still work
    await pg.click('#cust .ctabs [data-t="models"]'); await sleep(800);
    ok(await pg.evaluate(() => document.getElementById("cproj").hidden && !document.getElementById("cmodels").hidden && !!document.querySelector("#cmodels .mrow")), "Models tab still works");
    await pg.click('#cust .ctabs [data-t="skill"]'); await sleep(500);
    ok(await pg.evaluate(() => document.getElementById("cproj").hidden && !document.getElementById("clist").hidden && !!document.querySelector("#clist .crow")), "Skills tab still works");
    ok(!errs.length, "no page errors", errs);
  }
} catch (e) { ok(false, "the test ran to the end", String(e?.stack || e)); }
finally { try { await br?.close(); } catch {} try { child?.kill(); } catch {} await sleep(400); try { fs.rmSync(T, { recursive: true, force: true }); } catch {} }
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
