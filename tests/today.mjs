// Job 5: Today view. Next card, tick off, Running late (with Undo), rain prompt with an indoor backup, routes skip ticked stops.
// Run: node tests/today.mjs   (demo mode in a temp copy; clock fixed with ?today=2026-11-10&now=11:00)
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync, mkdirSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-today-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const SHOTS = process.env.SHOTS || "";
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const PORT = 8990 + Math.floor(Math.random() * 100);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
let fails = 0;
const ok = (c, msg) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); };
const b = await chromium.launch();
const errors = [];
const hours = Array.from({ length: 24 }, (_, h) => `2026-11-10T${String(h).padStart(2, "0")}:00`);
try {
  for (const scheme of SHOTS ? ["light", "dark"] : ["light"]) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: scheme });
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errors.push(e.message));
    await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
    await p.route(/api\.open-meteo\.com\/v1\/forecast.*hourly=precipitation_probability/, (r) => r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ hourly: { time: hours, precipitation_probability: hours.map((_, h) => (h >= 16 ? 80 : 5)) } }) }));
    await p.goto(`http://127.0.0.1:${PORT}/?today=2026-11-10&now=11:00`);
    await p.fill("#demoName", "Akash");
    await p.click("[data-action=signin]");
    await p.click("[data-action=newTrip]");
    await p.fill("[name=name]", "Rome");
    await p.fill("[name=destination]", "Rome");
    await p.fill("[name=startDate]", "2026-11-10");
    await p.fill("[name=numDays]", "3");
    await p.click("#modalForm button[value=ok]");
    await p.waitForSelector(".tab-body");
    const C = (fn, arg) => p.evaluate(fn, arg);
    await p.waitForTimeout(1500); // the app looks the destination up first; then we pin it
    await C(async () => {
      const c = window.__tripCtx, S = c.S;
      await S.store.updateTrip(S.tripId, { place: { ...S.trip.place, lat: 41.9, lng: 12.5 } });
      const d0 = S.trip.days[0].id;
      const mk = (o) => S.store.addItem(S.tripId, { title: "x", category: "sight", dayId: d0, order: 1, time: "", durationMin: 60, cost: 0, lat: 41.9, lng: 12.48, addedBy: S.me.email, addedAt: Date.now(), ...o });
      await mk({ title: "St Peter's", order: 1, time: "09:00" });
      await mk({ title: "Pizzarium", category: "food", order: 2, time: "11:30", travel: { mode: "walk", minutes: 15 } });
      await mk({ title: "Rest at the hotel", category: "other", rest: true, order: 3, time: "14:00" });
      const walk = await mk({ title: "Trastevere walk", order: 4, durationMin: 120 });
      const din = await mk({ title: "Dinner", category: "food", order: 5, time: "19:30" });
      await mk({ title: "Museo di Roma", order: 0, dayId: null, backupFor: walk });
      await S.store.updateTrip(S.tripId, { bookings: [{ id: "bk1", kind: "restaurant", title: "Dinner table", start: "2026-11-10T19:30", itemId: din }] });
      S.scrollToday = true; S.tab = "plan"; S.planAll = false; c.render();
    });
    await p.waitForTimeout(700);
    const text = async (sel) => (await p.textContent(sel).catch(() => "")).replace(/\s+/g, " ");
    const time = (t) => C((t) => window.__tripCtx.S.items.find((x) => x.title === t)?.time || "", t);
    const undo = async () => { await p.click(".stop-undo button"); await p.waitForTimeout(500); };

    console.log("Next card (" + scheme + ")");
    await p.waitForSelector("#todayCard");
    const tc = await text("#todayCard");
    ok(/Next · leave by 11:15/.test(tc) && /Pizzarium/.test(tc), "Next · leave by 11:15, Pizzarium: " + tc.slice(0, 120));
    ok(/Food & drink at 11:30/.test(tc) && /15 min walk/.test(tc), "meta line says what, when and how");
    const dir = await p.$eval("#todayCard a.dir-link", (a) => a.href);
    ok(/destination=41\.9%2C12\.48/.test(dir), "Directions goes to the stop");
    ok(/Today/.test(await text(".dchip.on small")), "the day strip marks today");
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/today-phone-${scheme}.png` });

    console.log("rain prompt");
    await p.waitForSelector("#todayRain");
    const rp = await text("#todayRain");
    ok(/Rain 16:00/.test(rp) && /Museo di Roma instead/.test(rp) && /Trastevere walk/.test(await p.getAttribute("#todayRain p", "title")), "offers the indoor backup: " + rp.slice(0, 120));
    ok((await time("Trastevere walk")) === "" && (await C(() => window.__tripCtx.S.items.find((x) => x.title === "Trastevere walk").dayId)) !== null, "nothing swapped by itself");
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/today-rain-${scheme}.png` });

    console.log("tick off");
    const pizza = await C(() => window.__tripCtx.S.items.find((x) => x.title === "Pizzarium").id);
    const peter = await C(() => window.__tripCtx.S.items.find((x) => x.title === "St Peter's").id);
    await p.click(`.stop-row[data-id='${peter}'] .sr-tick`);
    await p.waitForTimeout(400);
    ok(!!(await p.$(`.stop-row.done[data-id='${peter}']`)), "ticked stop is struck through");
    ok(!(await C(() => /Open St Peter/.test(document.querySelector(".ssheet")?.textContent || ""))), "ticking does not open the stop sheet");
    await p.click(`.stop-row[data-id='${pizza}'] .sr-tick`);
    await p.waitForTimeout(400);
    ok(/Trastevere|Rest at the hotel/.test(await text("#todayCard")) && !/Pizzarium/.test(await text("#todayCard")), "Next moves past a ticked stop");
    const nWay = await C(() => { const u = new URL(document.querySelector(".day-maps").href); return (u.searchParams.get("waypoints") || "").split("|").filter(Boolean).length; });
    ok(nWay === 0, "ticked stops are left out of the day route (2 of 4 left, so no waypoint): " + nWay);
    await p.click(`.stop-row[data-id='${pizza}'] .sr-tick`);
    await p.click(`.stop-row[data-id='${peter}'] .sr-tick`);
    await p.waitForTimeout(400);
    ok(!(await p.$(".stop-row.done")), "ticking again clears it");

    console.log("running late");
    await p.click("[data-action=todayLate]");
    ok(!!(await p.$("#todayLateRow")), "Running late offers 15, 30 and 60 min");
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/today-late-${scheme}.png` });
    await p.click("[data-action=todayLateBy][data-min='30']");
    await p.waitForTimeout(600);
    ok((await time("Pizzarium")) === "12:00" && (await time("Rest at the hotel")) === "14:30", "later stops move 30 min (12:00, 14:30)");
    ok((await time("Dinner")) === "19:30", "a stop with a booking keeps its time");
    ok((await time("St Peter's")) === "09:00", "stops already past stay put");
    ok(/Next · leave by 11:45/.test(await text("#todayCard")), "card now says leave by 11:45");
    await undo();
    ok((await time("Pizzarium")) === "11:30" && (await time("Rest at the hotel")) === "14:00", "Undo puts the times back");

    console.log("only on today");
    await p.click(".dchip[data-i='1']");
    ok(!(await p.$("#todayCard")), "no Today card on another day");
    await p.click("[data-action=planAll]");
    ok(!(await p.$("#todayCard")), "none on All days");
    await p.click("[data-action=planAll]");
    await p.click(".dchip[data-i='0']");
    await p.waitForSelector("#todayCard");

    console.log("swap on rain");
    await p.click("#todayRain [data-action=bkSwap]");
    await p.waitForTimeout(700);
    ok(!(await p.$("#todayRain")), "after the swap the prompt is gone");
    ok((await C(() => window.__tripCtx.S.items.find((x) => x.title === "Museo di Roma").dayId)) !== null, "the backup is now on the day (swap is only on tap)");
    await undo();
    await p.waitForSelector("#todayRain");
    await p.click("#todayRain .tr-x");
    ok(!(await p.$("#todayRain")), "the prompt can be dismissed");
    await ctx.close();
  }
  if (errors.length) { fails++; console.log("  FAIL page errors:", errors.join(" | ")); }
} finally {
  await b.close();
  srv.kill();
}
console.log(fails ? `\n${fails} failure(s)` : "\nAll Today checks passed");
process.exit(fails ? 1 : 0);
