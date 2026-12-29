// Back button and tap-outside: every dialog, the search overlay, the map pin popup, Trip sub-pages and the Home account menu get one
// history entry, so Back closes just that and stays in the app. Outside taps close untouched dialogs but never lose typed text.
// Each check starts from a fresh page (Home, open the trip, go to the tab) so the history is realistic. Run: node tests/back-and-tapout.mjs
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-backtap-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const PORT = 8890 + Math.floor(Math.random() * 100);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
const LEAF = "/tmp/claude-0/fbt/node_modules/leaflet/dist/";
if (!existsSync(LEAF + "leaflet.js")) {
  console.error(`needs Leaflet in ${LEAF}\nInstall: mkdir -p /tmp/claude-0/fbt && cd /tmp/claude-0/fbt && npm i leaflet@1.9.4`);
  srv.kill();
  process.exit(1);
}
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGN48e4RAAV6ArmMu8CWAAAAAElFTkSuQmCC", "base64");
let fails = 0;
const ok = (c, msg) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); };
const b = await chromium.launch();
const errors = [];
const wait = (p, ms = 500) => p.waitForTimeout(ms);

// A fresh browser context and page: sign in, create + seed a trip, go Home, then open the trip from its card (real history).
async function fresh(mobile = true) {
  const viewport = mobile ? { width: 390, height: 780 } : { width: 1280, height: 800 };
  const c = await b.newContext({ viewport, isMobile: mobile, hasTouch: mobile, locale: "en-IN", timezoneId: "Asia/Kolkata" });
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
  await p.fill("[name=numDays]", "3");
  await p.fill("[name=startDate]", "2026-12-30").catch(() => {});
  await p.click("#modalForm button[value=ok]");
  await p.waitForSelector(".tab-body");
  await p.evaluate(async () => {
    const c = window.__tripCtx, S = c.S;
    await S.store.updateTrip(S.tripId, { members: [S.me.email, "sanj@example.com"], currency: "INR" });
    S.aiUser = true; // shows the Gemini and Claude row
    const d = S.trip.days;
    await S.store.addItem(S.tripId, { description: "", image: "", siteName: "", location: "Rome", url: "", category: "sight", durationMin: 90, cost: 0, mustDo: false, addedBy: S.me.email, addedByName: "Akash", addedAt: Date.now() - 3600e3, dayId: d[0].id, order: 1, time: "09:00", lat: 41.9, lng: 12.5, title: "St. Peter's Basilica" });
    await S.store.addItem(S.tripId, { description: "", image: "", siteName: "", location: "Rome", url: "", category: "idea", durationMin: 60, cost: 0, mustDo: false, addedBy: S.me.email, addedByName: "Akash", addedAt: Date.now() - 3600e3, dayId: null, order: 1, title: "Trevi Fountain" });
    c.render();
  });
  await wait(p, 300);
  await p.click("[data-action=home]"); // back to Home
  await wait(p, 600);
  await p.click("[data-action=open]"); // open the trip from its card
  await p.waitForSelector(".tab-body");
  await wait(p, 300);
  return p;
}
const goTab = async (p, id) => { await p.locator(`[data-action=tab][data-tab=${id}]:visible`).first().click(); await wait(p, 400); };
const back = async (p) => { await p.evaluate(() => history.back()); await wait(p, 700); };
const inTrip = (p) => p.evaluate(() => !!document.querySelector(".trip") && /#trip=/.test(location.hash));
const tabNow = (p) => p.evaluate(() => window.__tripCtx.S.tab);
const modalOpen = (p) => p.evaluate(() => document.getElementById("modal").open);
// A point on the dialog backdrop (outside the dialog box).
const tapOutside = async (p) => {
  const r = await p.evaluate(() => { const b = document.querySelector("#modal > *, #modal form")?.getBoundingClientRect() || { top: 300, left: 100 }; const w = innerWidth, h = innerHeight; return { x: Math.max(2, Math.min(w - 2, b.left - 6)), y: b.top > 12 ? b.top / 2 : h - 4 }; });
  await p.mouse.click(r.x < 4 ? 3 : r.x, r.y);
  await wait(p, 500);
};

try {
  /* A1: dialogs opened by modules */
  for (const [label, prep, trigger] of [
    ["Add booking", (p) => goTab(p, "docs").catch(() => {}), "[data-action=bkNew]"],
    ["Add from an email", null, "[data-action=bkEmail]"],
    ["Gemini and Claude (connector)", (p) => goTab(p, "trip"), "[data-action=connectorOpen]"],
  ]) {
    const p = await fresh();
    if (label === "Add booking" || label.startsWith("Add from")) {
      await goTab(p, "trip");
      await p.locator("[data-action=tab][data-tab=docs]:visible").first().click();
      await wait(p, 400);
    } else await goTab(p, "trip");
    await p.click(trigger);
    await wait(p, 500);
    ok(await modalOpen(p), `${label}: dialog opens`);
    await back(p);
    ok(!(await modalOpen(p)), `${label}: Back closes the dialog`);
    ok(await inTrip(p), `${label}: Back stays in the trip`);
    await p.context().close();
  }

  /* A2: search overlay */
  {
    const p = await fresh();
    await p.click("[data-action=search]");
    await wait(p, 300);
    ok(await p.locator(".srch-ov").count() === 1, "search opens");
    await back(p);
    ok(await p.locator(".srch-ov").count() === 0, "search: Back closes the overlay");
    ok(await inTrip(p), "search: Back stays in the trip");
    // closing with the Close button hands the history entry back, so the next Back still leaves normally
    await p.click("[data-action=search]"); await wait(p, 300);
    await p.click("[data-action=searchClose]"); await wait(p, 500);
    ok(await inTrip(p), "search: Close button stays in the trip");
    await back(p);
    ok(!(await inTrip(p)), "search: after Close, Back leaves the trip for Home (no stray entry)");
    await p.context().close();
  }

  /* A3: map pin popup */
  for (const how of ["back", "outside"]) {
    const p = await fresh();
    await goTab(p, "map");
    await p.waitForSelector(".leaflet-marker-icon", { timeout: 8000 }).catch(() => {});
    await wait(p, 600);
    await p.evaluate(() => document.querySelector(".mp-pin")?.closest(".leaflet-marker-icon")?.click());
    await wait(p, 500);
    const open = () => p.locator(".leaflet-popup").count();
    ok((await open()) === 1, `map (${how}): pin popup opens`);
    if (how === "back") await back(p);
    else { await p.evaluate(() => window.scrollTo(0, 0)); await p.mouse.click(5, 5); await wait(p, 500); }
    ok((await open()) === 0, `map (${how}): popup closes`);
    ok(await inTrip(p), `map (${how}): still in the trip`);
    await p.context().close();
  }

  /* A4: Trip sub-page */
  for (const sub of ["docs", "tobook", "packing", "budget", "notes"]) {
    const p = await fresh();
    await goTab(p, "trip");
    await p.locator(`[data-action=tab][data-tab=${sub}]:visible`).first().click();
    await wait(p, 400);
    ok((await tabNow(p)) === sub, `${sub}: sub-page opens from the hub`);
    await back(p);
    ok((await tabNow(p)) === "trip" && (await inTrip(p)), `${sub}: Back returns to the Trip hub, still in the trip`);
    await back(p);
    ok(!(await inTrip(p)), `${sub}: a second Back leaves the trip`);
    await p.context().close();
  }
  { // the "Trip" tab link out of a sub-page leaves no stray history entry
    const p = await fresh();
    await goTab(p, "trip");
    await p.locator("[data-action=tab][data-tab=docs]:visible").first().click(); await wait(p, 400);
    await goTab(p, "trip");
    await back(p);
    ok(!(await inTrip(p)), "sub-page then the Trip tab: one Back leaves the trip (no stray entry)");
    await p.context().close();
  }

  /* A5: Home account menu and card menu */
  {
    const p = await fresh();
    await p.click("[data-action=home]"); await wait(p, 500);
    await p.click("[data-action=userMenu]"); await wait(p, 300);
    ok(await p.locator(".user-menu").count() === 1, "home: account menu opens");
    await back(p);
    ok(await p.locator(".user-menu").count() === 0, "home: Back closes the account menu");
    ok(await p.locator(".trip-card, [data-action=newTrip]").count() > 0 && await p.evaluate(() => location.href.startsWith("http://127.0.0.1")), "home: Back stays in the app");
    await p.context().close();
  }
  {
    const p = await fresh();
    await p.click("[data-action=home]"); await wait(p, 500);
    await p.click("[data-action=tripMenu]"); await wait(p, 400);
    ok(await p.locator(".hm-list").count() === 1, "home: trip card menu opens");
    await back(p);
    ok(!(await modalOpen(p)) && (await p.locator(".trip-card").count()) > 0, "home: Back closes the trip card menu and stays on Home");
    await p.context().close();
  }

  /* A6: outside tap */
  {
    const p = await fresh();
    await goTab(p, "trip");
    await p.click("[data-action=hubEdit]"); await wait(p, 300);
    await p.click("#modalForm [data-action=coverPick]"); await wait(p, 500);
    ok(await modalOpen(p), "cover: dialog opens");
    await tapOutside(p);
    ok(!(await modalOpen(p)), "untouched Change cover closes on an outside tap");
    ok(await inTrip(p), "cover: still in the trip after the outside tap");
    await p.context().close();
  }
  {
    const p = await fresh();
    await goTab(p, "ideas");
    await p.click("[data-action=schedule]"); await wait(p, 500);
    ok(await modalOpen(p), "Add to day: dialog opens");
    await tapOutside(p);
    ok(!(await modalOpen(p)), "untouched Add to day closes on an outside tap");
    await p.context().close();
  }
  {
    const p = await fresh();
    await goTab(p, "trip");
    await p.locator("[data-action=tab][data-tab=docs]:visible").first().click(); await wait(p, 400);
    await p.click("[data-action=bkNew]"); await wait(p, 500);
    await tapOutside(p);
    ok(!(await modalOpen(p)), "untouched Add booking closes on an outside tap");
    ok(await inTrip(p), "untouched Add booking: still in the trip");
    await p.click("[data-action=bkNew]"); await wait(p, 500);
    await p.fill("#modal input[name=title]", "Trattoria da Enzo");
    await tapOutside(p);
    ok(await modalOpen(p), "Add booking with typed text stays open on an outside tap");
    ok((await p.inputValue("#modal input[name=title]")) === "Trattoria da Enzo", "the typed text is still there");
    await p.click("#modal [value=cancel], #modal button:has-text('Cancel')").catch(() => {});
    await wait(p, 500);
    ok(!(await modalOpen(p)), "Cancel still discards it");
    await p.context().close();
  }
} catch (e) {
  fails++;
  console.log("  FAIL exception:", e.stack || e.message);
}
ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
await b.close();
srv.kill();
console.log(fails ? `\n${fails} failure(s)` : "\nAll back / tap-outside checks passed");
process.exit(fails ? 1 : 0);
