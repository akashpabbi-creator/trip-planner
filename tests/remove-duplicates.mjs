// Review job 5: one Maps button per day (split past 11 stops, done stops left out, day travel mode), no Settings row, Food and interests on the Trip header, stop sheet More menu.
// Run: node tests/remove-duplicates.mjs   (demo mode in a temp copy)
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-nodup-"));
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
    const c = window.__tripCtx, S = c.S, day = S.trip.days[0].id;
    for (let k = 1; k <= 13; k++) await S.store.addItem(S.tripId, { title: "Stop " + k, category: "sight", dayId: day, order: k, time: "", durationMin: 30, cost: 0, travel: k > 1 ? { mode: "walk" } : undefined, addedBy: S.me.email, addedAt: Date.now() });
  });
  await C(() => { const c = window.__tripCtx; c.S.tab = "plan"; c.S.planAll = false; c.S.stripDay = 0; c.render(); });
  await p.waitForSelector(".day .stop-row");
  const links = async () => p.$$eval(".day .day-maps", (as) => as.map((a) => a.href));
  let ls = await links();
  ok(ls.length === 2, "13 stops give two Maps links, not one and a dropped stop: " + ls.length);
  const pts = ls.map((h) => { const u = new URL(h); return [u.searchParams.get("origin"), ...(u.searchParams.get("waypoints") || "").split("|").filter(Boolean), u.searchParams.get("destination")]; });
  ok(pts[0].length <= 11 && pts[1].length <= 11 && pts[0].at(-1) === pts[1][0], "each link has at most 11 points and the second starts where the first ends");
  ok(new Set(pts.flat()).size === 13, "all 13 stops appear");
  ok(ls.every((h) => new URL(h).searchParams.get("travelmode") === "walking"), "the day's travel mode is used (all legs walk)");
  ok((await p.$$(".day .k-route")).length === 0, "no second Route button");
  await C(async () => { const S = window.__tripCtx.S; const it = S.items.find((x) => x.title === "Stop 3"); await S.store.updateItem(S.tripId, it.id, { done: true }); });
  await p.waitForTimeout(300);
  ls = await links();
  ok(!decodeURIComponent(ls.join(" ")).includes("Stop 3") && ls.length === 2, "a done stop is left out");

  console.log("stop sheet menu");
  await p.click(".day .stop-row >> nth=0");
  await p.waitForSelector(".ssheet");
  const vis = async (sel) => p.$eval(sel, (e) => e.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true }) && e.getBoundingClientRect().height > 0).catch(() => false);
  ok(await vis(".ssheet .dir-link") && await vis(".ssheet [data-action=editItem]") && await vis(".ssheet [data-action=schedule]") && await vis(".ssheet .ss-addmenu summary"), "Directions, Edit, Move and Add stay visible");
  ok(!(await vis(".ssheet [data-action=down]")) && !(await vis(".ssheet [data-action=stopDelete]")), "Later and Delete wait in the More menu");
  await p.keyboard.press("Escape");

  console.log("Trip screen");
  await C(() => window.__tripCtx.openTab("trip"));
  await p.waitForSelector(".hub");
  const rows = await p.$$eval(".hub-row b", (els) => els.map((e) => e.textContent));
  ok(!rows.includes("Settings"), "no Settings row: " + rows.join(", "));
  ok((await p.$$(".hub-pill")).length === 1 && (await p.$$(".hub-head .btn-s")).length === 0, "one Edit pill on the cover");
  await p.click(".hub-pill");
  await p.waitForSelector("#modalForm .hub-list");
  const acts = await p.$$eval("#modalForm .hub-row b", (els) => els.map((e) => e.textContent.trim()));
  await p.keyboard.press("Escape");
  ok(acts.some((t) => /Food and interests/.test(t)) && acts.some((t) => /name, destination and dates/i.test(t)) && acts.some((t) => /cover/i.test(t)), "cover, name and dates, food and interests are behind the Edit pill: " + acts.join(" | "));
  ok(rows.includes("Recent changes"), "one name: Recent changes");
  ok((await C(() => window.__tripCtx.tabs?.().find((t) => t.id === "changes")?.label)) !== "Activity", "the tab is not called Activity");
  ok(errors.length === 0, "no page errors " + errors.join("; "));
} finally {
  await b.close();
  srv.kill();
}
console.log(fails ? `\n${fails} FAILED` : "\nAll remove-duplicates checks passed");
process.exit(fails ? 1 : 0);
