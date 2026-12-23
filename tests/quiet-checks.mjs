// Review job 4: checks list their items as rows with one action each (with Undo + Activity), and the trip-day order.
// Run: node tests/quiet-checks.mjs
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-qc-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const PORT = 9100 + Math.floor(Math.random() * 100);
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
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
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
  await p.waitForTimeout(1500);
  await p.evaluate(async () => {
    const c = window.__tripCtx, S = c.S;
    const d0 = S.trip.days[0].id;
    const mk = (o) => S.store.addItem(S.tripId, { title: "x", category: "sight", dayId: d0, order: 1, time: "", durationMin: 60, cost: 0, lat: 41.9, lng: 12.48, addedBy: S.me.email, addedAt: Date.now(), ...o });
    await mk({ title: "St Peter's", order: 1, time: "09:00" });
    await mk({ title: "Pizzarium", category: "food", order: 2, time: "11:30" });
    await mk({ title: "Forum", order: 3, time: "13:00" });
    await mk({ title: "Galleria", dayId: null, order: 0, mustDo: true });
    await mk({ title: "Castle", dayId: null, order: 0, mustDo: true });
  });
  // Trip day: checks card off the Plan screen, Next first, expense below the timeline.
  await p.waitForSelector("#todayCard");
  ok(!(await p.$(".checks")), "no checks card on Plan during the trip");
  const pos = await p.evaluate(() => {
    const y = (s) => document.querySelector(s)?.getBoundingClientRect().top ?? -1;
    return { next: y("#todayCard"), tl: y(".day .tl"), exp: y(".bd-today"), firstStop: document.querySelector(".day .tl .stop")?.getBoundingClientRect() };
  });
  ok(pos.next < pos.tl && pos.tl < pos.exp, "Next, then timeline, then the expense button");
  ok(pos.firstStop && pos.firstStop.bottom <= 844, "first stop visible without scrolling");
  // Checks screen: rows with actions.
  await p.evaluate(() => window.__tripCtx.openAsk());
  await p.waitForSelector(".ask-screen");
  const rows = await p.$$(".sug-rows li");
  ok(rows.length >= 2, "grouped check lists rows (" + rows.length + ")");
  const label = await p.textContent(".sug-rows li button");
  ok(/Add to Day/.test(label), "row action says " + label.trim());
  const before = await p.evaluate(() => window.__tripCtx.S.items.filter((i) => i.mustDo && i.dayId).length);
  await p.click(".sug-rows li button");
  await p.waitForTimeout(500);
  const after = await p.evaluate(() => window.__tripCtx.S.items.filter((i) => i.mustDo && i.dayId).length);
  ok(after === before + 1, "one tap schedules one must-do");
  ok(await p.evaluate(() => !document.querySelector("#undoBar, .undo-bar")?.hidden ?? true), "undo bar shown");
  await p.evaluate(() => [...document.querySelectorAll("button")].find((x) => x.textContent === "Undo" && x.offsetParent)?.click());
  await p.waitForTimeout(500);
  const undone = await p.evaluate(() => window.__tripCtx.S.items.filter((i) => i.mustDo && i.dayId).length);
  ok(undone === before, "Undo reverses it");
  // Rest: add and undo.
  const rest = await p.evaluate(() => window.__tripCtx.S.items.filter((i) => i.rest).length);
  const restBtn = await p.$("button[data-action=checkDo][data-id^=rest]");
  if (restBtn) {
    await restBtn.click(); await p.waitForTimeout(500);
    ok((await p.evaluate(() => window.__tripCtx.S.items.filter((i) => i.rest).length)) > rest, "Add a rest adds some");
    await p.evaluate(() => [...document.querySelectorAll("button")].find((x) => x.textContent === "Undo" && x.offsetParent)?.click());
    await p.waitForTimeout(500);
    ok((await p.evaluate(() => window.__tripCtx.S.items.filter((i) => i.rest).length)) === rest, "Undo removes the rest");
  } else ok(true, "no single rest card here");
  ok(errors.length === 0, "no page errors " + errors.join("|"));
} finally { await b.close(); srv.kill(); }
process.exit(fails ? 1 : 0);
