// A link that lists several places keeps writing to the trip it was saved in; opening another trip meanwhile never receives them.
// Run: node tests/link-other-trip.mjs   (demo mode in a temp copy; link reader and map lookup mocked and slow)
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-other-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const PORT = 9000 + Math.floor(Math.random() * 400);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
let fails = 0;
const ok = (c, msg) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); };
const w = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await chromium.launch();
try {
  const p = await (await b.newContext({ viewport: { width: 390, height: 900 } })).newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => {
    const u = r.request().url();
    if (/nominatim/.test(u)) { await w(900); return r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }); }
    if (/r\.jina\.ai/.test(u)) { await w(800); return r.fulfill({ status: 200, contentType: "text/plain", headers: { "access-control-allow-origin": "*" }, body: "Title: 4 places to eat in Rome\n\nMarkdown Content:\n\n## 1. Trattoria Da Enzo\nGood pasta.\n\n## 2. Pizzeria Ai Marmi\nPizza.\n\n## 3. Roscioli Salumeria\nDeli.\n\n## 4. Bonci Pizzarium\nSlices.\n" }); }
    return r.abort();
  });
  await p.goto(`http://127.0.0.1:${PORT}/`);
  await p.fill("#demoName", "A");
  await p.click("[data-action=signin]");
  await p.click("[data-action=newTrip]");
  await p.fill("[name=name]", "Rome");
  await p.fill("[name=destination]", "Rome");
  await p.fill("[name=startDate]", "2027-04-10");
  await p.fill("[name=numDays]", "3");
  await p.click("#modalForm button[value=ok]");
  await p.waitForSelector(".tab-body");
  const first = await p.evaluate(() => window.__tripCtx.S.tripId);
  await p.evaluate(() => { const S = window.__tripCtx.S; S.addOpen = true; window.__tripCtx.render(); const i = document.getElementById("linkInput"); i.value = "https://example.com/list-eat-rome"; document.querySelector("[data-action=addLink]").click(); });
  await p.waitForFunction(() => window.__tripCtx.S.items.some((i) => /Enzo/.test(i.title)), null, { timeout: 15000 });
  const other = await p.evaluate(async () => {
    const c = window.__tripCtx, S = c.S;
    const id = await S.store.createTrip({ name: "Goa", destination: "Goa", days: [{ id: "g1" }], members: [S.me.email], owner: S.me.email, memberNames: {}, extras: [] });
    c.openTrip(id);
    return id;
  });
  await w(8000);
  const inGoa = await p.evaluate(() => window.__tripCtx.S.items.map((i) => i.title));
  ok(inGoa.length === 0, "nothing from the Rome link lands in Goa: " + JSON.stringify(inGoa));
  await p.evaluate((id) => window.__tripCtx.openTrip(id), first);
  await w(600);
  const inRome = await p.evaluate(() => window.__tripCtx.S.items.map((i) => i.title));
  ok(inRome.length >= 1 && inRome.some((t) => /Enzo/.test(t)), "what was added before switching stays in Rome: " + JSON.stringify(inRome));
  ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
} finally { await b.close(); srv.kill(); }
console.log(fails ? `\n${fails} FAILED` : "\nAll link-other-trip checks passed");
process.exit(fails ? 1 : 0);
