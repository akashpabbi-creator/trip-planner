// Job 7: Budget (local money, INR at that day's rate, points), Packing screen, Use offline, local times, shared pictures as documents.
// Run: node tests/job7.mjs   (demo mode in a temp copy; exchange rates and place lookups are answered by the test)
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync, mkdirSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// Pure functions first: zones, offsets, flight length.
const L = await import(join(root, "local.js"));
let fails = 0;
const ok = (c, msg) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); };
console.log("local time maths");
ok(L.offsetMin("Asia/Kolkata", "2026-11-10T09:00") === 330, "India is UTC+5:30");
ok(L.offsetMin("Europe/Rome", "2026-11-10T09:00") === 60 && L.offsetMin("Europe/Rome", "2026-07-10T09:00") === 120, "Rome is UTC+1 in winter, +2 in summer");
ok(L.utcLabel(330) === "UTC+5:30" && L.utcLabel(-300) === "UTC-5" && L.utcLabel(60) === "UTC+1", "UTC labels");
ok(L.travelMinutes("2026-11-10T02:00", "Asia/Kolkata", "2026-11-10T07:30", "Europe/Rome") === 600, "02:00 Delhi to 07:30 Rome is 10 hours in the air");
ok(L.cityOf("America/New_York") === "New York" && L.hm(125) === "2 h 05 min" && L.hm(120) === "2 h", "city names and lengths");

const dir = mkdtempSync(join(tmpdir(), "tp-job7-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const SHOTS = process.env.SHOTS || "";
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const PORT = 9190 + Math.floor(Math.random() * 100);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
const b = await chromium.launch();
const errors = [];
const cors = { "access-control-allow-origin": "*" };
try {
  for (const scheme of SHOTS ? ["light", "dark"] : ["light"]) {
    const bc = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: scheme });
    const p = await bc.newPage();
    p.on("pageerror", (e) => errors.push(e.message));
    const asked = [];
    await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 200, contentType: "application/json", headers: cors, body: "{}" }));
    await p.route(/api\.frankfurter\.app/, (r) => { asked.push(r.request().url()); r.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify({ amount: 1, base: "EUR", date: "2026-11-10", rates: { INR: 92.4 } }) }); });
    await p.goto(`http://127.0.0.1:${PORT}/?today=2026-11-10&now=11:00`);
    await p.fill("#demoName", "Akash");
    await p.click("[data-action=signin]");
    await p.click("[data-action=newTrip]");
    await p.fill("[name=name]", "Rome");
    await p.fill("[name=destination]", "Rome");
    await p.fill("[name=startDate]", "2026-11-10");
    await p.fill("[name=numDays]", "3");
    await p.fill("[name=budget]", "300000");
    await p.click("#modalForm button[value=ok]");
    await p.waitForSelector(".tab-body");
    await p.waitForTimeout(1500);
    const C = (fn, arg) => p.evaluate(fn, arg);
    const text = async (sel) => (await p.textContent(sel).catch(() => "")).replace(/\s+/g, " ");
    await C(async () => {
      const c = window.__tripCtx, S = c.S;
      await S.store.updateTrip(S.tripId, {
        place: { ...S.trip.place, lat: 41.9, lng: 12.5 }, currency: "INR",
        geo: { "41.9,12.5": { tz: "Europe/Rome", cc: "IT", cur: "EUR" }, "q:delhi": { tz: "Asia/Kolkata", cc: "IN", cur: "INR" }, "q:rome": { tz: "Europe/Rome", cc: "IT", cur: "EUR" } },
        bookings: [{ id: "f1", kind: "flight", title: "IndiGo 6E 123", from: "Delhi", to: "Rome", start: "2026-11-10T02:00", end: "2026-11-10T07:30" }],
      });
      await S.store.addItem(S.tripId, { title: "St Peter's", category: "sight", dayId: S.trip.days[0].id, order: 1, time: "09:00", durationMin: 60, cost: 0, lat: 41.9, lng: 12.5, addedBy: S.me.email, addedAt: Date.now() });
      S.tab = "plan"; c.render();
    });
    await p.waitForTimeout(600);

    console.log("Local time (" + scheme + ")");
    ok(/Times are local: Rome time \(UTC\+1\)/.test(await text(".day-side")), "the day says its times are Rome time: " + (await text(".day-side")).slice(0, 80));
    await C(() => window.__tripCtx.openTab("docs"));
    await p.waitForTimeout(400);
    const bk = await text("#bk-sec, .bk-card");
    ok(/02:00 Delhi/.test(bk) && /07:30 Rome/.test(bk) && /UTC\+5:30/.test(bk) && /UTC\+1/.test(bk), "flight shows each time in its own zone: " + bk.slice(0, 120));
    ok(/10 h/.test(bk), "and how long the flight is");

    console.log("Budget (" + scheme + ")");
    await C(() => window.__tripCtx.openTab("budget"));
    await p.waitForSelector(".budget .bd-add");
    ok(/₹0/.test(await text("[data-bd=spent]")) && /₹3,00,000/.test(await text(".bd-top")), "empty budget: ₹0 of ₹3,00,000, lakh grouping");
    await p.click("[data-action=bdAdd]");
    await p.waitForSelector("[name=amount]");
    await p.fill("[name=amount]", "100");
    await p.selectOption("[name=currency]", "EUR");
    await p.fill("[name=label]", "Dinner in Trastevere");
    const days = await p.$$eval(".bd-days input", (l) => l.map((i) => i.value));
    ok(days.length === 4, "Before trip plus the 3 days are the choices");
    await p.click(`.bd-days label:has(input[value="${days[1]}"])`);
    await p.click("#modalForm button[value=ok]");
    await p.waitForSelector(".bd-row");
    await p.waitForTimeout(400);
    const grp = await text(`.bd-grp[data-group="${days[1]}"]`);
    ok(/₹9,240/.test(grp) && /€100/.test(grp), "EUR 100 shows as ₹9,240 with the euro amount beside it: " + grp.slice(0, 140));
    ok(/1 EUR = ₹92\.4(?!\d)/.test(grp) && !/estimate/.test(grp), "the day's rate is in the group header");
    ok(asked.some((u) => /from=EUR&to=INR/.test(u)), "the rate came from the free daily-rate service");
    const x = await C(() => window.__tripCtx.S.trip.extras[0]);
    ok(x.cost === 9240 && x.rate === 92.4 && x.currency === "EUR" && x.dayId === days[1] && x.amount === 100, "the entry keeps amount, currency, rate and INR value: " + JSON.stringify(x).slice(0, 140));
    ok(/₹9,240/.test(await text("[data-bd=spent]")), "the big total is in INR");

    // a whole-day total in INR
    await p.click("[data-action=bdAdd]");
    ok((await p.inputValue("[name=currency]")) === "EUR", "the next expense starts in the money you last used (EUR)");
    await p.selectOption("[name=currency]", "INR");
    await p.fill("[name=amount]", "12600");
    await p.click(`.bd-days label:has(input[value="${days[2]}"])`);
    await p.evaluate(() => { document.querySelector(".bd-more").open = true; });
    await p.check("[name=whole]", { force: true });
    await p.click("#modalForm button[value=ok]");
    await p.waitForTimeout(400);
    ok(/Whole day/.test(await text(`.bd-grp[data-group="${days[2]}"]`)) && /A day total, no detail/.test(await text(`.bd-grp[data-group="${days[2]}"]`)), "a whole-day total shows as one row");

    // paid with points
    await p.click("[data-action=bdAdd]");
    await p.fill("[name=label]", "IndiGo 6E-123, two tickets");
    await p.evaluate(() => { document.querySelector(".bd-more").open = true; });
    await p.check("[data-bdpts]", { force: true });
    await p.fill("[name=pointsUsed]", "60000");
    await p.fill("[name=programme]", "points");
    await p.fill("[name=cashPaid]", "2000");
    await p.fill("[name=valueINR]", "51000");
    await p.fill("[name=valueSource]", "Google Flights");
    await p.click("#modalForm button[value=ok]");
    await p.waitForTimeout(400);
    const bf = await text(`.bd-grp[data-group="before"]`);
    ok(/60,000 points, worth ₹51,000/.test(bf) && /saved ₹49,000/.test(bf), "points row: 60,000 points, worth ₹51,000, saved ₹49,000: " + bf.slice(0, 160));
    ok(/saved with points\s*₹49,000/.test(await text(".bd-saved")), "the trip shows what points saved");
    ok(/₹23,840/.test(await text("[data-bd=spent]")) && /of a ₹3,00,000 budget/.test(await text(".bd-top")), "points count only the money paid: 9,240 + 12,600 + 2,000 = ₹23,840: " + (await text(".bd-top")).slice(0, 100));
    await p.click("[data-action=bdAdd]");
    await p.fill("[name=label]", "Hotel on points");
    await p.evaluate(() => { document.querySelector(".bd-more").open = true; });
    await p.check("[data-bdpts]", { force: true });
    await p.fill("[name=pointsUsed]", "30000");
    await p.click("#modalForm button[value=ok]");
    await p.waitForTimeout(400);
    ok(/Value not checked/.test(await text(`.bd-grp[data-group="before"]`)), "a points booking with no price says Value not checked");
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/budget-phone-${scheme}.png` });
    // edit and delete
    await p.click(`.bd-grp[data-group="${days[1]}"] .bd-row`);
    await p.waitForSelector("[name=amount]");
    ok((await p.inputValue("[name=amount]")) === "100", "tapping a row opens it to edit");
    await p.click("#modalForm button[value=del]");
    await p.waitForTimeout(400);
    ok(!/Dinner in Trastevere/.test(await text(".budget")), "delete removes it");
    // the stop sheet offers an expense for that stop's day, with the day's local currency (EUR in Rome) already chosen
    await C(() => { const c = window.__tripCtx; c.S.tab = "plan"; c.render(); });
    await p.waitForTimeout(300);
    await C(() => document.querySelector(".tl [data-action=openStop]")?.click());
    await p.waitForSelector(".ssheet .ss-addmenu");
    await p.click(".ssheet .ss-addmenu summary");
    await p.click(".ssheet [data-action=bdAdd]");
    await p.waitForSelector("[name=amount]");
    ok((await p.inputValue("[name=currency]")) === "EUR" && (await p.inputValue("[name=label]")) === "St Peter's", "Add an expense on a stop: its day, EUR (local money) and the stop's name are preset");
    await p.click("#modalForm button[data-close]");
    await C(() => { const c = window.__tripCtx; c.S.sheet = null; c.render(); });
    await p.waitForTimeout(300);

    console.log("Packing (" + scheme + ")");
    await C(() => window.__tripCtx.openTab("packing"));
    await p.waitForSelector("#kit-pack");
    await p.fill("#kAdd-pack", "Passport");
    await p.click("[data-action=kAdd][data-id=pack]");
    await p.fill("#kAdd-pack", "Charger");
    await p.click("[data-action=kAdd][data-id=pack]");
    await p.waitForTimeout(300);
    await p.click("#kit-pack input[type=checkbox]");
    await p.waitForTimeout(300);
    ok(/1 of 2/.test(await text(".packing .k-sum")) && (await p.getAttribute(".packing .bd-bar", "aria-valuenow")) === "50", "Packing shows 1 of 2 packed and a bar at 50%");
    ok(!(await p.$("#kit-todo")), "the Packing screen holds packing only (to-dos live in To book and to do)");
    await C(() => window.__tripCtx.openTab("trip"));
    ok(/1 of 2 done/.test(await text(".hub")), "the Trip row for Packing says 1 of 2 done");
    ok(/spent of ₹3,00,000/.test(await text(".hub")), "the Trip row for Budget is in INR");
    ok(/Use offline/.test(await text(".hub")), "the Trip screen has a Use offline row");

    console.log("Use offline (" + scheme + ")");
    await C(() => window.__tripCtx.openTab("offline"));
    await p.waitForSelector(".offline");
    const off = await text(".offline");
    ok(/Rome is ready offline/.test(off) && /1 stop/.test(off) && /1 booking/.test(off), "screen says what is on the phone: " + off.slice(0, 160));
    ok(/Needs a connection/.test(off) && /Refresh the offline copy/.test(off), "says what needs a connection and offers a refresh");
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/offline-phone-${scheme}.png` });
    await bc.setOffline(true);
    await C(() => window.dispatchEvent(new Event("offline")));
    await C(() => { const c = window.__tripCtx; c.S.tab = "plan"; c.render(); });
    await p.waitForSelector("#offBar");
    ok(/Offline\./.test(await text("#offBar")), "a quiet bar says you are offline: " + (await text("#offBar")));
    await bc.setOffline(false);
    await C(() => window.dispatchEvent(new Event("online")));
    await p.waitForTimeout(500);
    ok(!(await p.$("#offBar")), "and goes away when you are back");

    console.log("Shared pictures (" + scheme + ")");
    await C(async () => {
      const c = await caches.open("share-inbox");
      await c.put("shared-image/0", new Response(new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }), { headers: { "Content-Type": "image/png" } }));
      const cx = window.__tripCtx; cx.S.tab = "plan"; cx.render();
    });
    // the app looks for waiting pictures when a trip opens
    await C(() => window.__tripCtx.openTrip(window.__tripCtx.S.tripId));
    await p.waitForTimeout(1200);
    const sh = await text("#modal, .sheet, dialog[open]");
    ok(/You shared a picture/.test(sh) && /Add as a document/.test(sh), "a shared picture offers Add as a document: " + sh.slice(0, 120));
    await p.click("[data-action=captureShared][data-id=doc]");
    await p.waitForFunction(() => /Belongs to/.test(document.querySelector("dialog[open]")?.textContent || ""));
    ok(/Belongs to/.test(await text("dialog[open]")), "it opens the Add document sheet");
    await bc.close();
  }
} finally { await b.close(); srv.kill(); }
const real = errors.filter((e) => !/Failed to load resource|net::ERR/.test(e));
ok(!real.length, "no page errors" + (real.length ? ": " + real.slice(0, 3).join(" | ") : ""));
console.log(fails ? `\n${fails} check(s) failed` : "\nAll Job 7 checks passed");
process.exit(fails ? 1 : 0);
