// Job 2: All days add/remove/move days with Undo, drag a stop onto a day chip, Maps link for the day, one Add a stop, clash tag, empty state.
// Run: node tests/plan-day.mjs   (demo mode in a temp copy)
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-plandays-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const PORT = 8890 + Math.floor(Math.random() * 100);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
let fails = 0;
const ok = (c, msg) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); };
const b = await chromium.launch();
const errors = [];
try {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => { if (m.type() === "error") console.log("   console:", m.text()); });
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await p.goto(`http://127.0.0.1:${PORT}/?today=2026-11-11`);
  await p.fill("#demoName", "Akash");
  await p.click("[data-action=signin]");
  await p.click("[data-action=newTrip]");
  await p.fill("[name=name]", "Day trip");
  await p.fill("[name=destination]", "Goa");
  await p.fill("[name=startDate]", "2026-11-10");
  await p.fill("[name=numDays]", "4");
  await p.click("#modalForm button[value=ok]");
  await p.waitForSelector(".tab-body");
  const C = (fn, arg) => p.evaluate(fn, arg);
  await C(async () => {
    const c = window.__tripCtx, S = c.S;
    const mk = (id, o) => S.store.addItem(S.tripId, { title: id, category: "sight", dayId: null, order: 1, time: "", durationMin: 60, cost: 0, addedBy: S.me.email, addedAt: Date.now(), ...o });
    await mk("a1", { title: "Fort Aguada", dayId: S.trip.days[0].id, order: 1 });
    await mk("a2", { title: "Beach Shack", category: "food", veg: "no", dayId: S.trip.days[1].id, order: 1, time: "10:00" });
    await mk("a3", { title: "Spice Farm", dayId: S.trip.days[1].id, order: 2 });
    await mk("i1", { title: "Waiting idea" });
  });
  await p.waitForTimeout(500);
  await C(() => { const c = window.__tripCtx; c.S.scrollToday = true; c.S.tab = "plan"; c.render(); });

  const days = () => C(() => window.__tripCtx.S.trip.days.map((d) => d.id));
  const stopsOn = (i) => C((i) => { const c = window.__tripCtx; return c.dayItems(c.S.trip.days[i].id).map((x) => x.title); }, i);
  const ideaTitles = () => C(() => window.__tripCtx.ideas().map((x) => x.title));

  console.log("day view");
  await C(() => { const c = window.__tripCtx; c.S.planAll = false; c.S.stripDay = 1; c.render(); });
  ok((await p.$$("form[data-dayadd]")).length === 1, "one Add a stop box on a day with stops");
  ok(!(await p.$("[data-action=pickForDay]")) && !(await p.$("[data-action=removeLastDay]")), "the three small links and Remove last day are gone");
  const href = await p.getAttribute(".day-maps", "href");
  ok(/maps\/dir\/\?api=1/.test(href) && /destination=Spice\+Farm/.test(href) && /origin=Beach\+Shack/.test(href), "Start this day in Google Maps link has origin and destination: " + href);
  ok(!!(await p.$(".day .tag.clash")) === false, "no clash yet");
  await C(async () => { const c = window.__tripCtx, S = c.S; const it = S.items.find((x) => x.title === "Spice Farm"); await S.store.updateItem(S.tripId, it.id, { time: "10:30" }); });
  await p.waitForTimeout(300);
  ok(!!(await p.$(".day .tag.clash")), "a fixed time that begins before the stop ahead of it ends shows a clash tag");
  await C(async () => { const c = window.__tripCtx, S = c.S; const it = S.items.find((x) => x.title === "Spice Farm"); await S.store.updateItem(S.tripId, it.id, { time: "" }); });
  const n1 = (await stopsOn(1)).length;
  await p.fill("form[data-dayadd] [name=q]", "Gelato stop");
  await p.press("form[data-dayadd] [name=q]", "Enter");
  await p.waitForTimeout(400);
  ok((await stopsOn(1)).includes("Gelato stop") && (await stopsOn(1)).length === n1 + 1, "typing a name in the Add a stop box adds it to that day");
  ok(!(await p.$eval("#modal", (e) => e.open)), "no sheet opened for it");
  await C(async () => { const c = window.__tripCtx, S = c.S; await S.store.deleteItem(S.tripId, S.items.find((x) => x.title === "Gelato stop").id); });
  await p.waitForTimeout(300);

  console.log("empty day");
  await p.click(".dchip[data-i='3']");
  ok(/Nothing planned yet/.test(await p.textContent(".day-empty")) && !!(await p.$("form[data-dayadd]")), "empty day says Nothing planned yet and still has the Add a stop box");
  ok(/1 idea waiting/.test(await p.textContent(".day-empty .waiting-row")), "the ideas-waiting row is there");

  console.log("All days: add and remove days");
  await p.click(".dchip.all");
  ok((await p.$$("#ovList .ov-item")).length === 4 && !!(await p.$(".ov-item .ov-grip")), "four rows, each with a drag handle");
  ok(await p.$eval(".ov-item[data-i='2'] .ov-t small", (e) => e.classList.contains("ov-empty")), "an empty day's line is in the warning colour");
  await p.click(".ov-add [data-action=addDay]");
  await p.waitForFunction(() => window.__tripCtx.S.trip.days.length === 5);
  ok(true, "Add a day at the end");
  await p.click(".ov-item[data-i='0'] .ov-more");
  await p.click("#modalForm [data-insert-before]");
  await p.waitForFunction(() => window.__tripCtx.S.trip.days.length === 6);
  ok((await stopsOn(1)).join() === "Fort Aguada", "Add a day before Day 1 pushes Fort Aguada to Day 2");
  await C(() => { const c = window.__tripCtx; c.S.planAll = true; c.render(); });
  await p.click(".ov-item[data-i='1'] .ov-more");
  await p.click("#modalForm [data-remove]");
  await p.waitForFunction(() => window.__tripCtx.S.trip.days.length === 5);
  ok((await ideaTitles()).includes("Fort Aguada"), "removing a day with a stop sends the stop to Ideas");
  ok(!!(await p.$(".stop-undo:not([hidden]) button")), "an Undo bar shows");
  await p.click(".stop-undo button");
  await p.waitForFunction(() => window.__tripCtx.S.trip.days.length === 6);
  await p.waitForTimeout(400);
  ok((await stopsOn(1)).join() === "Fort Aguada" && !(await ideaTitles()).includes("Fort Aguada"), "Undo brings the day back with its stop");

  console.log("move a day");
  const before = await days();
  await C(() => window.__tripCtx.moveDay(1, 3));
  await p.waitForTimeout(300);
  const after = await days();
  ok(after[3] === before[1] && after[1] === before[2], "moveDay puts Day 2 in position 4");
  ok((await C(() => { const c = window.__tripCtx; return c.dayItems(c.S.trip.days[3].id).map((x) => x.title); })).join() === "Fort Aguada", "its stops moved with it");
  await p.click(".stop-undo button");
  await p.waitForTimeout(400);
  ok((await days()).join() === before.join(), "Undo puts the days back");
  // real drag of the handle
  const g = await (await p.$(".ov-item[data-i='1'] .ov-grip")).boundingBox();
  const t3 = await (await p.$(".ov-item[data-i='3']")).boundingBox();
  await p.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await p.mouse.down();
  await p.mouse.move(g.x + g.width / 2, g.y + 40, { steps: 4 });
  await p.mouse.move(g.x + g.width / 2, t3.y + t3.height / 2 + 8, { steps: 8 });
  await p.mouse.up();
  await p.waitForTimeout(500);
  ok((await days())[3] === before[1], "dragging a day's handle down moves the day");

  console.log("drag a stop onto a day chip");
  await C(() => { const c = window.__tripCtx; c.S.planAll = false; c.S.stripDay = c.S.trip.days.findIndex((d) => c.dayItems(d.id).length === 2); c.render(); });
  await p.waitForTimeout(200);
  const si = await C(() => window.__tripCtx.S.stripDay);
  const fromTitles = await stopsOn(si);
  const row = await (await p.$(".day .stop-row")).boundingBox();
  const ti = si === 0 ? 1 : 0;
  const chip = await (await p.$(`.dchip[data-i='${ti}']`)).boundingBox();
  await p.mouse.move(row.x + 60, row.y + row.height / 2);
  await p.mouse.down();
  await p.waitForTimeout(650);
  await p.mouse.move(row.x + 60, row.y + row.height / 2 - 20, { steps: 3 });
  await p.mouse.move(chip.x + chip.width / 2, chip.y + chip.height / 2, { steps: 8 });
  ok(!!(await p.$(".dchip.drop")), "the chip under the finger is highlighted");
  await p.mouse.up();
  await p.waitForTimeout(500);
  ok((await stopsOn(ti)).length === 1 && (await stopsOn(si)).length === fromTitles.length - 1, "the stop moved to the day it was dropped on: " + fromTitles.join() + " -> " + (await stopsOn(ti)).join());
  await p.click(".stop-undo button");
  await p.waitForTimeout(400);
  ok((await stopsOn(si)).length === fromTitles.length, "Undo puts it back");

  if (errors.length) { fails++; console.log("  FAIL page errors:", errors.join(" | ")); }
} finally {
  await b.close();
  srv.kill();
}
console.log(fails ? `\n${fails} failure(s)` : "\nAll plan-days checks passed");
process.exit(fails ? 1 : 0);
