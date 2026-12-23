// Job 3: backup stops (add, swap, remove, delete main) and backup days (add, copy, swap in, delete) with Undo.
// Run: node tests/backups.mjs   (demo mode in a temp copy)
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-backups-"));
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
  p.on("dialog", (d) => d.accept());
  const C = (fn, arg) => p.evaluate(fn, arg);
  await C(async () => {
    const c = window.__tripCtx, S = c.S;
    const mk = (o) => S.store.addItem(S.tripId, { title: "x", category: "sight", dayId: null, order: 1, time: "", durationMin: 60, cost: 0, addedBy: S.me.email, addedAt: Date.now(), ...o });
    await mk({ title: "Fort Aguada", dayId: S.trip.days[0].id, order: 1, time: "10:00" });
    await mk({ title: "Spice Farm", dayId: S.trip.days[1].id, order: 1 });
    await mk({ title: "Rain museum", order: 0 });
    await mk({ title: "Waiting idea", order: 0 });
  });
  await p.waitForTimeout(500);
  await C(() => { const c = window.__tripCtx; c.S.scrollToday = false; c.S.tab = "plan"; c.S.planAll = false; c.S.stripDay = 0; c.render(); });
  const id = (t) => C((t) => window.__tripCtx.S.items.find((x) => x.title === t)?.id, t);
  const it = (t) => C((t) => { const x = window.__tripCtx.S.items.find((x) => x.title === t); return x && { dayId: x.dayId, backupFor: x.backupFor || null, time: x.time || "", order: x.order }; }, t);
  const ideaTitles = () => C(() => window.__tripCtx.ideas().map((x) => x.title));
  const day0 = await C(() => window.__tripCtx.S.trip.days[0].id);
  const openStop = async (i) => { await C(() => { const c = window.__tripCtx; c.S.sheet = null; c.render(); }); await p.click(`.day .stop-row[data-id='${i}']`); };
  const undo = async () => { await p.click(".stop-undo button"); await p.waitForTimeout(500); };

  console.log("backup stops");
  const fort = await id("Fort Aguada");
  await openStop(fort);
  ok(!!(await p.$(".ssheet .bk-sec")), "the stop sheet has a Backups section");
  await p.evaluate(() => { document.querySelector(".ssheet .ss-more").open = true; }); await p.click("[data-action=bkAdd]");
  await p.selectOption("#modalForm select[name=pick]", { label: "Waiting idea" });
  await p.click("#modalForm button[value=ok]");
  await p.waitForTimeout(500);
  let bi = await it("Waiting idea");
  ok(bi.backupFor === fort && !bi.dayId, "an idea became a backup of the stop (backupFor set, no day)");
  ok(!(await ideaTitles()).includes("Waiting idea"), "a backup is hidden from Ideas");
  await undo();
  ok((await ideaTitles()).includes("Waiting idea"), "Undo sends it back to Ideas");
  // type a new one
  await openStop(fort);
  await p.evaluate(() => { document.querySelector(".ssheet .ss-more").open = true; }); await p.click("[data-action=bkAdd]");
  await p.fill("#modalForm input[name=title]", "Cafe Plan B");
  await p.click("#modalForm button[value=ok]");
  await p.waitForTimeout(500);
  const cafe = await id("Cafe Plan B");
  ok((await it("Cafe Plan B")).backupFor === fort, "a typed backup is saved for the stop");
  await C(() => { const c = window.__tripCtx; c.S.sheet = null; c.render(); });
  ok(/1 backup/.test(await p.textContent(`.day .stop-row[data-id='${fort}']`)), "the row says 1 backup");
  ok((await C(() => window.__tripCtx.schedule(window.__tripCtx.S.trip.days[0].id).length)) === 1, "backups stay out of the day's timeline");
  // add a second backup by the Ideas picker: "as a backup for"
  const ideaId = await id("Waiting idea");
  await C((i) => window.__tripCtx.S.store.updateItem(window.__tripCtx.S.tripId, i, { dayId: null }), ideaId);
  await C((i) => { const c = window.__tripCtx; c.S.tab = "ideas"; c.render(); }, ideaId);
  await p.click(`[data-action=schedule][data-id='${ideaId}']`).catch(() => {});
  if (await p.$("#modalForm select[name=bkFor]")) {
    await p.selectOption("#modalForm select[name=bkFor]", fort);
    await p.click("#modalForm button[value=ok]");
    await p.waitForTimeout(500);
    ok((await it("Waiting idea")).backupFor === fort, "Add to day offers 'as a backup for' a stop");
  } else ok(false, "Add to day offers 'as a backup for' a stop");
  await C(() => { const c = window.__tripCtx; c.S.tab = "plan"; c.S.planAll = false; c.S.stripDay = 0; c.render(); });
  // swap
  await openStop(fort);
  await p.evaluate(() => { document.querySelector(".ssheet .ss-more").open = true; });
  await p.click(`[data-action=bkSwap][data-b='${cafe}']`);
  await p.waitForTimeout(600);
  let c1 = await it("Cafe Plan B"), f1 = await it("Fort Aguada"), w1 = await it("Waiting idea");
  ok(c1.dayId === day0 && c1.time === "10:00" && !c1.backupFor, "the backup took the day, order and time of the stop");
  ok(!f1.dayId && f1.backupFor === cafe && w1.backupFor === cafe, "the old stop and the other backup now hang off the new one");
  ok(/Cafe Plan B/.test(await p.textContent(".day .stop-row")) && /2 backups/.test(await p.textContent(".day .stop-row")), "the plan shows Cafe Plan B with 2 backups");
  await undo();
  c1 = await it("Cafe Plan B"); f1 = await it("Fort Aguada");
  ok(f1.dayId === day0 && f1.backupFor === null && c1.backupFor === fort && !c1.dayId, "Undo puts the swap back");
  // remove a backup
  await C(() => { window.__tripCtx.render(); });
  await openStop(fort);
  await p.evaluate(() => { document.querySelector(".ssheet .ss-more").open = true; });
  await p.click(`[data-action=bkRemove][data-id='${cafe}']`);
  await p.waitForTimeout(500);
  ok((await it("Cafe Plan B")).backupFor === null && (await ideaTitles()).includes("Cafe Plan B"), "taking a backup out sends it to Ideas");
  await undo();
  ok((await it("Cafe Plan B")).backupFor === fort, "Undo restores the backup");
  // delete the main: backups go to Ideas, Undo links them again
  await openStop(fort);
  await p.evaluate(() => { document.querySelector(".ssheet .ss-more").open = true; });
  await p.click(".ssheet [data-action=stopDelete]");
  await p.waitForTimeout(500);
  ok((await it("Cafe Plan B")).backupFor === null && (await ideaTitles()).includes("Cafe Plan B"), "deleting the main stop sends its backups to Ideas");
  await undo();
  ok((await it("Cafe Plan B")).backupFor === (await id("Fort Aguada")), "Undo brings the stop back with its backups");

  console.log("backup days");
  await C(() => { const c = window.__tripCtx; c.S.planAll = true; c.render(); });
  ok(!!(await p.$(".bk-days")), "All days has a Backup days list");
  await p.click("[data-action=bkDayAdd]");
  await p.fill("#modalForm input[name=title]", "Rainy day");
  await p.selectOption("#modalForm select[name=copy]", { index: 2 });
  await p.click("#modalForm button[value=ok]");
  await p.waitForTimeout(700);
  const bd = await C(() => window.__tripCtx.S.trip.backupDays || []);
  ok(bd.length === 1 && bd[0].title === "Rainy day", "a backup day was added");
  const bdId = bd[0].id;
  const bdStops = await C((b) => window.__tripCtx.S.items.filter((x) => x.dayId === b).map((x) => x.title), bdId);
  ok(bdStops.join() === "Spice Farm", "it started as a copy of Day 2: " + bdStops.join());
  ok(!(await ideaTitles()).includes("Spice Farm"), "backup-day stops are not in Ideas");
  ok(!!(await p.$(`.bk-day[data-bd='${bdId}']`)), "the list shows the backup day");
  await p.click(`[data-action=bkDayAddStop][data-id='${bdId}']`);
  await p.fill("#modalForm input[name=title]", "Aquarium");
  await p.click("#modalForm button[value=ok]");
  await p.waitForTimeout(500);
  ok((await C((b) => window.__tripCtx.S.items.filter((x) => x.dayId === b).length, bdId)) === 2, "a stop can be added to the backup day");
  const day1Before = await C(() => window.__tripCtx.S.trip.days[1].id);
  await p.click(`[data-action=bkDaySwap][data-id='${bdId}']`);
  await p.check("#modalForm input[name=slot][value='1']");
  await p.click("#modalForm button[value=ok]");
  await p.waitForTimeout(700);
  const t1 = await C(() => ({ days: window.__tripCtx.S.trip.days.map((d) => d.id), back: (window.__tripCtx.S.trip.backupDays || []).map((d) => d.id), n: window.__tripCtx.S.trip.days.length }));
  ok(t1.days[1] === bdId && t1.back.includes(day1Before) && t1.n === 4, "Swap in puts the backup day in slot 2 and the old Day 2 into Backup days");
  ok((await C(() => window.__tripCtx.dayItems(window.__tripCtx.S.trip.days[1].id).length)) === 2, "its stops are now on Day 2");
  await undo();
  const t2 = await C(() => window.__tripCtx.S.trip.days.map((d) => d.id));
  ok(t2[1] === day1Before, "Undo swaps back");
  await p.click(`[data-action=bkDayDelete][data-id='${bdId}']`);
  await p.waitForTimeout(700);
  ok(!(await C(() => (window.__tripCtx.S.trip.backupDays || []).length)) && (await ideaTitles()).includes("Aquarium"), "deleting a backup day sends its stops to Ideas");
  await undo();
  ok((await C(() => (window.__tripCtx.S.trip.backupDays || []).length)) === 1, "Undo brings the backup day back");

  if (errors.length) { fails++; console.log("  FAIL page errors:", errors.join(" | ")); }
} finally {
  await b.close();
  srv.kill();
}
console.log(fails ? `\n${fails} failure(s)` : "\nAll backup checks passed");
process.exit(fails ? 1 : 0);
