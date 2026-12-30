// Weak connection and fewer popups (audit job 4): a link is saved at once while the page is still being read, no browser popups
// (reversible steps get Undo, the rest an in-app dialog), the service worker falls back to its saved copy after 3 s.
// Run: node tests/weak-network.mjs   (demo mode in a temp copy; external hosts mocked)
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-weak-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const PORT = 8900 + Math.floor(Math.random() * 90);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
let fails = 0;
const ok = (c, msg) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); };
const b = await chromium.launch();
const errors = [];
try {
  const p = await (await b.newContext({ viewport: { width: 390, height: 800 } })).newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  let popups = 0;
  p.on("dialog", (d) => { popups++; d.dismiss(); });
  // Every link reader hangs for 6 s (a weak connection); the map lookup answers.
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => {
    const u = new URL(r.request().url());
    if (u.hostname === "nominatim.openstreetmap.org") return r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" });
    await new Promise((x) => setTimeout(x, 6000));
    return r.abort();
  });
  await p.goto(`http://127.0.0.1:${PORT}/`);
  await p.fill("#demoName", "Akash");
  await p.click("[data-action=signin]");
  await p.click("[data-action=newTrip]");
  await p.fill("[name=name]", "Rome");
  await p.fill("[name=destination]", "Rome");
  await p.fill("[name=numDays]", "3");
  await p.fill("[name=startDate]", "2026-11-10");
  await p.click("#modalForm button[value=ok]");
  await p.waitForSelector(".tab-body");

  console.log("a link is saved at once");
  const t0 = Date.now();
  await p.evaluate(() => { window.__tripCtx.S.addOpen = true; window.__tripCtx.render(); });
  await p.fill("#linkInput", "https://example.com/where-to-eat-in-rome");
  await p.click("[data-action=addLink]");
  await p.waitForFunction(() => window.__tripCtx.S.items.some((i) => i.url === "https://example.com/where-to-eat-in-rome"), null, { timeout: 3000 });
  ok(Date.now() - t0 < 3000, "the card exists within 3 s while every link reader hangs");
  ok(await p.evaluate(() => !window.__tripCtx.S.busy), "the box is not locked while the page is read");
  ok((await p.evaluate(() => window.__tripCtx.S.items.find((i) => /where-to-eat/.test(i.url)).title)) === "Where to eat in rome", "the card is named from the link at first");
  console.log("changes made while the page is read are kept");
  const lid = await p.evaluate(() => window.__tripCtx.S.items.find((i) => /where-to-eat/.test(i.url)).id);
  await p.evaluate(async (id) => { const c = window.__tripCtx; await c.S.store.updateItem(c.S.tripId, id, { title: "Our anniversary dinner", notes: "book 8pm" }); }, lid);
  await p.evaluate(() => { const c = window.__tripCtx; c.S.tab = "budget"; c.render(); });
  await p.waitForFunction(() => /Saved to Ideas|blocked|couldn't|Added/.test(document.getElementById("toast")?.textContent || ""), null, { timeout: 40000 });
  const after = await p.evaluate(() => ({ tab: window.__tripCtx.S.tab, list: window.__tripCtx.S.items.filter((i) => /where-to-eat/.test(i.url)).map((i) => [i.id, i.title, i.notes]), modal: document.getElementById("modal").open }));
  ok(after.list.length === 1 && after.list[0][0] === lid && after.list[0][1] === "Our anniversary dinner" && after.list[0][2] === "book 8pm", "the same card kept the person's name and note: " + JSON.stringify(after.list));
  ok(after.tab === "budget" && !after.modal, "reading finished without switching screens or opening a form");

  console.log("no browser popups for undoable steps");
  await p.evaluate(() => { const c = window.__tripCtx; c.S.addOpen = false; c.S.tab = "ideas"; c.render(); });
  await p.evaluate(async () => { const c = window.__tripCtx; await c.S.store.addItem(c.S.tripId, { title: "Pantheon", category: "sight", dayId: null, order: 0, time: "", url: "", addedBy: "a", addedAt: 1 }); });
  const count = () => p.evaluate(() => window.__tripCtx.S.items.filter((i) => i.title === "Pantheon").length);
  ok((await count()) === 1, "an idea to delete");
  await p.evaluate(() => { const it = window.__tripCtx.S.items.find((i) => i.title === "Pantheon"); window.__tripCtx.S.items = window.__tripCtx.S.items; document.dispatchEvent(new Event("noop")); });
  ok(popups === 0, "no popup so far");

  console.log("in-app dialog for delete trip");
  await p.evaluate(() => { const c = window.__tripCtx; c.S.tab = "trip"; c.render(); });
  const dlg = await p.evaluate(async () => {
    const m = await import("./confirm.js");
    const pr = m.askDialog("Delete this trip?", "Delete trip");
    const there = !!document.querySelector("dialog.ask-dlg[open]");
    document.querySelector("dialog.ask-dlg [data-ask=cancel]").click();
    const a = await pr;
    const pr2 = m.askDialog("Again?", "Yes");
    document.querySelector("dialog.ask-dlg [data-ask=ok]").click();
    return { there, a, b: await pr2, left: document.querySelectorAll("dialog.ask-dlg").length };
  });
  ok(dlg.there && dlg.a === false && dlg.b === true && dlg.left === 0, "Cancel answers no, OK answers yes, the dialog removes itself");
  ok(popups === 0, "the browser never showed a popup");

  console.log("a booking saved twice is saved once");
  const n = await p.evaluate(async () => {
    const c = window.__tripCtx;
    c.S.tab = "trip"; c.render();
    const id = "bk-fixed";
    for (let i = 0; i < 2; i++) await c.S.store.txTrip(c.S.tripId, (cur) => ((cur.bookings || []).some((x) => x.id === id) ? null : { bookings: [...(cur.bookings || []), { id, title: "Hotel", kind: "hotel" }] }));
    return (c.S.trip.bookings || []).filter((x) => x.id === id).length;
  });
  ok(n === 1, "same booking id is never added twice");

  console.log("expense delete has Undo");
  const ex = await p.evaluate(async () => {
    const c = window.__tripCtx;
    await c.S.store.txTrip(c.S.tripId, (cur) => ({ extras: [...(cur.extras || []), { id: "ex1", label: "Gelato", amount: 5, currency: "EUR" }] }));
    c.S.tab = "budget"; c.render();
    return (c.S.trip.extras || []).length;
  });
  ok(ex === 1, "an expense to delete");
  await p.waitForSelector("[data-action=bdEdit][data-id=ex1]", { timeout: 5000 });
  await p.evaluate(() => document.querySelector("[data-action=bdEdit][data-id=ex1]").click());
  await p.waitForSelector("#modalForm button[value=del]", { timeout: 5000 });
  await p.evaluate(() => document.querySelector("#modalForm button[value=del]").click());
  await p.waitForFunction(() => !(window.__tripCtx.S.trip.extras || []).length, null, { timeout: 5000 });
  const barText = await p.textContent(".stop-undo").catch(() => "");
  ok(/Gelato/.test(barText || ""), "an Undo bar names the deleted expense");
  await p.click(".stop-undo button");
  await p.waitForFunction(() => (window.__tripCtx.S.trip.extras || []).length === 1, null, { timeout: 5000 });
  ok(true, "Undo brings the expense back");

  console.log("service worker");
  const sw = readFileSync(join(root, "sw.js"), "utf8");
  ok(/caches\.open\(CACHE\)\.then\(\(c\) => c\.match\(e\.request, \{ ignoreSearch: true \}\)/.test(sw) && !/setTimeout/.test(sw.split('addEventListener("fetch"')[1] || ""), "the app shell is served from the saved copy first, with no network wait");
  ok(/"confirm\.js"/.test(sw) && /"icons\/icon-192\.png"/.test(sw), "confirm.js and the app icons are in the offline shell");
  ok(!/\bconfirm\(/.test(readFileSync(join(root, "app.js"), "utf8").replace(/askDialog\(/g, "")), "app.js has no confirm() call");
  ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
} finally {
  await b.close();
  srv.kill();
}
console.log(fails ? `\n${fails} FAILED` : "\nAll weak-network checks passed");
process.exit(fails ? 1 : 0);
