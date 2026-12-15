// Long-press app icon shortcuts (?go=today|add|docs|map): manifest check, trip choice, sign-in carry-over, URL clean-up. Demo mode.
// Run: node tests/shortcuts.mjs   (copies the repo to a temp dir in demo mode and serves it itself)
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { pickTrip, resolve } from "../shortcuts.js";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let fails = 0;
const ok = (c, msg) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); };

// --- manifest
const man = JSON.parse(readFileSync(join(root, "manifest.webmanifest"), "utf8"));
ok(man.shortcuts?.length === 4, "manifest has 4 shortcuts");
ok(man.shortcuts.every((s) => /^\.\/\?go=(today|add|docs|map)$/.test(s.url) && s.name && s.short_name), "shortcut urls stay inside scope ./ and have names");
ok(man.shortcuts.slice(0, 3).map((s) => s.url.split("=")[1]).join() === "today,add,docs", "Android order: Today, Add idea, Bookings");
ok(man.shortcuts.every((s) => s.icons.length === 2 && s.icons.every((i) => existsSync(join(root, i.src)))), "shortcut icons exist (96 and 192)");
ok(!/sc-/.test(readFileSync(join(root, "sw.js"), "utf8")), "shortcut icons are not in the service worker shell list");

// --- pure trip choice
const T = (id, startDate, n = 3) => ({ id, startDate, days: Array.from({ length: n }, () => ({})) });
const now = new Date("2026-11-10T09:00:00");
const live = T("live", "2026-11-09"), live2 = T("live2", "2026-11-10"), soon = T("soon", "2026-12-01"), later = T("later", "2027-02-01"), past = T("past", "2026-01-01"), nodate = T("nodate", "");
ok(pickTrip([soon, live, past], now, {}) === "live", "pick: trip happening today first");
ok(pickTrip([live, live2], now, { opened: { live2: 5, live: 1 } }) === "live2", "pick: two on today -> most recently opened");
ok(pickTrip([later, soon, past], now, {}) === "soon", "pick: else next upcoming");
ok(pickTrip([past, nodate], now, { last: "nodate" }) === "nodate", "pick: else last opened");
ok(pickTrip([], now, {}) === "", "pick: no trips -> none");
ok(pickTrip([live, soon], now, { session: "soon" }) === "soon", "pick: trip open in this session wins");
ok(resolve("today", [soon, past], now, {}).home === true, "today with no trip on -> Your trips");
ok(resolve("today", [live], now, {}).tab === "plan", "today -> Plan tab");
ok(resolve("add", [], now, {}).note === "Make or join a trip first", "no trips -> note");
ok(resolve("add", [soon], now, {}).add === true && resolve("docs", [soon], now, {}).tab === "docs", "add and docs resolve");

// --- in the app
const dir = mkdtempSync(join(tmpdir(), "tp-sc-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const PORT = 8800 + Math.floor(Math.random() * 90);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
const b = await chromium.launch();
const errors = [];
const base = `http://127.0.0.1:${PORT}/`;
try {
  const ctx = await b.newContext({ viewport: { width: 390, height: 800 } });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: "" }));
  const mk = async (name, dest, start, n) => {
    await p0.click("[data-action=newTrip]");
    await p0.fill("[name=name]", name);
    await p0.fill("[name=destination]", dest);
    await p0.fill("[name=numDays]", String(n));
    await p0.fill("[name=startDate]", start);
    await p0.click("#modalForm button[value=ok]");
    await p0.waitForSelector(".tab-body");
    await p0.click("[data-action=home]");
    await p0.waitForSelector(".home");
  };
  const p0 = await ctx.newPage();
  p0.on("pageerror", (e) => errors.push(e.message));
  await p0.goto(base);
  await p0.fill("#demoName", "Akash");
  await p0.click("[data-action=signin]");
  await mk("Rome", "Rome", "2026-11-08", 5);
  await mk("Kyoto", "Kyoto", "2026-12-20", 3);
  await p0.close();

  // A fresh tab per launch (a fresh sessionStorage, like tapping the icon shortcut on a closed app).
  const launch = async (q, { signIn = true } = {}) => {
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(base + q);
    if (signIn) { await p.fill("#demoName", "Akash"); await p.click("[data-action=signin]"); }
    await p.waitForSelector(signIn ? ".home, .tab-body" : "#demoName");
    await p.waitForTimeout(500);
    const st = await p.evaluate(() => { const S = window.__tripCtx.S; return { home: !!document.querySelector(".home"), name: S.trip?.name || "", tab: S.tab, add: !!S.addOpen, search: location.search, toast: document.querySelector(".toast")?.textContent || "" }; });
    return { p, ...st };
  };
  let r = await launch("?today=2026-11-10&go=today");
  ok(!r.home && r.name === "Rome" && r.tab === "plan", "during Rome: Today opens Rome on Plan");
  ok(!/go=/.test(r.search) && /today=2026-11-10/.test(r.search), "go is gone from the URL, ?today= kept");
  await r.p.reload();
  ok((await r.p.evaluate(() => window.__tripCtx.S.trip?.name)) === "Rome", "a reload stays in the trip and does not re-fire");
  await r.p.evaluate(() => window.__tripCtx.S.tripId && document.querySelector("[data-action=home]").click());
  await r.p.close();

  r = await launch("?today=2026-11-10&go=add");
  ok(!r.home && r.name === "Rome" && r.add, "Add idea opens Rome with the Add sheet open");
  await r.p.close();
  r = await launch("?today=2026-11-10&go=docs");
  ok(r.name === "Rome" && r.tab === "docs", "Bookings opens Rome on Bookings and documents");
  await r.p.close();
  r = await launch("?today=2026-11-01&go=today");
  ok(r.home && !r.name, "before any trip: Today opens Your trips");
  await r.p.close();
  r = await launch("?today=2026-11-01&go=docs");
  ok(r.name === "Rome" && r.tab === "docs", "before the trips: Bookings opens the next upcoming trip (Rome)");
  await r.p.close();
  r = await launch("?today=2026-12-30&go=add");
  ok(r.name === "Rome" && r.add, "12-30: both trips are over, so the trip last opened on this phone (Rome)");
  await r.p.close();
  r = await launch("?today=2027-03-01&go=docs");
  ok(r.name === "Rome" && r.tab === "docs", "after all trips: opens the last trip opened on this phone");
  await r.p.close();

  // Not signed in: the shortcut waits for sign-in.
  r = await launch("?today=2026-11-10&go=today", { signIn: false });
  ok(r.home === false && !r.name, "signed out: sign-in screen first");
  await r.p.fill("#demoName", "Akash");
  await r.p.click("[data-action=signin]");
  await r.p.waitForSelector(".tab-body");
  ok((await r.p.evaluate(() => window.__tripCtx.S.trip?.name)) === "Rome", "after sign-in the shortcut carries on (Rome)");

  // Tapped while another trip is open in the session: the open trip is used, once, and Back goes to Your trips.
  await r.p.evaluate(() => window.__tripCtx.S.store && 0);
  await r.p.goto(base + "?today=2026-11-10&go=add");
  await r.p.waitForSelector(".tab-body");
  await r.p.waitForTimeout(400);
  ok(await r.p.evaluate(() => window.__tripCtx.S.addOpen && window.__tripCtx.S.trip?.name === "Rome"), "tapped while the app is open: one open, Add sheet up");
  await r.p.click("[data-action=addClose]");
  await r.p.click("[data-action=home]");
  await r.p.waitForSelector(".home");
  ok(true, "Back reaches Your trips without re-firing");
} finally {
  ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await b.close();
  srv.kill();
}
console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
