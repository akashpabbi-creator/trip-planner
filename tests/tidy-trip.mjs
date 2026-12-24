// Tidy the Trip screen (review job 2): three blocks, cover and dates on top, Kit retired (Notes, Drive folder and To-dos have their own
// screens), Pace / Getting around / Finish by gone, no rule-based Apply buttons. Run: node tests/tidy-trip.mjs
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-tidytrip-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const PORT = 8790 + Math.floor(Math.random() * 100);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
const LEAF = "/tmp/claude-0/fbt/node_modules/leaflet/dist/";
if (!existsSync(LEAF + "leaflet.js")) {
  console.error(`tests/fixpack.mjs needs Leaflet in ${LEAF}\nInstall it with:  mkdir -p /tmp/claude-0/fbt && cd /tmp/claude-0/fbt && npm i leaflet@1.9.4`);
  srv.kill();
  process.exit(1);
}
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGN48e4RAAV6ArmMu8CWAAAAAElFTkSuQmCC", "base64");
let fails = 0;
const ok = (c, msg) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); };
const b = await chromium.launch();
const errors = [];

async function newPage(viewport, { mobile = viewport.width < 700, scheme = "light" } = {}) {
  const c = await b.newContext({ viewport, isMobile: mobile, hasTouch: mobile, colorScheme: scheme, locale: "en-IN", timezoneId: "Asia/Kolkata" });
  const p = await c.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 200, contentType: "text/plain", body: "" }));
  await p.route("https://unpkg.com/leaflet@1.9.4/dist/**", (r) => {
    const f = LEAF + new URL(r.request().url()).pathname.split("/dist/")[1];
    return existsSync(f) ? r.fulfill({ status: 200, contentType: f.endsWith(".css") ? "text/css" : f.endsWith(".png") ? "image/png" : "application/javascript", body: readFileSync(f) }) : r.fulfill({ status: 404, body: "" });
  });
  await p.route("https://tile.openstreetmap.org/**", (r) => r.fulfill({ status: 200, contentType: "image/png", body: PNG }));
  await p.goto(`http://127.0.0.1:${PORT}/`);
  await p.fill("#demoName", "Akash");
  await p.click("[data-action=signin]");
  await p.click("[data-action=newTrip]");
  await p.fill("[name=name]", "Italy");
  await p.fill("[name=destination]", "Italy");
  await p.fill("[name=numDays]", "5");
  await p.fill("[name=startDate]", "2026-12-30").catch(() => {});
  await p.click("#modalForm button[value=ok]");
  await p.waitForSelector(".tab-body");
  await p.evaluate(async () => {
    const c = window.__tripCtx, S = c.S;
    await S.store.updateTrip(S.tripId, { budget: 300000, members: [S.me.email, "sanj@example.com"], currency: "INR",
      bookings: [{ id: "b1", kind: "flight", title: "IndiGo 6E-123", from: "BOM", to: "FCO", start: "2026-12-30T06:30", end: "2026-12-30T11:00", ref: "QX7K2P", cost: 42000, currency: "INR" }, { id: "b2", kind: "hotel", title: "Hotel Roma", start: "2026-12-30T14:00", end: "2027-01-02T11:00", ref: "HR-889", address: "Via Veneto 1" }],
      weather: { kind: "typical", tz: "Europe/Rome", for: "x", days: Array.from({ length: 5 }, (_, i) => ({ icon: "☁️", max: 10 + (i % 3), min: i % 4, rainPct: 10 })) } });
    const d = S.trip.days;
    const add = (dayIdx, order, x) => S.store.addItem(S.tripId, { description: "", image: "", siteName: "", location: "Rome", url: "", category: "sight", durationMin: 90, cost: 0, mustDo: false, addedBy: S.me.email, addedByName: "Akash", addedAt: Date.now() - 3600e3, dayId: dayIdx == null ? null : d[dayIdx].id, order, time: "", lat: 41.9 + order / 50, lng: 12.5 + order / 50, ...x });
    await add(0, 1, { title: "St. Peter's Basilica", time: "09:00", mustDo: true });
    await add(0, 2, { title: "Pizzarium Bonci", category: "food", cost: 1800, veg: "good", travel: { mode: "walk", minutes: 17 } });
    await add(0, 3, { title: "Trastevere evening walk with a very long name that must not push the map list wider than the phone", category: "activity", travel: { mode: "taxi", minutes: 12, cost: 900 } });
    await add(1, 1, { title: "Colosseum & Roman Forum", cost: 5200, time: "08:30" });
    await add(null, 1, { title: "Trevi Fountain at night" });
    c.render();
  });
  await p.waitForTimeout(400);
  return p;
}
const tab = async (p, id) => { await p.evaluate((id) => { const c = window.__tripCtx; c.S.tab = id; c.render(); }, id); await p.waitForTimeout(300); };
try {
  const p = await newPage({ width: 390, height: 800 });
  await p.evaluate(() => { const c = window.__tripCtx; c.S.aiUser = true; });
  await tab(p, "trip");
  const hub = await p.evaluate(() => ({
    blocks: [...document.querySelectorAll(".hub-block")].map((e) => e.textContent.trim()),
    rows: [...document.querySelectorAll(".hub-list .hub-row")].map((e) => e.querySelector("b").textContent),
    cover: !!document.querySelector(".hub-head .tcover"), edit: !!document.querySelector(".hub-head [data-action=editTrip]"),
    first: document.querySelector(".hub").firstElementChild.className, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
    kit: !!document.querySelector("[data-tab=kit]"),
  }));
  ok(hub.blocks.join("|") === "Before you go|Share and keep|Checks and settings", "three blocks: " + hub.blocks);
  ok(hub.cover && hub.edit && hub.first === "hub-head", "cover and dates sit at the top");
  ok(!hub.kit && !hub.rows.includes("Kit"), "no Kit row");
  ok(["Notes", "Drive folder", "To book and to do", "Packing"].every((r) => hub.rows.includes(r)), "Notes, Drive folder, To-dos and Packing have rows: " + hub.rows);
  ok(hub.sw <= hub.cw, "no horizontal scroll");
  // each row opens its own screen
  for (const [tabId, sel] of [["notes", "#kit-notes"], ["drive", "#drive-folder"], ["tobook", "#kit-todo"], ["packing", "#kit-pack"]]) {
    await p.click(`.hub-list [data-tab=${tabId}]`);
    await p.waitForSelector(sel);
    ok(true, `${tabId} opens ${sel}`);
    if (tabId === "tobook") ok(!(await p.$("#kit-pack")), "to-dos screen has no packing list");
    await tab(p, "trip");
  }
  // old links
  await p.evaluate(() => { location.hash = `#trip=${window.__tripCtx.S.tripId}&tab=kit`; });
  await p.waitForFunction(() => window.__tripCtx.S.tab === "tobook", null, { timeout: 4000 }).catch(() => {});
  ok(await p.evaluate(() => window.__tripCtx.S.tab === "tobook"), "an old tab=kit link lands on To book and to do");
  // settings
  await tab(p, "settings");
  ok(!(await p.$("[data-pref]")) && !(await p.$("#trip-settings")) && !!(await p.$("#trip-details")), "Settings: no Pace, Getting around or Finish by");
  // things to check
  await tab(p, "trip");
  await p.click("[data-action=ask]");
  await p.waitForSelector(".ask-screen .sug");
  ok(!(await p.$("[data-action=applySug], [data-action=applyAll]")), "Things to check has no Apply buttons");
  ok(!!(await p.$(".ask-screen [data-action=dismissSug]")), "Dismiss stays");
  // to-dos still add and tick on the new screen
  await p.click("[data-action=askClose]");
  await tab(p, "tobook");
  await p.fill("#kAdd-todo", "Renew passport");
  await p.click("[data-action=kAdd][data-id=todo]");
  await p.waitForSelector("#kit-todo .k-row");
  ok(/Renew passport/.test(await p.textContent("#kit-todo")), "a to-do can be added on To book and to do");
  // friend without Drive: no Drive row
  await p.evaluate(() => { window.__tripCtx.S.aiUser = false; window.__tripCtx.render(); });
  await tab(p, "trip");
  ok(!(await p.$(".hub-list [data-tab=drive]")), "no Drive row for a friend when no folder is set");
  const sw = readFileSync(join(dir, "sw.js"), "utf8");
  ok(/const CACHE = "trips-shell-v80"/.test(sw), "CACHE is trips-shell-v80");
} catch (e) {
  fails++;
  console.log("  FAIL exception:", e.stack || e.message);
}
ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
await b.close();
srv.kill();
console.log(fails ? `\n${fails} failure(s)` : "\nAll Trip-screen checks passed");
process.exit(fails ? 1 : 0);
